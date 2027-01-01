/**
 * The roll (Bad Egg): on foot in the city there is no jetpack and no slide, so this is how you get
 * out of trouble. Quick off the mark, slowing to a run, along the ground the way you were moving;
 * low while it lasts, still hittable, and no shooting. Plain numbers, tested in test/roll.test.ts.
 */
export const ROLL_SECONDS = 0.45;
export const ROLL_FAST = 48;
export const ROLL_END = 20;
/** Seconds from one roll to the next. */
export const ROLL_WAIT = 6;
/** What the server forgives, for messages that bunch up. */
export const ROLL_SLACK = 0.35;
/** The egg is heavy: a carrier's roll goes this much of the way. */
export const ROLL_CARRY = 0.55;

/** Hamhock's Mud Rush lasts this much of its usual time in the streets (34 studs, not 68). */
export const STREET_RUSH = 0.5;

/** On the body: server time the last roll began. Every screen shows and plays it from this. */
export const ROLL_AT = 'RollAt';
/** On the body of whoever wears the stink egg. */
export const WEARS_EGG = 'WearsEgg';

/** Speed along the ground `t` seconds into a roll, or nothing once it is over. */
export function rollSpeed(t: number, carrying = false): number | undefined {
  if (t < 0 || t >= ROLL_SECONDS) return undefined;
  const k = t / ROLL_SECONDS;
  // Fast for most of it, easing out at the end.
  return (ROLL_FAST + (ROLL_END - ROLL_FAST) * k * k) * (carrying ? ROLL_CARRY : 1);
}

/** Studs a whole roll covers. */
export function rollReach(carrying = false): number {
  let d = 0;
  const n = 90;
  for (let i = 0; i < n; i++) d += (rollSpeed(((i + 0.5) / n) * ROLL_SECONDS, carrying) ?? 0) * (ROLL_SECONDS / n);
  return d;
}

export function canRoll(now: number, last: number | undefined, slack = 0): boolean {
  return last === undefined || now - last >= ROLL_WAIT - slack;
}
