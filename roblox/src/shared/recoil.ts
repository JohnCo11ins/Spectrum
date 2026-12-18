/**
 * The gentle climb of a sprayed weapon (AAA audit 2.20): each shot lifts the view a set amount, up
 * to a limit, and it settles back once the trigger is let go. The same every time, so it can be
 * learned. What the player pulls down against it isn't given back, so their aim never dips.
 */
export interface Climb {
  /** How far the view is lifted now, and where it is heading, in degrees. */
  at: number;
  goal: number;
  /** Seconds since the last shot. */
  since: number;
}

export const CLIMB_MAX = 2.4;
const SETTLE_AFTER = 0.12;

export function newClimb(): Climb {
  return { at: 0, goal: 0, since: 99 };
}

/** One frame. `kick`: degrees from shots since the last frame; `pulled`: degrees the player aimed down. Returns the change to the view. */
export function climbStep(c: Climb, kick: number, pulled: number, dt: number): number {
  if (kick > 0) c.since = 0;
  else c.since += dt;
  c.goal = math.min(CLIMB_MAX, c.goal + kick);
  const taken = math.min(math.max(pulled, 0), c.at);
  c.at -= taken;
  c.goal = math.max(0, c.goal - taken);
  if (c.since > SETTLE_AFTER) c.goal = c.goal < 0.01 ? 0 : c.goal * math.exp(-7 * dt);
  const was = c.at;
  c.at += (c.goal - c.at) * math.min(1, dt * 18);
  if (c.goal === 0 && c.at < 0.005) c.at = 0;
  return c.at - was;
}
