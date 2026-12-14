import type { AnimalDef } from './animals';

/** Damage types: each animal takes a different share of each (see animals.ts). */
export type DamageType = 'explosive' | 'bullet' | 'energy';

export type WeaponId =
  | 'EggLauncher'
  | 'CornPopper'
  | 'Thresher'
  | 'PeaRailgun'
  | 'TurnipSeeker'
  | 'PumpkinLobber'
  | 'BigThump'
  | 'ChiliSizzler'
  | 'SunflowerPip'
  | 'BeeZapper'
  | 'PatchCan'
  | 'Haybaler';

/** Every weapon, in the order the loadout screen shows them. */
export const WEAPON_IDS: readonly WeaponId[] = [
  'EggLauncher',
  'CornPopper',
  'Thresher',
  'PeaRailgun',
  'TurnipSeeker',
  'PumpkinLobber',
  'BigThump',
  'ChiliSizzler',
  'SunflowerPip',
  'BeeZapper',
  'PatchCan',
  'Haybaler',
];

/** How many weapons an animal carries, and what they start with. */
export const LOADOUT_SIZE = 2;
export const DEFAULT_LOADOUT: readonly WeaponId[] = ['EggLauncher', 'CornPopper'];

export function isWeaponId(x: unknown): x is WeaponId {
  return typeIs(x, 'string') && WEAPON_IDS.includes(x as WeaponId);
}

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

/** Which model each weapon wears. */
export const WEAPON_ART: Record<WeaponId, WeaponArtId> = {
  EggLauncher: 'Ringer',
  CornPopper: 'Buzzline',
  Thresher: 'Grinder',
  PeaRailgun: 'Longshot',
  TurnipSeeker: 'Seeker',
  PumpkinLobber: 'Bouncer',
  BigThump: 'BigThump',
  ChiliSizzler: 'Sizzler',
  SunflowerPip: 'Pip',
  BeeZapper: 'Zapper',
  PatchCan: 'PatchBeam',
  // No model of its own yet: the pumpkin gun's, painted gourd green.
  Haybaler: 'Bouncer',
};

/** A tint over the model's paint, for weapons that borrow another's model. */
export const WEAPON_TINT: Partial<Record<WeaponId, readonly [number, number, number]>> = {
  Haybaler: [175, 220, 110],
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
  BigThump: {
    style: 'rifle',
    length: 1.15,
    grip: [0, -0.23, -0.386],
    support: [0.06, -0.25, 0.183],
    muzzle: [0, 0.12, 0.5],
  },
  Bouncer: {
    style: 'rifle',
    length: 1.3,
    grip: [0, -0.053, -0.114],
    support: [0.04, -0.039, 0.133],
    muzzle: [0, 0.02, 0.5],
  },
  Buzzline: {
    style: 'rifle',
    length: 1.5,
    grip: [0, -0.101, -0.356],
    support: [0.05, -0.04, 0.095],
    muzzle: [0, 0.02, 0.5],
  },
  Grinder: {
    style: 'rifle',
    length: 1.3,
    grip: [0, -0.18, -0.44],
    support: [0.06, -0.128, 0],
    muzzle: [0, 0.03, 0.5],
  },
  Longshot: {
    style: 'rifle',
    length: 1.55,
    grip: [0, -0.095, -0.314],
    support: [0.04, -0.032, 0.208],
    muzzle: [0, -0.026, 0.5],
  },
  PatchBeam: {
    style: 'rifle',
    length: 1.05,
    grip: [0, -0.026, -0.308],
    support: [0.06, -0.159, 0],
    muzzle: [0, 0.034, 0.5],
  },
  Pip: {
    style: 'pistol',
    length: 0.9,
    grip: [0, -0.087, -0.159],
    support: [0.06, -0.127, -0.109],
    muzzle: [0, 0.17, 0.5],
  },
  Ringer: {
    style: 'pistol',
    length: 1.25,
    grip: [0, -0.205, -0.306],
    support: [0.07, -0.245, -0.256],
    muzzle: [0, 0.05, 0.5],
  },
  Seeker: {
    style: 'rifle',
    length: 1.35,
    grip: [0, -0.143, -0.276],
    support: [0.05, -0.124, 0.026],
    muzzle: [0, 0.02, 0.5],
  },
  Sizzler: {
    style: 'pistol',
    length: 1.1,
    grip: [0, -0.148, -0.228],
    support: [0.06, -0.188, -0.178],
    muzzle: [0, 0.167, 0.5],
  },
  Zapper: {
    style: 'pistol',
    length: 1.05,
    grip: [0, -0.113, -0.239],
    support: [0.05, -0.153, -0.189],
    muzzle: [0, 0.167, 0.5],
  },
};

/**
 * Weapon skins: the slot for cosmetics later. A skin tints the weapon's painted texture; the
 * server picks one by setting the player's WeaponSkin attribute to an id here (none for the
 * default look). Colours are plain numbers so the tests can load this file outside Roblox.
 */
export type WeaponSkinId =
  | 'ws_classic' | 'ws_mossy' | 'ws_tractor' | 'ws_candy' | 'ws_midnight'
  | 'ws_frost' | 'ws_bubblegum' | 'ws_lava' | 'ws_royal' | 'ws_golden';

/**
 * Each skin's look. `paint` is the colour of the weapon's painted shell (none: the weapon's own,
 * WEAPON_PAINT), on models whose colour map marks the shell in alpha (TintMask, made by
 * art/roblox/retexture.py), so wood, brass and the ammunition keep their colours. `tint` is the
 * older look for models without that mask: a tint over the whole texture. `shine` adds a glint.
 */
export const WEAPON_SKINS: Record<
  WeaponSkinId,
  { tint: readonly [number, number, number]; paint?: readonly [number, number, number]; shine?: boolean }
> = {
  ws_classic: { tint: [255, 255, 255] },
  ws_mossy: { tint: [170, 210, 140], paint: [116, 150, 78] },
  ws_tractor: { tint: [120, 200, 110], paint: [58, 150, 52] },
  ws_candy: { tint: [255, 175, 150], paint: [255, 152, 48] },
  ws_midnight: { tint: [130, 140, 190], paint: [44, 56, 118] },
  ws_frost: { tint: [170, 225, 255], paint: [176, 224, 255] },
  ws_bubblegum: { tint: [255, 150, 210], paint: [255, 128, 196] },
  ws_lava: { tint: [255, 110, 60], paint: [255, 84, 24], shine: true },
  ws_royal: { tint: [190, 120, 255], paint: [126, 64, 200], shine: true },
  ws_golden: { tint: [255, 214, 110], paint: [240, 186, 52], shine: true },
};

/**
 * Each model's own shell colour, for the plain look on masked models (printed by
 * art/roblox/retexture.py; the colour map holds the shell's shading in grey under the mask).
 */
export const WEAPON_PAINT: Record<WeaponArtId, readonly [number, number, number]> = {
  BigThump: [101, 207, 235],
  Bouncer: [255, 122, 11],
  Buzzline: [251, 21, 28],
  Grinder: [255, 15, 15],
  Longshot: [249, 108, 80],
  PatchBeam: [173, 255, 217],
  Pip: [203, 137, 77],
  Ringer: [235, 20, 13],
  Seeker: [220, 111, 10],
  Sizzler: [255, 16, 12],
  Zapper: [249, 174, 62],
};

/** Shell colours for weapons that borrow another's model (masked models; see WEAPON_TINT). */
export const WEAPON_OWN_PAINT: Partial<Record<WeaponId, readonly [number, number, number]>> = {
  // The Haybaler: the pumpkin gun's model with a gourd-green shell.
  Haybaler: [150, 196, 70],
};

export interface WeaponDef {
  id: WeaponId;
  displayName: string;
  /** What it is, in shooter terms (shown on the loadout screen). */
  role: string;
  description: string;
  damageType: DamageType;
  /**
   * projectile: a shot that flies (eggs, pumpkins, rockets). hitscan: lands at once along the
   * aim (rails, pellets, zaps). beam: a short hitscan stream fired many times a second.
   */
  mode: 'projectile' | 'hitscan' | 'beam';
  /** Keeps firing while the trigger is held. */
  auto: boolean;
  /** Seconds between shots (for a burst weapon, between bursts). */
  fireInterval: number;
  /** Shots per magazine, and seconds to reload it. */
  magazine: number;
  reloadSeconds: number;
  /** Projectile launch speed (studs/s) and the share of gravity that pulls it down. */
  projectileSpeed: number;
  gravityScale: number;
  /** Seconds before an unexploded projectile pops on its own. */
  lifetime: number;
  /** Damage on a direct hit (each pellet), and at the centre of the splash (falling to zero at the radius). */
  directDamage: number;
  splashDamage: number;
  splashRadius: number;
  /** Knockback speed (studs/s) at the centre of the splash, before the target's mass. */
  knockback: number;
  /** Spread in degrees, edge to edge. */
  spread: number;
  /** Hitscan reach in studs. */
  range?: number;
  /** Pellets per shot; `once` counts a target hit by several pellets only once. */
  pellets?: number;
  once?: boolean;
  /** A hitscan shot that carries on through animals. */
  pierce?: boolean;
  /** Share of speed kept on each bounce; the shot bursts when its lifetime runs out or it hits an animal. */
  bounce?: number;
  /** Turn rate (degrees/s) towards the animal locked at launch, and the lock's reach and cone (half angle). */
  homing?: number;
  lockRange?: number;
  lockCone?: number;
  /** Shots per pull of the trigger, and seconds between them. */
  burst?: number;
  burstGap?: number;
  /** Seconds of holding the trigger before it fires. */
  spinUp?: number;
  /** Health given to a teammate per hit. */
  heal?: number;
}

const base = {
  mode: 'projectile' as WeaponDef['mode'],
  auto: false,
  projectileSpeed: 0,
  gravityScale: 0,
  lifetime: 1,
  directDamage: 0,
  splashDamage: 0,
  splashRadius: 0,
  knockback: 0,
  spread: 0,
};

export const WEAPONS: Record<WeaponId, WeaponDef> = {
  EggLauncher: {
    ...base,
    id: 'EggLauncher',
    displayName: 'Egg Launcher',
    role: 'Rocket launcher',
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
  },
  CornPopper: {
    ...base,
    id: 'CornPopper',
    displayName: 'Corn Popper',
    role: 'Submachine gun',
    description: 'Popcorn spray: spread grows while you hold the trigger.',
    damageType: 'bullet',
    auto: true,
    fireInterval: 0.09,
    magazine: 60,
    reloadSeconds: 2.4,
    projectileSpeed: 700,
    lifetime: 0.6,
    directDamage: 7,
    knockback: 6,
    spread: 2.5,
  },
  Thresher: {
    ...base,
    id: 'Thresher',
    displayName: 'Thresher',
    role: 'Heavy machine gun',
    description: 'Spins up, then shreds. Keep the trigger held to keep it spinning.',
    damageType: 'bullet',
    mode: 'hitscan',
    auto: true,
    fireInterval: 0.07,
    magazine: 100,
    reloadSeconds: 3.2,
    range: 500,
    directDamage: 8,
    knockback: 4,
    spread: 3.5,
    spinUp: 0.6,
  },
  PeaRailgun: {
    ...base,
    id: 'PeaRailgun',
    displayName: 'Pea Railgun',
    role: 'Railgun',
    description: 'A supercharged pea that goes straight through every animal in a line.',
    damageType: 'energy',
    mode: 'hitscan',
    fireInterval: 1.3,
    magazine: 5,
    reloadSeconds: 2.4,
    range: 1500,
    directDamage: 70,
    knockback: 40,
    pierce: true,
  },
  TurnipSeeker: {
    ...base,
    id: 'TurnipSeeker',
    displayName: 'Turnip Seeker',
    role: 'Tracking rockets',
    description: 'Fire near an enemy to lock on, and the turnip chases them down.',
    damageType: 'explosive',
    fireInterval: 1.2,
    magazine: 4,
    reloadSeconds: 2.6,
    projectileSpeed: 95,
    lifetime: 4,
    directDamage: 25,
    // Tuned after QA (Dec 2026): it scored 38% of knockouts from 1 in 16 AI loadout slots. Two
    // hits now for any animal, and it turns wider, so a dodge or a jet hop can shake it.
    splashDamage: 35,
    splashRadius: 9,
    knockback: 80,
    homing: 90,
    lockRange: 260,
    lockCone: 10,
  },
  PumpkinLobber: {
    ...base,
    id: 'PumpkinLobber',
    displayName: 'Pumpkin Lobber',
    role: 'Grenade launcher',
    description: 'Bouncing pumpkins that burst after a moment, or as soon as they touch an animal.',
    damageType: 'explosive',
    fireInterval: 0.75,
    magazine: 5,
    reloadSeconds: 2.2,
    // 105 and 12 until launch phase 5 (item 46): slow shells missed anything on the move.
    projectileSpeed: 125,
    gravityScale: 0.8,
    lifetime: 1.8,
    splashDamage: 65,
    splashRadius: 13,
    knockback: 100,
    bounce: 0.5,
  },
  BigThump: {
    ...base,
    id: 'BigThump',
    displayName: 'Big Thump',
    role: 'Heavy mortar',
    description: 'Lobs a whole milk churn. A huge splash, and slow to reload.',
    damageType: 'explosive',
    fireInterval: 1.6,
    magazine: 3,
    reloadSeconds: 3,
    // 130 until launch phase 5 (item 46), so a churn lands before its target has walked away.
    projectileSpeed: 150,
    gravityScale: 0.8,
    lifetime: 5,
    directDamage: 50,
    splashDamage: 85,
    splashRadius: 18,
    knockback: 170,
  },
  ChiliSizzler: {
    ...base,
    id: 'ChiliSizzler',
    displayName: 'Chili Sizzler',
    role: 'Burst rifle',
    description: 'Three fiery bolts with every pull of the trigger.',
    damageType: 'energy',
    fireInterval: 0.55,
    magazine: 30,
    reloadSeconds: 1.9,
    projectileSpeed: 420,
    lifetime: 1.2,
    directDamage: 16,
    knockback: 8,
    spread: 0.6,
    burst: 3,
    burstGap: 0.08,
  },
  SunflowerPip: {
    ...base,
    id: 'SunflowerPip',
    displayName: 'Sunflower Pip',
    role: 'Pistol',
    description: 'Quick, accurate sunflower seeds. Reloads in a flash.',
    damageType: 'bullet',
    fireInterval: 0.28,
    magazine: 12,
    reloadSeconds: 1.3,
    projectileSpeed: 520,
    lifetime: 1,
    directDamage: 20,
    knockback: 10,
    spread: 0.4,
  },
  BeeZapper: {
    ...base,
    id: 'BeeZapper',
    displayName: 'Bee Zapper',
    role: 'Shock blaster',
    description: 'A close-range zap that throws animals clean across the yard.',
    damageType: 'energy',
    mode: 'hitscan',
    fireInterval: 0.9,
    magazine: 6,
    reloadSeconds: 2,
    // 22 and 35 until launch phase 5 (item 45): too short to be worth taking.
    range: 30,
    directDamage: 40,
    knockback: 130,
    spread: 22,
    pellets: 7,
    once: true,
  },
  PatchCan: {
    ...base,
    id: 'PatchCan',
    displayName: 'Patch Can',
    role: 'Healing beam',
    description: 'Waters teammates back to health. Stings enemies a little.',
    damageType: 'energy',
    mode: 'beam',
    auto: true,
    fireInterval: 0.1,
    magazine: 80,
    reloadSeconds: 2,
    range: 34,
    directDamage: 2,
    heal: 3,
  },
  Haybaler: {
    ...base,
    id: 'Haybaler',
    displayName: 'Haybaler',
    role: 'Shotgun',
    description: 'A blast of hay pellets. Brutal up close, useless far away.',
    damageType: 'bullet',
    mode: 'hitscan',
    fireInterval: 0.85,
    magazine: 6,
    reloadSeconds: 2.4,
    range: 120,
    directDamage: 9,
    knockback: 35,
    spread: 8,
    pellets: 9,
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

/** The numbers on the loadout picker's stats line (launch phase 4, item 84). */
export interface WeaponStats {
  /** Damage of one pull of the trigger landing fully: every pellet, every round of a burst, direct plus splash. */
  damage: number;
  /** Pulls of the trigger a second. */
  rate: number;
  range: 'Close' | 'Mid' | 'Long';
  magazine: number;
  reload: number;
}

export function weaponStats(def: WeaponDef): WeaponStats {
  const perShot = def.directDamage * (def.once ? 1 : (def.pellets ?? 1)) + def.splashDamage;
  const damage = math.floor(perShot * (def.burst ?? 1) + 0.5);
  const rate = math.floor((1 / def.fireInterval) * 10 + 0.5) / 10;
  // How far it reaches: a hitscan's range, or how far a shot flies before it pops.
  const reach = def.mode === 'projectile' ? def.projectileSpeed * def.lifetime : (def.range ?? 0);
  const range = reach < 60 ? 'Close' : reach < 250 ? 'Mid' : 'Long';
  return { damage, rate, range, magazine: def.magazine, reload: def.reloadSeconds };
}

const RANGE_WORD = { Close: 'CLOSE', Mid: 'MID', Long: 'LONG' } as const;

export function weaponStatsLine(def: WeaponDef): string {
  const s = weaponStats(def);
  if (def.heal !== undefined) return `HEALS ${def.heal * (def.pellets ?? 1)} A HIT  ·  ${RANGE_WORD[s.range]} RANGE  ·  ${s.rate} A SECOND  ·  ${s.magazine} A LOAD`;
  return `DAMAGE ${s.damage}  ·  ${RANGE_WORD[s.range]} RANGE  ·  ${s.rate} A SECOND  ·  ${s.magazine} A LOAD  ·  RELOAD ${s.reload}s`;
}
