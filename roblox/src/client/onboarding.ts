import { remote } from 'shared/net';
import type { ProfileView } from 'shared/cosmetics';
import { isTipId, type TipId } from 'shared/onboarding';

/**
 * What this client knows about the player's experience (launch phase 2): matches finished and
 * the one-time tips already seen, from their profile. `known` stays false until it arrives.
 */
export const onboard = { known: false, matches: 0, tips: new Set<TipId>(), replay: false };

/** Run the coach again, from Settings (UX audit O11): it starts at the next chance in a match. */
export function replayCoach(): void {
  onboard.replay = true;
}

/** Remember that a one-time tip was shown (here at once, in the profile on the server). */
export function markTip(id: TipId): void {
  if (onboard.tips.has(id)) return;
  onboard.tips.add(id);
  remote('TipSeen').FireServer(id);
}

/** The newest profile, for screens that show a glance of it (the lobby, UX audit L21). */
export const latestProfile: { view?: ProfileView; serial: number } = { serial: 0 };

/** A profile arrived (client/ui/locker.ts owns the Profile remote and passes it on). */
export function onProfile(view: ProfileView | undefined): void {
  const prof = view?.profile;
  if (!prof) return;
  latestProfile.view = view;
  latestProfile.serial++;
  onboard.known = true;
  onboard.matches = typeIs(prof.matches, 'number') ? prof.matches : 0;
  if (typeIs(prof.tips, 'table')) for (const id of prof.tips) if (isTipId(id)) onboard.tips.add(id);
}
