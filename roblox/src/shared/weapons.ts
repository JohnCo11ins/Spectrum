import type { AnimalDef } from './animals';
import { CELESTE_WEAPONS } from './celesteArt';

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
  | 'Haybaler'
  | 'StarCrossbow'
  | 'DawnFlare';

/** Every weapon. Each hero carries two of them: their kit (shared/kits.ts). */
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
  'StarCrossbow',
  'DawnFlare',
];

/** How many weapons an animal carries, and what anyone whose hero is unknown carries (Eggbert's kit). */
export const LOADOUT_SIZE = 2;
export const DEFAULT_LOADOUT: readonly WeaponId[] = ['EggLauncher', 'BeeZapper'];

/** Whether `def`'s shots slip through chain-link fence. Exploding ones don't: they burst on it. */
export function throughWire(def: { splashRadius: number }): boolean {
  return def.splashRadius <= 0;
}

export function isWeaponId(x: unknown): x is WeaponId {
  return typeIs(x, 'string') && WEAPON_IDS.includes(x as WeaponId);
}

/** The painted weapon models, by name in ReplicatedStorage.Weapons (assets/Weapons.rbxm). */
export type WeaponArtId =
  | 'BigThump'
  | 'Bouncer'
  | 'ChurnPistol'
  | 'PumpkinPistol'
  | 'Buzzline'
  | 'Grinder'
  | 'FlarePistol'
  | 'Longshot'
  | 'PatchBeam'
  | 'Pip'
  | 'Ringer'
  | 'Haybaler'
  | 'Seeker'
  | 'Sizzler'
  | 'StarBow'
  | 'Zapper';

/** Which model each weapon wears. */
export const WEAPON_ART: Record<WeaponId, WeaponArtId> = {
  EggLauncher: 'Ringer',
  CornPopper: 'Buzzline',
  Thresher: 'Grinder',
  PeaRailgun: 'Longshot',
  TurnipSeeker: 'Seeker',
  PumpkinLobber: 'PumpkinPistol',
  BigThump: 'ChurnPistol',
  ChiliSizzler: 'Sizzler',
  SunflowerPip: 'Pip',
  BeeZapper: 'Zapper',
  PatchCan: 'PatchBeam',
  Haybaler: 'Haybaler',
  StarCrossbow: CELESTE_WEAPONS ? 'StarBow' : 'Longshot',
  DawnFlare: CELESTE_WEAPONS ? 'FlarePistol' : 'Pip',
};

/** A tint over the model's paint, for weapons that borrow another's model. */
export const WEAPON_TINT: Partial<Record<WeaponId, readonly [number, number, number]>> = {
  StarCrossbow: CELESTE_WEAPONS ? undefined : [255, 224, 150],
  DawnFlare: CELESTE_WEAPONS ? undefined : [255, 224, 150],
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
  /** A crossbow: where the tail of its bolt sits. */
  nock?: [number, number, number];
  /** ...where the middle of its string rests after a shot, the end of its left limb (the right mirrors it), and the bolt's length. */
  string?: { slack: [number, number, number]; tip: [number, number, number]; bolt: number };
  /**
   * A break-open pistol: its hinge pin and where a flare sits in the barrel. It opens as separate
   * pieces (art/celeste/gear.py), whose middles are given from the whole pistol's.
   */
  hinge?: { pin: [number, number, number]; seat: [number, number, number]; frame: [number, number, number]; barrel: [number, number, number] };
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
  // The two farm pistols (art/pistols/build.py prints these points).
  ChurnPistol: {
    style: 'pistol',
    length: 0.95,
    grip: [0, -0.3165, -0.2373],
    support: [0.041, -0.3575, -0.1861],
    muzzle: [0, 0.1545, 0.502],
  },
  PumpkinPistol: {
    style: 'pistol',
    length: 0.95,
    grip: [0, -0.2984, -0.3597],
    support: [0.0401, -0.3385, -0.3096],
    muzzle: [0, 0.1625, 0.5],
  },
  // Violet's baler (art/haybaler/build.py prints these points).
  Haybaler: {
    style: 'rifle',
    length: 1.3,
    grip: [0, -0.166, -0.185],
    support: [0, -0.151, 0.126],
    muzzle: [0, 0.009, 0.498],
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
  FlarePistol: {
    style: 'pistol',
    length: 0.78,
    grip: [0, -0.07, -0.3],
    support: [0.05, -0.12, -0.25],
    muzzle: [0, 0.124, 0.5],
    hinge: { pin: [0, 0.0221, -0.0147], seat: [0, 0.1297, 0.0678], frame: [0, -0.0252, -0.2328], barrel: [0, 0.1236, 0.2353] },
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
  StarBow: {
    style: 'rifle',
    length: 1.45,
    grip: [0, -0.0127, -0.2],
    support: [0.01, -0.02, 0.15],
    muzzle: [0, 0.11, 0.485],
    nock: [0, 0.102, -0.085],
    string: { slack: [0, 0.104, 0.2425], tip: [0.3436, 0.03, 0.289], bolt: 0.49 },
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
 * Hero kits (Dec 2026) changed how some weapons are carried. Three long guns became pistols
 * (the Pumpkin, Churn and Turnip Pistols), drawn with their old models made small and held
 * close in, until they have small models of their own; and the Egg Launcher, Eggbert's main
 * weapon now, is held at the hip like a long gun. Anything not set here comes from WEAPON_HOLD.
 */
export const HOLD_FOR: Partial<Record<WeaponId, Partial<WeaponHold>>> = {
  EggLauncher: { style: 'rifle', length: 1.35, support: [0.05, -0.15, 0.12] },
  TurnipSeeker: { style: 'pistol', length: 0.9, support: [0.05, -0.18, -0.22] },
  // Loaded by hand (rig.ts loadBolt); on the stand-in model the bolt lies along the top.
  StarCrossbow: CELESTE_WEAPONS ? undefined : { nock: [0, 0.1, 0.02] },
};

/** How `id` is held: its model's hold with any change for the weapon itself. */
export function holdOf(id: WeaponId): WeaponHold | undefined {
  const base = WEAPON_HOLD[WEAPON_ART[id]];
  const own = HOLD_FOR[id];
  if (!base || !own) return base;
  return { ...base, ...own };
}

/**
 * Weapon skins: the slot for cosmetics later. A skin tints the weapon's painted texture; the
 * server picks one by setting the player's WeaponSkin attribute to an id here (none for the
 * default look). Colours are plain numbers so the tests can load this file outside Roblox.
 */
export type WeaponSkinId =
  | 'ws_classic' | 'ws_mossy' | 'ws_tractor' | 'ws_candy' | 'ws_midnight'
  | 'ws_frost' | 'ws_bubblegum' | 'ws_lava' | 'ws_royal' | 'ws_golden';

/** Each skin's tint over the paint, and whether it shines (metal sheen and a glint). */
export const WEAPON_SKINS: Record<WeaponSkinId, { tint: readonly [number, number, number]; shine?: boolean }> = {
  ws_classic: { tint: [255, 255, 255] },
  ws_mossy: { tint: [170, 210, 140] },
  ws_tractor: { tint: [120, 200, 110] },
  ws_candy: { tint: [255, 175, 150] },
  ws_midnight: { tint: [130, 140, 190] },
  ws_frost: { tint: [170, 225, 255] },
  ws_bubblegum: { tint: [255, 150, 210] },
  ws_lava: { tint: [255, 110, 60], shine: true },
  ws_royal: { tint: [190, 120, 255], shine: true },
  ws_golden: { tint: [255, 214, 110], shine: true },
};

export interface WeaponDef {
  id: WeaponId;
  displayName: string;
  /** What it is, in shooter terms (shown on the loadout screen). */
  /** What it's good at, in plain farm words (the lobby caption; real gun names clashed, playtest #2). */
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
  /** Spread from the hip, for a weapon whose `spread` is for aiming down its scope (the railgun). */
  hipSpread?: number;
  /** Hitscan reach in studs. */
  range?: number;
  /** Pellets per shot; `once` counts a target hit by several pellets only once. */
  pellets?: number;
  once?: boolean;
  /** Head hits do this many times the damage: precise weapons only, never sprays or splash (AAA audit 2.1). */
  crit?: number;
  /** Damage over distance: full up to the first (studs), down to the share in the third by the second (2.5). */
  falloff?: readonly [number, number, number];
  /** Degrees the view climbs with each shot, for sprayed weapons (2.20; shared/recoil.ts). */
  climb?: number;
  /** A hitscan shot that carries on through animals. */
  pierce?: boolean;
  /** Share of speed kept on each bounce; the shot bursts when its lifetime runs out or it hits an animal. */
  bounce?: number;
  /** Turn rate (degrees/s) towards the animal locked at launch, and the lock's reach and cone (half angle). */
  homing?: number;
  /** Seconds a homing shot keeps steering; after that it flies straight, so a dodge shakes it. */
  homingTime?: number;
  lockRange?: number;
  lockCone?: number;
  /** Shots per pull of the trigger, and seconds between them. */
  burst?: number;
  burstGap?: number;
  /** Seconds of holding the trigger before it fires. */
  spinUp?: number;
  /** Health given to a teammate per hit. */
  heal?: number;
  /** Health a shot gives a hurt teammate it reaches, where an enemy would be hurt by it. */
  mends?: number;
  /** A heal fired as a flare: it bursts and finds the hurt within this many studs, rather than having to hit them. */
  healBurst?: number;
  /** Never reloaded: filled by what the hero does with their other weapon (shared/charge.ts). */
  charge?: boolean;
  /**
   * How hard a shot kicks: the first-person weapon's shove and climb, the body's recoil and the
   * camera's shake. About 0.25 for a sprayer's tick, 1 for a launcher, 3 and up for the railgun.
   */
  kick: number;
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
    role: 'All-rounder, splash',
    description: 'Splatting eggs: the all-rounder. Shoot your feet to egg-jump.',
    damageType: 'explosive',
    // Combat audit 3.01-3.02: 45 direct and an 11-stud splash knocked out another Eggbert with one
    // egg (98 against 85) and took most heroes in 0.75 s with little aim. Now 70 for a direct hit
    // (81 on Eggbert), a tighter splash, and a touch slower.
    fireInterval: 0.8,
    magazine: 6,
    reloadSeconds: 1.8,
    projectileSpeed: 190,
    gravityScale: 0.35,
    lifetime: 4,
    directDamage: 30,
    splashDamage: 40,
    splashRadius: 9.5,
    knockback: 95,
    kick: 1.1,
  },
  CornPopper: {
    ...base,
    id: 'CornPopper',
    displayName: 'Corn Popper',
    role: 'Fast spray',
    description: 'A steady spray of popcorn. Hold the trigger and sweep it over them.',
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
    kick: 0.22,
    // Combat audit 3.17, 3.21: some recoil to hold down, and less bite across the whole map.
    climb: 0.08,
    falloff: [70, 220, 0.6],
  },
  Thresher: {
    ...base,
    id: 'Thresher',
    displayName: 'Thresher',
    role: 'Spins up, then shreds',
    description: 'Spins up, then shreds. Keep the trigger held to keep it spinning.',
    damageType: 'bullet',
    mode: 'hitscan',
    auto: true,
    fireInterval: 0.07,
    magazine: 100,
    reloadSeconds: 3.2,
    range: 500,
    // 8 until the weapon balance pass (Dec 2026): 114 damage a second once spun, well past the
    // Corn Popper's 78 (the one John called just right). Now about 93, for the spin-up's wait.
    directDamage: 6.5,
    knockback: 4,
    spread: 3.5,
    // 0.6 until combat audit 3.10: Big Moo's main weapon also lost a sixth of its rate to the
    // frame clock, now fixed (phase 2).
    spinUp: 0.5,
    kick: 0.2,
    falloff: [80, 240, 0.5],
    climb: 0.15,
  },
  PeaRailgun: {
    ...base,
    id: 'PeaRailgun',
    displayName: 'Pea Railgun',
    role: 'One shot, one knockout',
    description: 'One supercharged pea, then a reload. Knocks out anyone but Big Moo in one hit, and goes straight through everyone in a line.',
    damageType: 'energy',
    mode: 'hitscan',
    // A sniper's rhythm (John, Dec 2026): one shot, a heavy kick, a reload, then the next. 130
    // takes a chicken (85) or a pig (115, x1.15 energy) in one; a cow (170) needs two.
    fireInterval: 0.4,
    magazine: 1,
    reloadSeconds: 2.1,
    range: 1500,
    directDamage: 130,
    knockback: 70,
    // Combat audit 3.05: perfect from the hip made the scope pointless. Scoped it's still exact.
    hipSpread: 3.5,
    pierce: true,
    kick: 3.6,
    crit: 1.5,
  },
  TurnipSeeker: {
    ...base,
    id: 'TurnipSeeker',
    displayName: 'Turnip Pistol',
    role: 'Chases its target',
    description: 'A little pistol of turnips. Fire near an enemy to lock on, and the turnip chases them down.',
    damageType: 'explosive',
    // Reworked in the weapon balance pass (Dec 2026): fun, but it did the aiming for you, and a
    // turnip that follows you round corners for four seconds frustrates whoever it's chasing.
    // Now it steers for its first 1.1 seconds only and then flies straight, so a sidestep or a
    // jet hop at the right moment beats it; the lock needs a tighter aim and a shorter reach;
    // and it hits a little softer (three hits for most animals), in return for its help.
    // A pistol since the hero kits (Dec 2026): the healer's sidearm, so it fires quicker and
    // lighter than the old launcher (1.4 s, 20 + 30 splash, 3 a load), and reaches less far.
    fireInterval: 0.8,
    magazine: 4,
    reloadSeconds: 1.8,
    projectileSpeed: 100,
    lifetime: 3,
    // 15 + 20 until combat audit 3.13: four to six hits, too little for Doc Maple to defend herself.
    directDamage: 20,
    splashDamage: 22,
    splashRadius: 6,
    knockback: 40,
    homing: 85,
    homingTime: 1.1,
    lockRange: 160,
    lockCone: 8,
    kick: 0.8,
  },
  PumpkinLobber: {
    ...base,
    id: 'PumpkinLobber',
    displayName: 'Pumpkin Pistol',
    role: 'Bouncing bursts',
    description: 'Little bouncing pumpkins that burst after a moment, or as soon as they touch someone.',
    damageType: 'explosive',
    // A pistol since the hero kits (Dec 2026): Hamhock's sidearm, so smaller shells than the
    // old lobber (65 splash over 16 studs, 5 a load).
    fireInterval: 0.65,
    magazine: 4,
    reloadSeconds: 1.8,
    projectileSpeed: 125,
    gravityScale: 0.8,
    lifetime: 1.6,
    // A pumpkin to the face counts for something (combat audit 3.15).
    directDamage: 10,
    splashDamage: 40,
    splashRadius: 11,
    knockback: 70,
    bounce: 0.5,
    kick: 0.9,
  },
  BigThump: {
    ...base,
    id: 'BigThump',
    displayName: 'Churn Pistol',
    role: 'One big splash',
    description: 'Lobs a little milk churn: one big splash, then a reload.',
    damageType: 'explosive',
    // A pistol since the hero kits (Dec 2026): Big Moo's sidearm. One churn a load, and a blast
    // about two-thirds of the old Big Thump's (50 + 90 over 25 studs, 3 a load).
    fireInterval: 0.5,
    magazine: 1,
    reloadSeconds: 1.9, // was 2.4: Big Moo against Big Moo took 8.7 s to a knockout (combat audit 12.04)
    projectileSpeed: 150,
    gravityScale: 0.8,
    lifetime: 4,
    // 35 + 65 over 17 studs until combat audit 3.07: a direct churn (100) one-shot Eggbert and
    // Violet, from a sidearm. Now 70 for a direct hit, over 14 studs.
    directDamage: 15,
    splashDamage: 55,
    splashRadius: 14,
    knockback: 130,
    kick: 2,
  },
  ChiliSizzler: {
    ...base,
    id: 'ChiliSizzler',
    displayName: 'Chili Sizzler',
    role: 'Three-shot bursts',
    description: 'Three fiery bolts with every pull of the trigger.',
    damageType: 'energy',
    fireInterval: 0.55,
    magazine: 30,
    reloadSeconds: 1.9,
    projectileSpeed: 420,
    lifetime: 1.2,
    // 16 until combat audit 3.16: a sidearm out-damaging most mains. Still two bursts for Eggbert.
    directDamage: 15,
    knockback: 8,
    spread: 0.6,
    burst: 3,
    burstGap: 0.08,
    kick: 0.5,
    crit: 1.5,
    falloff: [90, 240, 0.6],
  },
  SunflowerPip: {
    ...base,
    id: 'SunflowerPip',
    displayName: 'Sunflower Pip',
    role: 'Quick and accurate',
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
    kick: 0.6,
    crit: 1.5,
    falloff: [110, 300, 0.6],
  },
  BeeZapper: {
    ...base,
    id: 'BeeZapper',
    displayName: 'Bee Zapper',
    role: 'Close-range knockback',
    description: 'A close-range zap that throws enemies clean across the yard.',
    damageType: 'energy',
    mode: 'hitscan',
    fireInterval: 0.9,
    magazine: 6,
    reloadSeconds: 2,
    // 22 and 35 until launch phase 5 (item 45): too short to be worth taking.
    range: 30,
    directDamage: 40,
    // 130 until combat audit 3.11: each zap threw the target clean out of the zapper's reach.
    knockback: 90,
    spread: 22,
    pellets: 7,
    once: true,
    kick: 1.5,
    falloff: [14, 30, 0.6],
  },
  PatchCan: {
    ...base,
    id: 'PatchCan',
    displayName: 'Patch Can',
    role: 'Heals teammates',
    description: 'Waters teammates back to health. Stings enemies a little.',
    damageType: 'energy',
    mode: 'beam',
    auto: true,
    fireInterval: 0.1,
    magazine: 80,
    reloadSeconds: 2,
    range: 34,
    directDamage: 2,
    // 3 (30 a second) until combat audit 3.14: on top of recovering by themselves, too much to beat.
    heal: 2.5,
    kick: 0,
  },
  Haybaler: {
    ...base,
    id: 'Haybaler',
    displayName: 'Haybaler',
    role: 'Close-range blast',
    description: 'A blast of hay pellets. Brutal up close; they spread apart with distance.',
    damageType: 'bullet',
    mode: 'hitscan',
    fireInterval: 0.85,
    magazine: 6,
    reloadSeconds: 2.4,
    range: 120,
    // 9 until combat audit 3.08: two blasts took anyone, Big Moo included. Now three for Big Moo.
    directDamage: 8,
    knockback: 35,
    spread: 8,
    pellets: 9,
    kick: 2,
    falloff: [25, 90, 0.4],
  },
  // Celeste's pair. One bolt at a time, a tranquilizer for enemies and medicine for teammates
  // (shared/charge.ts). About 38 damage a second, under half a sprayer's: she is worth having for the healing.
  StarCrossbow: {
    ...base,
    id: 'StarCrossbow',
    displayName: 'Star Crossbow',
    role: 'Tranquilizes enemies, heals teammates',
    description: 'One bolt at a time. It makes an enemy drowsy, or heals the hurt teammate it hits. Each kind of hit makes the next of the other kind stronger.',
    damageType: 'energy',
    fireInterval: 0.1,
    magazine: 1,
    reloadSeconds: 0.9,
    projectileSpeed: 300,
    lifetime: 1,
    directDamage: 36,
    mends: 22,
    knockback: 10,
    spread: 0.2,
    kick: 1,
  },
  DawnFlare: {
    ...base,
    id: 'DawnFlare',
    displayName: 'Dawn Flare',
    role: 'A flare that heals teammates near it',
    description: 'A break-open flare pistol, loaded one shell at a time. The flare bursts into light that heals up to three hurt teammates. Bolts that land load it.',
    damageType: 'energy',
    mode: 'hitscan',
    fireInterval: 1.2,
    magazine: 3,
    reloadSeconds: 0,
    range: 45,
    heal: 30,
    healBurst: 14,
    projectileSpeed: 130,
    kick: 1.2,
    charge: true,
  },
};

/**
 * The close-range bonk every animal has (AAA audit 2.16). Not one of the weapons to carry, so it isn't in
 * WEAPON_IDS, but it's credited like one: by its own id, 'Melee'.
 */
export const MELEE: WeaponDef = {
  ...base,
  id: 'Melee' as WeaponId,
  displayName: 'Bonk',
  role: 'Close-range bonk',
  description: 'A quick bonk with whatever is in hand.',
  damageType: 'bullet',
  mode: 'hitscan',
  fireInterval: 0.8,
  magazine: 1,
  reloadSeconds: 0,
  kick: 0,
  range: 8,
  directDamage: 30,
  knockback: 45,
};
/** How far off the aim (degrees) a bonk still lands. 50 until combat audit 3.27. */
export const MELEE_CONE = 35;

/** Spread is this much wider while jetting (combat audit 3.18): flying is for moving, not sniping. */
/** Aimed fire: spread times this, for weapons without a scope. */
export const AIM_SPREAD = 0.6;
export const JET_SPREAD = 1.6;

/** A weapon's spread now: from the hip or scoped, on foot or jetting. */
export function spreadFor(def: WeaponDef, scoped: boolean, jetting: boolean, aimed = false): number {
  const base = def.hipSpread !== undefined && !scoped ? def.hipSpread : def.spread;
  // Aiming tightens the rest by two fifths (a quarter was hidden by the zoom), paid for with the narrower view (combat audit 4.03).
  const steady = aimed && def.hipSpread === undefined ? AIM_SPREAD : 1;
  return base * steady * (jetting ? JET_SPREAD : 1);
}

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
  // A one-shot weapon reloads after every shot, so its real pace is shot plus reload.
  const cycle = def.magazine === 1 ? def.fireInterval + def.reloadSeconds : def.fireInterval;
  const rate = math.floor((1 / cycle) * 10 + 0.5) / 10;
  // How far it reaches: a hitscan's range, or how far a shot flies before it pops.
  const reach = def.mode === 'projectile' ? def.projectileSpeed * def.lifetime : (def.range ?? 0);
  const range = reach < 60 ? 'Close' : reach < 250 ? 'Mid' : 'Long';
  return { damage, rate, range, magazine: def.magazine, reload: def.reloadSeconds };
}

const RANGE_WORD = { Close: 'CLOSE', Mid: 'MID', Long: 'LONG' } as const;

export function weaponStatsLine(def: WeaponDef): string {
  const s = weaponStats(def);
  if (def.charge)
    return `HEALS ${def.heal ?? 0}  ·  ${RANGE_WORD[s.range]} RANGE  ·  ${s.magazine} FLARES  ·  LOADED BY BOLT HITS`;
  if (def.mends !== undefined) return `DAMAGE ${s.damage}  ·  HEALS ${def.mends}  ·  ${RANGE_WORD[s.range]} RANGE  ·  ONE BOLT  ·  RELOAD ${s.reload}s`;
  if (def.heal !== undefined) return `HEALS ${def.heal * (def.pellets ?? 1)} A HIT  ·  ${RANGE_WORD[s.range]} RANGE  ·  ${s.rate} A SECOND  ·  ${s.magazine} A LOAD`;
  return `DAMAGE ${s.damage}  ·  ${RANGE_WORD[s.range]} RANGE  ·  ${s.rate} A SECOND  ·  ${s.magazine} A LOAD  ·  RELOAD ${s.reload}s`;
}
