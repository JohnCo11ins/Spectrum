import { INPUT_FRAME_BYTES, readInput, writeInput, type InputFrame } from '../movement/input.js';
import { ARMOR_CLASSES, type ArmorClass } from '../movement/params.js';
import { PLAYER_PACKED_LENGTH } from '../sim/player.js';

/**
 * Binary codec for the two high-rate messages (protocol v3). Everything else
 * stays JSON (protocol.ts): it is rare, and readable logs are worth more there.
 *
 * Quantisation: remote players' positions to 1 cm in 24 bits (±83 km), velocities to 2 cm/s,
 * view angles to 16 bits. The local player's own state is sent exactly
 * (float64) because prediction compares it bit for bit.
 */

export const BIN_INPUT = 1;
export const BIN_SNAPSHOT = 2;

const POS_SCALE = 100; // 1 cm
const VEL_SCALE = 50; // 2 cm/s, range ±655 m/s

export interface InputPacket {
  /** Client clock (ms, wraps at 2^32) when sent. */
  clientTime: number;
  /** Newest snapshot tick the client has received (round-trip estimate on the server). */
  lastSnapshotTick: number;
  /** Server tick the client was looking at for remote players (lag compensation). */
  viewTick: number;
  /** Oldest first: the newest frame plus redundant copies. */
  frames: InputFrame[];
}

export function encodeInput(p: InputPacket): ArrayBuffer {
  const buf = new ArrayBuffer(1 + 4 + 4 + 8 + 1 + p.frames.length * INPUT_FRAME_BYTES);
  const v = new DataView(buf);
  v.setUint8(0, BIN_INPUT);
  v.setUint32(1, p.clientTime >>> 0, true);
  v.setUint32(5, p.lastSnapshotTick >>> 0, true);
  v.setFloat64(9, p.viewTick, true);
  v.setUint8(17, p.frames.length);
  p.frames.forEach((f, i) => writeInput(v, 18 + i * INPUT_FRAME_BYTES, f));
  return buf;
}

/** Decode a client input packet; null if malformed (never trust the client). */
export function decodeInput(buf: ArrayBuffer | Uint8Array, maxFrames: number): InputPacket | null {
  const v = view(buf);
  if (v.byteLength < 18 || v.getUint8(0) !== BIN_INPUT) return null;
  const n = v.getUint8(17);
  if (n === 0 || n > maxFrames || v.byteLength !== 18 + n * INPUT_FRAME_BYTES) return null;
  const viewTick = v.getFloat64(9, true);
  if (!Number.isFinite(viewTick)) return null;
  const frames: InputFrame[] = [];
  for (let i = 0; i < n; i++) frames.push(readInput(v, 18 + i * INPUT_FRAME_BYTES));
  return {
    clientTime: v.getUint32(1, true),
    lastSnapshotTick: v.getUint32(5, true),
    viewTick,
    frames,
  };
}

/** A remote player as seen in a snapshot (quantised). */
export interface NetPlayer {
  id: number;
  team: 0 | 1;
  armor: ArmorClass;
  alive: boolean;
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
}

export interface NetProjectile {
  id: number;
  weapon: number;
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

export interface SnapshotPacket {
  tick: number;
  /** Server tick time, p99 over the last 10 s (ms). */
  serverTickMs: number;
  /** Server's round-trip estimate for this client (ms). */
  rttMs: number;
  /** Fraction of this client's input frames the server never received (per mille). */
  inputLossPermille: number;
  self: SelfState | null;
  players: NetPlayer[];
  projectiles: NetProjectile[];
}

const PLAYER_BYTES = 1 + 1 + 9 + 6 + 2 + 2 + 1 + 1 + 1 + 1;
const PROJ_BYTES = 4 + 1 + 9 + 6;
const SELF_BYTES = 1 + 4 + 2 + PLAYER_PACKED_LENGTH * 8;

const q16 = (v: number) => Math.max(-32767, Math.min(32767, Math.round(v * VEL_SCALE)));
const I24 = 0x7fffff;
const q24 = (v: number) => Math.max(-I24, Math.min(I24, Math.round(v * POS_SCALE)));
function setI24(v: DataView, o: number, x: number): void {
  const u = x & 0xffffff;
  v.setUint8(o, u & 0xff);
  v.setUint8(o + 1, (u >> 8) & 0xff);
  v.setUint8(o + 2, (u >> 16) & 0xff);
}
function getI24(v: DataView, o: number): number {
  const u = v.getUint8(o) | (v.getUint8(o + 1) << 8) | (v.getUint8(o + 2) << 16);
  return u & 0x800000 ? u - 0x1000000 : u;
}
const u8 = (v: number) => Math.max(0, Math.min(255, Math.round(v * 255)));

export function encodeSnapshot(p: SnapshotPacket): ArrayBuffer {
  const size =
    1 +
    4 +
    2 +
    2 +
    2 +
    (p.self ? SELF_BYTES : 1) +
    1 +
    p.players.length * PLAYER_BYTES +
    2 +
    p.projectiles.length * PROJ_BYTES;
  const buf = new ArrayBuffer(size);
  const v = new DataView(buf);
  let o = 0;
  v.setUint8(o, BIN_SNAPSHOT);
  v.setUint32((o += 1), p.tick >>> 0, true);
  v.setUint16((o += 4), Math.min(65535, Math.round(p.serverTickMs * 100)), true);
  v.setUint16((o += 2), Math.min(65535, Math.round(p.rttMs)), true);
  v.setUint16((o += 2), Math.min(1000, Math.round(p.inputLossPermille)), true);
  o += 2;
  if (p.self) {
    v.setUint8(o, 1);
    v.setInt32(o + 1, p.self.ack, true);
    v.setUint16(o + 5, p.self.life & 0xffff, true);
    o += 7;
    for (let i = 0; i < PLAYER_PACKED_LENGTH; i++, o += 8) v.setFloat64(o, p.self.s[i] ?? 0, true);
  } else {
    v.setUint8(o++, 0);
  }
  v.setUint8(o++, p.players.length);
  for (const pl of p.players) {
    v.setUint8(o, pl.id);
    v.setUint8(
      o + 1,
      pl.team |
        (ARMOR_CLASSES.indexOf(pl.armor) << 1) |
        ((pl.alive ? 1 : 0) << 3) |
        ((pl.mode & 3) << 4),
    );
    setI24(v, o + 2, q24(pl.x));
    setI24(v, o + 5, q24(pl.y));
    setI24(v, o + 8, q24(pl.z));
    v.setInt16(o + 11, q16(pl.vx), true);
    v.setInt16(o + 13, q16(pl.vy), true);
    v.setInt16(o + 15, q16(pl.vz), true);
    v.setUint16(o + 17, pl.yaw & 0xffff, true);
    v.setInt16(o + 19, pl.pitch, true);
    v.setUint8(o + 21, u8(pl.health));
    v.setUint8(o + 22, u8(pl.energy));
    v.setUint8(o + 23, pl.weapon);
    v.setUint8(o + 24, pl.life & 0xff);
    o += PLAYER_BYTES;
  }
  v.setUint16(o, p.projectiles.length, true);
  o += 2;
  for (const pr of p.projectiles) {
    v.setUint32(o, pr.id >>> 0, true);
    v.setUint8(o + 4, pr.weapon);
    setI24(v, o + 5, q24(pr.x));
    setI24(v, o + 8, q24(pr.y));
    setI24(v, o + 11, q24(pr.z));
    v.setInt16(o + 14, q16(pr.vx), true);
    v.setInt16(o + 16, q16(pr.vy), true);
    v.setInt16(o + 18, q16(pr.vz), true);
    o += PROJ_BYTES;
  }
  return buf;
}

export function decodeSnapshot(buf: ArrayBuffer | Uint8Array): SnapshotPacket | null {
  const v = view(buf);
  try {
    if (v.getUint8(0) !== BIN_SNAPSHOT) return null;
    let o = 1;
    const tick = v.getUint32(o, true);
    const serverTickMs = v.getUint16((o += 4), true) / 100;
    const rttMs = v.getUint16((o += 2), true);
    const inputLossPermille = v.getUint16((o += 2), true);
    o += 2;
    let self: SelfState | null = null;
    if (v.getUint8(o) === 1) {
      const ack = v.getInt32(o + 1, true);
      const life = v.getUint16(o + 5, true);
      o += 7;
      const s: number[] = [];
      for (let i = 0; i < PLAYER_PACKED_LENGTH; i++, o += 8) s.push(v.getFloat64(o, true));
      self = { ack, life, s };
    } else o++;
    const n = v.getUint8(o++);
    const players: NetPlayer[] = [];
    for (let i = 0; i < n; i++, o += PLAYER_BYTES) {
      const f = v.getUint8(o + 1);
      players.push({
        id: v.getUint8(o),
        team: (f & 1) as 0 | 1,
        armor: ARMOR_CLASSES[(f >> 1) & 3] ?? 'Medium',
        alive: ((f >> 3) & 1) === 1,
        mode: (f >> 4) & 3,
        x: getI24(v, o + 2) / POS_SCALE,
        y: getI24(v, o + 5) / POS_SCALE,
        z: getI24(v, o + 8) / POS_SCALE,
        vx: v.getInt16(o + 11, true) / VEL_SCALE,
        vy: v.getInt16(o + 13, true) / VEL_SCALE,
        vz: v.getInt16(o + 15, true) / VEL_SCALE,
        yaw: v.getUint16(o + 17, true),
        pitch: v.getInt16(o + 19, true),
        health: v.getUint8(o + 21) / 255,
        energy: v.getUint8(o + 22) / 255,
        weapon: v.getUint8(o + 23),
        life: v.getUint8(o + 24),
      });
    }
    const m = v.getUint16(o, true);
    o += 2;
    const projectiles: NetProjectile[] = [];
    for (let i = 0; i < m; i++, o += PROJ_BYTES) {
      projectiles.push({
        id: v.getUint32(o, true),
        weapon: v.getUint8(o + 4),
        x: getI24(v, o + 5) / POS_SCALE,
        y: getI24(v, o + 8) / POS_SCALE,
        z: getI24(v, o + 11) / POS_SCALE,
        vx: v.getInt16(o + 14, true) / VEL_SCALE,
        vy: v.getInt16(o + 16, true) / VEL_SCALE,
        vz: v.getInt16(o + 18, true) / VEL_SCALE,
      });
    }
    return { tick, serverTickMs, rttMs, inputLossPermille, self, players, projectiles };
  } catch {
    return null; // truncated
  }
}

function view(buf: ArrayBuffer | Uint8Array): DataView {
  return buf instanceof Uint8Array
    ? new DataView(buf.buffer, buf.byteOffset, buf.byteLength)
    : new DataView(buf);
}

/** Bytes per snapshot for a given player and projectile count (bandwidth estimates). */
export function snapshotBytes(players: number, projectiles: number): number {
  return 1 + 4 + 6 + SELF_BYTES + 1 + players * PLAYER_BYTES + 2 + projectiles * PROJ_BYTES;
}
