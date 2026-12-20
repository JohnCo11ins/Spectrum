import type { Rng } from './rng';

/**
 * Battle royale loot (plan 10.03, 10.04). The farm's loot spots (FarmPlan.loot) hold feed
 * sacks, which heal and refill ammo, and crates of some tier. Since the hero kits (Dec 2026)
 * everyone keeps their own two weapons, so a crate upgrades them instead: they hit harder for
 * the rest of that life, more for a better tier (shared/kits.ts KIT_BOOST). Supply drops from
 * the crop-duster carry the best tiers. The server places and hands these out
 * (server/game/loot.ts); the client draws their glow (client/modefx.ts).
 */
export type LootKind = 'sack' | 'crate' | 'drop';
export type Tier = 0 | 1 | 2 | 3;

export const TIER_NAMES = ['Common', 'Rare', 'Epic', 'Legendary'];
/** Glow colour of each tier, as red, green, blue (0 to 255). */
export const TIER_RGB: [number, number, number][] = [
  [150, 220, 110],
  [90, 170, 255],
  [190, 110, 255],
  [255, 196, 50],
];
/** Health a feed sack gives back. */
export const SACK_HEAL = 40;
export const PICKUP_RADIUS = 6;
/** Seconds into the round of the first supply drop, then between drops. */
export const DROP_FIRST = 60;
export const DROP_EVERY = 75;
/** Once the twister is down to its last circles (stage 3 on), drops come this often (item 52). */
export const DROP_LATE = 35;
export const DROP_LATE_STAGE = 3;
/** How fast a supply drop floats down under its parachute, studs a second. */
export const DROP_FALL = 14;

export interface LootRoll {
  kind: LootKind;
  tier: Tier;
}

/** Odds for a crate's tier, out of 100: common, rare, epic, legendary. */
const CRATE_ODDS = [52, 30, 14, 4];

export function rollTier(rng: Rng, odds: number[] = CRATE_ODDS): Tier {
  let r = rng.next() * odds.reduce((a, b) => a + b, 0);
  for (let t = 0; t < odds.size(); t++) {
    r -= odds[t];
    if (r < 0) return t as Tier;
  }
  return 0;
}

/** What one loot spot on the farm holds. */
export function rollLoot(rng: Rng): LootRoll {
  if (rng.next() < 0.42) return { kind: 'sack', tier: 0 };
  const tier = rollTier(rng);
  return { kind: 'crate', tier };
}

/** A supply drop: always epic or legendary. */
export function rollDrop(rng: Rng): LootRoll {
  const tier = rollTier(rng, [0, 0, 65, 35]);
  return { kind: 'drop', tier };
}
