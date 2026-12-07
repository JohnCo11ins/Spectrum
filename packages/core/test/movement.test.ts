import { describe, expect, it } from 'vitest';
import {
  ARMOR_CLASSES,
  Btn,
  GhostPlayer,
  GhostRecorder,
  Heightfield,
  INPUT_FRAME_BYTES,
  MoveMode,
  Rng,
  armorMovement,
  createMoveState,
  decodeInputs,
  dequantizePitch,
  dequantizeYaw,
  encodeInputs,
  isValidInput,
  movementChecksum,
  packState,
  quantizePitch,
  quantizeYaw,
  readInput,
  sanitizeMovement,
  seqNewer,
  simulate,
  speedOf,
  statesEqual,
  stepMovement,
  unpackState,
  writeInput,
  type InputFrame,
  type MoveState,
  type MoveWorld,
} from '../src/index.js';

const DT = 1 / 60;
const P = armorMovement('Medium');

/** Plane y = slopeX * x (+ base). Rises toward +x. */
function planeWorld(slopeDeg = 0, base = 0, boxes: MoveWorld['boxes'] = [], size = 512): MoveWorld {
  const hf = new Heightfield(size, 4);
  const k = Math.tan((slopeDeg * Math.PI) / 180);
  for (let j = 0; j < hf.verts; j++)
    for (let i = 0; i < hf.verts; i++) hf.heights[j * hf.verts + i] = base + hf.vertexX(i) * k;
  return { terrain: hf, boxes };
}

function input(buttons = 0, moveY = 0, moveX = 0, yawRad = 0, seq = 0): InputFrame {
  return { seq, moveX, moveY, buttons, yaw: quantizeYaw(yawRad), pitch: 0 };
}

/** Yaw that faces +x (forward = (-sin yaw, -cos yaw)). */
const FACE_PLUS_X = -Math.PI / 2;
const FACE_MINUS_X = Math.PI / 2;

function run(s: MoveState, world: MoveWorld, frames: number, inp: InputFrame, p = P) {
  const events = [];
  for (let i = 0; i < frames; i++) events.push(stepMovement(s, inp, p, world, DT));
  return events;
}

function standing(world: MoveWorld, x = 0, z = 0, p = P): MoveState {
  const s = createMoveState(x, world.terrain.sampleSmooth(x, z) + 0.5, z, p);
  run(s, world, 60, input(), p);
  return s;
}

describe('input frames', () => {
  it('pack into 9 bytes and round-trip', () => {
    const f: InputFrame = {
      seq: 65535,
      moveX: -127,
      moveY: 127,
      buttons: 0b101101,
      yaw: 40000,
      pitch: -32767,
    };
    const view = new DataView(new ArrayBuffer(INPUT_FRAME_BYTES));
    writeInput(view, 0, f);
    expect(readInput(view, 0)).toEqual(f);
  });
  it('quantise yaw and pitch with small error', () => {
    for (let a = -10; a < 10; a += 0.37) {
      const back = dequantizeYaw(quantizeYaw(a));
      expect(Math.abs(Math.sin(back) - Math.sin(a))).toBeLessThan(2e-4);
    }
    expect(dequantizePitch(quantizePitch(0.7))).toBeCloseTo(0.7, 3);
    expect(quantizePitch(5)).toBe(32767);
  });
  it('compares sequence numbers across wraparound', () => {
    expect(seqNewer(1, 0)).toBe(true);
    expect(seqNewer(0, 65535)).toBe(true);
    expect(seqNewer(65535, 0)).toBe(false);
    expect(seqNewer(5, 5)).toBe(false);
  });
  it('validates untrusted frames', () => {
    expect(isValidInput({ seq: 1, moveX: 0, moveY: 0, buttons: 0, yaw: 0, pitch: 0 })).toBe(true);
    expect(isValidInput({ seq: 1, moveX: 200, moveY: 0, buttons: 0, yaw: 0, pitch: 0 })).toBe(
      false,
    );
    expect(isValidInput({ seq: 1.5, moveX: 0, moveY: 0, buttons: 0, yaw: 0, pitch: 0 })).toBe(
      false,
    );
    expect(isValidInput(null)).toBe(false);
  });
});

describe('smooth collision surface', () => {
  it('passes through grid heights and reports a plane gradient exactly', () => {
    const w = planeWorld(20);
    const out = { h: 0, dx: 0, dz: 0 };
    w.terrain.sampleSmooth(10, 10, out);
    // Heights are float32, so compare to ~1e-6.
    expect(out.h).toBeCloseTo(10 * Math.tan((20 * Math.PI) / 180), 5);
    expect(out.dx).toBeCloseTo(Math.tan((20 * Math.PI) / 180), 5);
    expect(out.dz).toBeCloseTo(0, 9);
  });
  it('has a continuous gradient across cell edges (no creases)', () => {
    const w = planeWorld(0);
    w.terrain.heights[w.terrain.verts * 64 + 64] = 3; // a bump
    const a = { h: 0, dx: 0, dz: 0 };
    const b = { h: 0, dx: 0, dz: 0 };
    const edgeX = w.terrain.vertexX(64);
    const z = w.terrain.vertexZ(64) + 1;
    w.terrain.sampleSmooth(edgeX - 1e-6, z, a);
    w.terrain.sampleSmooth(edgeX + 1e-6, z, b);
    expect(Math.abs(a.dx - b.dx)).toBeLessThan(1e-4);
  });
});

describe('state transitions', () => {
  it('airborne -> walking on landing without ski', () => {
    const w = planeWorld(0);
    const s = createMoveState(0, 5, 0, P);
    expect(s.mode).toBe(MoveMode.Airborne);
    const ev = run(s, w, 90, input());
    expect(ev.some((e) => e.landed)).toBe(true);
    expect(s.mode).toBe(MoveMode.Walking);
    expect(s.grounded).toBe(true);
  });
  it('airborne -> skiing on landing with ski held', () => {
    const s = createMoveState(0, 5, 0, P);
    run(s, planeWorld(0), 90, input(Btn.Ski));
    expect(s.mode).toBe(MoveMode.Skiing);
  });
  it('walking <-> skiing follows the ski button', () => {
    const w = planeWorld(0);
    const s = standing(w);
    expect(s.mode).toBe(MoveMode.Walking);
    run(s, w, 1, input(Btn.Ski));
    expect(s.mode).toBe(MoveMode.Skiing);
    run(s, w, 1, input());
    expect(s.mode).toBe(MoveMode.Walking);
  });
  it('walking -> airborne on jump (edge-triggered)', () => {
    const w = planeWorld(0);
    const s = standing(w);
    const [ev] = run(s, w, 1, input(Btn.Jump));
    expect(ev!.jumped).toBe(true);
    expect(s.mode).toBe(MoveMode.Airborne);
    expect(s.vy).toBeGreaterThan(0);
    // Holding jump does not re-jump on landing.
    const evs = run(s, w, 120, input(Btn.Jump));
    expect(evs.filter((e) => e.jumped).length).toBe(0);
  });
  it('any -> jetting while jet held with energy; -> airborne when energy runs out', () => {
    const w = planeWorld(0);
    const s = standing(w);
    run(s, w, 1, input(Btn.Jet));
    expect(s.mode).toBe(MoveMode.Jetting);
    run(s, w, Math.ceil((P.energyMax / P.jetDrain) * 60) + 5, input(Btn.Jet));
    expect(s.energy).toBe(0);
    expect(s.mode).toBe(MoveMode.Airborne);
  });
  it('walking on a slope steeper than walkable -> skiing (slides)', () => {
    const w = planeWorld(50);
    const s = createMoveState(0, w.terrain.sampleSmooth(0, 0), 0, P);
    s.grounded = true;
    run(s, w, 30, input());
    expect(s.mode).toBe(MoveMode.Skiing);
    // g*sin(50deg) = 7.5 m/s^2 along the slope -> about 3.7 m/s after half a second, toward -x
    expect(speedOf(s)).toBeGreaterThan(3.5);
    expect(s.vx).toBeLessThan(0);
  });
  it('skiing -> airborne when launching off a crest at speed', () => {
    // Ramp up then flat cliff edge: build speed downhill toward +x, then the ground drops away.
    const hf = new Heightfield(512, 4);
    for (let j = 0; j < hf.verts; j++)
      for (let i = 0; i < hf.verts; i++) {
        const x = hf.vertexX(i);
        hf.heights[j * hf.verts + i] = x < 0 ? -x * 0.4 : -x * 1.5; // slope down, then much steeper
      }
    const w = { terrain: hf, boxes: [] };
    const s = createMoveState(-80, hf.sampleSmooth(-80, 0), 0, P);
    s.grounded = true;
    const ev = run(s, w, 600, input(Btn.Ski, 0, 0, FACE_PLUS_X));
    expect(ev.some((e) => e.launched)).toBe(true);
  });
});

describe('ski physics', () => {
  it('accelerates down a 20 degree slope at about g*sin(theta)', () => {
    const w = planeWorld(20);
    const s = createMoveState(0, w.terrain.sampleSmooth(0, 0), 0, P);
    s.grounded = true;
    run(s, w, 60, input(Btn.Ski));
    const expected = P.gravity * Math.sin((20 * Math.PI) / 180); // ~3.35 m/s^2
    expect(speedOf(s)).toBeGreaterThan(expected * 0.9);
    expect(speedOf(s)).toBeLessThan(expected * 1.05);
    expect(s.vx).toBeLessThan(0); // downhill is -x
  });
  it('coasts on flat ground with near-zero friction', () => {
    const w = planeWorld(0);
    const s = standing(w);
    s.vx = 40;
    run(s, w, 60, input(Btn.Ski));
    expect(s.vx).toBeGreaterThan(38); // lost < 5% in a second (drag + friction)
  });
  it('drag sets a terminal speed instead of a hard cap', () => {
    const w = planeWorld(0, -100000);
    const s = createMoveState(0, 0, 0, P);
    run(s, w, 60 * 90, input());
    const terminal = Math.sqrt(P.gravity / P.drag);
    expect(Math.abs(speedOf(s) - terminal) / terminal).toBeLessThan(0.002);
  });
  it('reaches 250 km/h on a long 30 degree slope', () => {
    const w = planeWorld(30, 0, [], 2048);
    const s = createMoveState(1000, w.terrain.sampleSmooth(1000, 0), 0, P);
    s.grounded = true;
    run(s, w, 60 * 22, input(Btn.Ski));
    expect(s.px).toBeGreaterThan(-1000); // still on the slope
    expect(speedOf(s) * 3.6).toBeGreaterThan(250);
  });
});

describe('walking', () => {
  it('reaches walk speed and stops when input is released', () => {
    const w = planeWorld(0);
    const s = standing(w);
    run(s, w, 60, input(0, 127, 0, FACE_PLUS_X));
    expect(s.vx).toBeCloseTo(P.walkSpeed, 1);
    run(s, w, 30, input());
    expect(Math.abs(s.vx)).toBeLessThan(0.01);
  });
  it('stands still on a walkable slope', () => {
    const w = planeWorld(25);
    const s = standing(w);
    const x0 = s.px;
    run(s, w, 120, input());
    expect(Math.abs(s.px - x0)).toBeLessThan(0.01);
  });
});

describe('jetpack energy', () => {
  it('drains and regenerates at the table rates', () => {
    const w = planeWorld(0, -100000);
    const s = createMoveState(0, 0, 0, P);
    run(s, w, 60, input(Btn.Jet));
    expect(s.energy).toBeCloseTo(P.energyMax - P.jetDrain, 6);
    run(s, w, 60, input());
    expect(s.energy).toBeCloseTo(P.energyMax - P.jetDrain + P.energyRegen, 6);
  });
  it('thrust beats gravity for every class', () => {
    for (const armor of ARMOR_CLASSES) {
      const p = armorMovement(armor);
      const w = planeWorld(0);
      const s = standing(w, 0, 0, p);
      run(s, w, 60, input(Btn.Jet), p);
      expect(s.py).toBeGreaterThan(2);
    }
  });
});

describe('landing rules', () => {
  const landAndMeasure = (slopeDeg: number, vx: number, vy: number) => {
    const w = planeWorld(slopeDeg);
    const x = 0;
    const s = createMoveState(x, w.terrain.sampleSmooth(x, 0) + 0.5, 0, P);
    s.vx = vx;
    s.vy = vy;
    const before = speedOf(s);
    const ev = run(s, w, 20, input(Btn.Ski)).find((e) => e.landed)!;
    return { before, after: speedOf(s), ev };
  };
  it('keeps momentum landing along a downslope', () => {
    // Slope rises toward +x, so downhill is -x; arrive roughly parallel to it.
    const t = Math.tan((30 * Math.PI) / 180);
    const { before, after } = landAndMeasure(30, -40, -40 * t - 2);
    expect(after / before).toBeGreaterThan(0.9);
  });
  it('costs speed landing steeply on flat ground', () => {
    const { before, after, ev } = landAndMeasure(0, 30, -30);
    expect(ev.landed).toBe(true);
    expect(after / before).toBeLessThan(0.5);
  });
});

describe('air control', () => {
  it('steers but cannot build speed beyond the cap', () => {
    const w = planeWorld(0, -100000);
    const s = createMoveState(0, 0, 0, P);
    run(s, w, 60 * 20, input(0, 127, 0, FACE_PLUS_X));
    expect(s.vx).toBeLessThan(P.airSpeedCap + 0.5);
    expect(s.vx).toBeGreaterThan(P.airSpeedCap * 0.8);
  });
});

describe('collision', () => {
  it('never ends a step below the smooth ground at high speed on real terrain', async () => {
    const { Maps, loadMap, worldFromMap } = await import('../src/index.js');
    const world = worldFromMap(loadMap(Maps.test_terrain!));
    const rng = new Rng(99);
    const s = createMoveState(0, 300, 0, P);
    for (let i = 0; i < 60 * 60; i++) {
      const buttons = (rng.next() < 0.8 ? Btn.Ski : 0) | (rng.next() < 0.3 ? Btn.Jet : 0);
      stepMovement(
        s,
        input(buttons, 127, rng.int(-127, 127), rng.range(-Math.PI, Math.PI)),
        P,
        world,
        DT,
      );
      const ground = world.terrain.sampleSmooth(s.px, s.pz);
      expect(s.py).toBeGreaterThanOrEqual(ground - 1e-9);
      expect(Number.isFinite(s.px + s.py + s.pz + s.vx + s.vy + s.vz)).toBe(true);
    }
  });
  it('cannot pass through a box, and can stand on top of it', () => {
    const box = { cx: 10, cy: 2, cz: 0, hx: 2, hy: 2, hz: 5, c: 1, s: 0 };
    const w = planeWorld(0, 0, [box]);
    const s = standing(w);
    s.vx = 60;
    run(s, w, 60, input(Btn.Ski));
    expect(s.px).toBeLessThan(10 - 2);
    // Drop onto the top.
    const t = createMoveState(10, 8, 0, P);
    run(t, w, 120, input());
    expect(t.py).toBeCloseTo(4, 1);
    expect(t.grounded).toBe(true);
    expect(t.mode).toBe(MoveMode.Walking);
  });
});

describe('determinism', () => {
  const randomInputs = (n: number, seed: number) => {
    const rng = new Rng(seed);
    return Array.from({ length: n }, (_, i) => ({
      seq: (i + 1) & 0xffff,
      moveX: rng.int(-127, 127),
      moveY: rng.int(-127, 127),
      buttons: rng.int(0, 7),
      yaw: rng.int(0, 65535),
      pitch: 0,
    }));
  };
  const world = planeWorld(12);

  it('same inputs produce bit-identical states (replay test)', () => {
    const frames = randomInputs(60 * 30, 5);
    const start = createMoveState(0, 50, 0, P);
    const a = simulate(start, frames, P, world, DT);
    const b = simulate(start, frames, P, world, DT);
    expect(statesEqual(a, b)).toBe(true);
    expect(packState(a)).toEqual(packState(b));
  });

  it('golden run is pinned (changing movement code must be deliberate)', () => {
    const frames = randomInputs(600, 11);
    const fixed = { ...P, drag: 0.0006, skiFriction: 0.01 };
    const end = simulate(createMoveState(0, 50, 0, fixed), frames, fixed, world, DT);
    expect(packState(end).map((v) => Number(v.toPrecision(12)))).toMatchSnapshot();
  });

  it('state packs and unpacks exactly', () => {
    const s = simulate(createMoveState(0, 50, 0, P), randomInputs(100, 3), P, world, DT);
    expect(statesEqual(unpackState(packState(s)), s)).toBe(true);
  });

  it('ghost files round-trip and replay exactly', () => {
    const frames = randomInputs(600, 21);
    const start = createMoveState(0, 50, 0, P);
    const rec = new GhostRecorder('plane', 'Medium', P, 60, start);
    frames.forEach((f) => rec.push(f));
    const ghost = JSON.parse(JSON.stringify(rec.finish({ label: 'test', timeSec: 10 })));
    expect(decodeInputs(encodeInputs(frames))).toEqual(frames);
    const player = new GhostPlayer(ghost, world);
    while (player.step());
    expect(statesEqual(player.state, simulate(start, frames, P, world, DT))).toBe(true);
  });
});

describe('DT_ArmorMovement', () => {
  it('has distinct Light, Medium and Heavy rows', () => {
    const sums = ARMOR_CLASSES.map((a) => movementChecksum(armorMovement(a)));
    expect(new Set(sums).size).toBe(3);
    expect(armorMovement('Light').mass).toBeLessThan(armorMovement('Heavy').mass);
  });
  it('sanitizes tuning-console values into range', () => {
    const p = sanitizeMovement({ ...P, drag: -1, mass: Number.NaN, airControl: 5 });
    expect(p.drag).toBe(0);
    expect(p.mass).toBe(40);
    expect(p.airControl).toBe(1);
  });
});

describe('smooth surface never overshoots', () => {
  it('stays within the neighbouring grid heights at a cliff edge (no phantom lips)', () => {
    const hf = new Heightfield(64, 4);
    for (let j = 0; j < hf.verts; j++)
      for (let i = 0; i < hf.verts; i++)
        hf.heights[j * hf.verts + i] = hf.vertexX(i) < 0 ? 100 : 20;
    for (let x = -12; x <= 12; x += 0.1) {
      const h = hf.smoothHeight(x, 0);
      expect(h).toBeLessThanOrEqual(100 + 1e-9);
      expect(h).toBeGreaterThanOrEqual(20 - 1e-9);
    }
  });
});
