import { describe, expect, it } from 'vitest';
import { ANIMALS, ANIMAL_IDS } from '../src/shared/animals';
import { RECOVER_DELAY, recoverAmount } from '../src/shared/recovery';

describe('health recovery', () => {
  it('waits out the delay after combat', () => {
    expect(recoverAmount(100, RECOVER_DELAY - 0.1, 1)).toBe(0);
    expect(recoverAmount(100, RECOVER_DELAY, 1)).toBeGreaterThan(0);
  });

  it('heals every animal from nearly out to full in roughly 10 to 14 seconds of quiet', () => {
    for (const id of ANIMAL_IDS) {
      const max = ANIMALS[id].health;
      let hp = 1;
      let t = RECOVER_DELAY;
      const dt = 1 / 30;
      while (hp < max && t < 60) {
        hp += recoverAmount(max, t, dt);
        t += dt;
      }
      const took = t - RECOVER_DELAY;
      expect(took).toBeGreaterThan(10);
      expect(took).toBeLessThan(14);
    }
  });
});
