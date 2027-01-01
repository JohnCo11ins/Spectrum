import { describe, expect, it } from 'vitest';
import { ROLL_CARRY, ROLL_SECONDS, ROLL_SLACK, ROLL_WAIT, canRoll, rollReach, rollSpeed } from '../src/shared/roll';

describe('the roll', () => {
  it('covers about sixteen studs, slowing to a run, and about half that with the egg', () => {
    expect(rollReach()).toBeGreaterThan(15);
    expect(rollReach()).toBeLessThan(18.5);
    expect(rollReach(true) / rollReach()).toBeCloseTo(ROLL_CARRY);
    let last = Infinity;
    for (let t = 0; t < ROLL_SECONDS; t += 0.05) {
      expect(rollSpeed(t)!).toBeLessThanOrEqual(last);
      last = rollSpeed(t)!;
    }
  });
  it('is over after its moment', () => {
    expect(rollSpeed(ROLL_SECONDS)).toBeUndefined();
    expect(rollSpeed(-0.1)).toBeUndefined();
  });
  it('comes back after the wait, with a little grace on the server', () => {
    expect(canRoll(0, undefined)).toBe(true);
    expect(canRoll(ROLL_WAIT - 0.1, 0)).toBe(false);
    expect(canRoll(ROLL_WAIT - 0.1, 0, ROLL_SLACK)).toBe(true);
    expect(canRoll(ROLL_WAIT, 0)).toBe(true);
  });
  it('is no faster way round than running: under a tenth over a whole minute', () => {
    const run = 19.5 * 60;
    const gain = (60 / ROLL_WAIT) * (rollReach() - 19.5 * ROLL_SECONDS);
    expect(gain / run).toBeLessThan(0.1);
  });
});
