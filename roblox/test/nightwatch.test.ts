import { FENCE_R } from '../src/shared/mountain';
import { describe, expect, it } from 'vitest';
import { FENCE_SECTIONS, fenceSection } from '../src/shared/mountain';
import { TOP_Y, planMountain } from '../src/shared/mountain';
import { heightAt } from '../src/shared/mapgen';
import { sideCall, sideList, sideOf, signAt, signSpots, trailMouth, searchSpot } from '../src/shared/nightwatch';
import { FLARES_PER_WAVE, FLARE_SPEED, FlareBag, fenceAlerts, flareVelocity, groanGap, radioLine, RADIO } from '../src/shared/nightwatch';

const whole = '3'.repeat(FENCE_SECTIONS);
const at = (i: number, n: number): [number, number][] => {
  const s = fenceSection(i);
  const out: [number, number][] = [];
  for (let k = 0; k < n; k++) out.push([s.x * 1.05, s.z * 1.05]);
  return out;
};

describe('flares', () => {
  it('gives each player a few a wave, then tops them up', () => {
    const bag = new FlareBag();
    for (let i = 0; i < FLARES_PER_WAVE; i++) expect(bag.take(1)).toBe(true);
    expect(bag.take(1)).toBe(false);
    expect(bag.left(2)).toBe(FLARES_PER_WAVE);
    bag.refill();
    expect(bag.left(1)).toBe(FLARES_PER_WAVE);
  });

  it('always lobs up and outward, at full speed', () => {
    for (const look of [[1, 0, 0], [0, -1, 0], [0, 1, 0], [0.6, -0.8, 0], [0, 0.2, -0.98]]) {
      const [x, y, z] = flareVelocity(look[0], look[1], look[2]);
      expect(y).toBeGreaterThan(0);
      expect(Math.hypot(x, z)).toBeGreaterThan(FLARE_SPEED * 0.45);
      expect(Math.hypot(x, y, z)).toBeCloseTo(FLARE_SPEED, 3);
    }
  });
});

describe('fence arrows', () => {
  it('ignores a whole section with only a couple at it', () => {
    expect(fenceAlerts(at(4, 2), whole)).toEqual([]);
  });

  it('puts a down section first, then a torn one, then the biggest crowd', () => {
    const looks = whole.split('');
    looks[2] = '0';
    looks[9] = '1';
    const list = fenceAlerts([...at(15, 12), ...at(9, 1), ...at(2, 1)], looks.join(''));
    expect(list.map((a) => a.section)).toEqual([2, 9, 15]);
    expect(list[2].count).toBe(12);
  });

  it('shows at most three', () => {
    const many = [0, 4, 8, 12, 16].flatMap((i) => at(i, 3 + i));
    expect(fenceAlerts(many, whole).length).toBe(3);
  });
});

describe('groans and radio', () => {
  it('groans more often as the crowd grows', () => {
    expect(groanGap(0)).toBe(Infinity);
    expect(groanGap(10)).toBeGreaterThan(groanGap(100));
    expect(groanGap(500)).toBeGreaterThanOrEqual(0.35);
  });

  it('takes turns through the lines', () => {
    expect(radioLine('waveHeld', 0)).not.toBe(radioLine('waveHeld', 1));
    expect(radioLine('waveHeld', RADIO.waveHeld.length)).toBe(radioLine('waveHeld', 0));
  });
});

describe('signs of the next wave', () => {
  it('come one at a time, in order', () => {
    expect([8, 5.9, 4.3, 2.9, 0].map(signAt)).toEqual(['none', 'hush', 'birds', 'side', 'side']);
  });

  it('name sides as the compass does, each once', () => {
    expect([sideOf(0, -9), sideOf(9, 0), sideOf(0, 9), sideOf(-9, 0), sideOf(-9, -9), sideOf(-1, -9)]).toEqual(['north', 'east', 'south', 'west', 'north-west', 'north']);
    expect(sideList(['north', 'east', 'south'])).toBe('north, east and south');
    expect(sideList(['north', 'north'])).toBe('north');
    expect(sideCall(['north'])).toContain('to the north');
    expect(sideCall(['north', 'east', 'south', 'west'])).toBe(RADIO.lastWave[0]);
  });

  it('light eyes on every trail, on its own side, up where they show', () => {
    for (const seed of [1, 3, 42, 77, 501, 1234]) {
      const plan = planMountain(seed);
      plan.mountain!.trails.forEach((path, i) => {
        const spots = signSpots(plan, i);
        expect(spots.length, `seed ${seed} trail ${i}`).toBeGreaterThan(2);
        const mouth = trailMouth(plan, i)!;
        expect(Math.min(...path.map((q) => Math.hypot(q.x - mouth.x, q.z - mouth.z)))).toBe(0);
        for (const s of spots) {
          // Over the hilltop's grass and sandbags, and within an eighth of a turn or so of the side named.
          expect(s.y).toBeGreaterThan(TOP_Y + 8);
          expect(s.y).toBeGreaterThan(heightAt(plan, s.x, s.z) + 3);
          expect(Math.hypot(mouth.x - s.x, mouth.z - s.z)).toBeLessThan(95);
        }
      });
    }
  });
});

describe("the chopper's searchlight", () => {
  it('sweeps the hilltop slowly, then rests on the pad as it lands', () => {
    let far = 0;
    for (let left = 45; left > 0; left -= 0.1) {
      const a = searchSpot(left);
      const b = searchSpot(left - 0.1);
      far = Math.max(far, Math.hypot(a.x, a.z));
      expect(Math.hypot(a.x, a.z)).toBeLessThan(FENCE_R + 25);
      // Never quick enough to flicker.
      expect(Math.hypot(a.x - b.x, a.z - b.z) / 0.1).toBeLessThan(45);
    }
    expect(far).toBeGreaterThan(60);
    expect(Math.hypot(searchSpot(2).x, searchSpot(2).z)).toBe(0);
  });
});
