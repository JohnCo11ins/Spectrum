/**
 * Running the live game (launch phase 9): badges, the in-game news board and who may moderate.
 */

/**
 * Badges (item 198). Each needs an id from the Creator Hub (Engagement, Badges); 0 means not
 * created yet, and nothing is awarded.
 */
export const BADGES = {
  firstMatch: { id: 0, name: 'Fresh from the Coop', how: 'Finish your first match' },
  firstWin: { id: 0, name: 'Top of the Pecking Order', how: 'Win a match' },
  jetKnockout: { id: 0, name: 'Air Strike', how: 'Knock out an opponent while flying your jetpack' },
  level10: { id: 0, name: 'Seasoned Farmhand', how: 'Reach level 10' },
  eggCapture: { id: 0, name: 'Egg Thief', how: 'Bring the enemy golden egg home' },
} as const;
export type BadgeKey = keyof typeof BADGES;

/** The news board in the lobby (item 190): newest first. Add an entry with each update. */
export const NEWS: { version: string; date: string; lines: string[] }[] = [
  {
    version: '1.0',
    date: 'Launch',
    lines: [
      'Welcome to Cluckstorm! Six heroes, twelve farm weapons and a jetpack each.',
      'Last Chopper Out: hold the hill against the Rotters until help lands.',
      'Weekly challenges, a season road and your stats, all in the Locker.',
      'Play with friends: invite teammates after a match, or make a custom match with a code.',
    ],
  },
];

/**
 * People who may use the moderation commands (item 180), by Roblox user id, besides the game's
 * owner (or, for a group game, its members ranked 254 and up). Empty until someone else helps.
 */
export const MODERATORS: number[] = [];

/** Reasons a player can pick when reporting someone (item 179). */
export const REPORT_REASONS = ['Cheating', 'Bad name or avatar', 'Bullying', 'Other'] as const;
