/**
 * Messages between the tab that hosts a match and the game server running in its Web Worker.
 * Each player connection (the host's own client or a friend's data channel) has an id here.
 */
export interface HostSettings {
  mapId: string;
  /** Fill the match with bots up to this many players. */
  bots: number;
  /** Server size: picks the map's player-count variant. */
  maxPlayers: number;
  /** Weapon test range: target dummies in front of team 0's base, no match end. */
  range?: boolean;
}

export type ToWorker =
  | { k: 'start'; settings: HostSettings }
  | { k: 'open'; id: number; ip: string }
  | { k: 'msg'; id: number; data: string | ArrayBuffer }
  | { k: 'close'; id: number };

export type FromWorker =
  | { k: 'ready' }
  | { k: 'failed'; error: string }
  | { k: 'send'; id: number; data: string | ArrayBuffer | Uint8Array }
  | { k: 'close'; id: number; code?: number; reason?: string };

/** Messages on the signalling relay (packages/signal), JSON over a WebSocket per room. */
export type SignalMsg =
  /** To the host: a guest arrived, left, or sent a WebRTC description or candidate. */
  | { t: 'joined'; peer: number }
  | { t: 'left'; peer: number }
  | { t: 'signal'; from?: number; to?: number; data: RtcSignal }
  | { t: 'error'; reason: string };

export type RtcSignal = { sdp: RTCSessionDescriptionInit } | { candidate: RTCIceCandidateInit };

/** Invite codes: no 0/O or 1/I/L, so they survive being read out loud. */
const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const CODE_RE = /^[A-HJKMNP-Z2-9]{6}$/;

export function newRoomCode(rand: () => number = Math.random): string {
  let s = '';
  for (let i = 0; i < 6; i++) s += CODE_CHARS[Math.floor(rand() * CODE_CHARS.length)];
  return s;
}

/** The invite relay on Cloudflare (packages/signal), used by the public site. */
export const PUBLIC_SIGNAL_URL = 'wss://spectrum-signal.johnco11ins.workers.dev';

/** Free public STUN servers: enough for most home networks (no TURN relay yet). */
export const DEFAULT_ICE: RTCIceServer[] = [
  { urls: 'stun:stun.cloudflare.com:3478' },
  { urls: 'stun:stun.l.google.com:19302' },
];
