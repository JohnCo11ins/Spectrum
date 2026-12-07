/**
 * The live side of the services, kept in memory: which game servers are up (registry and server
 * browser), parties, and quick-play matchmaking. Nothing here needs to survive a restart: game
 * servers re-register on their next heartbeat and parties are short-lived.
 */
import { randomBytes, randomInt } from 'node:crypto';

export const REGIONS = ['us-east', 'us-west', 'eu-west', 'eu-central'] as const;
export type Region = (typeof REGIONS)[number];

/** What a game server reports on each heartbeat. */
export interface ServerStatus {
  name: string;
  /** WebSocket address players connect to (ws:// or wss://). */
  address: string;
  region: string;
  map: string;
  mode: string;
  protocol: number;
  version: string;
  /** People, not bots: bots leave as people join, so they don't count against room. */
  humans: number;
  bots: number;
  maxPlayers: number;
  /** warmup | playing | ended */
  phase: string;
  /** Seconds left in the match (0 when unknown). */
  secondsLeft: number;
  /** Passworded community servers are listed but quick play skips them. */
  passworded?: boolean;
  /** Matchmaking pool (Sprint 9): standard, new (protected new players) or controller. */
  pool?: Pool;
}

export const POOLS = ['standard', 'new', 'controller'] as const;
export type Pool = (typeof POOLS)[number];
/**
 * Accounts with fewer full matches than this play in the protected new-player pool (the
 * guide asks for the first 10-20). Veterans are never matched into it.
 */
export const NEW_PLAYER_MATCHES = 15;

export interface ServerEntry extends ServerStatus {
  id: string;
  community: boolean;
  /** Community servers: the owner's display name. */
  owner: string;
  ownerId: number;
  lastSeen: number;
  /** Slots promised to tickets that haven't connected yet: id → expiry (ms). */
  reserved: Map<number, number>;
}

/** A server is dropped from the list when it misses heartbeats for this long. */
export const SERVER_TTL_MS = 20_000;
export const HEARTBEAT_SEC = 5;
/** A ticket holds a slot this long (its own lifetime). */
export const TICKET_SEC = 60;
export const PARTY_MAX = 4;

export class Registry {
  readonly servers = new Map<string, ServerEntry>();

  upsert(
    id: string,
    status: ServerStatus,
    owner: { community: boolean; owner: string; ownerId: number },
    nowMs = Date.now(),
  ): ServerEntry {
    const prev = this.servers.get(id);
    const e: ServerEntry = {
      ...status,
      id,
      community: owner.community,
      owner: owner.owner,
      ownerId: owner.ownerId,
      lastSeen: nowMs,
      reserved: prev?.reserved ?? new Map(),
    };
    // A connected player shows up in `humans`: drop the oldest reservations it may cover.
    this.servers.set(id, e);
    return e;
  }

  get(id: string, nowMs = Date.now()): ServerEntry | undefined {
    const e = this.servers.get(id);
    if (!e) return undefined;
    if (nowMs - e.lastSeen > SERVER_TTL_MS) {
      this.servers.delete(id);
      return undefined;
    }
    return e;
  }

  remove(id: string): void {
    this.servers.delete(id);
  }

  list(nowMs = Date.now()): ServerEntry[] {
    const out: ServerEntry[] = [];
    for (const id of [...this.servers.keys()]) {
      const e = this.get(id, nowMs);
      if (e) out.push(e);
    }
    return out;
  }

  /** Free slots, counting live reservations. */
  room(e: ServerEntry, nowMs = Date.now()): number {
    for (const [k, exp] of e.reserved) if (exp < nowMs) e.reserved.delete(k);
    return e.maxPlayers - e.humans - e.reserved.size;
  }

  reserve(e: ServerEntry, account: number, nowMs = Date.now()): void {
    e.reserved.set(account, nowMs + TICKET_SEC * 1000);
  }

  /** The game server saw this account join: its reservation is used up. */
  joined(e: ServerEntry, account: number): void {
    e.reserved.delete(account);
  }
}

/** Public view of a server for the browser (no internal fields). */
export function publicServer(e: ServerEntry, room: number) {
  return {
    id: e.id,
    name: e.name,
    address: e.address,
    region: e.region,
    map: e.map,
    mode: e.mode,
    protocol: e.protocol,
    version: e.version,
    humans: e.humans,
    bots: e.bots,
    maxPlayers: e.maxPlayers,
    room: Math.max(0, room),
    phase: e.phase,
    secondsLeft: e.secondsLeft,
    community: e.community,
    owner: e.owner,
    passworded: !!e.passworded,
  };
}

// ---------------------------------------------------------------- parties

export interface PartyMember {
  account: number;
  name: string;
}

export interface PartyMatch {
  server: string;
  address: string;
  /** account → join ticket */
  tickets: Map<number, string>;
  at: number;
}

export interface Party {
  id: number;
  code: string;
  leader: number;
  members: PartyMember[];
  created: number;
  match: PartyMatch | null;
}

// No 0/O or 1/I/L: codes are read out loud on voice chat.
const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

export class Parties {
  private byCode = new Map<string, Party>();
  private byAccount = new Map<number, Party>();
  private nextId = 1;

  of(account: number): Party | undefined {
    return this.byAccount.get(account);
  }

  byJoinCode(code: string): Party | undefined {
    return this.byCode.get(code.toUpperCase());
  }

  create(m: PartyMember): Party {
    this.leave(m.account);
    let code = '';
    do {
      code = Array.from({ length: 6 }, () => CODE_CHARS[randomInt(CODE_CHARS.length)]).join('');
    } while (this.byCode.has(code));
    const p: Party = {
      id: this.nextId++,
      code,
      leader: m.account,
      members: [m],
      created: Date.now(),
      match: null,
    };
    this.byCode.set(code, p);
    this.byAccount.set(m.account, p);
    return p;
  }

  join(code: string, m: PartyMember): Party | { error: string } {
    const p = this.byJoinCode(code);
    if (!p) return { error: 'no party with that code' };
    if (p.members.some((x) => x.account === m.account)) return p;
    if (p.members.length >= PARTY_MAX) return { error: `parties hold ${PARTY_MAX}` };
    this.leave(m.account);
    p.members.push(m);
    this.byAccount.set(m.account, p);
    return p;
  }

  leave(account: number): void {
    const p = this.byAccount.get(account);
    if (!p) return;
    this.byAccount.delete(account);
    p.members = p.members.filter((x) => x.account !== account);
    if (!p.members.length) {
      this.byCode.delete(p.code);
      return;
    }
    if (p.leader === account) p.leader = p.members[0]!.account;
  }
}

// ---------------------------------------------------------------- matchmaking

/** Asks the orchestrator (Agones) for a fresh game server when no listed one has room. */
export interface Allocator {
  allocate(region: string): Promise<{ id: string; address: string } | null>;
}

export interface QuickPlayRequest {
  region?: string;
  protocol: number;
  size: number;
  /** Pool to match in (default standard). */
  pool?: Pool;
}

/**
 * Quick play: the best listed official server for a group of `size`.
 * - Same protocol, not ended, not passworded, room for the whole group.
 * - Your region first; others only when yours has nothing.
 * - Among those: the most people (a fuller match starts sooner and plays better), then the most
 *   time left (don't drop a party into the last minute).
 */
export function pickServer(
  reg: Registry,
  req: QuickPlayRequest,
  nowMs = Date.now(),
): ServerEntry | null {
  const ok = reg
    .list(nowMs)
    .filter(
      (e) =>
        !e.community &&
        !e.passworded &&
        e.protocol === req.protocol &&
        (e.pool ?? 'standard') === (req.pool ?? 'standard') &&
        e.phase !== 'ended' &&
        (e.phase !== 'playing' || e.secondsLeft === 0 || e.secondsLeft > 120) &&
        reg.room(e, nowMs) >= req.size,
    );
  const score = (e: ServerEntry) => e.humans * 10_000 + Math.min(e.secondsLeft, 9_999);
  const best = (list: ServerEntry[]) =>
    list.length ? list.reduce((a, b) => (score(b) > score(a) ? b : a)) : null;
  return best(ok.filter((e) => e.region === req.region)) ?? best(ok);
}

export const newServerId = () => `srv_${randomBytes(6).toString('hex')}`;
