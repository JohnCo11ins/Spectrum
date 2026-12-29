import { describe, expect, it } from 'vitest';
import { assistFade, edgeAngle, nearestHeight } from '../src/shared/camerafeel';
import { BIND_ACTIONS, bindKey, cleanSettings, DEFAULT_KEYS, DEFAULT_PAD, DEFAULT_SETTINGS, keyClash, motionScale, NO_KEYS, PAD_ACTIONS, PAD_BUTTONS, PAD_LAYOUTS, padButton, padLayoutOf, rebind, rebindPad } from '../src/shared/settings';

describe('player settings', () => {
  it('falls back to defaults for missing or bad data', () => {
    expect(cleanSettings(undefined)).toEqual(DEFAULT_SETTINGS);
    expect(cleanSettings('nope')).toEqual(DEFAULT_SETTINGS);
    expect(cleanSettings({ motion: 'wild', sensitivity: 'fast', fov: NaN, quality: 'ultra', colorblind: 3 })).toEqual(DEFAULT_SETTINGS);
  });

  it('keeps good values and clamps out-of-range ones', () => {
    expect(cleanSettings({ motion: 'off', sensitivity: 9, invertY: true, fov: 200, quality: 'low', colorblind: 'tritanopia', effects: 'reduced' })).toMatchObject({
      shake: 'off', tilt: 'off', speedFx: 'off', sensitivity: 3, invertY: true, fov: 110, quality: 'low', colorblind: 'tritanopia', effects: 'reduced',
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
    // A trigger can be taken in exchange, but shooting is never left with no button.
    expect(rebindPad({ ...DEFAULT_PAD }, 'jet', 'ButtonR2')).toMatchObject({ jet: 'ButtonR2', fire: 'ButtonA' });
    expect(rebindPad({ ...DEFAULT_PAD }, 'map', 'ButtonR2')).toEqual(DEFAULT_PAD);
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

  it('starts split settings from the one they came from (phase 10)', () => {
    const old = cleanSettings({ motion: 'reduced', sensitivity: 1.7, aimSensitivity: 0.4 });
    expect(old).toMatchObject({ shake: 'reduced', tilt: 'reduced', speedFx: 'reduced', sensitivityY: 1.7, padSensitivity: 1.7, padSensitivityY: 1.7, padAimSensitivity: 0.4, scopeSensitivity: 0.4 });
    const now = cleanSettings({ ...old, shake: 'off', sensitivityY: 1, scopeSensitivity: 1.2 });
    expect(now).toMatchObject({ shake: 'off', tilt: 'reduced', sensitivity: 1.7, sensitivityY: 1, scopeSensitivity: 1.2 });
    expect(cleanSettings(now)).toEqual(now);
  });

  it('gives each action a second key, and swaps without leaving one empty', () => {
    const s = { keys: { ...DEFAULT_KEYS }, keys2: { ...NO_KEYS } };
    expect(keyClash(s, 'jet', 'R')).toBe('reload');
    expect(keyClash(s, 'reload', 'R')).toBeUndefined();
    const spare = bindKey(s, 'reload', 'MouseButton3', true);
    expect(spare.keys2.reload).toBe('MouseButton3');
    expect(keyClash(spare, 'melee', 'MouseButton3')).toBe('reload');
    // Fire on a key, and the left click to whatever had it.
    expect(bindKey(s, 'fire', 'F', false).keys).toMatchObject({ fire: 'F', melee: 'MouseButton1' });
    // As a new second key it would leave Bonk with nothing: refused. With a spare of its own, that steps up.
    expect(bindKey(s, 'fire', 'F', true)).toEqual(s);
    const two = bindKey(bindKey(s, 'melee', 'G', true), 'fire', 'F', true);
    expect(two.keys.melee).toBe('G');
    expect(two.keys2).toMatchObject({ fire: 'F', melee: '' });
    expect(bindKey(spare, 'reload', '', true).keys2.reload).toBe('');
    for (const r of [spare, two]) {
      const all = BIND_ACTIONS.flatMap((a) => [r.keys[a], r.keys2[a]]).filter((k) => k !== '');
      expect(new Set(all).size).toBe(all.length);
      expect(cleanSettings({ ...DEFAULT_SETTINGS, ...r })).toMatchObject(r);
    }
    // A second key that is someone's first is dropped from a bad save.
    expect(cleanSettings({ keys2: { jet: 'R', slide: 'Escape', ping: 'T' } }).keys2).toMatchObject({ jet: '', slide: '', ping: 'T' });
  });

  it('has ready-made controller layouts that all work', () => {
    for (const l of PAD_LAYOUTS) {
      const used = PAD_ACTIONS.map((a) => l.pad[a]).filter((b) => b !== '');
      expect(new Set(used).size).toBe(used.length);
      for (const b of used) expect(PAD_BUTTONS).toContain(b);
      expect(cleanSettings({ pad: { ...l.pad } }).pad).toEqual(l.pad);
      expect(padLayoutOf(l.pad)).toBe(l.id);
    }
    expect(padLayoutOf({ ...DEFAULT_PAD, map: 'DPadLeft', ping: '' })).toBeUndefined();
  });

  it('keeps the crosshair, captions and colours sensible', () => {
    expect(cleanSettings({ crossGap: 99, crossThick: 0, crossOutline: 1.4, crossOpacity: 0, hudOpacity: 0.1, captionSize: 'huge', pointer: 'system' })).toMatchObject({
      crossGap: 12, crossThick: 1, crossOutline: 1, crossOpacity: 0.3, hudOpacity: 0.4, captionSize: 'normal', pointer: 'system',
    });
    expect(cleanSettings({ friendColor: 'teal', foeColor: 'teal' })).toMatchObject({ friendColor: 'auto', foeColor: 'teal' });
  });

  it('pulls aim assist to the nearest part of a body, less with distance', () => {
    expect(nearestHeight(10, 20, 0, 2, 5)).toBe(5);
    expect(nearestHeight(3, 20, 0, 2, 5)).toBe(3);
    expect(nearestHeight(3, 20, -1, 2, 5)).toBe(2);
    expect(edgeAngle(0.05, 0.1)).toBeCloseTo(0);
    expect(edgeAngle(-0.3, 0.1)).toBeCloseTo(-0.2);
    expect(assistFade(10, 200)).toBe(1);
    expect(assistFade(150, 200)).toBeLessThan(assistFade(100, 200));
    expect(assistFade(200, 200)).toBe(0);
  });
});

describe('flares on a controller', () => {
  it('borrow the emote button in Last Chopper Out only, unless they have their own', () => {
    expect(padButton(DEFAULT_PAD, 'flare', true)).toBe(DEFAULT_PAD.emote);
    expect(padButton(DEFAULT_PAD, 'emote', true)).toBe('');
    expect(padButton(DEFAULT_PAD, 'flare', false)).toBe('');
    expect(padButton(DEFAULT_PAD, 'emote', false)).toBe(DEFAULT_PAD.emote);
    const own = { ...DEFAULT_PAD, flare: 'ButtonY' };
    expect(padButton(own, 'flare', true)).toBe('ButtonY');
    expect(padButton(own, 'emote', true)).toBe(DEFAULT_PAD.emote);
  });
});
