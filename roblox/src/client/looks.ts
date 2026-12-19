import { Players } from '@rbxts/services';
import type { AnimalId } from 'shared/animals';
import { slotAttr, type Slot } from 'shared/cosmetics';
import { lookFor } from 'shared/wardrobe';
import { latestProfile } from './onboarding';

/**
 * What each of your heroes has on, for the stage, the Locker and the outfit pictures (AAA audit
 * 9.5), with anything being tried on over the top (9.1). Other players' looks travel as attributes.
 */

/** Being tried on now, by slot: yours or not, only you see it. */
export const trying = new Map<Slot, string>();

export function heroWears(hero: AnimalId, slot: Slot): string | undefined {
  const v = latestProfile.view;
  if (v) return lookFor(v.profile, hero)[slot];
  const worn = Players.LocalPlayer.GetAttribute(slotAttr(slot));
  return typeIs(worn, 'string') ? worn : undefined;
}

/** The same, with what is being tried on. */
export function heroShows(hero: AnimalId, slot: Slot): string | undefined {
  return trying.get(slot) ?? heroWears(hero, slot);
}
