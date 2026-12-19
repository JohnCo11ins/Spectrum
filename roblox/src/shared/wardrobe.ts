import { ANIMAL_IDS, type AnimalId } from './animals';
import { ITEMS, OUTFITS, SEASON, SEASON_TIERS, SLOTS, item, type Item, type Profile, type Slot } from './cosmetics';
import type { Rng } from './rng';

/**
 * What a player wears and what their levels bring (AAA audit phase 9): an outfit for each hero,
 * ten named outfits, favourites, a surprise look, the bonus levels after the season road and the
 * last few matches. Plain data in and out, so the server, the menus and the tests share it.
 */

export type Look = Partial<Record<Slot, string>>;

/** Yours whoever you play: everything else is kept for each hero. */
const SHARED: readonly Slot[] = ['card'];

/** What this hero has on. A hero never dressed wears the last look you put together. */
export function lookFor(p: Profile, hero: AnimalId): Look {
  return p.looks[hero] ?? p.equipped;
}

function copy(look: Look): Look {
  const out: Look = {};
  for (const s of SLOTS) out[s] = look[s];
  return out;
}

/** Put one item on this hero. */
export function putOn(p: Profile, hero: AnimalId, slot: Slot, id: string): void {
  const look = copy(lookFor(p, hero));
  look[slot] = id;
  setLook(p, hero, look);
}

/** Dress this hero in a whole look. */
export function setLook(p: Profile, hero: AnimalId, look: Look): void {
  // Heroes never dressed keep the look they were showing, rather than follow this one.
  for (const id of ANIMAL_IDS) if (!p.looks[id]) p.looks[id] = copy(p.equipped);
  p.looks[hero] = copy(look);
  // Kept as the last look put together, which is also what saves from before outfits per hero held.
  p.equipped = copy(look);
  for (const s of SHARED) for (const id of ANIMAL_IDS) {
    const other = p.looks[id];
    if (other) other[s] = look[s];
  }
}

/** Every hero wears what this one has on. */
export function useForAll(p: Profile, hero: AnimalId): void {
  const look = lookFor(p, hero);
  for (const id of ANIMAL_IDS) p.looks[id] = copy(look);
  p.equipped = copy(look);
}

// ---------------------------------------------------------------- named outfits

/** Names to pick from, so there is never anything to type (or to moderate). */
export const OUTFIT_NAMES = ['Everyday', 'Match Day', 'Sunday Best', 'Harvest', 'Party', 'Frosty', 'Sneaky', 'Flashy', 'Rodeo', 'Royal', 'Beach Day', 'Spooky'];

export interface Outfit {
  look: Look;
  /** Index into OUTFIT_NAMES. */
  name: number;
  hero?: AnimalId;
}

export function packOutfit(o: Outfit): string {
  const parts = [`name=${o.name}`];
  if (o.hero) parts.push(`hero=${o.hero}`);
  for (const s of SLOTS) {
    const id = o.look[s];
    if (id !== undefined) parts.push(`${s}=${id}`);
  }
  return parts.join(';');
}

/** A saved outfit, or undefined for an empty place. `at` (from 0) names ones saved before names. */
export function readOutfit(raw: string | undefined, at: number): Outfit | undefined {
  if (raw === undefined || raw === '') return undefined;
  const o: Outfit = { look: {}, name: at % OUTFIT_NAMES.size() };
  for (const part of raw.split(';')) {
    const [k, v] = part.split('=') as [string, string | undefined];
    if (v === undefined) continue;
    if (k === 'name') {
      const n = tonumber(v);
      if (n !== undefined && n >= 0 && n < OUTFIT_NAMES.size() && n % 1 === 0) o.name = n;
    } else if (k === 'hero') {
      for (const id of ANIMAL_IDS) if (id === v) o.hero = id;
    } else {
      const it = item(v);
      if (it && it.slot === k) o.look[it.slot] = it.id;
    }
  }
  return o;
}

/** The first empty place, or undefined when all ten are used. */
export function freeOutfit(p: Profile): number | undefined {
  for (let i = 0; i < OUTFITS; i++) if ((p.outfits[i] ?? '') === '') return i;
  return undefined;
}

// ---------------------------------------------------------------- surprise and favourites

const pick = (rng: Rng, list: Item[]): Item | undefined =>
  list.size() > 0 ? list[math.clamp(math.floor(rng.range(0, list.size())), 0, list.size() - 1)] : undefined;

/** A random look from what is owned (your card stays as it is). */
export function surpriseLook(rng: Rng, owned: ReadonlySet<string>, now: Look): Look {
  const look = copy(now);
  for (const s of SLOTS) {
    if (SHARED.includes(s)) continue;
    // Something other than what is on already, when there is a choice.
    const mine = ITEMS.filter((i) => i.slot === s && owned.has(i.id));
    const fresh = mine.filter((i) => i.id !== now[s]);
    look[s] = (pick(rng, fresh) ?? pick(rng, mine))?.id;
  }
  return look;
}

/** The same look with another favourite in each slot that has some. */
export function favouriteLook(rng: Rng, favourites: readonly string[], now: Look): Look {
  const look = copy(now);
  for (const s of SLOTS) {
    const mine = ITEMS.filter((i) => i.slot === s && favourites.includes(i.id));
    const other = mine.filter((i) => i.id !== now[s]);
    const got = pick(rng, other) ?? pick(rng, mine);
    if (got) look[s] = got.id;
  }
  return look;
}

// ---------------------------------------------------------------- levels and what they bring

/** After the season road ends, every third level brings a feed sack. */
export const BONUS_EVERY = 3;
/** The last level the season road pays for. */
export const ROAD_LEVELS = SEASON_TIERS + 1;

/** Bonus feed sacks earned by this level. */
export function bonusSacks(level: number): number {
  return math.max(0, math.floor((level - ROAD_LEVELS) / BONUS_EVERY));
}

/** The next level that brings a bonus sack. */
export function nextBonus(level: number): number {
  return ROAD_LEVELS + (bonusSacks(level) + 1) * BONUS_EVERY;
}

export interface Gain {
  level: number;
  item?: string;
  sacks?: number;
}

/** What reaching this level brings (nothing, on most bonus levels). */
export function gainAt(level: number): Gain {
  const step = SEASON[level - 2];
  if (step) return { level, item: step.item, sacks: step.sacks };
  return { level, sacks: level > ROAD_LEVELS && (level - ROAD_LEVELS) % BONUS_EVERY === 0 ? 1 : undefined };
}

/** Every level gained, after `from` up to and including `to`. */
export function gains(from: number, to: number): Gain[] {
  const out: Gain[] = [];
  for (let l = from + 1; l <= to; l++) out.push(gainAt(l));
  return out;
}

// ---------------------------------------------------------------- the last matches

export const RECENT_KEPT = 10;

export interface RecentMatch {
  mode: string;
  hero: string;
  won: boolean;
  knockouts: number;
  assists: number;
  /** Share of shots that hit, as a whole number out of 100; undefined when hardly any were fired. */
  accuracy?: number;
}

export function packMatch(m: RecentMatch): string {
  return `${m.mode}|${m.hero}|${m.won ? 1 : 0}|${m.knockouts}|${m.assists}|${m.accuracy ?? -1}`;
}

export function readMatch(raw: string): RecentMatch | undefined {
  const [mode, hero, won, ko, as, acc] = raw.split('|') as (string | undefined)[];
  const k = ko !== undefined ? tonumber(ko) : undefined;
  const a = as !== undefined ? tonumber(as) : undefined;
  const c = acc !== undefined ? tonumber(acc) : undefined;
  if (mode === undefined || hero === undefined || k === undefined || a === undefined) return undefined;
  return { mode, hero, won: won === '1', knockouts: k, assists: a, accuracy: c !== undefined && c >= 0 ? c : undefined };
}
