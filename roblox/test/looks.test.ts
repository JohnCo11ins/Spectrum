import { describe, expect, it } from 'vitest';
import { MAX_DENSITY, MAX_HAZE, resolveLook, timeAt, WEATHER_LOOKS } from '../src/shared/looks';
import type { Weather } from '../src/shared/mapgen';

const WEATHERS = Object.keys(WEATHER_LOOKS) as Weather[];

describe('lighting looks', () => {
  it('resolves every hour in every weather to sane values', () => {
    for (const w of WEATHERS)
      for (let c = 0; c <= 24; c += 0.25) {
        const l = resolveLook(c, w, w, 1);
        expect(Number.isFinite(l.brightness)).toBe(true);
        expect(l.brightness).toBeGreaterThan(0.3);
        expect(l.gloom).toBeGreaterThanOrEqual(0);
        expect(l.gloom).toBeLessThanOrEqual(1);
        for (const ch of [...l.ambient, ...l.outdoor, ...l.tint, ...l.atmosphere]) {
          expect(ch).toBeGreaterThanOrEqual(0);
          expect(ch).toBeLessThanOrEqual(255);
        }
      }
  });

  it('wraps the clock and keeps night lifted enough to fight in', () => {
    expect(timeAt(26).sun).toBeCloseTo(timeAt(2).sun);
    const night = resolveLook(22, 'clear', 'clear', 1);
    expect(night.night).toBe(true);
    expect(night.exposure).toBeGreaterThan(0.25);
    expect(night.brightness).toBeGreaterThan(0.8);
  });

  it('blends weather smoothly and darkens storms', () => {
    const a = resolveLook(13, 'clear', 'storm', 0);
    const m = resolveLook(13, 'clear', 'storm', 0.5);
    const b = resolveLook(13, 'clear', 'storm', 1);
    expect(m.brightness).toBeLessThan(a.brightness);
    expect(m.brightness).toBeGreaterThan(b.brightness);
    expect(b.gloom).toBeGreaterThan(a.gloom);
    expect(b.wet).toBe(1);
    expect(resolveLook(13, 'storm', 'storm', 1, 0, true).wet).toBe(0);
  });

  it('never thickens the air past the readability cap, even in a misty storm', () => {
    for (const w of WEATHERS)
      for (const fog of [0, 0.5, 1]) {
        const l = resolveLook(7, w, w, 1, fog);
        expect(l.density).toBeLessThanOrEqual(MAX_DENSITY);
        expect(l.haze).toBeLessThanOrEqual(MAX_HAZE);
      }
  });
});
