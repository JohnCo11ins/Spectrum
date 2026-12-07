/**
 * Wire protocol, version 1 (Sprint 1): JSON over WebSocket.
 *
 * All encoding goes through encode()/decode() so Sprint 3 can swap in a
 * compact binary codec with quantised fields without touching game code.
 *
 * Messages are tagged reliable or unreliable. WebSocket is always reliable,
 * but the test network conditioner drops unreliable messages to emulate
 * packet loss, and a future WebTransport datagram channel will carry them.
 */

export const PROTOCOL_VERSION = 1;

export type Vec3Tuple = [number, number, number];

// ---- client -> server ----
export interface HelloMsg {
  t: 'hello';
  protocol: number;
  name: string;
}
export interface PoseMsg {
  t: 'pose';
  seq: number;
  pos: Vec3Tuple;
  yaw: number;
  pitch: number;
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
export type ClientMsg = HelloMsg | PoseMsg | PingMsg | AckMsg;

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
}
export interface RejectMsg {
  t: 'reject';
  reason: string;
}
export interface PlayerState {
  id: number;
  name: string;
  pos: Vec3Tuple;
  yaw: number;
  pitch: number;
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

const UNRELIABLE = new Set<AnyMsg['t']>(['pose', 'snapshot', 'ack']);

/** Clients ack every Nth snapshot (30 Hz snapshots -> 3 acks per second). */
export const ACK_EVERY_SNAPSHOTS = 10;

export function isUnreliable(msg: AnyMsg): boolean {
  return UNRELIABLE.has(msg.t);
}

export function encode(msg: AnyMsg): string {
  return JSON.stringify(msg);
}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isVec3 = (v: unknown): v is Vec3Tuple => Array.isArray(v) && v.length === 3 && v.every(isNum);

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
    case 'hello':
      return isNum(o.protocol) && typeof o.name === 'string'
        ? { t: 'hello', protocol: o.protocol, name: o.name.slice(0, 24) }
        : null;
    case 'pose':
      return isNum(o.seq) && isVec3(o.pos) && isNum(o.yaw) && isNum(o.pitch)
        ? { t: 'pose', seq: o.seq, pos: o.pos, yaw: o.yaw, pitch: o.pitch }
        : null;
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
