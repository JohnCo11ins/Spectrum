import { afterEach, describe, expect, it } from 'vitest';
import { BotClient } from '@spectrum/testkit';
import { PROTOCOL_VERSION } from '@spectrum/core';
import { Services } from '@spectrum/services';
import { GameServer } from '../src/index.js';

/**
 * Online services end to end (Sprint 8): a game server registers with the services; players
 * join with tickets from the server browser or quick play; parties share a team; results reach
 * profiles; a ban removes a player from a running match.
 */
let services: Services | null = null;
let game: GameServer | null = null;
const bots: BotClient[] = [];
afterEach(async () => {
  for (const b of bots.splice(0)) b.close();
  await game?.stop();
  game = null;
  await services?.stop();
  services = null;
});

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(cond: () => boolean, ms: number, what: string): Promise<void> {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error(`timed out waiting for: ${what}`);
    await wait(20);
  }
}

async function setup(matchSeconds = 600) {
  services = new Services({
    port: 0,
    host: '127.0.0.1',
    publicUrl: 'http://127.0.0.1',
    dbPath: ':memory:',
    sessionSecret: 's',
    sessionDays: 1,
    fleetKey: 'fleet',
    adminKey: 'admin',
    oidc: [],
    allowedOrigins: ['*'],
    allowedReturns: [],
  });
  const sport = await services.start();
  const base = `http://127.0.0.1:${sport}`;
  game = new GameServer({
    port: 0,
    host: '127.0.0.1',
    mapId: 'test_terrain',
    noStructures: true,
    ctf: { warmupSeconds: 0, minPlayersToStart: 1, matchSeconds, endSeconds: 2 },
    online: {
      url: base,
      key: 'fleet',
      id: 'gs-test',
      name: 'Test Server',
      region: 'eu-west',
      address: 'ws://placeholder',
      requireTicket: true,
    },
  });
  const gport = await game.start();
  const url = `ws://127.0.0.1:${gport}`;
  const api = async (method: string, path: string, token?: string, body?: unknown) => {
    const r = await fetch(base + path, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    return (await r.json()) as Record<string, any>;
  };
  const guest = async (name: string) =>
    (await api('POST', '/auth/guest', undefined, { name })) as {
      token: string;
      account: { id: number };
    };
  const join = (name: string, ticket?: string) => {
    const b = new BotClient({ url, name, passive: true, ...(ticket ? { ticket } : {}) });
    bots.push(b);
    return b;
  };
  return { base, url, api, guest, join, game: game!, services: services! };
}

describe('online services with a game server', () => {
  it('lists the server; refuses players without a ticket; names come from the ticket', async () => {
    const { api, guest, join, game } = await setup();
    const list = await api('GET', '/servers');
    expect(list.servers[0]).toMatchObject({
      id: 'gs-test',
      name: 'Test Server',
      protocol: PROTOCOL_VERSION,
      region: 'eu-west',
    });

    const noTicket = join('Sneaky');
    await expect(noTicket.connect()).rejects.toThrow(/server browser or quick play/);

    const g = await guest('Ticketed');
    const t = await api('POST', '/join', g.token, { server: 'gs-test' });
    const ok = join('Spoofed Name', t.ticket);
    await ok.connect();
    expect(game.player(ok.playerId)).toBeTruthy();
    await until(() => ok.roster.get(ok.playerId)?.name === 'Ticketed', 2000, 'ticket name');

    // A ticket rewritten to another name fails its signature.
    const [body, sig] = (t.ticket as string).split('.') as [string, string];
    const forged = Buffer.from(
      Buffer.from(body, 'base64url').toString().replace('Ticketed', 'Admin'),
    ).toString('base64url');
    const bad = join('Bad', `${forged}.${sig}`);
    await expect(bad.connect()).rejects.toThrow(/join refused/);
  });

  it('a party joins through quick play and lands on one team', async () => {
    const { api, guest, join, game } = await setup();
    // Two strangers first, so team balance alone would split the party.
    for (const n of ['Stranger1', 'Stranger2', 'Stranger3']) {
      const s = await guest(n);
      const t = await api('POST', '/join', s.token, { server: 'gs-test' });
      await join(n, t.ticket).connect();
    }
    const lead = await guest('Lead');
    const mate = await guest('Mate');
    const p = await api('POST', '/parties', lead.token);
    await api('POST', '/parties/join', mate.token, { code: p.code });
    const q = await api('POST', '/matchmaking/quickplay', lead.token, {
      protocol: PROTOCOL_VERSION,
      region: 'eu-west',
    });
    expect(q.server).toBe('gs-test');
    const mine = await api('GET', '/parties/mine', mate.token);
    const a = join('Lead', q.ticket);
    const b = join('Mate', mine.party.match.ticket);
    await a.connect();
    await b.connect();
    expect(game.teamOfPlayer(a.playerId)).toBe(game.teamOfPlayer(b.playerId));
  });

  it('match results reach the profile; a ban removes the player from the match', async () => {
    const { api, guest, join, services } = await setup(3);
    const g = await guest('Grinder');
    const t = await api('POST', '/join', g.token, { server: 'gs-test' });
    const b = join('Grinder', t.ticket);
    await b.connect();
    // The 3 s match ends; the server uploads the line for this account.
    await until(
      () => services.store.stats(g.account.id).matches === 1,
      12_000,
      'match result recorded',
    );
    expect(services.store.stats(g.account.id).playSeconds).toBeGreaterThanOrEqual(2);

    await api('POST', '/admin/bans', 'admin', { account: g.account.id, hours: 1, reason: 'test' });
    // The next heartbeat (5 s) carries the kick.
    await until(() => b.stats.rejects.some((r) => r.includes('banned')), 8000, 'ban kick');
  }, 30_000);
});
