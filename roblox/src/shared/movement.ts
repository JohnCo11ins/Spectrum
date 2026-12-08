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

/**
 * The jetpack's energy for one step: it drains while thrusting in the air and refills on the
 * ground. Starting to thrust needs a little energy in reserve, so the jet doesn't stutter.
 */
export function updateJet(
  energy: number,
  wantJet: boolean,
  grounded: boolean,
  wasThrusting: boolean,
  def: AnimalDef,
  dt: number,
): JetState {
  if (grounded && !wantJet) {
    return { energy: math.min(def.jetEnergy, energy + def.jetRegen * dt), thrusting: false };
  }
  const reserve = wasThrusting ? 0 : def.jetEnergy * 0.08;
  if (wantJet && energy > reserve) {
    return { energy: math.max(0, energy - def.jetDrain * dt), thrusting: true };
  }
  return { energy, thrusting: false };
}

export interface MoveInput {
  /** Wanted direction on the ground plane, world space, length 0 to 1. */
  x: number;
  z: number;
}

/**
 * Extra acceleration (per unit mass) on top of gravity while airborne or sliding: jet thrust (up,
 * tilted a little toward the input), air steering, and drag against the velocity.
 */
export function extraAccel(
  v: Vec3,
  input: MoveInput,
  thrusting: boolean,
  airborne: boolean,
  def: AnimalDef,
): Vec3 {
  let ax = 0;
  let ay = 0;
  let az = 0;
  if (thrusting) {
    ay += def.jetAccel;
    ax += input.x * def.jetAccel * 0.35;
    az += input.z * def.jetAccel * 0.35;
  }
  if (airborne) {
    ax += input.x * def.airControl;
    az += input.z * def.airControl;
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
export function plausibleMove(from: Vec3, to: Vec3, dt: number, allowance = 0): boolean {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dz = to.z - from.z;
  const dist = math.sqrt(dx * dx + dy * dy + dz * dz);
  return dist <= MAX_SPEED * math.max(dt, 1 / 30) * 1.25 + 8 + allowance;
}
