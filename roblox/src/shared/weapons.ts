import type { AnimalDef } from './animals';

/** Damage types: each animal takes a different share of each (see animals.ts). */
export type DamageType = 'explosive' | 'bullet' | 'energy';

export type WeaponId = 'EggLauncher' | 'CornPopper';

/** The painted weapon models, by name in ReplicatedStorage.Weapons (assets/Weapons.rbxm). */
export type WeaponArtId =
  | 'BigThump'
  | 'Bouncer'
  | 'Buzzline'
  | 'Grinder'
  | 'Longshot'
  | 'PatchBeam'
  | 'Pip'
  | 'Ringer'
  | 'Seeker'
  | 'Sizzler'
  | 'Zapper';

/** Which model each weapon wears: the egg-nest blaster and the corn gatling. */
export const WEAPON_ART: Record<WeaponId, WeaponArtId> = {
  EggLauncher: 'Ringer',
  CornPopper: 'Buzzline',
};

/**
 * How a weapon model is held. Handguns ('pistol') are held two-handed close in front of the
 * chest: the right hand on the grip, the left wrapped under and around it. Long guns ('rifle')
 * sit at the right hip, angled in, the right hand on the trigger grip and the left forward
 * steadying the barrel.
 *
 * Points are in the model's own space as imported (the barrel points along +Z, Y is up, and +X
 * is the holder's left once the barrel faces forward), measured from the model's centre.
 */
export interface WeaponHold {
  style: 'pistol' | 'rifle';
  /** Overall length in arm-lengths of the holder, so short wings and long legs both fit. */
  length: number;
  /** x, y, z. Plain numbers so the tests can load this file outside Roblox. */
  grip: readonly [number, number, number];
  support: readonly [number, number, number];
  /** The end of the barrel, as fractions of the model's length from its centre (for the flash). */
  muzzle: readonly [number, number, number];
}

export const WEAPON_HOLD: Record<WeaponArtId, WeaponHold | undefined> = {
  BigThump: undefined,
  Bouncer: undefined,
  Buzzline: {
    style: 'rifle',
    length: 1.5,
    grip: [0, -0.101, -0.356],
    support: [0.05, -0.04, 0.095],
    muzzle: [0, 0.02, 0.5],
  },
  Grinder: undefined,
  Longshot: undefined,
  PatchBeam: undefined,
  Pip: undefined,
  Ringer: {
    style: 'pistol',
    length: 1.25,
    grip: [0, -0.205, -0.306],
    support: [0.07, -0.245, -0.256],
    muzzle: [0, 0.05, 0.5],
  },
  Seeker: undefined,
  Sizzler: undefined,
  Zapper: undefined,
};

/**
 * Weapon skins: the slot for cosmetics later. A skin tints the weapon's painted texture; the
 * server picks one by setting the player's WeaponSkin attribute to an id here (none for the
 * default look). Colours are plain numbers so the tests can load this file outside Roblox.
 */
export type WeaponSkinId = 'Classic' | 'Golden' | 'Midnight' | 'Candy' | 'Mossy';

export const WEAPON_SKINS: Record<WeaponSkinId, { displayName: string; tint: readonly [number, number, number] }> = {
  Classic: { displayName: 'Classic', tint: [255, 255, 255] },
  Golden: { displayName: 'Golden Yolk', tint: [255, 214, 110] },
  Midnight: { displayName: 'Midnight Barn', tint: [130, 140, 190] },
  Candy: { displayName: 'Candy Corn', tint: [255, 175, 150] },
  Mossy: { displayName: 'Mossy Fence', tint: [170, 210, 140] },
};

export interface WeaponDef {
  id: WeaponId;
  displayName: string;
  description: string;
  damageType: DamageType;
  /** Seconds between shots. */
  fireInterval: number;
  /** Shots per magazine, and seconds to reload it. */
  magazine: number;
  reloadSeconds: number;
  /** Projectile launch speed (studs/s) and the share of gravity that pulls it down. */
  projectileSpeed: number;
  gravityScale: number;
  /** Seconds before an unexploded projectile pops on its own. */
  lifetime: number;
  /** Damage on a direct hit, and at the centre of the splash (falling to zero at the radius). */
  directDamage: number;
  splashDamage: number;
  splashRadius: number;
  /** Knockback speed (studs/s) at the centre of the splash, before the target's mass. */
  knockback: number;
  /** Spread in degrees (0 for the egg). */
  spread: number;
}

export const WEAPONS: Record<WeaponId, WeaponDef> = {
  EggLauncher: {
    id: 'EggLauncher',
    displayName: 'Egg Launcher',
    description: 'Splatting eggs: the all-rounder. Shoot your feet to egg-jump.',
    damageType: 'explosive',
    fireInterval: 0.75,
    magazine: 6,
    reloadSeconds: 1.8,
    projectileSpeed: 190,
    gravityScale: 0.35,
    lifetime: 4,
    directDamage: 45,
    splashDamage: 40,
    splashRadius: 11,
    knockback: 95,
    spread: 0,
  },
  CornPopper: {
    id: 'CornPopper',
    displayName: 'Corn Popper',
    description: 'Popcorn chaingun: spread grows while you hold the trigger.',
    damageType: 'bullet',
    fireInterval: 0.09,
    magazine: 60,
    reloadSeconds: 2.4,
    projectileSpeed: 700,
    gravityScale: 0,
    lifetime: 0.6,
    directDamage: 7,
    splashDamage: 0,
    splashRadius: 0,
    knockback: 6,
    spread: 2.5,
  },
};

/** Splash damage at `distance` from the blast: full at the centre, zero at the radius. */
export function splashAt(def: WeaponDef, distance: number): number {
  if (def.splashRadius <= 0 || distance >= def.splashRadius) return 0;
  return def.splashDamage * (1 - distance / def.splashRadius);
}

/** Damage after the target animal's multiplier for the weapon's damage type. */
export function damageTo(animal: AnimalDef, kind: DamageType, amount: number): number {
  const k =
    kind === 'explosive'
      ? animal.takeExplosive
      : kind === 'bullet'
        ? animal.takeBullet
        : animal.takeEnergy;
  return amount * k;
}

/** Knockback speed for a target at `distance`, reduced by its mass. */
export function knockbackAt(def: WeaponDef, animal: AnimalDef, distance: number): number {
  if (def.splashRadius <= 0) return def.knockback / animal.mass;
  if (distance >= def.splashRadius) return 0;
  return (def.knockback * (1 - distance / def.splashRadius)) / animal.mass;
}

/** Position of a projectile `t` seconds after launch (no collisions). */
export function projectileAt(
  def: WeaponDef,
  gravity: number,
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  t: number,
) {
  const s = def.projectileSpeed;
  return {
    x: ox + dx * s * t,
    y: oy + dy * s * t - 0.5 * gravity * def.gravityScale * t * t,
    z: oz + dz * s * t,
  };
}
