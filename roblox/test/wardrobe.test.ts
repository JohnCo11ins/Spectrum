import { describe, expect, it } from 'vitest';
import { ANIMAL_IDS } from '../src/shared/animals';
import { ITEMS, SEASON, cleanProfile, item, newProfile } from '../src/shared/cosmetics';
import { Rng } from '../src/shared/rng';
import {
  OUTFIT_NAMES, ROAD_LEVELS, bonusSacks, favouriteLook, gainAt, gains, lookFor, nextBonus, packMatch, packOutfit, putOn, readMatch, readOutfit, surpriseLook, useForAll,
} from '../src/shared/wardrobe';

const all = ITEMS.map((i) => i.id);

describe('an outfit for each hero (AAA audit 9.5)', () => {
  it('moves an old save across: every hero keeps the one look there was', () => {
    const p = cleanProfile({ xp: 900, owned: ['hat_top', 'card_night'], equipped: { hat: 'hat_top', card: 'card_night' } });
    for (const id of ANIMAL_IDS) expect(lookFor(p, id)).toEqual({ hat: 'hat_top', card: 'card_night' });
    // And survives being saved and loaded again.
    expect(cleanProfile(JSON.parse(JSON.stringify(p)))).toEqual(p);
  });

  it('dresses one hero without touching the others, except the card', () => {
    for (const p of [newProfile(), cleanProfile({ owned: all })]) {
      p.owned = all;
      putOn(p, 'Violet', 'hat', 'hat_crown');
      putOn(p, 'Violet', 'card', 'card_golden');
      putOn(p, 'Pig', 'hat', 'hat_chef');
      expect(lookFor(p, 'Violet').hat).toBe('hat_crown');
      expect(lookFor(p, 'Pig').hat).toBe('hat_chef');
      expect(lookFor(p, 'Cow').hat).toBeUndefined();
      for (const id of ANIMAL_IDS) expect(lookFor(p, id).card).toBe('card_golden');
      useForAll(p, 'Pig');
      for (const id of ANIMAL_IDS) expect(lookFor(p, id).hat).toBe('hat_chef');
      // Copies, not one look shared.
      putOn(p, 'Cow', 'hat', 'hat_top');
      expect(lookFor(p, 'Pig').hat).toBe('hat_chef');
    }
  });

  it('drops anything in a look that is not owned', () => {
    const p = cleanProfile({ owned: ['hat_top'], looks: { Violet: { hat: 'hat_crown', face: 'hat_top' }, Pig: { hat: 'hat_top' }, Cow: 4 } });
    expect(p.looks.Violet).toEqual({});
    expect(p.looks.Pig).toEqual({ hat: 'hat_top' });
    expect(p.looks.Cow).toEqual({});
  });
});

describe('named outfits (9.6)', () => {
  it('packs and reads back, and reads outfits from before names', () => {
    const o = { look: { hat: 'hat_top', egg: 'egg_dino' }, name: 4, hero: 'Violet' as const };
    expect(readOutfit(packOutfit(o), 0)).toEqual(o);
    expect(readOutfit('hat=hat_top;face=nope;egg=hat_top', 2)).toEqual({ look: { hat: 'hat_top' }, name: 2 });
    expect(readOutfit('', 0)).toBeUndefined();
    expect(readOutfit('name=99', 1)?.name).toBe(1);
    const full = packOutfit({ look: Object.fromEntries(ITEMS.map((i) => [i.slot, i.id])), name: 11, hero: 'Chicken' });
    expect(full.length).toBeLessThan(600);
    expect(new Set(OUTFIT_NAMES).size).toBe(OUTFIT_NAMES.length);
  });
});

describe('surprise and favourites (9.8)', () => {
  it('only picks what is owned, changes what it can and leaves the card', () => {
    const rng = new Rng(3);
    const owned = new Set(['hat_none', 'hat_top', 'hat_chef', 'face_none', 'card_barn', 'card_night']);
    const look = surpriseLook(rng, owned, { hat: 'hat_top', face: 'face_none', card: 'card_night' });
    expect(['hat_none', 'hat_chef']).toContain(look.hat);
    expect(look.face).toBe('face_none');
    expect(look.card).toBe('card_night');
    const fav = favouriteLook(rng, ['hat_top', 'hat_chef'], { hat: 'hat_top', egg: 'egg_dino' });
    expect(fav.hat).toBe('hat_chef');
    expect(fav.egg).toBe('egg_dino');
  });
});

describe('levels and bonus levels (9.12, 9.18)', () => {
  it('lists what every level brought', () => {
    const g = gains(1, 6);
    expect(g.map((x) => x.level)).toEqual([2, 3, 4, 5, 6]);
    expect(g[0].item).toBe(SEASON[0].item);
    expect(g[4].sacks).toBe(1);
    for (const x of gains(1, ROAD_LEVELS)) expect(x.item !== undefined || x.sacks !== undefined).toBe(true);
  });

  it('goes on after the road, with a sack every few levels', () => {
    expect(bonusSacks(ROAD_LEVELS)).toBe(0);
    let given = 0;
    for (let l = 2; l <= ROAD_LEVELS + 30; l++) {
      if (l > ROAD_LEVELS) given += gainAt(l).sacks ?? 0;
      expect(bonusSacks(l)).toBe(given);
      expect(nextBonus(l)).toBeGreaterThan(l);
      expect(gainAt(nextBonus(l)).sacks).toBe(1);
    }
    expect(given).toBe(10);
  });
});

describe('the last matches (9.21)', () => {
  it('packs and reads back', () => {
    const m = { mode: 'brawl', hero: 'Pig', won: true, knockouts: 7, assists: 2, accuracy: 41 };
    expect(readMatch(packMatch(m))).toEqual(m);
    expect(readMatch(packMatch({ ...m, accuracy: undefined }))?.accuracy).toBeUndefined();
    expect(readMatch('rubbish')).toBeUndefined();
  });

  it('keeps favourites, new items and waiting rewards safe in a save', () => {
    const p = cleanProfile({ owned: ['hat_top'], favourites: ['hat_top', 'hat_top', 'hat_crown', 3], fresh: ['hat_top', 'nope'], waiting: ['t5', 7, 'far too long'], filter: 'fav:2', shuffle: true, bonusGiven: -4 });
    expect(p.favourites).toEqual(['hat_top']);
    expect(p.fresh).toEqual(['hat_top']);
    expect(p.waiting).toEqual(['t5']);
    expect([p.filter, p.shuffle, p.bonusGiven]).toEqual(['fav:2', true, 0]);
    expect(item('hat_top')).toBeDefined();
  });
});
