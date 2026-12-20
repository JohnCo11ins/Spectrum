import { describe, expect, it } from 'vitest';
import { heightAt, surfaceAt } from '../src/shared/mapgen';
import { cragWeight, FENCE_R, FENCE_SECTIONS, FOOT_R, fenceSection, GATHER_R, KILL_ZONE_R, PLATEAU_R, TOP_Y, planMountain, sectionAt } from '../src/shared/mountain';
import { FENCE_HP, Horde, HordeRun, PILE_STEP, WAVES, WAVE_GRACE_SECONDS, type Target } from '../src/shared/horde';

/** A repeatable 0..1 stream for the tests. */
function stream(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
}

describe('Chopper Hill', () => {
  const plan = planMountain(1234);
  const m = plan.mountain!;

  it('has a flat top and falls away on every side', () => {
    for (const [x, z] of [[0, 0], [60, 40], [-90, 30], [0, PLATEAU_R - 1]]) expect(heightAt(plan, x, z)).toBe(TOP_Y);
    for (let a = 0; a < 8; a++) {
      const c = math.cos((a / 8) * math.pi * 2);
      const s = math.sin((a / 8) * math.pi * 2);
      let last = heightAt(plan, c * PLATEAU_R, s * PLATEAU_R);
      for (let r = PLATEAU_R + 50; r <= FOOT_R; r += 50) {
        const h = heightAt(plan, c * r, s * r);
        expect(h).toBeLessThan(last + 6);
        last = h;
      }
      expect(heightAt(plan, c * FOOT_R, s * FOOT_R)).toBeLessThan(TOP_Y - 150);
    }
  });

  it('never gets too steep to walk up, away from the rock outcrops', () => {
    let worst = 0;
    for (let a = 0; a < 64; a++)
      for (let r = PLATEAU_R; r < FOOT_R; r += 6) {
        const x = math.cos((a / 64) * math.pi * 2) * r;
        const z = math.sin((a / 64) * math.pi * 2) * r;
        // The outcrops' cliffs are meant to be sheer (plan 3.01); the trails never cross them.
        if (cragWeight(m.crags, x, z) > 0 || cragWeight(m.crags, x * 1.01, z * 1.01) > 0) continue;
        const dh = math.abs(heightAt(plan, x * 1.01, z * 1.01) - heightAt(plan, x, z));
        worst = math.max(worst, math.deg(math.atan(dh / (r * 0.01))));
      }
    expect(worst).toBeLessThan(50);
  });

  it('runs every trail from the gathering ground to just outside the fence', () => {
    expect(m.trails.length).toBe(4);
    for (const t of m.trails) {
      const first = t[0];
      const last = t[t.length - 1];
      expect(math.sqrt(first.x ** 2 + first.z ** 2)).toBeGreaterThan(GATHER_R - 5);
      const end = math.sqrt(last.x ** 2 + last.z ** 2);
      expect(end).toBeGreaterThan(FENCE_R);
      expect(end).toBeLessThan(FENCE_R + 10);
    }
  });

  it('keeps trees off the trails, out of the kill zone and apart', () => {
    const trees = plan.props.filter((p) => p.kind === 'tree');
    expect(trees.length).toBeGreaterThan(200);
    for (const t of trees) {
      expect(math.sqrt(t.x ** 2 + t.z ** 2)).toBeGreaterThanOrEqual(KILL_ZONE_R - 0.01);
      expect(surfaceAt(plan, t.x, t.z, 0, 10)).not.toBe('path');
    }
  });

  it('puts every spawn on the plateau inside the fence', () => {
    for (const s of plan.spawns[0]) expect(math.sqrt(s.x ** 2 + s.z ** 2)).toBeLessThan(FENCE_R - 20);
  });

  it('numbers fence sections all the way round', () => {
    const seen = new Set<number>();
    for (let a = 0; a < 360; a += 3) seen.add(sectionAt(math.rad(a)));
    expect(seen.size).toBe(FENCE_SECTIONS);
    expect(sectionAt(-0.01)).toBe(FENCE_SECTIONS - 1);
  });
});

describe('the Rotters', () => {
  const plan = planMountain(99);
  const ground = (x: number, z: number) => heightAt(plan, x, z);

  it('climb a trail, break the fence, and go for the player inside', () => {
    const h = new Horde(plan.mountain!.trails, ground, stream(7));
    for (let i = 0; i < 8; i++) h.spawn(0);
    const me: Target = { id: 1, x: 0, y: TOP_Y, z: 0 };
    let down = false;
    let bitten = 0;
    for (let t = 0; t < 400 && bitten === 0; t += 0.1) {
      for (const e of h.step(0.1, [me])) {
        if (e.kind === 'fenceDown') down = true;
        if (e.kind === 'bite') bitten += e.damage;
      }
    }
    expect(down).toBe(true);
    expect(bitten).toBeGreaterThan(0);
    expect(h.standing()).toBeLessThan(FENCE_SECTIONS);
  });

  it('stay outside while the fence holds', () => {
    const h = new Horde(plan.mountain!.trails, ground, stream(8));
    const r = h.spawn(1)!;
    for (let t = 0; t < 120; t += 0.1) h.step(0.1, [{ id: 1, x: 0, y: TOP_Y, z: 0 }]);
    // One Rotter can't bring a section down in two minutes... but it is working on it.
    expect(h.fence.some((f) => f < FENCE_HP)).toBe(true);
    expect(math.sqrt(r.x ** 2 + r.z ** 2)).toBeGreaterThan(FENCE_R);
  });

  it('chase a player who flies out over the slope, then give up', () => {
    const h = new Horde(plan.mountain!.trails, ground, stream(9));
    const r = h.spawn(2)!;
    for (let t = 0; t < 5; t += 0.1) h.step(0.1, []);
    const out: Target = { id: 5, x: r.x + 10, y: r.y, z: r.z + 10 };
    h.step(0.1, [out]);
    expect(r.state).toBe('chase');
    h.step(0.1, [{ ...out, x: out.x + 400 }]);
    expect(r.state).toBe('return');
  });

  it('pile up on a section and spill over the top when the crowd is big enough', () => {
    const h = new Horde(plan.mountain!.trails, ground, stream(11));
    // A big crowd that has all reached the same section.
    const sec = fenceSection(3);
    for (let i = 0; i < 16; i++) {
      const r = h.spawn(0)!;
      r.state = 'fence';
      r.section = 3;
      r.spot = (i / 16 - 0.5) * 0.2;
      r.x = Math.cos(sec.angle) * (FENCE_R + 2.4);
      r.z = Math.sin(sec.angle) * (FENCE_R + 2.4);
    }
    const me: Target = { id: 1, x: 0, y: TOP_Y, z: 0 };
    let highest = 0;
    let overBeforeBreak = false;
    for (let t = 0; t < 10; t += 0.1) {
      h.step(0.1, [me]);
      for (const [, r] of h.rotters) {
        highest = Math.max(highest, r.lift);
        if (r.state === 'inside' && h.standing() === FENCE_SECTIONS) overBeforeBreak = true;
      }
    }
    expect(highest).toBeGreaterThan(PILE_STEP * 0.9);
    expect(overBeforeBreak).toBe(true);
  });

  it('climb over sooner in the last waves', () => {
    const h = new Horde(plan.mountain!.trails, ground, stream(13));
    h.pileLevels = 1;
    const sec = fenceSection(5);
    for (let i = 0; i < 10; i++) {
      const r = h.spawn(0)!;
      r.state = 'fence';
      r.section = 5;
      r.spot = (i / 10 - 0.5) * 0.2;
      r.x = Math.cos(sec.angle) * (FENCE_R + 2.4);
      r.z = Math.sin(sec.angle) * (FENCE_R + 2.4);
    }
    let over = false;
    for (let t = 0; t < 10 && !over; t += 0.1) {
      h.step(0.1, [{ id: 1, x: 0, y: TOP_Y, z: 0 }]);
      for (const [, r] of h.rotters) if (r.state === 'inside') over = true;
    }
    expect(over).toBe(true);
    expect(WAVES.filter((w) => w.overTop).length).toBe(2);
  });

  it('rush a fresh gap', () => {
    const h = new Horde(plan.mountain!.trails, ground, stream(12));
    for (let i = 0; i < 6; i++) h.spawn(1);
    const me: Target = { id: 1, x: 0, y: TOP_Y, z: 0 };
    for (let t = 0; t < 200; t += 0.1) {
      h.step(0.1, [me]);
      const at = [...h.rotters.values()].find((r) => r.state === 'fence');
      if (at) break;
    }
    const r = [...h.rotters.values()].find((x) => x.state === 'fence')!;
    expect(r).toBeDefined();
    // Knock down the next section along: this one heads for the gap, fast.
    const next = (r.section + 1) % FENCE_SECTIONS;
    h.fence[next] = 0;
    h.breach(next);
    expect(r.section).toBe(next);
    expect(r.rush).toBeGreaterThan(0);
  });

  it('die to enough damage', () => {
    const h = new Horde(plan.mountain!.trails, ground, stream(10));
    const r = h.spawn(0)!;
    expect(h.damage(r.id, 30)).toBe(false);
    expect(h.damage(r.id, 30)).toBe(true);
    expect(h.size()).toBe(0);
  });
});

describe('the waves and the rescue', () => {
  it('run setup, five waves, then the chopper comes, lands and leaves', () => {
    const run = new HordeRun(4, stream(3));
    let alive = 0;
    let sent = 0;
    const seen = new Set<string>();
    for (let t = 0; t < 1200 && run.phase !== 'gone'; t += 0.5) {
      const orders = run.step(0.5, alive);
      sent += orders.length;
      // Players kill everything at once.
      alive = 0;
      seen.add(run.phase);
    }
    expect(run.phase).toBe('gone');
    expect(run.wave).toBe(WAVES.length);
    for (const p of ['setup', 'wave', 'break', 'inbound', 'landed']) expect(seen.has(p)).toBe(true);
    expect(sent).toBeGreaterThanOrEqual(WAVES.reduce((n, w) => n + w.count, 0));
  });

  it('moves on from a wave nobody clears', () => {
    const run = new HordeRun(4, stream(4));
    for (let t = 0; t < 31; t += 1) run.step(1, 0);
    expect(run.phase).toBe('wave');
    // Past the time limit it still waits for Rotters on their way up (playtest: "held" with 16 climbing)...
    for (let t = 0; t < 125; t += 1) run.step(1, 10);
    expect(run.phase).toBe('wave');
    // ...but not for ever: stuck ones don't hold the round up.
    for (let t = 0; t < WAVE_GRACE_SECONDS; t += 1) run.step(1, 10);
    expect(run.phase).toBe('break');
    expect(run.heldClean).toBe(false);
  });

  it('sends the chopper trickle one at a time, with no flood after the last wave', () => {
    const run = new HordeRun(4, stream(6));
    let alive = 0;
    // Slow players: every Rotter lives a long time, so the last wave takes ages to clear.
    while (run.phase !== 'inbound') {
      alive += run.step(0.5, alive).length;
      if (run.phase === 'wave' && run.left === 0) alive = Math.max(0, alive - 1);
      if (run.phase === 'break') alive = 0;
    }
    let most = 0;
    for (let t = 0; t < 30; t += 0.5) most = Math.max(most, run.step(0.5, alive).length);
    expect(most).toBeLessThanOrEqual(1);
    // A long hitch doesn't bring a crowd either.
    expect(run.step(20, alive).length).toBeLessThanOrEqual(1);
  });

  it('keeps the test switch topped up', () => {
    const run = new HordeRun(4, stream(5));
    run.test(100);
    expect(run.step(0.1, 0).length).toBe(8);
    expect(run.step(0.1, 100).length).toBe(0);
  });
});

describe('the match, zombie survival', () => {
  it('is won together when the chopper leaves, and lost when everyone is down with no lives left', async () => {
    const { Match } = await import('../src/shared/match');
    const { MODES } = await import('../src/shared/modes');
    const won = new Match(MODES.zombie_survival);
    won.join(1);
    won.join(2);
    for (let t = 0; t < 20; t += 1) won.tick(1);
    expect(won.phase).toBe('live');
    const end = won.endRescue(true).find((e) => e.kind === 'end');
    expect(end).toMatchObject({ winnerTeam: 0 });

    const lost = new Match(MODES.zombie_survival);
    lost.join(1);
    lost.join(2);
    for (let t = 0; t < 20; t += 1) lost.tick(1);
    // Everyone down costs a life while there are any; then the hill is lost.
    for (let life = 0; life < 2; life++) {
      lost.knockout(-1, 1);
      lost.knockout(-1, 2);
      expect(lost.phase).toBe('live');
      for (let t = 0; t < 10; t += 1) lost.tick(1);
    }
    expect(lost.lives).toBe(0);
    lost.knockout(-1, 1);
    expect(lost.phase).toBe('live');
    const out = lost.knockout(-1, 2).find((e) => e.kind === 'end');
    expect(out).toMatchObject({ winnerTeam: -1 });
  });
});

describe('the lookout tower', () => {
  it('is no safe perch: Rotters at its foot claw whoever is up on it', () => {
    const plan = planMountain(3);
    const h = new Horde(plan.mountain!.trails, () => TOP_Y, () => 0.5);
    h.perches.push({ x: 80, z: 0, r: 7 });
    const r = h.spawn(0, 'shambler', 1, 1, 10)!;
    r.state = 'inside';
    r.x = 84;
    r.z = 3;
    r.y = TOP_Y;
    const high = [{ id: 1, x: 80, z: 0, y: TOP_Y + 21 }];
    let bites = 0;
    for (let i = 0; i < 30; i++) bites += h.step(0.1, high).filter((e) => e.kind === 'bite').length;
    expect(bites).toBeGreaterThan(0);
  });

  it('without the tower, a target that high up is out of reach', () => {
    const plan = planMountain(3);
    const h = new Horde(plan.mountain!.trails, () => TOP_Y, () => 0.5);
    const r = h.spawn(0, 'shambler', 1, 1, 10)!;
    r.state = 'inside';
    r.x = 84;
    r.z = 3;
    r.y = TOP_Y;
    let bites = 0;
    for (let i = 0; i < 30; i++) bites += h.step(0.1, [{ id: 1, x: 80, z: 0, y: TOP_Y + 21 }]).filter((e) => e.kind === 'bite').length;
    expect(bites).toBe(0);
  });
});
