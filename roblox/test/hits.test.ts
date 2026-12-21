import { describe, expect, it } from 'vitest';
import { ANIMALS, ANIMAL_IDS } from '../src/shared/animals';
import { fallStyle, headBox, hitFamily, hitPitch, lineMeets, rangeShare } from '../src/shared/hits';
import { CLIMB_MAX, climbStep, newClimb } from '../src/shared/recoil';
import { cleanSettings, DEFAULT_PAD, PAD_ACTIONS } from '../src/shared/settings';
import { MELEE, WEAPONS, WEAPON_IDS, damageTo, isWeaponId, spreadFor } from '../src/shared/weapons';

const v = (X: number, Y: number, Z: number) => ({ X, Y, Z });

describe('head hits', () => {
  const size = v(2.4, 6, 2);
  const head = headBox('Violet', v(0, 1.6, 0), size);

  it('a line through the head counts; chest, legs and a near miss do not', () => {
    const from = (y: number, x = 0) => lineMeets(v(x, y, -50), v(0, 0, 1), head);
    expect(from(2.4)).toBe(true);
    expect(from(0.5)).toBe(false);
    expect(from(-2)).toBe(false);
    expect(from(2.4, 1.1)).toBe(false);
    expect(lineMeets(v(1, 2.4, -50), v(0, 0, 1), head, 0.3)).toBe(true);
  });

  it('only counts what is ahead of the shot', () => {
    expect(lineMeets(v(0, 2.4, 50), v(0, 0, 1), head)).toBe(false);
  });

  it('a shot down from above at the feet misses the head', () => {
    expect(lineMeets(v(0, 20, -40), v(0, -0.5, 0.86), head)).toBe(false);
  });

  it('the head is never more than the top half, wherever the neck is', () => {
    for (const id of ANIMAL_IDS) {
      const b = headBox(id, v(0, -2, 0), size);
      expect(b.at[1] - b.half[1]).toBeGreaterThanOrEqual(0);
    }
  });

  it('is for precise single shots only, never sprays, pellets or splash', () => {
    const crits = WEAPON_IDS.filter((id) => WEAPONS[id].crit !== undefined);
    expect(crits).toEqual(['PeaRailgun', 'ChiliSizzler', 'SunflowerPip']);
    for (const id of crits) {
      expect(WEAPONS[id].crit).toBe(1.5);
      expect(WEAPONS[id].splashRadius).toBe(0);
      expect(WEAPONS[id].auto).toBe(false);
    }
  });
});

describe('damage over distance', () => {
  it('is full up close, eases down, and stops at the minimum', () => {
    const pip = WEAPONS.SunflowerPip;
    const [full, far, least] = pip.falloff!;
    expect(rangeShare(pip, 0)).toBe(1);
    expect(rangeShare(pip, full)).toBe(1);
    expect(rangeShare(pip, (full + far) / 2)).toBeCloseTo((1 + least) / 2);
    expect(rangeShare(pip, far * 5)).toBeCloseTo(least);
  });
  it('weakens the Corn Popper far away but leaves the railgun alone', () => {
    expect(rangeShare(WEAPONS.CornPopper, 1000)).toBeCloseTo(0.6);
    expect(rangeShare(WEAPONS.PeaRailgun, 1500)).toBe(1);
  });
});

describe('how a hit feels', () => {
  it('sorts weapons into three families and three falls', () => {
    expect(hitFamily(WEAPONS.CornPopper)).toBe('light');
    expect(hitFamily(WEAPONS.Haybaler)).toBe('heavy');
    expect(hitFamily(WEAPONS.EggLauncher)).toBe('heavy');
    expect(hitFamily(WEAPONS.PeaRailgun)).toBe('energy');
    expect(fallStyle(WEAPONS.BigThump)).toBe('launch');
    expect(fallStyle(WEAPONS.PeaRailgun)).toBe('spin');
    expect(fallStyle(MELEE)).toBe('spin');
    expect(fallStyle(WEAPONS.SunflowerPip)).toBe('crumple');
  });
  it('rises as they run out of health', () => {
    expect(hitPitch(1)).toBe(1);
    expect(hitPitch(0.1)).toBeGreaterThan(hitPitch(0.6));
  });
});

describe('the bonk', () => {
  it('is not a weapon to carry, and never knocks out a fresh animal', () => {
    expect(isWeaponId('Melee')).toBe(false);
    for (const id of ANIMAL_IDS) expect(damageTo(ANIMALS[id], MELEE.damageType, MELEE.directDamage)).toBeLessThan(ANIMALS[id].health / 2);
  });
  it('gets a controller button, also for someone whose buttons were saved before it', () => {
    const used = PAD_ACTIONS.map((a) => DEFAULT_PAD[a]).filter((b) => b !== '');
    expect(new Set(used).size).toBe(used.length);
    const old: Record<string, string> = { ...DEFAULT_PAD, shoulder: 'ButtonL3' };
    delete old.melee;
    const pad = cleanSettings({ pad: old }).pad;
    expect(pad.melee).toBe('ButtonL3');
    const now = PAD_ACTIONS.map((a) => pad[a]).filter((b) => b !== '');
    expect(new Set(now).size).toBe(now.length);
  });
});

describe('recoil climb', () => {
  const spray = (seconds: number, rest: number, pull = 0) => {
    const c = newClimb();
    let view = 0;
    let top = 0;
    const dt = 1 / 60;
    let next = 0;
    for (let t = 0; t < seconds + rest; t += dt) {
      const firing = t < seconds;
      let kick = 0;
      if (firing && t >= next) {
        kick = WEAPONS.Thresher.climb!;
        next += WEAPONS.Thresher.fireInterval;
      }
      const down = firing ? pull * dt : 0;
      view += climbStep(c, kick, down, dt) - down;
      top = Math.max(top, view);
    }
    return { view, top };
  };
  it('climbs gently to its limit and settles back where it started', () => {
    const r = spray(4, 2);
    expect(r.top).toBeGreaterThan(1.5);
    expect(r.top).toBeLessThanOrEqual(CLIMB_MAX + 1e-6);
    expect(Math.abs(r.view)).toBeLessThan(0.05);
  });
  it('never drags the aim below where the player pulled it', () => {
    const c = spray(3, 2, 1);
    expect(c.view).toBeGreaterThan(-3.05);
    expect(c.view).toBeLessThan(0.1);
  });
  it('only the two machine guns climb', () => {
    expect(WEAPON_IDS.filter((id) => WEAPONS[id].climb !== undefined)).toEqual(['CornPopper', 'Thresher']);
  });
});

describe('spread by stance (combat audit 3.05, 3.18)', () => {
  it('only the scoped railgun is pin-point', () => {
    const rail = WEAPONS.PeaRailgun;
    expect(spreadFor(rail, true, false)).toBe(rail.spread);
    expect(spreadFor(rail, false, false)).toBeGreaterThan(rail.spread);
  });
  it('aiming tightens guns without a scope', () => {
    const pop = WEAPONS.CornPopper;
    expect(spreadFor(pop, false, false, true)).toBeLessThan(spreadFor(pop, false, false));
    expect(spreadFor(WEAPONS.PeaRailgun, false, false, true)).toBe(spreadFor(WEAPONS.PeaRailgun, false, false));
  });
  it('jetting widens every gun that spreads at all', () => {
    for (const id of WEAPON_IDS) {
      const def = WEAPONS[id];
      if (def.spread <= 0) continue;
      expect(spreadFor(def, true, true)).toBeGreaterThan(spreadFor(def, true, false));
    }
  });
});
