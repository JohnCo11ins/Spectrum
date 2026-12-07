import weaponTable from '../data/DT_Weapons.json';
import armorCombatTable from '../data/DT_ArmorCombat.json';
import { validateTable, type DataTable } from '../data/tables.js';
import { fnv1a } from '../math/checksum.js';
import type { ArmorClass } from '../movement/params.js';

export const enum WeaponKind {
  Projectile = 0,
  Hitscan = 1,
}

/** One row of DT_Weapons. */
export interface WeaponDef {
  kind: number;
  /** Loadout slot (selected with the slot bits of the input frame). */
  slot: number;
  damage: number;
  refireTicks: number;
  switchTicks: number;
  projectileSpeed: number;
  /** Fraction of the shooter's velocity added to the projectile. */
  inheritance: number;
  gravityScale: number;
  projectileRadius: number;
  lifetimeTicks: number;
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
}

type R = [number, number];
export const WeaponSchema: { [K in keyof WeaponDef]: R } = {
  kind: [0, 1],
  slot: [0, 3],
  damage: [0, 500],
  refireTicks: [1, 600],
  switchTicks: [0, 120],
  projectileSpeed: [0, 1000],
  inheritance: [0, 1],
  gravityScale: [0, 3],
  projectileRadius: [0, 2],
  lifetimeTicks: [0, 1200],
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
};

export interface ArmorCombat {
  health: number;
  respawnTicks: number;
}

export const WeaponTable = validateTable(weaponTable as DataTable<WeaponDef>, WeaponSchema);
export const ArmorCombatTable = validateTable(armorCombatTable as DataTable<ArmorCombat>, {
  health: [1, 1000],
  respawnTicks: [0, 1200],
});

/** Weapon ids are row order in DT_Weapons; they go over the wire as one byte. */
export const WEAPON_NAMES = Object.keys(WeaponTable.rows);
export const WEAPONS: readonly WeaponDef[] = WEAPON_NAMES.map((n) => WeaponTable.rows[n]!);

/** Default loadout: weapon id per slot. Sprint 4 makes loadouts selectable at stations. */
export const DEFAULT_LOADOUT: readonly number[] = WEAPON_NAMES.map((_, i) => i).sort(
  (a, b) => WEAPONS[a]!.slot - WEAPONS[b]!.slot,
);

export function weaponId(name: string): number {
  const i = WEAPON_NAMES.indexOf(name);
  if (i < 0) throw new Error(`DT_Weapons: no row ${name}`);
  return i;
}

export function armorCombat(armor: ArmorClass): ArmorCombat {
  const row = ArmorCombatTable.rows[armor];
  if (!row) throw new Error(`DT_ArmorCombat: no row ${armor}`);
  return row;
}

/** Checksum of every weapon row, so client and server prove they fire the same weapons. */
export function weaponsChecksum(): number {
  const keys = Object.keys(WeaponSchema) as (keyof WeaponDef)[];
  return fnv1a(new Float64Array(WEAPONS.flatMap((w) => keys.map((k) => w[k]))));
}
