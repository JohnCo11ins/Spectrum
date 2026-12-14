import type { Profile } from 'shared/cosmetics';

/**
 * Small server-side news other systems can listen to without importing each other (so no import
 * cycles): for now, knockouts with the weapon that made them, for lifetime stats (launch phase
 * 8, item 25).
 */
type KnockoutFn = (attackerId: number, weapon: string) => void;
const knockoutFns: KnockoutFn[] = [];

export function onKnockout(fn: KnockoutFn): void {
  knockoutFns.push(fn);
}

export function knockedOut(attackerId: number, weapon: string): void {
  for (const fn of knockoutFns) task.spawn(fn, attackerId, weapon);
}

type CaptureFn = (playerId: number) => void;
const captureFns: CaptureFn[] = [];
/** A golden egg was brought home (for the Egg Thief badge). */
export function onCapture(fn: CaptureFn): void {
  captureFns.push(fn);
}
export function captured(playerId: number): void {
  for (const fn of captureFns) task.spawn(fn, playerId);
}

type LeaveFn = (player: Player) => void;
const leaveFns: LeaveFn[] = [];
/** A player is about to leave the match for the lobby menu (UX audit K1). */
export function onLeaveMatch(fn: LeaveFn): void {
  leaveFns.push(fn);
}
/** Called before the player is moved out, so listeners still see them in the match. */
export function leavingMatch(player: Player): void {
  for (const fn of leaveFns) fn(player);
}

/** What server/game/profile.ts hands the store and the social code. */
export interface ProfileApi {
  onFinished: (fn: (p: Player, prof: Profile) => void) => void;
  get: (p: Player) => Profile | undefined;
  loaded: (p: Player) => boolean;
  touch: (p: Player) => void;
  push: (p: Player) => void;
  save: (p: Player) => boolean;
  give: (p: Player, prof: Profile, ids: string[]) => string[];
  claimPremium: (p: Player, prof: Profile) => void;
  reward: (p: Player, ...args: unknown[]) => void;
  receiptsKept: number;
}
