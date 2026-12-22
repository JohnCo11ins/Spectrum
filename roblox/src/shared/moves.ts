import type { AnimalId } from './animals';

/**
 * The finer points of moving (AAA audit phase 3): jump timing, slides that start and leap with a
 * push, landings that turn into speed, running up to a sprint, climbing ledges and crouching.
 * Plain sums with no Roblox in them, so they can be tested; client/controller.ts applies them to
 * your own animal. Everything here stays far below the server's own speed limit (movement.ts).
 */

/** A jump pressed this long before touching down still counts (3.1). */
export const JUMP_BUFFER = 0.12;
/** How long after leaving the ground a jump still counts (launch item 91). */
export const COYOTE_SECONDS = 0.15;

/** Seconds between the pushes a slide starts with, so tapping slide isn't a way to run (3.4). */
export const SLIDE_PUSH_GAP = 1.6;

/** Speed across the ground as a slide starts: a short push, for anyone not already going fast. */
export function slidePush(flat: number, walk: number): number {
  return math.max(flat, math.min(flat + 10, walk * 1.65));
}

/** Speed kept by a jump out of a slide: all of it and a little more, up to what the jet cruises at (3.5). */
export function slideJump(flat: number, cruise: number): number {
  return math.max(flat, math.min(flat * 1.08 + 2, cruise));
}

/** Slide pressed within this long of touching down turns the fall into speed (3.10). */
export const LAND_WINDOW = 0.22;
/** Falls slower than this have nothing to give. */
export const LAND_FALL = 28;

/** Speed across the ground after such a landing: part of the fall, up to a little past the jet's cruise. */
export function landingSpeed(flat: number, fall: number, cruise: number): number {
  if (fall < LAND_FALL) return flat;
  return math.max(flat, math.min(flat + math.min(fall * 0.35, 24), cruise * 1.1));
}

/** The sideways burst: its share of a full tank, and seconds between them (3.6). */
export const BURST_FUEL = 0.22;
export const BURST_GAP = 1.1;

/** Velocity across the ground after a burst toward (dx, dz), a unit direction. Never faster than the jet cruises. */
export function jetBurst(vx: number, vz: number, dx: number, dz: number, cruise: number): [number, number] {
  const before = math.sqrt(vx * vx + vz * vz);
  const x = vx + dx * 34;
  const z = vz + dz * 34;
  const after = math.sqrt(x * x + z * z);
  const top = math.max(before, cruise);
  if (after <= top) return [x, z];
  return [(x / after) * top, (z / after) * top];
}

/** Running on without firing builds to a sprint (3.18): after RUN_AFTER seconds, RUN_BONUS more speed. */
export const RUN_AFTER = 3;
export const RUN_BONUS = 0.12;
const RUN_EASE = 0.5;

/** How much quicker you run after `seconds` of it: 1, easing up to 1 + RUN_BONUS. */
export function runScale(seconds: number): number {
  return 1 + RUN_BONUS * math.clamp((seconds - RUN_AFTER) / RUN_EASE, 0, 1);
}

/** Extra steering in the air after being thrown by a blast (3.19), for BLAST_STEER_SECONDS. */
export const BLAST_STEER = 2;
export const BLAST_STEER_SECONDS = 0.5;

/** Climbing up a ledge takes this long (3.3). */
export const CLIMB_SECONDS = 0.3;
/** Lower than this is a step the animal walks up by itself. */
const CLIMB_LOW = 1.6;

/** Can an animal standing `ride` studs tall (feet to the middle of its body) pull up onto a ledge `height` over its feet? */
export function canClimb(height: number, ride: number): boolean {
  return height >= CLIMB_LOW && height <= ride + 1.4;
}

/** The way up a ledge, `t` from 0 to 1: first up, then over. Returns how far along each is. */
export function climbPath(t: number): { up: number; over: number } {
  const ease = (k: number) => k * k * (3 - 2 * k);
  return { up: ease(math.clamp(t / 0.7, 0, 1)), over: ease(math.clamp((t - 0.35) / 0.65, 0, 1)) };
}

/** How far crouching lowers each animal, in studs: what you see, and the hit shape (3.7). */
export const CROUCH_DROP: Record<AnimalId, number> = { Chicken: 0.8, Pig: 0.8, Cow: 1.1, Violet: 1.1, Flint: 1.15, Celeste: 1.1 };
/** Walking speed while crouched. */
export const CROUCH_SPEED = 0.5;

/** Holding slide: crouch when all but still on level ground, slide otherwise. Starting and ending speeds differ so it doesn't flicker. */
export function crouches(flat: number, walk: number, normalY: number, already: boolean): boolean {
  return normalY > 0.95 && flat < walk * (already ? 0.75 : 0.35);
}

// ---- the farm run (3.20) ---------------------------------------------------------------------

/** Best of two times, where 0 means none yet. */
export function bestTime(best: number, time: number): number {
  return best <= 0 || time < best ? time : best;
}

/** Did going from `a` to `b` in one step pass through a hoop? All in the hoop's own space: it faces along Z. */
export function throughHoop(a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }, radius: number): boolean {
  if ((a.z > 0 && b.z > 0) || (a.z < 0 && b.z < 0)) return false;
  const gap = a.z - b.z;
  const t = math.abs(gap) < 1e-6 ? 0 : a.z / gap;
  const x = a.x + (b.x - a.x) * t;
  const y = a.y + (b.y - a.y) * t;
  return x * x + y * y <= radius * radius;
}
