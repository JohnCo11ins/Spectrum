import { isTipId } from './onboarding';
import type { Rng } from './rng';

/**
 * Cosmetics and progression (plan phase 11): every item players can earn and show off, all
 * looks and never power. Items are data here; the client draws each by its id (client/cosmetics).
 * Colours are [r, g, b] tuples so this module runs in the tests.
 *
 * How items are earned: playing earns XP, every level climbs the season track (a reward at each
 * step, drawn as a farm road), every few levels gives a feed sack to open (a random item you
 * don't have yet, rarer ones less often), and challenges give bonus XP. Nothing is bought.
 */

export type RGB = [number, number, number];

export type Slot =
  | 'hat'
  | 'face'
  | 'jetpack'
  | 'pattern'
  | 'jetTrail'
  | 'slideTrail'
  | 'egg'
  | 'weaponSkin'
  | 'knockout'
  | 'emote'
  | 'pose'
  | 'card';

export const SLOTS: readonly Slot[] = ['hat', 'face', 'jetpack', 'pattern', 'jetTrail', 'slideTrail', 'egg', 'weaponSkin', 'knockout', 'emote', 'pose', 'card'];

export const SLOT_NAMES: Record<Slot, string> = {
  hat: 'Hats',
  face: 'Face',
  jetpack: 'Jetpacks',
  pattern: 'Colourways',
  jetTrail: 'Jet Trails',
  slideTrail: 'Slide Trails',
  egg: 'Egg Skins',
  weaponSkin: 'Weapon Skins',
  knockout: 'Knockout FX',
  emote: 'Emotes',
  pose: 'Victory Poses',
  card: 'Player Cards',
};

export type Rarity = 0 | 1 | 2 | 3;
export const RARITY_NAMES = ['Common', 'Rare', 'Epic', 'Legendary'];
/** Frame colours: hay, sky blue, plum, gold. */
export const RARITY_RGB: RGB[] = [
  [196, 178, 140],
  [76, 156, 235],
  [176, 92, 220],
  [255, 190, 40],
];
/** How likely each rarity is from a feed sack (in parts of 100). */
export const RARITY_ODDS = [60, 28, 10, 2];

export interface Item {
  id: string;
  slot: Slot;
  name: string;
  rarity: Rarity;
  /** Everyone has it from the start. */
  starter?: boolean;
}

const items: Item[] = [];
function add(slot: Slot, rarity: Rarity, id: string, name: string, starter = false): void {
  items.push({ id, slot, name, rarity, starter });
}

// ---- on the animal
add('hat', 0, 'hat_none', 'No Hat', true);
add('hat', 0, 'hat_straw', 'Straw Hat', true);
add('hat', 0, 'hat_beanie', 'Bobble Beanie');
add('hat', 0, 'hat_cap', 'Feed Store Cap');
add('hat', 0, 'hat_pail', 'Milk Pail');
add('hat', 1, 'hat_cowboy', 'Cowboy Hat');
add('hat', 1, 'hat_flowers', 'Flower Crown');
add('hat', 1, 'hat_chef', 'Chef Hat');
add('hat', 2, 'hat_top', 'Top Hat');
add('hat', 2, 'hat_viking', 'Viking Helmet');
add('hat', 2, 'hat_tricorn', 'Pirate Tricorn');
add('hat', 3, 'hat_crown', 'Golden Crown');

add('face', 0, 'face_none', 'Nothing', true);
add('face', 0, 'face_round', 'Round Specs', true);
add('face', 0, 'face_goggles', 'Ski Goggles');
add('face', 0, 'face_patch', 'Eye Patch');
add('face', 0, 'face_3d', '3D Glasses');
add('face', 1, 'face_aviators', 'Aviators');
add('face', 1, 'face_bandit', 'Bandit Mask');
add('face', 1, 'face_moustache', 'Fine Moustache');
add('face', 2, 'face_monocle', 'Monocle');
add('face', 2, 'face_stars', 'Star Shades');
add('face', 3, 'face_hearts', 'Heart Shades');

add('jetpack', 0, 'pack_standard', 'Farm Issue', true);
add('jetpack', 0, 'pack_milkcan', 'Milk Can');
add('jetpack', 0, 'pack_barrel', 'Rain Barrel');
add('jetpack', 0, 'pack_watering', 'Watering Can');
add('jetpack', 1, 'pack_beehive', 'Beehive');
add('jetpack', 1, 'pack_tractor', 'Tractor Engine');
add('jetpack', 1, 'pack_pumpkin', 'Pumpkin');
add('jetpack', 2, 'pack_rocket', 'Rocket');
add('jetpack', 2, 'pack_radio', 'Barn Radio');
add('jetpack', 3, 'pack_rainbow', 'Rainbow');
add('jetpack', 3, 'pack_golden', 'Golden Egg');

add('pattern', 0, 'pat_natural', 'Natural', true);
add('pattern', 0, 'pat_ginger', 'Ginger');
add('pattern', 0, 'pat_chocolate', 'Chocolate');
add('pattern', 0, 'pat_snowy', 'Snowy');
add('pattern', 1, 'pat_midnight', 'Midnight');
add('pattern', 1, 'pat_spotted', 'Spotted');
add('pattern', 1, 'pat_highland', 'Highland');
add('pattern', 2, 'pat_patchwork', 'Patchwork');
add('pattern', 2, 'pat_mint', 'Mint Julep');
add('pattern', 3, 'pat_golden', 'Gilded');
add('pattern', 3, 'pat_galaxy', 'Starry Night');

// ---- in motion
add('jetTrail', 0, 'jt_standard', 'Exhaust', true);
add('jetTrail', 0, 'jt_bubbles', 'Bubbles');
add('jetTrail', 0, 'jt_leaves', 'Autumn Leaves');
add('jetTrail', 0, 'jt_snow', 'Snowflakes');
add('jetTrail', 1, 'jt_hearts', 'Hearts');
add('jetTrail', 1, 'jt_feathers', 'Feathers');
add('jetTrail', 1, 'jt_petals', 'Sunflower Petals');
add('jetTrail', 2, 'jt_sparkles', 'Sparkles');
add('jetTrail', 2, 'jt_stars', 'Shooting Stars');
add('jetTrail', 3, 'jt_rainbow', 'Rainbow Ribbon');

add('slideTrail', 0, 'st_standard', 'Dust', true);
add('slideTrail', 0, 'st_leaves', 'Leaf Pile');
add('slideTrail', 0, 'st_snow', 'Fresh Snow');
add('slideTrail', 0, 'st_bubbles', 'Suds');
add('slideTrail', 1, 'st_mud', 'Rainbow Mud');
add('slideTrail', 1, 'st_petals', 'Flower Petals');
add('slideTrail', 1, 'st_hearts', 'Lovestruck');
add('slideTrail', 2, 'st_glitter', 'Glitter');
add('slideTrail', 2, 'st_sparks', 'Sparks');
add('slideTrail', 3, 'st_gold', 'Gold Rush');

add('egg', 0, 'egg_standard', 'Farm Fresh', true);
add('egg', 0, 'egg_brown', 'Free Range');
add('egg', 0, 'egg_quail', 'Speckled Quail');
add('egg', 0, 'egg_robin', 'Robin Blue');
add('egg', 1, 'egg_chocolate', 'Chocolate');
add('egg', 1, 'egg_easter', 'Easter Painted');
add('egg', 1, 'egg_rotten', 'Rotten');
add('egg', 2, 'egg_dino', 'Dinosaur Egg');
add('egg', 2, 'egg_marble', 'Marble');
add('egg', 3, 'egg_golden', 'Golden');
add('egg', 3, 'egg_galaxy', 'Cosmic');

add('weaponSkin', 0, 'ws_classic', 'Classic', true);
add('weaponSkin', 0, 'ws_mossy', 'Mossy Fence');
add('weaponSkin', 0, 'ws_tractor', 'Tractor Green');
add('weaponSkin', 0, 'ws_candy', 'Candy Corn');
add('weaponSkin', 1, 'ws_midnight', 'Midnight Barn');
add('weaponSkin', 1, 'ws_frost', 'Frostbite');
add('weaponSkin', 1, 'ws_bubblegum', 'Bubblegum');
add('weaponSkin', 2, 'ws_lava', 'Lava');
add('weaponSkin', 2, 'ws_royal', 'Royal Plum');
add('weaponSkin', 3, 'ws_golden', 'Golden Yolk');

// ---- moments
add('knockout', 0, 'ko_standard', 'Poof', true);
add('knockout', 0, 'ko_feathers', 'Feather Storm');
add('knockout', 0, 'ko_hay', 'Hay Burst');
add('knockout', 0, 'ko_bubbles', 'Bubble Pop');
add('knockout', 1, 'ko_confetti', 'Confetti');
add('knockout', 1, 'ko_popcorn', 'Popcorn Burst');
add('knockout', 1, 'ko_hearts', 'Heartbreaker');
add('knockout', 2, 'ko_firework', 'Firework');
add('knockout', 2, 'ko_lightning', 'Thunderclap');
add('knockout', 3, 'ko_coins', 'Jackpot');

add('emote', 0, 'em_wave', 'Wave', true);
add('emote', 0, 'em_strut', 'Chicken Strut', true);
add('emote', 0, 'em_moo', 'Moo and Stomp');
add('emote', 0, 'em_laugh', 'Belly Laugh');
add('emote', 1, 'em_flex', 'Flex');
add('emote', 1, 'em_shuffle', 'Barn Shuffle');
add('emote', 1, 'em_salute', 'Salute');
add('emote', 2, 'em_spin', 'Twirl');
add('emote', 2, 'em_taunt', 'Come At Me');
add('emote', 3, 'em_disco', 'Disco Fever');

add('pose', 0, 'po_cheer', 'Arms Up', true);
add('pose', 0, 'po_wave', 'Big Wave');
add('pose', 0, 'po_hips', 'Hands on Hips');
add('pose', 0, 'po_bow', 'Take a Bow');
add('pose', 1, 'po_flex', 'Muscles');
add('pose', 1, 'po_point', 'Point to the Sky');
add('pose', 1, 'po_salute', 'Salute');
add('pose', 2, 'po_thinker', 'The Thinker');
add('pose', 2, 'po_crossed', 'Too Cool');
add('pose', 3, 'po_hero', 'Hero Landing');

add('card', 0, 'card_barn', 'Red Barn', true);
add('card', 0, 'card_meadow', 'Meadow');
add('card', 0, 'card_hay', 'Hay Day');
add('card', 0, 'card_pond', 'Duck Pond');
add('card', 1, 'card_sunrise', 'Sunrise');
add('card', 1, 'card_corn', 'Cornfield');
add('card', 1, 'card_pumpkin', 'Pumpkin Patch');
add('card', 2, 'card_night', 'Starry Night');
add('card', 2, 'card_storm', 'Thunderhead');
add('card', 3, 'card_golden', 'Golden Egg');
add('card', 3, 'card_rainbow', 'Over the Rainbow');

export const ITEMS: readonly Item[] = items;
const byId = new Map<string, Item>();
for (const i of items) byId.set(i.id, i);

export function item(id: string): Item | undefined {
  return byId.get(id);
}

export function itemsIn(slot: Slot): Item[] {
  return items.filter((i) => i.slot === slot);
}

/** What each slot wears when nothing else is chosen. */
export function defaultItem(slot: Slot): string {
  return items.find((i) => i.slot === slot && i.starter)!.id;
}

// ---------------------------------------------------------------- levels

/** XP needed to go from `level` to the next. */
export function xpToNext(level: number): number {
  return 400 + math.min(level, 60) * 40;
}

/** The level and the XP into it, from total XP. */
export function levelOf(totalXp: number): { level: number; into: number; need: number } {
  let level = 1;
  let left = math.max(0, totalXp);
  while (left >= xpToNext(level)) {
    left -= xpToNext(level);
    level++;
  }
  return { level, into: left, need: xpToNext(level) };
}

/** What a round is worth. */
export function roundXp(r: { knockouts: number; score: number; won: boolean; seconds: number }): { total: number; parts: [string, number][] } {
  const parts: [string, number][] = [];
  parts.push(['Played', 60 + math.floor(math.min(r.seconds, 900) / 15) * 4]);
  if (r.knockouts > 0) parts.push(['Knockouts', math.min(r.knockouts, 40) * 15]);
  if (r.score > 0) parts.push(['Objective', math.min(math.floor(r.score), 300)]);
  if (r.won) parts.push(['Victory', 150]);
  let total = 0;
  for (const [, n] of parts) total += n;
  return { total, parts };
}

// ---------------------------------------------------------------- season track

export const SEASON_NAME = 'Season 1: Harvest Moon';
export const SEASON_TIERS = 40;

/** A step on the season road: an item, or a feed sack to open. */
export interface TierReward {
  tier: number;
  item?: string;
  sacks?: number;
}

/**
 * The season road: one reward per level from 2 to 41. The headline items sit on the road,
 * feed sacks on every fifth step, and the big legendaries at the end.
 */
export const SEASON: TierReward[] = (() => {
  const road = [
    'hat_beanie', 'jt_bubbles', 'face_goggles', 'egg_brown', 'pack_milkcan',
    'card_meadow', 'hat_cap', 'st_leaves', 'em_moo', 'ws_mossy',
    'pat_ginger', 'ko_feathers', 'hat_cowboy', 'po_wave', 'pack_beehive',
    'face_aviators', 'jt_hearts', 'egg_chocolate', 'card_sunrise', 'em_flex',
    'pat_spotted', 'ko_confetti', 'hat_flowers', 'st_mud', 'pack_tractor',
    'egg_dino', 'face_monocle', 'jt_sparkles', 'em_spin', 'pat_highland',
    'hat_top', 'pack_rocket', 'ko_firework', 'card_night', 'po_thinker',
  ];
  const out: TierReward[] = [];
  let r = 0;
  for (let tier = 1; tier <= SEASON_TIERS; tier++) {
    if (tier % 5 === 0) {
      out.push({ tier, sacks: tier === SEASON_TIERS ? 3 : 1, item: tier === SEASON_TIERS ? 'hat_crown' : undefined });
    } else out.push({ tier, item: road[r++] });
  }
  return out;
})();

/** Season tier reached at an account level (tier 1 at level 2). */
export function tierAt(level: number): number {
  return math.clamp(level - 1, 0, SEASON_TIERS);
}

// ---------------------------------------------------------------- feed sacks

/** Pick an item from a sack: rarity first by the odds, then any item of it the player lacks. */
export function rollSack(rng: Rng, owned: ReadonlySet<string>): Item | undefined {
  const left = items.filter((i) => !owned.has(i.id) && !i.starter);
  if (left.size() === 0) return undefined;
  let roll = rng.range(0, 100);
  let rarity: Rarity = 0;
  for (let r = 0; r < 4; r++) {
    roll -= RARITY_ODDS[r];
    if (roll < 0) {
      rarity = r as Rarity;
      break;
    }
  }
  // If they own everything of that rarity, the nearest rarity they don't.
  for (let d = 0; d < 4; d++)
    for (const r of [rarity - d, rarity + d]) {
      const pool = left.filter((i) => i.rarity === r);
      if (pool.size() > 0) return pool[math.clamp(math.floor(rng.range(0, pool.size())), 0, pool.size() - 1)];
    }
  return undefined;
}

// ---------------------------------------------------------------- challenges

export type ChallengeStat = 'knockouts' | 'wins' | 'rounds' | 'objective' | 'jetTime' | 'slides';

export interface ChallengeDef {
  id: string;
  stat: ChallengeStat;
  goal: number;
  text: string;
  xp: number;
}

export const CHALLENGES: ChallengeDef[] = [
  { id: 'ko10', stat: 'knockouts', goal: 10, text: 'Knock out 10 animals', xp: 300 },
  { id: 'ko25', stat: 'knockouts', goal: 25, text: 'Knock out 25 animals', xp: 600 },
  { id: 'win1', stat: 'wins', goal: 1, text: 'Win a round', xp: 300 },
  { id: 'win3', stat: 'wins', goal: 3, text: 'Win 3 rounds', xp: 700 },
  { id: 'play3', stat: 'rounds', goal: 3, text: 'Play 3 rounds', xp: 250 },
  { id: 'obj100', stat: 'objective', goal: 100, text: 'Score 100 objective points', xp: 400 },
  { id: 'jet60', stat: 'jetTime', goal: 60, text: 'Fly for 60 seconds', xp: 250 },
  { id: 'slide20', stat: 'slides', goal: 20, text: 'Slide 20 times', xp: 250 },
];

/** Three challenges for a day, the same for everyone on that day. */
export function challengesFor(day: number): ChallengeDef[] {
  const out: ChallengeDef[] = [];
  let k = day * 7;
  while (out.size() < 3) {
    const c = CHALLENGES[k % CHALLENGES.size()];
    if (!out.some((o) => o.stat === c.stat)) out.push(c);
    k += 3;
  }
  return out;
}

// ---------------------------------------------------------------- the saved profile

export interface Profile {
  xp: number;
  owned: string[];
  equipped: Partial<Record<Slot, string>>;
  sacks: number;
  /** Season tiers whose reward has been given. */
  claimed: number;
  /** The day the challenges are for, and progress on each (by challenge id). */
  day: number;
  progress: Record<string, number>;
  done: string[];
  /** Matches finished, for the first-time player help (shared/onboarding.ts). */
  matches: number;
  /** One-time tips already shown (TipId). */
  tips: string[];
}

export function newProfile(): Profile {
  return {
    xp: 0,
    owned: items.filter((i) => i.starter).map((i) => i.id),
    equipped: {},
    sacks: 1,
    claimed: 0,
    day: 0,
    progress: {},
    done: [],
    matches: 0,
    tips: [],
  };
}

/** A saved profile made safe: unknown items dropped, starters added, numbers in range. */
export function cleanProfile(raw: unknown): Profile {
  const p = newProfile();
  if (!typeIs(raw, 'table')) return p;
  const r = raw as Partial<Profile>;
  if (typeIs(r.xp, 'number')) p.xp = math.clamp(math.floor(r.xp), 0, 1e9);
  if (typeIs(r.sacks, 'number')) p.sacks = math.clamp(math.floor(r.sacks), 0, 999);
  if (typeIs(r.claimed, 'number')) p.claimed = math.clamp(math.floor(r.claimed), 0, SEASON_TIERS);
  if (typeIs(r.day, 'number')) p.day = math.floor(r.day);
  const owned = new Set(p.owned);
  if (typeIs(r.owned, 'table')) for (const id of r.owned as unknown[]) if (typeIs(id, 'string') && byId.has(id)) owned.add(id);
  p.owned = [...owned];
  if (typeIs(r.equipped, 'table'))
    for (const [slot, id] of pairs(r.equipped as Record<string, unknown>)) {
      const it = typeIs(id, 'string') ? byId.get(id) : undefined;
      if (it && it.slot === slot && owned.has(it.id)) p.equipped[it.slot] = it.id;
    }
  if (typeIs(r.progress, 'table'))
    for (const [id, n] of pairs(r.progress as Record<string, unknown>)) if (typeIs(id, 'string') && typeIs(n, 'number')) p.progress[id] = n;
  if (typeIs(r.done, 'table')) for (const id of r.done as unknown[]) if (typeIs(id, 'string')) p.done.push(id);
  if (typeIs(r.matches, 'number')) p.matches = math.clamp(math.floor(r.matches), 0, 1e7);
  // Profiles from before the count: anyone with XP has played, so isn't shown the first-match help.
  else if (p.xp > 0) p.matches = 10;
  if (typeIs(r.tips, 'table'))
    for (const id of r.tips as unknown[]) if (isTipId(id) && !p.tips.includes(id)) p.tips.push(id);
  return p;
}

/** The player attribute that carries what a slot wears, for every client to draw. */
export function slotAttr(slot: Slot): string {
  return `Cos_${slot}`;
}

/** What the client gets: the profile plus the numbers it would otherwise work out itself. */
export interface ProfileView {
  profile: Profile;
  level: number;
  into: number;
  need: number;
  challenges: { id: string; text: string; goal: number; xp: number; progress: number; done: boolean }[];
}
