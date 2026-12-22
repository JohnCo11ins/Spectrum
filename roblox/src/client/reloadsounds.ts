import { WEAPONS, type WeaponId } from 'shared/weapons';
import { play, type CueName } from './sound';

/**
 * A reload you can follow with your eyes shut (AAA audit 6.10): the old magazine out, the new one
 * in, and ready. Big guns, pistols and the farm-built ones each have their own recordings, at
 * each weapon's own pitch, with a sound of its own for what goes in. The first two are timed
 * to the hands (shared/rig.ts changeMag); the last comes when the server says it's full.
 */
interface ReloadSounds {
  out: number;
  in: number;
  ready: number;
  fill: CueName;
  fillPitch: number;
  /** Which set of recordings: a big gun's, a pistol's, or the farm-built ones' (left out). */
  set?: 'Heavy' | 'Light';
}

const SOUNDS: Record<WeaponId, ReloadSounds> = {
  EggLauncher: { out: 0.95, in: 0.9, ready: 1, fill: 'loadShell', fillPitch: 0.85 },
  CornPopper: { out: 1.12, in: 1.15, ready: 1.1, fill: 'loadGrain', fillPitch: 1.5, set: 'Light' },
  Thresher: { out: 0.78, in: 0.75, ready: 0.82, fill: 'loadGrain', fillPitch: 0.8, set: 'Heavy' },
  PeaRailgun: { out: 0.88, in: 1.05, ready: 1.25, fill: 'loadHeavy', fillPitch: 1.6, set: 'Heavy' },
  TurnipSeeker: { out: 0.85, in: 0.85, ready: 0.92, fill: 'loadSoft', fillPitch: 0.8, set: 'Heavy' },
  PumpkinLobber: { out: 0.82, in: 0.8, ready: 0.88, fill: 'loadHeavy', fillPitch: 0.8, set: 'Heavy' },
  BigThump: { out: 0.68, in: 0.65, ready: 0.7, fill: 'loadHeavy', fillPitch: 0.55, set: 'Heavy' },
  ChiliSizzler: { out: 1.2, in: 1.2, ready: 1.15, fill: 'loadSoft', fillPitch: 1.7, set: 'Light' },
  SunflowerPip: { out: 1.35, in: 1.35, ready: 1.35, fill: 'loadGrain', fillPitch: 1.9, set: 'Light' },
  BeeZapper: { out: 1.05, in: 1.1, ready: 1.2, fill: 'loadBuzz', fillPitch: 1.2 },
  PatchCan: { out: 1, in: 0.95, ready: 1.05, fill: 'loadWater', fillPitch: 0.9 },
  Haybaler: { out: 0.9, in: 0.95, ready: 0.95, fill: 'loadSoft', fillPitch: 1.1 },
  // Never reloaded; only the ready note is ever asked for.
  StarStaff: { out: 1.2, in: 1.2, ready: 1.4, fill: 'loadSoft', fillPitch: 1.6 },
  DawnLight: { out: 1.2, in: 1.2, ready: 1.4, fill: 'loadSoft', fillPitch: 1.6 },
};

/** When the hands take the old magazine out and knock the new one home, as shares of the reload. */
const OUT_AT = 0.2;
const IN_AT = 0.68;

let run = 0;

export function reloadStarted(id: WeaponId): void {
  const mine = ++run;
  const s = SOUNDS[id];
  const len = WEAPONS[id].reloadSeconds;
  task.delay(len * OUT_AT, () => mine === run && play(s.set === 'Heavy' ? 'reloadOutHeavy' : s.set === 'Light' ? 'reloadOutLight' : 'reloadOut', { pitch: s.out }));
  task.delay(len * IN_AT, () => {
    if (mine !== run) return;
    play(s.set === 'Heavy' ? 'reloadInHeavy' : s.set === 'Light' ? 'reloadInLight' : 'reloadIn', { pitch: s.in });
    play(s.fill, { pitch: s.fillPitch });
  });
}

/** Called off part way, or done: `full` sounds the ready click. */
export function reloadOver(id: WeaponId, full: boolean): void {
  run++;
  if (full) play(SOUNDS[id].set === 'Heavy' ? 'reloadReadyHeavy' : 'reloadReady', { pitch: SOUNDS[id].ready });
}
