import type { AnimalId } from './animals';
import { WEAPONS, WEAPON_IDS, isWeaponId, weaponStats, type WeaponDef, type WeaponId } from './weapons';

/**
 * What each weapon is for (AAA audit phase 6): its job, where it works best, what beats it, pairs
 * that go well together, and what you earn by sticking with one. Pure data and sums, so the menus,
 * the server and the tests all read the same thing.
 */

export type WeaponJob = 'close' | 'medium' | 'long' | 'support';
export const WEAPON_JOBS: readonly WeaponJob[] = ['close', 'medium', 'long', 'support'];
export const WEAPON_JOB_NAMES: Record<WeaponJob, string> = { close: 'Close', medium: 'Medium', long: 'Long', support: 'Support' };

export const WEAPON_JOB: Record<WeaponId, WeaponJob> = {
  Haybaler: 'close',
  BeeZapper: 'close',
  PumpkinLobber: 'close',
  EggLauncher: 'medium',
  CornPopper: 'medium',
  Thresher: 'medium',
  ChiliSizzler: 'medium',
  BigThump: 'medium',
  SunflowerPip: 'long',
  PeaRailgun: 'long',
  TurnipSeeker: 'long',
  PatchCan: 'support',
};

/** Every weapon, sorted by job, in the order the menus show them. */
export const BY_JOB: readonly WeaponId[] = WEAPON_JOBS.reduce((out, job) => {
  for (const id of WEAPON_IDS) if (WEAPON_JOB[id] === job) out.push(id);
  return out;
}, [] as WeaponId[]);

/** Names short enough to read at full size on a small card. */
export const SHORT_NAME: Record<WeaponId, string> = {
  EggLauncher: 'EGGS',
  CornPopper: 'POPPER',
  Thresher: 'THRESHER',
  PeaRailgun: 'RAILGUN',
  TurnipSeeker: 'TURNIP',
  PumpkinLobber: 'PUMPKIN',
  BigThump: 'BIG THUMP',
  ChiliSizzler: 'CHILI',
  SunflowerPip: 'PIP',
  BeeZapper: 'ZAPPER',
  PatchCan: 'PATCH CAN',
  Haybaler: 'HAYBALER',
};

/** The three distances on the range strip, in studs: close up to the first, middle up to the second, far past it. */
export const ZONES = [35, 110] as const;
export const ZONE_NAMES = ['CLOSE', 'MIDDLE', 'FAR'] as const;

/** How well each weapon does in each zone, 0 to 1. */
export const RANGE_FIT: Record<WeaponId, readonly [number, number, number]> = {
  EggLauncher: [0.7, 1, 0.4],
  CornPopper: [0.9, 1, 0.4],
  Thresher: [0.9, 1, 0.4],
  PeaRailgun: [0.2, 0.7, 1],
  TurnipSeeker: [0.3, 0.9, 0.9],
  PumpkinLobber: [1, 0.7, 0],
  BigThump: [0.3, 1, 0.3],
  ChiliSizzler: [0.8, 1, 0.5],
  SunflowerPip: [0.6, 1, 0.9],
  BeeZapper: [1, 0, 0],
  PatchCan: [1, 0, 0],
  Haybaler: [1, 0.4, 0],
};

/** What beats each weapon, or what to be careful of. The tests check each against the weapon's numbers. */
export const WATCH_OUT: Record<WeaponId, string> = {
  EggLauncher: 'quick movers. An egg takes a moment to land.',
  CornPopper: 'long shots. The popcorn spreads out with distance.',
  Thresher: 'a rush before it has spun up.',
  PeaRailgun: 'a miss. It is one shot, then a two-second reload.',
  TurnipSeeker: 'a late sidestep. The turnip stops turning after a second.',
  PumpkinLobber: 'open ground. Pumpkins bounce past anyone who keeps moving.',
  BigThump: 'anyone close. The blast is huge, and it hurts you too.',
  ChiliSizzler: 'the gap between bursts. Make all three bolts count.',
  SunflowerPip: 'groups. Each seed is light and hits only one of them.',
  BeeZapper: 'anyone who keeps their distance. It reaches about ten steps.',
  PatchCan: 'fighting alone. It heals friends and barely stings.',
  Haybaler: 'distance. Past ten steps the hay scatters.',
};

export type WeaponPair = readonly [WeaponId, WeaponId];
export const READY_NAMES = ['EASY', 'RUSH', 'SNIPE'] as const;

/** Three pairs that suit each hero: an easy one to start with, one for close fights, one for long range. */
export const READY_PAIRS: Record<AnimalId, readonly [WeaponPair, WeaponPair, WeaponPair]> = {
  Chicken: [['CornPopper', 'EggLauncher'], ['Haybaler', 'CornPopper'], ['SunflowerPip', 'TurnipSeeker']],
  Pig: [['EggLauncher', 'SunflowerPip'], ['PumpkinLobber', 'Haybaler'], ['TurnipSeeker', 'CornPopper']],
  Cow: [['Thresher', 'EggLauncher'], ['Haybaler', 'Thresher'], ['PeaRailgun', 'Thresher']],
  Violet: [['ChiliSizzler', 'Haybaler'], ['BeeZapper', 'ChiliSizzler'], ['PeaRailgun', 'ChiliSizzler']],
  Flint: [['SunflowerPip', 'EggLauncher'], ['Haybaler', 'SunflowerPip'], ['PeaRailgun', 'SunflowerPip']],
};

/** Where a pair has nothing that works well, in a few words; undefined for a pair that copes everywhere. */
export function pairGap(a: WeaponId, b: WeaponId): string | undefined {
  const best = [0, 1, 2].map((i) => math.max(RANGE_FIT[a][i], RANGE_FIT[b][i]));
  if (best[0] < 0.5) return 'Weak up close';
  if (best[1] < 0.5) return 'Weak at middle range';
  if (best[2] < 0.3) return 'Weak at long range';
  return undefined;
}

// ---------------------------------------------------------------- saved pairs

/** How many pairs each hero can keep. */
export const SAVED_PAIRS = 3;
/** Names to choose from (picked, not typed, so nothing needs checking for other players). */
export const PAIR_NAMES = ['MY PAIR', 'MAIN', 'RUSH', 'SNIPE', 'DEFEND', 'TEAM', 'FUN'] as const;

export interface SavedPair {
  weapons: WeaponPair;
  /** Which of PAIR_NAMES. */
  name: number;
}

/** A saved pair as kept in the profile: "A,B,n"; '' is an empty spot. */
export function packPair(p: SavedPair): string {
  return `${p.weapons[0]},${p.weapons[1]},${p.name}`;
}

export function readPair(raw: unknown): SavedPair | undefined {
  if (!typeIs(raw, 'string')) return undefined;
  const [a, b, n] = raw.split(',') as [string?, string?, string?];
  if (!isWeaponId(a) || !isWeaponId(b) || a === b) return undefined;
  const name = n !== undefined ? tonumber(n) : 0;
  return { weapons: [a, b], name: name !== undefined && name >= 0 && name < PAIR_NAMES.size() && name % 1 === 0 ? name : 0 };
}

/** The saved pairs of one hero, always SAVED_PAIRS long, anything unreadable left empty. */
export function cleanPairs(raw: unknown): string[] {
  const out: string[] = [];
  const list = typeIs(raw, 'table') ? (raw as unknown[]) : [];
  for (let i = 0; i < SAVED_PAIRS; i++) {
    const p = readPair(list[i]);
    out.push(p ? packPair(p) : '');
  }
  return out;
}

// ---------------------------------------------------------------- comparing

export interface StatRow {
  label: string;
  value: string;
  /** How it differs from the weapon it would replace, such as "+12"; '' when the same or not comparable. */
  diff: string;
  better: boolean;
}

/** A weapon's numbers, each with the change from `old`, the weapon it would replace. */
export function compareWeapons(def: WeaponDef, old?: WeaponDef): StatRow[] {
  const st = weaponStats(def);
  const was = old && old.id !== def.id ? weaponStats(old) : undefined;
  const row = (label: string, now: number, before: number | undefined, unit = '', lessIsBetter = false): StatRow => {
    const d = before !== undefined ? math.floor((now - before) * 10 + 0.5) / 10 : 0;
    return { label, value: `${now}${unit}`, diff: d === 0 ? '' : `${d > 0 ? '+' : ''}${d}`, better: lessIsBetter ? d < 0 : d > 0 };
  };
  const heals = def.heal !== undefined;
  // Healing and hurting are different things: no red or green between them.
  const same = was && heals === (old!.heal !== undefined);
  return [
    heals ? row('HEALS', def.heal! * (def.pellets ?? 1), undefined) : row('DAMAGE', st.damage, same ? was!.damage : undefined),
    row('SHOTS', st.rate, was?.rate, '/s'),
    row('LOAD', st.magazine, was?.magazine),
    row('RELOAD', st.reload, was?.reload, 's', true),
  ];
}

// ---------------------------------------------------------------- sticking with a weapon

export type Keepsake = 'charm' | 'trim' | 'badge';
/** Knockouts with one weapon, and what hangs on it from then on. */
export const KEEPSAKES: readonly (readonly [number, Keepsake])[] = [[25, 'charm'], [100, 'trim'], [250, 'badge']];
/** The player attribute that tells everyone what to draw: "CornPopper:2,Thresher:1". */
export const KEEPSAKE_ATTR = 'Keepsakes';

/** How many keepsakes `kos` knockouts have earned, 0 to 3. */
export function keepsakes(kos: number): number {
  let n = 0;
  for (const [at] of KEEPSAKES) if (kos >= at) n++;
  return n;
}

export function nextKeepsake(kos: number): readonly [number, Keepsake] | undefined {
  return KEEPSAKES.find(([at]) => kos < at);
}

export function packKeepsakes(weapons: Record<string, number>): string {
  const out: string[] = [];
  for (const id of WEAPON_IDS) {
    const n = keepsakes(weapons[id] ?? 0);
    if (n > 0) out.push(`${id}:${n}`);
  }
  return out.join(',');
}

export function keepsakesOn(raw: unknown, id: WeaponId): number {
  if (!typeIs(raw, 'string')) return 0;
  for (const part of raw.split(',')) {
    const [w, n] = part.split(':') as [string, string?];
    if (w === id && n !== undefined) return tonumber(n) ?? 0;
  }
  return 0;
}

// ---------------------------------------------------------------- in a match

/** How far into the last quarter of the magazine this shot is, 0 to 1 (1: the last round); undefined before it. */
export function lastRounds(left: number, magazine: number): number | undefined {
  const quarter = math.max(1, math.floor(magazine / 4));
  if (magazine <= 1 || left >= quarter) return undefined;
  return quarter <= 1 ? 1 : 1 - left / (quarter - 1);
}

/** The cue by the crosshair: 'low' at a fifth of the magazine, 'empty' at nothing. */
export function reloadCue(left: number, magazine: number): 'low' | 'empty' | undefined {
  if (left <= 0) return 'empty';
  return magazine > 1 && left <= magazine * 0.2 ? 'low' : undefined;
}

/** Seconds between beeps from a turnip `distance` studs away and closing. */
export function chaseBeep(distance: number): number {
  return math.clamp(distance / 130, 0.09, 0.75);
}

/** XP for the health given to teammates in a match. */
export function healXp(healed: number): number {
  return math.clamp(math.floor(healed / 4), 0, 200);
}
