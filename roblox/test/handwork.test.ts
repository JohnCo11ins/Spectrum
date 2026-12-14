import { describe, expect, it } from 'vitest';
import { FLOURISH, INSPECT, RELOADS, buildTrack, sampleTrack, type HandKey } from '../src/shared/handwork';
import { WEAPON_ART, WEAPON_HOLD, WEAPON_IDS } from '../src/shared/weapons';

const SUPPORT: [number, number, number] = [0.05, -0.1, 0.1];

const all: [string, readonly HandKey[]][] = [
  ...Object.entries(RELOADS),
  ...Object.entries(FLOURISH).map(([k, v]) => [`flourish ${k}`, v] as [string, readonly HandKey[]]),
  ...Object.entries(INSPECT).map(([k, v]) => [`inspect ${k}`, v.keys] as [string, readonly HandKey[]]),
];

describe('hand work', () => {
  it('has a reload for every weapon model in use', () => {
    for (const id of WEAPON_IDS) {
      const art = WEAPON_ART[id];
      expect(WEAPON_HOLD[art], id).toBeDefined();
      expect(RELOADS[art], id).toBeDefined();
    }
  });

  it.each(all)('%s runs from 0 to 1 in order', (_name, keys) => {
    expect(keys[0].t).toBe(0);
    expect(keys[keys.length - 1].t).toBe(1);
    for (let i = 1; i < keys.length; i++) expect(keys[i].t).toBeGreaterThan(keys[i - 1].t);
  });

  it.each(all)('%s starts and ends on the plain hold, ammo put away', (_name, keys) => {
    const track = buildTrack(keys, SUPPORT);
    for (const p of [0, 1]) {
      const f = sampleTrack(track, p);
      for (const g of f.gun) expect(Math.abs(g)).toBeLessThan(1e-9);
      expect(f.on).toBeCloseTo(1, 9);
      expect(f.hand[0]).toBeCloseTo(SUPPORT[0], 9);
      expect(f.hand[1]).toBeCloseTo(SUPPORT[1], 9);
      expect(f.hand[2]).toBeCloseTo(SUPPORT[2], 9);
      expect(f.ammo).toBe(false);
      expect(f.look).toBeCloseTo(0, 9);
    }
  });

  it.each(Object.entries(RELOADS))('%s reload loads something and moves smoothly', (_name, keys) => {
    const track = buildTrack(keys, SUPPORT);
    let shown = false;
    let prev = sampleTrack(track, 0);
    const steps = 400;
    for (let i = 1; i <= steps; i++) {
      const f = sampleTrack(track, i / steps);
      if (f.ammo) shown = true;
      // No jumps from one frame to the next (60 fps over a 2 s reload is 120 frames; this is finer).
      for (let c = 0; c < 6; c++) expect(Math.abs(f.gun[c] - prev.gun[c]), `gun ${c} at ${i}`).toBeLessThan(0.08);
      expect(Math.abs(f.on - prev.on)).toBeLessThan(0.08);
      prev = f;
    }
    // Every reload but the pumped ones brings a round over in the hand.
    if (!keys.every((k) => k.ammo === undefined)) expect(shown).toBe(true);
  });

  it('lets go of the weapon only to fetch from a body spot', () => {
    for (const [name, keys] of Object.entries(RELOADS)) {
      const track = buildTrack(keys, SUPPORT);
      keys.forEach((k, i) => {
        if (typeof k.hand === 'string' && k.hand !== 'S') expect(track.v[i][6], name).toBe(0);
        else expect(track.v[i][6], name).toBe(1);
      });
    }
  });
});
