import { describe, expect, it } from 'vitest';
import { cleanSettings, DEFAULT_SETTINGS, motionScale } from '../src/shared/settings';

describe('player settings', () => {
  it('falls back to defaults for missing or bad data', () => {
    expect(cleanSettings(undefined)).toEqual(DEFAULT_SETTINGS);
    expect(cleanSettings('nope')).toEqual(DEFAULT_SETTINGS);
    expect(cleanSettings({ motion: 'wild', sensitivity: 'fast', fov: NaN })).toEqual(DEFAULT_SETTINGS);
  });

  it('keeps good values and clamps out-of-range ones', () => {
    expect(cleanSettings({ motion: 'off', sensitivity: 9, invertY: true, fov: 200 })).toEqual({
      motion: 'off', sensitivity: 3, invertY: true, fov: 90,
    });
    expect(cleanSettings({ fov: 72.4, sensitivity: 0.01 })).toMatchObject({ fov: 72, sensitivity: 0.2 });
  });

  it('scales motion effects down to nothing', () => {
    expect(motionScale('full')).toBe(1);
    expect(motionScale('reduced')).toBeLessThan(1);
    expect(motionScale('off')).toBe(0);
  });
});
