import type { AnimalId } from './animals';
import type { WeaponDef } from './weapons';

/**
 * The sums behind a hit (AAA audit, phase 2), apart from the server code that uses them so they can
 * be tested: where an animal's head is, how damage fades with distance, and what a hit feels like.
 */

interface V3 {
  readonly X: number;
  readonly Y: number;
  readonly Z: number;
}

/** A box in an animal's own space (its hit box's middle is 0, 0, 0 and it faces -Z). */
export interface Box {
  at: readonly [number, number, number];
  half: readonly [number, number, number];
}

/**
 * Half the width and depth of each head, and how far in front of the neck joint its middle sits
 * (snouts and beaks stick out).
 */
const HEAD: Record<AnimalId, { wide: number; deep: number; ahead: number }> = {
  Chicken: { wide: 0.85, deep: 0.95, ahead: 0.25 },
  Pig: { wide: 1.25, deep: 1.2, ahead: 0.5 },
  Cow: { wide: 1.4, deep: 1.5, ahead: 0.6 },
  Violet: { wide: 0.75, deep: 0.75, ahead: 0.05 },
  Flint: { wide: 0.75, deep: 0.75, ahead: 0.05 },
  Celeste: { wide: 0.75, deep: 0.75, ahead: 0.05 },
};

/** The head: from the neck joint up to just over the top of the hit box. `neck` is in the box's space. */
export function headBox(animal: AnimalId, neck: V3, size: V3): Box {
  const h = HEAD[animal];
  const top = size.Y / 2 + 0.3;
  // Never more than the top half of the body, whatever the model says.
  const low = math.clamp(neck.Y - 0.1, 0, top - 0.6);
  return { at: [neck.X, (low + top) / 2, neck.Z - h.ahead], half: [h.wide, (top - low) / 2, h.deep] };
}

/** Does the line from `from` along `dir` pass through `box`, grown by `grow` on every side? */
export function lineMeets(from: V3, dir: V3, box: Box, grow = 0): boolean {
  let near = 0;
  let far = math.huge;
  const o = [from.X, from.Y, from.Z];
  const d = [dir.X, dir.Y, dir.Z];
  for (let i = 0; i < 3; i++) {
    const lo = box.at[i] - box.half[i] - grow;
    const hi = box.at[i] + box.half[i] + grow;
    if (math.abs(d[i]) < 1e-6) {
      if (o[i] < lo || o[i] > hi) return false;
      continue;
    }
    const a = (lo - o[i]) / d[i];
    const b = (hi - o[i]) / d[i];
    near = math.max(near, math.min(a, b));
    far = math.min(far, math.max(a, b));
  }
  return near <= far;
}

/** The share of its damage a weapon does at `distance`: all of it up close, easing to its minimum. */
export function rangeShare(def: WeaponDef, distance: number): number {
  if (!def.falloff) return 1;
  const [full, far, least] = def.falloff;
  return 1 - (1 - least) * math.clamp((distance - full) / (far - full), 0, 1);
}

/** How a hit sounds and looks: the weapon's family. */
export type HitFamily = 'light' | 'heavy' | 'energy';
export function hitFamily(def: WeaponDef): HitFamily {
  if (def.damageType === 'energy') return 'energy';
  return def.damageType === 'explosive' || isHeavy(def) ? 'heavy' : 'light';
}

/** One big shove in a single hit, rather than a patter of small ones. */
function isHeavy(def: WeaponDef): boolean {
  return def.directDamage * (def.once ? 1 : (def.pellets ?? 1)) >= 30;
}

/** How an animal goes down: flung by a blast, spun round by a heavy hit, or a crumple. */
export type FallStyle = 'launch' | 'spin' | 'crumple';
export function fallStyle(def: WeaponDef): FallStyle {
  return def.splashRadius > 0 ? 'launch' : isHeavy(def) ? 'spin' : 'crumple';
}

/** At or under this share of health left, hits on them look and sound nearly done. */
export const NEARLY_OUT = 0.25;
/** Hit sounds rise by up to this much as the target's health runs out. */
export function hitPitch(left: number): number {
  return 1 + 0.3 * (1 - math.clamp(left, 0, 1));
}
