/**
 * Wire protocol, version 3 (Sprint 3).
 *
 * High-rate messages (input, snapshot) are binary: see codec.ts. Everything
 * here is JSON: hello/welcome, roster, gameplay events, ping/pong, acks.
 *
 * v2: clients send input frames, never positions; the server simulates.
 * v3: binary codec with quantised remote players, combat state, projectiles,
 * events, roster, server-measured RTT and input loss.
 *
 * All encoding goes through encode()/decode() so Sprint 3 can swap in a
 * compact binary codec with quantised fields without touching game code.
 *
 * Messages are tagged reliable or unreliable. WebSocket is always reliable,
 * but the test network conditioner drops unreliable messages to emulate
 * packet loss, and a future WebTransport datagram channel will carry them.
 */

import { ARMOR_CLASSES, type ArmorClass } from '../movement/params.js';

export const PROTOCOL_VERSION = 3;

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
  /** weaponsChecksum() of the client's weapon table. */
  weaponsChecksum?: number;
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
export type ClientMsg = HelloMsg | RespawnMsg | PingMsg | AckMsg;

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
  weaponsChecksum: number;
}
export interface RejectMsg {
  t: 'reject';
  reason: string;
}
export interface RosterEntry {
  id: number;
  name: string;
  team: 0 | 1;
  armor: ArmorClass;
}
/** Who is in the match (sent reliably on every join/leave). Snapshots refer to players by id. */
export interface RosterMsg {
  t: 'roster';
  players: RosterEntry[];
}

/** Gameplay events, decided on the server. */
export type GameEvent =
  /** A projectile exploded (or a hitscan shot landed): effects. */
  | { k: 'boom'; id: number; w: number; x: number; y: number; z: number; direct: number }
  /** A hitscan shot: tracer from the shooter's muzzle to the end point. */
  | { k: 'trace'; a: number; w: number; x: number; y: number; z: number; hit: number }
  /** Damage dealt. midair: direct projectile hit on an airborne target. */
  | { k: 'hit'; a: number; v: number; w: number; dmg: number; direct: boolean; midair: boolean }
  | { k: 'kill'; a: number; v: number; w: number; midair: boolean }
  | { k: 'spawn'; id: number };

export interface EventsMsg {
  t: 'events';
  tick: number;
  e: GameEvent[];
}
export interface PongMsg {
  t: 'pong';
  id: number;
  clientTime: number;
  serverTick: number;
}
export type ServerMsg = WelcomeMsg | RejectMsg | RosterMsg | EventsMsg | PongMsg;

export type AnyMsg = ClientMsg | ServerMsg;

const UNRELIABLE = new Set<AnyMsg['t']>(['ack']);

/**
 * Clients ack every Nth snapshot (30 Hz snapshots -> 3 acks per second). Input
 * packets also carry the newest snapshot tick; the JSON ack keeps background
 * tabs (which stop sending input) connected.
 */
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
      if (isNum(o.weaponsChecksum)) hello.weaponsChecksum = o.weaponsChecksum;
      return hello;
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
