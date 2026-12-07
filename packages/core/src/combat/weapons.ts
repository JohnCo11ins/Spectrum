import weaponTable from '../data/DT_Weapons.json';
import { validateTable, type DataTable } from '../data/tables.js';
import { fnv1a } from '../math/checksum.js';

export const enum WeaponKind {
  Projectile = 0,
  Hitscan = 1,
}

export const enum WeaponCategory {
  /** Carried in a loadout weapon slot. */
  Carried = 0,
  Grenade = 1,
  /** Fired by turrets only. */
  Structure = 2,
  /** Vehicle guns, roadkills and wreck blasts (never in a loadout). */
  Vehicle = 3,
}

/** Damage types: DT_Armor scales damage taken per type. */
export const DAMAGE_TYPES = ['Explosive', 'Bullet', 'Energy'] as const;
export type DamageType = (typeof DAMAGE_TYPES)[number];

/** One row of DT_Weapons. */
export interface WeaponDef {
  kind: number;
  category: number;
  /** Armor classes that may carry it (bitmask: 1 Light, 2 Medium, 4 Heavy). */
  classes: number;
  damageType: number;
  damage: number;
  /** Health restored per hit on a friendly player or structure (repair tools). */
  repair: number;
  refireTicks: number;
  switchTicks: number;
  projectileSpeed: number;
  /** Fraction of the shooter's velocity added to the projectile. */
  inheritance: number;
  gravityScale: number;
  projectileRadius: number;
  lifetimeTicks: number;
  /** Explode this many ticks after firing (0: only on contact). */
  fuseTicks: number;
  /** Restitution when hitting the world (0: explode on contact). */
  bounce: number;
  splashRadius: number;
  /** Damage and knockback scale at the edge of the splash radius (1 at the centre). */
  splashMinScale: number;
  knockback: number;
  selfDamageScale: number;
  selfKnockbackScale: number;
  range: number;
  spreadDeg: number;
  spreadPerShotDeg: number;
  spreadMaxDeg: number;
  spreadRecoverDegPerTick: number;
  energyCost: number;
  /** Shots per trigger pull (burst weapons); 1 for single shots. */
  burst: number;
  /** Ticks between the shots of a burst. */
  burstGapTicks: number;
  /** Ticks the trigger must be held before the first shot (spin-up guns). */
  spinUpTicks: number;
  /**
   * 1: the shot drains up to `energyCost` and its damage scales with what it
   * drained (needs a quarter of it to fire at all). 0: a fixed energy cost.
   */
  powerScaled: number;
  /** Homing turn rate (degrees per second), 0 for none. */
  homingDegPerSec: number;
  /** Homing: only targets within this range (m)... */
  lockRange: number;
  /** ...and this angle of the projectile's heading (degrees). */
  lockConeDeg: number;
  /** Energy drained from players at the centre of the splash (falls off like damage). */
  energyDrain: number;
  /** Mines: an enemy within this distance of the resting projectile sets it off (m). */
  proximityRadius: number;
  /** Mines: ticks after firing before the proximity trigger is live. */
  armTicks: number;
  /** Damage multiplier against vehicles, on top of their armor (anti-vehicle weapons > 1). */
  vehicleScale: number;
}

type R = [number, number];
export const WeaponSchema: { [K in keyof WeaponDef]: R } = {
  kind: [0, 1],
  category: [0, 3],
  classes: [0, 7],
  damageType: [0, DAMAGE_TYPES.length - 1],
  damage: [0, 500],
  repair: [0, 200],
  refireTicks: [1, 600],
  switchTicks: [0, 120],
  projectileSpeed: [0, 1000],
  inheritance: [0, 1],
  gravityScale: [0, 3],
  projectileRadius: [0, 2],
  lifetimeTicks: [0, 7200],
  fuseTicks: [0, 1200],
  bounce: [0, 0.95],
  splashRadius: [0, 30],
  splashMinScale: [0, 1],
  knockback: [0, 10000],
  selfDamageScale: [0, 1],
  selfKnockbackScale: [0, 2],
  range: [0, 2000],
  spreadDeg: [0, 20],
  spreadPerShotDeg: [0, 10],
  spreadMaxDeg: [0, 30],
  spreadRecoverDegPerTick: [0, 10],
  energyCost: [0, 200],
  burst: [1, 8],
  burstGapTicks: [0, 60],
  spinUpTicks: [0, 240],
  powerScaled: [0, 1],
  homingDegPerSec: [0, 720],
  lockRange: [0, 1000],
  lockConeDeg: [0, 90],
  energyDrain: [0, 200],
  proximityRadius: [0, 20],
  armTicks: [0, 600],
  vehicleScale: [0, 5],
};

export const WeaponTable = validateTable(weaponTable as DataTable<WeaponDef>, WeaponSchema);

/** Weapon ids are row order in DT_Weapons; they go over the wire as one byte. */
export const WEAPON_NAMES = Object.keys(WeaponTable.rows);
export const WEAPONS: readonly WeaponDef[] = WEAPON_NAMES.map((n) => WeaponTable.rows[n]!);

export function weaponId(name: string): number {
  const i = WEAPON_NAMES.indexOf(name);
  if (i < 0) throw new Error(`DT_Weapons: no row ${name}`);
  return i;
}

/** Checksum of every weapon row, so client and server prove they fire the same weapons. */
export function weaponsChecksum(): number {
  const keys = Object.keys(WeaponSchema) as (keyof WeaponDef)[];
  return fnv1a(new Float64Array(WEAPONS.flatMap((w) => keys.map((k) => w[k]))));
}
