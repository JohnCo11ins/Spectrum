import WebSocket from 'ws';
import {
  ACK_EVERY_SNAPSHOTS,
  Btn,
  FixedStep,
  INPUT_REDUNDANCY,
  Predictor,
  armorMovement,
  createPlayerSim,
  armorCombat,
  encodeInputs,
  movementChecksum,
  quantizeYaw,
  speedOf,
  worldFromMap,
  type ArmorClass,
  type InputFrame,
  type MoveWorld,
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
  type WelcomeMsg,
  DelayLine,
  PERFECT,
  type NetConditions,
} from '@spectrum/core';

const mapCache = new Map<string, { map: LoadedMap; world: MoveWorld }>();
function getMap(id: string): { map: LoadedMap; world: MoveWorld } {
  let m = mapCache.get(id);
  if (!m) {
    const def = Maps[id];
    if (!def) throw new Error(`Bot: unknown map ${id}`);
    const map = loadMap(def);
    m = { map, world: worldFromMap(map) };
    mapCache.set(id, m);
  }
  return m;
}

export interface BotStats {
  welcomed: boolean;
  checksumOk: boolean;
  snapshots: number;
  inputsSent: number;
  rttMs: number[];
  rejects: string[];
  /** Server states compared with our prediction. */
  predictionChecks: number;
  /** Comparisons that differed (rewind and replay). */
  corrections: number;
  /** Largest position error at a correction (m). */
  maxCorrectionM: number;
  respawns: number;
  /** Fastest speed the server reported for us (m/s): proves the server is moving us. */
  maxServerSpeed: number;
  closedUnexpectedly: boolean;
}

export interface BotOptions {
  url: string;
  name: string;
  conditions?: NetConditions;
  armor?: ArmorClass;
  /** Send no inputs (a silent client; the server should idle-step it). */
  passive?: boolean;
}

/**
 * Headless client used by tests. It loads the same map as the server and
 * verifies the checksum, then plays like a real client: a 60 Hz input stream
 * with redundancy, local prediction, and reconciliation against snapshots.
 * Its stats show how often prediction disagreed with the server.
 */
export class BotClient {
  readonly stats: BotStats = {
    welcomed: false,
    checksumOk: false,
    snapshots: 0,
    inputsSent: 0,
    rttMs: [],
    rejects: [],
    predictionChecks: 0,
    corrections: 0,
    maxCorrectionM: 0,
    respawns: 0,
    maxServerSpeed: 0,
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
  private predictor: Predictor | null = null;
  private recent: InputFrame[] = [];
  private life = 0;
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
      const armor = this.opts.armor ?? 'Medium';
      this.ws.on('open', () =>
        this.send({
          t: 'hello',
          protocol: PROTOCOL_VERSION,
          name: this.opts.name,
          armor,
          moveChecksum: movementChecksum(armorMovement(armor)),
        }),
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
        const { map, world } = getMap(msg.mapId);
        this.stats.checksumOk = map.checksum === msg.terrainChecksum;
        this.startBehaviour(world, msg);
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
        if (!me || !this.predictor) return;
        const v = Math.hypot(me.s[3]!, me.s[4]!, me.s[5]!);
        if (v > this.stats.maxServerSpeed) this.stats.maxServerSpeed = v;
        if (me.life !== this.life) {
          this.life = me.life;
          this.stats.respawns++;
          this.predictor.reset(me.s);
        } else {
          this.predictor.reconcile(me.s, me.ack);
        }
        const ps = this.predictor.stats;
        this.stats.predictionChecks = ps.checks;
        this.stats.corrections = ps.corrections;
        this.stats.maxCorrectionM = ps.maxError;
        return;
      }
      case 'pong':
        this.stats.rttMs.push(performance.now() - msg.clientTime);
        return;
    }
  }

  private startBehaviour(world: MoveWorld, w: WelcomeMsg): void {
    const params = armorMovement(w.armor);
    const start = createPlayerSim(w.spawn, params, armorCombat(w.armor).health);
    this.predictor = new Predictor(params, world, start, 1 / w.tickRate, w.playerId);
    const clock = new FixedStep(w.tickRate);
    const phase = (w.playerId * 1.7) % (2 * Math.PI);
    let last = performance.now();
    if (!this.opts.passive) {
      this.timers.push(
        setInterval(() => {
          const now = performance.now();
          clock.advance((now - last) / 1000, () => this.inputTick(phase));
          last = now;
        }, 4),
      );
    }
    this.timers.push(
      setInterval(
        () => this.send({ t: 'ping', id: ++this.pingId, clientTime: performance.now() }),
        1000,
      ),
    );
  }

  /** One 60 Hz input: ski in wide circles, jet now and then, hop occasionally. */
  private inputTick(phase: number): void {
    const p = this.predictor!;
    const seq = ++this.seq & 0xffff;
    const t = this.seq / 60;
    const fast = speedOf(p.state) > 30;
    const f: InputFrame = {
      seq,
      moveX: 0,
      moveY: 127,
      buttons:
        Btn.Ski |
        (t % 5 > 3.8 || (t % 5 > 2 && !fast) ? Btn.Jet : 0) |
        (this.seq % 400 === 50 ? Btn.Jump : 0),
      yaw: quantizeYaw(phase + t * 0.35),
      pitch: 0,
    };
    p.apply(f);
    this.recent.push(f);
    if (this.recent.length > INPUT_REDUNDANCY) this.recent.shift();
    this.send({ t: 'input', f: encodeInputs(this.recent) });
    this.stats.inputsSent++;
  }

  /** Our predicted position (for tests). */
  get predicted(): readonly [number, number, number] | null {
    const s = this.predictor?.state;
    return s ? [s.px, s.py, s.pz] : null;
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
