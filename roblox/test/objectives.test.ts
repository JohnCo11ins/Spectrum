import { describe, expect, it } from 'vitest';
import { Rng } from '../src/shared/rng';
import { FINAL_HOLD, OVERTIME_DPS_GROWTH, OVERTIME_SHRINK, outsideZone, planZone, startZone, stepZone } from '../src/shared/zone';
import {
  HILL_CONTESTED,
  HILL_EMPTY,
  HILL_ROTATE_SECONDS,
  hillHolder,
  startHill,
  stepHill,
} from '../src/shared/hill';
import {
  FLAG_RETURN_SECONDS,
  dropEggs,
  moveCarried,
  newEgg,
  stepEggs,
  touchEggs,
  REQUIRE_OWN_EGG,
} from '../src/shared/flag';

describe('twister zone', () => {
  it('plans nested, shrinking circles that differ by seed', () => {
    const half = 600;
    const s = planZone(7, half);
    let prev = { x: 0, z: 0, radius: half * 1.15 };
    for (const st of s) {
      expect(st.radius).toBeLessThan(prev.radius);
      const d = Math.hypot(st.x - prev.x, st.z - prev.z);
      expect(d + st.radius).toBeLessThanOrEqual(prev.radius + 1e-6);
      prev = st;
    }
    expect(planZone(8, half)[4]).not.toEqual(s[4]);
    expect(planZone(7, half)).toEqual(s);
  });

  it('waits, closes, and reaches each stage on schedule', () => {
    const half = 600;
    const s = planZone(3, half);
    let c = startZone(half, s);
    const r0 = c.radius;
    c = stepZone(c, s, s[0].wait - 1, half);
    expect(c.radius).toBe(r0);
    expect(c.closing).toBe(false);
    c = stepZone(c, s, 1 + s[0].shrink / 2, half);
    expect(c.closing).toBe(true);
    expect(c.radius).toBeLessThan(r0);
    expect(c.radius).toBeGreaterThan(s[0].radius);
    for (let i = 0; i < 2000 && c.stage < s.length; i++) c = stepZone(c, s, 0.5, half);
    expect(c.stage).toBe(s.length);
    expect(c.radius).toBeCloseTo(s[s.length - 1].radius);
    expect(outsideZone(c, c.x, c.z)).toBe(false);
    expect(outsideZone(c, c.x + c.radius + 1, c.z)).toBe(true);
  });

  it('holds the last circle a while, then closes it to nothing and hits harder', () => {
    const half = 600;
    const s = planZone(3, half);
    let c = startZone(half, s);
    for (let i = 0; i < 4000 && c.stage < s.length; i++) c = stepZone(c, s, 0.25, half);
    const last = s[s.length - 1];
    c = stepZone(c, s, FINAL_HOLD - 1, half);
    expect(c.radius).toBeCloseTo(last.radius);
    expect(c.dps).toBe(last.dps);
    c = stepZone(c, s, 11, half);
    expect(c.radius).toBeCloseTo(last.radius - OVERTIME_SHRINK * 10);
    expect(c.dps).toBeCloseTo(last.dps + OVERTIME_DPS_GROWTH * 10);
    for (let i = 0; i < 400; i++) c = stepZone(c, s, 0.5, half);
    expect(c.radius).toBe(0);
  });
});

describe('haystack hill', () => {
  it('only a lone team holds the hill', () => {
    expect(hillHolder([])).toBe(HILL_EMPTY);
    expect(hillHolder([1, 1])).toBe(1);
    expect(hillHolder([0, 1])).toBe(HILL_CONTESTED);
  });

  it('scores a point per second of sole occupancy and moves to a different site', () => {
    const rng = new Rng(5);
    let s = startHill(rng, 5);
    let points = 0;
    for (let i = 0; i < 100; i++) {
      const step = stepHill(s, rng, 5, [0], 0.1);
      points += step.points;
      s = step.state;
    }
    expect(points).toBe(9); // 10 s, minus float carry at most one
    const contested = stepHill(s, rng, 5, [0, 1], 5);
    expect(contested.points).toBe(0);
    const before = contested.state.active;
    const moved = stepHill(contested.state, rng, 5, [], HILL_ROTATE_SECONDS);
    expect(moved.moved).toBe(true);
    expect(moved.state.active).not.toBe(before);
    // It goes where it said it would, and picks somewhere new for the move after.
    expect(moved.state.active).toBe(contested.state.next);
    expect(moved.state.next).not.toBe(moved.state.active);
  });
});

describe('golden egg', () => {
  const eggs = () => [newEgg(0, -100, 0, 0), newEgg(1, 100, 0, 0)];

  it('take, carry home, capture', () => {
    const e = eggs();
    expect(touchEggs(e, 7, 0, 100, 0, 0)).toEqual([{ kind: 'taken', team: 1, player: 7 }]);
    moveCarried(e, 7, 0, 0, 0);
    expect(e[1].x).toBe(0);
    const ev = touchEggs(e, 7, 0, -100, 0, 0);
    expect(ev).toEqual([{ kind: 'captured', team: 1, player: 7, scoringTeam: 0 }]);
    expect(e[1].status).toBe('home');
    expect(e[1].x).toBe(100);
  });

  it('captures anywhere on your own stage, not only beside the egg', () => {
    const e = eggs();
    touchEggs(e, 7, 0, 100, 0, 0);
    // Nine studs from the egg across the stage, and a little below it: still scores.
    expect(touchEggs(e, 7, 0, -109, -2, 0)).toEqual([{ kind: 'captured', team: 1, player: 7, scoringTeam: 0 }]);
    // Off the stage does not.
    touchEggs(e, 7, 0, 100, 0, 0);
    expect(touchEggs(e, 7, 0, -112, 0, 0)).toEqual([]);
  });

  it('captures even while your own egg is away (REQUIRE_OWN_EGG off)', () => {
    const e = eggs();
    touchEggs(e, 7, 0, 100, 0, 0);
    touchEggs(e, 8, 1, -100, 0, 0);
    moveCarried(e, 8, 50, 0, 0);
    expect(REQUIRE_OWN_EGG).toBe(false);
    expect(touchEggs(e, 7, 0, -100, 0, 0)).toEqual([{ kind: 'captured', team: 1, player: 7, scoringTeam: 0 }]);
    // Your own egg stays with whoever has it.
    expect(e[0].status).toBe('carried');
  });

  it('drops on knockout; owners return it, thieves pick it back up, or it returns by itself', () => {
    const e = eggs();
    touchEggs(e, 7, 0, 100, 0, 0);
    moveCarried(e, 7, 30, 0, 0);
    expect(dropEggs(e, 7)).toEqual([{ kind: 'dropped', team: 1, player: 7 }]);
    expect(touchEggs(e, 9, 0, 30, 0, 0)[0].kind).toBe('taken');
    dropEggs(e, 9);
    expect(touchEggs(e, 3, 1, 30, 0, 0)).toEqual([{ kind: 'returned', team: 1, player: 3 }]);
    touchEggs(e, 7, 0, 100, 0, 0);
    dropEggs(e, 7);
    expect(stepEggs(e, FLAG_RETURN_SECONDS - 1)).toEqual([]);
    expect(stepEggs(e, 1.01)).toEqual([{ kind: 'returned', team: 1, player: -1 }]);
  });
});
