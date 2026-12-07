import { describe, expect, it } from 'vitest';
import { ARMOR_CLASSES, Maps, loadMap, runRoute, type RouteRun } from '../src/index.js';

/**
 * Sprint 2 exit criteria, checked on every PR:
 * - three viable lines on the route-timer map with measurably different times,
 * - 250 km/h+ is reachable without glitches (no steps below the ground, no
 *   impossible speed gains in one tick).
 */
const map = loadMap(Maps.route_timer!);
const routes = map.def.routes!;
const runs: RouteRun[] = [];
for (const armor of ARMOR_CLASSES) for (const r of routes) runs.push(runRoute(map, r, armor));

describe('route-timer map', () => {
  it('has three lines', () => {
    expect(routes.map((r) => r.name).sort()).toEqual(['Chute', 'Ridge', 'Valley']);
  });

  it.each(runs.map((r) => [r.armor, r.route, r] as const))(
    '%s finishes the %s line through its own gate without glitches',
    (_a, name, r) => {
      expect(r.finished, r.identified).toBe(true);
      expect(r.identified).toBe(name);
      expect(r.belowGround).toBe(0);
      // Gravity alone gives 9.81/60 = 0.16 m/s per tick; jets add a bit more.
      expect(r.maxSpeedJump).toBeLessThan(0.5);
    },
  );

  it.each([...ARMOR_CLASSES])('%s: line times differ by at least 3 s', (armor) => {
    const t = runs
      .filter((r) => r.armor === armor)
      .map((r) => r.timeSec)
      .sort((a, b) => a - b);
    for (let i = 1; i < t.length; i++) expect(t[i]! - t[i - 1]!).toBeGreaterThan(3);
  });

  it('a Light skier reaches 250 km/h on the Ridge', () => {
    const r = runs.find((x) => x.armor === 'Light' && x.route === 'Ridge')!;
    expect(r.maxSpeedKmh).toBeGreaterThanOrEqual(250);
  });

  it('heavier armor is slower on every line', () => {
    for (const route of routes) {
      const [l, m, h] = ARMOR_CLASSES.map(
        (a) => runs.find((x) => x.armor === a && x.route === route.name)!.timeSec,
      );
      expect(l).toBeLessThan(m!);
      expect(m).toBeLessThan(h!);
    }
  });
});
