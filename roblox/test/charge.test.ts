import { describe, expect, it } from 'vitest';
import {
  CREEP_AFTER, CREEP_TO, DOSE_BOOST, HEAL_BANK, HEAL_MOST, HEAL_RATE, MEDICINE_REACH, SELF_HEAL, afterHit, creep, dosed, flareStop, hasShot, healRoom, mostHurt, passesFriend,
} from '../src/shared/charge';
import { SANCTUARY_RADIUS, sheltered } from '../src/shared/abilities';
import { healOf, heals, kitOf, slotName } from '../src/shared/kits';
import { WEAPONS } from '../src/shared/weapons';

const BOW = WEAPONS.StarCrossbow;
const DAWN = WEAPONS.DawnFlare;

describe("Celeste's bolts and flares", () => {
  it('loads a flare with every three bolts that land, and never past full', () => {
    let flares = 0;
    for (let i = 1; i <= 3; i++) {
      flares = afterHit(flares, DAWN);
      expect(hasShot(flares)).toBe(i === 3);
    }
    for (let i = 0; i < 20; i++) flares = afterHit(flares, DAWN);
    expect(flares).toBe(DAWN.magazine);
  });

  it('makes each kind of bolt stronger only after the other', () => {
    expect(dosed(10, 'sleep', 'sleep')).toBe(10 * DOSE_BOOST);
    expect(dosed(10, 'cure', 'cure')).toBe(10 * DOSE_BOOST);
    expect(dosed(10, 'sleep', 'cure')).toBe(10);
    expect(dosed(10, 'cure', undefined)).toBe(10);
  });

  it('fires one bolt, then takes a moment to load the next', () => {
    expect(BOW.magazine).toBe(1);
    expect(BOW.reloadSeconds).toBeLessThanOrEqual(1);
    expect(BOW.charge).toBeUndefined();
  });

  it('keeps healing under the ceiling, with a little saved up for a rush', () => {
    expect(BOW.mends! / BOW.reloadSeconds).toBeLessThanOrEqual(HEAL_RATE);
    let [bank, given] = [HEAL_BANK, 0];
    // Bolts and flares together, as fast as anyone could, for twenty seconds.
    for (let t = 0; t < 20; t += 0.5) {
      const room = healRoom(bank, t === 0 ? 0 : 0.5);
      const gain = Math.min(room, 45);
      given += gain;
      bank = room - gain;
    }
    expect(given).toBeLessThanOrEqual(HEAL_BANK + HEAL_RATE * 20);
  });

  it('loads one flare by itself, and only when left alone', () => {
    expect(creep(0, CREEP_AFTER - 0.1, 0.1)).toBe(0);
    let left = 0;
    for (let t = 0; t < 10; t += 0.05) left = creep(left, CREEP_AFTER + t, 0.05);
    expect(left).toBe(CREEP_TO);
    expect(hasShot(left)).toBe(true);
    expect(creep(DAWN.magazine, 60, 1)).toBe(DAWN.magazine);
  });

  it('heals herself by less than she heals others', () => {
    expect(SELF_HEAL).toBeLessThan(DAWN.heal!);
  });
});

describe('who a medicine bolt reaches', () => {
  it('takes a teammate it passes close by, and says how far along', () => {
    expect(passesFriend(0, 0, -10, 0, 0, -5)).toBe(0.5);
    expect(passesFriend(0, 0, -10, MEDICINE_REACH - 0.1, 0, -5)).toBe(0.5);
    // At their feet or over their shoulder.
    expect(passesFriend(0, 0, -10, 0, 2, -5)).toBe(0.5);
  });

  it('leaves whoever is well off to the side, or further on', () => {
    expect(passesFriend(0, 0, -10, MEDICINE_REACH + 0.1, 0, -5)).toBeUndefined();
    expect(passesFriend(0, 0, -10, 0, 0, -20)).toBeUndefined();
    expect(passesFriend(0, 0, 0, 0, 0, 0)).toBeUndefined();
  });
});

describe('where a flare bursts', () => {
  const at = (x: number, z: number, share = 0.5) => ({ x, y: 0, z, share });
  const stop = (marks: ReturnType<typeof at>[], wall?: number) => flareStop(DAWN, marks, 0, 0, -1, wall);

  it('goes off beside a hurt teammate roughly where she aims, and flies on past the rest', () => {
    expect(stop([at(0, -30)])).toBe(30);
    expect(stop([at(9, -30)])).toBe(30);
    expect(stop([at(25, -30)])).toBe(DAWN.range);
    expect(stop([at(0, 30)])).toBe(DAWN.range);
    expect(stop([at(0, -30, 1)])).toBe(DAWN.range);
    expect(stop([])).toBe(DAWN.range);
  });

  it('picks the most hurt of several', () => {
    expect(stop([at(0, -12, 0.8), at(3, -35, 0.2)])).toBe(35);
  });

  it('stops at a wall, still reaching someone standing by it', () => {
    expect(stop([], 20)).toBe(19);
    expect(stop([at(0, -24)], 20)).toBe(19);
    expect(stop([at(0, -44)], 20)).toBe(19);
  });

  it('goes off at once for someone right beside her, wherever she looks', () => {
    expect(stop([at(3, 0)])).toBe(0);
  });
});

describe('who the light finds', () => {
  it('takes the most hurt first, and nobody full or out', () => {
    const near = [{ id: 'a', share: 0.9 }, { id: 'b', share: 0.2 }, { id: 'c', share: 1 }, { id: 'd', share: 0.5 }, { id: 'e', share: 0 }, { id: 'f', share: 0.7 }];
    expect(mostHurt(near).map((n) => n.id)).toEqual(['b', 'd', 'f']);
    expect(mostHurt(near).length).toBe(HEAL_MOST);
    expect(mostHurt([{ share: 1 }])).toEqual([]);
  });
});

describe('her kit and her circle', () => {
  it('keeps the heal on its own button, called what it is', () => {
    expect(healOf(kitOf('Celeste'))).toBe('DawnFlare');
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
