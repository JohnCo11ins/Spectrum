import { describe, expect, it } from 'vitest';
import {
  CHALLENGES, FINISH_XP, FIRST_WIN_XP, GROUP_ITEM, ITEMS, PREMIUM_ROAD, RECEIPTS_KEPT, SEASON, SEASON_TIERS, SLOTS, WEEKLY, challengesFor, cleanProfile,
  defaultItem, favourite, item, itemsIn, levelOf, newProfile, resetTimes, rollSack, roundXp, weekOf, weeklyFor, xpToNext,
  rerollFor, todaysChallenges,
} from '../src/shared/cosmetics';
import { PACKS, packById } from '../src/shared/store';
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

describe('progress and the store (launch phase 8)', () => {
  it('pays for finishing, the first win of the day and VIP', () => {
    const base = { knockouts: 2, score: 0, won: true, seconds: 300 };
    const left = roundXp({ ...base, won: false, finished: false });
    expect(left.total).toBeGreaterThan(0);
    expect(left.parts.some(([n]) => n === 'Finished')).toBe(false);
    const done = roundXp(base);
    expect(done.parts.find(([n]) => n === 'Finished')?.[1]).toBe(FINISH_XP);
    expect(roundXp({ ...base, firstWin: true }).total - done.total).toBe(FIRST_WIN_XP);
    // The first-win bonus only comes with a win.
    expect(roundXp({ ...base, won: false, firstWin: true }).parts.some(([n]) => n === 'First win today')).toBe(false);
    const vip = roundXp({ ...base, vip: true });
    expect(vip.total).toBe(done.total + Math.floor(done.total * 0.1));
  });

  it('has two weekly challenges on different stats, and resets in the future', () => {
    for (let w = 0; w < 20; w++) {
      const c = weeklyFor(w);
      expect(c.length).toBe(2);
      expect(c[0].stat).not.toBe(c[1].stat);
      for (const x of c) expect(WEEKLY).toContain(x);
    }
    // Thursday 1 Jan 1970 is in week 0; Monday 5 Jan starts week 1.
    expect(weekOf(0)).toBe(0);
    expect(weekOf(3)).toBe(0);
    expect(weekOf(4)).toBe(1);
    const now = 1_800_000_000;
    const r = resetTimes(now);
    expect(r.daily).toBeGreaterThan(now);
    expect(r.daily - now).toBeLessThanOrEqual(86400);
    expect(r.weekly).toBeGreaterThan(now);
    expect(r.weekly - now).toBeLessThanOrEqual(7 * 86400);
    expect(new Date(r.weekly * 1000).getUTCDay()).toBe(1);
  });

  it('cleans the new profile fields and keeps old saves', () => {
    const old = cleanProfile({ xp: 500 });
    expect(old.stats.matches).toBe(0);
    expect(old.receipts).toEqual([]);
    const p = cleanProfile({
      stats: { knockouts: 4.6, wins: -2, weapons: { EggLauncher: 3, bad: 'x' }, animals: { Pig: 2 } },
      receipts: Array.from({ length: 150 }, (_, i) => `r${i}`),
      wprogress: { w_ko75: 10 },
      premiumClaimed: 99,
    });
    expect(p.stats.knockouts).toBe(4);
    expect(p.stats.wins).toBe(0);
    expect(p.stats.weapons).toEqual({ EggLauncher: 3 });
    expect(p.receipts.length).toBe(RECEIPTS_KEPT);
    expect(p.receipts[p.receipts.length - 1]).toBe('r149');
    expect(p.premiumClaimed).toBe(SEASON_TIERS);
    expect(favourite({ EggLauncher: 3, CornPopper: 5 })).toBe('CornPopper');
    expect(favourite({})).toBeUndefined();
  });

  it('only sells cosmetics that exist, and never feed sacks', () => {
    for (const r of PREMIUM_ROAD) expect(item(r.item!)).toBeDefined();
    for (const pack of PACKS) for (const id of pack.items) expect(item(id)).toBeDefined();
    expect(item(GROUP_ITEM)).toBeDefined();
    expect(packById(0)).toBeUndefined();
  });
});

describe('challenge swap and outfits (UX phase 7)', () => {
  it('swaps one of today\'s challenges for a different kind', () => {
    const p = cleanProfile({});
    p.day = 20000;
    const list = challengesFor(p.day);
    const swap = rerollFor(list, list[0].id, p.day)!;
    expect(swap).toBeDefined();
    expect(list.some((c) => c.stat === swap.stat)).toBe(false);
    p.rerollDay = p.day;
    p.reroll = `${list[0].id}>${swap.id}`;
    const now = todaysChallenges(p);
    expect(now[0].id).toBe(swap.id);
    expect(now.length).toBe(3);
    // A new day forgets the swap.
    p.day++;
    expect(todaysChallenges(p)).toEqual(challengesFor(p.day));
  });

  it('keeps up to ten saved outfits', () => {
    const p = cleanProfile({ outfits: ['hat=a', 5, ...Array.from({ length: 20 }, (_, i) => `o${i}`)] });
    expect(p.outfits.length).toBe(10);
    expect(p.outfits.slice(0, 3)).toEqual(['hat=a', '', 'o0']);
  });
});

describe('friends bonus (UX phase 8)', () => {
  it('adds a tenth for playing with a friend', () => {
    const alone = roundXp({ knockouts: 2, score: 0, won: false, seconds: 300 });
    const together = roundXp({ knockouts: 2, score: 0, won: false, seconds: 300, friends: true });
    const bonus = together.parts.find(([k]) => k === 'Friends bonus');
    expect(bonus?.[1]).toBe(Math.floor(alone.total * 0.1));
    expect(together.total).toBe(alone.total + bonus![1]);
  });
});
