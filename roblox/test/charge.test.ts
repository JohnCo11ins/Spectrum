import { describe, expect, it } from 'vitest';
import {
  CREEP_AFTER, CREEP_TO, HEAL_MOST, SELF_HEAL, afterBolt, afterHealing, afterSpill, creep, hasShot, inLight, mostHurt,
} from '../src/shared/charge';
import { SANCTUARY_RADIUS, sheltered } from '../src/shared/abilities';
import { healOf, heals, kitOf, slotName } from '../src/shared/kits';
import { WEAPONS } from '../src/shared/weapons';

const STAFF = WEAPONS.StarStaff;
const DAWN = WEAPONS.DawnLight;

describe("Celeste's two bars", () => {
  it('fills the heal with ten landed bolts, and never past full', () => {
    let light = 0;
    for (let i = 0; i < 10; i++) light = afterBolt(light, DAWN);
    expect(light).toBe(DAWN.magazine);
    expect(afterBolt(light, DAWN)).toBe(DAWN.magazine);
  });

  it('has a whole heal the moment it adds up to one', () => {
    let light = 0;
    let bolts = 0;
    while (!hasShot(light)) {
      light = afterBolt(light, DAWN);
      bolts++;
    }
    expect(bolts).toBe(3);
  });

  it('gives bolts for health given back, with a ceiling', () => {
    expect(afterHealing(0, 30, STAFF)).toBe(6);
    expect(afterHealing(0, 90, STAFF)).toBe(8);
    expect(afterHealing(18, 90, STAFF)).toBe(STAFF.magazine);
    expect(afterHealing(3, 0, STAFF)).toBe(3);
  });

  it('turns an unneeded heal into bolts, unless the staff is full', () => {
    expect(afterSpill(5, STAFF)).toBe(9);
    expect(afterSpill(STAFF.magazine, STAFF)).toBeUndefined();
  });

  it('creeps back from nothing only so far, and only when left alone', () => {
    expect(creep(0, STAFF, CREEP_AFTER - 0.1, 0.1)).toBe(0);
    for (const def of [STAFF, DAWN]) {
      let left = 0;
      for (let t = 0; t < 10; t += 0.05) left = creep(left, def, CREEP_AFTER + t, 0.05);
      expect(left).toBe(def.magazine * CREEP_TO);
      expect(hasShot(left)).toBe(true);
      expect(creep(def.magazine, def, 60, 1)).toBe(def.magazine);
    }
  });

  it('keeps a fight going: bolts that land and heals that count feed each other', () => {
    // Half her bolts land, and each heal finds one hurt teammate.
    let [bolts, light, thrown] = [STAFF.magazine, DAWN.magazine, 0];
    for (let i = 0; i < 90 && hasShot(bolts); i++) {
      bolts -= 1;
      if (i % 2 === 0) light = afterBolt(light, DAWN);
      if (hasShot(light) && bolts <= STAFF.magazine - 6) {
        light -= 1;
        bolts = afterHealing(bolts, DAWN.heal!, STAFF);
        thrown++;
      }
    }
    expect(thrown).toBeGreaterThan(8);
  });

  it('heals herself by less than she heals others', () => {
    expect(SELF_HEAL).toBeLessThan(DAWN.heal!);
  });
});

describe('who the light finds', () => {
  it('reaches what is roughly in front, and no further than its range', () => {
    expect(inLight(DAWN, 0, 0, -30, 0, 0, -1)).toBe(true);
    expect(inLight(DAWN, 9, 0, -30, 0, 0, -1)).toBe(true);
    // A teammate a little off to the side on screen is further round from her than from the camera behind her.
    expect(inLight(DAWN, 14, 0, -30, 0, 0, -1)).toBe(true);
    expect(inLight(DAWN, 20, 0, -30, 0, 0, -1)).toBe(false);
    expect(inLight(DAWN, 0, 0, 30, 0, 0, -1)).toBe(false);
    expect(inLight(DAWN, 0, 0, -DAWN.range! - 1, 0, 0, -1)).toBe(false);
    // Right beside her, wherever she looks.
    expect(inLight(DAWN, 3, 0, 0, 0, 0, -1)).toBe(true);
  });

  it('takes the most hurt first, and nobody full or out', () => {
    const near = [{ id: 'a', share: 0.9 }, { id: 'b', share: 0.2 }, { id: 'c', share: 1 }, { id: 'd', share: 0.5 }, { id: 'e', share: 0 }, { id: 'f', share: 0.7 }];
    expect(mostHurt(near).map((n) => n.id)).toEqual(['b', 'd', 'f']);
    expect(mostHurt(near).length).toBe(HEAL_MOST);
    expect(mostHurt([{ share: 1 }])).toEqual([]);
  });
});

describe('her kit and her circle', () => {
  it('keeps the heal on its own button, called what it is', () => {
    expect(healOf(kitOf('Celeste'))).toBe('DawnLight');
    expect(healOf(kitOf('Maple'))).toBeUndefined();
    expect(slotName(kitOf('Celeste'), 1)).toBe('HEAL');
    expect(slotName(kitOf('Violet'), 1)).toBe('PISTOL');
    expect(heals('Celeste')).toBe(true);
    expect(heals('Maple')).toBe(true);
    expect(heals('Violet')).toBe(false);
  });

  it('shelters whoever stands in the circle, or hovers low over it', () => {
    expect(sheltered(0, 3, 0)).toBe(true);
    expect(sheltered(SANCTUARY_RADIUS - 0.1, 3, 0)).toBe(true);
    expect(sheltered(SANCTUARY_RADIUS + 0.1, 3, 0)).toBe(false);
    expect(sheltered(0, 30, 0)).toBe(false);
  });
});
