import type { ModeId } from './modes';

/**
 * First-time players (launch phase 2, Dec 2026): who counts as new, the one-time tips, and
 * which modes are too much for a first match. The coach itself is client/ui/coach.ts.
 */

/**
 * A player in their first match who hasn't finished or skipped the coach (UX audit O6): they can't
 * be hurt, and can't hurt other people, while they learn. At most two minutes from their first spawn.
 */
export const LEARNING_ATTR = 'Learning';
export const LEARNING_SECONDS = 120;

/** Matches finished before the full coach stops showing (only the very first). */
export const COACH_MATCHES = 1;
/** Matches finished before the short control hints stop showing. */
export const HINT_MATCHES = 3;
/** Seconds the lobby waits before joining a new player's first match by itself (60 otherwise). */
export const NEW_AUTO_JOIN = 15;

/** One-time explanations, each shown once per player and remembered in their profile. */
export const TIP_IDS = ['coach', 'overheat', 'recover', 'slide', 'cursor', 'skydive', 'firstko', 'firstwin', 'firstmatch', 'badCarry', 'badPlant', 'badDefuse', 'badRoll'] as const;
export type TipId = (typeof TIP_IDS)[number];

export function isTipId(x: unknown): x is TipId {
  return typeIs(x, 'string') && (TIP_IDS as readonly string[]).includes(x);
}

/** Is a player with this many finished matches new (their first match)? */
export function isNewPlayer(matches: number): boolean {
  return matches < COACH_MATCHES;
}

/** Modes a first match shouldn't be: dozens of animals, one life. */
export const BIG_MODES: readonly ModeId[] = ['royale_teams', 'battle_royale'];

/**
 * Should the next mode avoid BIG_MODES, given every player's finished-match count? Only when at
 * least half the server is new, so regulars still get them on a mixed server.
 */
export function avoidBigModes(matches: number[]): boolean {
  if (matches.size() === 0) return false;
  let fresh = 0;
  for (const m of matches) if (isNewPlayer(m)) fresh++;
  return fresh * 2 >= matches.size();
}

/** The AI level a player counts for: their own pick, or Easy for a new player who hasn't picked. */
export function skillVote<S extends string>(picked: S | undefined, chose: boolean, matches: number, easy: S, normal: S): S {
  if (chose && picked !== undefined) return picked;
  return isNewPlayer(matches) ? easy : (picked ?? normal);
}
