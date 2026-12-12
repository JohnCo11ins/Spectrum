import { describe, expect, it } from 'vitest';
import { arcDirection, interceptTime, leadPoint } from '../src/shared/aim';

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
