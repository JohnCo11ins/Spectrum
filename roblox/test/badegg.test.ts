import { describe, expect, it } from 'vitest';
import {
  BadEgg, DEFUSE_SECONDS, FUSE_SECONDS, PAUSE_SECONDS, PLANT_SECONDS, ROUND_SECONDS,
  type BadEggEvent, type Body, type PlantSite,
} from '../src/shared/badegg';
import { Match } from '../src/shared/match';
import { CITY_OPEN } from '../src/shared/citygate';
import { PICKABLE } from '../src/shared/playlists';
import { MODES, MODE_IDS } from '../src/shared/modes';
import { Rng } from '../src/shared/rng';

const SITES: PlantSite[] = [
  { id: 'A', x0: 0, z0: 0, x1: 20, z1: 20, y: 4 },
  { id: 'B', x0: 100, z0: 0, x1: 120, z1: 20, y: 0 },
];
const DT = 0.1;

/** A round under way: attackers 1 to 5, defenders 11 to 15, whichever team index attacks. */
function start(seed = 1, people: number[] = []) {
  const g = new BadEgg(new Rng(seed), SITES);
  g.begin();
  const bodies: Body[] = [];
  const add = (id: number, team: number, x: number) => bodies.push({ id, team, person: people.includes(id), x, y: 3, z: 200, still: true, busy: false });
  for (let i = 1; i <= 5; i++) add(i, g.attackers, 40 + i * 10);
  for (let i = 11; i <= 15; i++) add(i, 1 - g.attackers, 200 + i * 10);
  const first = g.go(bodies);
  const at = (id: number) => bodies.find((b) => b.id === id)!;
  const out = (...ids: number[]) => ids.forEach((id) => bodies.splice(bodies.findIndex((b) => b.id === id), 1));
  const run = (seconds: number, each?: () => void): BadEggEvent[] => {
    const all: BadEggEvent[] = [];
    for (let t = 0; t < seconds - 1e-9; t += DT) {
      each?.();
      all.push(...g.step(DT, bodies));
    }
    return all;
  };
  const put = (id: number, x: number, z: number, y = 6) => Object.assign(at(id), { x, z, y });
  const planted = () => {
    put(g.egg.carrier, 10, 10);
    return run(PLANT_SECONDS + 0.3);
  };
  return { g, bodies, first, at, out, run, put, planted };
}
const win = (es: BadEggEvent[]) => es.find((e) => e.kind === 'won') as Extract<BadEggEvent, { kind: 'won' }> | undefined;

describe('Bad Egg rounds', () => {
  it('gives the egg to one attacker, at random, and to a person before an AI animal', () => {
    const had = new Set<number>();
    for (let s = 1; s < 60; s++) {
      const { g, first } = start(s);
      expect(first).toEqual([{ kind: 'given', player: g.egg.carrier }]);
      expect(g.egg.carrier).toBeLessThan(10);
      had.add(g.egg.carrier);
      expect(start(s, [3, 12]).g.egg.carrier).toBe(3);
    }
    expect(had.size).toBe(5);
  });

  it('swaps the sides after every round, from a coin toss', () => {
    const firsts = new Set<number>();
    for (let s = 1; s < 40; s++) {
      const g = new BadEgg(new Rng(s * 52711927), SITES);
      const seen: number[] = [];
      for (let r = 0; r < 5; r++) {
        g.begin();
        seen.push(g.attackers);
      }
      for (let r = 1; r < 5; r++) expect(seen[r]).toBe(1 - seen[r - 1]);
      firsts.add(seen[0]);
    }
    expect(firsts.size).toBe(2);
  });

  it('plants by standing still in a painted square for three seconds', () => {
    const { g, planted } = start();
    const es = planted();
    expect(es.some((e) => e.kind === 'planted' && e.site === 'A')).toBe(true);
    expect(g.stage).toBe('planted');
    expect(g.egg.y).toBe(4);
    expect(g.timeLeft).toBeGreaterThan(FUSE_SECONDS - 1);
  });

  it('stops planting for a step, a shot or leaving the square, and starts again from nothing', () => {
    for (const spoil of [(b: Body) => (b.busy = true), (b: Body) => (b.still = false), (b: Body) => (b.x = 14), (b: Body) => (b.z = 60)]) {
      const { g, run, put, at } = start();
      const who = g.egg.carrier;
      put(who, 10, 10);
      run(2.5);
      spoil(at(who));
      expect(run(DT).some((e) => e.kind === 'stopped')).toBe(true);
      Object.assign(at(who), { busy: false, still: true, x: 10, z: 10 });
      run(2.5);
      expect(g.stage).toBe('live');
      run(1);
      expect(g.stage).toBe('planted');
    }
  });

  it('cannot be planted from the balcony over a site, by anyone else, or outside one', () => {
    const { g, run, put } = start();
    put(g.egg.carrier, 10, 10, 22);
    run(5);
    expect(g.stage).toBe('live');
    put(g.egg.carrier, 60, 10);
    put(g.egg.carrier === 1 ? 2 : 1, 10, 10);
    run(5);
    expect(g.stage).toBe('live');
  });

  it('drops the egg where its carrier fell, for another attacker only', () => {
    const { g, run, put, out } = start();
    const who = g.egg.carrier;
    put(who, 55, 77);
    run(DT);
    out(who);
    expect(run(DT)).toContainEqual({ kind: 'dropped', player: who });
    expect([g.egg.x, g.egg.z]).toEqual([55, 77]);
    put(11, 55, 77);
    run(1);
    expect(g.egg.state).toBe('dropped');
    const mate = who === 1 ? 2 : 1;
    put(mate, 57, 77);
    expect(run(DT)).toContainEqual({ kind: 'taken', player: mate });
  });

  it('a person who never moves puts the egg down for a teammate, and can have it back once they move', () => {
    const { g, at, run, put } = start(3, [2]);
    expect(g.egg.carrier).toBe(2);
    expect(run(11.5)).toEqual([]);
    expect(run(1)).toContainEqual({ kind: 'dropped', player: 2 });
    run(1);
    expect(g.egg.state).toBe('dropped');
    put(2, at(2).x + 3, at(2).z);
    expect(run(DT)).toContainEqual({ kind: 'taken', player: 2 });
    expect(run(20)).toEqual([]);
  });

  it('tells the defenders where two attackers together are, or the egg, but not one alone', () => {
    const { g } = start(3, []);
    const ids = [1, 2, 3, 4, 5].filter((i) => i !== g.egg.carrier);
    g.spot(ids[0], 10, 0, 0);
    expect(g.sighted).toBeUndefined();
    g.spot(ids[1], 20, 5, 5);
    expect(g.sighted).toBeUndefined();
    g.spot(ids[0], 21, 0, 0);
    expect(g.sighted?.at).toBe(21);
    g.spot(g.egg.carrier, 40, 90, 0);
    expect(g.sighted?.x).toBe(90);
  });

  it('an AI hands the egg to a person who comes close and stays', () => {
    const { g, at, out, run, put } = start(3, [2, 4]);
    const first = g.egg.carrier;
    const other = first === 2 ? 4 : 2;
    const { x, z } = at(first);
    out(first);
    run(DT);
    put(3, x, z, 3);
    expect(run(DT)).toContainEqual({ kind: 'taken', player: 3 });
    // Passing by is not asking.
    put(other, x + 3, z, 3);
    expect(run(1)).toEqual([]);
    put(other, x + 20, z, 3);
    run(1);
    put(other, x + 3, z, 3);
    expect(run(1.6)).toContainEqual({ kind: 'taken', player: other });
    expect(g.egg.carrier).toBe(other);
    // And not from one person to another.
    put(1, x, z, 3);
    expect(run(3)).toEqual([]);
  });

  it('a person who has moved keeps it, however long they wait', () => {
    const { g, at, run, put } = start(3, [2]);
    put(2, at(2).x + 4, at(2).z);
    expect(run(30)).toEqual([]);
    expect(g.egg.carrier).toBe(2);
  });

  it('a dropped egg waits for as long as it takes', () => {
    const { g, run, out } = start();
    out(g.egg.carrier);
    run(60);
    expect(g.egg.state).toBe('dropped');
  });

  it('scores every way a round can end', () => {
    // No egg set, and the clock runs out.
    let s = start();
    expect(win(s.run(ROUND_SECONDS + 1))).toMatchObject({ team: 1 - s.g.attackers, how: 'time' });
    // A whole team out before it is set.
    s = start();
    s.out(1, 2, 3, 4, 5);
    expect(win(s.run(DT))).toMatchObject({ team: 1 - s.g.attackers, how: 'wipe' });
    s = start();
    s.out(11, 12, 13, 14, 15);
    expect(win(s.run(DT))).toMatchObject({ team: s.g.attackers, how: 'wipe' });
    // And after: the surviving team still takes it.
    s = start();
    s.planted();
    s.out(1, 2, 3, 4, 5);
    expect(win(s.run(DT))).toMatchObject({ team: 1 - s.g.attackers, how: 'wipe' });
    s = start();
    s.planted();
    s.out(11, 12, 13, 14, 15);
    expect(win(s.run(DT))).toMatchObject({ team: s.g.attackers, how: 'wipe' });
    // It goes off.
    s = start();
    s.planted();
    const boom = win(s.run(FUSE_SECONDS + 1));
    expect(boom).toMatchObject({ team: s.g.attackers, how: 'boom' });
    // To the credit of whoever set it.
    expect((boom as { player: number }).player).toBeGreaterThan(0);
    expect(s.g.egg.state).toBe('blown');
    // Made safe in time.
    s = start();
    s.planted();
    s.put(12, 13, 10);
    expect(win(s.run(DEFUSE_SECONDS + 0.5))).toMatchObject({ team: 1 - s.g.attackers, how: 'defused', player: 12 });
  });

  it('both last ones out at once: the defenders before it is set, the attackers after', () => {
    let s = start();
    s.out(1, 2, 3, 4, 5, 11, 12, 13, 14, 15);
    expect(win(s.run(DT))?.team).toBe(1 - s.g.attackers);
    s = start();
    s.planted();
    s.out(1, 2, 3, 4, 5, 11, 12, 13, 14, 15);
    expect(win(s.run(DT))?.team).toBe(s.g.attackers);
  });

  it('time running out mid-plant is the defenders’, and mid-defuse the attackers’', () => {
    let s = start();
    s.run(ROUND_SECONDS - 2);
    s.put(s.g.egg.carrier, 10, 10);
    expect(win(s.run(4))).toMatchObject({ team: 1 - s.g.attackers, how: 'time' });
    s = start();
    s.planted();
    s.run(FUSE_SECONDS - 3);
    s.put(11, 12, 10);
    expect(win(s.run(5))).toMatchObject({ team: s.g.attackers, how: 'boom' });
  });

  it('defusing is for defenders, close by, and starts over when they look away', () => {
    const { g, run, put, at, planted } = start();
    planted();
    const mate = [1, 2, 3, 4, 5].find((id) => at(id).x !== 10)!;
    put(mate, 12, 10);
    put(11, 19, 10);
    run(7);
    expect(g.stage).toBe('planted');
    put(11, 14, 10);
    run(5);
    at(11).busy = true;
    run(DT);
    at(11).busy = false;
    run(5);
    expect(g.stage).toBe('planted');
    run(1.5);
    expect(g.egg.state).toBe('defused');
  });

  it('rests a moment, then asks for the next round once', () => {
    const s = start();
    s.out(1, 2, 3, 4, 5);
    s.run(DT);
    expect(s.run(PAUSE_SECONDS - 0.3)).toEqual([]);
    expect(s.run(3).filter((e) => e.kind === 'next').length).toBe(1);
  });
});

describe('Bad Egg in a match', () => {
  const def = MODES.bad_egg;

  it('is five against five to three points, with nobody coming back, and offered only where citygate.ts says', () => {
    expect([def.teams, def.teamSize, def.maxPlayers, def.scoreLimit, def.respawnSeconds]).toEqual([2, 5, 10, 3, -1]);
    expect(MODE_IDS).toContain('bad_egg');
    expect(PICKABLE.some((p) => p.modes.includes('bad_egg'))).toBe(CITY_OPEN);
  });

  const playing = () => {
    const m = new Match(def);
    for (let i = 1; i <= 10; i++) m.join(i);
    m.tick(0);
    m.tick(def.countdown! + 0.1);
    expect(m.phase).toBe('live');
    return m;
  };

  it('a whole team out ends the round, not the match', () => {
    const m = playing();
    for (let i = 1; i <= 10; i++) m.knockout(-1, i);
    expect(m.phase).toBe('live');
    m.nextRound(() => true);
    expect(m.aliveCount()).toBe(10);
  });

  it('first to three wins it, in at most five rounds', () => {
    const m = playing();
    for (const t of [0, 1, 0, 1]) m.addTeamScore(t, 1);
    expect(m.phase).toBe('live');
    m.addTeamScore(1, 1);
    expect(m.phase).toBe('ended');
    expect(m.winnerTeam).toBe(1);
  });

  it('lets people in only between rounds', () => {
    const m = playing();
    m.leave(3);
    expect(m.join(99)).toBeUndefined();
    m.nextRound(() => true);
    expect(m.join(99)?.alive).toBe(true);
    m.between = false;
    m.leave(99);
    expect(m.join(98)).toBeUndefined();
  });

  it('leaves out whoever is back in the lobby when a round starts', () => {
    const m = playing();
    m.nextRound((id) => id !== 4);
    expect(m.player(4)!.alive).toBe(false);
    expect(m.aliveCount()).toBe(9);
  });
});
