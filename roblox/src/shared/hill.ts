import { Rng } from './rng';

/**
 * King of the Haystack. One haystack is live at a time and moves to another every
 * `HILL_ROTATE_SECONDS`. A team scores a point per second while it alone holds the hill;
 * contested or empty, nobody scores. The next hill is never the current one, and it is picked a
 * move ahead (`next`) so players can be shown where it goes before it gets there.
 */
export const HILL_ROTATE_SECONDS = 60;
export const HILL_RADIUS = 22;
/** Points per second for sole occupancy. */
export const HILL_RATE = 1;

export interface HillState {
  /** Index into the map's hill sites. */
  active: number;
  /** Where it moves next. */
  next: number;
  rotateIn: number;
  /** Team holding the hill alone, -1 when empty, -2 when contested. */
  holder: number;
  /** Fractional points carried between ticks. */
  carry: number;
}

export const HILL_EMPTY = -1;
export const HILL_CONTESTED = -2;

function other(rng: Rng, sites: number, current: number): number {
  if (sites <= 1) return current;
  const pick = rng.int(0, sites - 2);
  return pick >= current ? pick + 1 : pick;
}

export function startHill(rng: Rng, sites: number): HillState {
  const active = rng.int(0, sites - 1);
  return {
    active,
    next: other(rng, sites, active),
    rotateIn: HILL_ROTATE_SECONDS,
    holder: HILL_EMPTY,
    carry: 0,
  };
}

/** Who holds the hill, given the teams of the living animals standing on it. */
export function hillHolder(teamsOnHill: number[]): number {
  if (teamsOnHill.size() === 0) return HILL_EMPTY;
  const first = teamsOnHill[0];
  for (const t of teamsOnHill) if (t !== first) return HILL_CONTESTED;
  return first;
}

export interface HillStep {
  state: HillState;
  /** Whole points to award `state.holder` this tick. */
  points: number;
  moved: boolean;
}

export function stepHill(
  s: HillState,
  rng: Rng,
  sites: number,
  teamsOnHill: number[],
  dt: number,
): HillStep {
  const holder = hillHolder(teamsOnHill);
  let carry =
    holder >= 0 && holder === s.holder
      ? s.carry + dt * HILL_RATE
      : holder >= 0
        ? dt * HILL_RATE
        : 0;
  const points = math.floor(carry);
  carry -= points;
  let active = s.active;
  let upcoming = s.next;
  let rotateIn = s.rotateIn - dt;
  let moved = false;
  if (rotateIn <= 0) {
    active = upcoming;
    upcoming = other(rng, sites, active);
    rotateIn += HILL_ROTATE_SECONDS;
    moved = true;
    carry = 0;
  }
  return { state: { active, next: upcoming, rotateIn, holder, carry }, points, moved };
}

export function onHill(cx: number, cz: number, x: number, z: number): boolean {
  const dx = x - cx;
  const dz = z - cz;
  return dx * dx + dz * dz <= HILL_RADIUS * HILL_RADIUS;
}
