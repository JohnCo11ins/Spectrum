import { inputKind } from './binds';
import { MODES, onFoot, type ModeId } from 'shared/modes';
import { matchState } from 'shared/net';
import { inYard } from './yardStatus';

/**
 * On foot: the match being played has no jetpack and no slide, a roll instead, and is seen from
 * the animal's own eyes (Bad Egg, in the city). The practice yard keeps the usual ways of moving.
 */
const state = matchState();

export function onFootNow(): boolean {
  if (inYard()) return false;
  const id = state.GetAttribute('mode') as ModeId | undefined;
  return id !== undefined && onFoot(MODES[id]);
}

/** Playing with thumbs on a screen. */
export function usingTouch(): boolean {
  return inputKind() === 'touch';
}
