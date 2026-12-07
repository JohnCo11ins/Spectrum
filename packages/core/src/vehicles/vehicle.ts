import vehicleTable from '../data/DT_Vehicles.json';
import { validateTable, type DataTable } from '../data/tables.js';
import { fnv1a } from '../math/checksum.js';
import { DEG2RAD, HALF_PI, atan, cos, sin, wrapAngle } from '../math/dmath.js';
import { Btn, dequantizePitch, dequantizeYaw, type InputFrame } from '../movement/input.js';
import { collideBox, type MoveWorld } from '../movement/world.js';
import type { SmoothSample } from '../terrain/heightfield.js';

/**
 * Vehicles (Sprint 7): the Skimmer hover bike, the Swift light fighter and the
 * Ferry transport. Like player movement, a vehicle steps deterministically
 * from one input frame per tick, so the driver predicts it exactly and the
 * server reproduces it. The vehicle's state travels inside the driver's
 * player state (see sim/player.ts): the driver's prediction, reconciliation
 * and replays cover it with no extra machinery.
 */

/** Target ids at or above this are vehicles (structures from 256, players 1-255). */
export const VEHICLE_ID_BASE = 1 << 20;
/** A burning flare's target id: VEHICLE_FLARE_BASE + vehicle id. */
export const VEHICLE_FLARE_BASE = VEHICLE_ID_BASE + (1 << 16);

export const enum VehicleKind {
  Skimmer = 0,
  Swift = 1,
  Ferry = 2,
}

export const enum VehicleModel {
  Hover = 0,
  Flight = 1,
}

/** One row of DT_Vehicles. */
export interface VehicleDef {
  model: number;
  seats: number;
  health: number;
  /** kg: knockback scale and roadkill weight. */
  mass: number;
  /** Collision cylinder radius and height (m); length is for probes and art. */
  radius: number;
  length: number;
  height: number;
  /** Hover: ride height above the ground (m), spring stiffness (1/s^2) and damping (1/s). */
  hoverHeight: number;
  springK: number;
  springDamp: number;
  /** Hover: share of gravity's downhill pull kept on slopes (skiing for bikes). */
  slopeGravity: number;
  /** Forward acceleration at full throttle (m/s^2). */
  thrust: number;
  /** Flight: share of thrust with the throttle released (0 for hovering craft). */
  idleThrust: number;
  /** Throttle back: this share of thrust in reverse. */
  reverseScale: number;
  /** Top speed on thrust alone (quadratic drag). */
  maxSpeed: number;
  turnDegPerSec: number;
  pitchDegPerSec: number;
  maxPitchDeg: number;
  /** Bank shown at a full-rate turn (degrees). */
  rollMaxDeg: number;
  /** How fast velocity swings toward the heading (1/s): grip for bikes, "wings" for fliers. */
  grip: number;
  /** Hover: control left in the air (0..1). */
  airControl: number;
  /** Flight: speed at which lift fully cancels gravity (m/s); low values hover. */
  liftSpeed: number;
  gravityScale: number;
  /** Flight: climb / descend acceleration on Jump / Ski (hovering transports). */
  vertAccel: number;
  strafeAccel: number;
  boostAccel: number;
  energyMax: number;
  energyRegen: number;
  boostDrain: number;
  /** Damage taken per damage type (Explosive, Bullet, Energy). */
  takeExplosive: number;
  takeBullet: number;
  takeEnergy: number;
  /** Impacts faster than this hurt the vehicle (m/s into the surface)... */
  crashSpeed: number;
  /** ...by this much per m/s above it. */
  crashDamagePerMps: number;
  /** Hitting an enemy faster than this is a roadkill hit (relative m/s)... */
  roadkillSpeed: number;
  /** ...for this much damage per m/s. */
  roadkillDamagePerMps: number;
  /** Flares carried (break missile locks). */
  flares: number;
  flareTicks: number;
  /** Per team, alive at once. */
  teamLimit: number;
  padCooldownSeconds: number;
  /** A destroyed vehicle's wreck stays this long. */
  wreckSeconds: number;
  /** An empty vehicle away from its pad is removed after this long. */
  abandonSeconds: number;
}

type R = [number, number];
export const VehicleSchema: { [K in keyof VehicleDef]: R } = {
  model: [0, 1],
  seats: [1, 5],
  health: [1, 10000],
  mass: [10, 20000],
  radius: [0.3, 6],
  length: [0.5, 20],
  height: [0.3, 8],
  hoverHeight: [0, 5],
  springK: [0, 1000],
  springDamp: [0, 100],
  slopeGravity: [0, 1],
  thrust: [0, 200],
  idleThrust: [0, 1],
  reverseScale: [0, 1],
  maxSpeed: [1, 200],
  turnDegPerSec: [1, 720],
  pitchDegPerSec: [0, 720],
  maxPitchDeg: [0, 89],
  rollMaxDeg: [0, 89],
  grip: [0, 20],
  airControl: [0, 1],
  liftSpeed: [0.1, 200],
  gravityScale: [0, 3],
  vertAccel: [0, 100],
  strafeAccel: [0, 100],
  boostAccel: [0, 200],
  energyMax: [0, 500],
  energyRegen: [0, 100],
  boostDrain: [0, 200],
  takeExplosive: [0, 5],
  takeBullet: [0, 5],
  takeEnergy: [0, 5],
  crashSpeed: [1, 200],
  crashDamagePerMps: [0, 200],
  roadkillSpeed: [1, 200],
  roadkillDamagePerMps: [0, 50],
  flares: [0, 10],
  flareTicks: [0, 1200],
  teamLimit: [0, 16],
  padCooldownSeconds: [0, 600],
  wreckSeconds: [0, 60],
  abandonSeconds: [5, 3600],
};

export const VehicleTable = validateTable(vehicleTable as DataTable<VehicleDef>, VehicleSchema);
export const VEHICLE_NAMES = Object.keys(VehicleTable.rows);
export const VEHICLES: readonly VehicleDef[] = VEHICLE_NAMES.map((n) => VehicleTable.rows[n]!);

export function vehicleId(name: string): number {
  const i = VEHICLE_NAMES.indexOf(name);
  if (i < 0) throw new Error(`DT_Vehicles: no row ${name}`);
  return i;
}

export function vehiclesChecksum(): number {
  const keys = Object.keys(VehicleSchema) as (keyof VehicleDef)[];
  return fnv1a(new Float64Array(VEHICLES.flatMap((v) => keys.map((k) => v[k]))));
}

export const enum SeatRole {
  Driver = 0,
  Gunner = 1,
  Passenger = 2,
}

/** A seat in vehicle space (x right, y up, z forward is -z like players' view). */
export interface SeatDef {
  role: SeatRole;
  x: number;
  y: number;
  z: number;
  /** The rider can be shot (open seat); otherwise hits land on the vehicle. */
  exposed: boolean;
}

/**
 * Seat layouts belong with the models (art), like structure collision boxes.
 * The Ferry: pilot, belly gunner, three open bench seats on the sides.
 */
export const SEATS: readonly (readonly SeatDef[])[] = [
  [{ role: SeatRole.Driver, x: 0, y: 0.55, z: 0.25, exposed: true }],
  [{ role: SeatRole.Driver, x: 0, y: 0.7, z: -0.6, exposed: false }],
  [
    { role: SeatRole.Driver, x: 0, y: 1.6, z: -2.4, exposed: false },
    { role: SeatRole.Gunner, x: 0, y: 0.2, z: -0.6, exposed: false },
    { role: SeatRole.Passenger, x: -1.9, y: 1.1, z: 0.4, exposed: true },
    { role: SeatRole.Passenger, x: 1.9, y: 1.1, z: 0.4, exposed: true },
    { role: SeatRole.Passenger, x: 0, y: 1.4, z: 2.2, exposed: true },
  ],
];

/**
 * Simulated vehicle state. Position is the bottom centre of the hull; yaw
 * follows the player-view convention (forward = -sin yaw, -cos yaw).
 */
export interface VehicleState {
  kind: number;
  px: number;
  py: number;
  pz: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  pitch: number;
  roll: number;
  energy: number;
  health: number;
  /** Ticks until the driver's gun fires again. */
  cooldown: number;
  flares: number;
  /** Ticks left on the active flare (missiles chase it instead). */
  flareTicks: number;
  /** 1 when on (or hovering over) the ground. */
  grounded: number;
}

const FIELDS = [
  'kind',
  'px',
  'py',
  'pz',
  'vx',
  'vy',
  'vz',
  'yaw',
  'pitch',
  'roll',
  'energy',
  'health',
  'cooldown',
  'flares',
  'flareTicks',
  'grounded',
] as const;
export const VEHICLE_PACKED_LENGTH = FIELDS.length;
/** Index of health in the packed vehicle: the server changes it (damage), prediction does not. */
export const VEHICLE_HEALTH_INDEX = FIELDS.indexOf('health');

export function packVehicle(v: VehicleState): number[] {
  return FIELDS.map((k) => v[k]);
}

export function unpackVehicle(a: readonly number[]): VehicleState {
  const v = {} as VehicleState;
  FIELDS.forEach((k, i) => (v[k] = a[i]!));
  return v;
}

export function createVehicle(
  kind: number,
  x: number,
  y: number,
  z: number,
  yaw: number,
): VehicleState {
  const d = VEHICLES[kind]!;
  return {
    kind,
    px: x,
    py: y,
    pz: z,
    vx: 0,
    vy: 0,
    vz: 0,
    yaw: wrapAngle(yaw),
    pitch: 0,
    roll: 0,
    energy: d.energyMax,
    health: d.health,
    cooldown: 0,
    flares: d.flares,
    flareTicks: 0,
    grounded: 1,
  };
}

/** Damage after the vehicle's armor (damage type index: Explosive, Bullet, Energy). */
export function vehicleDamage(
  kind: number,
  damageType: number,
  damage: number,
  weaponScale = 1,
): number {
  const d = VEHICLES[kind]!;
  const k = damageType === 0 ? d.takeExplosive : damageType === 1 ? d.takeBullet : d.takeEnergy;
  return damage * k * weaponScale;
}

/** A seat's world position (yaw only: riders sit upright). */
export function seatPosition(
  v: VehicleState,
  seat: number,
  out: { x: number; y: number; z: number } = { x: 0, y: 0, z: 0 },
): { x: number; y: number; z: number } {
  const s = SEATS[v.kind]?.[seat] ?? SEATS[v.kind]![0]!;
  const c = cos(v.yaw);
  const sn = sin(v.yaw);
  // Ry(yaw): local (x, z) -> world (c*x + s*z, -s*x + c*z).
  out.x = v.px + c * s.x + sn * s.z;
  out.y = v.py + s.y;
  out.z = v.pz - sn * s.x + c * s.z;
  return out;
}

/** Where a rider lands on leaving: beside the vehicle, or thrown clear above it when fast. */
export function exitPosition(
  v: VehicleState,
  seat: number,
): { x: number; y: number; z: number; vx: number; vy: number; vz: number } {
  const d = VEHICLES[v.kind]!;
  const speed = Math.sqrt(v.vx * v.vx + v.vy * v.vy + v.vz * v.vz);
  const s = SEATS[v.kind]?.[seat] ?? SEATS[v.kind]![0]!;
  const c = cos(v.yaw);
  const sn = sin(v.yaw);
  if (speed > EJECT_SPEED || v.grounded === 0) {
    // Ejection: straight up, out of the hull, keeping the vehicle's momentum.
    return {
      x: v.px,
      y: v.py + d.height + 1.2,
      z: v.pz,
      vx: v.vx,
      vy: v.vy + EJECT_UP,
      vz: v.vz,
    };
  }
  // Step off on the seat's side (left for centre seats).
  const side = s.x > 0.1 ? 1 : -1;
  const off = d.radius + 0.9;
  return {
    x: v.px + c * side * off,
    y: v.py + 0.3,
    z: v.pz - sn * side * off,
    vx: v.vx,
    vy: v.vy,
    vz: v.vz,
  };
}

/** Faster than this (m/s), leaving a vehicle is an ejection. */
export const EJECT_SPEED = 12;
export const EJECT_UP = 9;
/** Players can enter a vehicle within this distance of a seat or the hull (m). */
export const ENTER_RANGE = 4;

export interface VehicleStepEvents {
  boosting: boolean;
  /** Damage the vehicle did to itself crashing this step. */
  crashDamage: number;
  /** Fired the driver's gun (counter of the shot). */
  fired: boolean;
  flare: boolean;
}

/** A vehicle shot request: the driver's gun fired (spawned by the caller with this geometry). */
export interface VehicleShot {
  /** Muzzle in world space and the aim direction. */
  ox: number;
  oy: number;
  oz: number;
  dx: number;
  dy: number;
  dz: number;
}

const MAX_SUBSTEP_TRAVEL = 0.5;
const MAX_SUBSTEPS = 10;
const GRAVITY = 20;
/** Skid drag on a flier's belly, per second. */
const SKID_FRICTION = 0.6;
const sample: SmoothSample = { h: 0, dx: 0, dz: 0 };

/** Ground under a point: terrain or the top of a box no higher than `below` (m). */
function probeGround(world: MoveWorld, x: number, z: number, below: number): number {
  let g = world.terrain.sample(x, z);
  for (const b of world.boxes) {
    const top = b.cy + b.hy;
    if (top <= g || top > below) continue;
    const dx = x - b.cx;
    const dz = z - b.cz;
    const lx = dx * b.c - dz * b.s;
    const lz = dx * b.s + dz * b.c;
    if (lx > -b.hx && lx < b.hx && lz > -b.hz && lz < b.hz) g = top;
  }
  return g;
}

/**
 * Advance a vehicle by dt under the driver's input (null: nobody driving).
 * Mutates `v`. `gun` receives the driver gun's muzzle and aim when it fires
 * (pass null when replaying, so nothing fires twice).
 */
export function stepVehicle(
  v: VehicleState,
  input: InputFrame | null,
  world: MoveWorld,
  dt: number,
  gun: VehicleShot[] | null,
  gunRefireTicks = 0,
): VehicleStepEvents {
  const d = VEHICLES[v.kind]!;
  const ev: VehicleStepEvents = { boosting: false, crashDamage: 0, fired: false, flare: false };
  if (v.cooldown > 0) v.cooldown--;
  if (v.flareTicks > 0) v.flareTicks--;
  const buttons = input?.buttons ?? 0;
  if (input && (buttons & Btn.AltFire) !== 0 && v.flares > 0 && v.flareTicks === 0) {
    v.flares--;
    v.flareTicks = d.flareTicks;
    ev.flare = true;
  }

  // ---- heading: turn toward the driver's view at the vehicle's rates.
  const yaw0 = v.yaw;
  if (input) {
    const dy = wrapAngle(dequantizeYaw(input.yaw) - v.yaw);
    const maxTurn = d.turnDegPerSec * DEG2RAD * dt;
    v.yaw = wrapAngle(v.yaw + Math.max(-maxTurn, Math.min(maxTurn, dy)));
    if (d.model === VehicleModel.Flight) {
      const lim = d.maxPitchDeg * DEG2RAD;
      const want = Math.max(-lim, Math.min(lim, dequantizePitch(input.pitch)));
      const maxP = d.pitchDegPerSec * DEG2RAD * dt;
      v.pitch += Math.max(-maxP, Math.min(maxP, want - v.pitch));
    }
  }
  const turnRate = wrapAngle(v.yaw - yaw0) / dt;
  const throttle = input ? input.moveY / 127 : 0;
  const strafe = input ? input.moveX / 127 : 0;
  // Bank into turns (and strafes): visual for bikes, felt for fliers.
  const rollTarget =
    (-Math.max(-1, Math.min(1, turnRate / (d.turnDegPerSec * DEG2RAD))) - strafe * 0.4) *
    d.rollMaxDeg *
    DEG2RAD;
  v.roll += (rollTarget - v.roll) * Math.min(1, 6 * dt);

  const boostHeld = input !== null && (buttons & Btn.Jet) !== 0;
  const boosting = boostHeld && v.energy > 0;
  ev.boosting = boosting;

  const speed0 = Math.sqrt(v.vx * v.vx + v.vy * v.vy + v.vz * v.vz);
  let n = Math.ceil((speed0 * dt) / MAX_SUBSTEP_TRAVEL);
  if (n < 1) n = 1;
  if (n > MAX_SUBSTEPS) n = MAX_SUBSTEPS;
  const h = dt / n;
  const crash = { done: false };
  const sy = sin(v.yaw);
  const cy = cos(v.yaw);
  // forward (-sin, 0, -cos), right (cos, 0, -sin)
  const fx = -sy;
  const fz = -cy;
  const rx = cy;
  const rz = -sy;

  for (let i = 0; i < n; i++) {
    if (boosting) {
      v.energy -= d.boostDrain * h;
      if (v.energy < 0) v.energy = 0;
    } else if (!boostHeld) {
      v.energy += d.energyRegen * h;
      if (v.energy > d.energyMax) v.energy = d.energyMax;
    }
    if (d.model === VehicleModel.Hover)
      hoverForces(v, d, world, h, input !== null, throttle, strafe, boosting, fx, fz, rx, rz);
    else flightForces(v, d, h, input, throttle, strafe, boosting, rx, rz);
    v.px += v.vx * h;
    v.py += v.vy * h;
    v.pz += v.vz * h;
    ev.crashDamage += collide(v, d, world, crash, h);
  }

  // ---- driver's gun (replays pass gun = null: the cooldown keeps step, nothing spawns)
  if (input && gunRefireTicks > 0 && (buttons & Btn.Fire) !== 0 && v.cooldown === 0) {
    v.cooldown = gunRefireTicks;
    ev.fired = true;
    if (gun) {
      const yawV = dequantizeYaw(input.yaw);
      const pitch = dequantizePitch(input.pitch);
      const cp = cos(pitch);
      gun.push({
        ox: v.px + fx * (d.length * 0.5 + 0.6),
        oy: v.py + d.height * 0.5,
        oz: v.pz + fz * (d.length * 0.5 + 0.6),
        dx: -sin(yawV) * cp,
        dy: sin(pitch),
        dz: -cos(yawV) * cp,
      });
    }
  }
  if (ev.crashDamage > 0) v.health = Math.max(0, v.health - ev.crashDamage);
  return ev;
}

function hoverForces(
  v: VehicleState,
  d: VehicleDef,
  world: MoveWorld,
  h: number,
  driven: boolean,
  throttle: number,
  strafe: number,
  boosting: boolean,
  fx: number,
  fz: number,
  rx: number,
  rz: number,
): void {
  // Four ray-cast springs at the corners of the hull.
  const hl = d.length * 0.4;
  const hw = d.radius * 0.6;
  const reach = d.hoverHeight * 2.2;
  const below = v.py + 0.6;
  let lift = 0;
  let contacts = 0;
  let front = 0;
  let back = 0;
  let left = 0;
  let right = 0;
  for (let k = 0; k < 4; k++) {
    const sf = k < 2 ? 1 : -1;
    const sr = k % 2 === 0 ? 1 : -1;
    const x = v.px + fx * hl * sf + rx * hw * sr;
    const z = v.pz + fz * hl * sf + rz * hw * sr;
    const g = probeGround(world, x, z, below);
    const gap = v.py - g;
    if (sf > 0) front += g;
    else back += g;
    if (sr > 0) right += g;
    else left += g;
    if (gap < reach) {
      contacts++;
      lift += d.springK * (d.hoverHeight - gap) - d.springDamp * v.vy;
    }
  }
  v.vy += (lift / 4 - GRAVITY * d.gravityScale) * h;
  v.grounded = contacts > 0 ? 1 : 0;
  // Lean with the ground under the probes.
  const pitchTarget = contacts > 0 ? atan((front - back) / 2 / (2 * hl)) : 0;
  const rollGround = contacts > 0 ? atan((left - right) / 2 / (2 * hw)) : 0;
  v.pitch += (pitchTarget - v.pitch) * Math.min(1, 8 * h);
  v.roll += rollGround * Math.min(1, 8 * h) * 0.5;

  const control = contacts > 0 ? 1 : d.airControl;
  if (driven) {
    const t = throttle >= 0 ? throttle : throttle * d.reverseScale;
    let ax = fx * d.thrust * t * control + rx * d.strafeAccel * strafe * control;
    let az = fz * d.thrust * t * control + rz * d.strafeAccel * strafe * control;
    if (boosting) {
      ax += fx * d.boostAccel;
      az += fz * d.boostAccel;
    }
    v.vx += ax * h;
    v.vz += az * h;
  }
  if (contacts > 0) {
    // Downhill pull: the bike skis like its rider.
    world.terrain.sampleSmooth(v.px, v.pz, sample);
    v.vx -= sample.dx * GRAVITY * d.slopeGravity * h;
    v.vz -= sample.dz * GRAVITY * d.slopeGravity * h;
    // Grip: sideways slip bleeds off; an empty bike also brakes to a stop.
    const lat = v.vx * rx + v.vz * rz;
    const k = Math.min(1, d.grip * h);
    v.vx -= rx * lat * k;
    v.vz -= rz * lat * k;
    if (!driven) {
      const b = Math.min(1, 2 * h);
      v.vx -= v.vx * b;
      v.vz -= v.vz * b;
    }
  }
  // Quadratic drag sets the top speed on thrust alone.
  const hs = Math.sqrt(v.vx * v.vx + v.vz * v.vz);
  if (hs > 0) {
    const kd = (d.thrust / (d.maxSpeed * d.maxSpeed)) * hs * h;
    v.vx -= v.vx * Math.min(1, kd);
    v.vz -= v.vz * Math.min(1, kd);
  }
}

function flightForces(
  v: VehicleState,
  d: VehicleDef,
  h: number,
  input: InputFrame | null,
  throttle: number,
  strafe: number,
  boosting: boolean,
  rx: number,
  rz: number,
): void {
  const cp = cos(v.pitch);
  const nx = -sin(v.yaw) * cp;
  const ny = sin(v.pitch);
  const nz = -cos(v.yaw) * cp;
  const speed = Math.sqrt(v.vx * v.vx + v.vy * v.vy + v.vz * v.vz);
  let ax = 0;
  let ay = -GRAVITY * d.gravityScale;
  let az = 0;
  if (input) {
    const t =
      throttle >= 0
        ? d.idleThrust + (1 - d.idleThrust) * throttle
        : d.idleThrust > 0
          ? d.idleThrust * (1 + throttle * 0.8)
          : throttle * d.reverseScale;
    const thrust = d.thrust * t + (boosting ? d.boostAccel : 0);
    ax += nx * thrust + rx * d.strafeAccel * strafe;
    ay += ny * thrust;
    az += nz * thrust + rz * d.strafeAccel * strafe;
    // Lift: stall-free, it fades in with airspeed (hovering craft have it at a crawl).
    ay += GRAVITY * d.gravityScale * Math.min(1, (speed + 1) / d.liftSpeed);
    if (d.vertAccel > 0) {
      // Climb on the jet-pack's take-off key (Space), descend on the other (C).
      if ((input.buttons & Btn.Ski) !== 0) ay += d.vertAccel;
      if ((input.buttons & Btn.Jump) !== 0) ay -= d.vertAccel;
    }
  }
  v.vx += ax * h;
  v.vy += ay * h;
  v.vz += az * h;
  if (input) {
    // Momentum swings toward the nose: the arcade "wing".
    const along = v.vx * nx + v.vy * ny + v.vz * nz;
    const k = Math.min(1, d.grip * h);
    v.vx -= (v.vx - nx * along) * k;
    v.vy -= (v.vy - ny * along) * k;
    v.vz -= (v.vz - nz * along) * k;
  }
  if (speed > 0) {
    const kd = (d.thrust / (d.maxSpeed * d.maxSpeed)) * speed * h;
    const m = Math.min(1, kd);
    v.vx -= v.vx * m;
    v.vy -= v.vy * m;
    v.vz -= v.vz * m;
  }
  if (!input) {
    // Unpiloted: the nose drops level, and it sits still once landed.
    v.pitch -= v.pitch * Math.min(1, 2 * h);
    if (v.grounded) {
      const b = Math.min(1, 3 * h);
      v.vx -= v.vx * b;
      v.vz -= v.vz * b;
    }
  }
}

/** Terrain, boxes and no-vehicle zones. Returns crash damage taken. */
function collide(
  v: VehicleState,
  d: VehicleDef,
  world: MoveWorld,
  crash: { done: boolean },
  h: number,
): number {
  let damage = 0;
  const hit = (into: number) => {
    // One crash per step at most: substeps against the same surface don't stack.
    if (into > d.crashSpeed && !crash.done) {
      damage += (into - d.crashSpeed) * d.crashDamagePerMps;
      crash.done = true;
    }
  };
  const ground = world.terrain.sampleSmooth(v.px, v.pz, sample);
  if (v.py < ground) {
    let nx = -sample.dx;
    let ny = 1;
    let nz = -sample.dz;
    const l = Math.sqrt(nx * nx + ny * ny + nz * nz);
    nx /= l;
    ny /= l;
    nz /= l;
    v.py = ground;
    const vn = v.vx * nx + v.vy * ny + v.vz * nz;
    if (vn < 0) {
      hit(-vn);
      v.vx -= nx * vn;
      v.vy -= ny * vn;
      v.vz -= nz * vn;
      if (d.model === VehicleModel.Flight) {
        // Belly landing: skids slow (per second, whatever the substep count).
        const f = Math.max(0, 1 - SKID_FRICTION * h);
        v.vx *= f;
        v.vz *= f;
      }
    }
    v.grounded = 1;
  } else if (d.model === VehicleModel.Flight) v.grounded = v.py - ground < 0.15 ? 1 : 0;
  for (const b of world.boxes) {
    const c = collideBox(b, v.px, v.py, v.pz, d.radius, d.height);
    if (!c) continue;
    v.px += c.px;
    v.py += c.py;
    v.pz += c.pz;
    const vn = v.vx * c.nx + v.vy * c.ny + v.vz * c.nz;
    if (vn < 0) {
      hit(-vn);
      v.vx -= c.nx * vn;
      v.vy -= c.ny * vn;
      v.vz -= c.nz * vn;
    }
    if (c.ny > 0.7) v.grounded = 1;
  }
  for (const zn of world.noVehicle ?? []) {
    const dx = v.px - zn.x;
    const dz = v.pz - zn.z;
    const r = zn.r + d.radius;
    const d2 = dx * dx + dz * dz;
    if (d2 >= r * r || v.py > zn.top) continue;
    // Pushed back out to the edge; speed into the zone is lost (no damage).
    const dist = Math.sqrt(d2);
    const ux = dist > 1e-6 ? dx / dist : 1;
    const uz = dist > 1e-6 ? dz / dist : 0;
    v.px = zn.x + ux * r;
    v.pz = zn.z + uz * r;
    const vn = v.vx * ux + v.vz * uz;
    if (vn < 0) {
      v.vx -= ux * vn;
      v.vz -= uz * vn;
    }
  }
  return damage;
}

/** Forward unit vector of the vehicle's nose (render, AI). */
export function vehicleForward(v: VehicleState): [number, number, number] {
  const cp = cos(v.pitch);
  return [-sin(v.yaw) * cp, sin(v.pitch), -cos(v.yaw) * cp];
}

export const VEHICLE_MAX_PITCH = HALF_PI;
