import { describe, expect, it } from 'vitest';
import { heightAt } from '../src/shared/mapgen';
import { BOULDER_SPREAD, CAMP_ROOM, FENCE_R, KILL_ZONE_R, PAD_R, cragWeight, groundSpread, planMountain, onHelipad, TOP_Y, PAD_UP } from '../src/shared/mountain';

const SEEDS = [1, 7, 42, 1234, 99999];

describe('Chopper Hill dressing (remediation phase 3)', () => {
  for (const seed of SEEDS) {
    const plan = planMountain(seed);
    const m = plan.mountain!;

    it(`seed ${seed}: outcrops sit between the trails, never on one`, () => {
      expect(m.crags.length).toBeGreaterThanOrEqual(3);
      for (const t of m.trails) for (const p of t) expect(cragWeight(m.crags, p.x, p.z)).toBe(0);
    });

    it(`seed ${seed}: outcrops make sheer faces (some steep steps on the slope)`, () => {
      let steep = 0;
      for (const c of m.crags)
        for (let r = c.r0 + 30; r < c.r1 - 30; r += 1) {
          const x = Math.cos(c.a) * r;
          const z = Math.sin(c.a) * r;
          const drop = heightAt(plan, x, z) - heightAt(plan, Math.cos(c.a) * (r + 1), Math.sin(c.a) * (r + 1));
          if (drop > 1.5) steep++;
        }
      expect(steep).toBeGreaterThan(m.crags.length * 3);
    });

    it(`seed ${seed}: boulders lie on the outcrops' ledges, not on their rock faces`, () => {
      const onCrags = plan.rocks.filter((r) => cragWeight(m.crags, r.x, r.z) > 0.5 && r.size === 3);
      expect(onCrags.length).toBeGreaterThan(0);
      for (const r of onCrags) expect(groundSpread(seed, m.ridge, m.crags, r.x, r.z, r.size * 2)).toBeLessThanOrEqual(BOULDER_SPREAD[r.size - 1]);
    });

    it(`seed ${seed}: stumps fill the kill zone, apart from each other`, () => {
      expect(m.stumps.length).toBeGreaterThan(30);
      for (const s of m.stumps) {
        const r = Math.sqrt(s.x * s.x + s.z * s.z);
        expect(r).toBeGreaterThan(FENCE_R + 5);
        expect(r).toBeLessThan(KILL_ZONE_R);
      }
      expect(m.stumps.some((s) => s.log)).toBe(true);
    });

    it(`seed ${seed}: the camp has every piece, off the pad, the spawns and each other`, () => {
      const kinds = new Set(m.camp.map((p) => p.kind));
      for (const k of ['tower', 'generator', 'crates', 'barrels', 'sandbags']) expect(kinds.has(k as never)).toBe(true);
      expect(m.camp.filter((p) => p.kind === 'sandbags').length).toBeGreaterThanOrEqual(3);
      for (const p of m.camp) {
        const r = Math.sqrt(p.x * p.x + p.z * p.z);
        expect(r).toBeGreaterThan(PAD_R + CAMP_ROOM[p.kind]);
        expect(r + CAMP_ROOM[p.kind]).toBeLessThan(FENCE_R - 4);
        for (const s of plan.spawns[0]) expect(Math.hypot(s.x - p.x, s.z - p.z)).toBeGreaterThan(CAMP_ROOM[p.kind] + 2);
        for (const q of m.camp) if (q !== p) expect(Math.hypot(q.x - p.x, q.z - p.z)).toBeGreaterThan(CAMP_ROOM[p.kind] + CAMP_ROOM[q.kind]);
      }
    });

    it(`seed ${seed}: sandbags face out at the fence`, () => {
      for (const p of m.camp.filter((q) => q.kind === 'sandbags')) {
        const look = { x: -Math.sin(p.yaw), z: -Math.cos(p.yaw) };
        const r = Math.hypot(p.x, p.z);
        expect((look.x * p.x + look.z * p.z) / r).toBeGreaterThan(0.95);
      }
    });
  }

  it('a denser forest than before', () => {
    const trees = planMountain(42).props.filter((p) => p.kind === 'tree');
    expect(trees.length).toBeGreaterThan(450);
  });
});

describe('getting aboard', () => {
  it('counts whoever is on the pad or hopping over it, and nobody beside it', () => {
    expect(onHelipad(0, TOP_Y, 0)).toBe(true);
    expect(onHelipad(PAD_R, TOP_Y + PAD_UP - 5, 0)).toBe(true);
    expect(onHelipad(PAD_R + 5, TOP_Y, 0)).toBe(false);
    expect(onHelipad(0, TOP_Y + PAD_UP + 5, 0)).toBe(false);
  });
});
