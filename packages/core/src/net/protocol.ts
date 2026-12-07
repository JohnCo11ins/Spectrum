/**
 * Wire protocol, version 2 (Sprint 2): JSON over WebSocket.
 *
 * v2: clients send input frames, never positions. The server runs the shared
 * movement code (server authority) and snapshots carry each player's full
 * movement state plus the last input it processed, so clients can predict
 * their own movement and reconcile against the server.
 *
 * All encoding goes through encode()/decode() so Sprint 3 can swap in a
 * compact binary codec with quantised fields without touching game code.
 *
 * Messages are tagged reliable or unreliable. WebSocket is always reliable,
 * but the test network conditioner drops unreliable messages to emulate
 * packet loss, and a future WebTransport datagram channel will carry them.
 */

import { ARMOR_CLASSES, type ArmorClass } from '../movement/params.js';

export const PROTOCOL_VERSION = 2;

/** Input frames per `input` message: the newest plus redundant copies of the previous ones. */
export const INPUT_REDUNDANCY = 4;

export type Vec3Tuple = [number, number, number];

// ---- client -> server ----
export interface HelloMsg {
  t: 'hello';
  protocol: number;
  name: string;
  /** Armor class; the server falls back to Medium for anything unknown. */
  armor?: ArmorClass;
  /** movementChecksum() of the client's movement row: proves both sides run the same tuning. */
  moveChecksum?: number;
}
/**
 * Input frames, oldest first, packed 9 bytes each and base64 encoded
 * (`encodeInputs`). Up to INPUT_REDUNDANCY frames: repeating the last few
 * covers lost messages without a resend round trip.
 */
export interface InputMsg {
  t: 'input';
  f: string;
}
/** Ask to be put back at a spawn point (rate limited by the server). */
export interface RespawnMsg {
  t: 'respawn';
}
export interface PingMsg {
  t: 'ping';
  id: number;
  clientTime: number;
}
/**
 * Acknowledges the newest snapshot received. Sent from the network handler (not a
 * timer), so it keeps flowing when the browser throttles timers in background tabs;
 * Sprint 3 uses the acked tick as the delta-compression baseline.
 */
export interface AckMsg {
  t: 'ack';
  tick: number;
}
export type ClientMsg = HelloMsg | InputMsg | RespawnMsg | PingMsg | AckMsg;

// ---- server -> client ----
export interface WelcomeMsg {
  t: 'welcome';
  protocol: number;
  playerId: number;
  mapId: string;
  terrainChecksum: number;
  tickRate: number;
  serverTick: number;
  spawn: Vec3Tuple;
  team: 0 | 1;
  armor: ArmorClass;
  moveChecksum: number;
}
export interface RejectMsg {
  t: 'reject';
  reason: string;
}
export interface PlayerState {
  id: number;
  name: string;
  team: 0 | 1;
  armor: ArmorClass;
  /** Full movement state, packState() order. Numbers survive JSON exactly. */
  s: number[];
  /** View yaw/pitch of the last processed input (quantised, see InputFrame). */
  yaw: number;
  pitch: number;
  /** Sequence of the last input the server applied, or -1 before the first. */
  ack: number;
  /** Increments on every respawn, so clients snap instead of smoothing. */
  life: number;
}
export interface SnapshotMsg {
  t: 'snapshot';
  tick: number;
  players: PlayerState[];
}
export interface PongMsg {
  t: 'pong';
  id: number;
  clientTime: number;
  serverTick: number;
}
export type ServerMsg = WelcomeMsg | RejectMsg | SnapshotMsg | PongMsg;

export type AnyMsg = ClientMsg | ServerMsg;

const UNRELIABLE = new Set<AnyMsg['t']>(['input', 'snapshot', 'ack']);

/** Clients ack every Nth snapshot (30 Hz snapshots -> 3 acks per second). */
export const ACK_EVERY_SNAPSHOTS = 10;

export function isUnreliable(msg: AnyMsg): boolean {
  return UNRELIABLE.has(msg.t);
}

export function encode(msg: AnyMsg): string {
  return JSON.stringify(msg);
}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** Decode and validate a client message. Returns null for anything malformed (never trust the client). */
export function decodeClient(raw: string): ClientMsg | null {
  let m: unknown;
  try {
    m = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof m !== 'object' || m === null) return null;
  const o = m as Record<string, unknown>;
  switch (o.t) {
    case 'hello': {
      if (!isNum(o.protocol) || typeof o.name !== 'string') return null;
      const hello: HelloMsg = { t: 'hello', protocol: o.protocol, name: o.name.slice(0, 24) };
      if (typeof o.armor === 'string' && (ARMOR_CLASSES as readonly string[]).includes(o.armor))
        hello.armor = o.armor as ArmorClass;
      if (isNum(o.moveChecksum)) hello.moveChecksum = o.moveChecksum;
      return hello;
    }
    case 'input': {
      if (typeof o.f !== 'string' || o.f.length > 64) return null;
      return { t: 'input', f: o.f };
    }
    case 'respawn':
      return { t: 'respawn' };
    case 'ping':
      return isNum(o.id) && isNum(o.clientTime)
        ? { t: 'ping', id: o.id, clientTime: o.clientTime }
        : null;
    case 'ack':
      return isNum(o.tick) ? { t: 'ack', tick: o.tick } : null;
    default:
      return null;
  }
}

/** Decode a server message (the client trusts the server's shape but still guards parsing). */
export function decodeServer(raw: string): ServerMsg | null {
  try {
    const m = JSON.parse(raw) as ServerMsg;
    return typeof m === 'object' && m !== null && typeof m.t === 'string' ? m : null;
  } catch {
    return null;
  }
}
