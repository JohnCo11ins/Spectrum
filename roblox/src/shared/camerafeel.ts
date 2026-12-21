import type { WeaponDef } from './weapons';

/**
 * The numbers behind the camera's feel (plan phase 8), kept here so they can be tested and tuned
 * in one place. client/camera.ts applies them; every motion effect is scaled by the player's
 * motion setting (shared/settings.ts) before use.
 */

/** Degrees added to the field of view at a speed (studs/s): nothing at a walk, up to +14 flat out. */
export function speedWiden(speed: number): number {
  const k = math.clamp((speed - 22) / 70, 0, 1);
  return 14 * k * k * (3 - 2 * k);
}

/** Camera dip (studs) on landing at a fall speed (studs/s, positive down). Small hops do nothing. */
export function landingDip(fallSpeed: number): number {
  return math.clamp((fallSpeed - 30) / 60, 0, 1) * 1.6;
}

/** Shake strength for each kind of event, 0..1. */
export const SHAKE = {
  /** Firing your own weapon, before the weapon's own kick. */
  ownShot: 0.12,
  /** A splat close by, scaled down with distance. */
  nearSplat: 0.6,
  /** A big splat (wide splash) close by. */
  bigSplat: 0.9,
  /** Being hit. */
  hurt: 0.3,
  /** Landing from a great height, scaled with fall speed. */
  landing: 0.8,
} as const;

/** Shake for landing at a fall speed: nothing for a hop, full for a long drop. */
export function landingShake(fallSpeed: number): number {
  return math.clamp((fallSpeed - 45) / 80, 0, 1) * SHAKE.landing;
}

/** Roll (radians) into a slide or a sharp turn, from sideways speed relative to the view. */
export function tiltFor(sideSpeed: number, sliding: boolean): number {
  const max = sliding ? 0.09 : 0.04;
  return math.clamp(-sideSpeed / 60, -1, 1) * max;
}

/**
 * Gamepad aim assist for a weapon (8.17): how much the view slows over a target (friction,
 * 0..1), how strongly it is pulled toward one (magnet, radians per second at full), and the
 * cone (radians) and range (studs) it reaches. Precise hitscan weapons get the most help,
 * lobbed and splashy ones the least, since their splash already forgives a miss.
 */
export interface Assist {
  friction: number;
  magnet: number;
  cone: number;
  range: number;
}

/**
 * The height on a body nearest to where you're looking (AAA audit 10.4): the eye's height, how far
 * off they are on the flat, the slope of the look (up per stud), and the body's own low and high ends.
 */
export function nearestHeight(eye: number, flat: number, slope: number, low: number, high: number): number {
  return math.clamp(eye + flat * slope, low, high);
}

/** What's left of an angle to the middle of a body once its own half-width (radians) is taken off: nothing while you're on it. */
export function edgeAngle(angle: number, half: number): number {
  return math.sign(angle) * math.max(0, math.abs(angle) - half);
}

/** Aim assist by distance: whole up close, gone at the weapon's assist range. */
export function assistFade(distance: number, range: number): number {
  return math.clamp((range - distance) / math.max(range * 0.6, 1), 0, 1);
}

export function assistFor(def: WeaponDef): Assist {
  if (def.heal !== undefined) return { friction: 0.25, magnet: 0.6, cone: 0.12, range: def.range ?? 40 };
  // A weapon that knocks out in one or two hits gets slowdown on a target but no pull toward it,
  // so a controller can't snap the railgun onto heads (combat audit 4.10).
  if (def.directDamage >= 90) return { friction: 0.45, magnet: 0, cone: 0.05, range: math.min(def.range ?? 400, 400) };
  if (def.mode === 'hitscan' || def.mode === 'beam') {
    const range = def.range ?? 300;
    // Long rails: strong friction, a light pull. Short zaps and pellets: a wider, stronger pull.
    return range > 200
      ? { friction: 0.5, magnet: 0.5, cone: 0.06, range: math.min(range, 400) }
      : { friction: 0.35, magnet: 1.1, cone: 0.16, range };
  }
  if (def.gravityScale > 0.5 || def.splashRadius > 10) return { friction: 0.2, magnet: 0.25, cone: 0.08, range: 160 };
  return { friction: 0.35, magnet: 0.6, cone: 0.1, range: 220 };
}
