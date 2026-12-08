import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { timingSafeEqual } from 'node:crypto';
import { WebSocketServer, type RawData, type WebSocket } from 'ws';
import { ServicesLink } from '@spectrum/services/client';
import type { AgonesSdk } from './agones.js';
import {
  ChatGate,
  InputWatch,
  KICK_BAN_MS,
  KickVotes,
  ReportLimits,
  TempBans,
  cleanChat,
  kickVotesNeeded,
} from './fairPlay.js';
import {
  RANGE_RULES,
  RANGE_SPOTS,
  dummyInput,
  placeSpot,
  rangeOrigin,
  spotName,
  type RangeSpot,
} from './range.js';
import {
  quantizeYaw,
  BUILD_VERSION,
  ARENA_MAPS,
  ArenaGame,
  CTF_MAPS,
  CtfBot,
  isArenaMap,
  botLoadout,
  CtfGame,
  DEPLOYABLES,
  PACKS,
  FLAG_PROJECTILE_FAST_FORWARD,
  FLAG_VOICE,
  FLAG_CHAT,
  FLAG_SELF_SPLASH_PREDICTION,
  type SelfHit,
  FixedStep,
  Flags,
  HitboxHistory,
  INPUT_REDUNDANCY,
  InputRecorder,
  MATCH_PHASE_NAMES,
  Maps,
  mapDef,
  mapIdFor,
  splitMapId,
  MatchPhase,
  MovementAuthority,
  PROTOCOL_VERSION,
  STRUCTURE_ID_BASE,
  SnapshotEncoder,
  MAX_VOTE_MAPS,
  type NetMatch,
  type NetScore,
  WEAPONS,
  WeaponKind,
  activeLoadout,
  applyChange,
  armorDef,
  armorMovement,
  cleanLoadout,
  damageTaken,
  decodeClient,
  decodeInput,
  defaultLoadout,
  encode,
  loadMap,
  loadoutMovement,
  loadoutTablesChecksum,
  movementChecksum,
  netConfig,
  packPlayer,
  seqNewer,
  spawnProjectile,
  splash,
  stepProjectile,
  traceHitscan,
  validateLoadout,
  loadoutFlagsReason,
  WEAPON_FLAGS,
  weaponId,
  weaponsChecksum,
  worldFromMap,
  MoveMode,
  type ArmorClass,
  type BotRole,
  type BotView,
  type ClientMsg,
  type CtfEvent,
  type CtfRules,
  type ArenaRules,
  type GameEvent,
  type GamePlayer,
  type Impact,
  type InputPacket,
  type InputRecording,
  type LoadedMap,
  type Loadout,
  type MarkKind,
  type MatchMsg,
  type MoveWorld,
  type NetFlag,
  type NetPlayer,
  type NetProjectile,
  type NetRow,
  type NetStructure,
  type Projectile,
  type QuickKey,
  type ServerMsg,
  type Shot,
  type Target,
  type Vec3Tuple,
  VEHICLE_FLAGS,
  VEHICLE_ID_BASE,
  VEHICLES,
  vehicleId,
  type ExternalChange,
} from '@spectrum/core';
import { VehicleSystem, type Rider, type VehicleHost } from './vehicles.js';
import { silentLogger, type Logger } from './log.js';
import { Telemetry, type MatchSummary } from './telemetry.js';

/** Matchmaking pools a server can belong to. */
export type ServerPool = 'standard' | 'new' | 'controller';

/**
 * One player's connection as the server sees it: a WebSocket on a dedicated server, a WebRTC
 * data channel or an in-tab port when a player's browser hosts the match (Sprint 10).
 */
export interface PlayerSocket {
  send(data: string | ArrayBuffer | Uint8Array): void;
  close(code?: number, reason?: string): void;
  readonly open: boolean;
}

/** What the transport calls into after `GameServer.connect`. */
export interface PlayerLink {
  /** A text frame (JSON) or a binary frame (input packet). */
  message(data: string | ArrayBuffer | Uint8Array): void;
  /** The transport closed. */
  close(): void;
}

/** A ws binary frame as bytes (ws may hand over a Buffer, an ArrayBuffer or fragments). */
function rawBytes(data: RawData): Uint8Array {
  if (Array.isArray(data)) return Buffer.concat(data);
  return data instanceof ArrayBuffer ? new Uint8Array(data) : data;
}

/** `process` is missing when the server runs in a browser (player-hosted matches). */
const proc = (globalThis as { process?: NodeJS.Process }).process;

export interface GameServerOptions {
  port?: number;
  host?: string;
  mapId?: string;
  flags?: Flags;
  log?: Logger;
  net?: Partial<NetRow>;
  /** Directory for input recordings written when players leave (off when unset). */
  recordDir?: string;
  /**
   * Admin API token (community servers): GET /admin/players, POST /admin/kick, /admin/ban,
   * /admin/map, /admin/say with `Authorization: Bearer <token>`. Empty or unset: no admin API.
   */
  adminToken?: string;
  /** Fill the server with in-process bots up to this many players (0: no bots). */
  bots?: number;
  /**
   * Weapon and vehicle test range: target dummies in front of team 0's base, a match that
   * never ends, turrets that ignore the dummies (range.ts). Bots are replaced by the dummies.
   */
  range?: boolean;
  /** Override CTF rules (tests use short matches). */
  ctf?: Partial<CtfRules>;
  /** Arena rule overrides (arena maps only). */
  arena?: Partial<ArenaRules>;
  /** Maps in the end-of-match vote (default: every CTF map). */
  mapPool?: string[];
  /**
   * Matchmaking pool (Sprint 9): 'new' is the protected new-player pool (quick play sends
   * accounts with few matches here; bots fill it), 'controller' the controller-only pool
   * (the only servers where aim assist works). Default 'standard'.
   */
  pool?: ServerPool;
  /**
   * Leave out base structures (generators, stations, turrets, sensors; flags stay). The
   * network suite uses it to measure netcode alone: turrets near the spawns push targets
   * after a shot is fired, which no client can predict.
   */
  noStructures?: boolean;
  /** Added to every bot's seed: different bot matches from the same server setup (reports). */
  botSeed?: number;
  /** Directory for per-match telemetry summaries, one JSON line per match (off when unset). */
  telemetryDir?: string;
  /** Called with every gameplay event as it goes out (tests, tools). */
  onEvent?: (e: GameEvent) => void;
  /**
   * Online services (Sprint 8): register in the server browser, accept players by join ticket,
   * upload match results, receive bans. Off when unset (LAN, tests, local play).
   */
  online?: OnlineOptions;
  /** Agones SDK (Sprint 8): Ready, health, self-allocation, shutdown after the session. */
  agones?: AgonesSdk;
  /** The session is over (Agones shutdown sent): stop and exit. */
  onSessionOver?: () => void;
  /** STUN/TURN servers handed to voice clients (ICE_SERVERS). */
  iceServers?: { urls: string | string[]; username?: string; credential?: string }[];
  /** Behind a TLS proxy: take the player's address from X-Forwarded-For. */
  trustProxy?: boolean;
}

export interface OnlineOptions {
  /** Services base URL. */
  url: string;
  /** Fleet key (official servers) or community key (`csk_...`). */
  key: string;
  /** Preferred server id (official: the Agones GameServer name). */
  id?: string;
  name: string;
  region: string;
  /** Address players connect to, as the browser sees it (ws:// or wss://). */
  address: string;
  /** Refuse players without a valid join ticket (default true). */
  requireTicket?: boolean;
}

interface Client {
  id: number;
  /** null for in-process bots. */
  ws: PlayerSocket | null;
  bot: CtfBot | null;
  name: string;
  ready: boolean;
  team: 0 | 1;
  /** Loadout of the current life. */
  loadout: Loadout;
  /** Loadout to apply at the next respawn (chosen while dead or away from a station). */
  nextLoadout: Loadout | null;
  /** Authoritative player simulation; created on hello. */
  move: MovementAuthority | null;
  recorder: InputRecorder | null;
  encoder: SnapshotEncoder;
  lastRespawnAt: number;
  lastSeen: number;
  /** Sent an input: loaded and playing (until then the longer loading timeout applies). */
  sentInput: boolean;
  msgWindowStart: number;
  msgCount: number;
  /** Smoothed round trip measured from input packets' lastSnapshotTick (ms). */
  rttMs: number;
  /** Ping shown on the scoreboard (moves in steps). */
  pingShown: number;
  /** View tick of the newest input packet, per input sequence (for lag-compensated hitscan). */
  viewTicks: Map<number, number>;
  /** Input packet loss accounting (one packet per input frame). */
  newestSeq: number;
  packetsExpected: number;
  packetsLost: number;
  lossPermille: number;
  /** Services account (from the join ticket); 0 for bots and ticketless players. */
  account: number;
  /** Party id from the ticket: parties play on one team. 0 when alone. */
  party: number;
  /** Tick the player joined (play time for profiles). */
  joinTick: number;
  midairKills: number;
  /** Remote address (vote-kick bans). */
  ip: string;
  /** performance.now() at join (vote-kick eligibility). */
  joinedAt: number;
  chat: ChatGate;
  /** performance.now() of the last world ping. */
  lastMark: number;
  /** Voice chat switched on. */
  voice: boolean;
}

export interface ServerStats {
  version: string;
  map: string;
  tick: number;
  tickRate: number;
  players: number;
  bots: number;
  uptimeSec: number;
  /** V8 heap in use and resident set (MB): the soak watches them for growth. */
  heapUsedMB: number;
  rssMB: number;
  avgTickMs: number;
  /** 99th percentile tick time over the last 600 ticks (10 s). */
  p99TickMs: number;
  maxTickMs: number;
  /**
   * The server process's own CPU time per tick (user + system, `process.cpuUsage`), capped at
   * the tick's wall time. Unlike the wall-clock figures it leaves out time the process spent
   * waiting for a core, so it judges the server rather than a busy test machine.
   */
  p99TickCpuMs: number;
  avgTickCpuMs: number;
  /** Ticks per second actually achieved over the last measurement window. */
  achievedTickRate: number;
  kicked: number;
  projectiles: number;
  kills: number;
  /** Outgoing bytes per second over the last second (all clients). */
  bytesOutPerSec: number;
  /** Average snapshot size over the last second (bytes). */
  avgSnapshotBytes: number;
  phase: string;
  captures: [number, number];
  power: [boolean, boolean];
  matchesPlayed: number;
  flagTakes: number;
  structuresDestroyed: number;
  structuresRestored: number;
  /** Vehicles in play, seats taken, and launches, wrecks and roadkills so far. */
  vehicles: number;
  vehicleRiders: number;
  vehiclesSpawned: number;
  vehiclesDestroyed: number;
  roadkills: number;
}

/** Minimum time between respawn requests (ms). */
const RESPAWN_COOLDOWN_MS = 1000;
/** Below this height a player has fallen out of the world and is respawned. */
const KILL_HEIGHT = -50;
/** Projectiles farther than this from a client are left out of its snapshots (fogged out anyway). */
const RELEVANT_PROJECTILE_M2 = 300 * 300;
/** Projectile fast-forward cap (ms): the plan's 150 ms. */
const MAX_FAST_FORWARD_MS = 150;
/** Lag compensation never rewinds further than this (ms). */
const MAX_REWIND_MS = 400;
/** Scoreboard broadcast interval (ticks at 60 Hz: 3 s). */

const BOT_NAMES = [
  'Ash',
  'Birch',
  'Cinder',
  'Dune',
  'Ember',
  'Frost',
  'Gale',
  'Haze',
  'Iris',
  'Jade',
  'Kestrel',
  'Lumen',
  'Moss',
  'Nova',
  'Onyx',
  'Pike',
  'Quill',
  'Rook',
  'Sable',
  'Tarn',
  'Umber',
  'Vale',
  'Wren',
  'Yarrow',
  'Zephyr',
  'Alder',
  'Brook',
  'Comet',
  'Drift',
  'Echo',
  'Flint',
  'Grove',
];

/**
 * Headless authoritative game server: runs the fixed 60 Hz loop, simulates
 * every player from their input frames (clients never send positions or
 * damage), owns projectiles, hit detection, base structures and the CTF
 * match, runs in-process bots, broadcasts delta-compressed snapshots and JSON
 * events, and serves health/status endpoints for orchestration.
 */
/**
 * Loaded maps, shared by every server in the process: a map is read-only once
 * loaded (worlds copy what they need), and loading one costs up to a second.
 */
const loadedMaps = new Map<string, LoadedMap>();

export class GameServer {
  map: LoadedMap;
  world: MoveWorld;
  game: CtfGame;
  readonly net: NetRow;
  readonly flags: Flags;
  readonly mapPool: string[];
  private readonly log: Logger;
  private readonly clock: FixedStep;
  private http: Server | null = null;
  private wss: WebSocketServer | null = null;
  private clients = new Map<number, Client>();
  private nextId = 1;
  private loop: NodeJS.Timeout | null = null;
  private last = 0;
  private startedAt = 0;
  private link: ServicesLink | null = null;
  private kickVotes = new KickVotes();
  private inputWatch = new InputWatch();
  /** Server-side cheat flags raised this session (tests, /status). */
  readonly fairPlayFlags: { id: number; name: string; check: string; replay: string }[] = [];
  private tempBans = new TempBans();
  private reportLimits = new ReportLimits();
  /** Recent chat lines (attached to reports). */
  private chatLog: { from: number; text: string; at: number }[] = [];
  private tickTimes: number[] = [];
  private tickCpuTimes: number[] = [];
  private maxTickMs = 0;
  private p99Cache = { at: 0, value: 0 };
  private rateWindow = { start: 0, ticks: 0, rate: 0 };
  private bytesWindow = { start: 0, bytes: 0, rate: 0, snapBytes: 0, snaps: 0, avgSnap: 0 };
  private kicked = 0;
  private kills = 0;
  private counters = { matches: 0, flagTakes: 0, destroyed: 0, restored: 0 };
  private snapshotEvery: number;
  private projectiles: Projectile[] = [];
  /** Per projectile: how many ticks back its direct hits are judged (the shooter's view). */
  private shotRewind = new Map<number, number>();
  private history = new HitboxHistory(60);
  private events: GameEvent[] = [];
  /** performance.now() when each recent snapshot tick was sent (RTT measurement). */
  private snapshotSentAt = new Map<number, number>();
  private botCounter = 0;
  /** Range mode: each dummy's spot, facing and input sequence, by client id. */
  private dummies = new Map<number, { spot: RangeSpot; at: Vec3Tuple; yaw: number; seq: number }>();
  readonly recordings: InputRecording[] = [];
  /** Telemetry for the match in progress (TDD 11). */
  readonly telemetry: Telemetry;
  /** Summaries of the matches this server has finished, newest last (at most 20). */
  readonly matchSummaries: MatchSummary[] = [];
  /** Vehicles (Sprint 7). */
  readonly vehicles: VehicleSystem;
  /** Shots the vehicle system fired this tick (gunner seats). */
  private vehicleShots: { c: Client; shot: Shot }[] = [];

  constructor(private readonly opts: GameServerOptions = {}) {
    this.net = { ...netConfig(), ...opts.net };
    this.flags = opts.flags ?? new Flags();
    this.log = opts.log ?? silentLogger;
    this.clock = new FixedStep(this.net.tickRate);
    this.snapshotEvery = Math.max(1, Math.round(this.net.tickRate / this.net.snapshotRate));
    // Player-count variants: a map id without one becomes this server's size (`map@16`).
    const requested = opts.mapId ?? 'test_terrain';
    const mapId = this.sized(requested);
    this.mapPool = (
      opts.mapPool ??
      (CTF_MAPS.includes(splitMapId(requested).base)
        ? CTF_MAPS
        : ARENA_MAPS.includes(requested)
          ? ARENA_MAPS
          : [requested])
    ).map((id) => this.sized(id));
    this.map = this.loadCached(mapId);
    this.world = worldFromMap(this.map);
    this.game = this.makeGame(opts.range ? { ...opts.ctf, ...RANGE_RULES } : opts.ctf);
    this.telemetry = new Telemetry(mapId);
    this.vehicles = new VehicleSystem(this.vehicleHost());
    this.vehicles.padLookup = (id) => {
      const s = this.game.structures.find((st) => st.id === id);
      return s ? [s.x, s.z] : null;
    };
    // Load the vote maps now, so changing map at the end of a match doesn't stall the loop.
    for (const id of this.mapPool) this.loadCached(id);
  }

  /** The server as the vehicle system sees it. */
  private vehicleHost(): VehicleHost {
    return {
      tickRate: this.net.tickRate,
      world: () => this.world,
      rider: (id) => {
        const c = this.clients.get(id);
        return c ? this.rider(c) : null;
      },
      riders: () => {
        const out: Rider[] = [];
        for (const c of this.clients.values()) {
          const r = this.rider(c);
          if (r) out.push(r);
        }
        return out;
      },
      seated: (id) => {
        const c = this.clients.get(id);
        if (c?.move) c.recorder?.begin(c.move.sim);
      },
      change: (id, change) => this.changePlayer(id, change),
      damagePlayer: (a, v, w, dmg, dvx, dvy, dvz) => this.damage(a, v, w, dmg, dvx, dvy, dvz, true),
      blast: (owner, weapon, x, y, z) => {
        const p: Projectile = {
          id: -1,
          owner,
          weapon,
          age: 0,
          x,
          y,
          z,
          vx: 0,
          vy: 0,
          vz: 0,
          alive: false,
        };
        this.explode({ projectile: p, x, y, z, direct: -1, expired: false }, this.targets());
      },
      fire: (shooter, shot) => {
        const c = this.clients.get(shooter);
        if (c) this.vehicleShots.push({ c, shot });
      },
      event: (e) => {
        if (e.k === 'vehicle' && e.action === 'destroyed') this.telemetry.vehicleDestroyed(e.kind);
        this.events.push(e);
      },
    };
  }

  /** A connected player as a potential vehicle rider. */
  private rider(c: Client): Rider | null {
    const m = c.move;
    if (!c.ready || !m) return null;
    return {
      id: c.id,
      team: c.team,
      sim: m.sim,
      input: m.lastInput,
      radius: m.params.radius,
      height: m.params.height,
      mass: m.params.mass,
    };
  }

  /** A recorded server-side change to a player's sim. */
  private changePlayer(id: number, change: Omit<ExternalChange, 'step'>): void {
    const c = this.clients.get(id);
    const m = c?.move;
    if (!c || !m) return;
    c.recorder?.change(change);
    applyChange(m.sim, change, armorDef(c.loadout.armor).respawnTicks, m.maxHealth);
  }

  /** The match for the current map: Arena rules on arena maps, else Capture the Flag. */
  private makeGame(ctf: Partial<CtfRules> | undefined): CtfGame {
    const map = this.gameMap();
    return isArenaMap(map)
      ? new ArenaGame(map, this.world, this.net.tickRate, this.mapPool, this.opts.arena, ctf)
      : new CtfGame(map, this.world, this.net.tickRate, this.mapPool, ctf);
  }

  /** The id of `id` at this server's size: its player-count variant, if it has one. */
  private sized(id: string): string {
    if (splitMapId(id).variant) return id;
    const def = Maps[id];
    return def ? mapIdFor(def, this.net.maxPlayers) : id;
  }

  private loadCached(id: string): LoadedMap {
    let m = loadedMaps.get(id);
    if (!m) {
      const def = mapDef(id);
      if (!def) throw new Error(`Unknown map ${id}`);
      m = loadMap(def);
      loadedMaps.set(id, m);
    }
    return m;
  }

  async start(): Promise<number> {
    this.http = createServer((req, res) => this.handleHttp(req, res));
    this.wss = new WebSocketServer({ server: this.http, maxPayload: this.net.maxMessageBytes });
    this.wss.on('connection', (ws, req) => this.onConnect(ws, req));
    await new Promise<void>((resolve, reject) => {
      this.http!.once('error', reject);
      this.http!.listen(this.opts.port ?? 7777, this.opts.host ?? '0.0.0.0', resolve);
    });
    const port = (this.http.address() as AddressInfo).port;
    await this.begin();
    this.log.info('server started', {
      port,
      map: this.map.def.id,
      checksum: this.map.checksum,
      tickRate: this.net.tickRate,
      bots: this.opts.bots ?? 0,
      version: BUILD_VERSION,
    });
    return port;
  }

  /**
   * Start without listening: the transport is the caller's, which hands each player to
   * `connect` (a match hosted in a player's browser, Sprint 10).
   */
  async startEmbedded(): Promise<void> {
    await this.begin();
    this.log.info('server started (embedded)', {
      map: this.map.def.id,
      tickRate: this.net.tickRate,
      bots: this.opts.bots ?? 0,
      version: BUILD_VERSION,
    });
  }

  private async begin(): Promise<void> {
    this.startedAt = performance.now();
    this.last = this.startedAt;
    this.rateWindow.start = this.startedAt;
    this.bytesWindow.start = this.startedAt;
    this.fillBots();
    if (this.opts.online) await this.startOnline(this.opts.online);
    if (this.opts.agones)
      await this.opts.agones
        .ready()
        .catch((e) => this.log.warn('agones ready failed', { error: String(e) }));
    // Timer fires faster than the tick rate; FixedStep decides how many ticks are due.
    this.loop = setInterval(() => this.update(), Math.max(1, Math.floor(500 / this.net.tickRate)));
  }

  async stop(reason = 'server shutting down'): Promise<void> {
    if (this.loop) clearInterval(this.loop);
    this.loop = null;
    await this.link?.stop();
    this.link = null;
    for (const c of this.clients.values()) {
      this.saveRecording(c, 'server stopped');
      this.send(c, { t: 'reject', reason });
      c.ws?.close(1001, reason);
    }
    this.clients.clear();
    await new Promise<void>((r) => (this.wss ? this.wss.close(() => r()) : r()));
    await new Promise<void>((r) => (this.http ? this.http.close(() => r()) : r()));
    this.log.info('server stopped', { reason });
  }

  stats(): ServerStats {
    const n = this.tickTimes.length || 1;
    const ready = [...this.clients.values()].filter((c) => c.ready);
    return {
      version: BUILD_VERSION,
      map: this.map.def.id,
      tick: this.clock.tick,
      tickRate: this.net.tickRate,
      players: ready.length,
      bots: ready.filter((c) => c.bot).length,
      uptimeSec: (performance.now() - this.startedAt) / 1000,
      heapUsedMB: proc?.memoryUsage ? proc.memoryUsage().heapUsed / 1048576 : 0,
      rssMB: proc?.memoryUsage ? proc.memoryUsage.rss() / 1048576 : 0,
      avgTickMs: this.tickTimes.reduce((a, b) => a + b, 0) / n,
      p99TickMs: percentile(this.tickTimes, 0.99),
      maxTickMs: this.maxTickMs,
      p99TickCpuMs: percentile(this.tickCpuTimes, 0.99),
      avgTickCpuMs: this.tickCpuTimes.reduce((a, b) => a + b, 0) / (this.tickCpuTimes.length || 1),
      achievedTickRate: this.rateWindow.rate,
      kicked: this.kicked,
      projectiles: this.projectiles.length,
      kills: this.kills,
      bytesOutPerSec: this.bytesWindow.rate,
      avgSnapshotBytes: this.bytesWindow.avgSnap,
      phase: MATCH_PHASE_NAMES[this.game.phase],
      captures: [...this.game.captures],
      power: [...this.game.power],
      matchesPlayed: this.counters.matches,
      flagTakes: this.counters.flagTakes,
      structuresDestroyed: this.counters.destroyed,
      structuresRestored: this.counters.restored,
      vehicles: this.vehicles.vehicles.size,
      vehicleRiders: [...this.vehicles.vehicles.values()].reduce(
        (a, v) => a + v.seats.filter((x) => x >= 0).length,
        0,
      ),
      vehiclesSpawned: this.vehicles.counters.spawned,
      vehiclesDestroyed: this.vehicles.counters.destroyed,
      roadkills: this.vehicles.counters.roadkills,
    };
  }

  /** Test hook: the authoritative simulation of a player. */
  player(id: number): MovementAuthority | null {
    return this.clients.get(id)?.move ?? null;
  }

  /** Test hook: run ticks now, synchronously (no timer, no real time). */
  simulate(ticks: number): void {
    this.fillBots();
    for (let i = 0; i < ticks; i++) {
      this.tick(this.clock.tick);
      this.clock.tick++;
    }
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

  /** Test hook: an in-process player the test drives through player(id).receive(). */
  addPuppet(name = 'Puppet', armor: ArmorClass = 'Medium'): number {
    const id = this.allocId();
    const c = this.newClient(id, null);
    this.clients.set(id, c);
    this.join(c, name, defaultLoadout(armor));
    return id;
  }

  /** Test hook: handle a client message as if this player sent it. */
  message(id: number, msg: ClientMsg): void {
    const c = this.clients.get(id);
    if (c) this.handle(c, msg);
  }

  /** Test hook: the team a player is on. */
  teamOfPlayer(id: number): 0 | 1 | -1 {
    return this.clients.get(id)?.team ?? -1;
  }

  /** Test hook: ids of in-process bots. */
  botIds(): number[] {
    return [...this.clients.values()].filter((c) => c.bot).map((c) => c.id);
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
    const bw = this.bytesWindow;
    if (now - bw.start >= 1000) {
      bw.rate = (bw.bytes * 1000) / (now - bw.start);
      bw.avgSnap = bw.snaps ? bw.snapBytes / bw.snaps : 0;
      bw.start = now;
      bw.bytes = bw.snapBytes = bw.snaps = 0;
    }
  }

  private tick(tick: number): void {
    const t0 = performance.now();
    const cpu0 = proc?.cpuUsage?.();
    const dt = 1 / this.net.tickRate;

    // 0. Bots decide their inputs from what they can see.
    this.thinkBots(tick);

    // 1. Players: apply queued inputs, collect shots.
    const shots: { c: Client | null; shot: Shot }[] = [];
    for (const c of this.clients.values()) {
      const m = c.move;
      if (!m) continue;
      const fired: Shot[] = [];
      m.tick((e, f) => {
        c.recorder?.step(m.sim, f);
        if (e.selfHits) for (const h of e.selfHits) this.selfHit(c, h);
        if (e.leftVehicle) this.vehicles.driverLeft(c.id, e.leftVehicle);
        if (e.useRequest) {
          const r = this.rider(c);
          if (r) this.vehicles.use(r);
        }
        if (e.seatRequest >= 0) {
          const r = this.rider(c);
          if (r) this.vehicles.switchSeat(r, e.seatRequest);
        }
      }, fired);
      for (const shot of fired) {
        shots.push({ c, shot });
        this.telemetry.shot(shot.weapon);
      }
      const st = m.state;
      if (!(st.py > KILL_HEIGHT) || !Number.isFinite(st.px + st.pz)) this.kill(c, c.id, -1);
      const cb = m.sim.combat;
      // The death timer counts down inside the simulation (stepCombat).
      if (!cb.alive && cb.respawnTicks <= 0 && this.game.canRespawn()) this.respawn(c);
    }

    // 1b. Vehicles: unpiloted ones move, riders follow their seats, gunners fire, roadkills.
    this.vehicles.step(tick, dt);
    for (const vs of this.vehicleShots) {
      shots.push(vs);
      this.telemetry.shot(vs.shot.weapon);
    }
    this.vehicleShots = [];

    // 2. Game rules: flags, captures, the match clock; turrets pick targets and fire.
    const gps = this.gamePlayers();
    for (const e of this.game.step(gps)) this.onGameEvent(e);
    const turretShots: Shot[] = [];
    this.game.stepTurrets(
      this.dummies.size ? gps.filter((p) => !this.dummies.has(p.id)) : gps,
      turretShots,
    );
    for (const shot of turretShots) shots.push({ c: null, shot });
    const targets = this.targets();

    // 3. Existing projectiles fly; impacts explode.
    for (const p of this.projectiles) this.stepShot(p, tick, 0, targets, dt);

    // 4. New shots: projectiles fast-forwarded by the shooter's latency, hitscan rewound.
    for (const { c, shot } of shots) {
      const def = WEAPONS[shot.weapon]!;
      if (def.kind === WeaponKind.Projectile) {
        const p = spawnProjectile(shot);
        this.projectiles.push(p);
        if (!c) continue; // turrets: server-side shooters, nothing to compensate
        const ff = this.flags.get(FLAG_PROJECTILE_FAST_FORWARD.name)
          ? Math.round((Math.min(c.rttMs, MAX_FAST_FORWARD_MS) / 1000) * this.net.tickRate)
          : 0;
        // The shooter fired at players drawn `lag` ticks in the past. A projectile that is
        // `ff` ticks older than its server time should meet them `lag - ff` ticks back.
        const lag = tick - this.viewTickFor(c, shot, tick);
        this.shotRewind.set(p.id, Math.max(0, lag - ff));
        for (let i = 0; i < ff && p.alive; i++) this.stepShot(p, tick, ff - i, targets, dt);
      } else if (c) {
        this.hitscan(c, shot, tick, targets);
      }
    }
    for (const p of this.projectiles) if (!p.alive) this.shotRewind.delete(p.id);
    this.projectiles = this.projectiles.filter((p) => p.alive);

    // 5. Remember player hitboxes for lag compensation.
    this.history.record(tick, this.playerTargets().concat(this.vehicles.targets()));

    // Events go out with the snapshots (30 Hz), each client only the ones that concern it.
    if (this.events.length && tick % this.snapshotEvery === 0) {
      this.flushEvents(tick);
    }
    if (tick % this.snapshotEvery === 0) this.broadcastSnapshot(tick);
    if (tick % this.net.tickRate === 0) {
      this.checkTimeouts();
      this.fillBots();
      this.agonesTick();
      this.checkKickVotes();
      this.checkInputRates();
    }
    const ms = performance.now() - t0;
    this.tickTimes.push(ms);
    if (this.tickTimes.length > 600) this.tickTimes.shift();
    // In a browser there is no CPU clock: the wall time stands in.
    const cpu = cpu0 ? proc!.cpuUsage(cpu0) : { user: ms * 1000, system: 0 };
    // Process-wide CPU time, capped at the tick's wall time: the tick runs on one thread, so
    // anything beyond its wall time is other threads (V8's background compilers), which on a
    // two-core CI runner can land inside a tick's window. (Per-thread CPU clocks are too coarse
    // on some kernels: 4 ms steps.)
    this.tickCpuTimes.push(Math.min((cpu.user + cpu.system) / 1000, ms));
    if (this.tickCpuTimes.length > 600) this.tickCpuTimes.shift();
    if (ms > this.maxTickMs) this.maxTickMs = ms;
  }

  // ---------------------------------------------------------------- game

  private gamePlayers(): GamePlayer[] {
    const out: GamePlayer[] = [];
    for (const c of this.clients.values()) {
      const m = c.move;
      if (!c.ready || !m) continue;
      const s = m.state;
      out.push({
        id: c.id,
        team: c.team,
        alive: m.sim.combat.alive,
        x: s.px,
        y: s.py,
        z: s.pz,
        vx: s.vx,
        vy: s.vy,
        vz: s.vz,
        height: m.params.height,
        jammed: PACKS[c.loadout.pack]?.jammer === 1,
        mounted: m.sim.seat.vid >= 0,
      });
    }
    return out;
  }

  private onGameEvent(e: CtfEvent): void {
    switch (e.k) {
      case 'carry': {
        const c = this.clients.get(e.id);
        const m = c?.move;
        if (!c || !m) return;
        const change = { dvx: 0, dvy: 0, dvz: 0, damage: 0, carry: e.on };
        c.recorder?.change(change);
        applyChange(m.sim, change, armorDef(c.loadout.armor).respawnTicks, m.maxHealth);
        return;
      }
      case 'flag':
        if (e.action === 'take') {
          this.counters.flagTakes++;
          this.telemetry.flagTake();
        }
        this.events.push({ k: 'flag', team: e.team, action: e.action, by: e.by });
        this.log.info('flag', { team: e.team, action: e.action, by: e.by });
        return;
      case 'structure':
        if (e.online) this.counters.restored++;
        else {
          this.counters.destroyed++;
          this.telemetry.structureDestroyed();
        }
        this.events.push({ k: 'structure', id: e.id, online: e.online, by: e.by });
        this.log.info('structure', { id: e.id, online: e.online, by: e.by });
        return;
      case 'power':
        this.events.push({ k: 'power', team: e.team, on: e.on });
        this.log.info('power', { team: e.team, on: e.on });
        return;
      case 'phase':
        this.log.info('match phase', { phase: MATCH_PHASE_NAMES[e.phase] });
        if (e.phase === MatchPhase.Playing) {
          // Everyone starts the match fresh at their base.
          this.projectiles = [];
          this.shotRewind.clear();
          this.telemetry.reset(this.map.def.id, this.clock.tick);
          this.vehicles.clear();
          this.reportLimits.newMatch();
          for (const c of this.clients.values()) {
            c.joinTick = this.clock.tick;
            c.midairKills = 0;
            if (c.move) this.respawn(c);
          }
        } else if (e.phase === MatchPhase.Ended) {
          this.counters.matches++;
          this.log.info('match ended', {
            captures: this.game.captures,
            winner: this.game.winner(),
          });
          this.endMatchTelemetry();
        }
        return;
      case 'nextMap':
        this.changeMap(e.mapId);
        return;
      case 'round': {
        this.events.push({ ...e });
        this.log.info('round', { round: e.round, state: e.state, winner: e.winner });
        const forced = this.game.forcedLoadout();
        if (e.state === 'freeze' && forced) {
          // Everyone starts the round fresh, in the round's loadout.
          this.projectiles = [];
          for (const c of this.clients.values()) {
            if (!c.move) continue;
            this.respawn(c);
          }
        }
        return;
      }
    }
  }

  /**
   * Send this batch of events. Effects with a position (explosions, tracers) go only to
   * clients within the projectile relevance range or involved in them; hits and repairs
   * only to the two players involved. Kills, flags, structures, power and the rest go to
   * everyone (kill feed, HUD). Measured with 32 players: tracers from the whole map were
   * half of every client's downstream before this.
   */
  private flushEvents(tick: number): void {
    const all = this.events;
    this.events = [];
    if (this.opts.onEvent) for (const e of all) this.opts.onEvent(e);
    const everyone: GameEvent[] = [];
    const local: GameEvent[] = [];
    for (const e of all) {
      if (e.k === 'boom' || e.k === 'trace' || e.k === 'hit' || e.k === 'repair') local.push(e);
      else everyone.push(e);
    }
    const shared =
      local.length === 0 && everyone.length ? encode({ t: 'events', tick, e: everyone }) : null;
    for (const c of this.clients.values()) {
      if (!c.ready || !c.ws) continue;
      if (shared) {
        this.sendRaw(c, shared);
        continue;
      }
      const m = c.move?.state;
      const near = (x: number, z: number) =>
        !m || (x - m.px) ** 2 + (z - m.pz) ** 2 <= RELEVANT_PROJECTILE_M2;
      const mine = everyone.slice();
      for (const e of local) {
        switch (e.k) {
          case 'hit':
          case 'repair':
            if (e.a === c.id || e.v === c.id) mine.push(e);
            break;
          case 'trace':
            if (e.a === c.id || e.hit === c.id || near(e.x, e.z) || this.nearPlayer(e.a, m))
              mine.push(e);
            break;
          case 'boom':
            if (Math.floor(e.id / 65536) === c.id || near(e.x, e.z)) mine.push(e);
            break;
        }
      }
      if (mine.length) this.sendRaw(c, encode({ t: 'events', tick, e: mine }));
    }
  }

  /** Whether player `id` is within relevance range of a position (tracer shooters). */
  private nearPlayer(id: number, m: { px: number; pz: number } | undefined): boolean {
    const o = this.clients.get(id)?.move?.state;
    if (!o || !m) return false;
    return (o.px - m.px) ** 2 + (o.pz - m.pz) ** 2 <= RELEVANT_PROJECTILE_M2;
  }

  /** The map as the match sees it (without base structures when `noStructures`). */
  private gameMap(): LoadedMap {
    if (!this.opts.noStructures) return this.map;
    return { ...this.map, structures: this.map.structures.filter((st) => st.kind === 'flag') };
  }

  /** Load another map: rebuild the world and the match, and start everyone a new life there. */
  changeMap(mapId: string): void {
    this.map = this.loadCached(mapId);
    this.world = worldFromMap(this.map);
    this.game = this.makeGame(this.opts.ctf);
    this.projectiles = [];
    this.shotRewind.clear();
    this.vehicles.clear();
    this.history = new HitboxHistory(60);
    this.log.info('map changed', { map: mapId, checksum: this.map.checksum });
    for (const c of this.clients.values()) {
      if (!c.move) continue;
      c.move.setWorld(this.world);
      if (c.bot) c.bot = this.makeBot(c.id, c.team);
      this.send(c, { t: 'map', mapId, terrainChecksum: this.map.checksum, team: c.team });
      this.respawn(c);
    }
  }

  private matchMsg(tick: number): MatchMsg {
    const g = this.game;
    const msg: MatchMsg = {
      t: 'match',
      phase: MATCH_PHASE_NAMES[g.phase],
      tick,
      ticksLeft: g.phaseTicks,
      captures: [...g.captures],
      captureLimit: g.rules.captureLimit,
      power: [...g.power],
    };
    if (g.phase === MatchPhase.Ended) {
      msg.winner = g.winner();
      const votes: Record<string, number> = {};
      for (const m of g.mapPool) votes[m] = 0;
      for (const m of g.votes.values()) votes[m] = (votes[m] ?? 0) + 1;
      msg.votes = votes;
    }
    return msg;
  }

  /** Match state for snapshots (protocol v5): the phase end as a tick, so it rarely changes. */
  private netMatch(tick: number): NetMatch {
    const g = this.game;
    const votes = g.mapPool.slice(0, MAX_VOTE_MAPS).map(() => 0);
    if (g.phase === MatchPhase.Ended)
      for (const m of g.votes.values()) {
        const i = g.mapPool.indexOf(m);
        if (i >= 0 && i < votes.length) votes[i]!++;
      }
    return {
      phase: g.phase,
      endTick: tick + g.phaseTicks,
      captures: [g.captures[0]!, g.captures[1]!],
      captureLimit: g.rules.captureLimit,
      power: [g.power[0]!, g.power[1]!],
      winner: g.phase === MatchPhase.Ended ? g.winner() : -2,
      votes,
    };
  }

  /** The scoreboard for snapshots. Pings move in steps (with hysteresis) so rows stay unchanged. */
  private netScores(): NetScore[] {
    const rows: NetScore[] = [];
    for (const c of this.clients.values()) {
      if (!c.ready) continue;
      if (Math.abs(c.rttMs - c.pingShown) >= 15) c.pingShown = Math.round(c.rttMs);
      rows.push({ id: c.id, ...this.game.credit(c.id), ping: c.pingShown, bot: c.bot !== null });
    }
    return rows;
  }

  // ---------------------------------------------------------------- bots

  private makeBot(id: number, team: 0 | 1): CtfBot {
    const routes = (this.map.def.botRoutes ?? []).map((r) => r.points);
    const skill = 0.35 + ((id * 37) % 50) / 100;
    // Keep each team near half attackers, a quarter defenders, a quarter sappers.
    const mates = [...this.clients.values()].filter((o) => o.bot && o.team === team && o.id !== id);
    const count = (r: BotRole) => mates.filter((o) => o.bot!.role === r).length;
    const n = mates.length + 1;
    const role: BotRole =
      count('attack') < Math.ceil(n * 0.5)
        ? 'attack'
        : count('defend') < Math.ceil(n * 0.25)
          ? 'defend'
          : 'sapper';
    const generatorApproach = ([0, 1] as const).map(
      (t) => this.map.def.bases.find((b) => b.team === t)?.botHints?.generatorApproach ?? [],
    );
    return new CtfBot(this.world, routes, this.botSeedFor(id), { skill, role, generatorApproach });
  }

  /** Keep the player count at the bot target: bots join the smaller team and leave for humans. */
  private fillBots(): void {
    if (this.opts.range) {
      // The range keeps one dummy per spot, whoever else is on.
      let guard = RANGE_SPOTS.length;
      while (this.dummies.size < RANGE_SPOTS.length && guard-- > 0) if (!this.addBot()) break;
      return;
    }
    const target = Math.min(this.opts.bots ?? 0, this.net.maxPlayers);
    const ready = () => [...this.clients.values()].filter((c) => c.ready);
    let guard = 64;
    while (ready().length < target && guard-- > 0) this.addBot();
    while (ready().length > target && guard-- > 0) {
      const bots = ready().filter((c) => c.bot);
      if (bots.length === 0) break;
      const [a, b] = this.teamCounts();
      const bigger = a >= b ? 0 : 1;
      const victim = bots.find((c) => c.team === bigger) ?? bots[0]!;
      this.removeClient(victim, 'bot made room');
    }
  }

  private botSeedFor(id: number): number {
    return id * 7919 + 13 + (this.opts.botSeed ?? 0) * 104729;
  }

  private addBot(): Client | null {
    let id: number;
    try {
      id = this.allocId();
    } catch {
      return null;
    }
    const spot = this.opts.range
      ? RANGE_SPOTS.find((sp) => ![...this.dummies.values()].some((d) => d.spot === sp))
      : undefined;
    const name = spot ? spotName(spot) : `Bot ${BOT_NAMES[this.botCounter++ % BOT_NAMES.length]}`;
    const armors: ArmorClass[] = ['Light', 'Medium', 'Medium', 'Heavy'];
    const armor = spot?.armor ?? armors[id % armors.length]!;
    const c = this.newClient(id, null);
    this.clients.set(id, c);
    if (spot) {
      const spawn = rangeOrigin(this.map.spawns);
      const enemy = this.map.def.bases.find((b) => b.team === 1)?.center ?? [0, 0];
      const { at, yaw } = placeSpot(spot, spawn, enemy, (x, z) => this.map.terrain.sample(x, z));
      this.dummies.set(id, { spot, at, yaw, seq: 0 });
    }
    c.bot = this.makeBot(id, 0); // provisional, so join() knows it's a bot; role picked below
    this.join(c, name, defaultLoadout(armor));
    c.bot = this.makeBot(id, c.team);
    // Bots v1: a kit for the role, put on straight away (still in the spawn area).
    const kit = spot ? defaultLoadout(armor) : botLoadout(c.bot.role, this.botSeedFor(id));
    c.nextLoadout = loadoutFlagsReason(kit, this.flags) ? defaultLoadout(kit.armor) : kit;
    this.respawn(c);
    return c;
  }

  private thinkBots(tick: number): void {
    let view: Omit<BotView, 'self'> | null = null;
    for (const c of this.clients.values()) {
      const bot = c.bot;
      const m = c.move;
      if (!bot || !m) continue;
      const dummy = this.dummies.get(c.id);
      if (dummy) {
        // A strafing dummy that drifted off its spot walks back on its next life.
        m.receive([dummyInput(dummy.spot, ++dummy.seq, dummy.yaw, tick, this.net.tickRate)]);
        continue;
      }
      view ??= this.botWorldView(tick);
      const s = m.state;
      const cb = m.sim.combat;
      const frame = bot.think({
        ...view,
        self: {
          id: c.id,
          team: c.team,
          alive: cb.alive,
          x: s.px,
          y: s.py,
          z: s.pz,
          vx: s.vx,
          vy: s.vy,
          vz: s.vz,
          energy: s.energy,
          grounded: s.grounded,
          mode: s.mode,
          carrying: cb.carrying === 1,
          weapons: c.loadout.weapons,
          params: m.params,
          grenade: c.loadout.grenade,
          grenades: cb.grenades,
          deployable: c.loadout.deployable,
          seat: { vid: m.sim.seat.vid, slot: m.sim.seat.slot },
        },
      });
      m.receive([frame]);
      if (bot.takeDeploy() && this.onDeploy(c, frame.yaw)) bot.deployed();
      const kind = bot.takeVehicle();
      if (kind >= 0 && !this.onVehicle(c, kind)) bot.vehicleRefused(tick);
    }
  }

  private botWorldView(tick: number): Omit<BotView, 'self'> {
    const g = this.game;
    return {
      tick,
      playing: g.phase === MatchPhase.Playing,
      players: this.gamePlayers(),
      flags: g.flags.map((f) => ({ ...f })),
      structures: g.structures.map((s) => ({
        id: s.id,
        team: s.team,
        kind: s.kind,
        x: s.x,
        y: s.y,
        z: s.z,
        height: s.height,
        online: s.online,
        health: s.health / s.maxHealth,
      })),
      vehicles: [...this.vehicles.vehicles.values()].map((v) => ({
        id: v.id,
        kind: v.state.kind,
        team: v.team,
        x: v.state.px,
        y: v.state.py,
        z: v.state.pz,
        vx: v.state.vx,
        vy: v.state.vy,
        vz: v.state.vz,
        health: v.state.health / VEHICLES[v.state.kind]!.health,
        wreck: v.wreckTicks > 0,
        seats: v.seats,
      })),
    };
  }

  // ---------------------------------------------------------------- combat

  private teamOf(id: number): 0 | 1 | -1 {
    if (id >= VEHICLE_ID_BASE) return this.vehicles.teamOf(id);
    if (id >= STRUCTURE_ID_BASE) return this.game.structure(id)?.team ?? -1;
    return this.clients.get(id)?.team ?? -1;
  }

  private playerTargets(): Target[] {
    const out: Target[] = [];
    for (const c of this.clients.values()) {
      const m = c.move;
      if (!m) continue;
      // Riders in enclosed seats can't be hit: shots land on the vehicle.
      if (m.sim.seat.vid >= 0 && this.vehicles.shielded(c.id)) continue;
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

  /** Players, structures and vehicles. */
  private targets(): Target[] {
    return this.playerTargets().concat(this.game.targets(), this.vehicles.targets());
  }

  /**
   * One projectile step. Direct hits on players are judged against the hitboxes
   * the shooter saw (rewound, with today's alive state); structures don't move;
   * the explosion's splash hits whoever is there now. `ahead`: ticks still to
   * fast-forward (the projectile runs ahead of the server clock while it
   * catches up with the shooter's timeline).
   */
  private stepShot(p: Projectile, tick: number, ahead: number, now: Target[], dt: number): void {
    const back = (this.shotRewind.get(p.id) ?? 0) + ahead;
    let seen = now;
    if (back > 0) {
      const alive = new Map(now.map((t) => [t.id, t.alive]));
      const past = this.history.at(tick - back);
      if (past.length)
        seen = past
          .map((t) => ({ ...t, alive: alive.get(t.id) ?? false }))
          .concat(now.filter((t) => t.id >= STRUCTURE_ID_BASE && t.id < VEHICLE_ID_BASE));
    }
    const hit = stepProjectile(p, this.world, this.hittableBy(p.owner, seen), dt);
    if (hit) this.explode(hit, now);
  }

  /** No friendly fire: the shooter's team (players and structures) can't be hit; the shooter can (disc jumps). */
  private hittableBy(owner: number, targets: Target[]): Target[] {
    const team = this.teamOf(owner);
    return targets.filter((t) => t.id === owner || this.teamOf(t.id) !== team);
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
    // With self-splash in the sim, the shooter's own splash comes from their sim's copy.
    const victims = this.hittableBy(p.owner, targets).filter(
      (t) => !(t.id === p.owner && this.ownsSplash(p.owner)),
    );
    for (const d of splash(hit, victims)) {
      this.damage(p.owner, d.id, p.weapon, d.damage, d.dvx, d.dvy, d.dvz, d.direct, d.drain);
    }
  }

  /** Self-splash in the player sim (flag; fixed per life through the loadout). */
  private get selfSplash(): boolean {
    return this.flags.get(FLAG_SELF_SPLASH_PREDICTION.name);
  }

  /** Whether a player's own splash is simulated in their sim (players, not turrets). */
  private ownsSplash(id: number): boolean {
    return id < STRUCTURE_ID_BASE && !!this.clients.get(id)?.move?.loadout?.self;
  }

  /** The player's sim splashed them with their own shot (disc jump): events, maybe a death. */
  private selfHit(c: Client, h: SelfHit): void {
    this.events.push({
      k: 'hit',
      a: c.id,
      v: c.id,
      w: h.weapon,
      dmg: round2(h.damage),
      direct: false,
      midair: false,
    });
    if (c.move && !c.move.sim.combat.alive) this.died(c, c.id, h.weapon, false);
  }

  /** The server tick the shooter was looking at when they fired, clamped to the rewind limit. */
  private viewTickFor(c: Client, shot: Shot, tick: number): number {
    const maxRewind = (MAX_REWIND_MS / 1000) * this.net.tickRate;
    const seen = shot.seq !== undefined ? c.viewTicks.get(shot.seq) : undefined;
    return Math.min(tick, Math.max(tick - maxRewind, this.history.oldestTick, seen ?? tick));
  }

  private hitscan(c: Client, shot: Shot, tick: number, current: Target[]): void {
    const def = WEAPONS[shot.weapon]!;
    const repair = def.repair > 0;
    let targets: Target[];
    if (repair) {
      // Repair tools trace against teammates and our own structures, as they are now.
      targets = current.filter((t) => t.id !== c.id && this.teamOf(t.id) === c.team);
    } else {
      // Rewind players to what the shooter saw: their interpolated view tick, within limits.
      // Rewound positions, but today's alive state: nobody is shot after they died.
      const viewTick = this.viewTickFor(c, shot, tick);
      const alive = new Map(current.map((t) => [t.id, t.alive]));
      targets = this.hittableBy(
        c.id,
        this.history
          .at(viewTick)
          .map((t) => ({ ...t, alive: alive.get(t.id) ?? false }))
          .concat(current.filter((t) => t.id >= STRUCTURE_ID_BASE && t.id < VEHICLE_ID_BASE)),
      );
    }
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
      targets,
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
    if (r.hit < 0) return;
    if (repair) return this.repair(c, r.hit, def.repair);
    const victim = this.clients.get(r.hit)?.move;
    // Power-scaled shots (Longshot) hit as hard as the energy they drained.
    const power = shot.power ?? 1;
    const kb = victim ? (def.knockback * power) / victim.params.mass : 0;
    this.damage(
      c.id,
      r.hit,
      shot.weapon,
      def.damage * power,
      shot.dx * kb,
      shot.dy * kb,
      shot.dz * kb,
      true,
    );
  }

  private repair(c: Client, targetId: number, amount: number): void {
    if (targetId >= VEHICLE_ID_BASE) {
      if (!this.vehicles.repair(targetId, amount)) return;
    } else if (targetId >= STRUCTURE_ID_BASE) {
      const s = this.game.structure(targetId);
      if (!s || s.health >= s.maxHealth) return;
      for (const e of this.game.repairStructure(targetId, amount, c.id, c.team))
        this.onGameEvent(e);
    } else {
      const v = this.clients.get(targetId);
      const m = v?.move;
      if (!v || !m || !m.sim.combat.alive || m.sim.combat.health >= m.maxHealth) return;
      const change = { dvx: 0, dvy: 0, dvz: 0, damage: 0, heal: amount };
      v.recorder?.change(change);
      applyChange(m.sim, change, armorDef(v.loadout.armor).respawnTicks, m.maxHealth);
    }
    this.events.push({ k: 'repair', a: c.id, v: targetId, amount });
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
    drain = 0,
  ): void {
    if (!this.game.damageOn()) return; // Arena freeze before a round
    const def = WEAPONS[weapon]!;
    if (victimId >= VEHICLE_ID_BASE) {
      const done = this.vehicles.damage(attacker, victimId, weapon, dmg, dvx, dvy, dvz);
      if (done <= 0) return;
      if (attacker < STRUCTURE_ID_BASE) this.telemetry.hit(weapon, done, false, true);
      this.events.push({
        k: 'hit',
        a: attacker,
        v: victimId,
        w: weapon,
        dmg: round2(done),
        direct,
        midair: false,
      });
      return;
    }
    if (victimId >= STRUCTURE_ID_BASE) {
      if (dmg <= 0) return;
      const team = this.teamOf(attacker);
      for (const e of this.game.damageStructure(victimId, dmg, attacker, team)) this.onGameEvent(e);
      if (attacker < STRUCTURE_ID_BASE) this.telemetry.hit(weapon, dmg, false, true);
      this.events.push({
        k: 'hit',
        a: attacker,
        v: victimId,
        w: weapon,
        dmg: round2(dmg),
        direct,
        midair: false,
      });
      return;
    }
    const v = this.clients.get(victimId);
    const m = v?.move;
    if (!v || !m || !m.sim.combat.alive) return;
    const scaled = dmg * damageTaken(v.loadout.armor, def.damageType, v.loadout.pack);
    const midair = direct && !m.state.grounded && def.kind === WeaponKind.Projectile;
    const change = { dvx, dvy, dvz, damage: scaled, ...(drain > 0 ? { drain } : {}) };
    v.recorder?.change(change);
    applyChange(m.sim, change, armorDef(v.loadout.armor).respawnTicks, m.maxHealth);
    if (attacker !== victimId) this.telemetry.hit(weapon, scaled, midair, false);
    this.events.push({
      k: 'hit',
      a: attacker,
      v: victimId,
      w: weapon,
      dmg: round2(scaled),
      direct,
      midair,
    });
    if (!m.sim.combat.alive) this.died(v, attacker, weapon, midair);
  }

  private died(v: Client, attacker: number, weapon: number, midair: boolean): void {
    this.kills++;
    const killer = attacker !== v.id ? this.clients.get(attacker) : undefined;
    if (killer && midair && killer.team !== v.team) killer.midairKills++;
    this.game.kill(attacker, v.id, this.teamOf(attacker), v.team);
    this.events.push({ k: 'kill', a: attacker, v: v.id, w: weapon, midair });
    this.telemetry.kill(weapon, midair, attacker === v.id || weapon < 0);
    this.log.debug('kill', { a: attacker, v: v.id, weapon });
  }

  /** Killed by the world (fell out): dies at once, respawns on the timer. */
  private kill(c: Client, attacker: number, weapon: number): void {
    const m = c.move;
    if (!m || !m.sim.combat.alive) {
      if (m && !(m.state.py > KILL_HEIGHT) && this.game.canRespawn()) this.respawn(c);
      return;
    }
    const change = { dvx: -m.state.vx, dvy: -m.state.vy, dvz: -m.state.vz, damage: 1e6 };
    c.recorder?.change(change);
    applyChange(m.sim, change, armorDef(c.loadout.armor).respawnTicks, m.maxHealth);
    this.died(c, attacker, weapon, false);
  }

  // ---------------------------------------------------------------- snapshots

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
        armor: c.loadout.armor,
        alive: cb.alive,
        carrying: cb.carrying === 1,
        mode: s.mode,
        x: s.px,
        y: s.py,
        z: s.pz,
        vx: s.vx,
        vy: s.vy,
        vz: s.vz,
        yaw: m.lastInput.yaw,
        pitch: m.lastInput.pitch,
        health: cb.health / m.maxHealth,
        energy: s.energy / m.params.energyMax,
        weapon: cb.weapon,
        life: m.life,
        spotted: this.game.spotted.has(c.id),
      });
    }
    const structures: NetStructure[] = this.game.structures.map((s) => ({
      id: s.id,
      kind: s.kind,
      team: s.team,
      online: s.online,
      powered: s.powered,
      health: s.health / s.maxHealth,
      yaw: s.turret ? quantYaw(s.turret.yaw) : quantizeYaw(s.yaw),
      pitch: s.turret ? quantPitch(s.turret.pitch) : 0,
      x: s.x,
      y: s.y,
      z: s.z,
      owner: s.owner,
    }));
    const flags: NetFlag[] = this.game.flags.map((f) => ({
      team: f.team,
      state: f.state,
      carrier: f.carrier,
      x: f.x,
      y: f.y,
      z: f.z,
    }));
    const projectiles: NetProjectile[] = this.projectiles.map((p) => ({
      id: p.id,
      weapon: p.weapon,
      age: p.age,
      x: p.x,
      y: p.y,
      z: p.z,
      vx: p.vx,
      vy: p.vy,
      vz: p.vz,
    }));
    const match = this.netMatch(tick);
    const scores = this.netScores();
    const vehicles = this.vehicles.rows();
    const now = performance.now();
    if (now - this.p99Cache.at > 1000)
      this.p99Cache = { at: now, value: percentile(this.tickTimes, 0.99) };
    this.snapshotSentAt.set(tick, now);
    if (this.snapshotSentAt.size > 64)
      this.snapshotSentAt.delete(this.snapshotSentAt.keys().next().value!);
    for (const c of this.clients.values()) {
      if (!c.ready || !c.move || !c.ws) continue;
      const me = c.move.state;
      const buf = c.encoder.encode({
        tick,
        serverTickMs: this.p99Cache.value,
        rttMs: c.rttMs,
        inputLossPermille: c.lossPermille,
        self: { ack: c.move.lastSeq, life: c.move.life, s: packPlayer(c.move.sim) },
        players: players.filter((p) => p.id !== c.id),
        hold: this.interestHold(c, players, tick),
        structures,
        flags,
        vehicles,
        match,
        scores,
        projectiles: projectiles.filter(
          (p) =>
            Math.floor(p.id / 65536) === c.id ||
            (p.x - me.px) ** 2 + (p.y - me.py) ** 2 + (p.z - me.pz) ** 2 < RELEVANT_PROJECTILE_M2,
        ),
      });
      this.bytesWindow.snapBytes += buf.byteLength;
      this.bytesWindow.snaps++;
      this.sendRaw(c, buf);
    }
  }

  /**
   * Interest management: the players this client gets a repeat of instead of an update. Within
   * interestMidM every snapshot; beyond it every 2nd; beyond interestFarM every 3rd. Flag
   * carriers always update. Staggered by id so each snapshot carries an even share.
   */
  private interestHold(c: Client, players: readonly NetPlayer[], tick: number): Set<number> {
    const hold = new Set<number>();
    const me = c.move!.state;
    const mid2 = this.net.interestMidM ** 2;
    const far2 = this.net.interestFarM ** 2;
    const n = Math.floor(tick / this.snapshotEvery);
    for (const p of players) {
      if (p.id === c.id || p.carrying) continue;
      const d2 = (p.x - me.px) ** 2 + (p.y - me.py) ** 2 + (p.z - me.pz) ** 2;
      if (d2 <= mid2) continue;
      const every = d2 > far2 ? 3 : 2;
      if ((n + p.id) % every !== 0) hold.add(p.id);
    }
    return hold;
  }

  private checkTimeouts(): void {
    const now = performance.now();
    for (const c of this.clients.values()) {
      if (!c.ws) continue;
      // A client that hasn't sent an input is still loading the map: a slow machine can block
      // its page (and its pings) for several seconds while building the map and its shaders.
      const limit = c.sentInput ? this.net.clientTimeoutMs : this.net.loadingTimeoutMs;
      if (now - c.lastSeen > limit) this.kick(c, 'timed out');
      // Loss over the last second.
      if (c.packetsExpected > 0) {
        c.lossPermille = (1000 * c.packetsLost) / c.packetsExpected;
        c.packetsExpected = 0;
        c.packetsLost = 0;
      }
    }
  }

  // ---------------------------------------------------------- connections

  private newClient(id: number, ws: PlayerSocket | null): Client {
    const now = performance.now();
    return {
      id,
      ws,
      bot: null,
      name: '',
      ready: false,
      team: 0,
      loadout: defaultLoadout('Medium'),
      nextLoadout: null,
      move: null,
      recorder: null,
      encoder: new SnapshotEncoder(),
      lastRespawnAt: 0,
      lastSeen: now,
      sentInput: false,
      msgWindowStart: now,
      msgCount: 0,
      rttMs: 0,
      pingShown: 0,
      viewTicks: new Map(),
      newestSeq: -1,
      packetsExpected: 0,
      packetsLost: 0,
      lossPermille: 0,
      account: 0,
      party: 0,
      joinTick: 0,
      midairKills: 0,
      ip: '',
      joinedAt: now,
      chat: new ChatGate(),
      lastMark: 0,
      voice: false,
    };
  }

  private onConnect(ws: WebSocket, req?: IncomingMessage): void {
    const fwd = this.opts.trustProxy ? String(req?.headers['x-forwarded-for'] ?? '') : '';
    const sock: PlayerSocket = {
      send: (d) => ws.send(d),
      close: (code, reason) => ws.close(code, reason),
      get open() {
        return ws.readyState === ws.OPEN;
      },
    };
    const link = this.connect(sock, fwd.split(',')[0]!.trim() || req?.socket.remoteAddress || '');
    if (!link) return;
    ws.on('message', (data: RawData, isBinary: boolean) =>
      link.message(isBinary ? rawBytes(data) : data.toString()),
    );
    ws.on('close', () => link.close());
    ws.on('error', (err) => this.log.warn('socket error', { err: String(err) }));
  }

  /**
   * Admit a player over any transport. Returns where to deliver the player's frames, or null
   * (and closes the socket) when the server is full.
   */
  connect(sock: PlayerSocket, ip = ''): PlayerLink | null {
    let id: number;
    try {
      id = this.allocId();
    } catch {
      sock.close(4000, 'server full');
      return null;
    }
    const client = this.newClient(id, sock);
    client.ip = ip;
    this.clients.set(client.id, client);
    return {
      message: (data) => this.onMessage(client, data),
      close: () => {
        if (this.clients.get(client.id) === client) this.removeClient(client, 'left');
      },
    };
  }

  private removeClient(c: Client, why: string): void {
    if (!this.clients.delete(c.id)) return;
    this.dummies.delete(c.id);
    if (!c.ready) return;
    this.saveRecording(c, why);
    // A carried flag drops on the next rules tick (the carrier is gone).
    this.game.removeDeployed(c.id);
    this.vehicles.release(c.id);
    this.game.forget(c.id);
    this.kickVotes.left(c.id);
    this.inputWatch.forget(c.id);
    if (c.voice) this.sendVoicePeers(c.team);
    this.log.info('player left', { id: c.id, name: c.name, why });
    this.broadcastRoster();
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

  private onMessage(c: Client, data: string | ArrayBuffer | Uint8Array): void {
    const now = performance.now();
    c.lastSeen = now;
    if (now - c.msgWindowStart >= 1000) {
      c.msgWindowStart = now;
      c.msgCount = 0;
    }
    if (++c.msgCount > this.net.maxMessagesPerSecond) return this.kick(c, 'message flood');
    if (typeof data !== 'string') {
      if (!c.ready) return this.kick(c, 'hello required first');
      const pkt = decodeInput(data, INPUT_REDUNDANCY);
      if (!pkt) return this.kick(c, 'malformed input');
      c.sentInput = true;
      return this.onInput(c, pkt, now);
    }
    const msg = decodeClient(data);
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
    // ...and that snapshot is the client's delta baseline.
    c.encoder.ack(pkt.lastSnapshotTick);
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
        const humans = [...this.clients.values()].filter((o) => o.ready && !o.bot).length;
        if (humans >= this.net.maxPlayers) return this.kick(c, 'server full');
        let name = msg.name.trim() || `Player${c.id}`;
        const banKeys = () => [c.account ? `a:${c.account}` : '', c.ip ? `ip:${c.ip}` : ''];
        if (this.link) {
          const t = msg.ticket ? this.link.verify(msg.ticket) : null;
          if (t && !('error' in t)) {
            // One connection per account: a reconnect replaces the old one.
            for (const o of this.clients.values())
              if (o !== c && o.account === t.sub) this.kick(o, 'signed in from another window');
            c.account = t.sub;
            c.party = t.party;
            name = t.name;
          } else if (this.opts.online?.requireTicket !== false) {
            return this.kick(
              c,
              t ? `join refused: ${t.error}` : 'join through the server browser or quick play',
            );
          }
        }
        const banned = this.tempBans.left(banKeys(), performance.now());
        if (banned > 0) return this.kick(c, `vote-kicked: back in ${Math.ceil(banned / 60)} min`);
        const armor = msg.loadout?.armor ?? msg.armor ?? 'Medium';
        if (
          msg.moveChecksum !== undefined &&
          msg.moveChecksum !== movementChecksum(armorMovement(armor))
        ) {
          return this.kick(c, `movement data mismatch for ${armor}: update your client`);
        }
        if (msg.weaponsChecksum !== undefined && msg.weaponsChecksum !== weaponsChecksum()) {
          return this.kick(c, 'weapon data mismatch: update your client');
        }
        if (msg.loadoutChecksum !== undefined && msg.loadoutChecksum !== loadoutTablesChecksum()) {
          return this.kick(c, 'loadout data mismatch: update your client');
        }
        const loadout =
          msg.loadout &&
          validateLoadout(msg.loadout) === null &&
          loadoutFlagsReason(msg.loadout, this.flags) === null
            ? cleanLoadout(msg.loadout)
            : defaultLoadout(armor);
        this.join(c, name, loadout);
        // Make room: a bot leaves if the server is at its bot target.
        this.fillBots();
        return;
      }
      case 'respawn': {
        const now = performance.now();
        if (now - c.lastRespawnAt < RESPAWN_COOLDOWN_MS) return;
        if (!c.move?.sim.combat.alive) return; // dead players wait for the timer
        if (this.game.carriedBy(c.id)) return; // no teleporting home with the flag
        if (!this.game.canRespawn()) return; // Arena: no fresh life inside a round
        c.lastRespawnAt = now;
        this.respawn(c);
        return;
      }
      case 'loadout':
        return this.onLoadout(c, msg.loadout, msg.station);
      case 'deploy':
        this.onDeploy(c);
        return;
      case 'vehicle':
        this.onVehicle(c, msg.kind);
        return;
      case 'vote': {
        const ok = this.game.vote(c.id, msg.mapId);
        this.send(c, {
          t: 'result',
          action: 'vote',
          ok,
          ...(ok ? {} : { reason: 'no vote open for that map' }),
        });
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
        c.encoder.ack(msg.tick);
        return;
      case 'chat':
        return this.onChat(c, msg.text, msg.team);
      case 'quick':
        return this.onQuick(c, msg.key);
      case 'mark':
        return this.onMark(c, msg.x, msg.y, msg.z, msg.kind);
      case 'report':
        return this.onReport(c, msg.target, msg.reason);
      case 'votekick':
        return this.onVoteKick(c, msg.target, msg.yes);
      case 'voice':
        if (!this.flags.get(FLAG_VOICE.name) || c.voice === msg.on) return;
        c.voice = msg.on;
        this.sendVoicePeers(c.team);
        return;
      case 'rtc': {
        // Signalling only between teammates who both have voice on.
        const to = this.clients.get(msg.to);
        if (!c.voice || !to?.voice || to.team !== c.team || !to.ws) return;
        this.send(to, { t: 'rtc', from: c.id, kind: msg.kind, data: msg.data });
        return;
      }
      default: {
        // Compile error here means a client message type has no handler.
        const unhandled: never = msg;
        return this.kick(c, `unhandled message ${(unhandled as ClientMsg).t}`);
      }
    }
  }

  /** A player (or bot) enters the match. */
  private join(c: Client, name: string, loadout: Loadout): void {
    c.ready = true;
    c.name = name;
    c.joinTick = this.clock.tick;
    c.loadout = loadout;
    c.team = this.teamForNewcomer(c);
    const spawn = this.spawnFor(c);
    const params = loadoutMovement(loadout);
    const active = activeLoadout(loadout, this.selfSplash);
    c.move = new MovementAuthority(params, this.world, spawn, {
      dt: 1 / this.net.tickRate,
      owner: c.id,
      health: armorDef(loadout.armor).health,
      loadout: active,
    });
    this.startRecorder(c);
    this.send(c, {
      t: 'welcome',
      protocol: PROTOCOL_VERSION,
      playerId: c.id,
      mapId: this.map.def.id,
      selfSplash: this.selfSplash,
      disabledWeapons: Object.values(WEAPON_FLAGS)
        .filter((f) => !this.flags.get(f.name))
        .map((f) => weaponId(f.name.split('.')[2]!)),
      ...(this.opts.range ? { range: true } : {}),
      disabledVehicles: VEHICLE_FLAGS.filter((f) => !this.flags.get(f.name)).map((f) =>
        vehicleId(f.name.split('.')[1]!),
      ),
      terrainChecksum: this.map.checksum,
      tickRate: this.net.tickRate,
      serverTick: this.clock.tick,
      spawn,
      team: c.team,
      armor: loadout.armor,
      moveChecksum: movementChecksum(armorMovement(loadout.armor)),
      weaponsChecksum: weaponsChecksum(),
      loadout,
      match: this.matchMsg(this.clock.tick),
      mapPool: this.mapPool,
      inputPool: this.opts.pool === 'controller' ? 'controller' : 'mixed',
      ...(this.opts.pool === 'new' ? { newPlayers: true } : {}),
    });
    this.log.info('player joined', {
      id: c.id,
      name,
      team: c.team,
      armor: loadout.armor,
      bot: !!c.bot,
    });
    this.broadcastRoster();
  }

  private startRecorder(c: Client): void {
    if (!this.opts.recordDir || !c.move || c.bot) return;
    c.recorder = new InputRecorder(
      this.map.def.id,
      c.loadout.armor,
      c.id,
      this.net.tickRate,
      c.move.params,
      c.move.loadout,
    );
    c.recorder.begin(c.move.sim);
  }

  private onLoadout(c: Client, requested: Loadout, station: boolean): void {
    if (this.game.forcedLoadout())
      return this.send(c, {
        t: 'result',
        action: 'loadout',
        ok: false,
        reason: 'Arena rounds use a fixed loadout',
      });
    const reason = validateLoadout(requested) ?? loadoutFlagsReason(requested, this.flags);
    if (reason) return this.send(c, { t: 'result', action: 'loadout', ok: false, reason });
    const l = cleanLoadout(requested);
    const m = c.move!;
    if (!station || !m.sim.combat.alive) {
      c.nextLoadout = l;
      return this.send(c, { t: 'result', action: 'loadout', ok: true, when: 'respawn' });
    }
    const gp = this.gamePlayers().find((p) => p.id === c.id)!;
    const st = this.game.stationFor(gp);
    if (!st) {
      return this.send(c, {
        t: 'result',
        action: 'loadout',
        ok: false,
        reason: 'no powered inventory station in reach',
      });
    }
    // Applied on the server, in place: new class and loadout, full health and energy.
    c.nextLoadout = l;
    const carrying = m.sim.combat.carrying;
    this.respawn(c, [m.state.px, m.state.py, m.state.pz]);
    if (carrying) {
      const change = { dvx: 0, dvy: 0, dvz: 0, damage: 0, carry: carrying };
      c.recorder?.change(change);
      applyChange(m.sim, change, armorDef(c.loadout.armor).respawnTicks, m.maxHealth);
    }
    this.events.push({ k: 'station', id: st.id, by: c.id });
    this.send(c, { t: 'result', action: 'loadout', ok: true, when: 'now' });
  }

  /** A vehicle from the Launch Pad the player stands at; true if one came. */
  onVehicle(c: Client, kind: number): boolean {
    const r = this.rider(c);
    if (!r) return false;
    const gp = this.gamePlayers().find((p) => p.id === c.id);
    const pad = gp ? this.game.launchPadFor(gp) : null;
    const reason = this.vehicles.refuse(r, kind, pad, this.flags);
    if (reason || !pad) {
      this.send(c, { t: 'result', action: 'vehicle', ok: false, reason: reason ?? 'no pad' });
      return false;
    }
    this.vehicles.spawn(r, kind, pad);
    this.telemetry.vehicleSpawn(kind);
    this.send(c, { t: 'result', action: 'vehicle', ok: true });
    return true;
  }

  /** Place the player's deployable in front of them; true if it went down. */
  private onDeploy(c: Client, qyaw?: number): boolean {
    const m = c.move!;
    const def = DEPLOYABLES[c.loadout.deployable];
    const fail = (reason: string) => {
      this.send(c, { t: 'result', action: 'deploy', ok: false, reason });
      return false;
    };
    if (!def || (def.turret < 0 && def.structure < 0)) return fail('nothing to deploy');
    const yaw = ((qyaw ?? m.lastInput.yaw) / 65536) * Math.PI * 2;
    const d = def.range * 0.6;
    const at: [number, number, number] = [
      m.state.px - Math.sin(yaw) * d,
      m.state.py,
      m.state.pz - Math.cos(yaw) * d,
    ];
    const gp = this.gamePlayers().find((p) => p.id === c.id)!;
    const r = this.game.deploy(gp, c.loadout.deployable, at, yaw);
    if (typeof r === 'string') return fail(r);
    this.events.push({ k: 'deploy', id: r.id, by: c.id });
    this.telemetry.deploy(c.loadout.deployable);
    this.send(c, { t: 'result', action: 'deploy', ok: true });
    return true;
  }

  private teamCounts(except?: Client): [number, number] {
    const n: [number, number] = [0, 0];
    for (const o of this.clients.values()) if (o.ready && o !== except) n[o.team]++;
    return n;
  }

  /** Balance on join: the smaller team; on a tie, the team that is behind. */
  private teamForNewcomer(c: Client): 0 | 1 {
    // The range: people on team 0 at the base, dummies on team 1 in front of it.
    if (this.opts.range) return this.dummies.has(c.id) ? 1 : 0;
    const [a, b] = this.teamCounts(c);
    if (c.party) {
      // Parties play together while their team has a free slot.
      const mate = [...this.clients.values()].find(
        (o) => o !== c && o.ready && o.party === c.party,
      );
      if (mate && (mate.team === 0 ? a : b) < this.net.maxPlayers / 2) return mate.team;
    }
    if (a !== b) return a < b ? 0 : 1;
    const [ca, cb] = this.game.captures;
    if (ca !== cb) return ca < cb ? 0 : 1;
    return c.id % 2 === 0 ? 1 : 0;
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

  /** A new life: at a spawn point (or `at`), with the next loadout if one was chosen. */
  private respawn(c: Client, at?: Vec3Tuple): void {
    if (!c.move) return;
    this.saveRecording(c, 'respawn');
    // A new life starts on foot (the vehicle, if any, goes on without them).
    this.vehicles.release(c.id);
    // Arena rounds force everyone into the round's loadout.
    const forced = this.game.forcedLoadout();
    const next = forced ? cleanLoadout(forced) : c.nextLoadout;
    // An inventory beacon the player placed is their respawn point while it stands.
    const spawn = at ?? this.dummies.get(c.id)?.at ?? this.game.beaconFor(c.id) ?? this.spawnFor(c);
    if (next) {
      const armorChanged = next.armor !== c.loadout.armor;
      if (next.deployable !== c.loadout.deployable) this.game.removeDeployed(c.id);
      c.loadout = next;
      c.nextLoadout = null;
      c.move.respawn(spawn, {
        params: loadoutMovement(next),
        health: armorDef(next.armor).health,
        loadout: activeLoadout(next, this.selfSplash),
      });
      this.startRecorder(c);
      if (armorChanged) this.broadcastRoster();
    } else {
      c.move.respawn(spawn);
      c.recorder?.begin(c.move.sim);
    }
    // Prediction needs the loadout before the first snapshot of the new life.
    this.send(c, { t: 'loadoutState', loadout: c.loadout, life: c.move.life });
    c.bot?.reset();
    this.telemetry.spawn(c.loadout);
    this.events.push({ k: 'spawn', id: c.id });
  }

  /** The match ended: summarise its telemetry, log it, append it to the telemetry file. */
  private endMatchTelemetry(): void {
    const all = [...this.clients.values()].filter((c) => c.ready);
    this.uploadResults(all);
    const summary = this.telemetry.summary(this.clock.tick, this.net.tickRate, {
      players: all.length,
      bots: all.filter((c) => c.bot).length,
      captures: [...this.game.captures],
      winner: this.game.winner(),
    });
    this.matchSummaries.push(summary);
    if (this.matchSummaries.length > 20) this.matchSummaries.shift();
    this.log.info('match summary', { summary });
    if (!this.opts.telemetryDir) return;
    try {
      mkdirSync(this.opts.telemetryDir, { recursive: true });
      appendFileSync(`${this.opts.telemetryDir}/matches.jsonl`, JSON.stringify(summary) + '\n');
    } catch (e) {
      this.log.warn('telemetry not saved', { err: String(e) });
    }
  }

  private saveRecording(c: Client, note: string): string {
    if (!c.recorder || !c.move || c.recorder.length === 0 || !this.opts.recordDir) return '';
    const rec = c.recorder.finish(c.move.sim, `${c.name}: ${note}`);
    this.recordings.push(rec);
    if (this.recordings.length > 20) this.recordings.shift();
    const file = `player${c.id}-life${c.move.life}-${Date.now()}.json`;
    try {
      mkdirSync(this.opts.recordDir, { recursive: true });
      writeFileSync(`${this.opts.recordDir}/${file}`, JSON.stringify(rec));
      return file;
    } catch (e) {
      this.log.warn('recording not saved', { err: String(e) });
      return '';
    }
  }

  private broadcastRoster(): void {
    const players = [...this.clients.values()]
      .filter((c) => c.ready)
      .map((c) => ({ id: c.id, name: c.name, team: c.team, armor: c.loadout.armor, bot: !!c.bot }));
    const raw = encode({ t: 'roster', players });
    for (const c of this.clients.values()) if (c.ready) this.sendRaw(c, raw);
  }

  private send(c: Client, msg: ServerMsg): void {
    if (!c.ws) return;
    this.sendRaw(c, encode(msg));
  }

  private sendRaw(c: Client, data: string | ArrayBuffer): void {
    const ws = c.ws;
    if (!ws?.open) return;
    ws.send(data);
    this.bytesWindow.bytes += typeof data === 'string' ? data.length : data.byteLength;
  }

  // ----------------------------------------------------------------- fair play, chat, voice

  private humansOn(team: 0 | 1): Client[] {
    return [...this.clients.values()].filter((o) => o.ready && !o.bot && o.team === team);
  }

  private onChat(c: Client, raw: string, team: boolean): void {
    if (!this.flags.get(FLAG_CHAT.name)) return;
    const text = cleanChat(raw);
    if (!text) return;
    const now = performance.now();
    const refused = c.chat.allow(text, now);
    if (refused) {
      this.send(c, { t: 'result', action: 'chat', ok: false, reason: refused });
      return;
    }
    this.chatLog.push({ from: c.id, text, at: Date.now() });
    if (this.chatLog.length > 200) this.chatLog.shift();
    for (const o of this.clients.values())
      if (o.ready && o.ws && (!team || o.team === c.team))
        this.send(o, { t: 'chat', from: c.id, text, team });
  }

  /** Quick chat: a fixed line by key to the team, rate-limited like chat. */
  private onQuick(c: Client, key: QuickKey): void {
    if (!this.flags.get(FLAG_CHAT.name)) return;
    if (c.chat.allow(`#q:${key}`, performance.now())) return;
    for (const o of this.clients.values())
      if (o.ready && o.ws && o.team === c.team) this.send(o, { t: 'quick', from: c.id, key });
  }

  /** A world ping to the team: at most one every 0.75 s per player. */
  private onMark(c: Client, x: number, y: number, z: number, kind: MarkKind): void {
    const now = performance.now();
    if (now - c.lastMark < 750) return;
    c.lastMark = now;
    const half = this.world.terrain.size / 2;
    if (Math.abs(x) > half || Math.abs(z) > half) return;
    for (const o of this.clients.values())
      if (o.ready && o.ws && o.team === c.team)
        this.send(o, { t: 'mark', from: c.id, x, y, z, kind });
  }

  /** Detection for input-rate cheats (the token bucket already blocks them; see fairPlay.ts). */
  private checkInputRates(): void {
    const now = performance.now();
    for (const c of this.clients.values()) {
      if (!c.move || c.bot) continue;
      if (this.inputWatch.check(c.id, c.move.stats.overflow, now)) this.flag(c, 'input surplus');
    }
  }

  /** A server-side cheat flag: logged, the life saved as a replay, filed with the services. */
  private flag(c: Client, check: string): void {
    const replay = this.saveRecording(c, `fair play flag: ${check}`);
    this.fairPlayFlags.push({ id: c.id, name: c.name, check, replay });
    this.log.warn('fair play flag', { id: c.id, name: c.name, check, replay });
    if (this.link && c.account)
      void this.link.report({
        reporter: 0, // the server itself
        target: c.account,
        reason: 'cheating',
        details: `server check: ${check} on ${this.map.def.id}`,
        replay,
      });
  }

  private onReport(c: Client, targetId: number, reason: string): void {
    const t = this.clients.get(targetId);
    const reply = (ok: boolean, why?: string) =>
      this.send(c, { t: 'result', action: 'report', ok, ...(why ? { reason: why } : {}) });
    if (!t || t === c || t.bot) return reply(false, 'no such player');
    const limited = this.reportLimits.allow(c.id, t.id);
    if (limited) return reply(false, limited);
    // The reported player's current life goes with the report, and their recent chat.
    const replay = this.saveRecording(t, `reported by ${c.name}: ${reason}`);
    const said = this.chatLog
      .filter((l) => l.from === t.id)
      .slice(-5)
      .map((l) => l.text)
      .join(' | ');
    this.log.info('report', { by: c.id, target: t.id, reason, replay });
    if (this.link && c.account && t.account)
      void this.link.report({
        reporter: c.account,
        target: t.account,
        reason,
        details: `${t.name} on ${this.map.def.id}${said ? `; chat: ${said}` : ''}`,
        replay,
      });
    reply(true);
  }

  private voteState(team: 0 | 1) {
    const v = this.kickVotes.open.get(team);
    return v
      ? {
          t: 'votekick' as const,
          target: v.target,
          by: v.by,
          yes: v.yes.size,
          needed: kickVotesNeeded(this.humansOn(team).length),
          left: Math.max(0, Math.round((v.endsAt - performance.now()) / 1000)),
        }
      : { t: 'votekick' as const, target: -1, by: -1, yes: 0, needed: 0, left: 0 };
  }

  private sendVoteState(team: 0 | 1): void {
    const msg = this.voteState(team);
    for (const o of this.humansOn(team)) this.send(o, msg);
  }

  private onVoteKick(c: Client, targetId: number, yes: boolean): void {
    const t = this.clients.get(targetId);
    const reply = (ok: boolean, why?: string) =>
      this.send(c, { t: 'result', action: 'votekick', ok, ...(why ? { reason: why } : {}) });
    if (!t || t.bot || t.team !== c.team) return reply(false, 'only teammates can be voted out');
    const now = performance.now();
    const open = this.kickVotes.open.get(c.team);
    if (open && open.target === t.id) {
      this.kickVotes.cast(c.team, c.id, yes);
    } else if (!open) {
      const v = this.kickVotes.start(
        c.team,
        c.id,
        t.id,
        this.humansOn(c.team).length,
        now - c.joinedAt,
        now,
      );
      if (typeof v === 'string') return reply(false, v);
      this.log.info('kick vote', { by: c.id, target: t.id });
    } else {
      return reply(false, 'a vote is already open');
    }
    reply(true);
    this.checkKickVotes();
    this.sendVoteState(c.team);
  }

  private checkKickVotes(): void {
    const now = performance.now();
    for (const team of [0, 1] as const) {
      const v = this.kickVotes.open.get(team);
      if (!v) continue;
      const result = this.kickVotes.check(team, this.humansOn(team).length, now);
      if (!result) continue;
      const t = this.clients.get(v.target);
      if (result === 'pass' && t) {
        this.tempBans.add(
          [t.account ? `a:${t.account}` : '', t.ip ? `ip:${t.ip}` : ''],
          KICK_BAN_MS,
          now,
        );
        this.log.info('vote kick passed', { target: t.id, yes: v.yes.size });
        this.kick(t, 'removed by a team vote');
      }
      this.sendVoteState(team);
    }
  }

  /** Tell a team's voice users who else has voice on (they connect to each other). */
  private sendVoicePeers(team: 0 | 1): void {
    const on = this.humansOn(team).filter((o) => o.voice);
    const peers = on.map((o) => o.id);
    for (const o of on)
      this.send(o, {
        t: 'voicePeers',
        peers: peers.filter((id) => id !== o.id),
        iceServers: this.opts.iceServers ?? [],
      });
  }

  // ----------------------------------------------------------------- online services

  private agonesTick(): void {
    const a = this.opts.agones;
    if (!a || a.shuttingDown) return;
    let humans = 0;
    for (const c of this.clients.values()) if (c.ready && !c.bot) humans++;
    if (a.tick(humans, this.game.phase === MatchPhase.Ended)) {
      this.log.info('session over: shutting down for a fresh server', { humans });
      void a.shutdown().then(() => this.opts.onSessionOver?.());
    }
  }

  private async startOnline(o: OnlineOptions): Promise<void> {
    this.link = new ServicesLink({
      url: o.url,
      key: o.key,
      ...(o.id ? { id: o.id } : {}),
      status: () => this.onlineStatus(o),
      accounts: () => [...this.clients.values()].filter((c) => c.account).map((c) => c.account),
      onKick: (account, reason) => {
        for (const c of this.clients.values())
          if (c.account === account) this.kick(c, `banned: ${reason}`);
      },
      log: (msg, data) => this.log.info(msg, data ?? {}),
    });
    await this.link.start();
  }

  private onlineStatus(o: OnlineOptions) {
    const ready = [...this.clients.values()].filter((c) => c.ready);
    const g = this.game;
    return {
      name: o.name,
      address: o.address,
      region: o.region,
      map: this.map.def.id,
      mode: this.game instanceof ArenaGame ? 'arena' : 'ctf',
      pool: this.opts.pool ?? 'standard',
      protocol: PROTOCOL_VERSION,
      version: BUILD_VERSION,
      humans: ready.filter((c) => !c.bot).length,
      bots: ready.filter((c) => c.bot).length,
      maxPlayers: this.net.maxPlayers,
      phase: MATCH_PHASE_NAMES[g.phase] ?? 'playing',
      secondsLeft: Math.round(g.phaseTicks / this.net.tickRate),
    };
  }

  /** Per-account lines for profiles. Bots and ticketless players don't count. */
  private uploadResults(all: Client[]): void {
    if (!this.link) return;
    const winner = this.game.winner();
    const lines = all
      .filter((c) => c.account)
      .map((c) => {
        const s = this.game.credit(c.id);
        return {
          account: c.account,
          result: (winner < 0 ? 0 : winner === c.team ? 1 : -1) as 1 | 0 | -1,
          kills: s.kills,
          deaths: s.deaths,
          captures: s.captures,
          flagTakes: s.flagTakes,
          midairKills: c.midairKills,
          playSeconds: Math.round((this.clock.tick - c.joinTick) / this.net.tickRate),
        };
      });
    for (const c of all) c.midairKills = 0;
    if (lines.length) void this.link.results(this.map.def.id, winner, lines);
  }

  private kick(c: Client, reason: string): void {
    this.kicked++;
    this.log.warn('kick', { id: c.id, reason });
    this.send(c, { t: 'reject', reason });
    c.ws?.close(4000, reason.slice(0, 100));
    this.removeClient(c, `kicked: ${reason}`);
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
    if (req.url?.startsWith('/admin/')) return void this.handleAdmin(req, json);
    json(404, { error: 'not found' });
  }

  /** The admin API for server operators (community servers; see docs/COMMUNITY_SERVER.md). */
  private async handleAdmin(
    req: IncomingMessage,
    json: (code: number, body: unknown) => void,
  ): Promise<void> {
    const token = this.opts.adminToken ?? '';
    const given = (req.headers.authorization ?? '').replace(/^Bearer /, '');
    const a = Buffer.from(given);
    const b = Buffer.from(token);
    if (!token || a.length !== b.length || !timingSafeEqual(a, b))
      return json(token ? 401 : 404, { error: token ? 'admin token required' : 'not found' });
    let body: Record<string, unknown> = {};
    if (req.method === 'POST') {
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const c of req) {
        size += (c as Buffer).length;
        if (size > 4096) return json(413, { error: 'too large' });
        chunks.push(c as Buffer);
      }
      try {
        body = JSON.parse(Buffer.concat(chunks).toString() || '{}') as Record<string, unknown>;
      } catch {
        return json(400, { error: 'bad json' });
      }
    }
    const target = () => {
      const c = this.clients.get(Number(body.id));
      return c && c.ready && !c.bot ? c : null;
    };
    const reason = typeof body.reason === 'string' ? cleanChat(body.reason) : '';
    switch (`${req.method} ${req.url}`) {
      case 'GET /admin/players':
        return json(200, {
          players: [...this.clients.values()]
            .filter((c) => c.ready)
            .map((c) => ({
              id: c.id,
              name: c.name,
              team: c.team,
              bot: !!c.bot,
              account: c.account,
              ping: c.pingShown,
              ip: c.ip,
            })),
          map: this.map.def.id,
          mapPool: this.mapPool,
        });
      case 'POST /admin/kick': {
        const c = target();
        if (!c) return json(404, { error: 'no such player' });
        this.kick(c, `kicked by the server admin${reason ? `: ${reason}` : ''}`);
        return json(200, { ok: true });
      }
      case 'POST /admin/ban': {
        const c = target();
        if (!c) return json(404, { error: 'no such player' });
        const minutes = Math.min(7 * 24 * 60, Math.max(1, Number(body.minutes) || 60));
        this.tempBans.add(
          [c.account ? `a:${c.account}` : '', c.ip ? `ip:${c.ip}` : ''],
          minutes * 60_000,
          performance.now(),
        );
        this.kick(c, `banned by the server admin for ${minutes} min${reason ? `: ${reason}` : ''}`);
        return json(200, { ok: true, minutes });
      }
      case 'POST /admin/map': {
        const id = this.sized(String(body.map ?? ''));
        if (!mapDef(id)) return json(404, { error: `no map ${id}`, maps: Object.keys(Maps) });
        this.changeMap(id);
        return json(200, { ok: true, map: id });
      }
      case 'POST /admin/say': {
        const text = cleanChat(String(body.text ?? ''));
        if (!text) return json(400, { error: 'text required' });
        for (const o of this.clients.values())
          if (o.ready && o.ws) this.send(o, { t: 'chat', from: -1, text, team: false });
        return json(200, { ok: true });
      }
    }
    json(404, { error: 'not found' });
  }
}

function percentile(values: readonly number[], q: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))]!;
}

const round2 = (v: number) => Math.round(v * 100) / 100;
const quantYaw = (rad: number) => {
  const t = (((rad / (Math.PI * 2)) % 1) + 1) % 1;
  return Math.round(t * 65536) & 0xffff;
};
const quantPitch = (rad: number) =>
  Math.max(-32767, Math.min(32767, Math.round((rad / (Math.PI / 2)) * 32767)));
