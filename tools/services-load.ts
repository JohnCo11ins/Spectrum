/**
 * Online services load test (Sprint 8 exit criterion: "1,000 simulated concurrent players served
 * with autoscaling and no manual steps").
 *
 * Runs the real services over HTTP with an allocator that stands in for Agones: each allocation
 * waits ALLOC_MS (a warm server from the fleet's buffer) and starts a simulated game server that
 * registers and heartbeats with the real ServicesLink and checks every join ticket with the real
 * Ed25519 key. LOAD_PLAYERS simulated players arrive over ARRIVAL_SECONDS across the four regions;
 * a fifth come in parties of up to four. Each one signs in as a guest, quick-plays (party leaders
 * for the party, members pick up their tickets from the party), and connects. At the end every
 * match ends and its server shuts down, so the fleet scales back to zero.
 *
 * It measures the services and the scaling logic, not the game servers (one 32-player match
 * needs a core; see the 64-player match test for those). Run: `npm run test:load`.
 */
import { performance } from 'node:perf_hooks';
import {
  PARTY_MAX,
  REGIONS,
  Services,
  ServicesLink,
  type Allocator,
  type ServerStatus,
} from '@spectrum/services';
import { PROTOCOL_VERSION } from '@spectrum/core';

const PLAYERS = Number(process.env.LOAD_PLAYERS ?? 1000);
const ARRIVAL_SECONDS = Number(process.env.ARRIVAL_SECONDS ?? 30);
const ALLOC_MS = Number(process.env.ALLOC_MS ?? 800);
const PARTY_SHARE = 0.2;
const MAX_PLAYERS = 32;
/** Exit criterion: sign-in to match start under 60 s (here: to a verified connection). */
const SIGN_IN_TO_MATCH_S = 60;

const refusals = new Map<string, number>();
class SimServer {
  readonly accounts = new Set<number>();
  readonly link: ServicesLink;
  rejected = 0;
  constructor(
    readonly id: string,
    readonly region: string,
    url: string,
  ) {
    this.link = new ServicesLink({
      url,
      key: 'fleet-load',
      id,
      status: () => this.status(),
      accounts: () => [...this.accounts],
    });
  }
  status(): ServerStatus {
    return {
      name: `Spectrum ${this.region}`,
      address: `wss://${this.id}.game.test`,
      region: this.region,
      map: 'ctf_frostline',
      mode: 'ctf',
      protocol: PROTOCOL_VERSION,
      version: 'load',
      humans: this.accounts.size,
      bots: 0,
      maxPlayers: MAX_PLAYERS,
      phase: 'playing',
      secondsLeft: 900,
    } as ServerStatus;
  }
  /** A player connects with their ticket (what the game server does in hello). */
  connect(ticket: string): boolean {
    const t = this.link.verify(ticket);
    if ('error' in t) {
      this.rejected++;
      refusals.set(t.error, (refusals.get(t.error) ?? 0) + 1);
      return false;
    }
    if (this.accounts.size >= MAX_PLAYERS) {
      this.rejected++;
      refusals.set('server full', (refusals.get('server full') ?? 0) + 1);
      return false;
    }
    this.accounts.add(Number(t.sub));
    return true;
  }
}

const servers = new Map<string, SimServer>();
let allocations = 0;
let base = '';
const allocator: Allocator = {
  async allocate(region) {
    allocations++;
    await new Promise((r) => setTimeout(r, ALLOC_MS));
    const id = `spectrum-${region}-${allocations.toString(36)}`;
    const s = new SimServer(id, region, base);
    servers.set(id, s);
    // Registers right away, so tickets for it verify by the time players connect.
    await s.link.start();
    return { id, address: s.status().address };
  },
};

const svc = new Services({
  port: 0,
  host: '127.0.0.1',
  publicUrl: 'http://127.0.0.1',
  dbPath: ':memory:',
  sessionSecret: 'load-secret',
  sessionDays: 1,
  fleetKey: 'fleet-load',
  adminKey: '',
  oidc: [],
  allowedOrigins: ['*'],
  allowedReturns: ['http://game.test/'],
  allocator,
  // Every simulated player has its own address behind one trusted proxy.
  trustProxyHops: 1,
});
const port = await svc.start();
base = `http://127.0.0.1:${port}`;

let calls = 0;
async function api(ip: string, method: string, path: string, token = '', body?: unknown) {
  calls++;
  const r = await fetch(base + path, {
    method,
    headers: {
      'content-type': 'application/json',
      'x-forwarded-for': ip,
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const j = (await r.json()) as Record<string, any>;
  if (!r.ok) throw new Error(`${method} ${path}: ${r.status} ${j.error}`);
  return j;
}

interface Result {
  ok: boolean;
  seconds: number;
  server?: string;
  party?: number;
  error?: string;
}
const results: Result[] = [];

async function connect(server: string, ticket: string): Promise<boolean> {
  return servers.get(server)?.connect(ticket) ?? false;
}

/** One group arrives: a solo player or a party (the leader quick-plays for everyone). */
async function group(index: number, size: number, region: string): Promise<void> {
  const t0 = performance.now();
  const ips = Array.from(
    { length: size },
    (_, k) => `10.${(index >> 8) & 255}.${index & 255}.${k + 1}`,
  );
  try {
    const members = await Promise.all(
      ips.map(async (ip, k) => {
        const r = await api(ip, 'POST', '/auth/guest', '', { name: `Load${index}x${k}` });
        return { ip, token: r.token as string, account: r.account.id as number };
      }),
    );
    const [lead, ...rest] = members;
    if (rest.length) {
      const p = await api(lead!.ip, 'POST', '/parties', lead!.token);
      for (const m of rest) await api(m.ip, 'POST', '/parties/join', m.token, { code: p.code });
    }
    const placed = await api(lead!.ip, 'POST', '/matchmaking/quickplay', lead!.token, {
      protocol: PROTOCOL_VERSION,
      region,
    });
    const tickets = [placed.ticket as string];
    for (const m of rest) {
      const mine = await api(m.ip, 'GET', '/parties/mine', m.token);
      tickets.push(mine.party.match.ticket as string);
    }
    for (const t of tickets) {
      const ok = await connect(placed.server, t);
      results.push({
        ok,
        seconds: (performance.now() - t0) / 1000,
        server: placed.server,
        ...(size > 1 ? { party: index } : {}),
        ...(ok ? {} : { error: 'ticket refused by the server' }),
      });
    }
  } catch (e) {
    for (let k = 0; k < size; k++)
      results.push({ ok: false, seconds: (performance.now() - t0) / 1000, error: String(e) });
  }
}

// Arrivals: groups spread evenly over the arrival window, regions in turn.
const groups: { size: number; region: string }[] = [];
let assigned = 0;
let rng = 12345;
const rand = () => (rng = (rng * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
while (assigned < PLAYERS) {
  const size =
    rand() < PARTY_SHARE / 2.5
      ? Math.min(PLAYERS - assigned, 2 + Math.floor(rand() * (PARTY_MAX - 1)))
      : 1;
  groups.push({ size, region: REGIONS[groups.length % REGIONS.length]! });
  assigned += size;
}
console.log(
  `${PLAYERS} players in ${groups.length} groups (${groups.filter((g) => g.size > 1).length} parties) over ${ARRIVAL_SECONDS} s, ${REGIONS.length} regions`,
);
const tStart = performance.now();
const running: Promise<void>[] = [];
for (let i = 0; i < groups.length; i++) {
  const due = tStart + (i / groups.length) * ARRIVAL_SECONDS * 1000;
  const wait = due - performance.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  running.push(group(i, groups[i]!.size, groups[i]!.region));
}
await Promise.all(running);
const elapsed = (performance.now() - tStart) / 1000;
const concurrent = [...servers.values()].reduce((a, s) => a + s.accounts.size, 0);

// Scale down: every match ends, its server deregisters and goes away.
const listedBefore = ((await api('10.255.0.1', 'GET', '/servers')).servers as unknown[]).length;
for (const s of servers.values()) await s.link.stop();
const listedAfter = ((await api('10.255.0.1', 'GET', '/servers')).servers as unknown[]).length;
await svc.stop();

// ---------------------------------------------------------------- report
const ok = results.filter((r) => r.ok);
const secs = ok.map((r) => r.seconds).sort((a, b) => a - b);
const pct = (p: number) => secs[Math.min(secs.length - 1, Math.floor(p * secs.length))] ?? NaN;
const fills = [...servers.values()].map((s) => s.accounts.size);
const perRegion = REGIONS.map((r) => {
  const ss = [...servers.values()].filter((s) => s.region === r);
  return `${r} ${ss.length} servers / ${ss.reduce((a, s) => a + s.accounts.size, 0)} players`;
});
const byParty = new Map<number, Set<string | undefined>>();
for (const r of results)
  if (r.party !== undefined)
    byParty.set(r.party, (byParty.get(r.party) ?? new Set()).add(r.server));
const partySplit = [...byParty.values()].filter((servers) => servers.size > 1).length;
const errors = [...new Set(results.filter((r) => !r.ok).map((r) => r.error))].slice(0, 5);

const checks: [string, boolean, string][] = [
  [`all ${PLAYERS} players placed and connected`, ok.length === PLAYERS, `${ok.length}`],
  [
    `concurrent players on servers at the end ≥ 1,000`,
    concurrent >= Math.min(1000, PLAYERS),
    `${concurrent}`,
  ],
  [
    `sign-in to match p99 under ${SIGN_IN_TO_MATCH_S} s`,
    pct(0.99) < SIGN_IN_TO_MATCH_S,
    `p50 ${pct(0.5).toFixed(2)} s, p95 ${pct(0.95).toFixed(2)} s, p99 ${pct(0.99).toFixed(2)} s, max ${secs.at(-1)?.toFixed(2)} s`,
  ],
  ['no server over capacity', Math.max(...fills) <= MAX_PLAYERS, `max ${Math.max(...fills)}`],
  [
    'servers allocated on demand (no manual steps)',
    allocations === servers.size && allocations >= Math.ceil(PLAYERS / MAX_PLAYERS),
    `${allocations} allocations; ${perRegion.join('; ')}`,
  ],
  [
    'servers filled before new ones were allocated (mean fill ≥ 80%)',
    fills.reduce((a, b) => a + b, 0) / fills.length >= MAX_PLAYERS * 0.8,
    `mean ${(fills.reduce((a, b) => a + b, 0) / fills.length).toFixed(1)} of ${MAX_PLAYERS}`,
  ],
  ['parties kept together', partySplit === 0, `${partySplit} split`],
  [
    'scaled back to zero when matches ended',
    listedBefore === servers.size && listedAfter === 0,
    `${listedBefore} listed → ${listedAfter}`,
  ],
];
for (const [name, pass, detail] of checks)
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}  (${detail})`);
console.log(
  `${calls} API calls in ${elapsed.toFixed(1)} s (${(calls / elapsed).toFixed(0)}/s); tickets refused by servers: ${[...servers.values()].reduce((a, s) => a + s.rejected, 0)}`,
);
if (errors.length) console.log(`errors: ${errors.join(' | ')}`);
if (refusals.size)
  console.log(`refused: ${[...refusals].map(([k, v]) => `${k} ×${v}`).join(', ')}`);
const failed = checks.some(([, pass]) => !pass);
console.log(failed ? 'load test FAILED' : 'load test passed');
process.exit(failed ? 1 : 0);
