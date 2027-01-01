import { SPOTLIGHT_XP, newHeroRecord, type HeroRecord } from './heroes';
import { ANIMAL_IDS } from './animals';
import { CITY_OPEN } from './citygate';
import { CUSTOM_XP } from './custom';
import { cleanPairs, healXp } from './arsenal';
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
// Violet's and Flint's bodies only; an animal does a move of its own instead (PEOPLE_ONLY in emotes.ts).
add('emote', 2, 'em_crystal', 'Crystal Beads');
add('emote', 2, 'em_pound', 'Ground Pound');
add('emote', 3, 'em_allnight', 'All Night');
add('emote', 3, 'em_denim', 'Denim Pop');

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
/** XP for finishing a match, win or lose (launch phase 8, item 20). */
export const FINISH_XP = 75;
/** Saved outfits a player can keep (UX audit P17). */
export const OUTFITS = 10;
/** A feed sack opened once every item is owned turns into this much XP (UX audit P5, AAA audit 9.17). */
export const SACK_XP = 500;
/** The most feed sacks opened in one go (AAA audit 9.15). */
export const SACKS_AT_ONCE = 30;
/** XP for each thumbs up from another player on the results screen (AAA audit 8.18). */
export const PRAISE_XP = 10;
/** XP for the first win of each day (item 24). */
export const FIRST_WIN_XP = 300;
/** Extra XP for a match played with a Roblox friend or party member, as a share (UX audit S18). */
export const FRIENDS_XP = 0.1;
/** The VIP pass's extra XP on every match, as a share (item 170). */
export const VIP_XP = 0.1;

/**
 * A match's XP. `finished` is false for a player who left early (item 19): they keep what they
 * earned so far, without the finishing bonus.
 */
export function roundXp(r: { knockouts: number; score: number; won: boolean; seconds: number; finished?: boolean; firstWin?: boolean; vip?: boolean; friends?: boolean; spotlight?: boolean; healed?: number; custom?: boolean }): { total: number; parts: [string, number][] } {
  if (r.custom) {
    // A custom match pays half, with no daily bonuses to be had in it (AAA audit 7.20).
    const full = roundXp({ ...r, custom: false, firstWin: false, spotlight: false });
    const half = full.parts.map(([name, n]): [string, number] => [name, math.floor(n * CUSTOM_XP)]);
    let sum = 0;
    for (const [, n] of half) sum += n;
    return { total: sum, parts: half };
  }
  const parts: [string, number][] = [];
  parts.push(['Played', 60 + math.floor(math.min(r.seconds, 900) / 15) * 4]);
  if (r.knockouts > 0) parts.push(['Knockouts', math.min(r.knockouts, 40) * 15]);
  const healing = healXp(r.healed ?? 0);
  if (healing > 0) parts.push(['Healing', healing]);
  if (r.score > 0) parts.push(['Objective', math.min(math.floor(r.score), 300)]);
  if (r.finished !== false) parts.push(['Finished', FINISH_XP]);
  if (r.won) parts.push(['Victory', 150]);
  if (r.won && r.firstWin) parts.push(['First win today', FIRST_WIN_XP]);
  if (r.spotlight) parts.push(['Hero of the day', SPOTLIGHT_XP]);
  // Played with a friend (UX audit S18): a small bonus on the match, before VIP.
  if (r.friends) {
    let base = 0;
    for (const [, n] of parts) base += n;
    parts.push(['Friends bonus', math.floor(base * FRIENDS_XP)]);
  }
  if (r.vip) {
    let base = 0;
    for (const [, n] of parts) base += n;
    parts.push(['VIP bonus', math.floor(base * VIP_XP)]);
  }
  let total = 0;
  for (const [, n] of parts) total += n;
  return { total, parts };
}

// ---------------------------------------------------------------- season track

export const SEASON_NAME = 'Season 1: Harvest Moon';
export const SEASON_TIERS = 40;
/** Which season this is, and when it ends (os.time; 1 March 2027, 00:00 UTC). Item 26. */
export const SEASON_ID = 1;
export const SEASON_ENDS = 1803859200;

/**
 * The Golden Road (launch phase 8, item 168): owners of the season pass also get these, one on
 * every fifth tier, on top of the free road. Cosmetic only, like everything for sale.
 */
export const PREMIUM_ROAD: TierReward[] = [
  { tier: 5, item: 'hat_viking' },
  { tier: 10, item: 'pack_pumpkin' },
  { tier: 15, item: 'jt_petals' },
  { tier: 20, item: 'ws_frost' },
  { tier: 25, item: 'face_stars' },
  { tier: 30, item: 'pack_radio' },
  { tier: 35, item: 'pat_mint' },
  { tier: 40, item: 'pack_golden' },
];
/** Members of the game's Roblox group get this name card (item 165). */
export const GROUP_ITEM = 'card_pumpkin';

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

export type ChallengeStat = 'knockouts' | 'wins' | 'rounds' | 'objective' | 'jetTime' | 'slides' | 'eggs';

export interface ChallengeDef {
  id: string;
  stat: ChallengeStat;
  goal: number;
  text: string;
  xp: number;
  /** Where it can be done, when that isn't every mode (UX audit P10). */
  where?: string;
}

const POINTS_WHERE = CITY_OPEN
  ? 'Points come from knockouts in the brawls and pen fights, egg captures in the heist, and the stink egg in Bad Egg'
  : 'Points come from knockouts in the brawls and pen fights, and egg captures in the heist';
/** Flying and sliding are for the farm: the city has neither. */
const FARM_WHERE = CITY_OPEN ? 'In any mode on the farm: there are no jetpacks in the city' : undefined;

export const CHALLENGES: ChallengeDef[] = [
  { id: 'ko10', stat: 'knockouts', goal: 10, text: 'Knock out 10 opponents', xp: 300 },
  { id: 'ko25', stat: 'knockouts', goal: 25, text: 'Knock out 25 opponents', xp: 600 },
  { id: 'win1', stat: 'wins', goal: 1, text: 'Win a round', xp: 300 },
  { id: 'win3', stat: 'wins', goal: 3, text: 'Win 3 rounds', xp: 700 },
  { id: 'play3', stat: 'rounds', goal: 3, text: 'Play 3 rounds', xp: 250 },
  { id: 'obj100', stat: 'objective', goal: 100, text: 'Score 100 objective points', xp: 400, where: POINTS_WHERE },
  { id: 'jet60', stat: 'jetTime', goal: 60, text: 'Fly for 60 seconds', xp: 250, where: FARM_WHERE },
  { id: 'slide20', stat: 'slides', goal: 20, text: 'Slide 20 times', xp: 250, where: FARM_WHERE },
  // Only once the city is open to everyone (citygate.ts): nobody is asked to play a mode they can't see.
  ...(CITY_OPEN ? [{ id: 'eggs3', stat: 'eggs' as const, goal: 3, text: 'Set or stop 3 stink eggs', xp: 400, where: 'In Bad Egg, in the city' }] : []),
];

/** Weekly challenges (item 23): bigger goals, a week to finish them, for anyone who can't play daily. */
export const WEEKLY: ChallengeDef[] = [
  { id: 'w_ko75', stat: 'knockouts', goal: 75, text: 'Knock out 75 opponents this week', xp: 1500 },
  { id: 'w_win8', stat: 'wins', goal: 8, text: 'Win 8 rounds this week', xp: 1500 },
  { id: 'w_play12', stat: 'rounds', goal: 12, text: 'Play 12 rounds this week', xp: 1200 },
  { id: 'w_obj500', stat: 'objective', goal: 500, text: 'Score 500 objective points this week', xp: 1500, where: POINTS_WHERE },
  { id: 'w_jet300', stat: 'jetTime', goal: 300, text: 'Fly for 5 minutes this week', xp: 1000, where: FARM_WHERE },
  { id: 'w_slide80', stat: 'slides', goal: 80, text: 'Slide 80 times this week', xp: 1000, where: FARM_WHERE },
  ...(CITY_OPEN ? [{ id: 'w_eggs12', stat: 'eggs' as const, goal: 12, text: 'Set or stop 12 stink eggs this week', xp: 1500, where: 'In Bad Egg, in the city' }] : []),
];

/** The week number (weeks start on Monday, 00:00 UTC). Day 0 (1 Jan 1970) was a Thursday. */
export function weekOf(day: number): number {
  return math.floor((day + 3) / 7);
}

/** Two weekly challenges for a week, the same for everyone. */
export function weeklyFor(week: number): ChallengeDef[] {
  const a = WEEKLY[week % WEEKLY.size()];
  const b = WEEKLY[(week + 2) % WEEKLY.size()];
  return [a, b];
}

/** When today's challenges and this week's challenges are replaced (os.time). Item 22. */
export function resetTimes(now: number): { daily: number; weekly: number } {
  const day = math.floor(now / 86400);
  return { daily: (day + 1) * 86400, weekly: ((weekOf(day) + 1) * 7 - 3) * 86400 };
}

/** Today's three for this player: the day's set, with their one swap if they made it (UX audit P9). */
export function todaysChallenges(prof: Profile): ChallengeDef[] {
  const list = challengesFor(prof.day);
  if (prof.rerollDay !== prof.day) return list;
  const [from, to] = prof.reroll.split('>') as [string, string | undefined];
  const swap = CHALLENGES.find((c) => c.id === to);
  return swap ? list.map((c) => (c.id === from ? swap : c)) : list;
}

/** What a challenge would be swapped for: one of a kind not already in today's three. */
export function rerollFor(list: ChallengeDef[], from: string, day: number): ChallengeDef | undefined {
  const pool = CHALLENGES.filter((c) => !list.some((o) => o.stat === c.stat));
  if (!list.some((c) => c.id === from) || pool.size() === 0) return undefined;
  return pool[day % pool.size()];
}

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
  /** This week's challenges (item 23): the week, progress by id, and finished ids. */
  week: number;
  wprogress: Record<string, number>;
  wdone: string[];
  /** The last day a first-win bonus was paid (item 24). */
  firstWinDay: number;
  /** Lifetime numbers for the Locker (item 25). */
  stats: LifetimeStats;
  /** Golden Road tiers already given (item 168). */
  premiumClaimed: number;
  /** The last season whose end screen was shown (item 26). */
  seasonSeen: number;
  /** Robux purchases already granted, by receipt id, newest last (item 174). */
  receipts: string[];
  /** Friends this player brought in who finished a match (item 162). */
  referrals: number;
  /** One swapped daily challenge a day (UX audit P9): the day, and "from>to" challenge ids. */
  rerollDay: number;
  reroll: string;
  /** Saved looks (UX audit P17): up to OUTFITS, each as shared/wardrobe.ts packs them. */
  outfits: string[];
  /** How far you've come with each hero (AAA audit 5.19), by animal id. */
  heroes: Record<string, HeroRecord>;
  /** The last day the hero of the day's bonus was paid (5.20). */
  spotlightDay: number;
  /** Saved weapon pairs by hero (6.7), each as shared/arsenal.ts packs them. */
  pairs: Record<string, string[]>;
  /** What each hero wears (AAA audit 9.5), by animal id. `equipped` is the last look put together. */
  looks: Record<string, Partial<Record<Slot, string>>>;
  /** Items marked as favourites, and whether to wear a different one each match (9.7, 9.8). */
  favourites: string[];
  shuffle: boolean;
  /** Items got and not looked at yet (9.7). */
  fresh: string[];
  /** The Locker's item filter, "owned:2": which items, and which rarity (9.7). */
  filter: string;
  /** Season rewards already yours and waiting to be opened (9.11): "t5" on the road, "g5" on the Golden Road. */
  waiting: string[];
  /** Bonus feed sacks given for levels past the season road (9.18). */
  bonusGiven: number;
  /** The last matches, newest first, each as shared/wardrobe.ts packs them (9.21). */
  recent: string[];
}

export interface LifetimeStats {
  knockouts: number;
  assists: number;
  wins: number;
  matches: number;
  /** Knockouts by weapon id. */
  weapons: Record<string, number>;
  /** Matches by animal. */
  animals: Record<string, number>;
  /** Shots fired and landed, for accuracy, and the most knockouts in one match (AAA audit 9.21). */
  shots: number;
  hits: number;
  best: number;
}

/** How many receipts a profile remembers; Roblox retries a receipt within days, not hundreds of purchases. */
export const RECEIPTS_KEPT = 100;

function cleanCounts(raw: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (typeIs(raw, 'table'))
    for (const [k, v] of pairs(raw as Record<string, unknown>)) if (typeIs(k, 'string') && typeIs(v, 'number') && v === v) out[k] = math.clamp(math.floor(v), 0, 1e9);
  return out;
}

/** The biggest entry of a count table (favourite weapon or animal), or undefined. */
export function favourite(counts: Record<string, number>): string | undefined {
  let best: string | undefined;
  let n = 0;
  for (const [k, v] of pairs(counts)) if (v > n || (v === n && best !== undefined && k < best)) {
    best = k;
    n = v;
  }
  return best;
}

export function newProfile(): Profile {
  return {
    xp: 0,
    owned: items.filter((i) => i.starter).map((i) => i.id),
    equipped: {},
    // The first is promised for finishing a match (shared/firstmatches.ts).
    sacks: 0,
    claimed: 0,
    day: 0,
    progress: {},
    done: [],
    matches: 0,
    tips: [],
    week: 0,
    wprogress: {},
    wdone: [],
    firstWinDay: 0,
    stats: { knockouts: 0, assists: 0, wins: 0, matches: 0, weapons: {}, animals: {}, shots: 0, hits: 0, best: 0 },
    premiumClaimed: 0,
    seasonSeen: 0,
    receipts: [],
    referrals: 0,
    rerollDay: 0,
    reroll: '',
    outfits: [],
    heroes: {},
    spotlightDay: 0,
    pairs: {},
    looks: {},
    favourites: [],
    shuffle: false,
    fresh: [],
    filter: '',
    waiting: [],
    bonusGiven: 0,
    recent: [],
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
  const look = (from: unknown): Partial<Record<Slot, string>> => {
    const out: Partial<Record<Slot, string>> = {};
    if (typeIs(from, 'table'))
      for (const [slot, id] of pairs(from as Record<string, unknown>)) {
        const it = typeIs(id, 'string') ? byId.get(id) : undefined;
        if (it && it.slot === slot && owned.has(it.id)) out[it.slot] = it.id;
      }
    return out;
  };
  p.equipped = look(r.equipped);
  // From before each hero had an outfit (AAA audit 9.5): they all keep the one look there was.
  const looks = (typeIs(r.looks, 'table') ? r.looks : {}) as Record<string, unknown>;
  for (const id of ANIMAL_IDS) p.looks[id] = look(typeIs(looks[id], 'table') ? looks[id] : r.equipped);
  if (typeIs(r.progress, 'table'))
    for (const [id, n] of pairs(r.progress as Record<string, unknown>)) if (typeIs(id, 'string') && typeIs(n, 'number')) p.progress[id] = n;
  if (typeIs(r.done, 'table')) for (const id of r.done as unknown[]) if (typeIs(id, 'string')) p.done.push(id);
  if (typeIs(r.matches, 'number')) p.matches = math.clamp(math.floor(r.matches), 0, 1e7);
  // Profiles from before the count: anyone with XP has played, so isn't shown the first-match help.
  else if (p.xp > 0) p.matches = 10;
  if (typeIs(r.tips, 'table'))
    for (const id of r.tips as unknown[]) if (isTipId(id) && !p.tips.includes(id)) p.tips.push(id);
  if (typeIs(r.week, 'number')) p.week = math.floor(r.week);
  p.wprogress = cleanCounts(r.wprogress);
  if (typeIs(r.wdone, 'table')) for (const id of r.wdone as unknown[]) if (typeIs(id, 'string')) p.wdone.push(id);
  if (typeIs(r.firstWinDay, 'number')) p.firstWinDay = math.floor(r.firstWinDay);
  if (typeIs(r.stats, 'table')) {
    const s = r.stats as unknown as Record<string, unknown>;
    for (const k of ['knockouts', 'assists', 'wins', 'matches', 'shots', 'hits', 'best'] as const) {
      const v = s[k];
      if (typeIs(v, 'number') && v === v) p.stats[k] = math.clamp(math.floor(v), 0, 1e9);
    }
    p.stats.weapons = cleanCounts(s.weapons);
    p.stats.animals = cleanCounts(s.animals);
  }
  if (typeIs(r.premiumClaimed, 'number')) p.premiumClaimed = math.clamp(math.floor(r.premiumClaimed), 0, SEASON_TIERS);
  if (typeIs(r.seasonSeen, 'number')) p.seasonSeen = math.floor(r.seasonSeen);
  if (typeIs(r.receipts, 'table')) for (const id of r.receipts as unknown[]) if (typeIs(id, 'string')) p.receipts.push(id);
  while (p.receipts.size() > RECEIPTS_KEPT) p.receipts.remove(0);
  if (typeIs(r.referrals, 'number')) p.referrals = math.clamp(math.floor(r.referrals), 0, 1e6);
  if (typeIs(r.rerollDay, 'number')) p.rerollDay = math.floor(r.rerollDay);
  if (typeIs(r.reroll, 'string') && r.reroll.size() <= 40) p.reroll = r.reroll;
  if (typeIs(r.outfits, 'table'))
    for (const o of r.outfits as unknown[]) if (p.outfits.size() < OUTFITS) p.outfits.push(typeIs(o, 'string') && o.size() <= 600 ? o : '');
  if (typeIs(r.heroes, 'table')) {
    const saved = r.heroes as unknown as Record<string, unknown>;
    for (const id of ANIMAL_IDS) {
      const h = saved[id];
      if (!typeIs(h, 'table')) continue;
      const n = cleanCounts(h);
      p.heroes[id] = { time: n.time ?? 0, matches: n.matches ?? 0, wins: n.wins ?? 0, kos: n.kos ?? 0 };
    }
  }
  // From before heroes had a record: the matches already played with each count.
  else for (const id of ANIMAL_IDS) if ((p.stats.animals[id] ?? 0) > 0) p.heroes[id] = { ...newHeroRecord(), matches: p.stats.animals[id] };
  if (typeIs(r.spotlightDay, 'number')) p.spotlightDay = math.floor(r.spotlightDay);
  if (typeIs(r.pairs, 'table')) {
    const saved = r.pairs as unknown as Record<string, unknown>;
    for (const id of ANIMAL_IDS) if (saved[id] !== undefined) p.pairs[id] = cleanPairs(saved[id]);
  }
  const idList = (from: unknown): string[] => {
    const out: string[] = [];
    if (typeIs(from, 'table')) for (const id of from as unknown[]) if (typeIs(id, 'string') && owned.has(id) && !out.includes(id)) out.push(id);
    return out;
  };
  p.favourites = idList(r.favourites);
  p.fresh = idList(r.fresh);
  p.shuffle = r.shuffle === true;
  if (typeIs(r.filter, 'string') && r.filter.size() <= 20) p.filter = r.filter;
  if (typeIs(r.waiting, 'table'))
    for (const w of r.waiting as unknown[]) if (typeIs(w, 'string') && w.size() <= 4 && p.waiting.size() < SEASON_TIERS * 2) p.waiting.push(w);
  if (typeIs(r.bonusGiven, 'number')) p.bonusGiven = math.clamp(math.floor(r.bonusGiven), 0, 1e6);
  if (typeIs(r.recent, 'table'))
    for (const m of r.recent as unknown[]) if (typeIs(m, 'string') && m.size() <= 80 && p.recent.size() < 10) p.recent.push(m);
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
  challenges: { id: string; text: string; goal: number; xp: number; progress: number; done: boolean; where?: string }[];
  /** This week's challenges (item 23). */
  weekly: { id: string; text: string; goal: number; xp: number; progress: number; done: boolean }[];
  /** Season pass and VIP pass owned (items 168, 170). */
  seasonPass: boolean;
  vip: boolean;
}
