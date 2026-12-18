import type { DamageType } from 'shared/weapons';

/** The three kinds of damage (AAA audit 2.13): the same colours on numbers and in the knockout feed. */
export const DAMAGE_INK: Record<DamageType, Color3> = {
  bullet: Color3.fromRGB(255, 250, 235),
  explosive: Color3.fromRGB(255, 160, 50),
  energy: Color3.fromRGB(110, 230, 245),
};
/** An assist. */
export const SILVER = Color3.fromRGB(205, 212, 222);
