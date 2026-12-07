import { describe, expect, it } from 'vitest';
import {
  Heightfield,
  Maps,
  dmath,
  generateTerrain,
  loadMap,
  validateMapDef,
  type MapDef,
} from '../src/index.js';

const def = Maps.test_terrain!;
const map = loadMap(def);

describe('Heightfield', () => {
  it('samples bilinearly between vertices', () => {
    const hf = new Heightfield(8, 4);
    // 3x3 verts; set centre vertex to 4
    hf.heights[4] = 4;
    expect(hf.sample(0, 0)).toBe(4);
    expect(hf.sample(2, 0)).toBe(2);
    expect(hf.sample(-4, -4)).toBe(0);
    expect(hf.sample(-100, 0)).toBe(0); // clamps
  });
  it('computes slope of a known plane', () => {
    const hf = new Heightfield(64, 4);
    for (let j = 0; j < hf.verts; j++)
      for (let i = 0; i < hf.verts; i++) hf.heights[j * hf.verts + i] = hf.vertexX(i) * 0.5;
    expect(hf.slope(0, 0) * dmath.RAD2DEG).toBeCloseTo(Math.atan(0.5) * dmath.RAD2DEG, 3);
  });
});

describe('test terrain', () => {
  it('is 2 km with the expected grid', () => {
    expect(map.terrain.size).toBe(2048);
    expect(map.terrain.verts).toBe(513);
  });

  it('generates identical bytes every time (determinism)', () => {
    const again = generateTerrain(def.terrain);
    expect(again.checksum()).toBe(map.checksum);
  });

  it('checksum is pinned (update deliberately when the map changes)', () => {
    expect(map.checksum.toString(16)).toMatchSnapshot();
  });

  it('has no NaNs and a sensible height range', () => {
    for (const h of map.terrain.heights) expect(Number.isFinite(h)).toBe(true);
    const { min, max } = map.terrain.minMax();
    expect(min).toBeGreaterThan(-20);
    expect(max).toBeLessThan(500);
  });

  it('slope gallery has slopes of the designed angles', () => {
    const slopes = def.terrain.features.filter((f) => f.type === 'slope');
    expect(slopes.map((s) => s.angleDeg)).toEqual([10, 20, 30, 40]);
    for (const s of slopes) {
      // sample the middle of the ramp
      const x = s.x + s.length / 2;
      const measured = map.terrain.slope(x, s.z) * dmath.RAD2DEG;
      expect(Math.abs(measured - s.angleDeg)).toBeLessThan(1.0);
    }
  });

  it('base plateaus are flat enough to build on', () => {
    for (const b of def.bases) {
      const [cx, cz] = b.center;
      for (let dx = -40; dx <= 40; dx += 10) {
        expect(map.terrain.slope(cx + dx, cz) * dmath.RAD2DEG).toBeLessThan(3);
      }
    }
  });

  it('ski run descends from start to finish', () => {
    const run = def.terrain.features.find((f) => f.type === 'skiRun')!;
    if (run.type !== 'skiRun') throw new Error('expected ski run');
    const [sx, sz] = run.points[0]!;
    const [ex, ez] = run.points[run.points.length - 1]!;
    expect(map.terrain.sample(sx, sz) - map.terrain.sample(ex, ez)).toBeGreaterThan(100);
  });

  it('border rises so players stay inside', () => {
    const centre = map.terrain.sample(0, 0);
    expect(map.terrain.sample(1000, 0)).toBeGreaterThan(centre + 150);
    expect(map.terrain.sample(0, -1000)).toBeGreaterThan(centre + 150);
  });

  it('places base blocks on the ground and spawns above ground', () => {
    expect(map.blocks.length).toBe(10);
    for (const b of map.blocks) expect(Number.isFinite(b.center[1])).toBe(true);
    for (const s of map.spawns) {
      expect(s.position[1]).toBeGreaterThan(map.terrain.sample(s.position[0], s.position[2]));
    }
  });
});

describe('map validation', () => {
  const clone = (): MapDef => JSON.parse(JSON.stringify(def)) as MapDef;
  it('rejects a map with one base', () => {
    const m = clone();
    m.bases.pop();
    expect(() => validateMapDef(m)).toThrow(/two bases/);
  });
  it('rejects a size that is not a multiple of cell', () => {
    const m = clone();
    m.terrain.size = 2050;
    m.terrain.cell = 4;
    expect(() => validateMapDef(m)).toThrow(/multiple/);
  });
});
