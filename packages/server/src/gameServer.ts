import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { WebSocketServer, type WebSocket, type RawData } from 'ws';
import {
  BUILD_VERSION,
  FixedStep,
  Flags,
  INPUT_REDUNDANCY,
  MovementAuthority,
  armorMovement,
  decodeInputs,
  isValidInput,
  movementChecksum,
  packState,
  worldFromMap,
  type ArmorClass,
  type InputFrame,
  type MoveWorld,
  Maps,
  PROTOCOL_VERSION,
  decodeClient,
  encode,
  loadMap,
  netConfig,
  type ClientMsg,
  type LoadedMap,
  type NetRow,
  type PlayerState,
  type ServerMsg,
  type Vec3Tuple,
} from '@spectrum/core';
import { silentLogger, type Logger } from './log.js';

export interface GameServerOptions {
  port?: number;
  host?: string;
  mapId?: string;
  flags?: Flags;
  log?: Logger;
  net?: Partial<NetRow>;
}

interface Client {
  id: number;
  ws: WebSocket;
  name: string;
  ready: boolean;
  armor: ArmorClass;
  /** Authoritative movement; created on hello. */
  move: MovementAuthority | null;
  lastRespawnAt: number;
  lastAckTick: number;
  lastSeen: number;
  msgWindowStart: number;
  msgCount: number;
  team: 0 | 1;
}

export interface ServerStats {
  version: string;
  map: string;
  tick: number;
  tickRate: number;
  players: number;
  uptimeSec: number;
  avgTickMs: number;
  /** 99th percentile tick time over the last 600 ticks (10 s). */
  p99TickMs: number;
  maxTickMs: number;
  /** Ticks per second actually achieved over the last measurement window. */
  achievedTickRate: number;
  kicked: number;
}

/** Minimum time between respawn requests (ms). */
const RESPAWN_COOLDOWN_MS = 1000;
/** Below this height a player has fallen out of the world and is respawned. */
const KILL_HEIGHT = -50;

/**
 * Headless authoritative game server. It loads the map, runs the fixed 60 Hz
 * loop, accepts clients, simulates every player's movement from their input
 * frames (clients never send positions), broadcasts snapshots and serves
 * health/status endpoints for orchestration.
 */
export class GameServer {
  readonly map: LoadedMap;
  readonly world: MoveWorld;
  readonly net: NetRow;
  readonly flags: Flags;
  private readonly log: Logger;
  private readonly clock: FixedStep;
  private http: Server | null = null;
  private wss: WebSocketServer | null = null;
  private clients = new Map<number, Client>();
  private nextId = 1;
  private loop: NodeJS.Timeout | null = null;
  private last = 0;
  private startedAt = 0;
  private tickTimes: number[] = [];
  private maxTickMs = 0;
  private rateWindow = { start: 0, ticks: 0, rate: 0 };
  private kicked = 0;
  private snapshotEvery: number;

  constructor(private readonly opts: GameServerOptions = {}) {
    const mapId = opts.mapId ?? 'test_terrain';
    const def = Maps[mapId];
    if (!def) throw new Error(`Unknown map ${mapId}`);
    this.map = loadMap(def);
    this.world = worldFromMap(this.map);
    this.net = { ...netConfig(), ...opts.net };
    this.flags = opts.flags ?? new Flags();
    this.log = opts.log ?? silentLogger;
    this.clock = new FixedStep(this.net.tickRate);
    this.snapshotEvery = Math.max(1, Math.round(this.net.tickRate / this.net.snapshotRate));
  }

  async start(): Promise<number> {
    this.http = createServer((req, res) => this.handleHttp(req, res));
    this.wss = new WebSocketServer({ server: this.http, maxPayload: this.net.maxMessageBytes });
    this.wss.on('connection', (ws) => this.onConnect(ws));
    await new Promise<void>((resolve, reject) => {
      this.http!.once('error', reject);
      this.http!.listen(this.opts.port ?? 7777, this.opts.host ?? '0.0.0.0', resolve);
    });
    const port = (this.http.address() as AddressInfo).port;
    this.startedAt = performance.now();
    this.last = this.startedAt;
    this.rateWindow.start = this.startedAt;
    // Timer fires faster than the tick rate; FixedStep decides how many ticks are due.
    this.loop = setInterval(() => this.update(), Math.max(1, Math.floor(500 / this.net.tickRate)));
    this.log.info('server started', {
      port,
      map: this.map.def.id,
      checksum: this.map.checksum,
      tickRate: this.net.tickRate,
      version: BUILD_VERSION,
    });
    return port;
  }

  async stop(reason = 'server shutting down'): Promise<void> {
    if (this.loop) clearInterval(this.loop);
    this.loop = null;
    for (const c of this.clients.values()) {
      this.send(c, { t: 'reject', reason });
      c.ws.close(1001, reason);
    }
    this.clients.clear();
    await new Promise<void>((r) => (this.wss ? this.wss.close(() => r()) : r()));
    await new Promise<void>((r) => (this.http ? this.http.close(() => r()) : r()));
    this.log.info('server stopped', { reason });
  }

  stats(): ServerStats {
    const n = this.tickTimes.length || 1;
    return {
      version: BUILD_VERSION,
      map: this.map.def.id,
      tick: this.clock.tick,
      tickRate: this.net.tickRate,
      players: [...this.clients.values()].filter((c) => c.ready).length,
      uptimeSec: (performance.now() - this.startedAt) / 1000,
      avgTickMs: this.tickTimes.reduce((a, b) => a + b, 0) / n,
      p99TickMs: percentile(this.tickTimes, 0.99),
      maxTickMs: this.maxTickMs,
      achievedTickRate: this.rateWindow.rate,
      kicked: this.kicked,
    };
  }

  // ---------------------------------------------------------------- loop

  private update(): void {
    const now = performance.now();
    const elapsed = (now - this.last) / 1000;
    this.last = now;
    const ran = this.clock.advance(elapsed, (tick) => this.tick(tick));
    this.rateWindow.ticks += ran;
    if (now - this.rateWindow.start >= 1000) {
      this.rateWindow.rate = (this.rateWindow.ticks * 1000) / (now - this.rateWindow.start);
      this.rateWindow.start = now;
      this.rateWindow.ticks = 0;
    }
  }

  private tick(tick: number): void {
    const t0 = performance.now();
    for (const c of this.clients.values()) {
      if (!c.move) continue;
      c.move.tick();
      const st = c.move.state;
      if (!(st.py > KILL_HEIGHT) || !Number.isFinite(st.px + st.pz)) this.respawn(c);
    }
    if (tick % this.snapshotEvery === 0) this.broadcastSnapshot(tick);
    if (tick % this.net.tickRate === 0) this.checkTimeouts();
    const ms = performance.now() - t0;
    this.tickTimes.push(ms);
    if (this.tickTimes.length > 600) this.tickTimes.shift();
    if (ms > this.maxTickMs) this.maxTickMs = ms;
  }

  private broadcastSnapshot(tick: number): void {
    const players: PlayerState[] = [];
    for (const c of this.clients.values()) {
      if (!c.ready || !c.move) continue;
      players.push({
        id: c.id,
        name: c.name,
        team: c.team,
        armor: c.armor,
        s: packState(c.move.state),
        yaw: c.move.lastInput.yaw,
        pitch: c.move.lastInput.pitch,
        ack: c.move.lastSeq,
        life: c.move.life,
      });
    }
    const raw = encode({ t: 'snapshot', tick, players });
    for (const c of this.clients.values()) if (c.ready) c.ws.send(raw);
  }

  private checkTimeouts(): void {
    const now = performance.now();
    for (const c of this.clients.values()) {
      if (now - c.lastSeen > this.net.clientTimeoutMs) this.kick(c, 'timed out');
    }
  }

  // ---------------------------------------------------------- connections

  private onConnect(ws: WebSocket): void {
    const now = performance.now();
    const client: Client = {
      id: this.nextId++,
      ws,
      name: '',
      ready: false,
      armor: 'Medium',
      move: null,
      lastRespawnAt: 0,
      lastAckTick: -1,
      lastSeen: now,
      msgWindowStart: now,
      msgCount: 0,
      team: 0,
    };
    this.clients.set(client.id, client);
    ws.on('message', (data: RawData) => this.onMessage(client, data));
    ws.on('close', () => {
      if (this.clients.delete(client.id) && client.ready) {
        this.log.info('player left', { id: client.id, name: client.name });
      }
    });
    ws.on('error', (err) => this.log.warn('socket error', { id: client.id, err: String(err) }));
  }

  private onMessage(c: Client, data: RawData): void {
    const now = performance.now();
    c.lastSeen = now;
    if (now - c.msgWindowStart >= 1000) {
      c.msgWindowStart = now;
      c.msgCount = 0;
    }
    if (++c.msgCount > this.net.maxMessagesPerSecond) return this.kick(c, 'message flood');
    const msg = decodeClient(data.toString());
    if (!msg) return this.kick(c, 'malformed message');
    this.handle(c, msg);
  }

  private handle(c: Client, msg: ClientMsg): void {
    if (!c.ready && msg.t !== 'hello') return this.kick(c, 'hello required first');
    switch (msg.t) {
      case 'hello': {
        if (c.ready) return;
        if (msg.protocol !== PROTOCOL_VERSION) {
          return this.kick(
            c,
            `protocol mismatch: server ${PROTOCOL_VERSION}, client ${msg.protocol}`,
          );
        }
        const readyCount = [...this.clients.values()].filter((o) => o.ready).length;
        if (readyCount >= this.net.maxPlayers) return this.kick(c, 'server full');
        const armor = msg.armor ?? 'Medium';
        const params = armorMovement(armor);
        const moveChecksum = movementChecksum(params);
        if (msg.moveChecksum !== undefined && msg.moveChecksum !== moveChecksum) {
          return this.kick(c, `movement data mismatch for ${armor}: update your client`);
        }
        c.ready = true;
        c.armor = armor;
        c.name = msg.name.trim() || `Player${c.id}`;
        c.team = (readyCount % 2) as 0 | 1;
        const spawn = this.spawnFor(c);
        c.move = new MovementAuthority(params, this.world, spawn, { dt: 1 / this.net.tickRate });
        this.send(c, {
          t: 'welcome',
          protocol: PROTOCOL_VERSION,
          playerId: c.id,
          mapId: this.map.def.id,
          terrainChecksum: this.map.checksum,
          tickRate: this.net.tickRate,
          serverTick: this.clock.tick,
          spawn,
          team: c.team,
          armor,
          moveChecksum,
        });
        this.log.info('player joined', { id: c.id, name: c.name, team: c.team, armor });
        return;
      }
      case 'input': {
        let frames: InputFrame[];
        try {
          frames = decodeInputs(msg.f);
        } catch {
          return this.kick(c, 'malformed input');
        }
        if (frames.length === 0 || frames.length > INPUT_REDUNDANCY || !frames.every(isValidInput))
          return this.kick(c, 'malformed input');
        c.move!.receive(frames);
        return;
      }
      case 'respawn': {
        const now = performance.now();
        if (now - c.lastRespawnAt < RESPAWN_COOLDOWN_MS) return;
        c.lastRespawnAt = now;
        this.respawn(c);
        return;
      }
      case 'ping':
        this.send(c, {
          t: 'pong',
          id: msg.id,
          clientTime: msg.clientTime,
          serverTick: this.clock.tick,
        });
        return;
      case 'ack':
        if (msg.tick > c.lastAckTick && msg.tick <= this.clock.tick) c.lastAckTick = msg.tick;
        return;
      default: {
        // Compile error here means a client message type has no handler.
        const unhandled: never = msg;
        return this.kick(c, `unhandled message ${(unhandled as ClientMsg).t}`);
      }
    }
  }

  private spawnFor(c: Client): Vec3Tuple {
    const spawns = this.map.spawns.filter((s) => s.team === c.team);
    const list = spawns.length > 0 ? spawns : this.map.spawns;
    return [...list[c.id % list.length]!.position];
  }

  private respawn(c: Client): void {
    if (!c.move) return;
    c.move.respawn(this.spawnFor(c));
    this.log.info('respawn', { id: c.id });
  }

  private send(c: Client, msg: ServerMsg): void {
    if (c.ws.readyState === c.ws.OPEN) c.ws.send(encode(msg));
  }

  private kick(c: Client, reason: string): void {
    this.kicked++;
    this.log.warn('kick', { id: c.id, reason });
    this.send(c, { t: 'reject', reason });
    c.ws.close(4000, reason.slice(0, 100));
    this.clients.delete(c.id);
  }

  // ----------------------------------------------------------------- http

  private handleHttp(req: IncomingMessage, res: ServerResponse): void {
    const json = (code: number, body: unknown) => {
      res.writeHead(code, {
        'content-type': 'application/json',
        'access-control-allow-origin': '*',
      });
      res.end(JSON.stringify(body));
    };
    if (req.url === '/healthz') return json(200, { ok: true });
    if (req.url === '/status') return json(200, this.stats());
    json(404, { error: 'not found' });
  }
}

function percentile(values: readonly number[], q: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))]!;
}
