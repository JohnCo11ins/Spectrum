import { describe, expect, it } from 'vitest';
import { mapOf } from '../src/shared/farmmap';
import { goalNow, type GoalFacts } from '../src/shared/goal';
import { CHUNK_HOLD, aroundYou, distanceText, healthBand, hitHeight, markFade, stepChunk, steppedShare, streakName } from '../src/shared/hud';
import { planFarm } from '../src/shared/mapgen';

describe('in-match numbers (AAA audit, phase 4)', () => {
  it('shows distances in metres', () => {
    expect(distanceText(0)).toBe('0 m');
    expect(distanceText(100)).toBe('28 m');
  });

  it('holds lost health as a chunk, then drains it and never past the health left', () => {
    expect(stepChunk(1, 0.6, CHUNK_HOLD - 0.1, 0.05)).toBe(1);
    const a = stepChunk(1, 0.6, CHUNK_HOLD + 0.1, 0.05);
    expect(a).toBeLessThan(1);
    expect(a).toBeGreaterThan(0.6);
    expect(stepChunk(0.61, 0.6, 2, 1)).toBe(0.6);
    expect(stepChunk(0.5, 0.8, 0, 0.1)).toBe(0.8);
  });

  it('shortens in steps and is only empty when they are out', () => {
    expect(steppedShare(1)).toBe(1);
    expect(steppedShare(0.01)).toBeCloseTo(0.1);
    expect(steppedShare(0.7)).toBeCloseTo(0.7);
    expect(steppedShare(0)).toBe(0);
    expect([healthBand(0.9), healthBand(0.5), healthBand(0.2)]).toEqual([0, 1, 2]);
  });

  it('names every streak up to ten, then counts', () => {
    const names = [2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => streakName(n));
    expect(new Set(names).size).toBe(9);
    expect(streakName(10)).toBe('UNSTOPPABLE!');
    expect(streakName(14)).toBe('UNSTOPPABLE! 14 IN A ROW');
  });

  it('tells hits from above and below', () => {
    expect(hitHeight(60, 40)).toBe('up');
    expect(hitHeight(-60, 40)).toBe('down');
    expect(hitHeight(5, 80)).toBeUndefined();
  });

  it('turns the round map so ahead is up', () => {
    // Facing east (+X), something to the east is straight up the map.
    const [x, y] = aroundYou(10, 0, Math.PI / 2);
    expect(x).toBeCloseTo(0);
    expect(y).toBeCloseTo(-10);
    // Facing north, east is to the right.
    expect(aroundYou(10, 0, 0)[0]).toBeCloseTo(10);
    expect(markFade(5)).toBe(1);
    expect(markFade(0.25)).toBe(0.25);
  });
});

describe('what to do now', () => {
  const base: GoalFacts = { objective: 'knockouts', teams: 2, overtime: false, myTeam: 1, mine: 0, limit: 40, holder: -1, moveIn: 99, ownEgg: 'home', carrying: false, needOwnEgg: false, outside: false, closing: false };
  const say = (f: Partial<GoalFacts>) => goalNow({ ...base, ...f })[0];

  it('follows the heist', () => {
    expect(say({ objective: 'flag' })).toBe('Steal their egg');
    expect(say({ objective: 'flag', carrying: true, ownEgg: 'carried' })).toBe('Take the egg home');
    expect(say({ objective: 'flag', carrying: true, ownEgg: 'carried', needOwnEgg: true })).toBe('Get your own egg back first');
    expect(say({ objective: 'flag', ownEgg: 'dropped' })).toBe('Touch your egg to send it home');
    expect(say({ objective: 'flag', runner: 'Gravy' })).toBe('Cover Gravy');
  });

  it('follows the haystack, the twister and the last knockout', () => {
    expect(say({ objective: 'hill', holder: 1 })).toBe('Hold the haystack');
    expect(say({ objective: 'hill', holder: 0 })).toBe('Take the haystack back');
    expect(say({ objective: 'hill', holder: -1 })).toBe('Get to the haystack');
    expect(say({ objective: 'survival', outside: true, closing: true })).toBe('Get inside the circle');
    expect(say({ mine: 39 })).toBe('One more knockout wins it');
  });
});

describe('the farm map', () => {
  it('keeps every building on the farm, names them apart and fits in an attribute', () => {
    for (const seed of [1, 2, 3, 40, 77])
      for (const homeBarns of [false, true]) {
        const map = mapOf(planFarm(seed, { homeBarns }));
        expect(map.places.length).toBeGreaterThan(3);
        const names = map.places.filter((p) => p.kind !== 'home' && p.name !== '').map((p) => p.name);
        expect(new Set(names).size).toBe(names.length);
        for (const p of map.places) expect(Math.max(Math.abs(p.x), Math.abs(p.z))).toBeLessThanOrEqual(map.half);
        expect(map.places.filter((p) => p.team !== undefined).length).toBe(homeBarns ? 2 : 0);
        expect(JSON.stringify(map).length).toBeLessThan(20000);
      }
  });
});
