import { afterEach, describe, expect, it } from 'vitest';
import { BotClient } from '@spectrum/testkit';
import { GameServer } from '../src/index.js';

let server: GameServer | null = null;
const bots: BotClient[] = [];
afterEach(async () => {
  for (const b of bots.splice(0)) b.close();
  await server?.stop();
  server = null;
});
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('admin API (community servers)', () => {
  it('lists players, talks, changes map, kicks and bans with the token only', async () => {
    server = new GameServer({
      port: 0,
      host: '127.0.0.1',
      mapId: 'test_terrain',
      mapPool: ['test_terrain', 'ctf_frostline'],
      noStructures: true,
      adminToken: 'secret-admin-token',
    });
    const port = await server.start();
    const url = `ws://127.0.0.1:${port}`;
    const http = `http://127.0.0.1:${port}`;
    const admin = async (
      method: string,
      path: string,
      body?: unknown,
      token = 'secret-admin-token',
    ) => {
      const r = await fetch(http + path, {
        method,
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      });
      return { status: r.status, body: (await r.json()) as Record<string, any> };
    };
    const a = new BotClient({ url, name: 'Alpha', passive: true });
    const b = new BotClient({ url, name: 'Bravo', passive: true });
    bots.push(a, b);
    await a.connect();
    await b.connect();

    expect((await admin('GET', '/admin/players', undefined, 'wrong')).status).toBe(401);
    const list = await admin('GET', '/admin/players');
    expect(list.body.players.map((p: { name: string }) => p.name).sort()).toEqual([
      'Alpha',
      'Bravo',
    ]);
    // A 64-slot server sizes the pool to the 64-player variant.
    expect(list.body.mapPool).toEqual(['test_terrain', 'ctf_frostline@64']);

    expect((await admin('POST', '/admin/say', { text: 'restart in 5 minutes' })).status).toBe(200);
    await wait(200);
    expect(a.social).toContainEqual({
      t: 'chat',
      from: -1,
      text: 'restart in 5 minutes',
      team: false,
    });

    expect((await admin('POST', '/admin/map', { map: 'nope' })).status).toBe(404);
    expect((await admin('POST', '/admin/map', { map: 'ctf_frostline' })).body).toMatchObject({
      ok: true,
    });
    expect((await admin('GET', '/admin/players')).body.map).toBe('ctf_frostline@64');

    expect((await admin('POST', '/admin/kick', { id: a.playerId, reason: 'afk' })).status).toBe(
      200,
    );
    await wait(200);
    expect(a.stats.rejects.some((r) => r.includes('kicked by the server admin: afk'))).toBe(true);

    expect((await admin('POST', '/admin/ban', { id: b.playerId, minutes: 30 })).body).toMatchObject(
      {
        ok: true,
        minutes: 30,
      },
    );
    const again = new BotClient({ url, name: 'Bravo2', passive: true });
    bots.push(again);
    await expect(again.connect()).rejects.toThrow(/back in 30 min/);
  });

  it('is off without a token', async () => {
    server = new GameServer({
      port: 0,
      host: '127.0.0.1',
      mapId: 'test_terrain',
      noStructures: true,
    });
    const port = await server.start();
    const r = await fetch(`http://127.0.0.1:${port}/admin/players`);
    expect(r.status).toBe(404);
  });
});
