import { afterEach, describe, expect, it } from 'vitest';
import { createServer, type Server } from 'node:http';
import { generateKeyPairSync, sign } from 'node:crypto';
import {
  NEW_PLAYER_MATCHES,
  Registry,
  Services,
  ServicesLink,
  Store,
  cleanName,
  crashSignature,
  matchPool,
  pickServer,
  signTicket,
  verifyTicket,
  type Allocator,
  type ServerStatus,
  type ServicesConfig,
} from '../src/index.js';
import { loadDevGhosts } from '@spectrum/core';

let svc: Services | null = null;
const closers: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const c of closers.splice(0)) await c();
  await svc?.stop();
  svc = null;
});

async function boot(over: Partial<ServicesConfig> = {}) {
  svc = new Services({
    port: 0,
    host: '127.0.0.1',
    publicUrl: 'http://127.0.0.1',
    dbPath: ':memory:',
    sessionSecret: 'test-secret',
    sessionDays: 1,
    fleetKey: 'fleet-test',
    adminKey: 'admin-test',
    oidc: [],
    allowedOrigins: ['*'],
    allowedReturns: ['http://game.test/'],
    ...over,
  });
  const port = await svc.start();
  const base = `http://127.0.0.1:${port}`;
  const api = async (
    method: string,
    path: string,
    opts: { token?: string; body?: unknown } = {},
  ): Promise<{ status: number; body: Record<string, any> }> => {
    const r = await fetch(base + path, {
      method,
      redirect: 'manual',
      headers: {
        'content-type': 'application/json',
        ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}),
      },
      ...(opts.body !== undefined ? { body: JSON.stringify(opts.body) } : {}),
    });
    const text = await r.text();
    return {
      status: r.status,
      body: text ? JSON.parse(text) : { location: r.headers.get('location') },
    };
  };
  const guest = async (name: string) => {
    const r = await api('POST', '/auth/guest', { body: { name } });
    return r.body as { token: string; account: { id: number; name: string } };
  };
  return { base, api, guest, svc: svc! };
}

const status = (over: Partial<ServerStatus> = {}): ServerStatus => ({
  name: 'Test',
  address: 'ws://127.0.0.1:7777',
  region: 'eu-west',
  map: 'ctf_frostline',
  mode: 'ctf',
  protocol: 7,
  version: 'test',
  humans: 0,
  bots: 0,
  maxPlayers: 32,
  phase: 'playing',
  secondsLeft: 900,
  ...over,
});

describe('accounts and profiles', () => {
  it('guests sign in, rename, and see their stats', async () => {
    const { api, guest } = await boot();
    const g = await guest('  Zip   Line ');
    expect(g.account.name).toBe('Zip Line');
    const me = await api('GET', '/me', { token: g.token });
    expect(me.status).toBe(200);
    expect(me.body.account.guest).toBe(true);
    expect(me.body.stats.kills).toBe(0);
    expect((await api('PATCH', '/me', { token: g.token, body: { name: 'x' } })).status).toBe(400);
    const r = await api('PATCH', '/me', { token: g.token, body: { name: 'Skyrider' } });
    expect(r.body.account.name).toBe('Skyrider');
    expect((await api('GET', '/me')).status).toBe(401);
    expect((await api('GET', '/me', { token: g.token + 'x' })).status).toBe(401);
  });

  it('cleans names', () => {
    expect(cleanName('Ab')).toBeNull();
    expect(cleanName('a'.repeat(17))).toBeNull();
    expect(cleanName('<script>')).toBeNull();
    expect(cleanName('Ünïcode_ok')).toBe('Ünïcode_ok');
  });
});

/** A tiny OpenID provider: discovery, JWKS and a token endpoint issuing RS256 ID tokens. */
async function fakeIdp(opts: { aud?: string } = {}) {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256', use: 'sig' };
  const codes = new Map<string, { nonce: string; sub: string }>();
  let issuer = '';
  const http: Server = createServer((req, res) => {
    const url = new URL(req.url!, issuer);
    const json = (o: unknown) => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(o));
    };
    if (url.pathname === '/.well-known/openid-configuration')
      return json({
        issuer,
        authorization_endpoint: `${issuer}/authorize`,
        token_endpoint: `${issuer}/token`,
        jwks_uri: `${issuer}/jwks`,
      });
    if (url.pathname === '/jwks') return json({ keys: [jwk] });
    if (url.pathname === '/token') {
      let body = '';
      req.on('data', (d) => (body += d));
      req.on('end', () => {
        const p = new URLSearchParams(body);
        const c = codes.get(p.get('code') ?? '');
        if (!c || p.get('client_secret') !== 'shh' || !p.get('code_verifier')) {
          res.writeHead(400).end('{}');
          return;
        }
        const enc = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
        const head = enc({ alg: 'RS256', kid: 'k1', typ: 'JWT' });
        const claims = enc({
          iss: issuer,
          aud: opts.aud ?? 'spectrum',
          sub: c.sub,
          nonce: c.nonce,
          name: 'Frost Fox',
          exp: Math.floor(Date.now() / 1000) + 300,
        });
        const sig = sign('sha256', Buffer.from(`${head}.${claims}`), privateKey).toString(
          'base64url',
        );
        json({ id_token: `${head}.${claims}.${sig}`, token_type: 'Bearer' });
      });
      return;
    }
    res.writeHead(404).end();
  });
  await new Promise<void>((r) => http.listen(0, '127.0.0.1', r));
  const a = http.address();
  issuer = `http://127.0.0.1:${typeof a === 'object' && a ? a.port : 0}`;
  closers.push(() => new Promise<void>((r) => http.close(() => r())));
  /** What the browser does at the provider: the user signs in as `sub`; we get a code back. */
  const authorize = (authUrl: string, sub: string) => {
    const u = new URL(authUrl);
    const code = `code-${Math.random()}`;
    codes.set(code, { nonce: u.searchParams.get('nonce')!, sub });
    return { code, state: u.searchParams.get('state')! };
  };
  return { issuer, authorize };
}

describe('OpenID Connect sign-in', () => {
  it('signs in with a provider, returns to the game with a session, and links a guest', async () => {
    const idp = await fakeIdp();
    const { api, guest } = await boot({
      oidc: [
        {
          id: 'test',
          label: 'Test ID',
          issuer: idp.issuer,
          clientId: 'spectrum',
          clientSecret: 'shh',
        },
      ],
    });
    expect((await api('GET', '/config')).body.providers).toEqual([
      { id: 'test', label: 'Test ID' },
    ]);
    expect(
      (await api('POST', '/auth/test/start', { body: { return: 'https://evil.example/' } })).status,
    ).toBe(400);

    const login = async (sub: string, token?: string) => {
      const s = await api('POST', '/auth/test/start', {
        body: { return: 'http://game.test/' },
        ...(token ? { token } : {}),
      });
      expect(new URL(s.body.url).searchParams.get('code_challenge_method')).toBe('S256');
      const { code, state } = idp.authorize(s.body.url, sub);
      const cb = await api('GET', `/auth/test/callback?code=${code}&state=${state}`);
      expect(cb.status).toBe(302);
      return cb.body.location as string;
    };
    const loc = await login('user-1');
    expect(loc.startsWith('http://game.test/#spectrum_session=')).toBe(true);
    const token = loc.split('=')[1]!;
    const me = await api('GET', '/me', { token });
    expect(me.body.account).toMatchObject({ name: 'Frost Fox', guest: false });
    // Same identity again: same account.
    const again = (await login('user-1')).split('=')[1]!;
    expect((await api('GET', '/me', { token: again })).body.account.id).toBe(me.body.account.id);

    // A guest links a new identity and keeps its account.
    const g = await guest('Linker');
    const linked = (await login('user-2', g.token)).split('=')[1]!;
    const lm = await api('GET', '/me', { token: linked });
    expect(lm.body.account).toMatchObject({ id: g.account.id, guest: false });

    // A replayed state is refused.
    const s = await api('POST', '/auth/test/start', { body: { return: 'http://game.test/' } });
    const { code, state } = idp.authorize(s.body.url, 'user-3');
    await api('GET', `/auth/test/callback?code=${code}&state=${state}`);
    const replay = await api('GET', `/auth/test/callback?code=${code}&state=${state}`);
    expect(replay.body.location).toContain('#spectrum_error=');
  });

  it('refuses an ID token for another audience', async () => {
    const idp = await fakeIdp({ aud: 'someone-else' });
    const { api } = await boot({
      oidc: [
        { id: 'test', label: 'T', issuer: idp.issuer, clientId: 'spectrum', clientSecret: 'shh' },
      ],
    });
    const s = await api('POST', '/auth/test/start', { body: { return: 'http://game.test/' } });
    const { code, state } = idp.authorize(s.body.url, 'u');
    const cb = await api('GET', `/auth/test/callback?code=${code}&state=${state}`);
    expect(decodeURIComponent(cb.body.location)).toContain('wrong audience');
  });
});

describe('server registry, tickets and the browser', () => {
  it('official servers register with the fleet key; players get tickets the server verifies', async () => {
    const { api, base, guest } = await boot();
    expect((await api('POST', '/servers/register', { body: { status: status() } })).status).toBe(
      401,
    );
    const link = new ServicesLink({
      url: base,
      key: 'fleet-test',
      id: 'gs-eu-1',
      status: () => status({ name: 'Frost EU' }),
      accounts: () => [],
    });
    await link.start();
    closers.push(() => link.stop());
    expect(link.id).toBe('gs-eu-1');
    const list = await api('GET', '/servers');
    expect(list.body.servers).toHaveLength(1);
    expect(list.body.servers[0]).toMatchObject({
      id: 'gs-eu-1',
      name: 'Frost EU',
      community: false,
    });

    const g = await guest('Joiner');
    const j = await api('POST', '/join', { token: g.token, body: { server: 'gs-eu-1' } });
    expect(j.body.address).toBe('ws://127.0.0.1:7777');
    const t = link.verify(j.body.ticket);
    expect(t).toMatchObject({ sub: g.account.id, name: 'Joiner', server: 'gs-eu-1', party: 0 });
    // The ticket holds a slot until the server sees the player.
    expect((await api('GET', '/servers')).body.servers[0].room).toBe(31);
    // Not valid on another server, nor after it expires.
    const pub = (await api('GET', '/keys')).body.ticketPublicKey;
    expect(verifyTicket(pub, j.body.ticket, 'gs-other')).toEqual({
      error: 'ticket is for another server',
    });
    expect(
      verifyTicket(pub, j.body.ticket, 'gs-eu-1', Math.floor(Date.now() / 1000) + 120),
    ).toEqual({
      error: 'ticket expired',
    });
    const [tb, ts] = (j.body.ticket as string).split('.') as [string, string];
    const forged = Buffer.from(
      Buffer.from(tb, 'base64url').toString().replace('"Joiner"', '"Admin"'),
    ).toString('base64url');
    expect(verifyTicket(pub, `${forged}.${ts}`, 'gs-eu-1')).toEqual({
      error: 'bad ticket signature',
    });
  });

  it('drops servers that stop sending heartbeats', () => {
    const reg = new Registry();
    reg.upsert('a', status(), { community: false, owner: '', ownerId: 0 }, 0);
    expect(reg.list(10_000)).toHaveLength(1);
    expect(reg.list(25_000)).toHaveLength(0);
  });
});

describe('matchmaking and parties', () => {
  it('quick play picks your region, then the fullest server with time left and room', () => {
    const reg = new Registry();
    const own = { community: false, owner: '', ownerId: 0 };
    reg.upsert('us', status({ region: 'us-east', humans: 20 }), own);
    reg.upsert('eu-quiet', status({ humans: 2 }), own);
    reg.upsert('eu-busy', status({ humans: 18 }), own);
    reg.upsert('eu-ending', status({ humans: 25, secondsLeft: 60 }), own);
    reg.upsert('eu-full', status({ humans: 32 }), own);
    reg.upsert('eu-old', status({ humans: 10, protocol: 6 }), own);
    reg.upsert('eu-community', status({ humans: 28 }), { community: true, owner: 'X', ownerId: 9 });
    expect(pickServer(reg, { region: 'eu-west', protocol: 7, size: 1 })?.id).toBe('eu-busy');
    expect(pickServer(reg, { region: 'eu-west', protocol: 7, size: 1 })?.id).toBe('eu-busy');
    // A party of 2 doesn't fit the 31/32 server.
    reg.upsert('eu-busy', status({ humans: 31 }), own);
    expect(pickServer(reg, { region: 'eu-west', protocol: 7, size: 2 })?.id).toBe('eu-quiet');
    expect(pickServer(reg, { region: 'ap-south', protocol: 7, size: 1 })?.id).toBe('eu-busy');
  });

  it('a party joins with a code; the leader queues and every member gets a ticket', async () => {
    const { api, base, guest } = await boot();
    const link = new ServicesLink({
      url: base,
      key: 'fleet-test',
      id: 'gs-1',
      status: () => status(),
      accounts: () => [],
    });
    await link.start();
    closers.push(() => link.stop());
    const lead = await guest('Leader');
    const mate = await guest('Mate');
    const p = await api('POST', '/parties', { token: lead.token });
    expect(p.body.code).toMatch(/^[A-Z2-9]{6}$/);
    expect(
      (await api('POST', '/parties/join', { token: mate.token, body: { code: 'ZZZZZZ' } })).status,
    ).toBe(404);
    const j = await api('POST', '/parties/join', {
      token: mate.token,
      body: { code: p.body.code.toLowerCase() },
    });
    expect(j.body.members.map((m: { name: string }) => m.name)).toEqual(['Leader', 'Mate']);
    expect(
      (await api('POST', '/matchmaking/quickplay', { token: mate.token, body: { protocol: 7 } }))
        .status,
    ).toBe(409);
    const q = await api('POST', '/matchmaking/quickplay', {
      token: lead.token,
      body: { protocol: 7, region: 'eu-west' },
    });
    expect(q.body.server).toBe('gs-1');
    const mine = await api('GET', '/parties/mine', { token: mate.token });
    const t = link.verify(mine.body.party.match.ticket);
    expect(t).toMatchObject({ sub: mate.account.id, server: 'gs-1' });
    expect('party' in t && t.party).toBeGreaterThan(0);
    expect(link.verify(q.body.ticket)).toMatchObject({ party: (t as { party: number }).party });
    // The leader leaving hands the party on.
    await api('POST', '/parties/leave', { token: lead.token });
    expect((await api('GET', '/parties/mine', { token: mate.token })).body.party.leader).toBe(
      mate.account.id,
    );
  });

  it('asks the allocator for a fresh server when none has room', async () => {
    const asked: string[] = [];
    const allocator: Allocator = {
      allocate: async (region) => {
        asked.push(region);
        return { id: 'fresh-1', address: 'wss://eu-west.play.test/gs/fresh-1' };
      },
    };
    const { api, guest } = await boot({ allocator });
    const g = await guest('Early');
    const q = await api('POST', '/matchmaking/quickplay', {
      token: g.token,
      body: { protocol: 7, region: 'eu-west' },
    });
    expect(asked).toEqual(['eu-west']);
    expect(q.body).toMatchObject({
      server: 'fresh-1',
      address: 'wss://eu-west.play.test/gs/fresh-1',
    });
  });
});

describe('time-trial leaderboards', () => {
  it('replays each run to rank it; refuses guests, tampered runs and unknown courses', async () => {
    const { api, guest, svc } = await boot();
    const [valley, ridge] = await loadDevGhosts('route_timer');
    const racer = svc.store.createAccount('Racer', false);
    const rt = svc.session(racer);
    const rival = svc.session(svc.store.createAccount('Rival', false));

    const g = await guest('Visitor');
    expect(
      (await api('POST', '/trials/route_timer', { token: g.token, body: { ghost: ridge } })).status,
    ).toBe(403);
    expect((await api('GET', '/trials/ctf_frostline')).status).toBe(404);

    // The time comes from the replay, not from the client.
    const lie = { ...valley!, timeSec: 1 };
    const first = await api('POST', '/trials/route_timer', { token: rt, body: { ghost: lie } });
    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({ route: 'Valley', improved: true, rank: 1 });
    expect(first.body.timeSec).toBeCloseTo(valley!.timeSec!, 6);
    // A faster line improves the personal best; a slower one later does not replace it.
    expect(
      (await api('POST', '/trials/route_timer', { token: rt, body: { ghost: ridge } })).body,
    ).toMatchObject({ route: 'Ridge', improved: true });
    expect(
      (await api('POST', '/trials/route_timer', { token: rt, body: { ghost: valley } })).body,
    ).toMatchObject({ improved: false, route: 'Valley' });
    expect(
      (await api('POST', '/trials/route_timer', { token: rival, body: { ghost: valley } })).body,
    ).toMatchObject({ rank: 2 });

    const tuned = { ...ridge!, params: { ...ridge!.params, jetForce: ridge!.params.jetForce * 3 } };
    const refused = await api('POST', '/trials/route_timer', {
      token: rival,
      body: { ghost: tuned },
    });
    expect(refused.status).toBe(400);
    expect(refused.body.error).toMatch(/tuned movement/);

    const board = await api('GET', '/trials/route_timer');
    expect(
      board.body.rows.map((r: { name: string; route: string }) => `${r.name} ${r.route}`),
    ).toEqual(['Racer Ridge', 'Rival Valley']);
    expect(board.body.rows[0].timeSec).toBeCloseTo(ridge!.timeSec!, 6);
    // Race the leader: their ghost is served back.
    const lead = await api('GET', `/trials/route_timer/${racer.id}`);
    expect(lead.body.ghost.inputs).toBe(ridge!.inputs);
  });
});

describe('community servers, results and fair play', () => {
  it('community servers are listed with their owner but their results do not touch profiles', async () => {
    const { api, base, guest, svc } = await boot();
    const g = await guest('Guesty');
    expect((await api('POST', '/community/keys', { token: g.token })).status).toBe(403);
    const owner = svc.store.createAccount('Hosty', false);
    const ot = svc.session(owner);
    const key = (await api('POST', '/community/keys', { token: ot, body: { label: 'Fun' } })).body
      .key;
    expect(key).toMatch(/^csk_/);
    const comm = new ServicesLink({
      url: base,
      key,
      status: () => status({ name: 'Hosty CTF' }),
      accounts: () => [],
    });
    await comm.start();
    closers.push(() => comm.stop());
    const off = new ServicesLink({
      url: base,
      key: 'fleet-test',
      id: 'gs-1',
      status: () => status(),
      accounts: () => [],
    });
    await off.start();
    closers.push(() => off.stop());
    const list = (await api('GET', '/servers')).body.servers;
    expect(list.find((s: { community: boolean }) => s.community)).toMatchObject({
      owner: 'Hosty',
      name: 'Hosty CTF',
    });
    // Heartbeats carry the live status (player count, phase), and the owner stays the same.
    expect(
      (
        await api('POST', '/servers/gs-1/heartbeat', {
          token: 'fleet-test',
          body: { status: status({ humans: 12, phase: 'playing' }) },
        })
      ).status,
    ).toBe(200);
    const gs1 = (await api('GET', '/servers')).body.servers.find(
      (s: { id: string }) => s.id === 'gs-1',
    );
    expect(gs1).toMatchObject({ humans: 12, phase: 'playing', community: false, room: 20 });
    // A community server can't speak for an official one.
    expect(
      (await api('POST', '/servers/gs-1/heartbeat', { token: key, body: { status: status() } }))
        .status,
    ).toBe(403);

    const line = {
      account: g.account.id,
      kills: 7,
      deaths: 3,
      captures: 1,
      result: 1 as const,
      playSeconds: 600,
    };
    await comm.results('ctf_frostline', 0, [{ ...line, kills: 999 }]);
    await off.results('ctf_frostline', 0, [line]);
    const st = (await api('GET', `/profiles/${g.account.id}`)).body.stats;
    expect(st).toMatchObject({ matches: 1, wins: 1, kills: 7, deaths: 3, captures: 1 });
  });

  it('reports reach moderators; a ban blocks sign-in, tickets, and kicks from running servers', async () => {
    const { api, base, guest } = await boot();
    const kicked: number[] = [];
    let accounts: number[] = [];
    const link = new ServicesLink({
      url: base,
      key: 'fleet-test',
      id: 'gs-1',
      status: () => status(),
      accounts: () => accounts,
      onKick: (a) => kicked.push(a),
    });
    await link.start();
    closers.push(() => link.stop());
    const cheat = await guest('Sus');
    const victim = await guest('Victim');
    accounts = [cheat.account.id, victim.account.id];
    expect(
      await link.report({
        reporter: victim.account.id,
        target: cheat.account.id,
        reason: 'aimbot',
        replay: 'life-12.json',
      }),
    ).toBe(true);
    expect((await api('GET', '/admin/reports')).status).toBe(401);
    const reps = (await api('GET', '/admin/reports', { token: 'admin-test' })).body.reports;
    expect(reps[0]).toMatchObject({
      target: cheat.account.id,
      reason: 'aimbot',
      replay: 'life-12.json',
    });

    await api('POST', '/admin/bans', {
      token: 'admin-test',
      body: { account: cheat.account.id, hours: 24, reason: 'aimbot' },
    });
    expect((await api('GET', '/me', { token: cheat.token })).status).toBe(403);
    expect(
      (await api('POST', '/join', { token: cheat.token, body: { server: 'gs-1' } })).status,
    ).toBe(403);
    await (link as unknown as { beat(): Promise<void> }).beat();
    expect(kicked).toEqual([cheat.account.id]);
    await api('POST', `/admin/reports/${reps[0].id}`, {
      token: 'admin-test',
      body: { status: 'actioned' },
    });
    expect((await api('GET', '/admin/reports', { token: 'admin-test' })).body.reports).toHaveLength(
      0,
    );
  });

  it('tickets are signed with Ed25519 and carry the party', () => {
    const k = new Services({
      port: 0,
      publicUrl: 'x',
      dbPath: ':memory:',
      sessionSecret: 's',
      sessionDays: 1,
      fleetKey: 'f',
      adminKey: '',
      oidc: [],
      allowedOrigins: [],
      allowedReturns: [],
    });
    const t = signTicket(k.keys, {
      sub: 5,
      name: 'N',
      server: 's1',
      party: 3,
      exp: Math.floor(Date.now() / 1000) + 30,
    });
    expect(verifyTicket(k.keys.publicPem, t, 's1')).toMatchObject({ sub: 5, party: 3 });
    k.store.close();
  });
});

describe('new-player and controller pools', () => {
  it('new groups play in the new pool, one veteran means standard, controllers their own', () => {
    expect(matchPool(false, [0, 3])).toBe('new');
    expect(matchPool(false, [2, NEW_PLAYER_MATCHES])).toBe('standard');
    expect(matchPool(true, [0])).toBe('controller');
    const reg = new Registry();
    const own = { community: false, owner: '', ownerId: 0 };
    reg.upsert('std', status({ humans: 20 }), own);
    reg.upsert('rookies', status({ humans: 4, pool: 'new' }), own);
    reg.upsert('pads', status({ humans: 6, pool: 'controller' }), own);
    expect(pickServer(reg, { protocol: 7, size: 1 })?.id).toBe('std');
    expect(pickServer(reg, { protocol: 7, size: 1, pool: 'new' })?.id).toBe('rookies');
    expect(pickServer(reg, { protocol: 7, size: 1, pool: 'controller' })?.id).toBe('pads');
  });

  it('quick play sends a brand-new account to the new-player server', async () => {
    const { api, base, guest } = await boot();
    for (const [id, pool] of [
      ['gs-std', 'standard'],
      ['gs-new', 'new'],
    ] as const) {
      const link = new ServicesLink({
        url: base,
        key: 'fleet-test',
        id,
        status: () => status({ pool, humans: pool === 'standard' ? 20 : 2 }),
        accounts: () => [],
      });
      await link.start();
      closers.push(() => link.stop());
    }
    const g = await guest('Rookie');
    const q = await api('POST', '/matchmaking/quickplay', {
      token: g.token,
      body: { protocol: 7 },
    });
    expect(q.status).toBe(200);
    expect(q.body).toMatchObject({ server: 'gs-new', pool: 'new' });
  });
});

describe('closed alpha: onboarding, feedback, crashes', () => {
  it('reports tutorial completion from anonymous clients and ignores unknown events', async () => {
    const { api } = await boot();
    const now = Date.now();
    const send = (client: string, events: string[]) =>
      api('POST', '/onboarding', {
        body: { client, events: events.map((event) => ({ event, detail: 'walk', at: now })) },
      });
    expect(
      (await send('client-aaaa', ['tutorial_start', 'tutorial_step', 'tutorial_done'])).body,
    ).toMatchObject({ stored: 3 });
    await send('client-bbbb', ['tutorial_start', 'tutorial_skip', 'rm -rf']);
    await send('client-cccc', ['tutorial_start', 'tutorial_done']);
    expect((await api('GET', '/admin/onboarding')).status).toBe(401);
    const r = (await api('GET', '/admin/onboarding', { token: 'admin-test' })).body;
    expect(r.tutorial).toMatchObject({ started: 3, finished: 2, skipped: 1 });
    expect(r.tutorial.rate).toBeCloseTo(2 / 3);
    expect(r.tutorial.reached.walk).toBe(1);
  });

  it('measures day-7 return over clients first seen at least a week ago', () => {
    const store = new Store(':memory:');
    const day = 86_400_000;
    const t0 = 20_000 * day;
    store.addOnboarding('back', [{ event: 'session_start', detail: '', at: t0 }]);
    store.addOnboarding('back', [{ event: 'session_start', detail: '', at: t0 + 8 * day }]);
    store.addOnboarding('gone', [{ event: 'session_start', detail: '', at: t0 }]);
    store.addOnboarding('new', [{ event: 'session_start', detail: '', at: t0 + 9 * day }]);
    const r = store.onboardingReport(20_010);
    expect(r.retention).toEqual({ cohortClients: 2, returnedD7: 1, d7Rate: 0.5 });
    store.close();
  });

  it('stores feedback and groups crashes by signature with an occurrence rate', async () => {
    const { api } = await boot();
    expect((await api('POST', '/feedback', { body: { text: 'ok' } })).status).toBe(400);
    expect(
      (
        await api('POST', '/feedback', {
          body: { client: 'client-aaaa', text: 'Skiing feels great', context: { map: 'x' } },
        })
      ).status,
    ).toBe(200);
    const fb = (await api('GET', '/admin/feedback', { token: 'admin-test' })).body.feedback;
    expect(fb[0]).toMatchObject({ text: 'Skiing feels great', context: { map: 'x' } });

    const now = Date.now();
    for (let i = 0; i < 4; i++)
      await api('POST', '/onboarding', {
        body: { client: `client-${i}aaaa`, events: [{ event: 'session_start', at: now }] },
      });
    const crash = (client: string, line: number) =>
      api('POST', '/crash', {
        body: {
          client,
          message: `Cannot read properties of undefined (reading 'x') at tick ${line}`,
          stack: `TypeError\n    at update (https://game/assets/main.js:1:${line})`,
          build: 'test',
        },
      });
    await crash('client-0aaaa', 100);
    await crash('client-0aaaa', 200); // the same client again: counted once
    await crash('client-1aaaa', 300);
    const r = (await api('GET', '/admin/crashes', { token: 'admin-test' })).body;
    expect(r.activeClients).toBe(4);
    expect(r.crashes).toHaveLength(1);
    expect(r.crashes[0]).toMatchObject({ clients: 2, occurrence: 0.5 });
  });

  it('crash signatures ignore numbers and line/column, not the function', () => {
    const a = crashSignature('bad 12', 'Error\n at f (a.js:10:5)');
    expect(crashSignature('bad 99', 'Error\n at f (a.js:80:1)')).toBe(a);
    expect(crashSignature('bad 12', 'Error\n at g (a.js:10:5)')).not.toBe(a);
  });
});
