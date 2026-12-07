import WebSocket from 'ws';
import {
  ACK_EVERY_SNAPSHOTS,
  Maps,
  PROTOCOL_VERSION,
  decodeServer,
  encode,
  isUnreliable,
  loadMap,
  type ClientMsg,
  type LoadedMap,
  type ServerMsg,
  type SnapshotMsg,
  type Vec3Tuple,
  type WelcomeMsg,
  DelayLine,
  PERFECT,
  type NetConditions,
} from '@spectrum/core';

const mapCache = new Map<string, LoadedMap>();
function getMap(id: string): LoadedMap {
  let m = mapCache.get(id);
  if (!m) {
    const def = Maps[id];
    if (!def) throw new Error(`Bot: unknown map ${id}`);
    m = loadMap(def);
    mapCache.set(id, m);
  }
  return m;
}

export interface BotStats {
  welcomed: boolean;
  checksumOk: boolean;
  snapshots: number;
  posesSent: number;
  rttMs: number[];
  rejects: string[];
  /** Times the server reported our own position as something we never sent. */
  selfDesyncs: number;
  closedUnexpectedly: boolean;
}

export interface BotOptions {
  url: string;
  name: string;
  conditions?: NetConditions;
  /** Pose send rate in Hz. */
  poseRate?: number;
}

/**
 * Headless client used by smoke and soak tests. It loads the same map as the
 * server and verifies the checksum, flies a deterministic pattern over the
 * terrain, pings, and checks the server's view of it stays consistent.
 */
export class BotClient {
  readonly stats: BotStats = {
    welcomed: false,
    checksumOk: false,
    snapshots: 0,
    posesSent: 0,
    rttMs: [],
    rejects: [],
    selfDesyncs: 0,
    closedUnexpectedly: false,
  };
  welcome: WelcomeMsg | null = null;
  lastSnapshot: SnapshotMsg | null = null;
  private ws: WebSocket | null = null;
  private out: DelayLine<string>;
  private inn: DelayLine<string>;
  private timers: NodeJS.Timeout[] = [];
  private seq = 0;
  private pingId = 0;
  private sentPoses = new Map<string, number>();
  private closing = false;
  private t0 = performance.now();

  constructor(private readonly opts: BotOptions) {
    const cond = opts.conditions ?? PERFECT;
    this.out = new DelayLine<string>(
      cond,
      (raw) => this.ws?.readyState === WebSocket.OPEN && this.ws.send(raw),
      11,
    );
    this.inn = new DelayLine<string>(cond, (raw) => this.onServerMessage(raw), 23);
  }

  /** Connect and resolve once welcomed (or reject on refusal/timeout). */
  connect(timeoutMs = 10000): Promise<WelcomeMsg> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error(`${this.opts.name}: no welcome within ${timeoutMs} ms`)),
        timeoutMs,
      );
      this.ws = new WebSocket(this.opts.url);
      this.ws.on('open', () =>
        this.send({ t: 'hello', protocol: PROTOCOL_VERSION, name: this.opts.name }),
      );
      this.ws.on('message', (data) => {
        const raw = data.toString();
        const peek = decodeServer(raw);
        this.inn.push(raw, peek ? isUnreliable(peek) : false);
      });
      this.ws.on('close', () => {
        if (!this.closing) this.stats.closedUnexpectedly = true;
      });
      this.ws.on('error', (e) => {
        clearTimeout(timer);
        reject(e);
      });
      this.onWelcome = (w) => {
        clearTimeout(timer);
        resolve(w);
      };
      this.onReject = (reason) => {
        clearTimeout(timer);
        reject(new Error(`${this.opts.name} rejected: ${reason}`));
      };
    });
  }

  private onWelcome: (w: WelcomeMsg) => void = () => {};
  private onReject: (reason: string) => void = () => {};

  private onServerMessage(raw: string): void {
    const msg = decodeServer(raw);
    if (!msg) return;
    this.handle(msg);
  }

  private handle(msg: ServerMsg): void {
    switch (msg.t) {
      case 'welcome': {
        this.welcome = msg;
        this.stats.welcomed = true;
        const map = getMap(msg.mapId);
        this.stats.checksumOk = map.checksum === msg.terrainChecksum;
        this.startBehaviour(map, msg.spawn);
        this.onWelcome(msg);
        return;
      }
      case 'reject':
        this.stats.rejects.push(msg.reason);
        this.onReject(msg.reason);
        return;
      case 'snapshot': {
        this.stats.snapshots++;
        this.lastSnapshot = msg;
        if (this.stats.snapshots % ACK_EVERY_SNAPSHOTS === 0)
          this.send({ t: 'ack', tick: msg.tick });
        const me = msg.players.find((p) => p.id === this.welcome?.playerId);
        if (me && this.seq > 0 && !this.sentPoses.has(me.pos.join(','))) this.stats.selfDesyncs++;
        return;
      }
      case 'pong':
        this.stats.rttMs.push(performance.now() - msg.clientTime);
        return;
    }
  }

  private startBehaviour(map: LoadedMap, spawn: Vec3Tuple): void {
    // The spawn position is the server's initial view of us; it's a valid pose.
    this.sentPoses.set(spawn.join(','), -1);
    const rate = this.opts.poseRate ?? 30;
    const phase = (this.welcome!.playerId * 1.7) % (2 * Math.PI);
    this.timers.push(
      setInterval(() => {
        const t = (performance.now() - this.t0) / 1000;
        const r = 40 + 10 * Math.sin(t * 0.3 + phase);
        const x = spawn[0] + r * Math.cos(t * 0.5 + phase);
        const z =
          spawn[2] +
          r * Math.sin(t * 0.5 + phase) * (spawn[2] < 0 ? 1 : -1) +
          60 * Math.sign(-spawn[2]);
        const y = map.terrain.sample(x, z) + 2;
        const pos: Vec3Tuple = [Math.fround(x), Math.fround(y), Math.fround(z)];
        const seq = ++this.seq;
        this.sentPoses.set(pos.join(','), seq);
        if (this.sentPoses.size > 600) {
          const oldest = this.sentPoses.keys().next().value;
          if (oldest !== undefined) this.sentPoses.delete(oldest);
        }
        this.send({ t: 'pose', seq, pos, yaw: t % 6, pitch: 0 });
        this.stats.posesSent++;
      }, 1000 / rate),
      setInterval(
        () => this.send({ t: 'ping', id: ++this.pingId, clientTime: performance.now() }),
        1000,
      ),
    );
  }

  send(msg: ClientMsg): void {
    this.out.push(encode(msg), isUnreliable(msg));
  }

  /** Send raw text, bypassing the encoder (for abuse tests). */
  sendRaw(raw: string): void {
    this.ws?.send(raw);
  }

  close(): void {
    this.closing = true;
    for (const t of this.timers) clearInterval(t);
    this.out.clear();
    this.inn.clear();
    this.ws?.close();
  }
}
