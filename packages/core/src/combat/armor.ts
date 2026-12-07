import armorTable from '../data/DT_Armor.json';
import packTable from '../data/DT_Packs.json';
import deployTable from '../data/DT_Deployables.json';
import { validateTable, type DataTable } from '../data/tables.js';
import { fnv1a } from '../math/checksum.js';
import {
  ARMOR_CLASSES,
  armorMovement,
  type ArmorClass,
  type ArmorMovement,
} from '../movement/params.js';
import { DAMAGE_TYPES, WEAPONS, WEAPON_NAMES, WeaponCategory, weaponId } from './weapons.js';
import { defineFlag, type FlagDef, type Flags } from '../flags.js';

/** One row of DT_Armor: combat values and loadout limits of an armor class. */
export interface ArmorDef {
  health: number;
  respawnTicks: number;
  weaponSlots: number;
  grenades: number;
  takeExplosive: number;
  takeBullet: number;
  takeEnergy: number;
}

export interface PackDef {
  classes: number;
  energyRegenScale: number;
  jetForceScale: number;
  damageTakenScale: number;
  /** Health regenerated per second, after REGEN_DELAY_TICKS without damage. */
  healthRegen: number;
  /** Grenades on top of the class's count. */
  extraGrenades: number;
  /** One grenade back every this many seconds while below the maximum (0: never). */
  grenadeRefillSeconds: number;
  /** 1: hidden from enemy sensors; turrets engage only up close. */
  jammer: number;
}

export interface DeployableDef {
  classes: number;
  /** DT_Turrets row index it becomes, or -1. */
  turret: number;
  maxPerPlayer: number;
  /** Max distance in front of the player it can be placed (m). */
  range: number;
  /** Structure kind it becomes when it is not a turret (StructureKind), or -1. */
  structure: number;
}

export const ArmorTable = validateTable(armorTable as DataTable<ArmorDef>, {
  health: [1, 1000],
  respawnTicks: [0, 1200],
  weaponSlots: [1, 4],
  grenades: [0, 10],
  takeExplosive: [0, 3],
  takeBullet: [0, 3],
  takeEnergy: [0, 3],
});
export const PackTable = validateTable(packTable as DataTable<PackDef>, {
  classes: [0, 7],
  energyRegenScale: [0, 3],
  jetForceScale: [0, 3],
  damageTakenScale: [0, 2],
  healthRegen: [0, 50],
  extraGrenades: [0, 5],
  grenadeRefillSeconds: [0, 300],
  jammer: [0, 1],
});
export const DeployableTable = validateTable(deployTable as DataTable<DeployableDef>, {
  classes: [0, 7],
  turret: [-1, 16],
  maxPerPlayer: [0, 5],
  range: [0, 20],
  structure: [-1, 15],
});

export const PACK_NAMES = Object.keys(PackTable.rows);
export const PACKS: readonly PackDef[] = PACK_NAMES.map((n) => PackTable.rows[n]!);
export const DEPLOYABLE_NAMES = Object.keys(DeployableTable.rows);
export const DEPLOYABLES: readonly DeployableDef[] = DEPLOYABLE_NAMES.map(
  (n) => DeployableTable.rows[n]!,
);

for (const a of ARMOR_CLASSES) if (!ArmorTable.rows[a]) throw new Error(`DT_Armor: no row ${a}`);

export function armorDef(armor: ArmorClass): ArmorDef {
  const row = ArmorTable.rows[armor];
  if (!row) throw new Error(`DT_Armor: no row ${armor}`);
  return row;
}

/** Bit of an armor class in the `classes` masks. */
export const classBit = (armor: ArmorClass): number => 1 << ARMOR_CLASSES.indexOf(armor);

/** Damage multiplier for an armor class against a damage type. */
export function damageTaken(armor: ArmorClass, damageType: number, pack = 0): number {
  const a = armorDef(armor);
  const t = DAMAGE_TYPES[damageType] ?? 'Explosive';
  const k = t === 'Explosive' ? a.takeExplosive : t === 'Bullet' ? a.takeBullet : a.takeEnergy;
  return k * (PACKS[pack]?.damageTakenScale ?? 1);
}

/**
 * What a player carries. Weapons, grenade and pack are ids (row indices) into
 * their tables. Chosen at inventory stations; validated by the server.
 */
export interface Loadout {
  armor: ArmorClass;
  /** One weapon id per slot, at most DT_Armor.weaponSlots, no duplicates. */
  weapons: number[];
  /** Grenade weapon id (category Grenade), or -1 for none. */
  grenade: number;
  pack: number;
  deployable: number;
}

/** The part of a loadout the per-tick simulation needs (shared by server and prediction). */
export interface ActiveLoadout {
  weapons: readonly number[];
  grenade: number;
  grenades: number;
  /** Pack health regeneration (shared step, so prediction keeps it). */
  regen?: { perTick: number; maxHealth: number };
  /** Pack grenade refill: ticks per grenade (0: none). */
  refillTicks?: number;
  /**
   * Self-splash in the player simulation (protocol v5): the player's own
   * explosive shots are flown inside their sim, and their splash on the
   * shooter (disc jumps) is applied there, at the same input on the server and
   * in prediction. Absent: the server applies it from its own projectile.
   */
  self?: SelfSplash;
}

/** What the sim needs to hurt and push its own player. */
export interface SelfSplash {
  armor: ArmorClass;
  pack: number;
  respawnTicks: number;
  maxHealth: number;
}

/** Ticks without damage before pack regeneration starts (4 s). */
export const REGEN_DELAY_TICKS = 240;

export function activeLoadout(l: Loadout, selfSplash = false, tickRate = 60): ActiveLoadout {
  const def = armorDef(l.armor);
  const pack = PACKS[l.pack] ?? PACKS[0]!;
  return {
    weapons: l.weapons,
    grenade: l.grenade,
    grenades: l.grenade >= 0 ? def.grenades + pack.extraGrenades : 0,
    ...(pack.healthRegen > 0
      ? { regen: { perTick: pack.healthRegen / tickRate, maxHealth: def.health } }
      : {}),
    ...(pack.grenadeRefillSeconds > 0 && l.grenade >= 0
      ? { refillTicks: Math.round(pack.grenadeRefillSeconds * tickRate) }
      : {}),
    ...(selfSplash
      ? {
          self: {
            armor: l.armor,
            pack: l.pack,
            respawnTicks: def.respawnTicks,
            maxHealth: def.health,
          },
        }
      : {}),
  };
}

/** Weapon ids an armor class may carry in weapon slots. */
export function carriable(armor: ArmorClass): number[] {
  const bit = classBit(armor);
  return WEAPONS.flatMap((w, i) =>
    w.category === WeaponCategory.Carried && (w.classes & bit) !== 0 ? [i] : [],
  );
}

const DEFAULT_WEAPONS: Record<ArmorClass, string[]> = {
  Light: ['Ringer', 'Buzzline', 'PatchBeam'],
  Medium: ['Ringer', 'Buzzline', 'Bouncer'],
  Heavy: ['Ringer', 'Buzzline', 'BigThump', 'PatchBeam'],
};

/** Default loadout per class (also what the station menu starts from). */
export function defaultLoadout(armor: ArmorClass = 'Medium'): Loadout {
  return {
    armor,
    weapons: DEFAULT_WEAPONS[armor].map(weaponId),
    grenade: weaponId('HandGrenade'),
    pack: armor === 'Heavy' ? PACK_NAMES.indexOf('ShieldPack') : PACK_NAMES.indexOf('EnergyPack'),
    deployable: armor === 'Light' ? 0 : DEPLOYABLE_NAMES.indexOf('MiniTurret'),
  };
}

/**
 * Server-side validation. Returns the reason a loadout is refused, or null.
 * Never trust what the client asks for.
 */
export function validateLoadout(l: unknown): string | null {
  if (typeof l !== 'object' || l === null) return 'not a loadout';
  const o = l as Record<string, unknown>;
  if (!(ARMOR_CLASSES as readonly unknown[]).includes(o.armor)) return 'unknown armor';
  const armor = o.armor as ArmorClass;
  const bit = classBit(armor);
  const a = armorDef(armor);
  const isId = (v: unknown, n: number) =>
    Number.isInteger(v) && (v as number) >= 0 && (v as number) < n;
  if (!Array.isArray(o.weapons) || o.weapons.length < 1) return 'no weapons';
  if (o.weapons.length > a.weaponSlots) return `${armor} carries at most ${a.weaponSlots} weapons`;
  const seen = new Set<number>();
  for (const w of o.weapons) {
    if (!isId(w, WEAPONS.length)) return 'unknown weapon';
    const def = WEAPONS[w as number]!;
    if (def.category !== WeaponCategory.Carried) return 'not a carried weapon';
    if ((def.classes & bit) === 0) return `${armor} cannot carry that weapon`;
    if (seen.has(w as number)) return 'duplicate weapon';
    seen.add(w as number);
  }
  if (o.grenade !== -1) {
    if (!isId(o.grenade, WEAPONS.length)) return 'unknown grenade';
    const g = WEAPONS[o.grenade as number]!;
    if (g.category !== WeaponCategory.Grenade || (g.classes & bit) === 0) return 'invalid grenade';
  }
  if (!isId(o.pack, PACKS.length)) return 'unknown pack';
  if ((PACKS[o.pack as number]!.classes & bit) === 0) return `${armor} cannot wear that pack`;
  if (!isId(o.deployable, DEPLOYABLES.length)) return 'unknown deployable';
  if ((DEPLOYABLES[o.deployable as number]!.classes & bit) === 0)
    return `${armor} cannot carry that deployable`;
  return null;
}

/** Copy only the known fields of a validated loadout. */
export function cleanLoadout(l: Loadout): Loadout {
  return {
    armor: l.armor,
    weapons: [...l.weapons],
    grenade: l.grenade,
    pack: l.pack,
    deployable: l.deployable,
  };
}

/** Movement for a loadout: the armor's row with the pack's scales applied. */
export function loadoutMovement(l: Loadout): ArmorMovement {
  const p = armorMovement(l.armor);
  const pack = PACKS[l.pack] ?? PACKS[0]!;
  p.energyRegen *= pack.energyRegenScale;
  p.jetForce *= pack.jetForceScale;
  return p;
}

/** Checksum of armor, pack and deployable tables (with weaponsChecksum, proves matching data). */
export function loadoutTablesChecksum(): number {
  const nums: number[] = [];
  for (const t of [ArmorTable, PackTable, DeployableTable] as DataTable<object>[])
    for (const row of Object.values(t.rows))
      nums.push(...Object.values(row as Record<string, number>));
  return fnv1a(new Float64Array(nums));
}

/**
 * Kill switches for the Sprint 6 weapons and grenades (`combat.Weapon.<Name>.Enabled`,
 * default on now that their art and audio are in). The server refuses a loadout
 * with a disabled weapon; bots fall back to their class default.
 */
export const SPRINT6_WEAPONS = [
  'Sizzler',
  'Longshot',
  'Seeker',
  'Pip',
  'Zapper',
  'Grinder',
  'Shove',
  'Fizzle',
  'Tripwire',
] as const;
export const WEAPON_FLAGS: Record<string, FlagDef> = Object.fromEntries(
  SPRINT6_WEAPONS.map((n) => [
    n,
    defineFlag({
      name: `combat.Weapon.${n}.Enabled`,
      default: true,
      description: `${n} can be picked in loadouts`,
      sprint: 6,
    }),
  ]),
);

/** Why the flags refuse this loadout (a disabled weapon or grenade), or null. */
export function loadoutFlagsReason(l: Loadout, flags: Flags): string | null {
  for (const w of [...l.weapons, l.grenade]) {
    const name = WEAPON_NAMES[w];
    const f = name ? WEAPON_FLAGS[name] : undefined;
    if (f && !flags.get(f.name)) return `${name} is disabled on this server`;
  }
  return null;
}
