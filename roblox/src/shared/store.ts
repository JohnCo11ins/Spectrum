/**
 * What the game sells (launch phase 8, items 167 to 176). The plan: cosmetics only, so nobody
 * can pay to win. Nothing for sale changes health, damage, speed, weapons or matchmaking, and
 * feed sacks (the random draw) are never sold, only earned by playing, so there are no paid
 * loot boxes.
 *
 * Each pass and product needs an id from the Creator Hub (Monetization, Passes and Developer
 * Products). An id of 0 means "not set up yet": the store shows it as coming soon and nothing
 * can be bought. Prices are set in the Creator Hub too; the store reads them from Roblox, so the
 * price shown before buying is always the real one.
 */

export type PassKey = 'seasonPass' | 'vip';

export interface PassDef {
  key: PassKey;
  /** Game pass id (0 until created). */
  id: number;
  name: string;
  blurb: string;
}

export const PASSES: PassDef[] = [
  {
    key: 'seasonPass',
    id: 0,
    name: 'Golden Road',
    blurb: 'Eight extra cosmetics on the season road, one every fifth tier. Earn them by playing; you keep the ones already reached.',
  },
  {
    key: 'vip',
    id: 0,
    name: 'Barnyard VIP',
    blurb: 'A gold star by your name and 10% more XP from every match. No combat advantage.',
  },
];

export interface PackDef {
  key: string;
  /** Developer product id (0 until created). */
  id: number;
  name: string;
  /** The items it gives (any already owned are skipped). */
  items: string[];
}

/** Cosmetic packs (item 169): a fixed set each, shown in full before buying, never random. */
export const PACKS: PackDef[] = [
  { key: 'pack_pirate', id: 0, name: 'Pirate Pack', items: ['hat_tricorn', 'face_patch', 'ws_royal', 'em_taunt'] },
  { key: 'pack_winter', id: 0, name: 'Winter Pack', items: ['hat_beanie', 'jt_snow', 'st_snow', 'pat_snowy', 'ws_frost'] },
  { key: 'pack_party', id: 0, name: 'Party Pack', items: ['hat_top', 'face_3d', 'ko_confetti', 'jt_sparkles', 'em_disco'] },
];

export function packById(productId: number): PackDef | undefined {
  if (productId === 0) return undefined;
  return PACKS.find((p) => p.id === productId);
}

/**
 * The game's Roblox group (item 165): members get the group name card. 0 until the group
 * exists; set it to the group's id.
 */
export const GROUP_ID = 0;
