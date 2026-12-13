import { describe, expect, it } from 'vitest';
import { HILL_CATCHUP_RATE, HILL_RATE, hillRate, startHill, stepHill } from '../src/shared/hill';
import { Rng } from '../src/shared/rng';

describe('king of the haystack comeback', () => {
  it('scores double only for a team well behind', () => {
    expect(hillRate(0, [100, 90], 250)).toBe(HILL_RATE);
    expect(hillRate(1, [100, 50], 250)).toBe(HILL_CATCHUP_RATE);
    expect(hillRate(0, [100, 50], 250)).toBe(HILL_RATE);
  });

  it('the hill step uses the rate it is given', () => {
    const rng = new Rng(1);
    let s = startHill(rng, 4);
    let got = 0;
    for (let i = 0; i < 100; i++) {
      const step = stepHill(s, rng, 4, [1], 0.1, (t) => hillRate(t, [100, 0], 250));
      s = step.state;
      got += step.points;
    }
    expect(got).toBeGreaterThanOrEqual(19);
  });
});
