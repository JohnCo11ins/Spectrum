import { describe, expect, it } from 'vitest';
import { FENCE_SECTIONS, fenceSection } from '../src/shared/mountain';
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
    expect(radioLine('wave', 0)).not.toBe(radioLine('wave', 1));
    expect(radioLine('wave', RADIO.wave.length)).toBe(radioLine('wave', 0));
  });
});
