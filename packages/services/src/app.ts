import { createHash } from 'node:crypto';
import {
  Maps,
  isTrialMap,
  loadMap,
  verifyTrialRun,
  type Ghost,
  type LoadedMap,
} from '@spectrum/core';
/**
 * The services' HTTP API (JSON). One process for now; the parts are separable (accounts, lobby,
 * fair play) when load asks for it. See TDD 12 for the endpoint list and who may call what.
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { Store, type Account, type MatchLine, type Stats } from './db.js';
import {
  HEARTBEAT_SEC,
  PARTY_MAX,
  Parties,
  REGIONS,
  Registry,
  TICKET_SEC,
  newServerId,
  NEW_PLAYER_MATCHES,
  POOLS,
  pickServer,
  publicServer,
  type Allocator,
  type Pool,
  type Party,
  type ServerEntry,
  type ServerStatus,
} from './lobby.js';
import { Oidc, type OidcProviderConfig } from './oidc.js';
import {
  nowSeconds,
  signSession,
  signTicket,
  ticketKeys,
  verifySession,
  type TicketKeys,
} from './tickets.js';

export interface ServicesConfig {
  port: number;
  host?: string;
  /** Our public base URL (OIDC redirect URIs). */
  publicUrl: string;
  dbPath: string;
  /** HMAC secret for session tokens. */
  sessionSecret: string;
  /** Session lifetime (days). */
  sessionDays: number;
  /** Ed25519 private key (PEM) for join tickets; a fresh one when absent (dev). */
  ticketKeyPem?: string;
  /** Official game servers register with this key. */
  fleetKey: string;
  /** Moderators' API key (reports, bans). Empty disables the admin API. */
  adminKey: string;
  oidc: OidcProviderConfig[];
  /** Origins allowed to call the API from a browser (the client's site). '*' for dev. */
  allowedOrigins: string[];
  /** Where sign-in may send the browser back to (prefixes). */
  allowedReturns: string[];
  allocator?: Allocator;
  fetcher?: typeof fetch;
  /**
   * Proxies in front of us that append to X-Forwarded-For (0: none, use the socket address).
   * Rate limits key on the client address, so behind a load balancer this must be set or every
   * player shares the proxy's limit. nginx: 1. Google Cloud HTTPS load balancer: 2.
   */
  trustProxyHops?: number;
}

export function configFromEnv(env = process.env): ServicesConfig {
  const port = Number(env.PORT ?? 8080);
  const list = (v: string | undefined, d: string) =>
    (v ?? d)
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
  return {
    port,
    publicUrl: env.PUBLIC_URL ?? `http://localhost:${port}`,
    dbPath: env.DB_PATH ?? 'spectrum.db',
    sessionSecret: env.SESSION_SECRET ?? 'dev-only-session-secret',
    sessionDays: Number(env.SESSION_DAYS ?? 30),
    ...(env.TICKET_KEY_PEM ? { ticketKeyPem: env.TICKET_KEY_PEM } : {}),
    fleetKey: env.FLEET_KEY ?? 'dev-fleet-key',
    adminKey: env.ADMIN_KEY ?? '',
    oidc: env.OIDC_PROVIDERS ? (JSON.parse(env.OIDC_PROVIDERS) as OidcProviderConfig[]) : [],
    allowedOrigins: list(env.ALLOWED_ORIGINS, '*'),
    allowedReturns: list(env.ALLOWED_RETURNS, 'http://localhost:'),
    trustProxyHops: Number(env.TRUST_PROXY_HOPS ?? 0),
  };
}

// ---------------------------------------------------------------- names

const NAME_RE = /^[\p{L}\p{N}_\-. ]{3,16}$/u;

/** Display names: 3 to 16 letters, digits, spaces, `_-.`; spaces collapsed. */
export function cleanName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const n = raw.normalize('NFKC').replace(/\s+/g, ' ').trim();
  return NAME_RE.test(n) ? n : null;
}

// ---------------------------------------------------------------- http helpers

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

const MAX_BODY = 64 * 1024;
/** A time-trial run carries its ghost: 9 bytes per tick, base64, up to TRIAL_MAX_SECONDS. */
const MAX_TRIAL_BODY = 512 * 1024;

async function readJson(
  req: IncomingMessage,
  maxBody = MAX_BODY,
): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) {
    size += (c as Buffer).length;
    if (size > maxBody) throw new HttpError(413, 'body too large');
    chunks.push(c as Buffer);
  }
  if (!size) return {};
  try {
    const o = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (typeof o !== 'object' || o === null || Array.isArray(o)) throw new Error();
    return o as Record<string, unknown>;
  } catch {
    throw new HttpError(400, 'invalid JSON');
  }
}

function bearer(req: IncomingMessage): string {
  const h = req.headers.authorization ?? '';
  return h.startsWith('Bearer ') ? h.slice(7).trim() : '';
}

function sameKey(a: string, b: string): boolean {
  if (!a || !b) return false;
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** The matchmaking pool for a group: controller on request, new while everyone is new. */
export function matchPool(controller: boolean, matches: number[]): Pool {
  if (controller) return 'controller';
  return matches.length > 0 && matches.every((m) => m < NEW_PLAYER_MATCHES) ? 'new' : 'standard';
}

/** Events the client's onboarding reporter may send (anything else is dropped). */
const ONBOARDING_EVENTS = new Set([
  'session_start',
  'tutorial_start',
  'tutorial_step',
  'tutorial_done',
  'tutorial_skip',
  'match_start',
  'match_end',
]);

/** An anonymous client id: the reporter's random UUID, or a placeholder. */
function clientId(v: unknown): string {
  return typeof v === 'string' && /^[\w-]{8,64}$/.test(v) ? v : 'unknown';
}

/**
 * Group crashes by what went wrong and where: the message with numbers stripped, and the
 * first stack frame without its line and column (builds move those).
 */
export function crashSignature(message: string, stack: string): string {
  const msg = message.replace(/\d+/g, 'N').slice(0, 120);
  const frame =
    stack
      .split('\n')
      .map((l) => l.trim())
      .find((l) => l.startsWith('at ') || l.includes('@'))
      ?.replace(/:\d+:\d+\)?$/, '')
      .replace(/\?[^\s)]*/, '') ?? '';
  return createHash('sha1').update(`${msg}|${frame}`).digest('hex').slice(0, 16);
}

/** Small per-key token bucket for sign-in, reports and other abusable endpoints. */
class RateLimit {
  private buckets = new Map<string, { tokens: number; at: number }>();
  constructor(
    private readonly perMinute: number,
    private readonly burst: number,
  ) {}
  take(key: string, now = Date.now()): boolean {
    const b = this.buckets.get(key) ?? { tokens: this.burst, at: now };
    b.tokens = Math.min(this.burst, b.tokens + ((now - b.at) / 60_000) * this.perMinute);
    b.at = now;
    if (this.buckets.size > 50_000) this.buckets.clear();
    this.buckets.set(key, b);
    if (b.tokens < 1) return false;
    b.tokens -= 1;
    return true;
  }
}

function num(v: unknown, what: string): number {
  const n = Number(v);
  if (!Number.isFinite(n)) throw new HttpError(400, `${what} must be a number`);
  return n;
}

function str(v: unknown, what: string, max = 200): string {
  if (typeof v !== 'string' || !v || v.length > max) throw new HttpError(400, `${what} required`);
  return v;
}

function parseStatus(o: unknown): ServerStatus {
  const s = (o ?? {}) as Record<string, unknown>;
  const address = str(s.address, 'status.address', 300);
  if (!/^wss?:\/\//.test(address)) throw new HttpError(400, 'status.address must be ws(s)://');
  return {
    name: (typeof s.name === 'string' ? s.name : 'Spectrum server').slice(0, 48),
    address,
    region: typeof s.region === 'string' ? s.region.slice(0, 24) : 'unknown',
    map: typeof s.map === 'string' ? s.map.slice(0, 48) : '',
    mode: typeof s.mode === 'string' ? s.mode.slice(0, 16) : 'ctf',
    protocol: num(s.protocol, 'status.protocol'),
    version: typeof s.version === 'string' ? s.version.slice(0, 32) : '',
    humans: Math.max(0, Math.floor(Number(s.humans) || 0)),
    bots: Math.max(0, Math.floor(Number(s.bots) || 0)),
    maxPlayers: Math.max(1, Math.min(128, Math.floor(Number(s.maxPlayers) || 32))),
    phase: typeof s.phase === 'string' ? s.phase.slice(0, 16) : 'playing',
    secondsLeft: Math.max(0, Math.floor(Number(s.secondsLeft) || 0)),
    passworded: s.passworded === true,
    pool: (POOLS as readonly unknown[]).includes(s.pool) ? (s.pool as Pool) : 'standard',
  };
}

// ---------------------------------------------------------------- the app

export class Services {
  readonly store: Store;
  readonly registry = new Registry();
  readonly parties = new Parties();
  readonly keys: TicketKeys;
  readonly oidc: Oidc;
  private http: Server | null = null;
  private authLimit = new RateLimit(20, 10);
  private apiLimit = new RateLimit(240, 60);
  /** Replaying a run costs CPU: a few submissions a minute per player. */
  private trialLimit = new RateLimit(6, 3);
  private alphaLimit = new RateLimit(30, 10);
  private trialMaps = new Map<string, LoadedMap>();
  /** Allocations in flight, by region and protocol (quick play waits on them). */
  private allocating = new Map<string, Promise<ServerEntry | null>>();

  constructor(readonly cfg: ServicesConfig) {
    this.store = new Store(cfg.dbPath);
    this.keys = ticketKeys(cfg.ticketKeyPem);
    this.oidc = new Oidc(cfg.oidc, cfg.publicUrl.replace(/\/$/, ''), cfg.fetcher);
  }

  async start(): Promise<number> {
    this.http = createServer((req, res) => void this.handle(req, res));
    await new Promise<void>((resolve) =>
      this.http!.listen(this.cfg.port, this.cfg.host ?? '0.0.0.0', resolve),
    );
    const a = this.http.address();
    return typeof a === 'object' && a ? a.port : this.cfg.port;
  }

  async stop(): Promise<void> {
    await new Promise<void>((resolve) =>
      this.http ? this.http.close(() => resolve()) : resolve(),
    );
    this.http = null;
    this.store.close();
  }

  // ---------------------------------------------------------------- auth helpers

  session(account: Account): string {
    return signSession(this.cfg.sessionSecret, {
      sub: account.id,
      name: account.name,
      exp: nowSeconds() + this.cfg.sessionDays * 86400,
    });
  }

  /** The signed-in account, or 401/403. */
  private user(req: IncomingMessage): Account {
    const c = verifySession(this.cfg.sessionSecret, bearer(req));
    if (!c) throw new HttpError(401, 'sign in first');
    const a = this.store.account(c.sub);
    if (!a) throw new HttpError(401, 'account gone');
    if (this.store.banned(a))
      throw new HttpError(
        403,
        `banned until ${new Date(a.bannedUntil * 1000).toISOString()}: ${a.banReason}`,
      );
    return a;
  }

  /** The calling game server's identity from its key: official (fleet key) or community. */
  private serverCaller(req: IncomingMessage): {
    community: boolean;
    owner: string;
    ownerId: number;
  } {
    const key = bearer(req);
    if (sameKey(key, this.cfg.fleetKey)) return { community: false, owner: '', ownerId: 0 };
    const ck = key.startsWith('csk_') ? this.store.communityKey(key) : undefined;
    if (ck) {
      const owner = this.store.account(ck.owner);
      if (owner && !this.store.banned(owner))
        return { community: true, owner: owner.name, ownerId: owner.id };
    }
    throw new HttpError(401, 'server key required');
  }

  /** A registered server that the caller is allowed to speak for. */
  private ownServer(req: IncomingMessage, id: string): ServerEntry {
    const who = this.serverCaller(req);
    const e = this.registry.get(id);
    if (!e) throw new HttpError(404, 'not registered (register again)');
    if (e.community !== who.community || e.ownerId !== who.ownerId)
      throw new HttpError(403, 'not your server');
    return e;
  }

  private admin(req: IncomingMessage): void {
    if (!this.cfg.adminKey || !sameKey(bearer(req), this.cfg.adminKey))
      throw new HttpError(401, 'admin key required');
  }

  private ticketFor(a: Account, e: ServerEntry, party: number): string {
    this.registry.reserve(e, a.id);
    return signTicket(this.keys, {
      sub: a.id,
      name: a.name,
      server: e.id,
      party,
      exp: nowSeconds() + TICKET_SEC,
    });
  }

  private partyView(p: Party, me: number) {
    return {
      code: p.code,
      leader: p.leader,
      members: p.members,
      max: PARTY_MAX,
      match: p.match
        ? {
            server: p.match.server,
            address: p.match.address,
            ticket: p.match.tickets.get(me) ?? null,
            at: p.match.at,
          }
        : null,
    };
  }

  /** Ask the fleet for a server and list it at once, so tickets can hold slots before it reports. */
  private async allocate(region: string, protocol: number): Promise<ServerEntry | null> {
    const got = await this.cfg.allocator!.allocate(region);
    if (!got) return null;
    // It may have registered itself already (then its own status wins).
    return (
      this.registry.get(got.id) ??
      this.registry.upsert(
        got.id,
        {
          name: 'Spectrum',
          address: got.address,
          region,
          map: '',
          mode: 'ctf',
          protocol,
          version: '',
          humans: 0,
          bots: 0,
          maxPlayers: 32,
          phase: 'warmup',
          secondsLeft: 0,
        },
        { community: false, owner: '', ownerId: 0 },
      )
    );
  }

  /** The caller's address: the socket's, or the one our trusted proxies saw. */
  private clientIp(req: IncomingMessage): string {
    const hops = this.cfg.trustProxyHops ?? 0;
    const xff = req.headers['x-forwarded-for'];
    if (hops > 0 && typeof xff === 'string') {
      const parts = xff
        .split(',')
        .map((p) => p.trim())
        .filter(Boolean);
      // Each trusted proxy appended one entry; anything further left the client could forge.
      const ip = parts[parts.length - hops];
      if (ip) return ip;
    }
    return req.socket.remoteAddress ?? '';
  }

  // ---------------------------------------------------------------- routing

  private async handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const origin = req.headers.origin;
    const allowed = this.cfg.allowedOrigins;
    if (origin && (allowed.includes('*') || allowed.includes(origin))) {
      res.setHeader('access-control-allow-origin', allowed.includes('*') ? '*' : origin);
      res.setHeader('vary', 'origin');
      res.setHeader('access-control-allow-headers', 'authorization, content-type');
      res.setHeader('access-control-allow-methods', 'GET, POST, PATCH, DELETE, OPTIONS');
    }
    if (req.method === 'OPTIONS') {
      res.writeHead(204).end();
      return;
    }
    const send = (status: number, body: unknown) => {
      res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(JSON.stringify(body));
    };
    try {
      const ip = this.clientIp(req);
      // Official game servers (fleet key) are exempt: many can share an address behind NAT, and
      // each heartbeats every few seconds.
      const fleet = sameKey(bearer(req), this.cfg.fleetKey);
      if (!fleet && !this.apiLimit.take(ip)) throw new HttpError(429, 'slow down');
      const url = new URL(req.url ?? '/', 'http://x');
      const out = await this.route(req, res, url, req.method ?? 'GET', url.pathname.split('/'));
      if (out !== undefined) send(200, out);
    } catch (e) {
      if (e instanceof HttpError) send(e.status, { error: e.message });
      else {
        console.error(e);
        send(500, { error: 'internal error' });
      }
    }
  }

  /** Returns the JSON body to send, or undefined when the handler wrote the response itself. */
  /** A time-trial course by id (loaded once). */
  private trialMap(id: string): LoadedMap {
    let m = this.trialMaps.get(id);
    if (!m) {
      const def = Maps[id];
      if (!def || !isTrialMap(def)) throw new HttpError(404, 'no such course');
      m = loadMap(def);
      this.trialMaps.set(id, m);
    }
    return m;
  }

  private async route(
    req: IncomingMessage,
    res: ServerResponse,
    url: URL,
    method: string,
    seg: string[],
  ): Promise<unknown> {
    if (seg.length > 4) throw new HttpError(404, 'not found');
    const [, a = '', b = '', c = ''] = seg;
    const ip = this.clientIp(req);
    const key = `${method} /${[a, b, c].filter(Boolean).join('/')}`;

    switch (key) {
      case 'GET /healthz':
        return { ok: true };
      case 'GET /keys':
        return { ticketPublicKey: this.keys.publicPem };
      case 'GET /config':
        return {
          providers: this.cfg.oidc.map((p) => ({ id: p.id, label: p.label })),
          regions: REGIONS,
          partyMax: PARTY_MAX,
        };

      // ---------------------------------------------------------------- sign-in
      case 'POST /auth/guest': {
        if (!this.authLimit.take(ip)) throw new HttpError(429, 'too many sign-ins');
        const body = await readJson(req);
        const name = cleanName(body.name) ?? `Guest${Math.floor(1000 + Math.random() * 9000)}`;
        const acc = this.store.createAccount(name, true);
        return { token: this.session(acc), account: acc };
      }
      case 'GET /auth/' + b + '/callback': {
        const code = url.searchParams.get('code') ?? '';
        const state = url.searchParams.get('state') ?? '';
        let target = this.cfg.allowedReturns[0] ?? '/';
        try {
          const id = await this.oidc.finish(b, code, state);
          target = id.returnTo;
          let acc: Account;
          if (id.link && this.store.account(id.link)?.guest) {
            if (!this.store.linkIdentity(id.link, b, id.subject))
              throw new Error('that sign-in already belongs to another account');
            acc = this.store.account(id.link)!;
          } else {
            acc = this.store.accountForIdentity(b, id.subject, cleanName(id.name) ?? 'Player');
          }
          if (this.store.banned(acc)) throw new Error(`banned: ${acc.banReason}`);
          res.writeHead(302, { location: `${target}#spectrum_session=${this.session(acc)}` });
        } catch (e) {
          const msg = encodeURIComponent(e instanceof Error ? e.message : 'sign-in failed');
          res.writeHead(302, { location: `${target}#spectrum_error=${msg}` });
        }
        res.end();
        return undefined;
      }
      case 'POST /auth/' + b + '/start': {
        if (!this.authLimit.take(ip)) throw new HttpError(429, 'too many sign-ins');
        if (!this.oidc.provider(b)) throw new HttpError(404, 'unknown provider');
        const body = await readJson(req);
        const returnTo = str(body.return, 'return', 500);
        if (!this.cfg.allowedReturns.some((p) => returnTo.startsWith(p)))
          throw new HttpError(400, 'return URL not allowed');
        const link = bearer(req) ? this.user(req) : null;
        return { url: await this.oidc.start(b, returnTo, link?.guest ? link.id : 0) };
      }

      // ---------------------------------------------------------------- profiles
      case 'GET /me': {
        const me = this.user(req);
        const p = this.parties.of(me.id);
        return {
          account: me,
          stats: this.store.stats(me.id),
          party: p ? this.partyView(p, me.id) : null,
          token: this.session(me), // refreshed
        };
      }
      case 'PATCH /me': {
        const me = this.user(req);
        const name = cleanName((await readJson(req)).name);
        if (!name) throw new HttpError(400, 'names are 3 to 16 letters, digits, spaces, _-.');
        this.store.rename(me.id, name);
        const acc = this.store.account(me.id)!;
        return { account: acc, token: this.session(acc) };
      }
      case 'GET /profiles/' + b: {
        const acc = this.store.account(num(b, 'id'));
        if (!acc) throw new HttpError(404, 'no such player');
        return {
          id: acc.id,
          name: acc.name,
          guest: acc.guest,
          created: acc.created,
          stats: this.store.stats(acc.id),
        };
      }
      // ---------------------------------------------------------------- time trials
      case 'GET /trials/' + b: {
        this.trialMap(b);
        return {
          course: b,
          rows: this.store.trialBoard(b).map((r) => ({ ...r, timeSec: r.ticks / 60 })),
        };
      }
      case 'GET /trials/' + b + '/' + c: {
        const ghost = this.store.trialGhost(b, num(c, 'id'));
        if (!ghost) throw new HttpError(404, 'no run');
        return { ghost: JSON.parse(ghost) as unknown };
      }
      case 'POST /trials/' + b: {
        const me = this.user(req);
        if (me.guest) throw new HttpError(403, 'sign in to post times');
        if (!this.trialLimit.take(String(me.id))) throw new HttpError(429, 'too many runs');
        const map = this.trialMap(b);
        const ghost = (await readJson(req, MAX_TRIAL_BODY)).ghost as Ghost;
        // The replay decides the time; what the client says about it is ignored.
        const v = verifyTrialRun(ghost, map);
        if (!v.ok) throw new HttpError(400, `run refused: ${v.reason}`);
        const best = this.store.submitTrial(me.id, b, {
          route: v.route!,
          armor: v.armor!,
          ticks: v.ticks!,
          ghost: JSON.stringify(ghost),
        });
        return { timeSec: v.timeSec, route: v.route, best: best.ticks / 60, ...best };
      }

      case 'GET /leaderboard':
        return {
          stat: url.searchParams.get('stat') ?? 'kills',
          rows: this.store.leaderboard((url.searchParams.get('stat') ?? 'kills') as keyof Stats),
        };

      // ---------------------------------------------------------------- server registry
      case 'GET /servers': {
        const region = url.searchParams.get('region');
        return {
          servers: this.registry
            .list()
            .filter((e) => !region || e.region === region)
            .map((e) => publicServer(e, this.registry.room(e))),
        };
      }
      case 'POST /servers/register': {
        const who = this.serverCaller(req);
        const body = await readJson(req);
        const status = parseStatus(body.status);
        // Official servers name themselves (their Agones GameServer name); community servers
        // get an id from us, or keep theirs across restarts if it is still theirs.
        let id = typeof body.id === 'string' && /^[\w.-]{3,64}$/.test(body.id) ? body.id : '';
        const prev = id ? this.registry.get(id) : undefined;
        if (who.community && (!id || (prev && prev.ownerId !== who.ownerId))) id = newServerId();
        if (!id) id = newServerId();
        this.registry.upsert(id, status, who);
        return { id, heartbeatSec: HEARTBEAT_SEC, ticketPublicKey: this.keys.publicPem };
      }
      case 'POST /servers/' + b + '/heartbeat': {
        const prev = this.ownServer(req, b);
        const body = await readJson(req);
        // Only the ownership carries over; everything else comes from this heartbeat.
        const owner = { community: prev.community, owner: prev.owner, ownerId: prev.ownerId };
        const e = this.registry.upsert(b, parseStatus(body.status), owner);
        // Accounts that connected used their reservation; banned ones must go.
        const accounts = Array.isArray(body.accounts) ? body.accounts.map(Number) : [];
        const kick: { account: number; reason: string }[] = [];
        for (const id of accounts) {
          this.registry.joined(e, id);
          const acc = this.store.account(id);
          if (acc && this.store.banned(acc)) kick.push({ account: id, reason: acc.banReason });
        }
        return { ok: true, kick };
      }
      case 'DELETE /servers/' + b:
        this.ownServer(req, b);
        this.registry.remove(b);
        return { ok: true };
      case 'POST /servers/' + b + '/results': {
        const e = this.ownServer(req, b);
        // Community servers run code we don't control: their numbers don't touch profiles.
        if (e.community) return { ok: true, counted: false };
        const body = await readJson(req);
        const lines = (Array.isArray(body.lines) ? body.lines : []).slice(0, 128) as MatchLine[];
        const id = this.store.recordMatch(
          b,
          String(body.map ?? e.map).slice(0, 48),
          Number(body.winner ?? -1),
          lines.filter((l) => l && Number.isInteger(l.account)),
        );
        return { ok: true, counted: true, match: id };
      }
      case 'POST /servers/' + b + '/reports': {
        // An in-game report, filed by the server on the player's behalf (it knows both
        // accounts and can attach the replay it recorded).
        const e = this.ownServer(req, b);
        const body = await readJson(req);
        const reporter = num(body.reporter, 'reporter');
        if (this.store.recentReports(reporter, 3600) >= 10)
          return { ok: false, error: 'report limit reached' };
        const id = this.store.addReport({
          reporter,
          target: num(body.target, 'target'),
          server: e.id,
          reason: str(body.reason, 'reason', 32),
          details: typeof body.details === 'string' ? body.details.slice(0, 500) : '',
          replay: typeof body.replay === 'string' ? body.replay.slice(0, 200) : '',
        });
        return { ok: true, report: id };
      }

      // ---------------------------------------------------------------- joining
      case 'POST /join': {
        const me = this.user(req);
        const body = await readJson(req);
        const e = this.registry.get(str(body.server, 'server', 80));
        if (!e) throw new HttpError(404, 'that server is gone');
        if (this.registry.room(e) < 1) throw new HttpError(409, 'server full');
        const p = this.parties.of(me.id);
        return { server: e.id, address: e.address, ticket: this.ticketFor(me, e, p?.id ?? 0) };
      }
      case 'POST /matchmaking/quickplay': {
        const me = this.user(req);
        const body = await readJson(req);
        const p = this.parties.of(me.id);
        if (p && p.leader !== me.id) throw new HttpError(409, 'the party leader starts matches');
        const members = p ? p.members : [{ account: me.id, name: me.name }];
        const region = typeof body.region === 'string' ? body.region : undefined;
        const protocol = num(body.protocol, 'protocol');
        // Pools: controller players (who asked for it) play together; a group where everyone
        // is new plays in the protected new-player pool, falling back to standard when no
        // new-player server has room. One veteran in the party: standard.
        const pool = matchPool(
          body.input === 'controller',
          members.map((m) => this.store.stats(m.account).matches),
        );
        const pickIn = (pl: Pool) =>
          pickServer(this.registry, {
            ...(region ? { region } : {}),
            protocol,
            size: members.length,
            pool: pl,
          });
        const pick = () => pickIn(pool) ?? (pool === 'new' ? pickIn('standard') : null);
        let e = pick();
        // No room: scale up. Requests that arrive while a server is being allocated for their
        // region wait for it and fill it, rather than each allocating their own (a rush of
        // players would otherwise start one server per player).
        for (let tries = 0; !e && this.cfg.allocator && tries < 4; tries++) {
          const key = `${region ?? REGIONS[0]}/${protocol}`;
          const pending = this.allocating.get(key);
          if (pending) {
            await pending;
            e = pick();
            continue;
          }
          const job = this.allocate(region ?? REGIONS[0]!, protocol);
          this.allocating.set(key, job);
          try {
            e = await job;
          } finally {
            this.allocating.delete(key);
          }
          if (!e) break; // the fleet is out of servers
          if (this.registry.room(e) < members.length) e = pick();
        }
        if (!e) throw new HttpError(503, 'no server free right now, try again shortly');
        const tickets = new Map<number, string>();
        for (const m of members) {
          const acc = this.store.account(m.account);
          if (acc) tickets.set(m.account, this.ticketFor(acc, e, p?.id ?? 0));
        }
        if (p) p.match = { server: e.id, address: e.address, tickets, at: Date.now() };
        return { server: e.id, address: e.address, ticket: tickets.get(me.id), pool: e.pool };
      }

      // ---------------------------------------------------------------- parties
      case 'POST /parties': {
        const me = this.user(req);
        return this.partyView(this.parties.create({ account: me.id, name: me.name }), me.id);
      }
      case 'POST /parties/join': {
        const me = this.user(req);
        const r = this.parties.join(str((await readJson(req)).code, 'code', 12), {
          account: me.id,
          name: me.name,
        });
        if ('error' in r) throw new HttpError(404, r.error);
        return this.partyView(r, me.id);
      }
      case 'POST /parties/leave': {
        const me = this.user(req);
        this.parties.leave(me.id);
        return { ok: true };
      }
      case 'GET /parties/mine': {
        const me = this.user(req);
        const p = this.parties.of(me.id);
        return { party: p ? this.partyView(p, me.id) : null };
      }

      // ---------------------------------------------------------------- community servers
      case 'POST /community/keys': {
        const me = this.user(req);
        if (me.guest) throw new HttpError(403, 'sign in with an account to host a server');
        if (this.store.communityKeyCount(me.id) >= 3)
          throw new HttpError(409, 'three keys at most');
        const raw = (await readJson(req)).label;
        const label = typeof raw === 'string' && raw.trim() ? raw.trim().slice(0, 48) : 'server';
        return { key: this.store.createCommunityKey(me.id, label) };
      }

      // ---------------------------------------------------------------- fair play
      case 'POST /reports': {
        const me = this.user(req);
        if (me.guest) throw new HttpError(403, 'guests report in game (the server files it)');
        if (this.store.recentReports(me.id, 3600) >= 10)
          throw new HttpError(429, 'report limit reached');
        const body = await readJson(req);
        const id = this.store.addReport({
          reporter: me.id,
          target: num(body.target, 'target'),
          server: typeof body.server === 'string' ? body.server.slice(0, 80) : '',
          reason: str(body.reason, 'reason', 32),
          details: typeof body.details === 'string' ? body.details.slice(0, 500) : '',
          replay: '',
        });
        return { ok: true, report: id };
      }
      // ---------------------------------------------------------------- closed alpha
      case 'POST /onboarding': {
        if (!this.alphaLimit.take(ip)) throw new HttpError(429, 'slow down');
        const body = await readJson(req);
        const client = clientId(body.client);
        const events = (Array.isArray(body.events) ? body.events : [])
          .slice(0, 50)
          .flatMap((e: unknown) => {
            const o = e as Record<string, unknown>;
            const event = typeof o?.event === 'string' ? o.event : '';
            if (!ONBOARDING_EVENTS.has(event)) return [];
            const at = Number(o.at);
            return [
              {
                event,
                detail: typeof o.detail === 'string' ? o.detail.slice(0, 60) : '',
                // Clients' clocks drift: keep what they say only if it is within a day of ours.
                at: Number.isFinite(at) && Math.abs(at - Date.now()) < 86_400_000 ? at : Date.now(),
              },
            ];
          });
        this.store.addOnboarding(client, events);
        return { ok: true, stored: events.length };
      }
      case 'POST /feedback': {
        if (!this.alphaLimit.take(ip)) throw new HttpError(429, 'slow down');
        const body = await readJson(req);
        const text = str(body.text, 'text', 4000).trim();
        if (text.length < 3) throw new HttpError(400, 'tell us a little more');
        const me = bearer(req) ? this.user(req) : null;
        const context = JSON.stringify(body.context ?? {}).slice(0, 8000);
        return {
          ok: true,
          id: this.store.addFeedback(me?.id ?? null, clientId(body.client), text, context),
        };
      }
      case 'POST /crash': {
        if (!this.alphaLimit.take(ip)) throw new HttpError(429, 'slow down');
        const body = await readJson(req);
        const message = str(body.message, 'message', 500);
        const stack = typeof body.stack === 'string' ? body.stack.slice(0, 4000) : '';
        this.store.addCrash({
          signature: crashSignature(message, stack),
          client: clientId(body.client),
          message,
          stack,
          build: typeof body.build === 'string' ? body.build.slice(0, 40) : '',
        });
        return { ok: true };
      }
      case 'GET /admin/onboarding':
        this.admin(req);
        return this.store.onboardingReport();
      case 'GET /admin/feedback':
        this.admin(req);
        return { feedback: this.store.feedback() };
      case 'GET /admin/crashes':
        this.admin(req);
        return this.store.crashReport(Number(url.searchParams.get('days') ?? 7) || 7);

      case 'GET /admin/reports':
        this.admin(req);
        return {
          reports: this.store.reports(
            (url.searchParams.get('status') as 'open' | 'actioned' | 'dismissed') ?? 'open',
          ),
        };
      case 'POST /admin/reports/' + c: {
        this.admin(req);
        const status = (await readJson(req)).status;
        if (status !== 'actioned' && status !== 'dismissed' && status !== 'open')
          throw new HttpError(400, 'status: open | actioned | dismissed');
        this.store.setReportStatus(num(c, 'id'), status);
        return { ok: true };
      }
      case 'POST /admin/bans': {
        this.admin(req);
        const body = await readJson(req);
        const account = num(body.account, 'account');
        if (!this.store.account(account)) throw new HttpError(404, 'no such account');
        const hours = num(body.hours, 'hours');
        const reason = str(body.reason, 'reason', 200);
        this.store.ban(account, hours > 0 ? nowSeconds() + Math.round(hours * 3600) : 0, reason);
        if (hours > 0) {
          this.store.revokeCommunityKeys(account);
          this.parties.leave(account);
        }
        return { ok: true };
      }
    }
    throw new HttpError(404, 'not found');
  }
}
