import { describe, expect, it } from 'vitest';
import { cityAt, cityOpen, citySites } from '../src/shared/city';
import { GUARDS, MIDDLE, POSTS, RALLY, ROUTES, SPOTS, eggOrder, newRole, siteNear, type EggView, type Mate } from '../src/shared/eggplay';

const spot = (x: number, y: number) => cityAt(x, y);
const mates = (n: number, at: [number, number], person: number[] = []): Mate[] =>
  Array.from({ length: n }, (_, i) => ({ id: i + 1, person: person.includes(i + 1), x: at[0], z: at[1] }));
const view = (v: Partial<EggView>): EggView => ({
  id: 1, attacking: true, round: 1, stage: 'live', timeLeft: 90, egg: { state: 'carried', carrier: 1, x: 0, z: 0 }, call: 'A',
  mates: mates(5, spot(188, 388)), defusing: false, calm: true, now: 0, luck: 0.5, ...v,
});

describe('how the AI play Bad Egg', () => {
  it('only ever sends anyone to open street', () => {
    const all = [...Object.values(ROUTES).flat(2), ...Object.values(POSTS).flat().map((p) => p.at), MIDDLE.at, ...Object.values(RALLY), ...Object.values(SPOTS).flat(), ...Object.values(GUARDS).flat()];
    for (const [x, y] of all) expect(cityOpen(...cityAt(x, y), 2), `${x},${y}`).toBe(true);
  });

  it('sets the egg inside the painted squares', () => {
    for (const s of citySites())
      for (const [x, y] of SPOTS[s.id]) {
        const [wx, wz] = cityAt(x, y);
        expect(wx > s.x0 + 1 && wx < s.x1 - 1 && wz > s.z0 + 1 && wz < s.z1 - 1, `${s.id} ${x},${y}`).toBe(true);
        expect(siteNear(wx, wz)[0]).toBe(s.id);
      }
  });

  it('walks the egg all the way there, then stands still to set it', () => {
    for (const call of ['A', 'B'] as const)
      for (let round = 1; round <= 3; round++) {
        const role = newRole();
        const team = mates(5, spot(188, 388));
        let steps = 0;
        for (;;) {
          const o = eggOrder(view({ call, round, mates: team }), role)!;
          if (o.still) break;
          const d = Math.hypot(o.x - team[0].x, o.z - team[0].z);
          const k = Math.min(1, 10 / Math.max(d, 0.01));
          team[1] = { ...team[1], x: cityAt(...SPOTS[call][0])[0], z: cityAt(...SPOTS[call][0])[1] };
          team[0] = { ...team[0], x: team[0].x + (o.x - team[0].x) * k, z: team[0].z + (o.z - team[0].z) * k };
          expect(steps++).toBeLessThan(200);
        }
        expect(siteNear(team[0].x, team[0].z)[0]).toBe(call);
      }
  });

  it('waits for quiet before setting it, unless time is short', () => {
    const at = mates(5, spot(...SPOTS.A[1]));
    const role = { ...newRole(), round: 1, leg: 99 };
    expect(eggOrder(view({ mates: at, calm: false }), role)!.still).not.toBe(true);
    expect(eggOrder(view({ mates: at, calm: false, timeLeft: 10 }), role)!.still).toBe(true);
  });

  it('sends one, the nearest, for a dropped egg', () => {
    const team = mates(5, spot(188, 388)).map((m, i) => ({ ...m, x: m.x + i * 8 }));
    const egg = { state: 'dropped' as const, carrier: -1, x: team[3].x, z: team[3].z };
    const urgent = team.filter((m) => eggOrder(view({ id: m.id, mates: team, egg }), newRole())!.urgent).map((m) => m.id);
    expect(urgent).toEqual([4]);
  });

  it('stays with a person who has the egg', () => {
    const team = mates(5, spot(190, 250), [2]);
    for (const m of team) {
      if (m.person) continue;
      const o = eggOrder(view({ id: m.id, mates: team, egg: { state: 'carried', carrier: 2, x: 0, z: 0 } }), newRole())!;
      expect(Math.hypot(o.x - team[1].x, o.z - team[1].z)).toBeLessThan(15);
    }
  });

  it('sends two ahead of the egg, one to the middle and one another way', () => {
    const team = mates(5, spot(190, 300));
    const egg = { state: 'carried' as const, carrier: 1, x: 0, z: 0 };
    const o = team.map((m) => eggOrder(view({ id: m.id, mates: team, egg, round: 3 }), newRole())!);
    // Nobody is ahead yet, so the egg waits.
    expect(Math.hypot(o[0].x - team[0].x, o[0].z - team[0].z)).toBe(0);
    expect([o[1].x, o[1].z]).toEqual([o[2].x, o[2].z]);
    expect([o[3].x, o[3].z]).toEqual(cityAt(205, 250));
    expect([o[4].x, o[4].z]).not.toEqual([o[1].x, o[1].z]);
    // With somebody ahead it goes; into a fight it does not.
    team[1] = { ...team[1], x: spot(140, 218)[0], z: spot(140, 218)[1] };
    const on = eggOrder(view({ mates: team, egg }), newRole())!;
    expect(Math.hypot(on.x - team[0].x, on.z - team[0].z)).toBeGreaterThan(5);
    const wait = eggOrder(view({ mates: team, egg, calm: false }), newRole())!;
    expect(Math.hypot(wait.x - team[0].x, wait.z - team[0].z)).toBe(0);
  });

  it('comes on from the middle, not back round from the start, and keeps its job', () => {
    const team = mates(5, spot(205, 250));
    const egg = { state: 'carried' as const, carrier: 1, x: 0, z: 0 };
    for (const call of ['A', 'B'] as const) {
      const role = newRole();
      const ask = (timeLeft: number, up = team) => eggOrder(view({ id: 4, mates: up, egg, call, timeLeft }), role)!;
      expect([ask(90).x, ask(90).z]).toEqual(cityAt(205, 250));
      // A lead goes down: the one in the middle stays there.
      expect([ask(80, [team[0], ...team.slice(2)]).x]).toEqual([cityAt(205, 250)[0]]);
      const [, z] = cityAt(0, 275);
      expect(ask(50).z).toBeLessThan(z);
    }
  });

  it('does not hold the egg back for ever', () => {
    const team = mates(5, spot(190, 300));
    const egg = { state: 'carried' as const, carrier: 1, x: 0, z: 0 };
    const role = newRole();
    let t = 0;
    const waiting = () => {
      const o = eggOrder(view({ mates: team, egg, now: t }), role)!;
      return Math.hypot(o.x - team[0].x, o.z - team[0].z) < 1;
    };
    for (; t < 60 && waiting(); t += 0.5);
    expect(t).toBeGreaterThan(8);
    expect(t).toBeLessThan(13);
  });

  it('sends the two nearest when a person asks, for a while', () => {
    const team = mates(5, spot(196, 37), [1]).map((m, i) => ({ ...m, x: m.x + i * 4 }));
    const [x, z] = spot(190, 104);
    const going = (ago: number) => team.filter((m) => !m.person).filter((m) => {
      const o = eggOrder(view({ id: m.id, attacking: false, mates: team, asked: { x, z, ago } }), newRole())!;
      return o.arrive === 8;
    }).length;
    expect(going(1)).toBe(2);
    expect(going(30)).toBe(0);
  });

  it('gathers before taking a site back, then goes in together', () => {
    const [x, z] = spot(...SPOTS.B[1]);
    const [rx, rz] = spot(...RALLY.B);
    const egg = { state: 'planted' as const, carrier: -1, x, z, site: 'B' as const };
    const gathers = (ms: Mate[], timeLeft: number, role = newRole()) => {
      const o = eggOrder(view({ attacking: false, stage: 'planted', timeLeft, egg, mates: ms }), role)!;
      return Math.hypot(o.x - rx, o.z - rz) < 1;
    };
    const apart = mates(2, [rx, rz]);
    apart[1] = { ...apart[1], x: rx - 150 };
    expect(gathers(apart, 35)).toBe(true);
    expect(gathers(apart, 15)).toBe(false);
    expect(gathers([apart[0]], 35)).toBe(false);
    const role = newRole();
    expect(gathers(mates(2, [rx, rz]), 35, role)).toBe(false);
    // Once in, in: somebody falling behind doesn't call the others back.
    expect(gathers(apart, 33, role)).toBe(false);
  });

  it('falls back from more than it can take, unless a person is there, and keeps its own post all round', () => {
    const [rx, rz] = spot(...RALLY.B);
    const [x, z] = spot(...POSTS.B[0].at);
    const ms = mates(4, [x, z]);
    ms[2] = { ...ms[2], x: x - 200 };
    ms[3] = { ...ms[3], x: x - 200 };
    const back = (foes: number, list: Mate[]) => {
      const o = eggOrder(view({ attacking: false, foes, mates: list }), newRole())!;
      return Math.hypot(o.x - rx, o.z - rz) < 1;
    };
    expect(back(2, ms)).toBe(false);
    expect(back(3, ms)).toBe(true);
    expect(back(3, ms.map((m, i) => (i === 1 ? { ...m, person: true } : m)))).toBe(false);
    const role = newRole();
    const last = { id: ms[3].id, attacking: false, luck: 0 };
    const before = eggOrder(view({ ...last, mates: ms }), role)!;
    const after = eggOrder(view({ ...last, mates: ms.slice(2) }), role)!;
    expect([after.x, after.z]).toEqual([before.x, before.z]);
  });

  it('leaves a set egg there is no time for', () => {
    const [x, z] = spot(...SPOTS.B[1]);
    const egg = { state: 'planted' as const, carrier: -1, x, z, site: 'B' as const };
    const team = mates(1, [x + 2, z]);
    const o = eggOrder(view({ attacking: false, stage: 'planted', timeLeft: 4, egg, mates: team }), newRole())!;
    expect(Math.hypot(o.x - x, o.z - z)).toBeGreaterThan(40);
    expect(eggOrder(view({ attacking: false, stage: 'planted', timeLeft: 4, egg, mates: team, defusing: true }), newRole())!.still).toBe(true);
  });

  it('defends both sites and the middle, and moves when the egg is seen', () => {
    const team = mates(5, spot(196, 37));
    const sites = (seen?: EggView['seen']) => team.map((m) => {
      const o = eggOrder(view({ id: m.id, attacking: false, mates: team, seen }), newRole())!;
      const [id, far] = siteNear(o.x, o.z);
      return far > 75 ? 'mid' : id;
    });
    const calm = sites();
    expect(calm.filter((s) => s === 'A').length).toBe(2);
    expect(calm.filter((s) => s === 'B').length).toBe(2);
    const [x, z] = spot(305, 150);
    expect(sites({ x, z, ago: 1 }).filter((s) => s === 'B').length).toBeGreaterThanOrEqual(4);
    expect(sites({ x, z, ago: 30 })).toEqual(calm);
  });

  it('attackers rush in when the egg is being made safe', () => {
    const [x, z] = spot(...SPOTS.A[0]);
    const egg = { state: 'planted' as const, carrier: -1, x, z, site: 'A' as const };
    const team = mates(3, spot(104, 94));
    for (const m of team) {
      const o = eggOrder(view({ id: m.id, stage: 'planted', egg, mates: team, defusing: true }), newRole())!;
      expect(Math.hypot(o.x - x, o.z - z)).toBeLessThan(6);
      expect(o.urgent).toBe(true);
    }
  });

  it('one defender makes a set egg safe, a person first', () => {
    const [x, z] = spot(...SPOTS.B[1]);
    const egg = { state: 'planted' as const, carrier: -1, x, z, site: 'B' as const };
    const team = mates(4, [x + 3, z]).map((m, i) => ({ ...m, x: m.x + i * 3 }));
    const still = (t: Mate[]) => t.filter((m) => !m.person && eggOrder(view({ id: m.id, attacking: false, stage: 'planted', timeLeft: 30, egg, mates: t }), newRole())!.still).length;
    expect(still(team)).toBe(1);
    expect(still(team.map((m) => ({ ...m, person: m.id === 1 })))).toBe(0);
  });
});
