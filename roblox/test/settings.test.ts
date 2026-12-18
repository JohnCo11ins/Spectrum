import { describe, expect, it } from 'vitest';
import { cleanSettings, DEFAULT_KEYS, DEFAULT_PAD, DEFAULT_SETTINGS, motionScale, rebind, rebindPad } from '../src/shared/settings';

describe('player settings', () => {
  it('falls back to defaults for missing or bad data', () => {
    expect(cleanSettings(undefined)).toEqual(DEFAULT_SETTINGS);
    expect(cleanSettings('nope')).toEqual(DEFAULT_SETTINGS);
    expect(cleanSettings({ motion: 'wild', sensitivity: 'fast', fov: NaN, quality: 'ultra', colorblind: 3 })).toEqual(DEFAULT_SETTINGS);
  });

  it('keeps good values and clamps out-of-range ones', () => {
    expect(cleanSettings({ motion: 'off', sensitivity: 9, invertY: true, fov: 200, quality: 'low', colorblind: 'tritanopia', effects: 'reduced' })).toMatchObject({
      motion: 'off', sensitivity: 3, invertY: true, fov: 110, quality: 'low', colorblind: 'tritanopia', effects: 'reduced',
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

  it('keeps the new control options in range (launch phase 3)', () => {
    expect(cleanSettings({ aimSensitivity: 9, jetToggle: true, autoFire: 'yes', vibration: false })).toMatchObject({
      aimSensitivity: 1.5, jetToggle: true, autoFire: true, vibration: false,
    });
    expect(cleanSettings({ aimSensitivity: 0.04 }).aimSensitivity).toBe(0.2);
  });

  it('keeps controller buttons sane and swaps on rebinding', () => {
    expect(cleanSettings({ pad: { jet: 'ButtonR2', reload: 'DPadLeft' } }).pad).toMatchObject({ jet: 'ButtonA', reload: 'DPadLeft' });
    // A save from before ping existed, with DPadLeft on reload: ping moves to a free button.
    const older = cleanSettings({ pad: { reload: 'DPadLeft' } }).pad;
    expect(older.ping).not.toBe('DPadLeft');
    // Every button held by one action at most (Locker and Photo start with none).
    const held = Object.values(older).filter((v) => v !== '');
    expect(new Set(held).size).toBe(held.length);
    const keys = cleanSettings({ keys: { reload: 'Z' } }).keys;
    expect(keys.reload).toBe('Z');
    expect(keys.ping).not.toBe('Z');
    const both = cleanSettings({ pad: { jet: 'ButtonX', reload: 'ButtonX' } }).pad;
    expect(both.jet).not.toBe(both.reload);
    const swapped = rebindPad({ ...DEFAULT_PAD }, 'jet', 'ButtonX');
    expect(swapped).toMatchObject({ jet: 'ButtonX', reload: 'ButtonA' });
    // The fire trigger can't be taken.
    expect(rebindPad({ ...DEFAULT_PAD }, 'jet', 'ButtonR2')).toEqual(DEFAULT_PAD);
  });

  it('keeps moved touch buttons on screen and in size', () => {
    const t = cleanSettings({ touch: { fire: { x: 2, y: -1, size: 9 }, jet: { x: 'a', y: 0.5, size: 1 }, bogus: { x: 0.5, y: 0.5, size: 1 } } }).touch;
    expect(t.fire).toEqual({ x: 1, y: 0, size: 1.6 });
    expect(t.jet).toBeUndefined();
    expect((t as Record<string, unknown>).bogus).toBeUndefined();
  });

  it('keeps the gameplay choices to known values', () => {
    expect(cleanSettings(undefined)).toMatchObject({ damageNumbers: true, killFeed: 'all' });
    expect(cleanSettings({ damageNumbers: false, killFeed: 'mine' })).toMatchObject({ damageNumbers: false, killFeed: 'mine' });
    expect(cleanSettings({ damageNumbers: 'no', killFeed: 'nobody' })).toMatchObject({ damageNumbers: true, killFeed: 'all' });
  });

  it('has the phase 9 controls, with safe values (UX audit C2 to C23)', () => {
    const d = cleanSettings(undefined);
    expect(d).toMatchObject({ aimAssist: 'normal', stickCurve: 'standard', aimToggle: false, slideToggle: false, captions: false, crossColor: 'white', crossShape: 'standard', comfortDone: false, killFeed: 'all' });
    expect(d.pad.slide).toBe('ButtonL1');
    expect(d.pad.ability).toBe('ButtonR1');
    expect(d.pad.settings).toBe('DPadRight');
    expect(cleanSettings({ aimAssist: 'max', deadzone: 2, crossSize: 0, crossColor: 'black', killFeed: 'off', fov: 108, alertVolume: 0.34 })).toMatchObject({
      aimAssist: 'normal', deadzone: 0.35, crossSize: 0.6, crossColor: 'white', killFeed: 'off', fov: 108, alertVolume: 0.3,
    });
    // An old save with slide on the left trigger (now aim) goes back to the bumper.
    expect(cleanSettings({ pad: { slide: 'ButtonL2' } }).pad.slide).toBe('ButtonL1');
    // A save that already used the right bumper: Settings takes a free button instead.
    const busy = cleanSettings({ pad: { reload: 'ButtonR1' } }).pad;
    expect(busy.settings).not.toBe('ButtonR1');
  });
});
