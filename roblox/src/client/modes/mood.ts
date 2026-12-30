import { SIDE_AT, sideList, signAt, type Sign } from 'shared/nightwatch';
import { Workspace } from '@rbxts/services';
import { modeId, num, state } from './kit';

/**
 * Where Last Chopper Out is in each wave's rhythm (pacing plan phase 3): the hush, the signs, the
 * build while they climb unseen, the rush once they break from the trees. The woods, the music, the
 * words and the markers all read it from here, so they agree.
 */
export type Mood = 'none' | 'hush' | 'build' | 'rush';

/** Set as the first of a wave leaves the trees (client/modes/nightwatch.ts). */
export const waveStatus = { broke: false };

/** Seconds the side stays marked once a wave has started. */
const MARKED = 7;

function phase(): string | undefined {
  if (modeId() !== 'zombie_survival' || state.GetAttribute('phase') !== 'live') return undefined;
  return state.GetAttribute('hordePhase') as string | undefined;
}

/** Seconds until the next wave, or nothing during one. */
function untilWave(): number | undefined {
  const p = phase();
  if (p !== 'setup' && p !== 'break') return undefined;
  const ends = state.GetAttribute('hordeEnds');
  return typeIs(ends, 'number') ? ends - Workspace.GetServerTimeNow() : undefined;
}

export function signNow(): Sign {
  const left = untilWave();
  return left !== undefined ? signAt(left) : 'none';
}

export function moodNow(): Mood {
  const p = phase();
  if (p === undefined || p === 'test' || p === 'gone') return 'none';
  if (p === 'inbound' || p === 'landed') return 'rush';
  if (p === 'wave') return !waveStatus.broke ? 'build' : num('hordeLeft') > 4 ? 'rush' : 'none';
  const sign = signNow();
  return sign === 'side' ? 'build' : sign === 'none' ? 'none' : 'hush';
}

export function sides(): string[] {
  const from = tostring(state.GetAttribute('hordeFrom') ?? '');
  return from === '' ? [] : from.split(',');
}

/** Eye spots, side by side. */
export function eyeSpots(): Vector3[][] {
  const all = tostring(state.GetAttribute('hordeEyes') ?? '');
  if (all === '') return [];
  return all.split('/').map((side) =>
    side.split(';').map((p) => {
      const [x, y, z] = p.split(',').map((v) => tonumber(v) ?? 0);
      return new Vector3(x, y, z);
    }),
  );
}

let startedAt = -99;
let was: string | undefined;
/** Whether the side is being shown: from the eyes lighting up until a little into the wave. */
export function sideShown(): boolean {
  const p = phase();
  if (p !== was) {
    if (p === 'wave') startedAt = os.clock();
    was = p;
  }
  return signNow() === 'side' || (p === 'wave' && os.clock() - startedAt < MARKED);
}

/** "FROM THE NORTH AND EAST", for the screen. */
export function sideWords(): string {
  const list = sides();
  return list.size() >= 4 ? 'FROM EVERY SIDE' : `FROM THE ${sideList(list).upper()}`;
}

export { SIDE_AT };
