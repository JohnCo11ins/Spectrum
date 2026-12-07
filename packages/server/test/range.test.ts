import { afterEach, describe, expect, it } from 'vitest';
import { BotClient } from '@spectrum/testkit';
import { armorDef } from '@spectrum/core';
import { GameServer } from '../src/index.js';
import { RANGE_SPOTS, placeSpot, rangeOrigin, spotName } from '../src/range.js';

let server: GameServer | null = null;
const bots: BotClient[] = [];
afterEach(async () => {
  for (const b of bots.splice(0)) b.close();
  await server?.stop();
  server = null;
});
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface Peek {
  clients: Map<
    number,
    {
      name: string;
      team: 0 | 1;
      loadout: { armor: string };
      move: {
        state: { px: number; pz: number };
        sim: { combat: { alive: boolean; health: number } };
      } | null;
    }
  >;
}

describe('test range', () => {
  it('puts one dummy per spot on team 1, in place, untouched by the base turrets', async () => {
    server = new GameServer({ port: 0, host: '127.0.0.1', mapId: 'test_terrain', range: true });
    const port = await server.start();
    const me = new BotClient({ url: `ws://127.0.0.1:${port}`, name: 'Tester', passive: true });
    bots.push(me);
    await me.connect();
    expect(me.welcome?.range).toBe(true);
    expect(me.welcome?.team).toBe(0);
    // Long enough for the base turrets to pick targets and fire several times.
    await wait(3000);
    const peek = server as unknown as Peek;
    const dummies = [...peek.clients.values()].filter((c) => c.team === 1);
    expect(dummies.map((d) => d.name).sort()).toEqual(RANGE_SPOTS.map(spotName).sort());
    for (const d of dummies) {
      const spot = RANGE_SPOTS.find((s) => spotName(s) === d.name)!;
      expect(d.loadout.armor).toBe(spot.armor);
      const c = d.move!.sim.combat;
      expect(c.alive).toBe(true);
      expect(c.health).toBe(armorDef(spot.armor).health);
      if (!spot.strafe) {
        // Standing still on the spot (a metre of settling at most).
        const s = d.move!.state;
        const map = (
          server as unknown as {
            map: {
              spawns: { team: number; position: [number, number, number] }[];
              def: { bases: { team: number; center: [number, number] }[] };
            };
          }
        ).map;
        const spawn = rangeOrigin(map.spawns);
        const enemy = map.def.bases.find((b) => b.team === 1)!.center;
        const { at } = placeSpot(spot, spawn, enemy, () => 0);
        expect(Math.hypot(s.px - at[0], s.pz - at[2])).toBeLessThan(1.5);
      }
    }
    // A second person also joins team 0; the dummy count stays the same.
    const two = new BotClient({ url: `ws://127.0.0.1:${port}`, name: 'Tester2', passive: true });
    bots.push(two);
    await two.connect();
    expect(two.welcome?.team).toBe(0);
    await wait(200);
    expect([...peek.clients.values()].filter((c) => c.team === 1)).toHaveLength(RANGE_SPOTS.length);
  });

  it('places spots between the spawn and the enemy base, facing the spawn', () => {
    const { at, yaw } = placeSpot(RANGE_SPOTS[2]!, [0, 10, -600], [0, 600], () => 5);
    expect(at).toEqual([0, 6, -550]);
    // The spawn is down -z from the dummy, and yaw 0 looks down -z.
    expect(yaw).toBe(0);
    const side = placeSpot({ ...RANGE_SPOTS[0]!, side: 10 }, [0, 0, 0], [0, 100], () => 0);
    expect(Math.abs(side.at[0])).toBeCloseTo(10);
  });
});
