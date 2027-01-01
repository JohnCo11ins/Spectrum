import { describe, expect, it } from 'vitest';
import { LID, cityHeight, citySolid, planCity } from '../src/shared/city';
import { HEAD, cityLook, wallRuns, type Piece } from '../src/shared/citylook';

const city = planCity(42).city!;
const look = cityLook(city, 42);

/** The corners of a piece, turned about y, then x, then z, as the game turns it. */
function corners(p: Piece): [number, number, number][] {
  const out: [number, number, number][] = [];
  for (const sx of [-0.5, 0.5]) for (const sy of [-0.5, 0.5]) for (const sz of [-0.5, 0.5]) {
    let [x, y, z] = [sx * p.w, sy * p.h, sz * p.d];
    [x, y] = [x * Math.cos(p.rz) - y * Math.sin(p.rz), x * Math.sin(p.rz) + y * Math.cos(p.rz)];
    [y, z] = [y * Math.cos(p.rx) - z * Math.sin(p.rx), y * Math.sin(p.rx) + z * Math.cos(p.rx)];
    [x, z] = [x * Math.cos(p.ry) + z * Math.sin(p.ry), -x * Math.sin(p.ry) + z * Math.cos(p.ry)];
    out.push([p.x + x, p.y + y, p.z + z]);
  }
  return out;
}
const bounds = (p: Piece) => {
  const c = corners(p);
  const of = (i: number) => [Math.min(...c.map((v) => v[i])), Math.max(...c.map((v) => v[i]))] as const;
  return { x: of(0), y: of(1), z: of(2) };
};

describe('how the city looks', () => {
  it('never puts art at player height outside a wall, the ground or the cover it dresses', () => {
    const wrong: string[] = [];
    for (const p of look.pieces) {
      const b = bounds(p);
      // (Just inside its edges: a piece that ends where its wall does is on the wall.)
      for (const x of [b.x[0] + 0.05, p.x, b.x[1] - 0.05]) for (const z of [b.z[0] + 0.05, p.z, b.z[1] - 0.05]) {
        if (Math.abs(x) > 168 || Math.abs(z) > 206 || citySolid(x, z)) continue;
        const floor = cityHeight(x, z);
        if (b.y[0] >= floor + HEAD || b.y[1] <= floor + 0.15) continue;
        // Meters and hydrants: see test/citylife.test.ts.
        if (p.of === 'kerb') continue;
        // On a wall, and thin.
        if (p.of === 'wall' && [[0.65, 0], [-0.65, 0], [0, 0.65], [0, -0.65]].some(([dx, dz]) => citySolid(x + dx, z + dz))) continue;
        if (city.cover.some((c) => Math.abs(x - c.x) <= c.w / 2 + 0.35 && Math.abs(z - c.z) <= c.d / 2 + 0.35)) continue;
        wrong.push(`${p.of} ${x.toFixed(1)},${b.y[0].toFixed(1)},${z.toFixed(1)}`);
      }
    }
    expect(wrong).toEqual([]);
  });

  it('fills each piece of cover it dresses, so nobody is hit by, or hidden behind, nothing', () => {
    for (const c of city.cover.filter((v) => look.dressed.includes(v.name))) {
      const inside = look.pieces.map(bounds).filter((b) => b.x[0] > c.x - c.w && b.x[1] < c.x + c.w && b.z[0] > c.z - c.d && b.z[1] < c.z + c.d);
      const high = c.y1 - c.y0;
      // Seen from each side: how much of the box the art covers.
      for (const side of ['x', 'z'] as const) {
        let hit = 0;
        let all = 0;
        const [mid, wide] = side === 'x' ? [c.x, c.w] : [c.z, c.d];
        for (let s = 0.05; s < 1; s += 0.1) for (let v = 0.05; v < 1; v += 0.1) {
          all++;
          const [at, y] = [mid - wide / 2 + s * wide, c.y0 + v * high];
          if (inside.some((b) => at >= b[side][0] && at <= b[side][1] && y >= b.y[0] && y <= b.y[1])) hit++;
        }
        expect(hit / all, `${c.name} from ${side}`).toBeGreaterThan(0.84);
      }
    }
  });

  it('dresses everything in the streets', () => {
    expect(city.cover.map((c) => c.name).filter((n) => !look.dressed.includes(n))).toEqual([]);
  });

  it('finishes every wall along the streets', () => {
    const runs = wallRuns(city);
    expect(runs.length).toBeGreaterThan(60);
    for (const r of runs) {
      const [x, z] = [r.x + r.nx * 0.5, r.z + r.nz * 0.5];
      expect(citySolid(x, z)).toBe(false);
      if (r.base === undefined) expect(citySolid(r.x - r.nx * 0.5, r.z - r.nz * 0.5)).toBe(true);
    }
  });

  it('keeps towers off the map, and a landmark to the north', () => {
    for (const p of look.pieces.filter((v) => v.of === 'tower')) expect(Math.max(Math.abs(p.x) - 184, Math.abs(p.z) - 222), `${p.x},${p.z}`).toBeGreaterThan(p.w / 2);
    const egg = look.pieces.filter((p) => p.of === 'landmark').pop()!;
    expect(egg.z).toBeLessThan(-250);
    expect(egg.y).toBeGreaterThan(LID * 4);
  });

  it('stays small enough for a phone, and is the same every time', () => {
    expect(look.pieces.length).toBeLessThan(6500);
    expect(look.pieces.filter((p) => p.shadow).length).toBeLessThan(500);
    expect(cityLook(city, 42)).toEqual(look);
    for (const seed of [1, 7, 99]) expect(cityLook(planCity(seed).city!, seed).pieces.length).toBeLessThan(6500);
  });
});
