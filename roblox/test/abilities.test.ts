import { kitOf } from '../src/shared/kits';
import { describe, expect, it } from 'vitest';
import {
  ABILITIES, DASH_SPEED, DOOR_SIZE, MUD_RUSH, RUSH_SPEED, abilityReady, crossesDoor, dashEnd, dashVelocity, othersSide, readiness, rushThrow, vanished,
} from '../src/shared/abilities';
import { ANIMALS, ANIMAL_IDS } from '../src/shared/animals';
import { cleanProfile, roundXp } from '../src/shared/cosmetics';
import {
  HEROES, SPOTLIGHT_XP, heroLevel, heroNeed, heroPoints, heroShares, heroTenths, newHeroRecord, nextTrim, spotlight, teamHint, trimAt,
} from '../src/shared/heroes';
import { WEAPON_IDS } from '../src/shared/weapons';

describe('hero abilities (AAA audit phase 5)', () => {
  it('gives every hero one of their own, with a fair wait', () => {
    expect(new Set(ANIMAL_IDS.map((id) => ABILITIES[id].id)).size).toBe(ANIMAL_IDS.length);
    for (const id of ANIMAL_IDS) {
      const a = ABILITIES[id];
      // Away for longer than it is on, always.
      expect(a.cooldown).toBeGreaterThanOrEqual(a.seconds * 3);
      expect(a.cooldown).toBeLessThanOrEqual(20);
      expect(a.line.length).toBeLessThan(110);
    }
    expect(ABILITIES.Violet).toMatchObject({ id: 'vanish', seconds: 4 });
  });

  it('counts the wait', () => {
    expect(abilityReady(10, undefined)).toBe(true);
    expect(abilityReady(10, 10.1)).toBe(false);
    expect(abilityReady(10, 10.1, 0.12)).toBe(true);
    expect(readiness(10, undefined, 8)).toBe(1);
    expect(readiness(10, 18, 8)).toBe(0);
    expect(readiness(14, 18, 8)).toBeCloseTo(0.5);
    expect(readiness(30, 18, 8)).toBe(1);
  });

  it('dashes fast, then ends, and less far with an egg', () => {
    const [x, y] = dashVelocity(1, 0, 0, true);
    expect(x).toBe(DASH_SPEED);
    expect(y).toBeGreaterThan(0);
    expect(dashVelocity(1, 0, 0, false, 0.5)[0]).toBe(DASH_SPEED / 2);
    expect(dashEnd(x)).toBeLessThan(x * 0.6);
    // About the length of a barn, not the length of the farm.
    expect(DASH_SPEED * ABILITIES.Chicken.seconds).toBeLessThan(32);
    expect(RUSH_SPEED).toBeGreaterThan(ANIMALS.Pig.walkSpeed * 2);
  });

  it('throws enemies out to their own side of a rush', () => {
    const [lx] = rushThrow(-2, -3, 0, -1);
    const [rx, rz] = rushThrow(2, -3, 0, -1);
    expect(lx).toBeLessThan(0);
    expect(rx).toBeGreaterThan(0);
    expect(rz).toBeLessThan(0);
    const [ax, az] = rushThrow(0, -3, 0, -1);
    expect(Math.hypot(ax, az)).toBeCloseTo(1);
    // A shove, not a knockout.
    expect(MUD_RUSH.directDamage).toBeLessThan(ANIMALS.Chicken.health / 3);
    expect(WEAPON_IDS as readonly string[]).not.toContain(MUD_RUSH.id);
  });

  it('stops what crosses the door and nothing beside it', () => {
    expect(crossesDoor([0, 0, -5], [0, 0, 5])).toBe(true);
    expect(crossesDoor([0, 0, -5], [0, 0, -1])).toBe(false);
    expect(crossesDoor([DOOR_SIZE[0], 0, -5], [DOOR_SIZE[0], 0, 5])).toBe(false);
    expect(crossesDoor([0, 20, -5], [0, 0, 5])).toBe(false);
  });

  it('knows whose door and mud it is', () => {
    expect(othersSide(7, -1, 7, -1)).toBe(false);
    expect(othersSide(8, 1, 7, 1)).toBe(false);
    expect(othersSide(8, 0, 7, 1)).toBe(true);
    // Free-for-all: everyone else's.
    expect(othersSide(8, -1, 7, -1)).toBe(true);
  });

  it('keeps a vanished animal hidden only until its time is up', () => {
    expect(vanished(10, 14)).toBe(true);
    expect(vanished(14, 14)).toBe(false);
    expect(vanished(10, undefined)).toBe(false);
  });
});

describe('who each hero is (AAA audit phase 5)', () => {
  it('says three sentences, and names a rival other than themselves', () => {
    for (const id of ANIMAL_IDS) {
      expect(HEROES[id].story.split(/\.(?:\s|$)/).filter((x) => x !== '')).toHaveLength(3);
      expect(HEROES[id].rival).not.toBe(id);
    }
  });

  it('only claims what the numbers say', () => {
    const top = (i: number) => ANIMAL_IDS.reduce((a, b) => (heroShares(b)[i] > heroShares(a)[i] ? b : a));
    expect(top(0)).toBe('Cow');
    expect(top(1)).toBe('Chicken');
    const least = ANIMAL_IDS.reduce((a, b) => (ANIMALS[b].health < ANIMALS[a].health ? b : a));
    expect(HEROES[least].weak[0]).toContain('Least health');
    const slow = ANIMAL_IDS.reduce((a, b) => (ANIMALS[b].walkSpeed < ANIMALS[a].walkSpeed ? b : a));
    expect(HEROES[slow].weak[0]).toContain('Slowest');
    const words: [RegExp, (id: (typeof ANIMAL_IDS)[number]) => boolean][] = [
      [/Energy weapons hurt more/, (id) => ANIMALS[id].takeEnergy > 1],
      [/[Bb]lasts hurt/, (id) => ANIMALS[id].takeExplosive > 1],
      [/Shrugs off bullets/, (id) => ANIMALS[id].takeBullet < 1],
      [/bullets hurt more/, (id) => ANIMALS[id].takeBullet > 1],
    ];
    for (const id of ANIMAL_IDS)
      for (const line of [...HEROES[id].good, ...HEROES[id].weak])
        for (const [re, ok] of words) if (re.test(line)) expect(ok(id), `${id}: ${line}`).toBe(true);
    for (const id of ANIMAL_IDS) for (const t of heroTenths(id)) expect(t).toBeGreaterThanOrEqual(1);
  });

  it('hints at what a team is missing, once', () => {
    expect(teamHint([{ hero: 'Cow' }])).toBeUndefined();
    // The healer carries the Patch Can in their kit; until that hero is in the game there is no hint for one.
    const healer = ANIMAL_IDS.find((id) => kitOf(id).includes('PatchCan'));
    if (healer) {
      expect(teamHint([{ hero: 'Cow' }, { hero: 'Pig' }])).toContain('healer');
      expect(teamHint([{ hero: healer }, { hero: 'Pig' }])).toContain('tank');
      expect(teamHint([{ hero: 'Cow' }, { hero: healer }])).toBeUndefined();
    } else {
      expect(teamHint([{ hero: 'Violet' }, { hero: 'Pig' }])).toContain('tank');
      expect(teamHint([{ hero: 'Cow' }, { hero: 'Pig' }])).toBeUndefined();
    }
    expect(WEAPON_IDS as readonly string[]).toContain('PatchCan');
  });

  it('levels up with play, and gives trims on the way', () => {
    expect(heroLevel(0)).toMatchObject({ level: 1, into: 0 });
    expect(heroLevel(heroNeed(1)).level).toBe(2);
    let last = 0;
    for (let p = 0; p < 20000; p += 50) {
      const l = heroLevel(p).level;
      expect(l).toBeGreaterThanOrEqual(last);
      last = l;
    }
    expect(last).toBe(50);
    expect(heroPoints({ time: 600, matches: 1, wins: 1, kos: 5 })).toBe(35);
    expect([1, 5, 12, 25].map(trimAt)).toEqual(['none', 'bronze', 'silver', 'gold']);
    expect(nextTrim(1)).toEqual(['bronze', 5]);
    expect(nextTrim(25)).toBeUndefined();
  });

  it('puts each hero in the spotlight in turn, and pays for it', () => {
    expect(new Set([0, 1, 2, 3, 4].map((d) => spotlight(20000 + d))).size).toBe(ANIMAL_IDS.length);
    const r = { knockouts: 0, score: 0, won: false, seconds: 300 };
    expect(roundXp({ ...r, spotlight: true }).total - roundXp(r).total).toBe(SPOTLIGHT_XP);
  });

  it('saves the record for each hero, and starts old saves from the matches played', () => {
    expect(cleanProfile({ xp: 5, heroes: { Pig: { time: 12.7, kos: 3, wins: 'x' }, Goat: { time: 4 } } }).heroes).toEqual({ Pig: { time: 12, matches: 0, wins: 0, kos: 3 } });
    expect(cleanProfile({ xp: 5, stats: { animals: { Cow: 9 } } }).heroes).toEqual({ Cow: { ...newHeroRecord(), matches: 9 } });
    const again = cleanProfile(cleanProfile({ xp: 5, heroes: { Pig: { time: 12, kos: 3 } }, spotlightDay: 20000 }));
    expect(again.heroes.Pig.kos).toBe(3);
    expect(again.spotlightDay).toBe(20000);
  });
});
