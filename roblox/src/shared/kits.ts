import { WEAPONS, type WeaponId } from './weapons';

/**
 * Hero kits (Dec 2026): every hero carries one main weapon and one pistol of their own, and nobody
 * picks weapons any more. The write-up behind the pairs: https://claude.ai/artifact/FXZyzWecmvZBmc2oDXNBtM
 *
 * Keyed by hero id as plain text, so a hero still being made (Maple, the farm vet) can have her
 * kit ready before her id joins the list of animals. Plain data, so the tests can check it.
 */
export type Kit = readonly [main: WeaponId, pistol: WeaponId];

export const HERO_KITS: Record<string, Kit> = {
  Chicken: ['EggLauncher', 'BeeZapper'],
  Pig: ['CornPopper', 'PumpkinLobber'],
  Cow: ['Thresher', 'BigThump'],
  Violet: ['Haybaler', 'ChiliSizzler'],
  Flint: ['PeaRailgun', 'SunflowerPip'],
  Maple: ['PatchCan', 'TurnipSeeker'],
  // The flare pistol can be carried like any other, and has a button of its own too: drawn, fired and put away.
  Celeste: ['StarCrossbow', 'DawnFlare'],
};

/** What each slot is called on the cards. */
export const KIT_SLOTS = ['MAIN', 'PISTOL'] as const;

/** What slot `i` of a kit is called: a hero with a heal on its own button has a heal there, not a pistol. */
export function slotName(kit: readonly WeaponId[], i: number): string {
  const id = kit[i];
  return id !== undefined && WEAPONS[id].healBurst !== undefined ? 'HEAL' : KIT_SLOTS[i] ?? '';
}

/** The heal a hero carries beside their main weapon, on a button of its own, if any. */
export function healOf(slots: readonly WeaponId[]): WeaponId | undefined {
  return slots.find((id) => WEAPONS[id].healBurst !== undefined);
}

/** Does this hero look after the team (Maple with the Patch Can, Celeste with her flares)? */
export function heals(hero: unknown): boolean {
  return typeIs(hero, 'string') && (HERO_KITS[hero]?.some((id) => WEAPONS[id].heal !== undefined) ?? false);
}

/** Anyone whose hero is unknown carries Eggbert's. */
export const FALLBACK_KIT: Kit = HERO_KITS.Chicken;

/** The two weapons `hero` carries, main first. */
export function kitOf(hero: unknown): Kit {
  return (typeIs(hero, 'string') && HERO_KITS[hero]) || FALLBACK_KIT;
}

/** The hero who carries `weapon`, if any. */
export function heroWith(weapon: WeaponId): string | undefined {
  for (const [hero, kit] of pairs(HERO_KITS)) if (kit.includes(weapon)) return hero as string;
  return undefined;
}

// ---- battle royale: crates upgrade your kit instead of handing out weapons ----

/** How much harder your weapons hit after a crate of each tier (Common to Legendary). The best one taken counts. */
export const KIT_BOOST = [0.05, 0.1, 0.15, 0.2] as const;
/** On the animal: the share of extra damage its kit does this life. */
export const KIT_BOOST_ATTR = 'KitBoost';

/** Damage times this for an attacker carrying `boost` (the attribute's value, anything else is none). */
export function boostShare(boost: unknown): number {
  return typeIs(boost, 'number') && boost > 0 ? 1 + math.min(boost, KIT_BOOST[KIT_BOOST.size() - 1]) : 1;
}
