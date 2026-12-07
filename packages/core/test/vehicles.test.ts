import { describe, expect, it } from 'vitest';
import {
  Btn,
  Maps,
  MovementAuthority,
  Predictor,
  VEHICLES,
  VehicleKind,
  armorMovement,
  createVehicle,
  enterVehicle,
  loadMap,
  packPlayer,
  quantizePitch,
  quantizeYaw,
  stepVehicle,
  vehicleDamage,
  vehicleId,
  worldFromMap,
  type InputFrame,
  type Shot,
  type VehicleState,
} from '../src/index.js';

const map = loadMap(Maps.ctf_frostline!);
const world = worldFromMap(map);
const DT = 1 / 60;
const ground = (x: number, z: number) => world.terrain.sample(x, z);

function frame(seq: number, o: Partial<InputFrame> & { yawRad?: number; pitchRad?: number } = {}) {
  return {
    seq: seq & 0xffff,
    moveX: o.moveX ?? 0,
    moveY: o.moveY ?? 0,
    buttons: o.buttons ?? 0,
    yaw: quantizeYaw(o.yawRad ?? Math.PI),
    pitch: quantizePitch(o.pitchRad ?? 0),
  };
}

function drive(v: VehicleState, ticks: number, f: (i: number) => InputFrame | null): number {
  let crash = 0;
  for (let i = 0; i < ticks; i++) crash += stepVehicle(v, f(i), world, DT, null, 0).crashDamage;
  return crash;
}

const speed = (v: VehicleState) => Math.hypot(v.vx, v.vy, v.vz);

describe('vehicle data', () => {
  it('has the three launch vehicles, with the transport carrying five', () => {
    expect(vehicleId('Skimmer')).toBe(VehicleKind.Skimmer);
    expect(vehicleId('Swift')).toBe(VehicleKind.Swift);
    expect(vehicleId('Ferry')).toBe(VehicleKind.Ferry);
    expect(VEHICLES[VehicleKind.Ferry]!.seats).toBe(5);
  });

  it('explosives hurt vehicles more than bullets (anti-vehicle counters)', () => {
    for (let k = 0; k < VEHICLES.length; k++)
      expect(vehicleDamage(k, 0, 100)).toBeGreaterThan(vehicleDamage(k, 1, 100));
  });
});

describe('Skimmer hover physics', () => {
  it('settles at its ride height when nobody drives it', () => {
    const v = createVehicle(VehicleKind.Skimmer, 84, ground(84, -760) + 0.5, -760, Math.PI);
    drive(v, 180, () => null);
    const h = v.py - ground(v.px, v.pz);
    const d = VEHICLES[VehicleKind.Skimmer]!;
    expect(h).toBeGreaterThan(d.hoverHeight * 0.6);
    expect(h).toBeLessThan(d.hoverHeight * 1.2);
    expect(Math.abs(v.vy)).toBeLessThan(0.1);
    expect(speed(v)).toBeLessThan(0.5);
  });

  it('reaches about its top speed on throttle, faster on boost, and boost drains energy', () => {
    const d = VEHICLES[VehicleKind.Skimmer]!;
    const a = createVehicle(VehicleKind.Skimmer, 0, ground(0, -690) + 1, -690, Math.PI);
    drive(a, 240, (i) => frame(i, { moveY: 127 }));
    const cruise = Math.hypot(a.vx, a.vz);
    expect(cruise).toBeGreaterThan(d.maxSpeed * 0.8);
    expect(cruise).toBeLessThan(d.maxSpeed * 1.25);
    const b = createVehicle(VehicleKind.Skimmer, 0, ground(0, -690) + 1, -690, Math.PI);
    drive(b, 120, (i) => frame(i, { moveY: 127, buttons: Btn.Jet }));
    expect(Math.hypot(b.vx, b.vz)).toBeGreaterThan(Math.hypot(a.vx, a.vz) * 0.95);
    expect(b.energy).toBeLessThan(d.energyMax);
  });

  it('turns toward the driver view at its turn rate', () => {
    const v = createVehicle(VehicleKind.Skimmer, 0, ground(0, -690) + 1, -690, Math.PI);
    drive(v, 30, (i) => frame(i, { moveY: 60, yawRad: Math.PI / 2 }));
    // 0.5 s at 150 deg/s: 75 degrees of the 90 asked for.
    const turned = Math.PI - v.yaw;
    expect(turned).toBeGreaterThan(1.2);
    expect(turned).toBeLessThan(1.4);
  });

  it('is pushed out of a no-vehicle zone (the flag stand)', () => {
    const zone = world.noVehicle!.find((z) => Math.abs(z.x) < 1 && Math.abs(z.z + 736) < 1)!;
    expect(zone).toBeTruthy();
    const v = createVehicle(VehicleKind.Skimmer, 0, ground(0, -700) + 1, -700, 0);
    // Yaw 0 faces -z: straight at the flag stand.
    drive(v, 240, (i) => frame(i, { moveY: 127, yawRad: 0 }));
    expect(Math.hypot(v.px - zone.x, v.pz - zone.z)).toBeGreaterThanOrEqual(
      zone.r + VEHICLES[0]!.radius - 0.01,
    );
  });

  it('crashing into a wall at speed damages it', () => {
    // The Centre Gate stands across the middle route.
    const v = createVehicle(VehicleKind.Skimmer, 0, ground(0, -690) + 1, -690, Math.PI);
    const crash = drive(v, 420, (i) => frame(i, { moveY: 127 }));
    expect(crash).toBeGreaterThan(50);
    expect(v.health).toBeLessThan(VEHICLES[0]!.health);
  });
});

describe('flight model', () => {
  it('the Swift takes off on throttle alone, then climbs where it points', () => {
    const v = createVehicle(VehicleKind.Swift, 0, ground(0, -690), -690, Math.PI);
    drive(v, 150, (i) => frame(i, { moveY: 127 }));
    expect(speed(v)).toBeGreaterThan(30);
    const y0 = v.py;
    drive(v, 300, (i) => frame(i, { moveY: 127, pitchRad: 0.35 }));
    expect(v.py - y0).toBeGreaterThan(60);
    expect(v.health).toBe(VEHICLES[VehicleKind.Swift]!.health);
  });

  it('has momentum: a hard turn swings the velocity round over time, not at once', () => {
    const v = createVehicle(VehicleKind.Swift, 0, ground(0, -690) + 60, -690, Math.PI);
    v.vz = 80;
    stepVehicle(v, frame(0, { moveY: 127, pitchRad: 0 }), world, DT, null, 0);
    drive(v, 12, (i) => frame(i, { moveY: 127, yawRad: Math.PI / 2 }));
    // The nose has turned well past the velocity.
    const velYaw = Math.atan2(-v.vx, -v.vz);
    expect(Math.abs(v.yaw - velYaw)).toBeGreaterThan(0.05);
  });

  it('never stalls: slowed right down in the air it sinks gently instead of dropping', () => {
    const v = createVehicle(VehicleKind.Swift, 0, ground(0, -690) + 200, -690, Math.PI);
    drive(v, 120, (i) => frame(i, { moveY: -127 }));
    expect(v.vy).toBeGreaterThan(-25);
  });

  it('the Ferry hovers, climbs on Ski (Space) and descends on Jump (C)', () => {
    const v = createVehicle(VehicleKind.Ferry, 0, ground(0, -690), -690, Math.PI);
    drive(v, 120, (i) => frame(i, { buttons: Btn.Ski }));
    const top = v.py;
    expect(top - ground(v.px, v.pz)).toBeGreaterThan(5);
    drive(v, 60, (i) => frame(i));
    expect(Math.abs(v.py - top)).toBeLessThan(6);
    drive(v, 120, (i) => frame(i, { buttons: Btn.Jump }));
    expect(v.py).toBeLessThan(top);
  });

  it('an unpiloted flier falls, and a hard landing wrecks it', () => {
    const v = createVehicle(VehicleKind.Swift, 0, ground(0, -690) + 150, -690, Math.PI);
    drive(v, 600, () => null);
    expect(v.py - ground(v.px, v.pz)).toBeLessThan(0.2);
    expect(v.health).toBeLessThan(VEHICLES[VehicleKind.Swift]!.health);
  });

  it('flares: AltFire spends one and starts the flare timer', () => {
    const v = createVehicle(VehicleKind.Swift, 0, ground(0, -690) + 60, -690, Math.PI);
    const n = v.flares;
    stepVehicle(v, frame(0, { buttons: Btn.AltFire, moveY: 127 }), world, DT, null, 0);
    expect(v.flares).toBe(n - 1);
    expect(v.flareTicks).toBeGreaterThan(0);
    // Held AltFire does not burn the rest while one is active.
    drive(v, 30, (i) => frame(i, { buttons: Btn.AltFire, moveY: 127 }));
    expect(v.flares).toBe(n - 1);
  });
});

describe('driving is predicted like movement', () => {
  const spawnAt = (x: number, z: number): [number, number, number] => [x, ground(x, z) + 1, z];

  function seatedPair(kind: number) {
    const params = armorMovement('Medium');
    const spawn = spawnAt(0, -690);
    const auth = new MovementAuthority(params, world, spawn, { dt: DT, owner: 3 });
    const v = createVehicle(kind, spawn[0], spawn[1], spawn[2], Math.PI);
    enterVehicle(auth.sim, 1, v, 0);
    const pred = new Predictor(params, world, auth.sim, DT, 3);
    return { auth, pred, v };
  }

  it('the driver predicts the vehicle bit for bit, shots included', () => {
    const { auth, pred, v } = seatedPair(VehicleKind.Swift);
    const serverShots: Shot[] = [];
    const clientShots: Shot[] = [];
    let peak = 0;
    for (let i = 0; i < 600; i++) {
      const f = frame(i, {
        moveY: 127,
        pitchRad: i > 120 ? 0.3 * Math.sin(i / 50) : 0,
        yawRad: Math.PI + 0.6 * Math.sin(i / 80),
        buttons: (i % 90 < 30 ? Btn.Fire : 0) | (i > 200 && i < 260 ? Btn.Jet : 0),
      });
      pred.apply(f, clientShots);
      auth.receive([f]);
      auth.tick(undefined, serverShots);
      if (i % 3 === 0) pred.reconcile(packPlayer(auth.sim), auth.lastSeq);
      peak = Math.max(peak, v.py - ground(v.px, v.pz));
    }
    expect(pred.stats.corrections).toBe(0);
    expect(serverShots.length).toBeGreaterThan(10);
    expect(clientShots.map((s) => [s.counter, s.ox, s.dy])).toEqual(
      serverShots.map((s) => [s.counter, s.ox, s.dy]),
    );
    // The server's vehicle object is the one the driver's sim steps.
    expect(auth.sim.veh).toBe(v);
    expect(peak).toBeGreaterThan(20);
  });

  it('server damage to the vehicle resyncs without a misprediction', () => {
    const { auth, pred, v } = seatedPair(VehicleKind.Skimmer);
    for (let i = 0; i < 120; i++) {
      const f = frame(i, { moveY: 100 });
      pred.apply(f);
      auth.receive([f]);
      auth.tick();
      if (i === 60) v.health -= 40;
      pred.reconcile(packPlayer(auth.sim), auth.lastSeq);
    }
    expect(pred.stats.corrections).toBe(0);
    expect(pred.stats.combatResyncs).toBeGreaterThan(0);
    expect(pred.sim.veh!.health).toBe(v.health);
  });

  it('Use gets the driver out, predicted: ejected upward at speed, momentum kept', () => {
    const { auth, pred } = seatedPair(VehicleKind.Skimmer);
    let left = 0;
    for (let i = 0; i < 200; i++) {
      const f = frame(i, { moveY: 127, buttons: i === 150 ? Btn.Use : 0 });
      pred.apply(f);
      auth.receive([f]);
      auth.tick((e) => {
        if (e.leftVehicle) left++;
      });
      if (i === 150) {
        expect(auth.sim.seat.vid).toBe(-1);
        expect(auth.sim.veh).toBeNull();
        expect(auth.sim.move.vy).toBeGreaterThan(5);
        expect(Math.hypot(auth.sim.move.vx, auth.sim.move.vz)).toBeGreaterThan(30);
      }
      pred.reconcile(packPlayer(auth.sim), auth.lastSeq);
    }
    expect(left).toBe(1);
    expect(pred.stats.corrections).toBe(0);
    expect(pred.stats.seatChanges).toBe(0);
  });

  it('entering is the server’s call: a seat change, not a misprediction', () => {
    const params = armorMovement('Medium');
    const spawn = spawnAt(0, -690);
    const auth = new MovementAuthority(params, world, spawn, { dt: DT, owner: 3 });
    const pred = new Predictor(params, world, auth.sim, DT, 3);
    const v = createVehicle(VehicleKind.Ferry, 2, spawn[1], -690, Math.PI);
    let requested = 0;
    for (let i = 0; i < 120; i++) {
      const f = frame(i, { buttons: i === 40 ? Btn.Use : 0 });
      pred.apply(f);
      auth.receive([f]);
      auth.tick((e) => {
        if (e.useRequest) {
          requested++;
          enterVehicle(auth.sim, 7, v, 2);
        }
      });
      pred.reconcile(packPlayer(auth.sim), auth.lastSeq);
    }
    expect(requested).toBe(1);
    expect(pred.sim.seat).toMatchObject({ vid: 7, slot: 2 });
    expect(pred.stats.corrections).toBe(0);
    expect(pred.stats.seatChanges).toBe(1);
  });
});
