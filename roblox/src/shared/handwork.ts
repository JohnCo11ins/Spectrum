import type { AnimalId } from './animals';
import type { WeaponArtId, WeaponId } from './weapons';

/**
 * Hand work: keyframed moves of the weapon and the support (left) hand, played by the rig on top
 * of its two-handed hold (shared/rig.ts holdPose). Reloads are one per weapon model, each built
 * around what the model has to work (the Egg Launcher's basket, the Thresher's crank, the
 * Pumpkin Lobber's break-open breech); idle inspects and the end-of-reload flourishes are one per
 * animal, so the three heroes handle their weapons in their own way.
 *
 * Everything here is plain numbers so the tests can load it outside Roblox.
 *
 * Units and axes:
 * - `gun`: the weapon's offset from its normal hold, [x, y, z, pitch, yaw, roll]. Position is in
 *   arm lengths of the holder in chest space (x toward the holder's right, y up, z back);
 *   pitch lifts the muzzle, yaw swings it toward the holder's left, roll tips the top of the
 *   weapon in toward the holder's face. It turns about the right hand on the grip.
 * - `hand`: where the support hand goes. 'S' is its usual hold; [x, y, z] is a point on the
 *   weapon in the model's own space as fractions of its length (+z toward the muzzle, y up,
 *   +x the holder's left); a BodySpot is a place on the animal (ammo pouch, jetpack).
 * - `ammo`: from this key on, a round of ammunition shows in the support hand (true) or not.
 * - `look`: how far the head turns to watch the weapon, 0 to 1.
 * - `hold`: stop dead on this key (no easing through it): a slap, a snap shut.
 * Keys run from 0 to 1 through the move. The first and last are the plain hold.
 */
export type BodySpot = 'belt' | 'back' | 'chest';

export interface HandKey {
  t: number;
  gun?: readonly [number, number, number, number, number, number];
  hand?: 'S' | readonly [number, number, number] | BodySpot;
  ammo?: boolean;
  look?: number;
  hold?: boolean;
}

/** Body spots in arm lengths, chest space (x toward the holder's right, z back from the chest front). */
export const BODY_SPOTS: Record<BodySpot, readonly [number, number, number]> = {
  // A pouch on the left hip.
  belt: [-0.5, -0.95, 0.2],
  // Over the left shoulder, to the jetpack.
  back: [-0.55, 0.1, 0.55],
  // In front of the chest, a little left.
  chest: [-0.25, -0.45, -0.05],
};

export type AmmoKind = 'egg' | 'cob' | 'grain' | 'peapod' | 'turnip' | 'pumpkin' | 'hay' | 'milk' | 'chili' | 'seed' | 'cell' | 'water';

/** What each weapon loads (drawn in the support hand during the reload, client/held.ts). */
export const AMMO: Record<WeaponId, AmmoKind> = {
  EggLauncher: 'egg',
  CornPopper: 'cob',
  Thresher: 'grain',
  PeaRailgun: 'peapod',
  TurnipSeeker: 'turnip',
  PumpkinLobber: 'pumpkin',
  BigThump: 'milk',
  ChiliSizzler: 'chili',
  SunflowerPip: 'seed',
  BeeZapper: 'cell',
  PatchCan: 'water',
  Haybaler: 'hay',
};

const Z6 = [0, 0, 0, 0, 0, 0] as const;

/** Reloads, by weapon model. */
export const RELOADS: Record<WeaponArtId, readonly HandKey[]> = {
  // Egg Launcher: tip the basket in, two eggs from the pouch dropped in one at a time, a pat.
  Ringer: [
    { t: 0 },
    { t: 0.12, gun: [0.04, 0.1, 0, 0.18, 0.3, 0.55], hand: 'S', look: 0.7 },
    { t: 0.27, gun: [0.04, 0.08, 0, 0.14, 0.3, 0.6], hand: 'belt', ammo: true },
    { t: 0.42, gun: [0.04, 0.11, 0, 0.18, 0.3, 0.55], hand: [0, 0.55, 0] },
    { t: 0.48, hand: [0, 0.44, 0], ammo: false },
    { t: 0.6, hand: 'belt', ammo: true },
    { t: 0.74, gun: [0.04, 0.11, 0, 0.18, 0.3, 0.55], hand: [0, 0.55, -0.05] },
    { t: 0.8, hand: [0, 0.44, -0.05], ammo: false },
    { t: 0.87, gun: [0.02, 0.06, 0, 0.1, 0.15, 0.25], hand: [0, 0.48, 0], look: 0.4 },
    { t: 0.91, gun: [0.02, 0.04, 0, 0.08, 0.15, 0.25], hand: [0, 0.42, 0], hold: true },
    { t: 1 },
  ],
  // Corn Popper: knock the spent cob out of the front, a fresh one from the jetpack slid down the
  // barrel, then a yank on the cage handle.
  Buzzline: [
    { t: 0 },
    { t: 0.1, gun: [0, 0.05, 0, 0.35, 0.1, 0.3], hand: 'S', look: 0.5 },
    { t: 0.18, gun: [0, 0.02, 0, 0.25, 0.1, 0.35], hand: [0, 0.22, 0.32] },
    { t: 0.24, gun: [0, 0.05, 0, 0.35, 0.1, 0.3], hand: [0.05, 0.3, 0.55] },
    { t: 0.42, gun: [0, 0.03, 0, 0.3, 0.1, 0.35], hand: 'back', ammo: true },
    { t: 0.58, gun: [0, 0.06, 0, 0.45, 0.15, 0.3], hand: [0, 0.2, 0.55] },
    { t: 0.66, hand: [0, 0.16, 0.3], ammo: false, hold: true },
    { t: 0.76, gun: [0, 0.02, 0, 0.15, 0.1, 0.15], hand: [0, 0.29, -0.08] },
    { t: 0.83, gun: [0, -0.02, 0.03, 0.08, 0.05, 0.1], hand: [0, 0.29, -0.22], hold: true },
    { t: 0.9, gun: [0, 0, 0, 0.04, 0, 0.05], hand: 'S', look: 0.2 },
    { t: 1 },
  ],
  // Thresher: a handful of grain into the hopper, then three turns of the crank.
  Grinder: [
    { t: 0 },
    { t: 0.12, gun: [0, 0.02, 0, 0.1, 0.25, 0.45], hand: 'belt', ammo: true, look: 0.6 },
    { t: 0.28, gun: [0, 0.05, 0, 0.12, 0.25, 0.4], hand: [0, 0.3, -0.05] },
    { t: 0.34, hand: [0, 0.24, -0.05], ammo: false },
    { t: 0.42, gun: [0, 0.03, 0, 0.08, 0.2, 0.35], hand: [0.2, 0.13, -0.12] },
    { t: 0.5, hand: [0.2, 0.05, -0.04] },
    { t: 0.57, hand: [0.2, -0.03, -0.12] },
    { t: 0.64, hand: [0.2, 0.05, -0.2] },
    { t: 0.71, hand: [0.2, 0.13, -0.12] },
    { t: 0.77, hand: [0.2, 0.05, -0.04] },
    { t: 0.83, hand: [0.2, -0.03, -0.12] },
    { t: 0.88, hand: [0.2, 0.05, -0.2] },
    { t: 0.92, gun: [0, 0.01, 0, 0.03, 0.05, 0.1], hand: 'S', look: 0.2 },
    { t: 1 },
  ],
  // Pea Railgun: bolt back, a fresh pod pressed into the rail, bolt home.
  Longshot: [
    { t: 0 },
    { t: 0.1, gun: [0, 0.04, 0, 0.15, 0.2, 0.4], hand: [-0.06, 0.06, -0.12], look: 0.6 },
    { t: 0.18, gun: [0, 0.03, 0.03, 0.12, 0.2, 0.42], hand: [-0.06, 0.06, -0.26], hold: true },
    { t: 0.36, gun: [0, 0.04, 0, 0.14, 0.2, 0.45], hand: 'belt', ammo: true },
    { t: 0.52, gun: [0, 0.06, 0, 0.16, 0.2, 0.42], hand: [0, 0.12, 0.12] },
    { t: 0.6, hand: [0, 0.05, 0.12], ammo: false, hold: true },
    { t: 0.7, gun: [0, 0.04, 0, 0.12, 0.2, 0.4], hand: [-0.06, 0.06, -0.26] },
    { t: 0.78, gun: [0, 0.03, -0.02, 0.1, 0.15, 0.35], hand: [-0.06, 0.06, -0.1], hold: true },
    { t: 0.88, gun: [0, 0.01, 0, 0.04, 0.05, 0.1], hand: 'S', look: 0.2 },
    { t: 1 },
  ],
  // Turnip Seeker: muzzle up, a turnip from the jetpack rammed into the front, a shove to seat it.
  Seeker: [
    { t: 0 },
    { t: 0.14, gun: [0.05, 0.15, 0.1, 0.65, 0.35, 0.2], hand: 'S', look: 0.5 },
    { t: 0.32, gun: [0.05, 0.15, 0.1, 0.7, 0.35, 0.2], hand: 'back', ammo: true },
    { t: 0.5, gun: [0.05, 0.18, 0.1, 0.75, 0.4, 0.2], hand: [0, 0.1, 0.7] },
    { t: 0.6, gun: [0.05, 0.13, 0.12, 0.7, 0.4, 0.2], hand: [0, 0.05, 0.48], ammo: false, hold: true },
    { t: 0.68, gun: [0.05, 0.15, 0.1, 0.7, 0.4, 0.2], hand: [0, 0.08, 0.56] },
    { t: 0.74, gun: [0.05, 0.12, 0.12, 0.68, 0.4, 0.2], hand: [0, 0.04, 0.47], hold: true },
    { t: 0.86, gun: [0, 0.03, 0, 0.12, 0.1, 0.05], hand: 'S', look: 0.2 },
    { t: 1 },
  ],
  // Pumpkin Lobber (and the Haybaler): break it open, a fresh round into the breech, snap it shut.
  Bouncer: [
    { t: 0 },
    { t: 0.1, gun: [0, 0.02, 0, -0.1, 0.2, 0.25], hand: [0, 0.14, 0.2], look: 0.5 },
    { t: 0.2, gun: [0, -0.04, 0, -0.65, 0.25, 0.3], hand: [0, 0.1, 0.3], hold: true },
    { t: 0.38, gun: [0, -0.03, 0, -0.6, 0.25, 0.3], hand: 'belt', ammo: true },
    { t: 0.55, gun: [0, -0.02, 0, -0.6, 0.25, 0.32], hand: [0, 0.22, 0.05] },
    { t: 0.63, hand: [0, 0.14, 0.08], ammo: false },
    { t: 0.72, gun: [0, -0.03, 0, -0.62, 0.25, 0.3], hand: [0, 0.08, 0.3] },
    { t: 0.79, gun: [0, 0.04, 0, 0.12, 0.15, 0.15], hand: [0, 0.1, 0.3], hold: true },
    { t: 0.88, gun: [0, 0.01, 0, 0.02, 0.05, 0.05], hand: 'S', look: 0.2 },
    { t: 1 },
  ],
  // Big Thump: heave the churn up, lift the lid, a bottle of milk glugged in, lid banged shut.
  BigThump: [
    { t: 0 },
    { t: 0.14, gun: [0, -0.06, 0, -0.3, 0.3, 0.35], hand: [0, 0.36, -0.12], look: 0.5 },
    { t: 0.22, hand: [0.05, 0.5, -0.22] },
    { t: 0.38, gun: [0, -0.08, 0, -0.32, 0.3, 0.38], hand: 'belt', ammo: true },
    { t: 0.5, gun: [0, -0.05, 0, -0.28, 0.3, 0.38], hand: [0, 0.6, -0.12] },
    { t: 0.56, gun: [0, -0.07, 0, -0.3, 0.3, 0.4], hand: [0.02, 0.58, -0.1] },
    { t: 0.62, gun: [0, -0.05, 0, -0.28, 0.3, 0.38], hand: [-0.02, 0.6, -0.14] },
    { t: 0.68, gun: [0, -0.07, 0, -0.3, 0.3, 0.4], hand: [0.02, 0.58, -0.1], ammo: false },
    { t: 0.76, gun: [0, -0.06, 0, -0.28, 0.3, 0.38], hand: [0.05, 0.5, -0.22] },
    { t: 0.82, gun: [0, -0.1, 0, -0.26, 0.25, 0.35], hand: [0, 0.36, -0.14], hold: true },
    { t: 0.9, gun: [0, 0.04, 0, 0.06, 0.05, 0.05], hand: 'S', look: 0.2 },
    { t: 1 },
  ],
  // Chili Sizzler: a fresh chili stuffed in behind the stem, then a good shake to get it going.
  Sizzler: [
    { t: 0 },
    { t: 0.12, gun: [0.05, 0.08, 0, 0.35, 0.3, 0.45], hand: 'S', look: 0.6 },
    { t: 0.3, gun: [0.05, 0.06, 0, 0.3, 0.3, 0.5], hand: 'belt', ammo: true },
    { t: 0.46, gun: [0.05, 0.1, 0, 0.4, 0.3, 0.45], hand: [0, 0.4, -0.35] },
    { t: 0.54, hand: [0, 0.3, -0.3], ammo: false, hold: true },
    { t: 0.62, gun: [0.04, 0.06, 0, 0.2, 0.1, 0.2], hand: 'S' },
    { t: 0.67, gun: [0.04, 0.1, 0, 0.3, 0.1, -0.15] },
    { t: 0.72, gun: [0.04, 0.04, 0, 0.12, 0.1, 0.3] },
    { t: 0.77, gun: [0.04, 0.1, 0, 0.3, 0.1, -0.15] },
    { t: 0.82, gun: [0.04, 0.04, 0, 0.12, 0.1, 0.3] },
    { t: 0.9, gun: [0.01, 0.02, 0, 0.04, 0.02, 0.05], look: 0.2 },
    { t: 1 },
  ],
  // Sunflower Pip: a seed thumbed into the head, then a flick of the wrist to spin it up.
  Pip: [
    { t: 0 },
    { t: 0.16, gun: [0.03, 0.08, 0, 0.3, 0.3, 0.5], hand: 'chest', ammo: true, look: 0.6 },
    { t: 0.36, gun: [0.03, 0.1, 0, 0.3, 0.3, 0.5], hand: [0, 0.33, -0.05] },
    { t: 0.44, hand: [0, 0.27, -0.05], ammo: false, hold: true },
    { t: 0.56, gun: [0.03, 0.08, 0, 0.25, 0.2, 0.3], hand: 'S' },
    { t: 0.66, gun: [0.03, 0.14, 0, 0.55, 0.1, -0.2], look: 0.3 },
    { t: 0.74, gun: [0.01, 0.02, 0, -0.05, 0, 0.05], hold: true },
    { t: 1 },
  ],
  // Bee Zapper: the flat cell drops out of the grip, a fresh one slapped in from the pouch.
  Zapper: [
    { t: 0 },
    { t: 0.12, gun: [0.03, 0.1, 0, 0.3, 0.3, 0.6], hand: [0, -0.3, -0.33], look: 0.6 },
    { t: 0.2, gun: [0.03, 0.14, 0, 0.35, 0.3, 0.62], hand: [0, -0.45, -0.36] },
    { t: 0.38, gun: [0.03, 0.1, 0, 0.3, 0.3, 0.6], hand: 'belt', ammo: true },
    { t: 0.56, gun: [0.03, 0.12, 0, 0.32, 0.3, 0.6], hand: [0, -0.5, -0.34] },
    { t: 0.64, gun: [0.03, 0.16, 0, 0.36, 0.3, 0.6], hand: [0, -0.37, -0.33], ammo: false, hold: true },
    { t: 0.74, gun: [0.02, 0.06, 0, 0.15, 0.15, 0.3], hand: 'S' },
    { t: 0.8, gun: [0.02, 0.08, 0, -0.05, 0.1, 0.05], hold: true },
    { t: 1 },
  ],
  // Patch Can: pump the plunger on top, four strokes.
  PatchBeam: [
    { t: 0 },
    { t: 0.14, gun: [0, 0, 0, 0.05, 0.25, 0.35], hand: [0, 0.4, -0.15], look: 0.5 },
    { t: 0.26, gun: [0, -0.02, 0, 0.03, 0.25, 0.35], hand: [0, 0.3, -0.15] },
    { t: 0.37, gun: [0, 0, 0, 0.05, 0.25, 0.35], hand: [0, 0.42, -0.15] },
    { t: 0.48, gun: [0, -0.02, 0, 0.03, 0.25, 0.35], hand: [0, 0.3, -0.15] },
    { t: 0.59, gun: [0, 0, 0, 0.05, 0.25, 0.35], hand: [0, 0.42, -0.15] },
    { t: 0.7, gun: [0, -0.02, 0, 0.03, 0.25, 0.35], hand: [0, 0.3, -0.15] },
    { t: 0.8, gun: [0, 0, 0, 0.05, 0.25, 0.35], hand: [0, 0.42, -0.15] },
    { t: 0.86, gun: [0, -0.03, 0, 0.02, 0.25, 0.35], hand: [0, 0.3, -0.15], hold: true },
    { t: 0.93, gun: [0, 0.01, 0, 0.02, 0.05, 0.05], hand: 'S', look: 0.2 },
    { t: 1 },
  ],
};

/**
 * Each hero's flourish once the reload is done, played over the end of it when it's long enough:
 * the chicken cocks it with a twitchy double check, the pig lifts the muzzle up by its snout for
 * a smug look, the cow heaves it up and lets it settle.
 */
export const FLOURISH: Record<AnimalId, readonly HandKey[]> = {
  Chicken: [
    { t: 0 },
    { t: 0.22, gun: [0, 0.06, 0, 0.3, 0.15, 0.35], look: 0.8, hold: true },
    { t: 0.42, gun: [0, 0.06, 0, 0.3, 0.15, -0.25], look: 0.8, hold: true },
    { t: 0.62, gun: [0, 0.03, 0, 0.08, 0, 0], look: 0.2 },
    { t: 1 },
  ],
  Pig: [
    { t: 0 },
    { t: 0.35, gun: [0.02, 0.22, 0.1, 0.85, 0.3, 0.1], look: 0.7 },
    { t: 0.68, gun: [0.02, 0.24, 0.1, 0.9, 0.3, 0.1], look: 0.7 },
    { t: 1 },
  ],
  Cow: [
    { t: 0 },
    { t: 0.35, gun: [0, 0.14, 0, 0.25, 0, 0] },
    { t: 0.62, gun: [0, -0.05, 0, -0.08, 0, 0] },
    { t: 1 },
  ],
};

/**
 * Inspects: what each hero does with its weapon after standing around for a while. The chicken
 * turns it over and over, admiring it; the pig gives the barrel a polish; the cow lets it hang
 * low in a relaxed carry.
 */
export const INSPECT: Record<AnimalId, { seconds: number; keys: readonly HandKey[] }> = {
  Chicken: {
    seconds: 2.6,
    keys: [
      { t: 0 },
      { t: 0.2, gun: [-0.08, 0.18, 0.05, 0.3, 0.55, 0.65], hand: 'S', look: 0.9 },
      { t: 0.32, gun: [-0.08, 0.18, 0.05, 0.3, 0.55, 0.65], hold: true },
      { t: 0.5, gun: [-0.06, 0.2, 0.05, 0.25, 0.45, -0.45], look: 0.9 },
      { t: 0.62, gun: [-0.06, 0.2, 0.05, 0.25, 0.45, -0.45], hold: true },
      { t: 0.8, gun: [-0.06, 0.16, 0.05, 0.3, 0.55, 0.5] },
      { t: 1 },
    ],
  },
  Pig: {
    seconds: 3,
    keys: [
      { t: 0 },
      { t: 0.15, gun: [-0.04, 0.14, 0.04, 0.2, 0.4, 0.35], hand: [0, 0.16, 0.05], look: 0.7 },
      { t: 0.27, hand: [0, 0.16, 0.38] },
      { t: 0.39, hand: [0, 0.16, 0.05] },
      { t: 0.51, hand: [0, 0.16, 0.38] },
      { t: 0.63, hand: [0, 0.16, 0.05] },
      { t: 0.7, gun: [-0.02, 0.2, 0.05, 0.7, 0.3, 0.1], hand: 'S', look: 0.7 },
      { t: 0.82, gun: [-0.02, 0.2, 0.05, 0.7, 0.3, 0.1] },
      { t: 1 },
    ],
  },
  Cow: {
    seconds: 3.4,
    keys: [
      { t: 0 },
      { t: 0.25, gun: [-0.02, -0.25, -0.05, -0.65, 0.35, 0.1], hand: 'S', look: 0.3 },
      { t: 0.75, gun: [-0.02, -0.27, -0.05, -0.62, 0.38, 0.12], look: 0.15 },
      { t: 1 },
    ],
  },
};

/**
 * How each hero's hands move on top of every move: the chicken is twitchy and a touch quick and
 * big, the cow slow and heavy. `jitter` is a small fast shake on the weapon while working it.
 */
export const HAND_FEEL: Record<AnimalId, { size: number; jitter: number }> = {
  Chicken: { size: 1.12, jitter: 0.035 },
  Pig: { size: 1, jitter: 0.012 },
  Cow: { size: 0.85, jitter: 0 },
};

/** Shortest reload (seconds) that gets the hero's flourish at its end. */
export const FLOURISH_MIN_SECONDS = 1.6;
/** Share of the reload the flourish takes when there is one. */
export const FLOURISH_SHARE = 0.2;

// ---- evaluation ------------------------------------------------------------------------------

/**
 * One frame of hand work: the weapon's offset (as in HandKey.gun), how much the support hand is
 * on the weapon (1) or at a body spot (0), the point on the weapon and the body spot it goes to,
 * whether ammunition shows in it, and the head turn.
 */
export interface HandFrame {
  gun: [number, number, number, number, number, number];
  on: number;
  hand: [number, number, number];
  body: [number, number, number];
  ammo: boolean;
  look: number;
}

/** A track's keys with every channel filled in, ready to sample. */
export interface HandTrack {
  t: number[];
  /** Per key: gun (6), on, hand (3), body (3), look = 14 numbers. */
  v: number[][];
  hold: boolean[];
  ammo: boolean[];
}

const CHANNELS = 14;

/**
 * Fill in every key: anything a key leaves out carries on from the key before (so a key can move
 * only the hand), except the first and last, which are the plain hold. `support` is the support
 * hand's usual place on this weapon, in fractions of its length.
 */
export function buildTrack(keys: readonly HandKey[], support: readonly [number, number, number]): HandTrack {
  const t: number[] = [];
  const v: number[][] = [];
  const hold: boolean[] = [];
  const ammo: boolean[] = [];
  let gun: readonly number[] = Z6;
  let on = 1;
  let hand: readonly number[] = support;
  let body: readonly number[] = BODY_SPOTS.belt;
  let look = 0;
  let carry = false;
  const last = keys.size() - 1;
  keys.forEach((k, i) => {
    const edge = i === 0 || i === last;
    gun = edge ? Z6 : k.gun ?? gun;
    look = edge ? 0 : k.look ?? look;
    const h = edge ? 'S' : k.hand;
    if (h === 'S') {
      on = 1;
      hand = support;
    } else if (typeIs(h, 'string')) {
      on = 0;
      body = BODY_SPOTS[h as BodySpot];
    } else if (h !== undefined) {
      on = 1;
      hand = h as readonly number[];
    }
    if (edge) carry = false;
    else if (k.ammo !== undefined) carry = k.ammo;
    t.push(k.t);
    v.push([...gun, on, ...hand, ...body, look]);
    hold.push(edge || k.hold === true);
    ammo.push(carry);
  });
  return { t, v, hold, ammo };
}

/**
 * Sample a track at `p` (0 to 1): a smooth curve through the keys (Catmull-Rom, so the weapon and
 * hand keep moving through each key instead of stopping on it), easing to a stop on the first,
 * last and `hold` keys.
 */
export function sampleTrack(track: HandTrack, p: number): HandFrame {
  const { t, v } = track;
  const n = t.size();
  const q = math.clamp(p, 0, 1);
  let i = 0;
  while (i < n - 2 && q > t[i + 1]) i++;
  const t0 = t[i];
  const t1 = t[i + 1];
  const h = math.max(t1 - t0, 1e-6);
  const s = math.clamp((q - t0) / h, 0, 1);
  const s2 = s * s;
  const s3 = s2 * s;
  const h00 = 2 * s3 - 3 * s2 + 1;
  const h10 = s3 - 2 * s2 + s;
  const h01 = -2 * s3 + 3 * s2;
  const h11 = s3 - s2;
  const tangent = (k: number, c: number): number => {
    if (track.hold[k] || k === 0 || k === n - 1) return 0;
    return (v[k + 1][c] - v[k - 1][c]) / math.max(t[k + 1] - t[k - 1], 1e-6);
  };
  const out: number[] = [];
  for (let c = 0; c < CHANNELS; c++) {
    out.push(h00 * v[i][c] + h10 * h * tangent(i, c) + h01 * v[i + 1][c] + h11 * h * tangent(i + 1, c));
  }
  return {
    gun: [out[0], out[1], out[2], out[3], out[4], out[5]],
    on: math.clamp(out[6], 0, 1),
    hand: [out[7], out[8], out[9]],
    body: [out[10], out[11], out[12]],
    ammo: track.ammo[q >= t1 ? i + 1 : i],
    look: math.clamp(out[13], 0, 1),
  };
}
