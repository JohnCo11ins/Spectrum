import { Players } from '@rbxts/services';
import { YARD_ATTR } from 'shared/yard';

/**
 * The practice yard's state (AAA audit 12.16), in a file of its own so the HUD, the coach and the
 * lobby can ask without importing the yard itself (client/yard.ts).
 */
export const yardStatus = {
  /** Asked for, from the first press until it's over. */
  coming: false,
  /** In the yard, its ground down and the player free to move. */
  on: false,
  /** Scarecrows knocked down. */
  downs: 0,
  /** Where the coach's light stands now, in the world, and what it's over. */
  light: undefined as Vector3 | undefined,
  /** Set by the lobby: start the yard from Settings. */
  open: undefined as (() => void) | undefined,
  /** Set by the yard: the course is done or skipped. */
  leave: undefined as (() => void) | undefined,
};

/** In the yard, or on the way into it. */
export function inYard(): boolean {
  return yardStatus.coming || Players.LocalPlayer.GetAttribute(YARD_ATTR) !== undefined;
}
