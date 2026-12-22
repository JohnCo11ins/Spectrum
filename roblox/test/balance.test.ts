import { describe, expect, it } from 'vitest';
import { ANIMALS, ANIMAL_IDS, type AnimalId } from '../src/shared/animals';
import { HERO_KITS } from '../src/shared/kits';
import { WEAPONS, WEAPON_IDS, damageTo, weaponStats, type WeaponId } from '../src/shared/weapons';

/**
 * Time to knockout up close, every hit landing (combat audit 12.04): pulls of the trigger, then the
 * seconds from the first to the last, with spin-up and any reloads in between. A change to a weapon
 * or a hero that pushes a matchup out of its band fails here before anyone plays it.
 */
function ttk(id: WeaponId, animal: AnimalId): { pulls: number; seconds: number } {
  const def = WEAPONS[id];
  const per = damageTo(ANIMALS[animal], def.damageType, weaponStats(def).damage);
  const pulls = Math.ceil(ANIMALS[animal].health / per);
  const reloads = Math.floor((pulls - 1) / def.magazine);
  return { pulls, seconds: (def.spinUp ?? 0) + (pulls - 1) * def.fireInterval + reloads * def.reloadSeconds };
}

const fighting = WEAPON_IDS.filter((id) => WEAPONS[id].heal === undefined);

describe('time to knockout (combat audit 12.04)', () => {
  it('no weapon but the railgun knocks anyone out in one pull', () => {
    for (const id of fighting) {
      if (id === 'PeaRailgun') continue;
      for (const a of ANIMAL_IDS) expect(ttk(id, a).pulls, `${id} on ${a}`).toBeGreaterThanOrEqual(2);
    }
  });
  it('Big Moo lives through one railgun pea to the body', () => {
    expect(ttk('PeaRailgun', 'Cow').pulls).toBeGreaterThanOrEqual(2);
  });
  it('every main weapon knocks out a 100-health hero within 2 seconds up close', () => {
    for (const kit of Object.values(HERO_KITS)) {
      const main = kit[0] as WeaponId;
      if (WEAPONS[main].heal !== undefined) continue;
      // Celeste's bolts are light on purpose: they heal as well, and load her flares. Slower, but not hopeless.
      if (WEAPONS[main].mends !== undefined) {
        expect(ttk(main, 'Violet').seconds, main).toBeGreaterThanOrEqual(2);
        expect(ttk(main, 'Violet').seconds, main).toBeLessThanOrEqual(3);
        continue;
      }
      expect(ttk(main, 'Violet').seconds, main).toBeLessThanOrEqual(2);
    }
  });
  it('no main weapon takes more than 6 seconds of steady hits, nor any pistol more than 7.5, even on Big Moo', () => {
    const mains = new Set(Object.values(HERO_KITS).map((k) => k[0]));
    for (const id of fighting)
      for (const a of ANIMAL_IDS) expect(ttk(id, a).seconds, `${id} on ${a}`).toBeLessThanOrEqual(mains.has(id) ? 6 : 7.5);
  });
  it('the sprayers take at least half a second, so there is time to react', () => {
    for (const id of ['CornPopper', 'Thresher'] as WeaponId[])
      for (const a of ANIMAL_IDS) expect(ttk(id, a).seconds, `${id} on ${a}`).toBeGreaterThanOrEqual(0.5);
  });
});
