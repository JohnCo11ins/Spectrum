import { Btn, dequantizeYaw, type InputFrame } from './input.js';
import type { ArmorMovement } from './params.js';
import { JUMP_PAD_LAUNCH, collideBox, type MoveWorld } from './world.js';
import type { SmoothSample } from '../terrain/heightfield.js';
import { DEG2RAD, cos, sin } from '../math/dmath.js';

/**
 * Jetpack movement: walking, skiing, airborne and jetting, stepped at a fixed
 * rate with substeps. Pure and deterministic: the same start state, inputs and
 * parameters give bit-identical results on every machine, which is what client
 * prediction, server authority and ghost replays rely on.
 */

export const enum MoveMode {
  Walking = 0,
  Skiing = 1,
  Airborne = 2,
  Jetting = 3,
}

export const MODE_NAMES = ['walking', 'skiing', 'airborne', 'jetting'] as const;

export interface MoveState {
  /** Feet position. */
  px: number;
  py: number;
  pz: number;
  vx: number;
  vy: number;
  vz: number;
  energy: number;
  grounded: boolean;
  /** Ground normal while grounded. */
  nx: number;
  ny: number;
  nz: number;
  mode: MoveMode;
  /** Jump button state last tick, for edge detection. */
  jumpHeld: boolean;
  /** Seconds since leaving the ground (0 while grounded). */
  airTime: number;
}

/** Things that happened during a step, for audio, camera and stats. */
export interface StepEvents {
  landed: boolean;
  /** Speed into the surface at landing (m/s). */
  impactSpeed: number;
  /** Speed lost to the landing penalty (m/s). */
  speedLost: number;
  jumped: boolean;
  launched: boolean;
  /** Overlapped a box this step. */
  hitBox: boolean;
}

export function createMoveState(x: number, y: number, z: number, p: ArmorMovement): MoveState {
  return {
    px: x,
    py: y,
    pz: z,
    vx: 0,
    vy: 0,
    vz: 0,
    energy: p.energyMax,
    grounded: false,
    nx: 0,
    ny: 1,
    nz: 0,
    mode: MoveMode.Airborne,
    jumpHeld: false,
    airTime: 0,
  };
}

export function cloneMoveState(s: MoveState): MoveState {
  return { ...s };
}

/** Field order used for hashing and exact comparison. */
const NUM_FIELDS = [
  'px',
  'py',
  'pz',
  'vx',
  'vy',
  'vz',
  'energy',
  'nx',
  'ny',
  'nz',
  'airTime',
] as const;

/** Bit-exact equality of two states (what the replay test asserts). */
export function statesEqual(a: MoveState, b: MoveState): boolean {
  for (const k of NUM_FIELDS) if (!Object.is(a[k], b[k])) return false;
  return a.grounded === b.grounded && a.mode === b.mode && a.jumpHeld === b.jumpHeld;
}

/** Pack a state into numbers (for hashing, network and ghost files). */
export function packState(s: MoveState): number[] {
  return [...NUM_FIELDS.map((k) => s[k]), s.grounded ? 1 : 0, s.mode, s.jumpHeld ? 1 : 0];
}

export function unpackState(a: readonly number[]): MoveState {
  const s = {} as MoveState;
  NUM_FIELDS.forEach((k, i) => (s[k] = a[i]!));
  s.grounded = a[NUM_FIELDS.length] === 1;
  s.mode = a[NUM_FIELDS.length + 1] as MoveMode;
  s.jumpHeld = a[NUM_FIELDS.length + 2] === 1;
  return s;
}

export function speedOf(s: MoveState): number {
  return Math.sqrt(s.vx * s.vx + s.vy * s.vy + s.vz * s.vz);
}

/** Max distance moved per substep (m); keeps collision stable at any speed. */
const MAX_SUBSTEP_TRAVEL = 0.35;
const MAX_SUBSTEPS = 16;
/** Stay attached to the ground over tiny bumps when this close and not moving away. */
const GROUND_SNAP = 0.06;
const SNAP_MAX_SEPARATION_SPEED = 0.8;
/** Below this ratio of normal to total speed, a ground contact redirects without losing speed. */
const SMOOTH_REDIRECT_RATIO = 0.35;

const sample: SmoothSample = { h: 0, dx: 0, dz: 0 };

/**
 * Advance the state by dt seconds under one input frame. Mutates `s`.
 */
export function stepMovement(
  s: MoveState,
  input: InputFrame,
  p: ArmorMovement,
  world: MoveWorld,
  dt: number,
): StepEvents {
  const ev: StepEvents = {
    landed: false,
    impactSpeed: 0,
    speedLost: 0,
    jumped: false,
    launched: false,
    hitBox: false,
  };
  const wasGrounded = s.grounded;

  // ---- input
  const yaw = dequantizeYaw(input.yaw);
  const sy = sin(yaw);
  const cy = cos(yaw);
  // forward = (-sin yaw, 0, -cos yaw), right = (cos yaw, 0, -sin yaw)
  let ax = input.moveX / 127;
  let ay = input.moveY / 127;
  const alen = Math.sqrt(ax * ax + ay * ay);
  if (alen > 1) {
    ax /= alen;
    ay /= alen;
  }
  const wishX = -sy * ay + cy * ax;
  const wishZ = -cy * ay - sy * ax;
  const wishLen = Math.sqrt(wishX * wishX + wishZ * wishZ);

  const skiHeld = (input.buttons & Btn.Ski) !== 0;
  const jetHeld = (input.buttons & Btn.Jet) !== 0;
  const jumpHeld = (input.buttons & Btn.Jump) !== 0;
  const jumpPressed = jumpHeld && !s.jumpHeld;
  s.jumpHeld = jumpHeld;

  const maxWalkCos = cos(p.maxWalkSlopeDeg * DEG2RAD);
  const invMass = 1 / p.mass;

  // ---- jump (impulse along a blend of the ground normal and up)
  if (s.grounded && jumpPressed && p.jumpImpulse > 0) {
    s.vx += s.nx * p.jumpImpulse * 0.5;
    s.vy += (s.ny * 0.5 + 0.5) * p.jumpImpulse;
    s.vz += s.nz * p.jumpImpulse * 0.5;
    s.grounded = false;
    ev.jumped = true;
  }

  // ---- jump pads: standing on one launches you straight up
  if (world.pads?.length && s.vy < JUMP_PAD_LAUNCH * 0.5) {
    for (const pad of world.pads) {
      const dx = s.px - pad.x;
      const dz = s.pz - pad.z;
      if (dx * dx + dz * dz > pad.r * pad.r || s.py < pad.y - 0.5 || s.py > pad.y + 1.2) continue;
      s.vy = JUMP_PAD_LAUNCH;
      s.grounded = false;
      s.mode = MoveMode.Airborne;
      ev.launched = true;
      break;
    }
  }

  // ---- substeps
  const speed0 = Math.sqrt(s.vx * s.vx + s.vy * s.vy + s.vz * s.vz);
  let n = Math.ceil((speed0 * dt) / MAX_SUBSTEP_TRAVEL);
  if (n < 1) n = 1;
  if (n > MAX_SUBSTEPS) n = MAX_SUBSTEPS;
  const h = dt / n;
  let jettingAny = false;

  for (let step = 0; step < n; step++) {
    let fx = 0;
    let fy = -p.gravity;
    let fz = 0;

    const jetting = jetHeld && s.energy > 0;
    if (jetting) {
      jettingAny = true;
      fy += p.jetForce * invMass;
      if (wishLen > 0) {
        fx += wishX * p.jetDirForce * invMass;
        fz += wishZ * p.jetDirForce * invMass;
      }
      s.energy -= p.jetDrain * h;
      if (s.energy < 0) s.energy = 0;
    } else if (!jetHeld) {
      // No regeneration while jet is held: otherwise an empty pack would
      // trickle-charge and sputter, hovering on regen alone.
      s.energy += p.energyRegen * h;
      if (s.energy > p.energyMax) s.energy = p.energyMax;
    }

    if (s.grounded) {
      const gnx = s.nx;
      const gny = s.ny;
      const gnz = s.nz;
      const steep = gny < maxWalkCos;
      // Velocity split into normal and tangential parts.
      const vn = s.vx * gnx + s.vy * gny + s.vz * gnz;
      const tvx = s.vx - gnx * vn;
      const tvy = s.vy - gny * vn;
      const tvz = s.vz - gnz * vn;
      // Wish direction projected onto the ground plane.
      const wn = wishX * gnx + wishZ * gnz;
      let pwx = wishX - gnx * wn;
      let pwy = -gny * wn;
      let pwz = wishZ - gnz * wn;
      const pwl = Math.sqrt(pwx * pwx + pwy * pwy + pwz * pwz);
      if (pwl > 1e-9) {
        const k = Math.min(1, wishLen) / pwl;
        pwx *= k;
        pwy *= k;
        pwz *= k;
      }

      if (skiHeld || steep) {
        // Skiing: the ground pushes back only along its normal, so gravity's
        // tangential part accelerates us; friction is tiny and scales with load.
        const fn = fx * gnx + fy * gny + fz * gnz;
        if (fn < 0) {
          fx -= gnx * fn;
          fy -= gny * fn;
          fz -= gnz * fn;
          const tspd = Math.sqrt(tvx * tvx + tvy * tvy + tvz * tvz);
          if (tspd > 1e-6) {
            const fric = Math.min(p.skiFriction * -fn, tspd / h);
            fx -= (tvx / tspd) * fric;
            fy -= (tvy / tspd) * fric;
            fz -= (tvz / tspd) * fric;
          }
        }
        fx += pwx * p.skiAccel;
        fy += pwy * p.skiAccel;
        fz += pwz * p.skiAccel;
      } else {
        // Walking: stand firm on walkable slopes (gravity fully supported), and
        // accelerate toward the desired surface velocity.
        fx += 0;
        fy += p.gravity;
        const dvx = pwx * p.walkSpeed - tvx;
        const dvy = pwy * p.walkSpeed - tvy;
        const dvz = pwz * p.walkSpeed - tvz;
        const dvl = Math.sqrt(dvx * dvx + dvy * dvy + dvz * dvz);
        if (dvl > 1e-9) {
          const a = Math.min(p.groundAccel, dvl / h) / dvl;
          fx += dvx * a;
          fy += dvy * a;
          fz += dvz * a;
        }
      }
    } else if (wishLen > 0 && p.airControl > 0) {
      // Air control: steer, but can't build speed beyond the cap with it.
      const along = (s.vx * wishX + s.vz * wishZ) / wishLen;
      if (along < p.airSpeedCap) {
        const a = p.airAccel * p.airControl;
        fx += wishX * a;
        fz += wishZ * a;
      }
    }

    // Speed-dependent drag instead of a hard speed cap.
    const spd = Math.sqrt(s.vx * s.vx + s.vy * s.vy + s.vz * s.vz);
    if (spd > 0) {
      const d = p.drag * spd;
      fx -= s.vx * d;
      fy -= s.vy * d;
      fz -= s.vz * d;
    }

    // Semi-implicit Euler.
    s.vx += fx * h;
    s.vy += fy * h;
    s.vz += fz * h;
    s.px += s.vx * h;
    s.py += s.vy * h;
    s.pz += s.vz * h;

    collideTerrain(s, p, world, jetting, ev);
    collideBoxes(s, p, world, ev);
    s.airTime = s.grounded ? 0 : s.airTime + h;
  }

  // Safety clamp (should never trigger with sane params; protects the server).
  const spd = Math.sqrt(s.vx * s.vx + s.vy * s.vy + s.vz * s.vz);
  if (spd > p.maxSpeed) {
    const k = p.maxSpeed / spd;
    s.vx *= k;
    s.vy *= k;
    s.vz *= k;
  }

  if (wasGrounded && !s.grounded && !ev.jumped) ev.launched = true;

  s.mode = jettingAny
    ? MoveMode.Jetting
    : s.grounded
      ? skiHeld || s.ny < maxWalkCos
        ? MoveMode.Skiing
        : MoveMode.Walking
      : MoveMode.Airborne;
  return ev;
}

function collideTerrain(
  s: MoveState,
  p: ArmorMovement,
  world: MoveWorld,
  jetting: boolean,
  ev: StepEvents,
): void {
  const ground = world.terrain.sampleSmooth(s.px, s.pz, sample);
  // Normal of the smooth surface.
  let nx = -sample.dx;
  let ny = 1;
  let nz = -sample.dz;
  const l = Math.sqrt(nx * nx + ny * ny + nz * nz);
  nx /= l;
  ny /= l;
  nz /= l;

  const gap = s.py - ground;
  if (gap < 0) {
    s.py = ground;
    const vn = s.vx * nx + s.vy * ny + s.vz * nz;
    if (vn < 0) {
      const tvx = s.vx - nx * vn;
      const tvy = s.vy - ny * vn;
      const tvz = s.vz - nz * vn;
      const spd = Math.sqrt(s.vx * s.vx + s.vy * s.vy + s.vz * s.vz);
      if (!s.grounded) {
        // Landing: keep the tangential part, minus a penalty that grows with
        // how steeply we hit. Matching a downslope keeps nearly all speed;
        // dropping onto flat ground costs a lot.
        const ratio = spd > 1e-9 ? -vn / spd : 0;
        const keep = 1 - p.landingPenalty * ratio;
        const before = Math.sqrt(tvx * tvx + tvy * tvy + tvz * tvz);
        s.vx = tvx * keep;
        s.vy = tvy * keep;
        s.vz = tvz * keep;
        ev.landed = true;
        ev.impactSpeed = -vn;
        ev.speedLost += before * (1 - keep);
      } else {
        // Already on the ground and the surface curves up into us: redirect
        // along the surface keeping speed (smooth transitions), unless it's a
        // sharp hit, which loses the normal part.
        const tsp = Math.sqrt(tvx * tvx + tvy * tvy + tvz * tvz);
        if (spd > 1e-9 && -vn / spd < SMOOTH_REDIRECT_RATIO && tsp > 1e-9) {
          const k = spd / tsp;
          s.vx = tvx * k;
          s.vy = tvy * k;
          s.vz = tvz * k;
        } else {
          s.vx = tvx;
          s.vy = tvy;
          s.vz = tvz;
        }
      }
    }
    s.grounded = true;
  } else if (s.grounded && !jetting && gap < GROUND_SNAP) {
    // Hug tiny convex bumps unless we're clearly moving away from the surface.
    const vn = s.vx * nx + s.vy * ny + s.vz * nz;
    if (vn < SNAP_MAX_SEPARATION_SPEED) {
      s.py = ground;
      if (vn > 0) {
        s.vx -= nx * vn;
        s.vy -= ny * vn;
        s.vz -= nz * vn;
      }
    } else {
      s.grounded = false;
    }
  } else {
    s.grounded = false;
  }
  if (s.grounded) {
    s.nx = nx;
    s.ny = ny;
    s.nz = nz;
  }
}

/** Feet sink this far into box tops so standing on a box stays in contact. */
const BOX_SKIN = 0.02;

function collideBoxes(s: MoveState, p: ArmorMovement, world: MoveWorld, ev: StepEvents): void {
  for (const b of world.boxes) {
    const c = collideBox(b, s.px, s.py - BOX_SKIN, s.pz, p.radius, p.height);
    if (!c) continue;
    ev.hitBox = true;
    s.px += c.px;
    s.py += c.py;
    s.pz += c.pz;
    const vn = s.vx * c.nx + s.vy * c.ny + s.vz * c.nz;
    if (vn < 0) {
      if (c.ny > 0.7 && !s.grounded && -vn > 1) {
        ev.landed = true;
        ev.impactSpeed = -vn;
      }
      s.vx -= c.nx * vn;
      s.vy -= c.ny * vn;
      s.vz -= c.nz * vn;
    }
    if (c.ny > 0.7) {
      s.grounded = true;
      s.nx = c.nx;
      s.ny = c.ny;
      s.nz = c.nz;
    }
  }
}
