/**
 * Wire protocol, version 4 (Sprint 4).
 *
 * High-rate messages (input, snapshot) are binary: see codec.ts. Everything
 * here is JSON: hello/welcome, roster, gameplay events, ping/pong, acks.
 *
 * v2: clients send input frames, never positions; the server simulates.
 * v3: binary codec with quantised remote players, combat state, projectiles,
 * events, roster, server-measured RTT and input loss.
 * v4: snapshots delta-compressed against the acked one (snapshot.ts), with
 * structures and flags; loadouts, stations, deployables, match state, scores,
 * map vote and map changes.
 * v7 (Sprint 7): vehicles: a vehicle row per vehicle in snapshots, seat state
 * in the player's own state, vehicle requests at Launch Pads, vehicle events.
 *
 * All encoding goes through encode()/decode() so Sprint 3 can swap in a
 * compact binary codec with quantised fields without touching game code.
 *
 * Messages are tagged reliable or unreliable. WebSocket is always reliable,
 * but the test network conditioner drops unreliable messages to emulate
 * packet loss, and a future WebTransport datagram channel will carry them.
 */

import { ARMOR_CLASSES, type ArmorClass } from '../movement/params.js';
import type { Loadout } from '../combat/armor.js';

export const PROTOCOL_VERSION = 8;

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
  /** loadoutTablesChecksum() of the client's armor, pack and deployable tables. */
  loadoutChecksum?: number;
  /** Starting loadout (validated; the class default if refused or absent). */
  loadout?: Loadout;
  /** Join ticket from the online services (Sprint 8): who this is, and that they may join. */
  ticket?: string;
}
/**
 * Choose a loadout. With `station`, apply it now at a nearby powered inventory
 * station; otherwise it applies at the next respawn.
 */
export interface LoadoutMsg {
  t: 'loadout';
  loadout: Loadout;
  station: boolean;
}
/** Place the loadout's deployable in front of the player. */
export interface DeployMsg {
  t: 'deploy';
}
/** End-of-match map vote. */
export interface VoteMsg {
  t: 'vote';
  mapId: string;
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
/** Ask the Launch Pad the player stands at for a vehicle (DT_Vehicles row index). */
export interface VehicleMsg {
  t: 'vehicle';
  kind: number;
}
/** Text chat (Sprint 8): to the team, or to everyone. */
export interface ChatMsg {
  t: 'chat';
  text: string;
  team: boolean;
}
export const REPORT_REASONS = ['cheating', 'abuse', 'griefing', 'name'] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];
/** Report a player: the server files it with the services, replay attached. */
export interface ReportMsg {
  t: 'report';
  target: number;
  reason: ReportReason;
}
/** Start a vote to kick a teammate, or vote on the open one. */
export interface VoteKickMsg {
  t: 'votekick';
  target: number;
  yes: boolean;
}
/** Voice chat on or off for this player (WebRTC, team channel). */
export interface VoiceMsg {
  t: 'voice';
  on: boolean;
}
export type RtcKind = 'offer' | 'answer' | 'ice';
/** WebRTC signalling for voice, relayed by the server to one teammate. */
export interface RtcMsg {
  t: 'rtc';
  to: number;
  kind: RtcKind;
  /** SDP or ICE candidate JSON. */
  data: string;
}
/**
 * Quick chat (Sprint 9): a fixed line by key, so it needs no moderation and every player
 * reads it in their own language (client string table `chat.q.<key>`).
 */
export const QUICK_CHAT = [
  'needHelp',
  'flagTaken',
  'attacking',
  'defending',
  'carrierHere',
  'genDown',
  'onMyWay',
  'thanks',
  'niceShot',
  'sorry',
] as const;
export type QuickKey = (typeof QUICK_CHAT)[number];
export interface QuickMsg {
  t: 'quick';
  key: QuickKey;
}
/** A world ping (Sprint 9), shown to the team on screen, compass and command map. */
export const MARK_KINDS = ['here', 'enemy', 'danger'] as const;
export type MarkKind = (typeof MARK_KINDS)[number];
export interface MarkMsg {
  t: 'mark';
  x: number;
  y: number;
  z: number;
  kind: MarkKind;
}
export const CHAT_MAX = 120;
export const RTC_DATA_MAX = 8192;

export type ClientMsg =
  | HelloMsg
  | RespawnMsg
  | PingMsg
  | AckMsg
  | LoadoutMsg
  | DeployMsg
  | VoteMsg
  | VehicleMsg
  | ChatMsg
  | ReportMsg
  | VoteKickMsg
  | VoiceMsg
  | RtcMsg
  | QuickMsg
  | MarkMsg;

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
  loadout: Loadout;
  match: MatchMsg;
  /** The player's own splash is simulated in their sim (predict it: activeLoadout(l, true)). */
  selfSplash?: boolean;
  /** Weapon ids this server's flags turn off (`combat.Weapon.<Name>.Enabled`); hidden in menus. */
  disabledWeapons?: number[];
  /** Vehicle kinds this server's flags turn off (`veh.<Name>.Enabled`). */
  disabledVehicles?: number[];
  /** The server is a test range (target dummies; the client shows a damage meter). */
  range?: boolean;
  /** Maps in the end-of-match vote. */
  mapPool: string[];
  /**
   * Input pool (Sprint 9). Aim assist works only on 'controller' servers, so a controller
   * never gets help against mouse players. 'new' marks a protected new-player server.
   */
  inputPool?: 'mixed' | 'controller';
  newPlayers?: boolean;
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
  bot?: boolean;
}
/** Who is in the match (sent reliably on every join/leave). Snapshots refer to players by id. */
export interface RosterMsg {
  t: 'roster';
  players: RosterEntry[];
}

/** The player's loadout from life `life` on (prediction switches parameters then). */
export interface LoadoutStateMsg {
  t: 'loadoutState';
  loadout: Loadout;
  life: number;
}
/** Answer to a loadout or deploy request. */
export interface ActionResultMsg {
  t: 'result';
  action: 'loadout' | 'deploy' | 'vote' | 'vehicle' | 'chat' | 'report' | 'votekick';
  ok: boolean;
  reason?: string;
  /** Loadout requests: applied now (station) or at the next respawn. */
  when?: 'now' | 'respawn';
}
export type MatchPhaseName = 'warmup' | 'playing' | 'ended';
/** Match state: sent on every change and once a second. */
export interface MatchMsg {
  t: 'match';
  phase: MatchPhaseName;
  /** Server tick this was measured at, and ticks left in the phase. */
  tick: number;
  ticksLeft: number;
  captures: [number, number];
  captureLimit: number;
  /** Team power (a working generator). */
  power: [boolean, boolean];
  /** Ended: 0/1, or -1 for a draw. */
  winner?: number;
  /** Ended: votes per map id. */
  votes?: Record<string, number>;
}
export interface ScoreRow {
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
/** Scoreboard as clients use it (from the snapshot's score rows since protocol v5). */
export interface ScoresMsg {
  t: 'scores';
  rows: ScoreRow[];
}
/** The server loaded another map: rebuild the world, then expect a new life. */
export interface MapMsg {
  t: 'map';
  mapId: string;
  terrainChecksum: number;
  team: 0 | 1;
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
  | { k: 'spawn'; id: number }
  /** Health restored by a repair beam (target: player id, or structure target id). */
  | { k: 'repair'; a: number; v: number; amount: number }
  | { k: 'flag'; team: 0 | 1; action: 'take' | 'drop' | 'return' | 'capture'; by: number }
  /** A structure was destroyed or came back online (id: structure id). */
  | { k: 'structure'; id: number; online: boolean; by: number }
  | { k: 'power'; team: 0 | 1; on: boolean }
  | { k: 'deploy'; id: number; by: number }
  | { k: 'station'; id: number; by: number }
  /** A vehicle came off a Launch Pad (by: who asked), or was destroyed (by: who did it). */
  | { k: 'vehicle'; id: number; kind: number; action: 'spawn' | 'destroyed'; by: number }
  /** A player got into (seat >= 0) or out of (seat -1) a vehicle. */
  | { k: 'seat'; id: number; vehicle: number; seat: number }
  /** Arena: a round froze (everyone respawned in loadout row `loadout`), went live or ended. */
  | {
      k: 'round';
      round: number;
      state: 'freeze' | 'live' | 'end';
      winner: 0 | 1 | -1;
      loadout: number;
    };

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
export interface ChatOutMsg {
  t: 'chat';
  from: number;
  text: string;
  team: boolean;
}
export interface QuickOutMsg {
  t: 'quick';
  from: number;
  key: QuickKey;
}
export interface MarkOutMsg {
  t: 'mark';
  from: number;
  x: number;
  y: number;
  z: number;
  kind: MarkKind;
}
export interface RtcOutMsg {
  t: 'rtc';
  from: number;
  kind: RtcKind;
  data: string;
}
/** Teammates with voice on (sent when it changes). The lower id makes the WebRTC offer. */
export interface VoicePeersMsg {
  t: 'voicePeers';
  peers: number[];
  /** STUN/TURN servers for RTCPeerConnection. */
  iceServers: { urls: string | string[]; username?: string; credential?: string }[];
}
/** The team's open kick vote, or target -1 when none. */
export interface VoteKickStateMsg {
  t: 'votekick';
  target: number;
  by: number;
  yes: number;
  needed: number;
  /** Seconds left. */
  left: number;
}

export type ServerMsg =
  | WelcomeMsg
  | ChatOutMsg
  | QuickOutMsg
  | MarkOutMsg
  | RtcOutMsg
  | VoicePeersMsg
  | VoteKickStateMsg
  | RejectMsg
  | RosterMsg
  | EventsMsg
  | PongMsg
  | LoadoutStateMsg
  | ActionResultMsg
  | MapMsg;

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
      if (isNum(o.loadoutChecksum)) hello.loadoutChecksum = o.loadoutChecksum;
      if (typeof o.ticket === 'string' && o.ticket.length <= 2048) hello.ticket = o.ticket;
      if (typeof o.loadout === 'object' && o.loadout !== null) hello.loadout = o.loadout as Loadout;
      return hello;
    }
    case 'loadout':
      // Shape only: the server validates the content (validateLoadout).
      return typeof o.loadout === 'object' && o.loadout !== null
        ? { t: 'loadout', loadout: o.loadout as Loadout, station: o.station === true }
        : null;
    case 'deploy':
      return { t: 'deploy' };
    case 'vote':
      return typeof o.mapId === 'string' ? { t: 'vote', mapId: o.mapId.slice(0, 64) } : null;
    case 'respawn':
      return { t: 'respawn' };
    case 'ping':
      return isNum(o.id) && isNum(o.clientTime)
        ? { t: 'ping', id: o.id, clientTime: o.clientTime }
        : null;
    case 'ack':
      return isNum(o.tick) ? { t: 'ack', tick: o.tick } : null;
    case 'vehicle':
      return isNum(o.kind) && Number.isInteger(o.kind) && o.kind >= 0 && o.kind < 16
        ? { t: 'vehicle', kind: o.kind }
        : null;
    case 'chat':
      return typeof o.text === 'string' && o.text.length <= CHAT_MAX * 2
        ? { t: 'chat', text: o.text, team: o.team === true }
        : null;
    case 'quick':
      return (QUICK_CHAT as readonly unknown[]).includes(o.key)
        ? { t: 'quick', key: o.key as QuickKey }
        : null;
    case 'mark':
      return isNum(o.x) &&
        isNum(o.y) &&
        isNum(o.z) &&
        Math.abs(o.x) < 1e5 &&
        Math.abs(o.y) < 1e5 &&
        Math.abs(o.z) < 1e5 &&
        (MARK_KINDS as readonly unknown[]).includes(o.kind)
        ? { t: 'mark', x: o.x, y: o.y, z: o.z, kind: o.kind as MarkKind }
        : null;
    case 'report':
      return isNum(o.target) &&
        typeof o.reason === 'string' &&
        (REPORT_REASONS as readonly string[]).includes(o.reason)
        ? { t: 'report', target: o.target, reason: o.reason as ReportReason }
        : null;
    case 'votekick':
      return isNum(o.target) ? { t: 'votekick', target: o.target, yes: o.yes !== false } : null;
    case 'voice':
      return { t: 'voice', on: o.on === true };
    case 'rtc':
      return isNum(o.to) &&
        (o.kind === 'offer' || o.kind === 'answer' || o.kind === 'ice') &&
        typeof o.data === 'string' &&
        o.data.length <= RTC_DATA_MAX
        ? { t: 'rtc', to: o.to, kind: o.kind, data: o.data }
        : null;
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
