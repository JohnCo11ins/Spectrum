import { describe, expect, it } from 'vitest';
import { heightAt } from '../src/shared/mapgen';
import { FENCE_R, KILL_ZONE_R, TOP_Y, fenceSection, planMountain } from '../src/shared/mountain';
import { FENCE_HP, Horde, ROTTERS, WAVES, waveOrder, type HordeEvent, type Rotter, type RotterKind, type Target } from '../src/shared/horde';

function stream(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
}

const plan = planMountain(77);
const flat = () => new Horde(plan.mountain!.trails, () => TOP_Y, stream(5));
const real = () => new Horde(plan.mountain!.trails, (x, z) => heightAt(plan, x, z), stream(5));

/** One of `kind`, placed at the fence section `i` (outside it), going for it. */
function atFence(h: Horde, kind: RotterKind, i: number): Rotter {
  const r = h.spawn(0, kind, 1, 1, 400)!;
  const s = fenceSection(i);
  r.state = 'fence';
  r.section = i;
  r.spot = 0;
  r.x = s.x * ((FENCE_R + 2.4) / FENCE_R);
  r.z = s.z * ((FENCE_R + 2.4) / FENCE_R);
  return r;
}

function run(h: Horde, seconds: number, targets: Target[] = []): HordeEvent[] {
  const out: HordeEvent[] = [];
  for (let t = 0; t < seconds; t += 0.1) for (const e of h.step(0.1, targets)) out.push(e);
  return out;
}

describe('wave mixes (5.13)', () => {
  it('brings in the specials a wave or two at a time, with all of them and the boss at the end', () => {
    const seen = new Set<string>();
    WAVES.forEach((w, n) => {
      const order = waveOrder(w, stream(n + 1));
      for (const [kind, count] of Object.entries(w.specials)) expect(order.filter((k) => k === kind).length).toBe(count);
      // They lead with the everyday crowd.
      expect(order.slice(0, 3).every((k) => k === 'shambler')).toBe(true);
      const fresh = Object.keys(w.specials).filter((k) => !seen.has(k));
      if (n < WAVES.length - 1) expect(fresh.length).toBeLessThanOrEqual(3);
      for (const k of Object.keys(w.specials)) seen.add(k);
    });
    const last = waveOrder(WAVES[WAVES.length - 1], stream(9));
    expect(last.filter((k) => k === 'boar').length).toBe(1);
    expect(seen.size).toBe(7);
  });
});

describe('the specials', () => {
  it('a Brute flattens a section far faster than Shamblers (5.03)', () => {
    const a = flat();
    atFence(a, 'brute', 3);
    run(a, 10);
    const b = flat();
    for (let k = 0; k < 3; k++) atFence(b, 'shambler', 3);
    run(b, 10);
    expect(a.fence[3]).toBeLessThan(FENCE_HP * 0.4);
    expect(b.fence[3]).toBeGreaterThan(FENCE_HP * 0.7);
  });

  it('a Brute goes to the front of a pile', () => {
    const h = flat();
    for (let k = 0; k < 8; k++) atFence(h, 'shambler', 5);
    const brute = atFence(h, 'brute', 5);
    run(h, 3);
    // On the ground at the wire, not up on the pile.
    expect(brute.lift).toBe(0);
    expect(Math.hypot(brute.x, brute.z) - FENCE_R).toBeLessThan(8);
  });

  it('a Climber leaps a standing fence without breaking it (5.04)', () => {
    const h = flat();
    const r = atFence(h, 'climber', 7);
    let high = 0;
    for (let t = 0; t < 4; t += 0.1) {
      h.step(0.1, []);
      high = Math.max(high, r.lift);
    }
    expect(r.state).toBe('inside');
    expect(Math.hypot(r.x, r.z)).toBeLessThan(FENCE_R);
    expect(high).toBeGreaterThan(6);
    expect(h.fence[7]).toBe(FENCE_HP);
  });

  it('a Crow hunts whoever is up in the air, and leaves the ground to the crowd at first (5.05)', () => {
    const h = real();
    const crow = h.spawn(0, 'crow', 1, 1, 10)!;
    crow.x = 120;
    crow.z = 0;
    crow.y = TOP_Y + 40;
    const ground: Target = { id: 1, x: 0, y: TOP_Y, z: 0 };
    const bites = (es: HordeEvent[]) => es.filter((e) => e.kind === 'bite').length;
    expect(bites(run(h, 8, [ground]))).toBe(0);
    const flying: Target = { id: 2, x: 40, y: TOP_Y + 30, z: 20 };
    expect(bites(run(h, 8, [ground, flying]))).toBeGreaterThan(0);
    expect(crow.state).toBe('fly');
  });

  it('a Bloater bursts beside you instead of biting, and is gone (5.06)', () => {
    const h = flat();
    const r = h.spawn(0, 'bloater', 1, 1, 10)!;
    r.state = 'inside';
    r.x = 10;
    r.z = 0;
    const es = run(h, 3, [{ id: 1, x: 0, y: TOP_Y, z: 0 }]);
    expect(es.filter((e) => e.kind === 'pop').length).toBe(1);
    expect(es.filter((e) => e.kind === 'bite').length).toBe(0);
    expect(h.size()).toBe(0);
  });

  it('a Honker screams and the crowd near it comes for you (5.07)', () => {
    const h = real();
    const goose = h.spawn(0, 'honker', 1, 1, 10)!;
    const others = [h.spawn(0, 'shambler', 1, 1, 10)!, h.spawn(0, 'shambler', 1, 1, 10)!];
    // Someone out on the slope near them.
    const you: Target = { id: 9, x: goose.x + 50, y: goose.y, z: goose.z };
    goose.act = 0;
    const es = run(h, 1, [you]);
    expect(es.some((e) => e.kind === 'honk')).toBe(true);
    for (const o of others) {
      expect(o.state).toBe('chase');
      expect(o.target).toBe(9);
    }
  });

  it('a Spitter stops at the treeline and spits at you (5.08)', () => {
    const h = real();
    const r = h.spawn(0, 'spitter', 1, 1, 10)!;
    const es = run(h, 120, [{ id: 1, x: 0, y: TOP_Y, z: 0 }]);
    expect(es.filter((e) => e.kind === 'spit').length).toBeGreaterThan(3);
    expect(Math.hypot(r.x, r.z)).toBeGreaterThan(KILL_ZONE_R - 5);
    expect(r.state).toBe('climb');
  });

  it('the boar charges whoever gets near it (5.09)', () => {
    const h = flat();
    const r = h.spawn(0, 'boar', 1, 1, 10)!;
    r.state = 'inside';
    r.x = 40;
    r.z = 0;
    r.act = 0;
    const es = run(h, 0.5, [{ id: 1, x: 10, y: TOP_Y, z: 0 }]);
    expect(es.some((e) => e.kind === 'charge')).toBe(true);
    expect(r.x).toBeLessThan(40 - ROTTERS.boar.speed * 0.5 * 1.5);
  });

  it('a big hit staggers a Rotter, a small one only makes it flinch (5.10)', () => {
    const h = flat();
    const r = h.spawn(0, 'shambler', 1, 1, 10)!;
    r.state = 'inside';
    r.x = 40;
    r.z = 0;
    h.damage(r.id, 5);
    expect(r.flinch).toBeGreaterThan(0);
    expect(r.stagger).toBe(0);
    h.damage(r.id, r.maxHp * 0.3);
    expect(r.stagger).toBeGreaterThan(0);
    const before = r.x;
    h.step(0.1, [{ id: 1, x: 0, y: TOP_Y, z: 0 }]);
    expect(r.x).toBe(before);
  });
});
