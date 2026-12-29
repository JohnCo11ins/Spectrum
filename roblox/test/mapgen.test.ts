import { describe, expect, it } from 'vitest';
import { EDGE_WALL, FAR_HILL, GROUND_REACH } from '../src/shared/faroff';
import { clash, footprint, propGap } from '../src/shared/footprint';
import { ROCK_REACH, heightAt, planFarm, slopeAt, waterLevel, type FarmPlan } from '../src/shared/mapgen';
import { planMountain } from '../src/shared/mountain';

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

describe('farm layout (launch audit, Dec 2026)', () => {
  const OPTS = [
    { teams: 1, spawnsPerTeam: 24 },
    { half: 420, teams: 2, spawnsPerTeam: 8 },
    { half: 480, teams: 1, spawnsPerTeam: 24 },
    { half: 540, teams: 2, spawnsPerTeam: 16, homeBarns: true },
  ];
  const farms: FarmPlan[] = [];
  for (const o of OPTS) for (let seed = 1; seed <= 40; seed++) farms.push(planFarm(seed, o));
  const where = (p: FarmPlan) => `seed ${p.seed} half ${p.half}`;
  const solid = new Set(['barn', 'silo', 'coop', 'homeBarn', 'farmhouse', 'greenhouse', 'windmill', 'arch', 'haystack', 'tractor', 'combine', 'truck', 'fence', 'clutter']);

  it('far hills stand wholly beyond the ground, on farms and on the mountain', () => {
    for (const p of [...farms, planMountain(3), planMountain(8)]) {
      const l = p.half * GROUND_REACH;
      const out = (x: number, z: number) => Math.hypot(Math.max(Math.abs(x) - l, 0), Math.max(Math.abs(z) - l, 0));
      for (const h of p.backdrop) {
        if (h.kind !== 'hill') continue;
        expect(out(h.x, h.z), where(p)).toBeGreaterThanOrEqual(FAR_HILL.big * h.scale);
        expect(out(h.x + FAR_HILL.dx, h.z + FAR_HILL.dz), where(p)).toBeGreaterThanOrEqual(FAR_HILL.small * h.scale);
      }
    }
  });

  it('no building, vehicle or piece of cover stands in another', () => {
    for (const p of farms) {
      const all = p.props.filter((x) => solid.has(x.kind));
      all.forEach((a, i) => {
        for (let j = i + 1; j < all.length; j++) {
          const b = all[j];
          if (clash(a, footprint(a), b, footprint(b), 0)) throw new Error(`${where(p)}: ${a.kind} in ${b.kind} at ${a.x}, ${a.z}`);
        }
      });
    }
  });

  it('paths, rocks, loot and starting places keep out of the walls', () => {
    for (const p of farms) {
      const walls = p.props.filter((x) => solid.has(x.kind));
      for (const path of p.paths)
        for (let i = 1; i < path.length; i++)
          for (let k = 0; k <= 10; k++) {
            const x = path[i - 1].x + ((path[i].x - path[i - 1].x) * k) / 10;
            const z = path[i - 1].z + ((path[i].z - path[i - 1].z) * k) / 10;
            if (propGap(walls, x, z, 3) < 3) throw new Error(`${where(p)}: path at ${x}, ${z} through ${walls.find((w) => propGap([w], x, z, 3) < 3)!.kind}`);
          }
      for (const r of p.rocks) expect(propGap(p.props, r.x, r.z, 20), where(p)).toBeGreaterThanOrEqual(ROCK_REACH[r.size - 1]);
      // A barn's doors stand open; everything else is shut.
      const shut = p.props.filter((x) => x.kind !== 'barn');
      for (const l of p.loot) expect(propGap(shut, l.x, l.z, 3), where(p)).toBeGreaterThanOrEqual(3);
      for (const list of p.spawns) for (const s of list) if (s.y === undefined) expect(propGap(p.props, s.x, s.z, 3), where(p)).toBeGreaterThanOrEqual(3);
    }
  });

  it('team homes face the middle of the farm, on level ground', () => {
    for (const p of farms)
      p.flagBases.forEach((b) => {
        const home = p.props.find((x) => (x.kind === 'coop' || x.kind === 'homeBarn') && x.x === b.x && x.z === b.z)!;
        const ahead = (-Math.sin(home.yaw) * -b.x + -Math.cos(home.yaw) * -b.z) / Math.hypot(b.x, b.z);
        expect(ahead, where(p)).toBeGreaterThan(0.99);
      });
  });

  it('a King of the Haystack stack and its ramp stand on flat ground', () => {
    for (const p of farms)
      for (const h of p.props.filter((x) => x.kind === 'haystack' && x.scale > 2)) {
        const y = heightAt(p, h.x, h.z);
        const at = (lz: number, lx: number) => heightAt(p, h.x + lx * Math.cos(h.yaw) + lz * Math.sin(h.yaw), h.z - lx * Math.sin(h.yaw) + lz * Math.cos(h.yaw));
        for (const [lz, lx] of [[-37, 0], [-19, 0], [19, 0], [0, 19], [0, -19]]) expect(Math.abs(at(lz, lx) - y), where(p)).toBeLessThan(1);
      }
  });

  it('the walls round the edge stand past the last trees and before the end of the ground', () => {
    expect(EDGE_WALL).toBeLessThan(GROUND_REACH);
    for (const p of farms) for (const t of p.rimTrees) expect(Math.max(Math.abs(t.x), Math.abs(t.z)), where(p)).toBeLessThan(p.half * EDGE_WALL);
  });
});

describe('creek and pond (launch audit, Dec 2026)', () => {
  it('no water stands above the ground beside it', () => {
    let edges = 0;
    let over = 0;
    for (let seed = 1; seed <= 25; seed++) {
      const p = planFarm(seed);
      const h = p.half * 0.95;
      for (let x = -h; x < h; x += 9)
        for (let z = -h; z < h; z += 9) {
          const w = waterLevel(p, x, z);
          if (w === undefined || heightAt(p, x, z) > w) continue;
          for (const [dx, dz] of [[4, 0], [-4, 0], [0, 4], [0, -4]]) {
            if (waterLevel(p, x + dx, z + dz) !== undefined) continue;
            edges++;
            if (w - heightAt(p, x + dx, z + dz) > 0.75) over++;
          }
        }
    }
    expect(edges).toBeGreaterThan(200);
    expect(over / edges).toBeLessThan(0.05);
  });
});
