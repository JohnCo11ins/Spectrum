import { describe, expect, it } from 'vitest';
import {
  Btn,
  HitboxHistory,
  Maps,
  MovementAuthority,
  Predictor,
  WEAPONS,
  activeLoadout,
  armorDef,
  defaultLoadout,
  PLAYER_PACKED_LENGTH,
  unpackPlayer,
  armorMovement,
  createPlayerSim,
  loadMap,
  packPlayer,
  quantizePitch,
  quantizeYaw,
  spawnProjectile,
  splash,
  stepPlayer,
  stepProjectile,
  traceHitscan,
  viewDir,
  weaponId,
  withSlot,
  worldFromMap,
  type InputFrame,
  type Shot,
  type Target,
} from '../src/index.js';

const map = loadMap(Maps.test_terrain!);
const world = worldFromMap(map);
const p = armorMovement('Medium');
const DT = 1 / 60;
const RINGER = weaponId('Ringer');
const BUZZ = weaponId('Buzzline');
const spawn = map.spawns[0]!.position;

function frame(seq: number, buttons: number, yaw = 0, pitch = 0): InputFrame {
  return { seq, moveX: 0, moveY: 0, buttons, yaw: quantizeYaw(yaw), pitch: quantizePitch(pitch) };
}

function target(id: number, x: number, y: number, z: number): Target {
  return { id, x, y, z, radius: p.radius, height: p.height, alive: true, mass: p.mass };
}

/** A point in open air well above the terrain. */
function sky(x = 0, z = 0) {
  return { x, y: map.terrain.sample(x, z) + 60, z };
}

describe('weapons and firing', () => {
  it('fires the Ringer once per refire interval while held', () => {
    const sim = createPlayerSim(spawn, p, 110);
    const ctx = { params: p, world, dt: DT, owner: 3 };
    const shots: Shot[] = [];
    for (let i = 1; i <= 200; i++) stepPlayer(sim, frame(i, Btn.Fire), ctx, shots);
    const refire = WEAPONS[RINGER]!.refireTicks;
    expect(shots.length).toBe(Math.ceil(200 / refire));
    expect(shots.map((s) => s.counter)).toEqual(shots.map((_, i) => i + 1));
    expect(shots.every((s) => s.owner === 3 && s.weapon === RINGER)).toBe(true);
  });

  it('switching slots selects the Buzzline after the switch delay', () => {
    const sim = createPlayerSim(spawn, p, 110);
    const ctx = { params: p, world, dt: DT, owner: 1 };
    const shots: Shot[] = [];
    const b = withSlot(Btn.Fire, 1);
    for (let i = 1; i <= 60; i++) stepPlayer(sim, frame(i, b), ctx, shots);
    expect(sim.combat.weapon).toBe(BUZZ);
    const first = WEAPONS[BUZZ]!.switchTicks + 2;
    expect(shots.length).toBe(Math.ceil((60 - first + 1) / WEAPONS[BUZZ]!.refireTicks));
  });

  it('projectiles inherit part of the shooter velocity', () => {
    const sim = createPlayerSim(spawn, p, 110);
    sim.move.vx = 40;
    const shots: Shot[] = [];
    stepPlayer(sim, frame(1, Btn.Fire, Math.PI / 2), { params: p, world, dt: DT, owner: 1 }, shots);
    const s = shots[0]!;
    const def = WEAPONS[RINGER]!;
    // Facing -x (yaw 90°) while moving +x at about 40 m/s.
    expect(s.vx).toBeCloseTo(-def.projectileSpeed + sim.move.vx * def.inheritance, 0);
  });

  it('Buzzline spread is deterministic, inside its cone, and grows with sustained fire', () => {
    const run = () => {
      const sim = createPlayerSim(spawn, p, 110);
      const shots: Shot[] = [];
      for (let i = 1; i <= 120; i++)
        stepPlayer(
          sim,
          frame(i, withSlot(Btn.Fire, 1)),
          { params: p, world, dt: DT, owner: 7 },
          shots,
        );
      return shots;
    };
    const a = run();
    expect(run()).toEqual(a);
    const [fx, fy, fz] = viewDir(quantizeYaw(0), quantizePitch(0));
    const angle = (s: Shot) =>
      (Math.acos(Math.min(1, s.dx * fx + s.dy * fy + s.dz * fz)) * 180) / Math.PI;
    const def = WEAPONS[BUZZ]!;
    for (const s of a)
      expect(angle(s)).toBeLessThanOrEqual(def.spreadDeg + def.spreadMaxDeg + 1e-6);
    const early = a.slice(0, 3).reduce((m, s) => Math.max(m, angle(s)), 0);
    const late = a.slice(-10).reduce((m, s) => Math.max(m, angle(s)), 0);
    expect(late).toBeGreaterThan(early);
  });

  it('dead players do not move or fire', () => {
    const sim = createPlayerSim(spawn, p, 110);
    sim.combat.alive = false;
    const shots: Shot[] = [];
    for (let i = 1; i <= 30; i++)
      stepPlayer(sim, frame(i, Btn.Fire | Btn.Jet), { params: p, world, dt: DT, owner: 1 }, shots);
    expect(shots.length).toBe(0);
    expect(sim.move.energy).toBe(p.energyMax);
  });
});

describe('projectiles', () => {
  function shotFrom(
    o: { x: number; y: number; z: number },
    d: [number, number, number],
    owner = 1,
  ): Shot {
    const v = WEAPONS[RINGER]!.projectileSpeed;
    return {
      owner,
      counter: 1,
      weapon: RINGER,
      ox: o.x,
      oy: o.y,
      oz: o.z,
      dx: d[0],
      dy: d[1],
      dz: d[2],
      vx: d[0] * v,
      vy: d[1] * v,
      vz: d[2] * v,
    };
  }

  it('hits the terrain and stops at the surface', () => {
    const o = sky(0, 0);
    const pr = spawnProjectile(shotFrom(o, [0, -1, 0]));
    let hit = null;
    for (let i = 0; i < 120 && !hit; i++) hit = stepProjectile(pr, world, [], DT);
    expect(hit).not.toBeNull();
    expect(hit!.direct).toBe(-1);
    expect(Math.abs(hit!.y - map.terrain.smoothHeight(hit!.x, hit!.z))).toBeLessThan(0.5);
  });

  it('a direct hit on a player at 80 m', () => {
    const o = sky(0, 0);
    const t = target(2, 0, o.y - 0.9, -80);
    const pr = spawnProjectile(shotFrom(o, [0, 0, -1]));
    let hit = null;
    for (let i = 0; i < 120 && !hit; i++) hit = stepProjectile(pr, world, [t], DT);
    expect(hit?.direct).toBe(2);
    expect(hit!.z).toBeGreaterThan(-80);
    expect(hit!.z).toBeLessThan(-79);
  });

  it('never hits its owner directly', () => {
    const o = sky(0, 0);
    const me = target(1, 0, o.y - 0.9, 0);
    const pr = spawnProjectile(shotFrom(o, [0, 0, -1], 1));
    const hit = stepProjectile(pr, world, [me], DT);
    expect(hit).toBeNull();
  });

  it('does not tunnel through a player at 300 m/s', () => {
    const o = sky(0, 0);
    const t = target(2, 0, o.y - 0.9, -30);
    const pr = spawnProjectile({ ...shotFrom(o, [0, 0, -1]), vz: -300 });
    let hit = null;
    for (let i = 0; i < 30 && !hit; i++) hit = stepProjectile(pr, world, [t], DT);
    expect(hit?.direct).toBe(2);
  });

  it('splash: full damage on a direct hit, falloff with distance, low self damage, upward knockback', () => {
    const o = sky(0, 0);
    const pr = spawnProjectile(shotFrom(o, [0, 0, -1], 1));
    const def = WEAPONS[RINGER]!;
    const impact = { projectile: pr, x: 0, y: o.y, z: 0, direct: 2, expired: false };
    const targets = [
      target(1, 1.5, o.y - 1, 0), // owner, close
      target(2, 0, o.y - 0.9, 0), // direct
      target(3, 4, o.y - 0.9, 0), // splash
      target(4, 30, o.y - 0.9, 0), // out of range
    ];
    const r = splash(impact, targets);
    const by = (id: number) => r.find((d) => d.id === id);
    expect(by(2)!.damage).toBeCloseTo(def.damage);
    expect(by(3)!.damage).toBeLessThan(def.damage);
    expect(by(3)!.damage).toBeGreaterThan(def.damage * def.splashMinScale);
    expect(by(4)).toBeUndefined();
    expect(by(1)!.damage).toBeLessThan(def.damage * def.selfDamageScale + 1e-9);
    expect(by(1)!.dvy).toBeGreaterThan(3); // splash jump
  });
});

describe('hitscan and lag compensation', () => {
  it('hits a player in the open and is blocked by terrain', () => {
    const o = sky(0, 0);
    const t = target(2, 0, o.y - 0.9, -100);
    expect(traceHitscan(o.x, o.y, o.z, 0, 0, -1, 280, 1, world, [t]).hit).toBe(2);
    // Aim at the ground in front: the target behind it is not hit.
    const d = Math.SQRT1_2;
    const r = traceHitscan(o.x, o.y, o.z, 0, -d, -d, 280, 1, world, [
      target(2, 0, o.y - 200, -200),
    ]);
    expect(r.hit).toBe(-1);
    expect(r.dist).toBeLessThan(100);
  });

  it('rewinds hitboxes to the requested tick (interpolated), capped to the window', () => {
    const h = new HitboxHistory(60);
    for (let tick = 100; tick < 200; tick++) h.record(tick, [target(2, tick, 0, 0)]);
    expect(h.at(170)[0]!.x).toBe(170);
    expect(h.at(170.5)[0]!.x).toBeCloseTo(170.5);
    expect(h.at(10)[0]!.x).toBe(140); // older than one second: oldest kept
    expect(h.oldestTick).toBe(140);
  });
});

describe('prediction with weapons', () => {
  it('client-predicted shots match the server exactly on a clean link', () => {
    const health = armorDef('Medium').health;
    const server = new MovementAuthority(p, world, spawn, { dt: DT, owner: 5, health });
    const client = new Predictor(p, world, server.sim, DT, 5);
    const cs: Shot[] = [];
    const ss: Shot[] = [];
    for (let i = 1; i <= 600; i++) {
      const f: InputFrame = {
        seq: i,
        moveX: 0,
        moveY: 127,
        buttons: Btn.Ski | (i % 90 < 60 ? Btn.Fire : 0) | withSlot(0, i > 300 ? 1 : 0),
        yaw: quantizeYaw(i * 0.01),
        pitch: quantizePitch(-0.2),
      };
      client.apply(f, cs);
      server.receive([f]);
      server.tick(undefined, ss);
      client.reconcile(packPlayer(server.sim), server.lastSeq);
    }
    expect(cs.length).toBeGreaterThan(20);
    // The server also tags each shot with the input that fired it (for lag compensation).
    expect(ss.every((s) => typeof s.seq === 'number')).toBe(true);
    expect(cs).toEqual(ss.map(({ seq: _seq, ...s }) => s));
    expect(client.stats.corrections).toBe(0);
    expect(client.stats.combatResyncs).toBe(0);
  });
});

describe('self-splash in the player sim', () => {
  const loadout = activeLoadout(defaultLoadout('Medium'), true);
  const ctx = { params: p, world, dt: DT, owner: 4, loadout };

  it('a disc at your feet lifts and hurts you, and the state round-trips with shots in flight', () => {
    const sim = createPlayerSim(spawn, p, armorDef('Medium').health, loadout);
    for (let i = 0; i < 60; i++) stepPlayer(sim, frame(i, 0), ctx, null); // land
    stepPlayer(sim, frame(60, withSlot(Btn.Fire, 0), 0, -1.5), ctx, null);
    expect(sim.own).toHaveLength(1);
    expect(packPlayer(sim)).toHaveLength(PLAYER_PACKED_LENGTH); // not on the wire
    const packed = packPlayer(sim, true);
    expect(packed.length).toBe(PLAYER_PACKED_LENGTH + 1 + 9);
    expect(packPlayer(unpackPlayer(packed), true)).toEqual(packed);
    let hit = null;
    for (let i = 61; i < 90 && !hit; i++) hit = stepPlayer(sim, frame(i, 0), ctx, null).selfHits;
    expect(hit).toHaveLength(1);
    expect(sim.own).toHaveLength(0);
    expect(sim.move.vy).toBeGreaterThan(5);
    expect(sim.combat.health).toBeLessThan(armorDef('Medium').health);
  });

  it('server and prediction agree bit for bit through a disc jump', () => {
    const auth = new MovementAuthority(p, world, spawn, {
      dt: DT,
      owner: 4,
      health: armorDef('Medium').health,
      loadout,
    });
    const pred = new Predictor(p, world, auth.sim, DT, 4);
    pred.loadout = loadout;
    for (let i = 0; i < 150; i++) {
      const f = frame(i, i % 40 === 20 ? withSlot(Btn.Fire, 0) : 0, 0, -1.5);
      pred.apply(f);
      auth.receive([f]);
      auth.tick();
      expect(pred.reconcile(packPlayer(auth.sim), auth.lastSeq)).toBe(0);
    }
    expect(pred.stats.corrections).toBe(0);
    expect(pred.stats.combatResyncs).toBe(0);
  });
});
