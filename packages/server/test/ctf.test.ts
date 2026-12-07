import { afterEach, describe, expect, it } from 'vitest';
import { BotClient } from '@spectrum/testkit';
import { STRUCTURE_ID_BASE, defaultLoadout, StructureKind } from '@spectrum/core';
import { GameServer } from '../src/index.js';

let server: GameServer | null = null;
const clients: BotClient[] = [];
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

afterEach(async () => {
  for (const b of clients.splice(0)) b.close();
  await server?.stop();
  server = null;
});

const TICKS_PER_SEC = 60;

describe('CTF match on Frostline (in-process bots, simulated time)', () => {
  it('fills with bots on balanced teams, leaves warm-up and plays', () => {
    server = new GameServer({
      port: 0,
      mapId: 'ctf_frostline',
      bots: 12,
      ctf: { warmupSeconds: 2 },
    });
    server.simulate(3 * TICKS_PER_SEC);
    const s = server.stats();
    expect(s.bots).toBe(12);
    expect(s.phase).toBe('playing');
    const clientMap = (server as unknown as { clients: Map<number, { team: number }> }).clients;
    const teams = server.botIds().map((id) => clientMap.get(id)!.team);
    const t0 = teams.filter((t) => t === 0).length;
    expect(Math.abs(t0 - (teams.length - t0))).toBeLessThanOrEqual(1);
  });

  it('bots contest flags and generators over a few minutes', () => {
    server = new GameServer({
      port: 0,
      mapId: 'ctf_frostline',
      bots: 16,
      ctf: { warmupSeconds: 1 },
    });
    server.simulate(4 * 60 * TICKS_PER_SEC);
    const s = server.stats();
    expect(s.flagTakes + s.structuresDestroyed).toBeGreaterThan(0);
    expect(s.p99TickMs).toBeLessThan(16.6);
  }, 60000);

  it('destroying a generator unpowers turrets and stations; repairing restores them', () => {
    server = new GameServer({ port: 0, mapId: 'ctf_frostline', ctf: { warmupSeconds: 1 } });
    const g = server.game;
    const gen = g.structures.find((s) => s.kind === StructureKind.Generator && s.team === 0)!;
    const mine = g.structures.filter((s) => s.team === 0 && s.kind !== StructureKind.Generator);
    expect(mine.length).toBeGreaterThan(0);
    expect(mine.every((s) => s.powered)).toBe(true);

    const events = g.damageStructure(STRUCTURE_ID_BASE + gen.id, 1e6, 99, 1);
    expect(gen.online).toBe(false);
    expect(events.some((e) => e.k === 'power' && e.team === 0 && !e.on)).toBe(true);
    expect(mine.every((s) => !s.powered)).toBe(true);
    // An unpowered station refuses loadouts.
    const st = mine.find((s) => s.kind === StructureKind.Station)!;
    expect(
      g.stationFor({
        id: 1,
        team: 0,
        alive: true,
        x: st.x,
        y: st.y,
        z: st.z,
        vx: 0,
        vy: 0,
        vz: 0,
        height: 1.8,
      }),
    ).toBeNull();

    // Repair past the online threshold brings power back.
    const back = g.repairStructure(STRUCTURE_ID_BASE + gen.id, 1e6, 1, 0);
    expect(gen.online).toBe(true);
    expect(back.some((e) => e.k === 'power' && e.team === 0 && e.on)).toBe(true);
    expect(mine.every((s) => s.powered)).toBe(true);
  });
});

describe('CTF over the network', () => {
  it('broadcasts match state and scores; a station swaps class only when powered and in reach', async () => {
    server = new GameServer({
      port: 0,
      host: '127.0.0.1',
      mapId: 'ctf_frostline',
      ctf: { warmupSeconds: 1, minPlayersToStart: 1 },
    });
    const port = await server.start();
    const bot = new BotClient({ url: `ws://127.0.0.1:${port}`, name: 'Shopper', passive: true });
    clients.push(bot);
    const w = await bot.connect();
    expect(w.match).toBeDefined();
    await wait(1600);
    expect(bot.match?.phase).toBe('playing');

    // Far from a station: refused.
    bot.send({ t: 'loadout', loadout: defaultLoadout('Heavy'), station: true });
    await wait(200);
    expect(bot.results.at(-1)).toMatchObject({ action: 'loadout', ok: false });

    // Next to a powered station: applied now.
    const st = server.game.structures.find(
      (s) => s.kind === StructureKind.Station && s.team === w.team,
    )!;
    server.teleport(w.playerId, st.x + 1.5, st.y + 0.2, st.z);
    await wait(300);
    bot.send({
      t: 'loadout',
      loadout: defaultLoadout('Heavy'),
      station: true,
    });
    await wait(300);
    expect(bot.results.at(-1), JSON.stringify(bot.results.at(-1))).toMatchObject({
      action: 'loadout',
      ok: true,
      when: 'now',
    });
    expect(server.player(w.playerId)!.maxHealth).toBe(165);
  }, 15000);
});
