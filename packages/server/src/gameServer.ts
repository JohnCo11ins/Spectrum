import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdirSync, writeFileSync } from 'node:fs';
import { WebSocketServer, type WebSocket, type RawData } from 'ws';
import {
  BUILD_VERSION,
  FLAG_PROJECTILE_FAST_FORWARD,
  FixedStep,
  Flags,
  HitboxHistory,
  INPUT_REDUNDANCY,
  InputRecorder,
  Maps,
  MovementAuthority,
  PROTOCOL_VERSION,
  WEAPONS,
  WeaponKind,
  applyChange,
  armorCombat,
  armorMovement,
  decodeClient,
  decodeInput,
  encode,
  encodeSnapshot,
  loadMap,
  movementChecksum,
  netConfig,
  packPlayer,
  seqNewer,
  spawnProjectile,
  splash,
  stepProjectile,
  traceHitscan,
  weaponsChecksum,
  worldFromMap,
  MoveMode,
  type ArmorClass,
  type ClientMsg,
  type GameEvent,
  type Impact,
  type InputPacket,
  type InputRecording,
  type LoadedMap,
  type MoveWorld,
  type NetPlayer,
  type NetRow,
  type Projectile,
  type ServerMsg,
  type Shot,
  type Target,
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
  /** Directory for input recordings written when players leave (off when unset). */
  recordDir?: string;
}

interface Client {
  id: number;
  ws: WebSocket;
  name: string;
  ready: boolean;
  armor: ArmorClass;
  team: 0 | 1;
  /** Authoritative player simulation; created on hello. */
  move: MovementAuthority | null;
  recorder: InputRecorder | null;
  lastRespawnAt: number;
  lastAckTick: number;
  lastSeen: number;
  msgWindowStart: number;
  msgCount: number;
  /** Smoothed round trip measured from input packets' lastSnapshotTick (ms). */
  rttMs: number;
  /** View tick of the newest input packet, per input sequence (for lag-compensated hitscan). */
  viewTicks: Map<number, number>;
  /** Input packet loss accounting (one packet per input frame). */
  newestSeq: number;
  packetsExpected: number;
  packetsLost: number;
  lossPermille: number;
  kills: number;
  deaths: number;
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
  projectiles: number;
  kills: number;
  /** Outgoing bytes per second over the last second (all clients). */
  bytesOutPerSec: number;
}

/** Minimum time between respawn requests (ms). */
const RESPAWN_COOLDOWN_MS = 1000;
/** Below this height a player has fallen out of the world and is respawned. */
const KILL_HEIGHT = -50;
/** Projectile fast-forward cap (ms): the plan's 150 ms. */
/** Projectiles farther than this from a client are left out of its snapshots (fogged out anyway). */
const RELEVANT_PROJECTILE_M2 = 300 * 300;
const MAX_FAST_FORWARD_MS = 150;
/** Lag compensation never rewinds further than this (ms). */
const MAX_REWIND_MS = 400;

/**
 * Headless authoritative game server: runs the fixed 60 Hz loop, simulates
 * every player from their input frames (clients never send positions or
 * damage), owns projectiles and hit detection, broadcasts binary snapshots
 * and JSON events, and serves health/status endpoints for orchestration.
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
  private p99Cache = { at: 0, value: 0 };
  private rateWindow = { start: 0, ticks: 0, rate: 0 };
  private bytesWindow = { start: 0, bytes: 0, rate: 0 };
  private kicked = 0;
  private kills = 0;
  private snapshotEvery: number;
  private projectiles: Projectile[] = [];
  /** Per projectile: how many ticks back its direct hits are judged (the shooter's view). */
  private shotRewind = new Map<number, number>();
  private history = new HitboxHistory(60);
  private events: GameEvent[] = [];
  /** performance.now() when each recent snapshot tick was sent (RTT measurement). */
  private snapshotSentAt = new Map<number, number>();
  readonly recordings: InputRecording[] = [];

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
    this.bytesWindow.start = this.startedAt;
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
      this.saveRecording(c, 'server stopped');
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
      projectiles: this.projectiles.length,
      kills: this.kills,
      bytesOutPerSec: this.bytesWindow.rate,
    };
  }

  /** Test hook: the authoritative simulation of a player. */
  player(id: number): MovementAuthority | null {
    return this.clients.get(id)?.move ?? null;
  }

  /** Test/admin hook: put a player somewhere, at rest (restarts its input recording). */
  teleport(id: number, x: number, y: number, z: number): boolean {
    const c = this.clients.get(id);
    const m = c?.move;
    if (!c || !m) return false;
    Object.assign(m.state, { px: x, py: y, pz: z, vx: 0, vy: 0, vz: 0, grounded: false });
    m.state.mode = MoveMode.Airborne;
    c.recorder?.begin(m.sim);
    return true;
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
    if (now - this.bytesWindow.start >= 1000) {
      this.bytesWindow.rate = (this.bytesWindow.bytes * 1000) / (now - this.bytesWindow.start);
      this.bytesWindow.start = now;
      this.bytesWindow.bytes = 0;
    }
  }

  private tick(tick: number): void {
    const t0 = performance.now();
    const dt = 1 / this.net.tickRate;

    // 1. Players: apply queued inputs, collect shots.
    const shots: { c: Client; shot: Shot }[] = [];
    for (const c of this.clients.values()) {
      const m = c.move;
      if (!m) continue;
      const fired: Shot[] = [];
      m.tick((_e, f) => c.recorder?.step(m.sim, f), fired);
      for (const shot of fired) shots.push({ c, shot });
      const st = m.state;
      if (!(st.py > KILL_HEIGHT) || !Number.isFinite(st.px + st.pz)) this.respawn(c);
      const cb = m.sim.combat;
      // The death timer counts down inside the simulation (stepCombat).
      if (!cb.alive && cb.respawnTicks <= 0) this.respawn(c);
    }
    const targets = this.targets();

    // 2. Existing projectiles fly; impacts explode.
    for (const p of this.projectiles) this.stepShot(p, tick, 0, targets, dt);

    // 3. New shots: projectiles fast-forwarded by the shooter's latency, hitscan rewound.
    for (const { c, shot } of shots) {
      const def = WEAPONS[shot.weapon]!;
      if (def.kind === WeaponKind.Projectile) {
        const p = spawnProjectile(shot);
        this.projectiles.push(p);
        const ff = this.flags.get(FLAG_PROJECTILE_FAST_FORWARD.name)
          ? Math.round((Math.min(c.rttMs, MAX_FAST_FORWARD_MS) / 1000) * this.net.tickRate)
          : 0;
        // The shooter fired at players drawn `lag` ticks in the past. A projectile that is
        // `ff` ticks older than its server time should meet them `lag - ff` ticks back.
        const lag = tick - this.viewTickFor(c, shot, tick);
        this.shotRewind.set(p.id, Math.max(0, lag - ff));
        for (let i = 0; i < ff && p.alive; i++) this.stepShot(p, tick, ff - i, targets, dt);
      } else {
        this.hitscan(c, shot, tick, targets);
      }
    }
    for (const p of this.projectiles) if (!p.alive) this.shotRewind.delete(p.id);
    this.projectiles = this.projectiles.filter((p) => p.alive);

    // 4. Remember hitboxes for lag compensation.
    this.history.record(tick, this.targets());

    if (this.events.length) {
      const raw = encode({ t: 'events', tick, e: this.events });
      for (const c of this.clients.values()) if (c.ready) this.sendRaw(c, raw);
      this.events = [];
    }
    if (tick % this.snapshotEvery === 0) this.broadcastSnapshot(tick);
    if (tick % this.net.tickRate === 0) this.checkTimeouts();
    const ms = performance.now() - t0;
    this.tickTimes.push(ms);
    if (this.tickTimes.length > 600) this.tickTimes.shift();
    if (ms > this.maxTickMs) this.maxTickMs = ms;
  }

  private targets(): Target[] {
    const out: Target[] = [];
    for (const c of this.clients.values()) {
      const m = c.move;
      if (!m) continue;
      out.push({
        id: c.id,
        x: m.state.px,
        y: m.state.py,
        z: m.state.pz,
        radius: m.params.radius,
        height: m.params.height,
        alive: m.sim.combat.alive,
        mass: m.params.mass,
      });
    }
    return out;
  }

  /**
   * One projectile step. Direct hits are judged against the hitboxes the shooter
   * saw (rewound, with today's alive state); the explosion's splash hits whoever is
   * there now. `ahead`: ticks still to fast-forward (the projectile runs ahead of
   * the server clock while it catches up with the shooter's timeline).
   */
  private stepShot(p: Projectile, tick: number, ahead: number, now: Target[], dt: number): void {
    const back = (this.shotRewind.get(p.id) ?? 0) + ahead;
    let seen = now;
    if (back > 0) {
      const alive = new Map(now.map((t) => [t.id, t.alive]));
      const past = this.history.at(tick - back);
      if (past.length) seen = past.map((t) => ({ ...t, alive: alive.get(t.id) ?? false }));
    }
    const hit = stepProjectile(p, this.world, this.hittableBy(p.owner, seen), dt);
    if (hit) this.explode(hit, now);
  }

  /** No friendly fire: the shooter's own team can't be hit, but the shooter can (disc jumps). */
  private hittableBy(owner: number, targets: Target[]): Target[] {
    const team = this.clients.get(owner)?.team;
    return targets.filter((t) => t.id === owner || this.clients.get(t.id)?.team !== team);
  }

  private explode(hit: Impact, targets: Target[]): void {
    const p = hit.projectile;
    if (hit.expired) return;
    this.events.push({
      k: 'boom',
      id: p.id,
      w: p.weapon,
      x: round2(hit.x),
      y: round2(hit.y),
      z: round2(hit.z),
      direct: hit.direct,
    });
    for (const d of splash(hit, this.hittableBy(p.owner, targets))) {
      this.damage(p.owner, d.id, p.weapon, d.damage, d.dvx, d.dvy, d.dvz, d.direct);
    }
  }

  /** The server tick the shooter was looking at when they fired, clamped to the rewind limit. */
  private viewTickFor(c: Client, shot: Shot, tick: number): number {
    const maxRewind = (MAX_REWIND_MS / 1000) * this.net.tickRate;
    const seen = shot.seq !== undefined ? c.viewTicks.get(shot.seq) : undefined;
    return Math.min(tick, Math.max(tick - maxRewind, this.history.oldestTick, seen ?? tick));
  }

  private hitscan(c: Client, shot: Shot, tick: number, current: Target[]): void {
    const def = WEAPONS[shot.weapon]!;
    // Rewind to what the shooter saw: their interpolated view tick, within limits.
    const viewTick = this.viewTickFor(c, shot, tick);
    // Rewound positions, but today's alive state: nobody is shot after they died.
    const alive = new Map(current.map((t) => [t.id, t.alive]));
    const targets = this.history
      .at(viewTick)
      .map((t) => ({ ...t, alive: alive.get(t.id) ?? false }));
    const r = traceHitscan(
      shot.ox,
      shot.oy,
      shot.oz,
      shot.dx,
      shot.dy,
      shot.dz,
      def.range,
      c.id,
      this.world,
      this.hittableBy(c.id, targets),
    );
    this.events.push({
      k: 'trace',
      a: c.id,
      w: shot.weapon,
      x: round2(shot.ox + shot.dx * r.dist),
      y: round2(shot.oy + shot.dy * r.dist),
      z: round2(shot.oz + shot.dz * r.dist),
      hit: r.hit,
    });
    if (r.hit >= 0) {
      const victim = this.clients.get(r.hit)?.move;
      const kb = victim ? def.knockback / victim.params.mass : 0;
      this.damage(
        c.id,
        r.hit,
        shot.weapon,
        def.damage,
        shot.dx * kb,
        shot.dy * kb,
        shot.dz * kb,
        true,
      );
    }
  }

  private damage(
    attacker: number,
    victimId: number,
    weapon: number,
    dmg: number,
    dvx: number,
    dvy: number,
    dvz: number,
    direct: boolean,
  ): void {
    const v = this.clients.get(victimId);
    const m = v?.move;
    if (!v || !m || !m.sim.combat.alive) return;
    const midair = direct && !m.state.grounded && WEAPONS[weapon]!.kind === WeaponKind.Projectile;
    v.recorder?.change(dvx, dvy, dvz, dmg);
    applyChange(m.sim, { dvx, dvy, dvz, damage: dmg }, armorCombat(v.armor).respawnTicks);
    this.events.push({
      k: 'hit',
      a: attacker,
      v: victimId,
      w: weapon,
      dmg: round2(dmg),
      direct,
      midair,
    });
    if (!m.sim.combat.alive) {
      this.kills++;
      v.deaths++;
      const killer = this.clients.get(attacker);
      if (killer && attacker !== victimId) killer.kills++;
      this.events.push({ k: 'kill', a: attacker, v: victimId, w: weapon, midair });
      this.log.info('kill', { a: attacker, v: victimId, weapon: WEAPONS[weapon] ? weapon : -1 });
    }
  }

  private broadcastSnapshot(tick: number): void {
    const players: NetPlayer[] = [];
    for (const c of this.clients.values()) {
      const m = c.move;
      if (!c.ready || !m) continue;
      const s = m.state;
      const cb = m.sim.combat;
      players.push({
        id: c.id,
        team: c.team,
        armor: c.armor,
        alive: cb.alive,
        mode: s.mode,
        x: s.px,
        y: s.py,
        z: s.pz,
        vx: s.vx,
        vy: s.vy,
        vz: s.vz,
        yaw: m.lastInput.yaw,
        pitch: m.lastInput.pitch,
        health: cb.health / armorCombat(c.armor).health,
        energy: s.energy / m.params.energyMax,
        weapon: cb.weapon,
        life: m.life,
      });
    }
    const projectiles = this.projectiles.map((p) => ({
      id: p.id,
      weapon: p.weapon,
      x: p.x,
      y: p.y,
      z: p.z,
      vx: p.vx,
      vy: p.vy,
      vz: p.vz,
    }));
    const now = performance.now();
    if (now - this.p99Cache.at > 1000)
      this.p99Cache = { at: now, value: percentile(this.tickTimes, 0.99) };
    this.snapshotSentAt.set(tick, now);
    if (this.snapshotSentAt.size > 64)
      this.snapshotSentAt.delete(this.snapshotSentAt.keys().next().value!);
    for (const c of this.clients.values()) {
      if (!c.ready || !c.move) continue;
      const me = c.move.state;
      const buf = encodeSnapshot({
        tick,
        serverTickMs: this.p99Cache.value,
        rttMs: c.rttMs,
        inputLossPermille: c.lossPermille,
        self: { ack: c.move.lastSeq, life: c.move.life, s: packPlayer(c.move.sim) },
        players: players.filter((p) => p.id !== c.id),
        projectiles: projectiles.filter(
          (p) =>
            Math.floor(p.id / 65536) === c.id ||
            (p.x - me.px) ** 2 + (p.y - me.py) ** 2 + (p.z - me.pz) ** 2 < RELEVANT_PROJECTILE_M2,
        ),
      });
      this.sendRaw(c, buf);
    }
  }

  private checkTimeouts(): void {
    const now = performance.now();
    for (const c of this.clients.values()) {
      if (now - c.lastSeen > this.net.clientTimeoutMs) this.kick(c, 'timed out');
      // Loss over the last second.
      if (c.packetsExpected > 0) {
        c.lossPermille = (1000 * c.packetsLost) / c.packetsExpected;
        c.packetsExpected = 0;
        c.packetsLost = 0;
      }
    }
  }

  // ---------------------------------------------------------- connections

  private onConnect(ws: WebSocket): void {
    const now = performance.now();
    const client: Client = {
      id: this.allocId(),
      ws,
      name: '',
      ready: false,
      armor: 'Medium',
      team: 0,
      move: null,
      recorder: null,
      lastRespawnAt: 0,
      lastAckTick: -1,
      lastSeen: now,
      msgWindowStart: now,
      msgCount: 0,
      rttMs: 0,
      viewTicks: new Map(),
      newestSeq: -1,
      packetsExpected: 0,
      packetsLost: 0,
      lossPermille: 0,
      kills: 0,
      deaths: 0,
    };
    this.clients.set(client.id, client);
    ws.on('message', (data: RawData, isBinary: boolean) => this.onMessage(client, data, isBinary));
    ws.on('close', () => {
      if (this.clients.delete(client.id) && client.ready) {
        this.saveRecording(client, 'left');
        this.log.info('player left', { id: client.id, name: client.name });
        this.broadcastRoster();
      }
    });
    ws.on('error', (err) => this.log.warn('socket error', { id: client.id, err: String(err) }));
  }

  /** Ids fit in one byte on the wire; reuse freed ones. */
  private allocId(): number {
    for (let i = 0; i < 255; i++) {
      const id = ((this.nextId - 1 + i) % 255) + 1;
      if (!this.clients.has(id)) {
        this.nextId = (id % 255) + 1;
        return id;
      }
    }
    throw new Error('no free player ids');
  }

  private onMessage(c: Client, data: RawData, isBinary: boolean): void {
    const now = performance.now();
    c.lastSeen = now;
    if (now - c.msgWindowStart >= 1000) {
      c.msgWindowStart = now;
      c.msgCount = 0;
    }
    if (++c.msgCount > this.net.maxMessagesPerSecond) return this.kick(c, 'message flood');
    if (isBinary) {
      if (!c.ready) return this.kick(c, 'hello required first');
      const buf = Array.isArray(data) ? Buffer.concat(data) : Buffer.from(data as ArrayBuffer);
      const pkt = decodeInput(buf, INPUT_REDUNDANCY);
      if (!pkt) return this.kick(c, 'malformed input');
      return this.onInput(c, pkt, now);
    }
    const msg = decodeClient(data.toString());
    if (!msg) return this.kick(c, 'malformed message');
    this.handle(c, msg);
  }

  private onInput(c: Client, pkt: InputPacket, now: number): void {
    // Round trip: when did we send the snapshot this packet says is the newest it has?
    const sent = this.snapshotSentAt.get(pkt.lastSnapshotTick);
    if (sent !== undefined) {
      const sample = now - sent;
      c.rttMs = c.rttMs === 0 ? sample : c.rttMs + (sample - c.rttMs) * 0.1;
    }
    const newest = pkt.frames[pkt.frames.length - 1]!.seq;
    if (c.newestSeq === -1) {
      c.packetsExpected++;
    } else if (seqNewer(newest, c.newestSeq)) {
      const gap = (newest - c.newestSeq) & 0xffff;
      c.packetsExpected += gap;
      c.packetsLost += gap - 1;
    }
    if (c.newestSeq === -1 || seqNewer(newest, c.newestSeq)) c.newestSeq = newest;
    // The view tick belongs to the newest frame; the client's view advanced one tick per
    // input, so a redundant copy k frames older was fired looking k ticks earlier.
    for (const f of pkt.frames) {
      if (c.viewTicks.has(f.seq)) continue;
      c.viewTicks.set(f.seq, pkt.viewTick - ((newest - f.seq) & 0xffff));
    }
    while (c.viewTicks.size > 240) c.viewTicks.delete(c.viewTicks.keys().next().value!);
    c.move!.receive(pkt.frames);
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
        const wsum = weaponsChecksum();
        if (msg.weaponsChecksum !== undefined && msg.weaponsChecksum !== wsum) {
          return this.kick(c, 'weapon data mismatch: update your client');
        }
        c.ready = true;
        c.armor = armor;
        c.name = msg.name.trim() || `Player${c.id}`;
        c.team = this.smallerTeam();
        const spawn = this.spawnFor(c);
        c.move = new MovementAuthority(params, this.world, spawn, {
          dt: 1 / this.net.tickRate,
          owner: c.id,
          health: armorCombat(armor).health,
        });
        if (this.opts.recordDir) {
          c.recorder = new InputRecorder(this.map.def.id, armor, c.id, this.net.tickRate, params);
          c.recorder.begin(c.move.sim);
        }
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
          weaponsChecksum: wsum,
        });
        this.log.info('player joined', { id: c.id, name: c.name, team: c.team, armor });
        this.broadcastRoster();
        return;
      }
      case 'respawn': {
        const now = performance.now();
        if (now - c.lastRespawnAt < RESPAWN_COOLDOWN_MS) return;
        if (!c.move?.sim.combat.alive) return; // dead players wait for the timer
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

  private smallerTeam(): 0 | 1 {
    let a = 0;
    let b = 0;
    for (const o of this.clients.values()) if (o.ready) o.team === 0 ? a++ : b++;
    return a <= b ? 0 : 1;
  }

  /** Team spawn point farthest from the nearest living enemy. */
  private spawnFor(c: Client): Vec3Tuple {
    const spawns = this.map.spawns.filter((s) => s.team === c.team);
    const list = spawns.length > 0 ? spawns : this.map.spawns;
    const enemies: [number, number, number][] = [];
    for (const o of this.clients.values()) {
      if (o.team !== c.team && o.move?.sim.combat.alive)
        enemies.push([o.move.state.px, o.move.state.py, o.move.state.pz]);
    }
    let best = list[c.id % list.length]!.position;
    if (enemies.length) {
      let bestD = -1;
      for (const s of list) {
        const d = Math.min(
          ...enemies.map((e) =>
            Math.hypot(e[0] - s.position[0], e[1] - s.position[1], e[2] - s.position[2]),
          ),
        );
        if (d > bestD) {
          bestD = d;
          best = s.position;
        }
      }
    }
    return [...best];
  }

  private respawn(c: Client): void {
    if (!c.move) return;
    this.saveRecording(c, 'respawn');
    c.move.respawn(this.spawnFor(c));
    c.recorder?.begin(c.move.sim);
    this.events.push({ k: 'spawn', id: c.id });
  }

  private saveRecording(c: Client, note: string): void {
    if (!c.recorder || !c.move || c.recorder.length === 0 || !this.opts.recordDir) return;
    const rec = c.recorder.finish(c.move.sim, `${c.name}: ${note}`);
    this.recordings.push(rec);
    if (this.recordings.length > 20) this.recordings.shift();
    try {
      mkdirSync(this.opts.recordDir, { recursive: true });
      writeFileSync(
        `${this.opts.recordDir}/player${c.id}-life${c.move.life}-${Date.now()}.json`,
        JSON.stringify(rec),
      );
    } catch (e) {
      this.log.warn('recording not saved', { err: String(e) });
    }
  }

  private broadcastRoster(): void {
    const players = [...this.clients.values()]
      .filter((c) => c.ready)
      .map((c) => ({ id: c.id, name: c.name, team: c.team, armor: c.armor }));
    const raw = encode({ t: 'roster', players });
    for (const c of this.clients.values()) if (c.ready) this.sendRaw(c, raw);
  }

  private send(c: Client, msg: ServerMsg): void {
    this.sendRaw(c, encode(msg));
  }

  private sendRaw(c: Client, data: string | ArrayBuffer): void {
    if (c.ws.readyState !== c.ws.OPEN) return;
    c.ws.send(data);
    this.bytesWindow.bytes += typeof data === 'string' ? data.length : data.byteLength;
  }

  private kick(c: Client, reason: string): void {
    this.kicked++;
    this.log.warn('kick', { id: c.id, reason });
    this.send(c, { t: 'reject', reason });
    c.ws.close(4000, reason.slice(0, 100));
    const wasReady = c.ready;
    this.clients.delete(c.id);
    if (wasReady) this.broadcastRoster();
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

const round2 = (v: number) => Math.round(v * 100) / 100;
