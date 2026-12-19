/**
 * What a new player sees, and when (AAA audit 12.18 and 12.19): one new thing after each of the first
 * three matches, and a feed sack promised from the start and opened after the first.
 */
export type Opening = 'locker' | 'challenges' | 'season';
export const OPENS_AFTER: Record<Opening, number> = { locker: 1, challenges: 2, season: 3 };

/** Is this part of the menus open to someone with this many finished matches? Not known yet: show it. */
export function isOpen(what: Opening, matches: unknown): boolean {
  return !typeIs(matches, 'number') || matches >= OPENS_AFTER[what];
}

/** What going from one count of matches to another opened. */
export function newlyOpen(from: number, to: number): Opening[] {
  return (['locker', 'challenges', 'season'] as const).filter((w) => from < OPENS_AFTER[w] && to >= OPENS_AFTER[w]);
}

/** Feed sacks for finishing a first match. */
export const FIRST_SACKS = 1;

/** How far through a match is, 0 to 1: by the clock or by the score, whichever is nearer its end. */
export function matchShare(timeLeft: number, limit: number, best: number, goal: number): number {
  const byTime = limit > 0 ? 1 - timeLeft / limit : 0;
  const byScore = goal > 0 ? best / goal : 0;
  return math.clamp(math.max(byTime, byScore), 0, 1);
}
