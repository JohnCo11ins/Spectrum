import { describe, expect, it } from 'vitest';
import { ATTACK, CLAMBER, DEATH, POSE_SIZE, WALK, blendInto, newPose, sample } from '../src/shared/rotterclips';

describe('Rotter clips', () => {
  for (const [name, clip] of [['walk', WALK], ['attack', ATTACK], ['clamber', CLAMBER], ['death', DEATH]] as const) {
    it(`${name}: every key is a full pose of sane angles`, () => {
      expect(clip.keys.length).toBeGreaterThan(2);
      for (const k of clip.keys) {
        expect(k.length).toBe(POSE_SIZE);
        for (const v of k) expect(Math.abs(v)).toBeLessThan(2.5);
      }
    });
  }

  it('a looping clip comes back round to where it started', () => {
    const a = sample(WALK, 0, newPose());
    const b = sample(WALK, 1, newPose());
    const c = sample(WALK, 0.9999, newPose());
    for (let i = 0; i < POSE_SIZE; i++) {
      expect(b[i]).toBeCloseTo(a[i], 6);
      expect(c[i]).toBeCloseTo(a[i], 2);
    }
  });

  it('death plays once and holds its last pose', () => {
    const end = sample(DEATH, 1, newPose());
    const past = sample(DEATH, 3, newPose());
    expect(past).toEqual(end);
    expect(end[1]).toBeGreaterThan(1.2); // lying back
  });

  it('blending goes from one pose to the other', () => {
    const a = newPose();
    const b = sample(ATTACK, 0.2, newPose());
    blendInto(a, b, 1);
    expect(a).toEqual(b);
    const z = newPose();
    blendInto(z, b, 0);
    expect(z).toEqual(newPose());
  });
});
