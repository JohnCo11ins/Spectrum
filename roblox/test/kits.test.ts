import { describe, expect, it } from 'vitest';
import { ANIMAL_IDS } from '../src/shared/animals';
import { FALLBACK_KIT, HERO_KITS, healOf, heroWith, kitOf } from '../src/shared/kits';
import { WEAPONS, WEAPON_IDS, holdOf } from '../src/shared/weapons';

describe('hero kits', () => {
  it('gives every hero a main weapon and a pistol (or a heal) of their own', () => {
    for (const id of ANIMAL_IDS) {
      const [main, pistol] = kitOf(id);
      expect(HERO_KITS[id], id).toBeDefined();
      expect(main, id).not.toBe(pistol);
      // Celeste has one staff: her second is a heal with a button of its own, never taken in hand.
      if (WEAPONS[pistol].healCone !== undefined) expect(pistol, id).toBe(healOf(kitOf(id)));
      else expect(holdOf(pistol)?.style, `${id} ${pistol}`).toBe('pistol');
    }
  });
  it('uses every weapon exactly once across the seven heroes', () => {
    const all = Object.values(HERO_KITS).flatMap((k) => [...k]);
    expect(Object.keys(HERO_KITS).length).toBe(7);
    expect(new Set(all).size).toBe(all.length);
    expect([...all].sort()).toEqual([...WEAPON_IDS].sort());
    for (const w of WEAPON_IDS) expect(heroWith(w), w).toBeDefined();
  });
  it('keeps the kits John chose', () => {
    expect(kitOf('Chicken')[0]).toBe('EggLauncher');
    expect(kitOf('Pig')[0]).toBe('CornPopper');
    expect(kitOf('Maple')).toEqual(['PatchCan', 'TurnipSeeker']);
    expect(kitOf('Nobody')).toBe(FALLBACK_KIT);
    expect(kitOf(undefined)).toBe(FALLBACK_KIT);
  });
  it('makes pistols lighter than the long guns they were', () => {
    expect(WEAPONS.BigThump.magazine).toBe(1);
    expect(WEAPONS.BigThump.splashRadius).toBeLessThan(25);
    expect(WEAPONS.PumpkinLobber.splashDamage).toBeLessThan(65);
    expect(WEAPONS.TurnipSeeker.fireInterval).toBeLessThan(1.4);
    expect(holdOf('EggLauncher')?.style).toBe('rifle');
  });
});
