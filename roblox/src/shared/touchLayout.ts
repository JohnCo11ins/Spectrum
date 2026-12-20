import type { TouchButton } from './settings';

/**
 * Where the game puts each touch button, in design pixels (John, Dec 2026: the phone screen was
 * trying to do too much). Under the right thumb there is only FIRE, with JET above it, the hero's
 * ability to its left and AIM between the two, the smallest. JET and the ability come second to FIRE.
 * Everything else waits in the drawer behind MORE until the player gives it a place of its own.
 *
 * Plain numbers, so test/touch.test.ts can check that nothing overlaps.
 */
export interface TouchHome {
  /** A share of the screen's width and height, then pixels from there, to the button's middle. */
  sx: number;
  x: number;
  sy: number;
  y: number;
  size: number;
}

const corner = (x: number, y: number, size: number): TouchHome => ({ sx: 1, x, sy: 1, y, size });
const top = (x: number): TouchHome => ({ sx: 0, x, sy: 0, y: 88, size: 54 });

export const TOUCH_HOMES: Record<TouchButton, TouchHome> = {
  fire: corner(-80, -80, 104),
  jet: corner(-80, -182, 60),
  ability: corner(-180, -70, 60),
  aim: corner(-156, -156, 50),
  // Where these land if they are brought out of the drawer: round the outside of the four above.
  slide: corner(-264, -66, 60),
  cycle: corner(-272, -152, 60),
  reload: corner(-258, -236, 60),
  melee: corner(-176, -262, 60),
  ping: corner(-340, -130, 54),
  flare: corner(-330, -200, 54),
  fire2: { sx: 0, x: 92, sy: 0.37, y: 0, size: 92 },
  view: top(104),
  hero: top(166),
  chat: top(228),
  emote: top(290),
  scores: top(352),
  level: top(414),
};

/** MORE, at the left edge: under the round map, above your health, clear of where the thumb steers. */
export const MORE_HOME: TouchHome = { sx: 0, x: 38, sy: 0.56, y: 0, size: 50 };

/** Nothing the game shrinks for a small phone goes below this (about 35 points: John asked for small buttons). */
const SMALLEST = 44;

/** A button's usual size on this screen; `k` is below 1 on small phones (UX audit C14). */
export function homeSize(size: number, k: number): number {
  return math.max(size * k, math.min(size, SMALLEST));
}

/** What each button does, said beside it in the drawer: short enough for one line. */
export const TOUCH_SAYS: Record<TouchButton, string> = {
  fire: 'Shoot',
  fire2: 'Shoot, left thumb',
  jet: 'Jump and fly',
  aim: 'Look closer',
  ability: 'Your hero’s power',
  slide: 'Hold while running',
  reload: 'Fill up early',
  cycle: 'Change weapon',
  melee: 'Hit someone close',
  ping: 'Mark a spot',
  flare: 'Throw a flare',
  view: 'Change the camera',
  hero: 'Change your hero',
  chat: 'Quick message',
  emote: 'Dance or wave',
  scores: 'See the scoreboard',
  level: 'Even out the view',
};

/** The drawer's panel: rows of two, so it stays left of the crosshair, `up` from the bottom edge, clear of the buttons along the top. */
export const DRAWER = { x: 76, pad: 8, cellW: 188, cellH: 46, gap: 4, foot: 38, up: 8 };
export function drawerSize(n: number): { cols: number; w: number; h: number } {
  const cols = n > 12 ? 3 : 2;
  const rows = math.ceil(n / cols);
  return {
    cols,
    w: DRAWER.pad * 2 + cols * DRAWER.cellW + (cols - 1) * DRAWER.gap,
    h: DRAWER.pad * 2 + rows * (DRAWER.cellH + DRAWER.gap) + DRAWER.foot,
  };
}
