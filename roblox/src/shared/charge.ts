import type { WeaponDef } from './weapons';

/**
 * Celeste's two bars. Her staff is never reloaded: the light in it is spent by healing and earned by
 * hitting, and the bolts are spent by hitting and earned by healing. Plain sums, so the server and the
 * tests read the same thing (server/game/combat.ts does the spending and the earning).
 *
 * The counts are in shots: `bolts` out of the Star Staff's magazine, `light` out of Dawn Light's.
 * They hold parts of a shot, so a heal is ready once there is a whole one.
 */

/** Light earned by each star bolt that lands: ten of them fill the bar. */
export const LIGHT_PER_BOLT = 0.4;
/** Bolts earned by each point of health given back, and the most one heal can earn. */
export const BOLTS_PER_HEALTH = 0.2;
export const MOST_BOLTS = 8;
/** Nobody hurt in front of her: the light mends herself instead, by this much. */
export const SELF_HEAL = 15;
/** Nobody hurt at all: the light goes into the staff, at half of what a good heal earns. */
export const SPILL_BOLTS = 4;
/** The most teammates one heal reaches. */
export const HEAL_MOST = 3;

/** With a bar unused for this long it creeps back, but only to this share, so she is never stuck. */
export const CREEP_AFTER = 3;
export const CREEP_TO = 0.25;
/** Seconds from empty to that share. */
export const CREEP_SECONDS = 3;

/** Tenths added up over and over drift just short of a whole shot; a thousandth is close enough. */
function tidy(n: number): number {
  return math.floor(n * 1000 + 0.5) / 1000;
}

export function hasShot(left: number): boolean {
  return left >= 1;
}

/** The light after a bolt lands. */
export function afterBolt(light: number, def: WeaponDef): number {
  return math.min(def.magazine, tidy(light + LIGHT_PER_BOLT));
}

/** The bolts after a heal that gave back `health` in all. */
export function afterHealing(bolts: number, health: number, def: WeaponDef): number {
  return math.min(def.magazine, tidy(bolts + math.min(MOST_BOLTS, math.max(0, health) * BOLTS_PER_HEALTH)));
}

/** The bolts after a heal with nobody to mend, or undefined when the staff is full too and the light is better kept. */
export function afterSpill(bolts: number, def: WeaponDef): number | undefined {
  if (bolts >= def.magazine) return undefined;
  return math.min(def.magazine, tidy(bolts + SPILL_BOLTS));
}

/** A bar left alone for `idle` seconds, `dt` seconds on. Never lowers one, and never fills one past its share. */
export function creep(left: number, def: WeaponDef, idle: number, dt: number): number {
  const top = def.magazine * CREEP_TO;
  if (idle < CREEP_AFTER || left >= top) return left;
  return math.min(top, left + (top / CREEP_SECONDS) * dt);
}

/** Is something at (x, y, z) from her within the heal's reach, and near enough the way she is aiming (a unit direction)? */
export function inLight(def: WeaponDef, x: number, y: number, z: number, dx: number, dy: number, dz: number): boolean {
  const d = math.sqrt(x * x + y * y + z * z);
  if (d > (def.range ?? 0)) return false;
  // Shoulder to shoulder, there is no aiming to speak of.
  if (d < 4) return true;
  return (x * dx + y * dy + z * dz) / d >= math.cos(math.rad(def.healCone ?? 0));
}

/** Who a heal goes to: the most hurt first, by the share of their health they have left, and only the hurt. */
export function mostHurt<T extends { share: number }>(near: readonly T[], most = HEAL_MOST): T[] {
  const hurt = near.filter((n) => n.share > 0 && n.share < 1);
  const out: T[] = [];
  while (out.size() < most && out.size() < hurt.size()) {
    let best: T | undefined;
    for (const n of hurt) if (!out.includes(n) && (best === undefined || n.share < best.share)) best = n;
    if (best === undefined) break;
    out.push(best);
  }
  return out;
}
