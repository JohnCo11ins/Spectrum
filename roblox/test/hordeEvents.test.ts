import { describe, expect, it } from 'vitest';
import { heightAt } from '../src/shared/mapgen';
import { FENCE_R, KILL_ZONE_R, TOP_Y, fenceSection, planMountain, sectionAt } from '../src/shared/mountain';
import { FENCE_HP, Horde, HordeRun, MEND_QUIET, MEND_SECONDS, waveOrder, WAVES } from '../src/shared/horde';
import { CALL_EVERY, NIGHT_AT, NIGHT_KINDS, NIGHT_LATEST, NIGHT_SECONDS, NIGHT_WARN, NightRun, callSize, dropSpot, honkerSpot, nightCall, nightEase, nightGoal, nightWords, planNight, weakBrutes, weakHealth, weakSection, type NightKind, type NightMove } from '../src/shared/hordeEvents';
import { goalNow } from '../src/shared/goal';

function stream(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
}
const plan = planMountain(1234);
const trails = plan.mountain!.trails;
const horde = (seed = 5) => new Horde(trails, (x, z) => heightAt(plan, x, z), stream(seed));

describe('which event and when', () => {
  it('has one in wave 2 or 3 and a different one in wave 4', () => {
    const seen = new Set<string>();
    const rand = stream(7);
    for (let i = 0; i < 300; i++) {
      const p = planNight(rand);
      expect([...p.keys()].length).toBe(2);
      const first = p.get(2) ?? p.get(3)!;
      expect(first).toBeDefined();
      expect(p.get(4)).toBeDefined();
      expect(p.get(4)).not.toBe(first);
      // Brutes are met in wave 3 first.
      expect(p.get(2)).not.toBe('weak');
      for (const [w, k] of p) seen.add(`${w}${k}`);
    }
    for (const k of NIGHT_KINDS) for (const w of k === 'weak' ? [3, 4] : [2, 3, 4]) expect(seen.has(`${w}${k}`)).toBe(true);
  });

  const run = (kind: NightKind, opts: { busyTill?: number; waveEnds?: number } = {}): [number, NightMove][] => {
    const n = new NightRun(planNight(stream(1), kind));
    const out: [number, NightMove][] = [];
    for (let t = 0; t < 120; t += 0.1) {
      const move = n.step(0.1, t < (opts.waveEnds ?? 100) ? 'wave' : 'break', 2, t < (opts.busyTill ?? 0));
      if (move) out.push([t, move]);
    }
    return out;
  };

  it('warns first, starts, then ends', () => {
    for (const kind of NIGHT_KINDS) {
      const moves = run(kind);
      expect(moves.map((m) => m[1])).toEqual(['warn', 'start', 'end']);
      expect(moves[0][0]).toBeCloseTo(NIGHT_AT, 0);
      expect(moves[1][0] - moves[0][0]).toBeCloseTo(NIGHT_WARN, 0);
      expect(moves[2][0] - moves[1][0]).toBeCloseTo(NIGHT_SECONDS[kind], 0);
    }
  });

  it('waits for a team in trouble, then leaves it out', () => {
    expect(run('power', { busyTill: 20 })[0][0]).toBeCloseTo(20, 0);
    expect(run('power', { busyTill: NIGHT_LATEST + 1 })).toEqual([]);
  });

  it('stops with the wave, except for supplies still on the ground', () => {
    expect(run('power', { waveEnds: 25 })[2][0]).toBeCloseTo(25, 0);
    expect(run('drop', { waveEnds: 25 })[2][0]).toBeGreaterThan(40);
  });
});

describe('where', () => {
  it('drops supplies outside the fence, away from the trails in use, on clear ground', () => {
    for (let s = 1; s < 25; s++) {
      const p = planMountain(s * 31);
      const at = dropSpot(p, [0, 1], stream(s));
      const r = math.sqrt(at.x ** 2 + at.z ** 2);
      expect(r).toBeGreaterThan(FENCE_R + 15);
      expect(r).toBeLessThan(KILL_ZONE_R);
      for (const q of p.props) expect(math.sqrt((q.x - at.x) ** 2 + (q.z - at.z) ** 2)).toBeGreaterThan(8.9);
    }
  });

  it('puts the Honker up in the trees on a side the wave is not using', () => {
    for (let s = 1; s < 25; s++) {
      const p = planMountain(s * 31);
      const at = honkerSpot(p, [0, 2, 3], stream(s))!;
      expect(at.trail).toBe(1);
      expect(at.y).toBeGreaterThan(TOP_Y + 8);
      expect(honkerSpot(p, [0, 1, 2, 3], stream(s))).toBeDefined();
    }
  });

  it('picks the section at the top of the trail, or a neighbour if that has fallen', () => {
    const fence = horde().fence;
    const i = weakSection(plan, 2, fence);
    const top = trails[2][trails[2].length - 1];
    expect(i).toBe(sectionAt(math.atan2(top.z, top.x)));
    fence[i] = 0;
    const j = weakSection(plan, 2, fence);
    expect([1, 19]).toContain(math.abs(i - j));
    expect(weakSection(plan, 2, fence.map(() => 0))).toBe(-1);
  });
});

describe('the weak spot', () => {
  it('sends the Brutes to that section in time', () => {
    const h = horde();
    const i = weakSection(plan, 1, h.fence);
    const goal = (i + 1) % 20;
    for (let k = 0; k < weakBrutes(1); k++) h.spawn(1, 'brute', weakHealth(1), 1.55)!.goal = goal;
    const sent = [...h.rotters.values()];
    expect(sent[0].speed).toBeGreaterThan(8);
    let hit = -1;
    let fell = -1;
    for (let t = 0; t < 60 && fell < 0; t += 0.1) {
      for (const e of h.step(0.1, [{ id: 1, x: 0, y: TOP_Y, z: 0 }])) if (e.kind === 'fenceDown') {
        fell = t;
        expect(e.section).toBe(goal);
      }
      if (hit < 0 && h.fence[goal] < FENCE_HP) hit = t;
    }
    // At the usual pace once there.
    for (const r of sent) expect(r.speed).toBeLessThanOrEqual(6.5);
    expect(hit).toBeGreaterThan(15);
    expect(fell).toBeGreaterThan(hit + 5);
    // Before the event times out.
    expect(fell).toBeLessThan(NIGHT_WARN + NIGHT_SECONDS.weak);
  });
  it('is kinder to someone alone', () => {
    expect(weakHealth(1)).toBe(0.35);
    expect(weakHealth(3)).toBeCloseTo(0.75);
    expect(weakHealth(5)).toBe(1);
    expect(weakHealth(6)).toBe(1);
    expect(weakBrutes(6)).toBe(3);
  });
});

describe('the Honker in the trees', () => {
  it('stays put, calls on time, and stops once shot', () => {
    const h = horde();
    const at = honkerSpot(plan, [0], stream(3))!;
    const r = h.spawnPerched(at.trail, at.x, at.y, at.z)!;
    const calls: number[] = [];
    for (let t = 0; t < 20; t += 0.1) for (const e of h.step(0.1, [{ id: 1, x: 0, y: TOP_Y, z: 0 }])) {
      expect(e.kind).toBe('call');
      calls.push(t);
    }
    expect(calls.length).toBe(4);
    expect(calls[1] - calls[0]).toBeCloseTo(CALL_EVERY, 0);
    expect([r.x, r.z]).toEqual([at.x, at.z]);
    expect(r.y).toBeCloseTo(at.y, 3);
    h.damage(r.id, 50);
    for (let t = 0; t < 20; t += 0.1) expect(h.step(0.1, []).length).toBe(0);
  });
  it('brings more for a bigger team', () => {
    expect(callSize(1)).toBe(2);
    expect(callSize(6)).toBe(4);
  });
});

describe('making room in the wave', () => {
  it('takes only Shamblers out', () => {
    const count = (ease: number) => {
      const run = new HordeRun(4, stream(11));
      const kinds: string[] = [];
      let eased = false;
      for (let t = 0; t < 200 && run.wave < 2; t += 0.1) {
        for (const o of run.step(0.1, 0)) if (run.wave === 1) kinds.push(o.kind);
        if (run.phase === 'wave' && !eased) {
          eased = true;
          run.ease(ease);
        }
      }
      return kinds;
    };
    const all = count(0);
    const less = count(5);
    expect(all.length).toBe(WAVES[0].count);
    expect(less.length).toBe(WAVES[0].count - 5);
    expect(less.filter((k) => k !== 'shambler').length).toBe(all.filter((k) => k !== 'shambler').length);
    expect(count(500).filter((k) => k === 'shambler').length).toBeLessThan(3);
    expect(waveOrder(WAVES[0], stream(2)).length).toBe(WAVES[0].count);
    expect(nightEase('weak', 6)).toBeGreaterThan(nightEase('weak', 1));
  });
});

describe('mending the fence', () => {
  const s = fenceSection(4);
  const by = (r: number, up = 0) => [{ id: 9, x: math.cos(s.angle) * r, y: TOP_Y + up, z: math.sin(s.angle) * r }];
  const stand = (left: number, r: number, seconds: number, up = 0) => {
    const h = horde();
    h.fence[4] = left;
    for (let t = 0; t < seconds; t += 0.1) h.step(0.1, by(r, up));
    return h;
  };
  it('makes a damaged section whole in about six seconds', () => {
    expect(stand(10, FENCE_R - 4, MEND_SECONDS / 2).fence[4]).toBeLessThan(FENCE_HP * 0.6);
    expect(stand(10, FENCE_R - 4, MEND_SECONDS + 0.5).fence[4]).toBe(FENCE_HP);
    expect(stand(10, FENCE_R - 4, 1).mending.get(9)).toBeGreaterThan(0.1);
  });
  it('leaves a fallen one down, and needs you beside it on the ground', () => {
    expect(stand(0, FENCE_R - 4, 20).fence[4]).toBe(0);
    expect(stand(300, FENCE_R - 20, 5).fence[4]).toBe(300);
    expect(stand(300, FENCE_R - 4, 5, 12).fence[4]).toBe(300);
  });
  it('waits until nothing is clawing at it', () => {
    const h = horde();
    h.fence[4] = 600;
    const r = h.spawn(0, 'shambler')!;
    r.state = 'fence';
    r.section = 4;
    r.x = math.cos(s.angle) * (FENCE_R + 2.4);
    r.z = math.sin(s.angle) * (FENCE_R + 2.4);
    for (let t = 0; t < 3; t += 0.1) h.step(0.1, by(FENCE_R - 6));
    expect(h.fence[4]).toBeLessThan(600);
    const low = h.fence[4];
    h.rotters.clear();
    for (let t = 0; t < MEND_QUIET - 0.3; t += 0.1) h.step(0.1, by(FENCE_R - 6));
    expect(h.fence[4]).toBe(low);
    for (let t = 0; t < 2; t += 0.1) h.step(0.1, by(FENCE_R - 6));
    expect(h.fence[4]).toBeGreaterThan(low);
  });
});

describe('the words', () => {
  it('name the side, and fit', () => {
    for (const k of NIGHT_KINDS) {
      expect(nightWords(k, 'south-east').length).toBeLessThan(28);
      expect(nightCall(k, 'south-east').length).toBeLessThan(80);
      expect(nightGoal(k, 'south-east').length).toBeLessThan(50);
    }
    expect(nightWords('weak', 'north')).toBe('BRUTES: NORTH FENCE');
  });
  it('come after the beacon failing, before the usual job', () => {
    const f = { objective: 'extract', teams: 0, overtime: false, myTeam: -1, mine: 0, limit: 0, holder: -1, moveIn: 99, ownEgg: 'home', carrying: false, needOwnEgg: false, outside: false, closing: false, rescue: 'wave', beacon: 0.9 } as const;
    expect(goalNow({ ...f, night: 'X' })).toEqual(['X', true]);
    expect(goalNow({ ...f, night: 'X', beacon: 0.2 })[0]).toContain('failing');
    expect(goalNow({ ...f, mending: 0.62 })[0]).toBe('Mending the fence: 60%');
    expect(goalNow({ ...f, rescue: 'break', damaged: true })[0]).toContain('mend');
    expect(goalNow({ ...f, damaged: true })[0]).toContain('Guard the beacon');
  });
});
