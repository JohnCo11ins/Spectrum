import { describe, expect, it } from 'vitest';
import { CTF_MAPS, Maps, loadMap, mapDef, mapIdFor, variantFor } from '../src/index.js';

const flagGap = (id: string) => {
  const m = loadMap(mapDef(id)!);
  const [a, b] = m.structures.filter((s) => s.kind === 'flag');
  return Math.hypot(a!.position[0] - b!.position[0], a!.position[2] - b!.position[2]);
};

describe('player-count variants', () => {
  it('sizes a map for the server: 16, 32 (as authored) and 64', () => {
    expect(variantFor(12)).toBe('16');
    expect(variantFor(32)).toBe('32');
    expect(variantFor(64)).toBe('64');
    expect(mapIdFor(Maps.ctf_frostline!, 16)).toBe('ctf_frostline@16');
    expect(mapIdFor(Maps.ctf_frostline!, 32)).toBe('ctf_frostline');
    expect(mapIdFor(Maps.test_terrain!, 16)).toBe('test_terrain'); // no variants
    expect(mapDef('ctf_frostline@32')).toBeUndefined();
    expect(mapDef('ctf_frostline@99')).toBeUndefined();
    expect(mapDef('test_terrain@16')).toBeUndefined();
  });

  it('ships five CTF maps, each with 16- and 64-player layouts', () => {
    const shipping = CTF_MAPS.filter((id) => id.startsWith('ctf_'));
    expect(shipping).toEqual([
      'ctf_frostline',
      'ctf_emberfall',
      'ctf_verdance',
      'ctf_duskreach',
      'ctf_cluckridge',
    ]);
    for (const id of shipping) {
      expect(Maps[id]!.variants?.['16'], id).toBeDefined();
      expect(Maps[id]!.variants?.['64'], id).toBeDefined();
      const m = loadMap(Maps[id]!);
      for (const s of m.spawns)
        expect(m.terrain.slope(s.position[0], s.position[2]), id).toBeLessThan(0.35);
    }
  });

  for (const id of CTF_MAPS) {
    const def = Maps[id]!;
    for (const v of ['16', '64'] as const) {
      if (!def.variants?.[v]) continue;
      it(`${id}@${v}: loads, moves the flags, keeps spawns flat and routes between the bases`, () => {
        const vid = `${id}@${v}`;
        const m = loadMap(mapDef(vid)!);
        expect(m.def.id).toBe(vid);
        const gap = flagGap(vid);
        const authored = flagGap(id);
        if (v === '16') expect(gap).toBeLessThan(authored * 0.85);
        else expect(gap).toBeGreaterThan(authored * 1.05);
        // Spawns on the base pad: flat ground, inside the mountain ring.
        const border = m.def.terrain.border.width;
        const half = m.def.terrain.size / 2 - border;
        for (const s of m.spawns) {
          expect(Math.abs(s.position[0])).toBeLessThan(half);
          expect(Math.abs(s.position[2])).toBeLessThan(half);
          expect(m.terrain.slope(s.position[0], s.position[2])).toBeLessThan(0.35);
        }
        // Bot routes run from one base to the other.
        for (const r of m.def.botRoutes ?? []) {
          const [x0, z0] = r.points[0]!;
          const [x1, z1] = r.points[r.points.length - 1]!;
          const c0 = m.def.bases[0]!.center;
          const c1 = m.def.bases[1]!.center;
          expect(Math.hypot(x0 - c0[0], z0 - c0[1])).toBeLessThan(1);
          expect(Math.hypot(x1 - c1[0], z1 - c1[1])).toBeLessThan(1);
        }
        // A different map: a different checksum (clients can't join with the wrong one).
        expect(m.checksum).not.toBe(loadMap(def).checksum);
      });
    }
  }
});
