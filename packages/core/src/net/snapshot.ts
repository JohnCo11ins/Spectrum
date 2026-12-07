import type { MatchMsg, MatchPhaseName } from './protocol.js';
import { ARMOR_CLASSES, type ArmorClass } from '../movement/params.js';

/**
 * Snapshot codec, protocol v4: delta compression against the client's acked
 * snapshot.
 *
 * Every snapshot the server sends is remembered per client. Input packets tell
 * the server the newest snapshot the client has (60 times a second), and the
 * next snapshot is encoded as a difference from it. Entities (players,
 * structures, flags) are rows of quantised integers. A row is sent as a bitmask
 * of the fields that changed plus each change as a zig-zag varint. Rows new
 * since the baseline are sent in full, and rows that disappeared are listed.
 * Projectiles fly deterministically, so each one is sent once (full precision)
 * when it first becomes relevant. After that the client simulates it, and the
 * server's boom event ends it.
 *
 * The client's own state is sent exactly (float64), because prediction compares
 * it bit for bit, as a mask of the fields that changed.
 *
 * Protocol v7 adds vehicle rows (kind, team, state bits, position, velocity,
 * yaw/pitch/roll, health, and who sits in each seat).
 * Protocol v6 widens structure kinds to 4 bits (deployables) and adds a
 * spotted bit to player rows (team sensors).
 * Protocol v5 adds the match (phase, the tick the phase ends, captures, power,
 * winner, map votes) as one more delta row, and the scoreboard as rows per
 * player sent only when they change (an unchanged scoreboard costs two bytes).
 * Both used to be separate JSON messages.
 */

export const BIN_SNAPSHOT = 2;
/** baseTick value meaning "no baseline: everything is sent in full". */
export const NO_BASELINE = 0xffffffff;

const POS_SCALE = 100; // 1 cm
const VEL_SCALE = 50; // 2 cm/s

/** A remote player as seen in a snapshot (quantised). */
export interface NetPlayer {
  id: number;
  team: 0 | 1;
  armor: ArmorClass;
  alive: boolean;
  carrying: boolean;
  mode: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** Quantised view yaw/pitch (InputFrame units). */
  yaw: number;
  pitch: number;
  /** 0..1 of max. */
  health: number;
  energy: number;
  weapon: number;
  life: number;
  /** Seen by the viewer's team sensors (enemies only; marked on the HUD). */
  spotted?: boolean;
}

/** A base structure: generator, station, sensor or turret. */
export interface NetStructure {
  id: number;
  kind: number;
  team: 0 | 1;
  online: boolean;
  powered: boolean;
  /** 0..1 of max. */
  health: number;
  /** Turret aim, quantised like InputFrame yaw/pitch. */
  yaw: number;
  pitch: number;
  x: number;
  y: number;
  z: number;
  /** Player who deployed it, or -1. */
  owner: number;
}

export interface NetFlag {
  team: 0 | 1;
  state: number;
  carrier: number;
  x: number;
  y: number;
  z: number;
}

/** A vehicle as seen in a snapshot (quantised). */
export interface NetVehicle {
  id: number;
  kind: number;
  team: 0 | 1;
  /** Destroyed: a smoking wreck until it is removed. */
  wreck: boolean;
  boosting: boolean;
  /** A flare is burning (missiles chase it). */
  flare: boolean;
  grounded: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** Quantised like InputFrame yaw / pitch (roll uses the pitch scale). */
  yaw: number;
  pitch: number;
  roll: number;
  /** 0..1 of max. */
  health: number;
  /** Player id per seat, -1 for empty (always 5 entries). */
  seats: number[];
}

/** Seats carried per vehicle row. */
export const NET_SEATS = 5;

/** A projectile, at full precision as of `tick - age`... i.e. its state at the snapshot tick. */
export interface NetProjectile {
  id: number;
  weapon: number;
  /** Ticks since it was fired, at the snapshot tick. */
  age: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
}

export interface SelfState {
  /** Last input sequence applied, -1 before the first. */
  ack: number;
  life: number;
  /** packPlayer() of our authoritative state. */
  s: number[];
}

/** Map votes carried in the match row (the map pool is at most this long). */
export const MAX_VOTE_MAPS = 8;

/** Match state in a snapshot. */
export interface NetMatch {
  /** MatchPhase: 0 warm-up, 1 playing, 2 ended. */
  phase: number;
  /** Server tick the current phase ends (ticks left = endTick - tick). */
  endTick: number;
  captures: [number, number];
  captureLimit: number;
  power: [boolean, boolean];
  /** Ended: 0/1, -1 draw; -2 while not ended. */
  winner: number;
  /** Votes per map, in the welcome's map pool order. */
  votes: number[];
}

/** One scoreboard row in a snapshot (ping in ms, sent in 10 ms steps). */
export interface NetScore {
  id: number;
  score: number;
  kills: number;
  deaths: number;
  captures: number;
  returns: number;
  flagTakes: number;
  repairs: number;
  destroys: number;
  ping: number;
  bot: boolean;
}

/** One snapshot as the server builds it for one client. */
export interface SnapshotFrame {
  tick: number;
  /** Server tick time, p99 over the last 10 s (ms). */
  serverTickMs: number;
  /** Server's round-trip estimate for this client (ms). */
  rttMs: number;
  /** Fraction of this client's input frames the server never received (per mille). */
  inputLossPermille: number;
  self: SelfState | null;
  players: NetPlayer[];
  structures: NetStructure[];
  flags: NetFlag[];
  vehicles: NetVehicle[];
  /** Every projectile relevant to this client (the encoder sends only the new ones). */
  projectiles: NetProjectile[];
  match: NetMatch | null;
  /** The whole scoreboard (the encoder sends only rows that changed). */
  scores: NetScore[];
  /**
   * Interest management: players to hold this snapshot. A held player is sent as the row the
   * client already has (two bytes), so far players update at a lower rate. Server side only.
   */
  hold?: ReadonlySet<number>;
}

/** A decoded snapshot: the full state at `tick`, plus which projectiles are new. */
export interface SnapshotPacket extends SnapshotFrame {
  baseTick: number;
  /** Projectiles first sent in this snapshot (a subset of `projectiles`). */
  newProjectiles: NetProjectile[];
  /** Bytes on the wire. */
  bytes: number;
}

// ---------------------------------------------------------------- rows

const clampI = (v: number, lim: number) => Math.max(-lim, Math.min(lim, Math.round(v)));
const u8 = (v: number) => Math.max(0, Math.min(255, Math.round(v * 255)));

function playerRow(p: NetPlayer): number[] {
  return [
    p.team |
      (ARMOR_CLASSES.indexOf(p.armor) << 1) |
      ((p.alive ? 1 : 0) << 3) |
      ((p.mode & 3) << 4) |
      ((p.carrying ? 1 : 0) << 6) |
      ((p.spotted ? 1 : 0) << 7),
    clampI(p.x * POS_SCALE, 1 << 26),
    clampI(p.y * POS_SCALE, 1 << 26),
    clampI(p.z * POS_SCALE, 1 << 26),
    clampI(p.vx * VEL_SCALE, 1 << 20),
    clampI(p.vy * VEL_SCALE, 1 << 20),
    clampI(p.vz * VEL_SCALE, 1 << 20),
    p.yaw & 0xffff,
    p.pitch,
    u8(p.health),
    u8(p.energy),
    p.weapon,
    p.life & 0xff,
  ];
}

function playerFromRow(id: number, r: readonly number[]): NetPlayer {
  const f = r[0]!;
  return {
    id,
    team: (f & 1) as 0 | 1,
    armor: ARMOR_CLASSES[(f >> 1) & 3] ?? 'Medium',
    alive: ((f >> 3) & 1) === 1,
    mode: (f >> 4) & 3,
    carrying: ((f >> 6) & 1) === 1,
    spotted: ((f >> 7) & 1) === 1,
    x: r[1]! / POS_SCALE,
    y: r[2]! / POS_SCALE,
    z: r[3]! / POS_SCALE,
    vx: r[4]! / VEL_SCALE,
    vy: r[5]! / VEL_SCALE,
    vz: r[6]! / VEL_SCALE,
    yaw: r[7]!,
    pitch: r[8]!,
    health: r[9]! / 255,
    energy: r[10]! / 255,
    weapon: r[11]!,
    life: r[12]!,
  };
}

/** Fields that wrap around (yaw): deltas take the short way. */
const PLAYER_WRAP = 1 << 7;
const STRUCTURE_WRAP = 1 << 2;

function structureRow(s: NetStructure): number[] {
  return [
    (s.kind & 15) | (s.team << 4) | ((s.online ? 1 : 0) << 5) | ((s.powered ? 1 : 0) << 6),
    u8(s.health),
    s.yaw & 0xffff,
    s.pitch,
    clampI(s.x * POS_SCALE, 1 << 26),
    clampI(s.y * POS_SCALE, 1 << 26),
    clampI(s.z * POS_SCALE, 1 << 26),
    s.owner + 1,
  ];
}

function structureFromRow(id: number, r: readonly number[]): NetStructure {
  const f = r[0]!;
  return {
    id,
    kind: f & 15,
    team: ((f >> 4) & 1) as 0 | 1,
    online: ((f >> 5) & 1) === 1,
    powered: ((f >> 6) & 1) === 1,
    health: r[1]! / 255,
    yaw: r[2]!,
    pitch: r[3]!,
    x: r[4]! / POS_SCALE,
    y: r[5]! / POS_SCALE,
    z: r[6]! / POS_SCALE,
    owner: r[7]! - 1,
  };
}

function flagRow(f: NetFlag): number[] {
  return [
    f.state,
    f.carrier + 1,
    clampI(f.x * POS_SCALE, 1 << 26),
    clampI(f.y * POS_SCALE, 1 << 26),
    clampI(f.z * POS_SCALE, 1 << 26),
  ];
}

function flagFromRow(team: number, r: readonly number[]): NetFlag {
  return {
    team: team as 0 | 1,
    state: r[0]!,
    carrier: r[1]! - 1,
    x: r[2]! / POS_SCALE,
    y: r[3]! / POS_SCALE,
    z: r[4]! / POS_SCALE,
  };
}

const PITCH_Q = 32767 / (Math.PI / 2);
const qAngle = (rad: number) => Math.max(-32767, Math.min(32767, Math.round(rad * PITCH_Q)));

function vehicleRow(v: NetVehicle): number[] {
  const seats: number[] = [];
  for (let i = 0; i < NET_SEATS; i++) seats.push((v.seats[i] ?? -1) + 1);
  return [
    (v.kind & 7) |
      (v.team << 3) |
      ((v.wreck ? 1 : 0) << 4) |
      ((v.boosting ? 1 : 0) << 5) |
      ((v.flare ? 1 : 0) << 6) |
      ((v.grounded ? 1 : 0) << 7),
    clampI(v.x * POS_SCALE, 1 << 26),
    clampI(v.y * POS_SCALE, 1 << 26),
    clampI(v.z * POS_SCALE, 1 << 26),
    clampI(v.vx * VEL_SCALE, 1 << 20),
    clampI(v.vy * VEL_SCALE, 1 << 20),
    clampI(v.vz * VEL_SCALE, 1 << 20),
    v.yaw & 0xffff,
    v.pitch,
    v.roll,
    u8(v.health),
    ...seats,
  ];
}

function vehicleFromRow(id: number, r: readonly number[]): NetVehicle {
  const f = r[0]!;
  return {
    id,
    kind: f & 7,
    team: ((f >> 3) & 1) as 0 | 1,
    wreck: ((f >> 4) & 1) === 1,
    boosting: ((f >> 5) & 1) === 1,
    flare: ((f >> 6) & 1) === 1,
    grounded: ((f >> 7) & 1) === 1,
    x: r[1]! / POS_SCALE,
    y: r[2]! / POS_SCALE,
    z: r[3]! / POS_SCALE,
    vx: r[4]! / VEL_SCALE,
    vy: r[5]! / VEL_SCALE,
    vz: r[6]! / VEL_SCALE,
    yaw: r[7]!,
    pitch: r[8]!,
    roll: r[9]!,
    health: r[10]! / 255,
    seats: r.slice(11, 11 + NET_SEATS).map((x) => x - 1),
  };
}

/** Radians to the vehicle row's pitch/roll units, and back. */
export const quantizeVehicleAngle = qAngle;
export const dequantizeVehicleAngle = (q: number) => q / PITCH_Q;

// ---------------------------------------------------------------- bytes

class Writer {
  buf = new Uint8Array(1024);
  view = new DataView(this.buf.buffer);
  n = 0;
  private room(k: number): void {
    if (this.n + k <= this.buf.length) return;
    const next = new Uint8Array(Math.max(this.buf.length * 2, this.n + k));
    next.set(this.buf);
    this.buf = next;
    this.view = new DataView(next.buffer);
  }
  u8(v: number): void {
    this.room(1);
    this.buf[this.n++] = v & 0xff;
  }
  u16(v: number): void {
    this.room(2);
    this.view.setUint16(this.n, v, true);
    this.n += 2;
  }
  u32(v: number): void {
    this.room(4);
    this.view.setUint32(this.n, v >>> 0, true);
    this.n += 4;
  }
  i32(v: number): void {
    this.room(4);
    this.view.setInt32(this.n, v, true);
    this.n += 4;
  }
  f32(v: number): void {
    this.room(4);
    this.view.setFloat32(this.n, v, true);
    this.n += 4;
  }
  f64(v: number): void {
    this.room(8);
    this.view.setFloat64(this.n, v, true);
    this.n += 8;
  }
  /** Unsigned LEB128 (up to 2^53). */
  uv(v: number): void {
    let x = Math.floor(v);
    while (x >= 0x80) {
      this.u8((x % 0x80) | 0x80);
      x = Math.floor(x / 0x80);
    }
    this.u8(x);
  }
  /** Zig-zag signed varint. */
  sv(v: number): void {
    this.uv(v >= 0 ? v * 2 : -v * 2 - 1);
  }
  done(): ArrayBuffer {
    return this.buf.buffer.slice(0, this.n);
  }
}

class Reader {
  o = 0;
  constructor(readonly v: DataView) {}
  u8(): number {
    return this.v.getUint8(this.o++);
  }
  u16(): number {
    const x = this.v.getUint16(this.o, true);
    this.o += 2;
    return x;
  }
  u32(): number {
    const x = this.v.getUint32(this.o, true);
    this.o += 4;
    return x;
  }
  i32(): number {
    const x = this.v.getInt32(this.o, true);
    this.o += 4;
    return x;
  }
  f32(): number {
    const x = this.v.getFloat32(this.o, true);
    this.o += 4;
    return x;
  }
  f64(): number {
    const x = this.v.getFloat64(this.o, true);
    this.o += 8;
    return x;
  }
  uv(): number {
    let x = 0;
    let shift = 0;
    for (;;) {
      const b = this.u8();
      x += (b & 0x7f) * 2 ** shift;
      if (b < 0x80) return x;
      shift += 7;
      // Up to 2^56: the own-state field mask has one bit per packed number (about 50 driving).
      if (shift > 49) throw new Error('varint too long');
    }
  }
  sv(): number {
    const u = this.uv();
    return u % 2 === 0 ? u / 2 : -(u + 1) / 2;
  }
}

const wrap16 = (d: number) => ((((d + 32768) % 65536) + 65536) % 65536) - 32768;

/** Row delta: field mask (varint) then a signed varint per changed field. */
function writeRow(
  w: Writer,
  row: readonly number[],
  base: readonly number[] | undefined,
  wrapMask: number,
): void {
  let mask = 0;
  for (let i = 0; i < row.length; i++) if (!base || row[i] !== base[i]) mask |= 1 << i;
  w.uv(mask);
  for (let i = 0; i < row.length; i++) {
    if (!(mask & (1 << i))) continue;
    const b = base ? base[i]! : 0;
    const d = row[i]! - b;
    w.sv(wrapMask & (1 << i) ? wrap16(d) : d);
  }
}

function readRow(
  r: Reader,
  base: readonly number[] | undefined,
  len: number,
  wrapMask: number,
): number[] {
  const mask = r.uv();
  const row = base ? [...base] : new Array<number>(len).fill(0);
  for (let i = 0; i < len; i++) {
    if (!(mask & (1 << i))) continue;
    const d = r.sv();
    row[i] = wrapMask & (1 << i) ? (row[i]! + d) & 0xffff : row[i]! + d;
  }
  return row;
}

const MATCH_LEN = 7 + MAX_VOTE_MAPS;
const SCORE_LEN = 10;

function matchRow(m: NetMatch): number[] {
  const row = [
    m.phase,
    m.endTick,
    m.captures[0],
    m.captures[1],
    m.captureLimit,
    (m.power[0] ? 1 : 0) | (m.power[1] ? 2 : 0),
    m.winner + 2,
  ];
  for (let i = 0; i < MAX_VOTE_MAPS; i++) row.push(m.votes[i] ?? 0);
  return row;
}

function matchFromRow(r: readonly number[]): NetMatch {
  return {
    phase: r[0]!,
    endTick: r[1]!,
    captures: [r[2]!, r[3]!],
    captureLimit: r[4]!,
    power: [(r[5]! & 1) !== 0, (r[5]! & 2) !== 0],
    winner: r[6]! - 2,
    votes: r.slice(7, 7 + MAX_VOTE_MAPS),
  };
}

const scoreRow = (s: NetScore): number[] => [
  s.score,
  s.kills,
  s.deaths,
  s.captures,
  s.returns,
  s.flagTakes,
  s.repairs,
  s.destroys,
  Math.min(1000, Math.round(s.ping / 10)),
  s.bot ? 1 : 0,
];

const scoreFromRow = (id: number, r: readonly number[]): NetScore => ({
  id,
  score: r[0]!,
  kills: r[1]!,
  deaths: r[2]!,
  captures: r[3]!,
  returns: r[4]!,
  flagTakes: r[5]!,
  repairs: r[6]!,
  destroys: r[7]!,
  ping: r[8]! * 10,
  bot: r[9] === 1,
});

const sameRow = (a: readonly number[], b: readonly number[] | undefined) =>
  !!b && a.length === b.length && a.every((v, i) => v === b[i]);

const PLAYER_LEN = 13;
const STRUCTURE_LEN = 8;
const FLAG_LEN = 5;
const VEHICLE_LEN = 11 + NET_SEATS;
const VEHICLE_WRAP = 1 << 7;

/** What one side remembers of a snapshot: the rows, to diff the next one against. */
interface Remembered {
  players: Map<number, number[]>;
  structures: Map<number, number[]>;
  flags: number[][];
  vehicles: Map<number, number[]>;
  projectiles: Map<number, NetProjectile>;
  self: number[] | null;
  match: number[] | null;
  scores: Map<number, number[]>;
}

/** How many sent snapshots are kept per client (2 s at 30 Hz, plus margin). */
const HISTORY = 96;

/**
 * Server side, one per client: remembers what was sent at each tick and
 * encodes each new snapshot against the newest one the client acknowledged.
 */
export class SnapshotEncoder {
  private sent = new Map<number, Remembered>();
  /** Newest snapshot tick the client says it has, or -1. */
  acked = -1;
  /** Snapshots sent without a baseline (start, or the baseline fell out of history). */
  fullSnapshots = 0;

  /** The client reports the newest snapshot it has received. */
  ack(tick: number): void {
    if (tick > this.acked && this.sent.has(tick)) this.acked = tick;
  }

  encode(f: SnapshotFrame): ArrayBuffer {
    const base = this.acked >= 0 ? this.sent.get(this.acked) : undefined;
    if (!base) this.fullSnapshots++;
    const w = new Writer();
    w.u8(BIN_SNAPSHOT);
    w.u32(f.tick);
    w.u32(base ? this.acked : NO_BASELINE);
    w.u16(Math.min(65535, Math.round(f.serverTickMs * 100)));
    w.u16(Math.min(65535, Math.round(f.rttMs)));
    w.u16(Math.min(1000, Math.round(f.inputLossPermille)));
    const mem: Remembered = {
      players: new Map(),
      structures: new Map(),
      flags: [],
      vehicles: new Map(),
      projectiles: new Map(),
      self: f.self ? [...f.self.s] : null,
      match: null,
      scores: new Map(),
    };

    // Own state: exact, as a mask of changed float64 fields.
    if (f.self) {
      w.u8(1);
      w.i32(f.self.ack);
      w.u16(f.self.life & 0xffff);
      const s = f.self.s;
      const b = base?.self && base.self.length === s.length ? base.self : null;
      w.u8(s.length);
      let mask = 0;
      for (let i = 0; i < s.length; i++) if (!b || !Object.is(s[i], b[i])) mask += 2 ** i;
      w.uv(mask);
      for (let i = 0; i < s.length; i++) if (Math.floor(mask / 2 ** i) % 2 === 1) w.f64(s[i]!);
    } else w.u8(0);

    // Players.
    this.rows(
      w,
      f.players,
      (p) => p.id,
      playerRow,
      base?.players,
      mem.players,
      PLAYER_WRAP,
      false,
      f.hold,
    );
    this.rows(
      w,
      f.structures,
      (s) => s.id,
      structureRow,
      base?.structures,
      mem.structures,
      STRUCTURE_WRAP,
      true,
    );
    // Flags: always two, by team.
    w.u8(f.flags.length);
    for (const fl of f.flags) {
      const row = flagRow(fl);
      writeRow(w, row, base?.flags[fl.team], 0);
      mem.flags[fl.team] = row;
    }
    this.rows(
      w,
      f.vehicles,
      (v) => v.id,
      vehicleRow,
      base?.vehicles,
      mem.vehicles,
      VEHICLE_WRAP,
      true,
    );
    // Projectiles: new ones in full, vanished ones by id.
    const fresh = f.projectiles.filter((p) => !base?.projectiles.has(p.id));
    const alive = new Set(f.projectiles.map((p) => p.id));
    const gone = base ? [...base.projectiles.keys()].filter((id) => !alive.has(id)) : [];
    w.uv(fresh.length);
    for (const p of fresh) {
      w.u32(p.id);
      w.u8(p.weapon);
      w.u16(Math.min(65535, p.age));
      w.f32(p.x);
      w.f32(p.y);
      w.f32(p.z);
      w.f32(p.vx);
      w.f32(p.vy);
      w.f32(p.vz);
    }
    w.uv(gone.length);
    for (const id of gone) w.u32(id);
    // Remember what the client will hold: fresh at float32 precision, kept as first sent.
    for (const p of f.projectiles) {
      const prev = base?.projectiles.get(p.id);
      mem.projectiles.set(p.id, prev ?? roundProjectile(p));
    }
    // Match: one row against the baseline's.
    if (f.match) {
      w.u8(1);
      const row = matchRow(f.match);
      writeRow(w, row, base?.match ?? undefined, 0);
      mem.match = row;
    } else w.u8(0);
    // Scores: only rows that changed, then the ids that left.
    const changed: [number, number[]][] = [];
    for (const sc of f.scores) {
      const row = scoreRow(sc);
      mem.scores.set(sc.id, row);
      if (!sameRow(row, base?.scores.get(sc.id))) changed.push([sc.id, row]);
    }
    w.uv(changed.length);
    for (const [id, row] of changed) {
      w.uv(id);
      writeRow(w, row, base?.scores.get(id), 0);
    }
    const left = base ? [...base.scores.keys()].filter((id) => !mem.scores.has(id)) : [];
    w.uv(left.length);
    for (const id of left) w.uv(id);

    this.sent.set(f.tick, mem);
    if (this.sent.size > HISTORY) {
      const oldest = this.sent.keys().next().value!;
      this.sent.delete(oldest);
      if (this.acked === oldest) this.acked = -1;
    }
    return w.done();
  }

  private rows<T>(
    w: Writer,
    list: readonly T[],
    id: (t: T) => number,
    toRow: (t: T) => number[],
    base: Map<number, number[]> | undefined,
    mem: Map<number, number[]>,
    wrapMask: number,
    wideIds: boolean,
    hold?: ReadonlySet<number>,
  ): void {
    w.uv(list.length);
    for (const t of list) {
      const i = id(t);
      const held = hold?.has(i) ? base?.get(i) : undefined;
      const row = held ?? toRow(t);
      if (wideIds) w.uv(i);
      else w.u8(i);
      writeRow(w, row, base?.get(i), wrapMask);
      mem.set(i, row);
    }
    // Every present row is listed (unchanged ones cost two bytes), so rows missing
    // from the list are gone: no removal list needed.
  }
}

function roundProjectile(p: NetProjectile): NetProjectile {
  const f = Math.fround;
  return { ...p, x: f(p.x), y: f(p.y), z: f(p.z), vx: f(p.vx), vy: f(p.vy), vz: f(p.vz) };
}

/**
 * Client side: keeps the snapshots it decoded, to rebuild each new one from
 * its baseline. Returns null for anything malformed or with an unknown baseline.
 */
export class SnapshotDecoder {
  private kept = new Map<number, Remembered>();
  /** Snapshots that referenced a baseline we no longer had (dropped). */
  missingBaseline = 0;

  decode(buf: ArrayBuffer | Uint8Array): SnapshotPacket | null {
    const v =
      buf instanceof Uint8Array
        ? new DataView(buf.buffer, buf.byteOffset, buf.byteLength)
        : new DataView(buf);
    const r = new Reader(v);
    try {
      if (r.u8() !== BIN_SNAPSHOT) return null;
      const tick = r.u32();
      const baseTick = r.u32();
      let base: Remembered | undefined;
      if (baseTick !== NO_BASELINE) {
        base = this.kept.get(baseTick);
        if (!base) {
          this.missingBaseline++;
          return null;
        }
      }
      const serverTickMs = r.u16() / 100;
      const rttMs = r.u16();
      const inputLossPermille = r.u16();
      const mem: Remembered = {
        players: new Map(),
        structures: new Map(),
        flags: [],
        vehicles: new Map(),
        projectiles: new Map(),
        self: null,
        match: null,
        scores: new Map(),
      };
      let self: SelfState | null = null;
      if (r.u8() === 1) {
        const ack = r.i32();
        const life = r.u16();
        const len = r.u8();
        const b = base?.self && base.self.length === len ? base.self : null;
        const mask = r.uv();
        const s: number[] = [];
        for (let i = 0; i < len; i++)
          s.push(Math.floor(mask / 2 ** i) % 2 === 1 ? r.f64() : (b?.[i] ?? 0));
        self = { ack, life, s };
        mem.self = s;
      }
      const players = this.readRows(
        r,
        base?.players,
        mem.players,
        PLAYER_LEN,
        PLAYER_WRAP,
        false,
      ).map(([id, row]) => playerFromRow(id, row));
      const structures = this.readRows(
        r,
        base?.structures,
        mem.structures,
        STRUCTURE_LEN,
        STRUCTURE_WRAP,
        true,
      ).map(([id, row]) => structureFromRow(id, row));
      const nf = r.u8();
      const flags: NetFlag[] = [];
      for (let i = 0; i < nf; i++) {
        const row = readRow(r, base?.flags[i], FLAG_LEN, 0);
        mem.flags[i] = row;
        flags.push(flagFromRow(i, row));
      }
      const vehicles = this.readRows(
        r,
        base?.vehicles,
        mem.vehicles,
        VEHICLE_LEN,
        VEHICLE_WRAP,
        true,
      ).map(([id, row]) => vehicleFromRow(id, row));
      const newProjectiles: NetProjectile[] = [];
      const nFresh = r.uv();
      for (let i = 0; i < nFresh; i++) {
        newProjectiles.push({
          id: r.u32(),
          weapon: r.u8(),
          age: r.u16(),
          x: r.f32(),
          y: r.f32(),
          z: r.f32(),
          vx: r.f32(),
          vy: r.f32(),
          vz: r.f32(),
        });
      }
      const nGone = r.uv();
      const gone = new Set<number>();
      for (let i = 0; i < nGone; i++) gone.add(r.u32());
      if (base)
        for (const [id, p] of base.projectiles) if (!gone.has(id)) mem.projectiles.set(id, p);
      for (const p of newProjectiles) mem.projectiles.set(p.id, p);
      let match: NetMatch | null = null;
      if (r.u8() === 1) {
        mem.match = readRow(r, base?.match ?? undefined, MATCH_LEN, 0);
        match = matchFromRow(mem.match);
      }
      if (base) for (const [id, row] of base.scores) mem.scores.set(id, row);
      const nChanged = r.uv();
      if (nChanged > 4096) return null;
      for (let i = 0; i < nChanged; i++) {
        const id = r.uv();
        mem.scores.set(id, readRow(r, base?.scores.get(id), SCORE_LEN, 0));
      }
      const nLeft = r.uv();
      for (let i = 0; i < nLeft; i++) mem.scores.delete(r.uv());
      if (r.o !== v.byteLength) return null;
      this.kept.set(tick, mem);
      while (this.kept.size > HISTORY) this.kept.delete(this.kept.keys().next().value!);
      return {
        tick,
        baseTick,
        serverTickMs,
        rttMs,
        inputLossPermille,
        self,
        players,
        structures,
        flags,
        vehicles,
        projectiles: [...mem.projectiles.values()],
        newProjectiles,
        match,
        scores: [...mem.scores].map(([id, row]) => scoreFromRow(id, row)),
        bytes: v.byteLength,
      };
    } catch {
      return null; // truncated or garbage
    }
  }

  private readRows(
    r: Reader,
    base: Map<number, number[]> | undefined,
    mem: Map<number, number[]>,
    len: number,
    wrapMask: number,
    wideIds: boolean,
  ): [number, number[]][] {
    const n = r.uv();
    if (n > 4096) throw new Error('too many rows');
    const out: [number, number[]][] = [];
    for (let k = 0; k < n; k++) {
      const id = wideIds ? r.uv() : r.u8();
      const row = readRow(r, base?.get(id), len, wrapMask);
      mem.set(id, row);
      out.push([id, row]);
    }
    return out;
  }
}

const PHASE_NAMES: readonly MatchPhaseName[] = ['warmup', 'playing', 'ended'];

/** The match as clients use it (MatchMsg), from a snapshot's match row and the map pool. */
export function matchFromSnapshot(m: NetMatch, tick: number, mapPool: readonly string[]): MatchMsg {
  const msg: MatchMsg = {
    t: 'match',
    phase: PHASE_NAMES[m.phase] ?? 'playing',
    tick,
    ticksLeft: Math.max(0, m.endTick - tick),
    captures: m.captures,
    captureLimit: m.captureLimit,
    power: m.power,
  };
  if (m.winner > -2) {
    msg.winner = m.winner;
    const votes: Record<string, number> = {};
    mapPool.slice(0, MAX_VOTE_MAPS).forEach((id, i) => (votes[id] = m.votes[i] ?? 0));
    msg.votes = votes;
  }
  return msg;
}
