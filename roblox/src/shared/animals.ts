/**
 * The three animals. Distances are studs, speeds studs per second, accelerations studs per
 * second squared (Roblox gravity is 196.2). Health and damage-taken multipliers match the web
 * game's balance table (balance/armor.csv).
 */
export type AnimalId = 'Chicken' | 'Pig' | 'Cow' | 'Violet' | 'Flint' | 'Celeste';

export const ANIMAL_IDS: readonly AnimalId[] = ['Chicken', 'Pig', 'Cow', 'Violet', 'Flint', 'Celeste'];

export interface AnimalDef {
  id: AnimalId;
  displayName: string;
  role: string;
  health: number;
  /** Walking speed (Humanoid.WalkSpeed). */
  walkSpeed: number;
  /** Relative mass: heavier animals are knocked back less. */
  mass: number;
  /** Jetpack: upward acceleration while thrusting, energy capacity, use and refill per second. */
  jetAccel: number;
  jetEnergy: number;
  jetDrain: number;
  jetRegen: number;
  /**
   * Top speed the jetpack (and steering in the air) can push you to across the ground, studs a
   * second. Faster than this only comes from hills, blasts and falling, and drag wears it off.
   */
  jetCruise: number;
  /** Fastest climb under the jetpack, studs a second: it holds you there instead of rocketing up. */
  jetClimb: number;
  /** Sideways acceleration in the air (steering while jetting or falling). */
  airControl: number;
  /** Friction coefficient while sliding (lower slides faster). */
  slideFriction: number;
  /** Quadratic air drag (higher tops out sooner). */
  drag: number;
  /** Flies on wings: the same energy and rules as a jetpack, but no pack, no flames, and FLY on the buttons. */
  wings?: boolean;
  /** Damage taken multipliers by damage type. */
  takeExplosive: number;
  takeBullet: number;
  takeEnergy: number;
}

export const ANIMALS: Record<AnimalId, AnimalDef> = {
  Chicken: {
    id: 'Chicken',
    displayName: 'Eggbert',
    role: 'Fast flanker: quickest on foot, best jetpack, fragile.',
    // 75 until launch phase 5 (item 44): chickens made up 90 of 219 knockouts in QA.
    health: 85,
    walkSpeed: 22,
    mass: 0.8,
    jetAccel: 238,
    jetEnergy: 100,
    jetDrain: 30,
    jetRegen: 26,
    jetCruise: 95,
    jetClimb: 45,
    airControl: 70,
    slideFriction: 0.03,
    drag: 0.0011,
    takeExplosive: 1.15,
    takeBullet: 1,
    takeEnergy: 1,
  },
  Pig: {
    id: 'Pig',
    displayName: 'Hamhock',
    role: 'All-rounder: balanced speed and toughness, the best slider.',
    health: 115,
    walkSpeed: 19,
    mass: 1,
    jetAccel: 224,
    jetEnergy: 100,
    jetDrain: 34,
    jetRegen: 22,
    jetCruise: 82,
    jetClimb: 40,
    airControl: 55,
    slideFriction: 0.02,
    drag: 0.001,
    takeExplosive: 1,
    takeBullet: 0.9,
    takeEnergy: 1.15,
  },
  Cow: {
    id: 'Cow',
    displayName: 'Big Moo',
    role: 'Tank: slow and heavy, hard to knock back, soaks damage.',
    // 170 until combat audit 3.09: the biggest target, slowest, and 15% extra from bullets.
    health: 185,
    walkSpeed: 16,
    mass: 1.4,
    jetAccel: 214,
    jetEnergy: 100,
    jetDrain: 38,
    jetRegen: 20,
    jetCruise: 70,
    jetClimb: 35,
    airControl: 40,
    slideFriction: 0.025,
    drag: 0.0009,
    takeExplosive: 0.85,
    takeBullet: 1,
    takeEnergy: 1,
  },
  // The first human hero (art/violet): a nimble all-rounder, quicker than Hamhock and tougher
  // than Eggbert, with a strong jetpack and good steering in the air.
  Violet: {
    id: 'Violet',
    displayName: 'Violet',
    role: 'Skirmisher: quick on foot and in the air, steady under fire.',
    health: 100,
    walkSpeed: 20.5,
    mass: 0.95,
    jetAccel: 232,
    jetEnergy: 100,
    jetDrain: 32,
    jetRegen: 24,
    jetCruise: 88,
    jetClimb: 43,
    airControl: 64,
    slideFriction: 0.025,
    drag: 0.00105,
    takeExplosive: 1.05,
    takeBullet: 1,
    takeEnergy: 0.95,
  },
  // The second human hero (art/rival), Violet's rival: a little slower and steadier than her,
  // harder to knock about, with a long slide.
  Flint: {
    id: 'Flint',
    displayName: 'Flint',
    role: 'Duelist: calm and steady, hard to shake, a long smooth slide.',
    health: 110,
    walkSpeed: 19.5,
    mass: 1.08,
    jetAccel: 226,
    jetEnergy: 100,
    jetDrain: 33,
    jetRegen: 23,
    jetCruise: 84,
    jetClimb: 41,
    airControl: 58,
    slideFriction: 0.021,
    drag: 0.001,
    takeExplosive: 0.95,
    takeBullet: 1,
    takeEnergy: 1.1,
  },
  // The healer: middling health and speed, a gentle glide on her own wings, and easy to steer.
  Celeste: {
    id: 'Celeste',
    displayName: 'Celeste',
    role: 'Healer: mends the team in front of her, and charges it by fighting.',
    health: 100,
    walkSpeed: 20,
    mass: 0.9,
    jetAccel: 226,
    jetEnergy: 100,
    jetDrain: 31,
    jetRegen: 24,
    jetCruise: 80,
    jetClimb: 42,
    airControl: 66,
    slideFriction: 0.026,
    drag: 0.00108,
    wings: true,
    takeExplosive: 1.05,
    takeBullet: 1,
    takeEnergy: 0.95,
  },
};
