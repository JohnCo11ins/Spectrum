import { describe, expect, it } from 'vitest';
import { heightAt, surfaceAt } from '../src/shared/mapgen';
import { cragWeight, FENCE_R, FENCE_SECTIONS, FOOT_R, fenceSection, GATHER_R, KILL_ZONE_R, PLATEAU_R, TOP_Y, planMountain, sectionAt } from '../src/shared/mountain';
import { BEACON_DISTRACT, BEACON_HP, FENCE_HP, beaconBand, Horde, HordeRun, MAX_ALIVE, MORE_BOSS, PILE_STEP, START_CLEAR, START_RUN, WAVES, WAVE_GRACE_SECONDS, WAVE_STRAGGLERS, WAVE_LINGERERS, LINGER_SECONDS, teamScale, waveFor, type Target, CHOPPER_FLIGHT, CHOPPER_HOLD, PAD_RESPAWN, WAVE_MAX_SECONDS, BREAK_SECONDS, COAST_BREAK_SECONDS, SETBACK_SECONDS, SETUP_SECONDS, HILL_SHIELD_SECONDS, STARTLE_SECONDS } from '../src/shared/horde';
import { HUSH_AT } from '../src/shared/nightwatch';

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

  it('start in the trees near the top, out of the way of a player on the slope', () => {
    const h = new Horde(plan.mountain!.trails, ground, stream(21));
    for (let trail = 0; trail < 4; trail++) {
      const r = h.spawn(trail)!;
      expect(h.trailLength(trail) - r.s).toBeGreaterThanOrEqual(START_RUN - 0.01);
      expect(Math.hypot(r.x, r.z)).toBeGreaterThan(KILL_ZONE_R + 40);
    }
    const [x, z] = h.trailPoint(0, h.trailLength(0) - START_RUN, 0);
    h.clear();
    h.step(0.1, [{ id: 1, x, y: ground(x, z), z }]);
    for (let i = 0; i < 20; i++) {
      const r = h.spawn(0)!;
      // Off its lane by up to 6 studs either side.
      expect(Math.hypot(r.x - x, r.z - z)).toBeGreaterThan(START_CLEAR - 7);
    }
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
    expect(sent).toBeGreaterThanOrEqual(WAVES.reduce((n, w) => n + waveFor(w, 1).count, 0));
  });

  /** Runs to the end of wave 1 with every Rotter downed at once. */
  const heldOne = (trouble = false) => {
    const run = new HordeRun(4, stream(3));
    while (run.phase !== 'break') {
      run.step(0.1, 0);
      if (trouble && run.phase === 'wave') run.trouble();
    }
    return run;
  };

  it('sends the next wave early to a team that is coasting, signs and all', () => {
    const easy = heldOne();
    expect(easy.timeLeft).toBe(COAST_BREAK_SECONDS);
    expect(COAST_BREAK_SECONDS).toBeGreaterThanOrEqual(HUSH_AT);
    const hard = heldOne(true);
    expect(hard.timeLeft).toBe(BREAK_SECONDS);
    // ...and its Rotters come closer together while the hill is nearly empty, until something goes wrong.
    const secondsToSend = (run: HordeRun, alive: number, trouble = false) => {
      while (run.phase === 'break') run.step(0.1, 0);
      if (trouble) run.trouble();
      let t = 0;
      for (; run.left > 0; t += 0.1) run.step(0.1, alive);
      return t;
    };
    const usual = secondsToSend(hard, 0);
    expect(secondsToSend(easy, 0)).toBeLessThan(usual * 0.75);
    expect(secondsToSend(heldOne(), 30)).toBeCloseTo(usual, 0);
    expect(secondsToSend(heldOne(), 0, true)).toBeCloseTo(usual, 0);
  });

  it('holds new Rotters back for a while after a lost chance', () => {
    const run = heldOne();
    while (run.phase === 'break') run.step(0.1, 0);
    const clock = run.timeLeft;
    run.setBack();
    let sent = 0;
    for (let t = 0; t < SETBACK_SECONDS - 0.05; t += 0.1) sent += run.step(0.1, 10).length;
    expect(sent).toBe(0);
    expect(run.timeLeft).toBeCloseTo(clock, 1);
    for (let t = 0; t < 5; t += 0.1) sent += run.step(0.1, 10).length;
    expect(sent).toBeGreaterThan(1);
    // In a break, it starts over.
    const rest = heldOne();
    for (let t = 0; t < 4; t += 0.1) rest.step(0.1, 0);
    rest.setBack();
    expect(rest.timeLeft).toBe(SETBACK_SECONDS);
  });

  it('makes the Rotters round someone coming back reel for a moment', () => {
    const plan = planMountain(1234);
    const h = new Horde(plan.mountain!.trails, (x, z) => heightAt(plan, x, z), stream(8));
    const put = (kind: 'shambler' | 'boar', x: number) => {
      const r = h.spawn(0, kind)!;
      r.state = 'inside';
      r.x = x;
      r.z = 0;
      return r;
    };
    const near = put('shambler', 6);
    const boss = put('boar', -28);
    const far = put('shambler', 70);
    expect(h.startle(0, 0)).toBe(2);
    const me: Target = { id: 1, x: 0, y: TOP_Y, z: 0 };
    let bites = 0;
    for (let t = 0; t < STARTLE_SECONDS - 0.15; t += 0.1) bites += h.step(0.1, [me]).filter((e) => e.kind === 'bite' && e.by === near.id).length;
    expect(near.x).toBeCloseTo(6);
    expect(bites).toBe(0);
    expect(far.x).toBeLessThan(70);
    expect(boss.x).toBeGreaterThan(-28);
    // Then it comes on again.
    for (let t = 0; t < 3; t += 0.1) bites += h.step(0.1, [me]).filter((e) => e.kind === 'bite' && e.by === near.id).length;
    expect(bites).toBeGreaterThan(0);
    // Safe for longer than they reel, so there's time to get clear.
    expect(HILL_SHIELD_SECONDS).toBeGreaterThan(STARTLE_SECONDS + 2);
  });

  it('never keeps the chopper waiting for a lost chance', () => {
    const run = new HordeRun(4, stream(5));
    run.skipTo(WAVES.length);
    while (run.phase !== 'inbound') run.step(0.1, 10, run.phase === 'wave' ? 0.4 : undefined);
    const left = run.timeLeft;
    run.setBack();
    let sent = 0;
    for (let k = 0; k < 70; k++) sent += run.step(0.1, 10).length;
    expect(sent).toBe(0);
    expect(run.timeLeft).toBeCloseTo(left - 7, 1);
  });

  it('moves on from a wave nobody clears', () => {
    const run = new HordeRun(4, stream(4));
    for (let t = 0; t < SETUP_SECONDS + 1; t += 1) run.step(1, 0);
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

  it('calls the chopper with the boss half beaten, and what is left of the wave keeps coming', () => {
    const run = new HordeRun(4, stream(12));
    run.skipTo(WAVES.length);
    let boss = false;
    while (!boss) for (const o of run.step(0.1, 10, undefined)) boss = boss || o.kind === 'boar';
    expect(run.wave).toBe(WAVES.length);
    const left = run.left;
    expect(left).toBeGreaterThan(10);
    run.step(0.1, 10, 0.51);
    expect(run.phase).toBe('wave');
    run.step(0.1, 10, 0.5);
    expect(run.phase).toBe('inbound');
    expect(run.heldClean).toBe(true);
    // The rest come at the wave's own pace, then the trickle; the boss still up holds nothing back.
    let t = 0;
    let sent = 0;
    while (run.phase === 'inbound') {
      sent += run.step(0.1, 10, 0.4).length;
      t += 0.1;
    }
    expect(t).toBeCloseTo(CHOPPER_FLIGHT, 0);
    expect(run.left).toBe(0);
    expect(sent).toBeGreaterThan(left);
    t = 0;
    while (run.phase === 'landed') {
      run.step(0.1, 10, 0.4);
      t += 0.1;
    }
    expect(t).toBeCloseTo(CHOPPER_HOLD, 0);
    expect(run.phase).toBe('gone');
  });

  it('calls the chopper anyway when the boss is too much for them', () => {
    const run = new HordeRun(4, stream(13));
    run.skipTo(WAVES.length);
    let t = 0;
    for (; t < 400 && run.phase !== 'inbound'; t += 0.5) run.step(0.5, 10, run.left < 37 ? 0.9 : undefined);
    expect(run.phase).toBe('inbound');
    expect(run.heldClean).toBe(false);
    expect(t).toBeLessThan(WAVE_MAX_SECONDS + 15);
  });

  it("doesn't wait long for a last handful hanging back, but does for a crowd", () => {
    const run = new HordeRun(4, stream(9));
    while (run.phase !== 'wave') run.step(0.5, 0);
    while (run.left > 0) run.step(0.5, 10);
    for (let t = 0; t < 30; t++) run.step(1, WAVE_LINGERERS + 1);
    expect(run.phase).toBe('wave');
    for (let t = 0; t < LINGER_SECONDS - 1; t++) run.step(1, WAVE_LINGERERS);
    expect(run.phase).toBe('wave');
    run.step(1, WAVE_LINGERERS);
    expect(run.phase).toBe('break');
    expect(run.heldClean).toBe(true);
  });

  it('knows the next wave\'s trails while it is still quiet', () => {
    const run = new HordeRun(4, stream(5));
    for (let n = 1; n <= WAVES.length; n++) {
      const told = [...run.open];
      expect(told.length).toBe(WAVES[n - 1].trails);
      while (!(run.phase === 'wave' && run.wave === n)) run.step(0.5, 0);
      expect(run.open).toEqual(told);
      const used = new Set<number>();
      while (run.phase === 'wave') for (const o of run.step(0.5, 0)) used.add(o.trail);
      for (const t of used) expect(told).toContain(t);
    }
  });

  it('lets a few stragglers go, but never the boss', () => {
    const run = new HordeRun(4, stream(8));
    const toWave = (n: number) => {
      while (!(run.phase === 'wave' && run.wave === n)) run.step(0.5, 0);
      while (run.left > 0) run.step(0.5, 10, 1);
    };
    toWave(1);
    run.step(0.1, WAVE_STRAGGLERS + 1);
    expect(run.phase).toBe('wave');
    run.step(0.1, WAVE_STRAGGLERS);
    expect(run.phase).toBe('break');
    expect(run.heldClean).toBe(true);
    toWave(WAVES.length);
    run.step(0.1, 1, 0.8);
    expect(run.phase).toBe('wave');
    run.step(0.1, 1, 0.5);
    expect(run.phase).toBe('inbound');
  });

  it('makes waves and the boss bigger for a team, and sends every one of them', () => {
    expect(teamScale(1)).toBe(1);
    expect(teamScale(6)).toBeCloseTo(2.75);
    for (const w of WAVES) {
      // One player: the wave as written, but the last two are smaller; three or more get no easing.
      if (w.late) expect(waveFor(w, 1).count).toBeLessThan(w.count * 0.7);
      else expect(waveFor(w, 1)).toBe(w);
      expect(waveFor(w, 3).count).toBe(Math.floor(w.count * teamScale(3) + 0.5));
      const six = waveFor(w, 6);
      expect(six.count).toBe(Math.round(w.count * 2.75));
      expect(six.count * six.every).toBeCloseTo(w.count * w.every, 0);
      expect(Object.values(six.specials).reduce((n, k) => n + k, 0)).toBeLessThan(six.count - 3);
    }
    const run = new HordeRun(4, stream(9));
    run.players = 6;
    let boar = 0;
    let sent = 0;
    for (let t = 0; t < 900 && run.phase !== 'inbound'; t += 0.5)
      for (const o of run.step(0.5, 0, run.left > 0 ? 1 : undefined)) {
        sent++;
        if (o.kind === 'boar') boar = o.hp;
      }
    expect(boar).toBeCloseTo(1 + MORE_BOSS * 5);
    expect(sent).toBe(WAVES.reduce((n, w) => n + waveFor(w, 6).count, 0) + 1);
  });

  it('holds Rotters back while the hill is full, and loses none of them', () => {
    const run = new HordeRun(4, stream(14));
    while (run.phase !== 'wave') run.step(0.5, 0);
    const waiting = run.left;
    for (let t = 0; t < 20; t += 0.5) expect(run.step(0.5, MAX_ALIVE).length).toBe(0);
    expect(run.left).toBe(waiting);
    // Room again: no flood, just the next one.
    expect(run.step(0.1, MAX_ALIVE - 1).length).toBe(1);
  });

  it('keeps the test switch topped up', () => {
    const run = new HordeRun(4, stream(5));
    run.test(100);
    expect(run.step(0.1, 0).length).toBe(8);
    expect(run.step(0.1, 100).length).toBe(0);
  });
});

describe('the match, zombie survival', () => {
  it('has everyone back quicker once the chopper waits, those already down too, until the next match', async () => {
    const { Match } = await import('../src/shared/match');
    const { MODES } = await import('../src/shared/modes');
    const m = new Match(MODES.zombie_survival);
    m.join(1);
    m.join(2);
    for (let t = 0; t < 20; t += 1) m.tick(1);
    m.knockout(-1, 1);
    expect(m.comeback()).toBe(8);
    expect(m.hurryBack(PAD_RESPAWN)).toEqual([1]);
    for (let t = 0; t < PAD_RESPAWN; t += 1) m.tick(1);
    expect(m.player(1)!.alive).toBe(true);
    m.knockout(-1, 2);
    expect(m.player(2)!.respawnIn).toBe(PAD_RESPAWN);
    expect(m.hurryBack(PAD_RESPAWN)).toEqual([]);
  });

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
    expect(lost.lives).toBe(1);
    for (let life = 0; life < 1; life++) {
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

describe('chances', () => {
  it('gives someone on their own two spare, a team one', async () => {
    const { extractLives } = await import('../src/shared/match');
    expect([1, 2, 6].map(extractLives)).toEqual([2, 1, 1]);
  });
});

describe('the radio beacon', () => {
  const trails = planMountain(3).mountain!.trails;
  const hill = (n: number) => {
    const h = new Horde(trails, () => TOP_Y, stream(4));
    h.beacon = { x: 25, z: 0, hp: BEACON_HP, safe: false };
    for (let i = 0; i < n; i++) {
      const r = h.spawn(0)!;
      r.state = 'inside';
      r.x = 40 + (i % 5) * 4;
      r.z = math.floor(i / 5) * 4;
    }
    return h;
  };
  const far = [{ id: 1, x: -60, y: TOP_Y, z: 0 }];
  const run = (h: Horde, seconds: number, who = far) => {
    const out: number[] = [];
    let bites = 0;
    for (let t = 0; t < seconds; t += 0.1)
      for (const e of h.step(0.1, who)) {
        if (e.kind === 'beacon') out.push(e.band);
        if (e.kind === 'bite') bites++;
      }
    return { bands: out, bites };
  };

  it('has bands at half, a quarter and nothing', () => {
    expect([1, 0.51, 0.5, 0.26, 0.25, 0.01, 0].map(beaconBand)).toEqual([0, 0, 1, 1, 2, 2, 3]);
  });

  it('is worn down by every other Rotter inside, slowly, with each warning once', () => {
    const h = hill(1);
    // One alone may be after the player instead; two always share the jobs.
    const two = hill(2);
    const one = run(two, 60);
    expect(two.beaconShare()).toBeLessThan(1);
    expect(two.beaconShare()).toBeGreaterThan(0.6);
    expect(one.bites).toBeGreaterThan(0);
    expect(h.beaconShare()).toBe(1);
    const crowd = hill(12);
    expect(run(crowd, 120).bands).toEqual([1, 2, 3]);
    expect(crowd.beaconShare()).toBe(0);
    // However many there are, there's time to get back to it.
    const mob = hill(60);
    run(mob, 75);
    expect(mob.beaconShare()).toBeGreaterThan(0);
    const six = hill(60);
    six.team = 6;
    run(six, 40);
    expect(six.beaconShare()).toBeGreaterThan(0);
    expect(six.beaconShare()).toBeLessThan(0.4);
  });

  it('is left alone while a player stands by it, and once the chopper is down', () => {
    const h = hill(4);
    run(h, 30, [{ id: 1, x: 25 + BEACON_DISTRACT / 3, y: TOP_Y, z: 0 }]);
    expect(h.beaconShare()).toBeGreaterThan(0.97);
    const safe = hill(12);
    safe.beacon!.safe = true;
    run(safe, 60);
    expect(safe.beaconShare()).toBe(1);
  });

  it('mends by a share, never past full, and not once dark', () => {
    const h = hill(0);
    h.beacon!.hp = 400;
    h.mendBeacon(0.25);
    expect(h.beaconShare()).toBeCloseTo(0.65);
    h.mendBeacon(0.5);
    expect(h.beaconShare()).toBe(1);
    h.beacon!.hp = 0;
    h.mendBeacon(0.25);
    expect(h.beaconShare()).toBe(0);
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
