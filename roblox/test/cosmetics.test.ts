import { describe, expect, it } from 'vitest';
import {
  CHALLENGES, ITEMS, SEASON, SEASON_TIERS, SLOTS, challengesFor, cleanProfile, defaultItem, item, itemsIn, levelOf, newProfile, rollSack, roundXp, xpToNext,
} from '../src/shared/cosmetics';
import { Rng } from '../src/shared/rng';

describe('cosmetics', () => {
  it('has at least 10 items in every slot, one starter each, unique ids', () => {
    for (const slot of SLOTS) {
      expect(itemsIn(slot).length).toBeGreaterThanOrEqual(10);
      expect(item(defaultItem(slot))?.slot).toBe(slot);
    }
    expect(new Set(ITEMS.map((i) => i.id)).size).toBe(ITEMS.length);
  });

  it('season rewards are real items, one per tier', () => {
    expect(SEASON.length).toBe(SEASON_TIERS);
    for (const r of SEASON) if (r.item) expect(item(r.item)).toBeDefined();
    const ids = SEASON.filter((r) => r.item).map((r) => r.item);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('levels climb with XP', () => {
    expect(levelOf(0).level).toBe(1);
    expect(levelOf(xpToNext(1)).level).toBe(2);
    expect(levelOf(xpToNext(1) + xpToNext(2) - 1)).toEqual({ level: 2, into: xpToNext(2) - 1, need: xpToNext(2) });
    expect(roundXp({ knockouts: 3, score: 20, won: true, seconds: 300 }).total).toBeGreaterThan(roundXp({ knockouts: 0, score: 0, won: false, seconds: 300 }).total);
  });

  it('feed sacks only give items the player lacks, rarer ones less often', () => {
    const rng = new Rng(5);
    const owned = new Set(newProfile().owned);
    const counts = [0, 0, 0, 0];
    for (let i = 0; i < 3000; i++) {
      const it = rollSack(rng, owned)!;
      expect(owned.has(it.id)).toBe(false);
      counts[it.rarity]++;
    }
    expect(counts[0]).toBeGreaterThan(counts[1]);
    expect(counts[1]).toBeGreaterThan(counts[2]);
    expect(counts[2]).toBeGreaterThan(counts[3]);
    const all = new Set(ITEMS.map((i) => i.id));
    expect(rollSack(rng, all)).toBeUndefined();
  });

  it('cleans saved profiles', () => {
    const p = cleanProfile({ xp: 1234.6, owned: ['hat_top', 'nope'], equipped: { hat: 'hat_top', face: 'hat_top', egg: 'egg_golden' }, sacks: -3 });
    expect(p.xp).toBe(1234);
    expect(p.owned).toContain('hat_top');
    expect(p.owned).not.toContain('nope');
    expect(p.equipped).toEqual({ hat: 'hat_top' });
    expect(p.sacks).toBe(0);
    expect(cleanProfile(undefined)).toEqual(newProfile());
  });

  it('gives three different challenges a day', () => {
    for (let d = 0; d < 20; d++) {
      const c = challengesFor(d);
      expect(c.length).toBe(3);
      expect(new Set(c.map((x) => x.stat)).size).toBe(3);
      for (const x of c) expect(CHALLENGES).toContain(x);
    }
  });
});
