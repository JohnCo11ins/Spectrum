import type { CityMood } from './citylife';
import { MODE_IDS, type ModeId } from './modes';

/**
 * Custom matches (AAA audit 7.20): a server of your own for friends, joined with a short code.
 * Whoever makes it picks the mode, how good the AI players are and the time of day.
 */
export type CustomAI = 'none' | 'easy' | 'normal' | 'hard';
export const CUSTOM_AI: readonly CustomAI[] = ['none', 'easy', 'normal', 'hard'];
export type CustomTime = 'any' | 'morning' | 'golden' | 'night';
export const CUSTOM_TIMES: readonly CustomTime[] = ['any', 'morning', 'golden', 'night'];
export const TIME_WORDS: Record<CustomTime, string> = { any: 'SURPRISE', morning: 'MORNING', golden: 'GOLDEN', night: 'NIGHT' };
/** The hour each one starts at. */
const HOURS: Record<CustomTime, number | undefined> = { any: undefined, morning: 8.5, golden: 17.2, night: 21.5 };

export interface CustomMatch {
  mode: ModeId;
  ai: CustomAI;
  time: CustomTime;
}

export const DEFAULT_CUSTOM: CustomMatch = { mode: 'team_4v4', ai: 'normal', time: 'any' };

/** XP is halved in a custom match, and its wins and challenges don't count, so it can't be farmed. */
export const CUSTOM_XP = 0.5;

/** Anything a client sends, made safe. */
export function cleanCustom(raw: unknown): CustomMatch {
  const out: CustomMatch = { ...DEFAULT_CUSTOM };
  if (!typeIs(raw, 'table')) return out;
  const r = raw as { mode?: unknown; ai?: unknown; time?: unknown };
  for (const m of MODE_IDS) if (m === r.mode) out.mode = m;
  for (const a of CUSTOM_AI) if (a === r.ai) out.ai = a;
  for (const t of CUSTOM_TIMES) if (t === r.time) out.time = t;
  return out;
}

export function customHour(time: CustomTime): number | undefined {
  return HOURS[time];
}

/** The city's own weathers, for each time of day; any of them for a surprise. */
export function customMood(time: CustomTime): CityMood | undefined {
  return time === 'morning' ? 'morning' : time === 'golden' ? 'afternoon' : time === 'night' ? 'evening' : undefined;
}

/** No letters or digits that look alike, and no vowels, so a code never spells a word. */
const LETTERS = 'BCDFGHJKLMNPQRTVWXZ2346789';
export const CODE_LENGTH = 6;
/** Seconds a code keeps working. */
export const CODE_LASTS = 3 * 3600;

/** A new code; `roll` gives a whole number from 1 to its argument. */
export function newCode(roll: (n: number) => number): string {
  let out = '';
  for (let i = 0; i < CODE_LENGTH; i++) {
    const at = roll(LETTERS.size());
    out += LETTERS.sub(at, at);
  }
  return out;
}

/** A typed code tidied up (spaces, dashes, small letters), or undefined if it can't be one. */
export function cleanCode(raw: unknown): string | undefined {
  if (!typeIs(raw, 'string') || raw.size() > 24) return undefined;
  let out = '';
  for (const c of raw.upper().split('')) {
    if (c === ' ' || c === '-') continue;
    if (LETTERS.split('').indexOf(c) < 0) return undefined;
    out += c;
  }
  return out.size() === CODE_LENGTH ? out : undefined;
}
