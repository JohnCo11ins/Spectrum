import { afterEach, describe, expect, it } from 'vitest';
import {
  Maps,
  Rng,
  WEAPONS,
  loadMap,
  setProjectileBroadPhase,
  stepProjectile,
  worldFromMap,
  type Projectile,
  type Target,
} from '../src/index.js';

const map = loadMap(Maps.test_terrain!);
const world = worldFromMap(map);
const DT = 1 / 60;

afterEach(() => setProjectileBroadPhase(true));

/** Fly a projectile to the end, recording every impact field, with or without the broad phase. */
function fly(p0: Projectile, targets: Target[], broad: boolean): string {
  setProjectileBroadPhase(broad);
  const p = { ...p0 };
  const out: string[] = [];
  for (let i = 0; i < 400 && p.alive; i++) {
    const hit = stepProjectile(p, world, targets, DT);
    if (hit) out.push(`${i}:${hit.direct}:${hit.x}:${hit.y}:${hit.z}:${hit.expired}`);
  }
  return out.join('|') + `#${p.x},${p.y},${p.z}`;
}

describe('projectile broad phase', () => {
  it('changes no result: every weapon, random shots among random players', () => {
    const rng = new Rng(9001);
    const r = (a: number, b: number) => a + (b - a) * rng.next();
    const spawn = map.spawns[0]!.position;
    let directHits = 0;
    let shots = 0;
    for (let round = 0; round < 60; round++) {
      // 40 players scattered around the spawn, some in the air, a few dead.
      const targets: Target[] = Array.from({ length: 40 }, (_, i) => ({
        id: i + 1,
        x: spawn[0] + r(-25, 25),
        y: spawn[1] + r(-2, 30),
        z: spawn[2] + r(-25, 25),
        radius: r(0.4, 1.2),
        height: r(1.6, 3),
        alive: rng.next() > 0.1,
        mass: 90,
      }));
      for (const [weapon, def] of WEAPONS.entries()) {
        if (!def || def.projectileSpeed <= 0) continue;
        const dx = r(-1, 1);
        const dy = r(-0.4, 0.6);
        const dz = r(-1, 1);
        const len = Math.hypot(dx, dy, dz);
        const p: Projectile = {
          id: round * 100 + weapon,
          owner: 1,
          weapon,
          x: spawn[0] + r(-10, 10),
          y: spawn[1] + r(1, 12),
          z: spawn[2] + r(-10, 10),
          vx: (dx / len) * def.projectileSpeed,
          vy: (dy / len) * def.projectileSpeed,
          vz: (dz / len) * def.projectileSpeed,
          age: 0,
          alive: true,
        };
        const exact = fly(p, targets, false);
        const fast = fly(p, targets, true);
        expect(fast).toBe(exact);
        shots++;
        if (/^\d+:([1-9]\d*):/.test(exact)) directHits++;
      }
    }
    // The fuzz must actually exercise hits, not only misses.
    expect(shots).toBeGreaterThan(300);
    expect(directHits).toBeGreaterThan(50);
  });
});
