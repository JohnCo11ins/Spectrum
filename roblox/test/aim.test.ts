import { describe, expect, it } from 'vitest';
import { aiEase, arcDirection, EASE_MAX, EASE_MIN, interceptTime, leadPoint } from '../src/shared/aim';

describe('AI aiming', () => {
  it('meets a target running across the line of fire', () => {
    const from = { x: 0, y: 0, z: 0 };
    const to = { x: 0, y: 0, z: 100 };
    const vel = { x: 20, y: 0, z: 0 };
    const t = interceptTime(from, to, vel, 200)!;
    // Where the target will be then is exactly speed * t away.
    const at = { x: to.x + vel.x * t, y: 0, z: to.z };
    expect(Math.hypot(at.x, at.y, at.z)).toBeCloseTo(200 * t, 4);
    const half = leadPoint(from, to, vel, 200, 0.5);
    expect(half.x).toBeCloseTo(vel.x * t * 0.5, 4);
  });

  it('aims straight at a target it can never catch', () => {
    expect(interceptTime({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 10 }, { x: 0, y: 0, z: 50 }, 20)).toBeUndefined();
    expect(leadPoint({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 10 }, { x: 0, y: 0, z: 50 }, 20, 1)).toEqual({ x: 0, y: 0, z: 10 });
  });

  it('lobs a shot that lands on the target', () => {
    const g = 196.2 * 0.8;
    const speed = 105;
    const to = { x: 50, y: -5, z: 20 };
    const d = arcDirection({ x: 0, y: 0, z: 0 }, to, speed, g)!;
    expect(Math.hypot(d.x, d.y, d.z)).toBeCloseTo(1, 6);
    // Fly it: when it has covered the flat distance, it is at the target's height.
    const flat = Math.hypot(to.x, to.z);
    const t = flat / (speed * Math.hypot(d.x, d.z));
    const y = speed * d.y * t - 0.5 * g * t * t;
    expect(y).toBeCloseTo(to.y, 3);
    expect(arcDirection({ x: 0, y: 0, z: 0 }, { x: 5000, y: 0, z: 0 }, speed, g)).toBeUndefined();
  });
});

describe('AI difficulty that follows the players', () => {
  it('stays put early, eases off when people lose, and sharpens when they win easily', () => {
    expect(aiEase(1, 3)).toBe(1);
    expect(aiEase(5, 5)).toBeCloseTo(1);
    expect(aiEase(2, 10)).toBeLessThan(1);
    expect(aiEase(0, 40)).toBe(EASE_MIN);
    expect(aiEase(12, 3)).toBeGreaterThan(1);
    expect(aiEase(40, 0)).toBe(EASE_MAX);
  });
});
