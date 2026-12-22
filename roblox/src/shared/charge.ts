import type { WeaponDef } from './weapons';

/**
 * How Celeste's fighting and healing feed each other. Plain sums, so the server and the tests read the
 * same thing (server/game/combat.ts does the shooting and the healing).
 *
 * Her crossbow fires one bolt at a time: a tranquilizer to an enemy, medicine to a hurt teammate. Each
 * kind of hit makes the next of the other kind stronger, and both load the flare pistol. Flares are
 * counted in parts of one, so a flare is ready once there is a whole one.
 */

/** What her next bolt has extra of: 'sleep' after healing somebody, 'cure' after hitting an enemy. On her character, for every screen to see. */
export const DOSE_ATTR = 'Dose';
export type Dose = 'sleep' | 'cure';
/** How much stronger a bolt is when its dose is up. */
export const DOSE_BOOST = 1.5;

/** The share of a flare each bolt that lands loads, on either side: three to a flare. */
export const FLARE_PER_HIT = 0.34;
/** Nobody hurt near the flare: the light mends herself instead, by this much. */
export const SELF_HEAL = 15;
/** The most teammates one flare reaches. */
export const HEAL_MOST = 3;

/** The most health one healer can keep giving one teammate, each second, and how much of it can build up for a rush. */
export const HEAL_RATE = 25;
export const HEAL_BANK = 40;

/** With the pistol unused for this long a flare slowly loads by itself, but only the first, so she is never stuck. */
export const CREEP_AFTER = 3;
export const CREEP_TO = 1;
/** Seconds for that one flare. */
export const CREEP_SECONDS = 6;

/** Tenths added up over and over drift just short of a whole shot; a thousandth is close enough. */
function tidy(n: number): number {
  return math.floor(n * 1000 + 0.5) / 1000;
}

export function hasShot(left: number): boolean {
  return left >= 1;
}

/** The flares after a bolt lands. */
export function afterHit(flares: number, def: WeaponDef): number {
  return math.min(def.magazine, tidy(flares + FLARE_PER_HIT));
}

/** A bolt's strength with `dose` up. */
export function dosed(amount: number, kind: Dose, dose: unknown): number {
  return dose === kind ? amount * DOSE_BOOST : amount;
}

/** How much more a healer may give a teammate now, with `bank` left `since` seconds ago. */
export function healRoom(bank: number, since: number): number {
  return math.min(HEAL_BANK, bank + math.max(0, since) * HEAL_RATE);
}

/** Flares left alone for `idle` seconds, `dt` seconds on. Never fewer, and never more than the first. */
export function creep(left: number, idle: number, dt: number): number {
  if (idle < CREEP_AFTER || left >= CREEP_TO) return left;
  return math.min(CREEP_TO, left + (CREEP_TO / CREEP_SECONDS) * dt);
}

/** How near a bolt has to pass a hurt teammate to reach them, in studs: roughly the right way is enough. */
export const MEDICINE_REACH = 3.2;
/** Half the height of an animal's body, near enough. */
const HALF_TALL = 1.6;

/**
 * Does a bolt going from the origin to (dx, dy, dz) pass near enough a teammate standing at (x, y, z)?
 * How far along it does, as a share of the way, or undefined.
 */
export function passesFriend(dx: number, dy: number, dz: number, x: number, y: number, z: number): number | undefined {
  const len2 = dx * dx + dy * dy + dz * dz;
  if (len2 < 1e-6) return undefined;
  const k = math.clamp((x * dx + y * dy + z * dz) / len2, 0, 1);
  const up = math.max(0, math.abs(dy * k - y) - HALF_TALL);
  const [ox, oz] = [dx * k - x, dz * k - z];
  return ox * ox + up * up + oz * oz <= MEDICINE_REACH * MEDICINE_REACH ? k : undefined;
}

/** How far off the flare's path somebody may be and still set it off, as a share of its burst. */
export const FLARE_FUSE = 0.85;

/** Someone a flare could be for: where they are from her, and the share of their health they have left. */
export interface FlareMark { x: number; y: number; z: number; share: number }

/**
 * How far a flare goes before it bursts, in studs along (dx, dy, dz), a unit direction: beside the most
 * hurt teammate its burst would reach, or else against whatever is in the way (`wall` studs off, if
 * anything is) or at the end of its flight. The server and her own screen work it out the same way.
 */
export function flareStop(def: WeaponDef, marks: readonly FlareMark[], dx: number, dy: number, dz: number, wall?: number): number {
  const far = math.min(def.range ?? 0, wall !== undefined ? math.max(0, wall - 1) : math.huge);
  const reach = (def.healBurst ?? 0) * FLARE_FUSE;
  let stop = far;
  let worst = 1;
  for (const m of marks) {
    if (m.share <= 0 || m.share >= worst) continue;
    const along = m.x * dx + m.y * dy + m.z * dz;
    const d2 = m.x * m.x + m.y * m.y + m.z * m.z;
    // Shoulder to shoulder, there is no aiming to speak of.
    if (d2 > 16 && (along <= 0 || along > far + reach)) continue;
    const at = math.clamp(along, 0, far);
    if (d2 - 2 * at * along + at * at > reach * reach) continue;
    worst = m.share;
    stop = at;
  }
  return stop;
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
