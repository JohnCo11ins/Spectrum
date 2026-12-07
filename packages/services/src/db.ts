/**
 * Storage for the services: SQLite through `node:sqlite` (built into Node 22). One file per
 * deployment (`DB_PATH`), `:memory:` in tests. Small and synchronous on purpose: the services
 * handle sign-ins, tickets and match results, not per-tick traffic. A managed Postgres can take
 * its place behind this class when one region outgrows a file.
 */
import { createHash, randomBytes } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

export interface Account {
  id: number;
  name: string;
  guest: boolean;
  created: number;
  /** Seconds since the epoch; 0 when not banned. */
  bannedUntil: number;
  banReason: string;
}

export interface Stats {
  matches: number;
  wins: number;
  losses: number;
  kills: number;
  deaths: number;
  captures: number;
  flagTakes: number;
  midairKills: number;
  playSeconds: number;
}

/** One player's line in a finished match, as a game server reports it. */
export interface MatchLine extends Partial<Stats> {
  account: number;
  /** 1 won, -1 lost, 0 draw or left early. */
  result?: 1 | 0 | -1;
}

export interface Report {
  id: number;
  reporter: number;
  target: number;
  server: string;
  reason: string;
  details: string;
  /** Replay file name on the game server (RECORD_DIR), when it kept one. */
  replay: string;
  created: number;
  status: 'open' | 'actioned' | 'dismissed';
}

const STAT_KEYS: (keyof Stats)[] = [
  'matches',
  'wins',
  'losses',
  'kills',
  'deaths',
  'captures',
  'flagTakes',
  'midairKills',
  'playSeconds',
];

const SCHEMA = `
CREATE TABLE IF NOT EXISTS accounts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  guest INTEGER NOT NULL DEFAULT 0,
  created INTEGER NOT NULL,
  banned_until INTEGER NOT NULL DEFAULT 0,
  ban_reason TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS identities (
  provider TEXT NOT NULL,
  subject TEXT NOT NULL,
  account INTEGER NOT NULL REFERENCES accounts(id),
  PRIMARY KEY (provider, subject)
);
CREATE TABLE IF NOT EXISTS stats (
  account INTEGER PRIMARY KEY REFERENCES accounts(id),
  matches INTEGER NOT NULL DEFAULT 0,
  wins INTEGER NOT NULL DEFAULT 0,
  losses INTEGER NOT NULL DEFAULT 0,
  kills INTEGER NOT NULL DEFAULT 0,
  deaths INTEGER NOT NULL DEFAULT 0,
  captures INTEGER NOT NULL DEFAULT 0,
  flagTakes INTEGER NOT NULL DEFAULT 0,
  midairKills INTEGER NOT NULL DEFAULT 0,
  playSeconds INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS matches (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  server TEXT NOT NULL,
  map TEXT NOT NULL,
  ended INTEGER NOT NULL,
  winner INTEGER NOT NULL,
  players INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  reporter INTEGER NOT NULL,
  target INTEGER NOT NULL,
  server TEXT NOT NULL,
  reason TEXT NOT NULL,
  details TEXT NOT NULL DEFAULT '',
  replay TEXT NOT NULL DEFAULT '',
  created INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'open'
);
CREATE TABLE IF NOT EXISTS trial_times (
  account INTEGER NOT NULL REFERENCES accounts(id),
  course TEXT NOT NULL,
  route TEXT NOT NULL,
  armor TEXT NOT NULL,
  ticks INTEGER NOT NULL,
  ghost TEXT NOT NULL,
  created INTEGER NOT NULL,
  PRIMARY KEY (account, course)
);
CREATE INDEX IF NOT EXISTS trial_times_rank ON trial_times (course, ticks);
CREATE TABLE IF NOT EXISTS onboarding_events (
  client TEXT NOT NULL,
  event TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '',
  day INTEGER NOT NULL,
  created INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS onboarding_by_event ON onboarding_events (event, day);
CREATE TABLE IF NOT EXISTS feedback (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account INTEGER,
  client TEXT NOT NULL,
  text TEXT NOT NULL,
  context TEXT NOT NULL DEFAULT '{}',
  created INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'open'
);
CREATE TABLE IF NOT EXISTS crash_events (
  signature TEXT NOT NULL,
  client TEXT NOT NULL,
  day INTEGER NOT NULL,
  message TEXT NOT NULL,
  stack TEXT NOT NULL,
  build TEXT NOT NULL,
  created INTEGER NOT NULL,
  PRIMARY KEY (signature, client, day)
);
CREATE TABLE IF NOT EXISTS community_keys (
  hash TEXT PRIMARY KEY,
  owner INTEGER NOT NULL REFERENCES accounts(id),
  label TEXT NOT NULL,
  created INTEGER NOT NULL,
  revoked INTEGER NOT NULL DEFAULT 0
);
`;

const now = () => Math.floor(Date.now() / 1000);
const hashKey = (key: string) => createHash('sha256').update(key).digest('hex');

type Row = Record<string, unknown>;

function toAccount(r: Row): Account {
  return {
    id: Number(r.id),
    name: String(r.name),
    guest: Number(r.guest) === 1,
    created: Number(r.created),
    bannedUntil: Number(r.banned_until),
    banReason: String(r.ban_reason),
  };
}

export class Store {
  readonly db: DatabaseSync;

  constructor(path = ':memory:') {
    this.db = new DatabaseSync(path);
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
    this.db.exec(SCHEMA);
  }

  close(): void {
    this.db.close();
  }

  // ---------------------------------------------------------------- accounts

  createAccount(name: string, guest: boolean): Account {
    const r = this.db
      .prepare('INSERT INTO accounts (name, guest, created) VALUES (?, ?, ?) RETURNING *')
      .get(name, guest ? 1 : 0, now()) as Row;
    this.db.prepare('INSERT INTO stats (account) VALUES (?)').run(r.id as number);
    return toAccount(r);
  }

  account(id: number): Account | undefined {
    const r = this.db.prepare('SELECT * FROM accounts WHERE id = ?').get(id) as Row | undefined;
    return r && toAccount(r);
  }

  /** The account linked to a provider identity, created on first sign-in. */
  accountForIdentity(provider: string, subject: string, name: string): Account {
    const r = this.db
      .prepare('SELECT account FROM identities WHERE provider = ? AND subject = ?')
      .get(provider, subject) as Row | undefined;
    if (r) return this.account(Number(r.account))!;
    const a = this.createAccount(name, false);
    this.db
      .prepare('INSERT INTO identities (provider, subject, account) VALUES (?, ?, ?)')
      .run(provider, subject, a.id);
    return a;
  }

  /** Link a provider identity to an existing (guest) account, keeping its stats. */
  linkIdentity(account: number, provider: string, subject: string): boolean {
    const r = this.db
      .prepare('SELECT account FROM identities WHERE provider = ? AND subject = ?')
      .get(provider, subject) as Row | undefined;
    if (r) return Number(r.account) === account;
    this.db
      .prepare('INSERT INTO identities (provider, subject, account) VALUES (?, ?, ?)')
      .run(provider, subject, account);
    this.db.prepare('UPDATE accounts SET guest = 0 WHERE id = ?').run(account);
    return true;
  }

  rename(id: number, name: string): void {
    this.db.prepare('UPDATE accounts SET name = ? WHERE id = ?').run(name, id);
  }

  ban(id: number, untilSec: number, reason: string): void {
    this.db
      .prepare('UPDATE accounts SET banned_until = ?, ban_reason = ? WHERE id = ?')
      .run(untilSec, reason, id);
  }

  banned(a: Account, nowSec = now()): boolean {
    return a.bannedUntil > nowSec;
  }

  // ---------------------------------------------------------------- stats

  stats(account: number): Stats {
    const r = (this.db.prepare('SELECT * FROM stats WHERE account = ?').get(account) ?? {}) as Row;
    const out = {} as Stats;
    for (const k of STAT_KEYS) out[k] = Number(r[k] ?? 0);
    return out;
  }

  /** Record a finished match: one row in matches, every line added to its account's totals. */
  recordMatch(server: string, map: string, winner: number, lines: MatchLine[]): number {
    const m = this.db
      .prepare(
        'INSERT INTO matches (server, map, ended, winner, players) VALUES (?, ?, ?, ?, ?) RETURNING id',
      )
      .get(server, map, now(), winner, lines.length) as Row;
    const add = this.db.prepare(
      `UPDATE stats SET matches = matches + 1, wins = wins + ?, losses = losses + ?,
       kills = kills + ?, deaths = deaths + ?, captures = captures + ?, flagTakes = flagTakes + ?,
       midairKills = midairKills + ?, playSeconds = playSeconds + ? WHERE account = ?`,
    );
    const n = (v: unknown, max: number) => Math.max(0, Math.min(max, Math.floor(Number(v) || 0)));
    for (const l of lines) {
      if (!this.account(l.account)) continue;
      add.run(
        l.result === 1 ? 1 : 0,
        l.result === -1 ? 1 : 0,
        n(l.kills, 1000),
        n(l.deaths, 1000),
        n(l.captures, 100),
        n(l.flagTakes, 100),
        n(l.midairKills, 1000),
        n(l.playSeconds, 4 * 3600),
        l.account,
      );
    }
    return Number(m.id);
  }

  leaderboard(stat: keyof Stats, limit = 20): { id: number; name: string; value: number }[] {
    if (!STAT_KEYS.includes(stat)) return [];
    return (
      this.db
        .prepare(
          `SELECT a.id, a.name, s.${stat} AS value FROM stats s JOIN accounts a ON a.id = s.account
           WHERE a.guest = 0 AND s.${stat} > 0 ORDER BY s.${stat} DESC LIMIT ?`,
        )
        .all(limit) as Row[]
    ).map((r) => ({ id: Number(r.id), name: String(r.name), value: Number(r.value) }));
  }

  // ---------------------------------------------------------------- time trials

  /** Keep a verified run if it beats the player's best on the course. Returns their best. */
  submitTrial(
    account: number,
    course: string,
    run: { route: string; armor: string; ticks: number; ghost: string },
  ): { ticks: number; improved: boolean; rank: number } {
    const prev = this.db
      .prepare('SELECT ticks FROM trial_times WHERE account = ? AND course = ?')
      .get(account, course) as Row | undefined;
    const improved = !prev || run.ticks < Number(prev.ticks);
    if (improved)
      this.db
        .prepare(
          `INSERT INTO trial_times (account, course, route, armor, ticks, ghost, created)
           VALUES (?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT (account, course) DO UPDATE SET route = excluded.route,
             armor = excluded.armor, ticks = excluded.ticks, ghost = excluded.ghost,
             created = excluded.created`,
        )
        .run(account, course, run.route, run.armor, run.ticks, run.ghost, now());
    const ticks = improved ? run.ticks : Number(prev!.ticks);
    const ahead = this.db
      .prepare('SELECT COUNT(*) AS n FROM trial_times WHERE course = ? AND ticks < ?')
      .get(course, ticks) as Row;
    return { ticks, improved, rank: Number(ahead.n) + 1 };
  }

  trialBoard(
    course: string,
    limit = 20,
  ): { id: number; name: string; route: string; armor: string; ticks: number }[] {
    return (
      this.db
        .prepare(
          `SELECT a.id, a.name, t.route, t.armor, t.ticks FROM trial_times t
           JOIN accounts a ON a.id = t.account
           WHERE t.course = ? ORDER BY t.ticks ASC, t.created ASC LIMIT ?`,
        )
        .all(course, limit) as Row[]
    ).map((r) => ({
      id: Number(r.id),
      name: String(r.name),
      route: String(r.route),
      armor: String(r.armor),
      ticks: Number(r.ticks),
    }));
  }

  trialGhost(course: string, account: number): string | undefined {
    const r = this.db
      .prepare('SELECT ghost FROM trial_times WHERE course = ? AND account = ?')
      .get(course, account) as Row | undefined;
    return r ? String(r.ghost) : undefined;
  }

  // ---------------------------------------------------------------- alpha: onboarding, feedback, crashes

  addOnboarding(client: string, events: { event: string; detail: string; at: number }[]): void {
    const ins = this.db.prepare(
      'INSERT INTO onboarding_events (client, event, detail, day, created) VALUES (?, ?, ?, ?, ?)',
    );
    for (const e of events) {
      const at = Math.floor(e.at / 1000);
      ins.run(client, e.event, e.detail, Math.floor(at / 86400), at);
    }
  }

  /**
   * Gate 4 numbers: the share of players who start the tutorial and finish it (and where the
   * rest stop), and day-7 return: of the clients first seen on a day at least a week ago, the
   * share seen again 7 or more days later.
   */
  onboardingReport(today = Math.floor(now() / 86400)): {
    tutorial: {
      started: number;
      finished: number;
      skipped: number;
      rate: number;
      reached: Record<string, number>;
    };
    retention: { cohortClients: number; returnedD7: number; d7Rate: number };
    sessions: number;
  } {
    const count = (sql: string, ...a: (string | number)[]) =>
      Number((this.db.prepare(sql).get(...a) as Row).n);
    const started = count(
      "SELECT COUNT(DISTINCT client) AS n FROM onboarding_events WHERE event = 'tutorial_start'",
    );
    const finished = count(
      "SELECT COUNT(DISTINCT client) AS n FROM onboarding_events WHERE event = 'tutorial_done'",
    );
    const skipped = count(
      "SELECT COUNT(DISTINCT client) AS n FROM onboarding_events WHERE event = 'tutorial_skip'",
    );
    const reached: Record<string, number> = {};
    for (const r of this.db
      .prepare(
        "SELECT detail, COUNT(DISTINCT client) AS n FROM onboarding_events WHERE event = 'tutorial_step' GROUP BY detail ORDER BY detail",
      )
      .all() as Row[])
      reached[String(r.detail)] = Number(r.n);
    const firsts = this.db
      .prepare(
        "SELECT client, MIN(day) AS first, MAX(day) AS last FROM onboarding_events WHERE event = 'session_start' GROUP BY client",
      )
      .all() as Row[];
    const cohort = firsts.filter((r) => Number(r.first) <= today - 7);
    const returned = cohort.filter((r) => Number(r.last) >= Number(r.first) + 7).length;
    return {
      tutorial: { started, finished, skipped, rate: started ? finished / started : 0, reached },
      retention: {
        cohortClients: cohort.length,
        returnedD7: returned,
        d7Rate: cohort.length ? returned / cohort.length : 0,
      },
      sessions: count("SELECT COUNT(*) AS n FROM onboarding_events WHERE event = 'session_start'"),
    };
  }

  addFeedback(account: number | null, client: string, text: string, context: string): number {
    const r = this.db
      .prepare(
        'INSERT INTO feedback (account, client, text, context, created) VALUES (?, ?, ?, ?, ?)',
      )
      .run(account, client, text, context, now());
    return Number(r.lastInsertRowid);
  }

  feedback(
    limit = 200,
  ): { id: number; account: number | null; text: string; context: unknown; created: number }[] {
    return (
      this.db.prepare('SELECT * FROM feedback ORDER BY id DESC LIMIT ?').all(limit) as Row[]
    ).map((r) => ({
      id: Number(r.id),
      account: r.account === null ? null : Number(r.account),
      text: String(r.text),
      context: JSON.parse(String(r.context)) as unknown,
      created: Number(r.created),
    }));
  }

  /** One crash per signature, client and day (a crash loop counts once). */
  addCrash(c: {
    signature: string;
    client: string;
    message: string;
    stack: string;
    build: string;
  }): void {
    const t = now();
    this.db
      .prepare(
        `INSERT OR IGNORE INTO crash_events (signature, client, day, message, stack, build, created)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(c.signature, c.client, Math.floor(t / 86400), c.message, c.stack, c.build, t);
  }

  /**
   * Crash bugs by occurrence over the last `days`: the share of active clients (those that
   * started a session) that hit each signature. Gate 4 wants none above 1%.
   */
  crashReport(
    days = 7,
    today = Math.floor(now() / 86400),
  ): {
    activeClients: number;
    crashes: {
      signature: string;
      message: string;
      clients: number;
      occurrence: number;
      build: string;
    }[];
  } {
    const from = today - days + 1;
    const active = Number(
      (
        this.db
          .prepare(
            "SELECT COUNT(DISTINCT client) AS n FROM onboarding_events WHERE event = 'session_start' AND day >= ?",
          )
          .get(from) as Row
      ).n,
    );
    const rows = this.db
      .prepare(
        `SELECT signature, MAX(message) AS message, MAX(build) AS build, COUNT(DISTINCT client) AS n
         FROM crash_events WHERE day >= ? GROUP BY signature ORDER BY n DESC LIMIT 100`,
      )
      .all(from) as Row[];
    return {
      activeClients: active,
      crashes: rows.map((r) => ({
        signature: String(r.signature),
        message: String(r.message),
        build: String(r.build),
        clients: Number(r.n),
        occurrence: active ? Number(r.n) / active : 1,
      })),
    };
  }

  // ---------------------------------------------------------------- reports

  addReport(r: Omit<Report, 'id' | 'created' | 'status'>): number {
    const row = this.db
      .prepare(
        `INSERT INTO reports (reporter, target, server, reason, details, replay, created)
         VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id`,
      )
      .get(r.reporter, r.target, r.server, r.reason, r.details, r.replay, now()) as Row;
    return Number(row.id);
  }

  /** Reports filed by one account in the last `windowSec`: the rate limit. */
  recentReports(reporter: number, windowSec: number): number {
    const r = this.db
      .prepare('SELECT COUNT(*) AS n FROM reports WHERE reporter = ? AND created > ?')
      .get(reporter, now() - windowSec) as Row;
    return Number(r.n);
  }

  reports(status: Report['status'] = 'open', limit = 100): Report[] {
    return (
      this.db
        .prepare('SELECT * FROM reports WHERE status = ? ORDER BY id DESC LIMIT ?')
        .all(status, limit) as Row[]
    ).map((r) => ({
      id: Number(r.id),
      reporter: Number(r.reporter),
      target: Number(r.target),
      server: String(r.server),
      reason: String(r.reason),
      details: String(r.details),
      replay: String(r.replay),
      created: Number(r.created),
      status: String(r.status) as Report['status'],
    }));
  }

  setReportStatus(id: number, status: Report['status']): void {
    this.db.prepare('UPDATE reports SET status = ? WHERE id = ?').run(status, id);
  }

  // ---------------------------------------------------------------- community server keys

  /** A new key for a community server. Only its hash is stored; the key is shown once. */
  createCommunityKey(owner: number, label: string): string {
    const key = `csk_${randomBytes(24).toString('base64url')}`;
    this.db
      .prepare('INSERT INTO community_keys (hash, owner, label, created) VALUES (?, ?, ?, ?)')
      .run(hashKey(key), owner, label, now());
    return key;
  }

  communityKeyCount(owner: number): number {
    const r = this.db
      .prepare('SELECT COUNT(*) AS n FROM community_keys WHERE owner = ? AND revoked = 0')
      .get(owner) as Row;
    return Number(r.n);
  }

  /** The key's owner and label, if the key is valid. */
  communityKey(key: string): { owner: number; label: string } | undefined {
    const r = this.db
      .prepare('SELECT owner, label FROM community_keys WHERE hash = ? AND revoked = 0')
      .get(hashKey(key)) as Row | undefined;
    return r && { owner: Number(r.owner), label: String(r.label) };
  }

  revokeCommunityKeys(owner: number): void {
    this.db.prepare('UPDATE community_keys SET revoked = 1 WHERE owner = ?').run(owner);
  }
}
