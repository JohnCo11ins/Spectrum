import type { AnimalDef } from './animals';

/**
 * Movement rules: sliding, jetpack and air control. Roblox's physics integrates the motion (and
 * resolves collisions with terrain and parts); these functions decide the forces. The client
 * applies them to its own animal, and the server uses the same limits to reject impossible
 * movement. `simulateSlope` runs the same maths without Roblox, for tuning and tests.
 */
export const GRAVITY = 196.2;

/** No animal moves faster than this, falling or sliding: the server's hard speed limit. */
export const MAX_SPEED = 420;

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface JetState {
  energy: number;
  /** Thrusting this step. */
  thrusting: boolean;
}

/** Seconds on the ground before the tank starts to refill: hops can't top it up mid-fight. */
export const JET_REFUEL_DELAY = 0.9;
/** Run the tank dry and the jet overheats: it won't start again until refilled to this share. */
export const JET_COOL_SHARE = 0.5;

/** What the jetpack remembers between steps (updated in place by updateJet). */
export interface JetHeat {
  /** Seconds on the ground since the last landing (0 while airborne). */
  landed: number;
  /** Ran dry: locked until refilled to JET_COOL_SHARE. */
  overheated: boolean;
}

export function newJetHeat(): JetHeat {
  return { landed: JET_REFUEL_DELAY, overheated: false };
}

/**
 * The jetpack's energy for one step: it drains while thrusting in the air and refills once you've
 * been on the ground for JET_REFUEL_DELAY. Starting to thrust needs a little energy in reserve,
 * so the jet doesn't stutter. Running it dry overheats it (with `heat`): no thrust until the tank
 * is back to JET_COOL_SHARE.
 */
export function updateJet(
  energy: number,
  wantJet: boolean,
  grounded: boolean,
  wasThrusting: boolean,
  def: AnimalDef,
  dt: number,
  heat?: JetHeat,
): JetState {
  if (heat) {
    heat.landed = grounded ? heat.landed + dt : 0;
    if (heat.overheated && energy >= def.jetEnergy * JET_COOL_SHARE) heat.overheated = false;
  }
  if (grounded && !wantJet) {
    if (heat && heat.landed < JET_REFUEL_DELAY) return { energy, thrusting: false };
    return { energy: math.min(def.jetEnergy, energy + def.jetRegen * dt), thrusting: false };
  }
  const reserve = wasThrusting ? 0 : def.jetEnergy * 0.08;
  if (wantJet && energy > reserve && !heat?.overheated) {
    const left = math.max(0, energy - def.jetDrain * dt);
    if (heat && left <= 0) heat.overheated = true;
    return { energy: left, thrusting: true };
  }
  if (grounded && heat && heat.landed >= JET_REFUEL_DELAY) {
    // Holding jet on the ground while locked out still refills, so it isn't stuck forever.
    return { energy: math.min(def.jetEnergy, energy + def.jetRegen * dt), thrusting: false };
  }
  return { energy, thrusting: false };
}

/**
 * The jetpack spools up: it starts at JET_SPOOL_MIN of full thrust and builds to full over
 * JET_SPOOL_SECONDS of holding it, so speed builds as momentum instead of arriving at once. Let
 * go and it winds down over a third of a second, so feathering it keeps most of the build-up.
 */
export const JET_SPOOL_MIN = 0.55;
export const JET_SPOOL_SECONDS = 0.9;
export const JET_SPOOL_FADE = 3;

/** The spool (0 to 1) after one step; 0 while not thrusting long enough. */
export function spoolJet(spool: number, thrusting: boolean, dt: number): number {
  if (thrusting) return math.min(1, math.max(spool, JET_SPOOL_MIN) + dt / JET_SPOOL_SECONDS);
  return math.max(0, spool - dt * JET_SPOOL_FADE);
}

/**
 * A push of `accel` along `dir` (ground plane) that fades out as the speed along `dir` nears
 * `cruise`: it builds speed up to cruise, and can always turn or brake, but never adds past it.
 */
function capped(v: Vec3, dir: MoveInput, accel: number, cruise: number): [number, number] {
  const len = math.sqrt(dir.x * dir.x + dir.z * dir.z);
  if (len < 1e-6) return [0, 0];
  const along = (v.x * dir.x + v.z * dir.z) / len;
  const k = math.clamp(1 - along / cruise, 0, 1) * accel;
  return [dir.x * k, dir.z * k];
}

export interface MoveInput {
  /** Wanted direction on the ground plane, world space, length 0 to 1. */
  x: number;
  z: number;
}

/**
 * Extra acceleration (per unit mass) on top of gravity while airborne or sliding: jet thrust (up,
 * tilted a little toward the input), air steering, and drag against the velocity. `thrust` is the
 * jet's spool (0 off, 1 full; see spoolJet). Neither the jet nor steering pushes you past
 * `jetCruise` across the ground, and the lift eases off to a hover at `jetClimb` going up.
 */
export function extraAccel(
  v: Vec3,
  input: MoveInput,
  thrust: number,
  airborne: boolean,
  def: AnimalDef,
): Vec3 {
  let ax = 0;
  let ay = 0;
  let az = 0;
  if (thrust > 0) {
    const up = def.jetAccel * thrust;
    // From 60% of the climb speed to all of it, the lift eases down to just holding you up.
    const ease = math.clamp((v.y - def.jetClimb * 0.6) / (def.jetClimb * 0.4), 0, 1);
    ay += up + (math.min(up, GRAVITY) - up) * ease;
    const [px, pz] = capped(v, input, def.jetAccel * 0.35 * thrust, def.jetCruise);
    ax += px;
    az += pz;
  }
  if (airborne) {
    const [px, pz] = capped(v, input, def.airControl, def.jetCruise);
    ax += px;
    az += pz;
  }
  const speed = math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z);
  if (speed > 1e-6) {
    const d = def.drag * speed; // quadratic drag: |a| = drag * speed^2
    ax -= v.x * d;
    ay -= v.y * d;
    az -= v.z * d;
  }
  return { x: ax, y: ay, z: az };
}

/**
 * Acceleration while sliding on a surface with unit normal `n`: gravity along the slope, minus
 * kinetic friction against the velocity, minus drag. Velocity into the surface is ignored.
 */
export function slideAccel(v: Vec3, n: Vec3, def: AnimalDef): Vec3 {
  // Gravity along the slope: g - n (g . n), with g = (0, -G, 0).
  const gn = -GRAVITY * n.y;
  let ax = -n.x * gn;
  let ay = -GRAVITY - n.y * gn;
  let az = -n.z * gn;
  const speed = math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z);
  if (speed > 1e-6) {
    const friction = def.slideFriction * GRAVITY * math.max(0, n.y);
    const d = friction / speed + def.drag * speed;
    ax -= v.x * d;
    ay -= v.y * d;
    az -= v.z * d;
  }
  return { x: ax, y: ay, z: az };
}

/**
 * Slide straight down a constant slope of `degrees` for `seconds`, from rest: returns the speed
 * reached. Same maths as the game, used to tune and test how the animals compare.
 */
export function simulateSlope(def: AnimalDef, degrees: number, seconds: number, dt = 1 / 60) {
  const a = (degrees * math.pi) / 180;
  // Slope falling toward +x: normal tilted toward +x.
  const n = { x: math.sin(a), y: math.cos(a), z: 0 };
  let v: Vec3 = { x: 0, y: 0, z: 0 };
  for (let t = 0; t < seconds; t += dt) {
    const acc = slideAccel(v, n, def);
    v = { x: v.x + acc.x * dt, y: v.y + acc.y * dt, z: v.z + acc.z * dt };
    // Stay on the surface: remove any velocity into it.
    const into = v.x * n.x + v.y * n.y + v.z * n.z;
    if (into < 0) v = { x: v.x - n.x * into, y: v.y - n.y * into, z: v.z - n.z * into };
  }
  return math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z);
}

/**
 * The server's check on one movement report: the distance covered in `dt` can't beat the speed
 * limit (plus a margin for network jitter and knockback the server itself applied).
 */
export function plausibleMove(from: Vec3, to: Vec3, dt: number, allowance = 0, limit = MAX_SPEED): boolean {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dz = to.z - from.z;
  const dist = math.sqrt(dx * dx + dy * dy + dz * dz);
  return dist <= limit * math.max(dt, 1 / 30) * 1.25 + 8 + allowance;
}
