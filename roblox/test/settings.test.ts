import { describe, expect, it } from 'vitest';
import { cleanSettings, DEFAULT_KEYS, DEFAULT_SETTINGS, motionScale, rebind } from '../src/shared/settings';

describe('player settings', () => {
  it('falls back to defaults for missing or bad data', () => {
    expect(cleanSettings(undefined)).toEqual(DEFAULT_SETTINGS);
    expect(cleanSettings('nope')).toEqual(DEFAULT_SETTINGS);
    expect(cleanSettings({ motion: 'wild', sensitivity: 'fast', fov: NaN, quality: 'ultra', colorblind: 3 })).toEqual(DEFAULT_SETTINGS);
  });

  it('keeps good values and clamps out-of-range ones', () => {
    expect(cleanSettings({ motion: 'off', sensitivity: 9, invertY: true, fov: 200, quality: 'low', colorblind: 'tritanopia', effects: 'reduced' })).toMatchObject({
      motion: 'off', sensitivity: 3, invertY: true, fov: 90, quality: 'low', colorblind: 'tritanopia', effects: 'reduced',
    });
    expect(cleanSettings({ fov: 72.4, sensitivity: 0.01 })).toMatchObject({ fov: 72, sensitivity: 0.2 });
  });

  it('keeps sound levels between silent and full, in tenths', () => {
    expect(cleanSettings({ effectsVolume: 1.7, interfaceVolume: -2, ambienceVolume: 0.44 })).toMatchObject({
      effectsVolume: 1, interfaceVolume: 0, ambienceVolume: 0.4,
    });
    expect(cleanSettings({ effectsVolume: NaN, ambienceVolume: 'loud' })).toMatchObject({ effectsVolume: 1, ambienceVolume: 0.8 });
  });

  it('keeps key bindings sane', () => {
    expect(cleanSettings({ keys: { jet: 'F', reload: 'Escape' } }).keys).toMatchObject({ jet: 'F', reload: 'R' });
    // Two actions on one key in a bad save go back to their defaults.
    const both = cleanSettings({ keys: { jet: 'E', slide: 'E' } }).keys;
    expect(both.jet).not.toBe(both.slide);
  });

  it('swaps keys when rebinding onto one already in use', () => {
    const k = rebind(DEFAULT_KEYS, 'jet', 'R');
    expect(k.jet).toBe('R');
    expect(k.reload).toBe('Space');
    expect(rebind(DEFAULT_KEYS, 'jet', 'Tab')).toEqual(DEFAULT_KEYS);
  });

  it('scales motion effects down to nothing', () => {
    expect(motionScale('full')).toBe(1);
    expect(motionScale('reduced')).toBeLessThan(1);
    expect(motionScale('off')).toBe(0);
  });
});
