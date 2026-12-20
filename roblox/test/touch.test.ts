import { describe, expect, it } from 'vitest';
import { MATCH_STEPS, stepText, touchSteps, type TouchWhere } from '../src/shared/coach';
import { DEFAULT_SETTINGS, TOUCH_BUTTONS, cleanSettings, touchShown, type TouchButton } from '../src/shared/settings';
import { DRAWER, MORE_HOME, TOUCH_HOMES, TOUCH_SAYS, drawerSize, homeSize, type TouchHome } from '../src/shared/touchLayout';

/** Phones in points, with the touch screen's own scale (ui/style.ts screen(), never below 0.8) and the HUD's. */
const PHONES = [[568, 320], [667, 375], [844, 390], [932, 430]] as const;
const hudScale = (w: number, h: number) => {
  const k = Math.max(0.5, Math.min(w / 1280, h / 720));
  return Math.max(k, Math.min(k * 1.35, h / 640));
};
const spot = (h: TouchHome, w: number, t: number, k: number) => ({ x: h.sx * w + h.x, y: h.sy * t + h.y, r: homeSize(h.size, k) / 2 });
const onScreen = TOUCH_BUTTONS.filter((b) => touchShown(b));
const gap = (a: ReturnType<typeof spot>, b: ReturnType<typeof spot>) => Math.hypot(a.x - b.x, a.y - b.y) - a.r - b.r;

describe('phone buttons', () => {
  it('shows only fire, jet, aim and the ability', () => {
    expect([...onScreen].sort()).toEqual(['ability', 'aim', 'fire', 'jet']);
  });

  it('puts jet above fire, the ability to its left, and draws both much smaller', () => {
    const { fire, jet, ability, aim } = TOUCH_HOMES;
    expect(jet.x).toBe(fire.x);
    expect(jet.y).toBeLessThan(fire.y - fire.size / 2);
    expect(ability.x).toBeLessThan(fire.x - fire.size / 2);
    for (const b of [jet, ability]) expect(b.size).toBeLessThan(fire.size * 0.6);
    // AIM is the smallest, also once a small phone has shrunk them all (John, Dec 2026).
    for (const k of [1, 0.85]) for (const b of [fire, jet, ability]) expect(homeSize(aim.size, k)).toBeLessThan(homeSize(b.size, k));
  });

  it('keeps every button apart, on the screen and big enough for a thumb', () => {
    for (const [pw, ph] of PHONES) {
      const s = Math.max(0.8, hudScale(pw, ph));
      const [w, t, k] = [pw / s, ph / s, ph < 400 ? 0.85 : 1];
      const all: [string, ReturnType<typeof spot>][] = [...TOUCH_BUTTONS.map((b): [string, ReturnType<typeof spot>] => [b, spot(TOUCH_HOMES[b], w, t, k)])];
      for (const b of onScreen) expect(homeSize(TOUCH_HOMES[b].size, k) * s, `${b} on ${pw}`).toBeGreaterThanOrEqual(35);
      const right = all.filter(([b]) => TOUCH_HOMES[b as TouchButton].sx === 1);
      for (const [i, [an, a]] of right.entries()) {
        expect(a.x + a.r).toBeLessThanOrEqual(w);
        expect(a.y + a.r).toBeLessThanOrEqual(t);
        for (const [bn, b] of right.slice(i + 1)) expect(gap(a, b), `${an} and ${bn} on ${pw}`).toBeGreaterThan(4);
      }
      // MORE is under the round map (12 + 112 HUD pixels down, 112 tall), above the health (154 tall).
      const more = spot(MORE_HOME, w, t, 1);
      expect((more.y - more.r) * s).toBeGreaterThan(224 * hudScale(pw, ph));
      expect((more.y + more.r) * s).toBeLessThan(ph - 154 * hudScale(pw, ph));
      expect(gap(more, spot(TOUCH_HOMES.fire2, w, t, k))).toBeGreaterThan(0);
    }
  });

  it('fits the open drawer on every phone, left of the crosshair on today’s', () => {
    for (const [pw, ph] of PHONES) {
      const s = Math.max(0.8, hudScale(pw, ph));
      // All twelve: tilt on, and on Chopper Hill.
      const d = drawerSize(12);
      expect((d.h + DRAWER.up) * s).toBeLessThanOrEqual(ph);
      // Clear of the row of buttons along the top, on anything but the oldest phones.
      if (ph >= 375) expect(ph - (d.h + DRAWER.up) * s).toBeGreaterThan(80);
      if (pw >= 800) expect((DRAWER.x + d.w) * s).toBeLessThan(pw / 2);
    }
  });

  it('says what every button does, in one short line', () => {
    for (const b of TOUCH_BUTTONS) expect(TOUCH_SAYS[b].length, b).toBeLessThanOrEqual(20);
  });

  it('lets the drawer be switched off, and keeps it on otherwise', () => {
    expect(DEFAULT_SETTINGS.touchDrawer).toBe(true);
    expect(cleanSettings({}).touchDrawer).toBe(true);
    expect(cleanSettings({ touchDrawer: false }).touchDrawer).toBe(false);
  });

  it('only teaches buttons a new player can reach', () => {
    const where = (drawer: TouchWhere) => (b: TouchButton): TouchWhere => (touchShown(b) ? 'screen' : drawer);
    expect(touchSteps(MATCH_STEPS, where('drawer'))).toEqual(['move', 'jump', 'jet', 'aim', 'fire', 'switch', 'ability']);
    expect(touchSteps(MATCH_STEPS, where('nowhere'))).not.toContain('switch');
    expect(touchSteps(MATCH_STEPS, () => 'screen')).toEqual([...MATCH_STEPS]);
    expect(stepText('switch', 'touch', false, false, true)).toBe('Tap MORE, then SWAP');
  });
});
