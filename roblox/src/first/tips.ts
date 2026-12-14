/**
 * Loading-screen and lobby tips: one list for both (UI audit A23, E26). It sits in
 * ReplicatedFirst and imports nothing, so the loading screen can read it before the rest of the
 * game arrives.
 */
export const TIPS = [
  'Slide down hills to build speed, then jet off the top.',
  'Splash weapons hit round corners: aim at their feet.',
  'Chickens fly highest, pigs slide fastest, cows take the most.',
  'Shoot the ground under you to egg-jump.',
  'Hold Tab in a round to see the scoreboard.',
  'Press H to change your hero and loadout.',
  'Press K in a round for photo mode.',
  'Run your jetpack dry and it overheats: land to cool it down.',
  'Stay out of a fight for 5 seconds and you heal by yourself.',
  'Hold Alt (Option on a Mac) to free the mouse pointer mid-match.',
  'Pick a weapon in the loadout to see it fire.',
  'Your settings are under the cog at the top left.',
];

/** A tip other than `last`, so the same one never shows twice in a row. */
export function nextTip(last?: string): string {
  let pick = TIPS[math.random(0, TIPS.size() - 1)];
  while (pick === last && TIPS.size() > 1) pick = TIPS[math.random(0, TIPS.size() - 1)];
  return pick;
}
