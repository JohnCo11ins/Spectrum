import { describe, expect, it } from 'vitest';
import { Rng, dmath, fnv1a, hash3 } from '../src/index.js';

describe('Rng', () => {
  it('is deterministic for a seed', () => {
    const a = new Rng(42);
    const b = new Rng(42);
    for (let i = 0; i < 1000; i++) expect(a.nextU32()).toBe(b.nextU32());
  });
  it('produces floats in [0,1) with a sane mean', () => {
    const r = new Rng(7);
    let sum = 0;
    for (let i = 0; i < 10000; i++) {
      const v = r.next();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
      sum += v;
    }
    expect(sum / 10000).toBeCloseTo(0.5, 1);
  });
  it('hash3 is stable (golden values guard against accidental changes)', () => {
    expect(hash3(0, 0, 0)).toBe(hash3(0, 0, 0));
    expect(hash3(1, 2, 3)).not.toBe(hash3(3, 2, 1));
    expect([hash3(1, 2, 3), hash3(-5, 9, 1337)]).toMatchSnapshot();
  });
});

describe('deterministic trig', () => {
  it('sin/cos match Math within 1e-10 over many turns', () => {
    for (let a = -20; a <= 20; a += 0.0137) {
      expect(Math.abs(dmath.sin(a) - Math.sin(a))).toBeLessThan(1e-10);
      expect(Math.abs(dmath.cos(a) - Math.cos(a))).toBeLessThan(1e-10);
    }
  });
  it('atan2 matches Math within 1e-9 in all quadrants', () => {
    for (let y = -3; y <= 3; y += 0.173) {
      for (let x = -3; x <= 3; x += 0.191) {
        expect(Math.abs(dmath.atan2(y, x) - Math.atan2(y, x))).toBeLessThan(1e-9);
      }
    }
    expect(dmath.atan2(0, 0)).toBe(0);
    expect(dmath.atan2(1, 0)).toBeCloseTo(Math.PI / 2, 12);
  });
  it('acos matches Math within 1e-8', () => {
    for (let x = -1; x <= 1; x += 0.01) {
      expect(Math.abs(dmath.acos(x) - Math.acos(x))).toBeLessThan(1e-8);
    }
  });
  it('wrapAngle keeps angles in [-PI, PI]', () => {
    for (let a = -50; a < 50; a += 0.7) {
      const w = dmath.wrapAngle(a);
      expect(w).toBeGreaterThanOrEqual(-Math.PI - 1e-12);
      expect(w).toBeLessThanOrEqual(Math.PI + 1e-12);
      expect(Math.sin(w)).toBeCloseTo(Math.sin(a), 9);
    }
  });
});

describe('checksum', () => {
  it('fnv1a matches the reference value for "a"', () => {
    expect(fnv1a(new TextEncoder().encode('a'))).toBe(0xe40c292c);
  });
});
