/**
 * Aiming sums for the AI animals: where to point so a shot meets a moving target, and the arc
 * for shots gravity pulls down. Plain numbers, so they can be tested without Roblox.
 */
export interface V3 {
  x: number;
  y: number;
  z: number;
}

/**
 * Seconds for a shot at `speed` from `from` to meet a target at `to` moving at `vel`, or
 * undefined if it can never catch it. With `lead` 0 it aims at where the target is now; 1 leads
 * it perfectly.
 */
export function interceptTime(from: V3, to: V3, vel: V3, speed: number): number | undefined {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dz = to.z - from.z;
  // |d + v t| = s t  ->  (v.v - s^2) t^2 + 2 (d.v) t + d.d = 0
  const a = vel.x * vel.x + vel.y * vel.y + vel.z * vel.z - speed * speed;
  const b = 2 * (dx * vel.x + dy * vel.y + dz * vel.z);
  const c = dx * dx + dy * dy + dz * dz;
  if (math.abs(a) < 1e-6) {
    if (math.abs(b) < 1e-6) return undefined;
    const t = -c / b;
    return t > 0 ? t : undefined;
  }
  const disc = b * b - 4 * a * c;
  if (disc < 0) return undefined;
  const r = math.sqrt(disc);
  const t1 = (-b - r) / (2 * a);
  const t2 = (-b + r) / (2 * a);
  const t = math.min(t1, t2) > 0 ? math.min(t1, t2) : math.max(t1, t2);
  return t > 0 ? t : undefined;
}

/** Where to aim: the target's position `lead` of the way to where it will be when the shot arrives. */
export function leadPoint(from: V3, to: V3, vel: V3, speed: number, lead: number): V3 {
  if (speed <= 0) return to;
  const t = interceptTime(from, to, vel, speed);
  if (t === undefined) return to;
  return { x: to.x + vel.x * t * lead, y: to.y + vel.y * t * lead, z: to.z + vel.z * t * lead };
}

/**
 * Launch direction (unit) for a shot at `speed` under `gravity` (studs/s^2, downward) to reach
 * `to` from `from`, on the flatter of the two arcs. Undefined when it can't reach.
 */
export function arcDirection(from: V3, to: V3, speed: number, gravity: number): V3 | undefined {
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  const dy = to.y - from.y;
  const flat = math.sqrt(dx * dx + dz * dz);
  if (gravity <= 1e-6 || flat < 1e-3) {
    const len = math.sqrt(dx * dx + dy * dy + dz * dz);
    if (len < 1e-6) return undefined;
    return { x: dx / len, y: dy / len, z: dz / len };
  }
  const s2 = speed * speed;
  const disc = s2 * s2 - gravity * (gravity * flat * flat + 2 * dy * s2);
  if (disc < 0) return undefined;
  const angle = math.atan((s2 - math.sqrt(disc)) / (gravity * flat));
  const c = math.cos(angle);
  return { x: (dx / flat) * c, y: math.sin(angle), z: (dz / flat) * c };
}

/**
 * How hard the AI should play, from how the people in a match are doing against everyone
 * (launch phase 5, item 67): their knockouts and times knocked out, added up. Even, or too few
 * to tell, is 1. People losing badly eases the AI down to 0.75 of its usual sharpness; people
 * winning easily sharpens it up to 1.15. A factor on each AI animal's knack (brain.ts).
 */
export const EASE_MIN = 0.75;
export const EASE_MAX = 1.15;
export function aiEase(knockouts: number, knockedOut: number): number {
  if (knockouts + knockedOut < 6) return 1;
  const ratio = (knockouts + 1) / (knockedOut + 1);
  return math.clamp(1 + 0.2 * (math.log(ratio) / math.log(2)), EASE_MIN, EASE_MAX);
}
