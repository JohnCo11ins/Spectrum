import { describe, expect, it } from 'vitest';
import { decodeClient, QUICK_CHAT } from '@spectrum/core';
import { crosshairSvg, daltonizeMatrix } from '../src/ui/crosshair.js';
import {
  CROSSHAIR_STYLES,
  DEFAULT_CROSSHAIR,
  cleanCrosshair,
  SETTING_RANGES,
} from '../src/ui/settings.js';
import { STRING_TABLES } from '../src/i18n/index.js';

const en = STRING_TABLES.en as Record<string, string>;

describe('accessibility and HUD settings', () => {
  it('field of view goes to 120', () => {
    expect(SETTING_RANGES.fov[1]).toBe(120);
  });

  it('colour-blind correction keeps greys and separates red from green', () => {
    for (const mode of ['protan', 'deutan', 'tritan'] as const) {
      const m = daltonizeMatrix(mode);
      expect(m).toHaveLength(20);
      const ap = (c: number[]) =>
        [0, 1, 2].map((r) => m[r * 5]! * c[0]! + m[r * 5 + 1]! * c[1]! + m[r * 5 + 2]! * c[2]!);
      for (const v of ap([1, 1, 1])) expect(v).toBeCloseTo(1, 2);
      const red = ap([1, 0, 0]);
      const green = ap([0, 1, 0]);
      // The two team colours must differ in some channel a dichromat sees (blue for red/green).
      expect(Math.abs(red[2]! - green[2]!) + Math.abs(red[0]! - green[0]!)).toBeGreaterThan(0.5);
    }
  });

  it('every crosshair style draws, and saved crosshairs are cleaned', () => {
    for (const style of CROSSHAIR_STYLES) {
      const svg = crosshairSvg({ ...DEFAULT_CROSSHAIR, style, dot: true });
      expect(svg).toMatch(/^<svg[^>]*>.*<\/svg>$/);
      expect(svg).toContain(DEFAULT_CROSSHAIR.color);
    }
    const c = cleanCrosshair({ style: 'laser' as never, size: 999, color: 'red; x', gap: -4 });
    expect(c).toMatchObject({ style: 'cross', size: 30, gap: 0, color: '#ffffff' });
  });
});

describe('quick chat and pings', () => {
  it('every quick-chat key has a string', () => {
    for (const k of QUICK_CHAT) expect(en[`chat.q.${k}`], k).toBeTruthy();
  });

  it('the server parser takes known keys and finite positions only', () => {
    expect(decodeClient(JSON.stringify({ t: 'quick', key: 'thanks' }))).toEqual({
      t: 'quick',
      key: 'thanks',
    });
    expect(decodeClient(JSON.stringify({ t: 'quick', key: 'hello' }))).toBeNull();
    expect(decodeClient(JSON.stringify({ t: 'mark', x: 1, y: 2, z: 3, kind: 'danger' }))).toEqual({
      t: 'mark',
      x: 1,
      y: 2,
      z: 3,
      kind: 'danger',
    });
    expect(
      decodeClient(JSON.stringify({ t: 'mark', x: 1e9, y: 0, z: 0, kind: 'here' })),
    ).toBeNull();
    expect(decodeClient(JSON.stringify({ t: 'mark', x: 1, y: 0, z: 0, kind: 'nuke' }))).toBeNull();
  });
});
