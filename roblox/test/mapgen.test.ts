import { describe, expect, it } from 'vitest';
import { heightAt, planFarm, slopeAt } from '../src/shared/mapgen';

describe('farm generator', () => {
  it('is deterministic per seed and varies across seeds', () => {
    expect(planFarm(42)).toEqual(planFarm(42));
    const a = planFarm(1);
    const b = planFarm(2);
    expect(a.props).not.toEqual(b.props);
  });

  it('places everything the modes need, inside the farm', () => {
    for (let seed = 1; seed <= 25; seed++) {
      const p = planFarm(seed);
      expect(p.flagBases.length).toBe(2);
      expect(p.spawns.length).toBe(2);
      expect(p.spawns[0].length).toBe(8);
      expect(p.hillSites.length).toBeGreaterThanOrEqual(3);
      expect(p.loot.length).toBeGreaterThanOrEqual(30);
      expect(p.props.some((x) => x.kind === 'barn')).toBe(true);
      expect(p.props.some((x) => x.kind === 'windmill')).toBe(true);
      for (const x of p.props) {
        expect(Math.abs(x.x)).toBeLessThan(p.half);
        expect(Math.abs(x.z)).toBeLessThan(p.half);
      }
      expect(p.clock).toBeGreaterThan(5);
      expect(p.clock).toBeLessThan(21);
    }
  });

  it('smaller farms for smaller modes still hold everything (UX audit G18)', () => {
    for (const half of [420, 480, 540]) {
      for (let seed = 1; seed <= 25; seed++) {
        const p = planFarm(seed, { half, teams: 2, spawnsPerTeam: 8, homeBarns: true });
        expect(p.half).toBe(half);
        expect(p.flagBases.length).toBe(2);
        expect(p.spawns[0].length).toBe(8);
        expect(p.spawns[1].length).toBe(8);
        expect(p.hillSites.length).toBeGreaterThanOrEqual(3);
        for (const x of p.props) {
          expect(Math.abs(x.x)).toBeLessThan(p.half);
          expect(Math.abs(x.z)).toBeLessThan(p.half);
        }
      }
    }
  });

  it('battle royale spreads spawns across the farm', () => {
    const p = planFarm(9, { teams: 24, spawnsPerTeam: 1 });
    expect(p.spawns.length).toBe(24);
  });

  it('rolling hills: varied but mostly slidable, not cliffs', () => {
    const p = planFarm(11);
    let min = Infinity;
    let max = -Infinity;
    let steep = 0;
    let n = 0;
    for (let x = -400; x <= 400; x += 25)
      for (let z = -400; z <= 400; z += 25) {
        const h = heightAt(p, x, z);
        min = Math.min(min, h);
        max = Math.max(max, h);
        if (slopeAt(p, x, z) > 40) steep++;
        n++;
      }
    expect(max - min).toBeGreaterThan(15);
    expect(steep / n).toBeLessThan(0.05);
  });
});
