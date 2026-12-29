/**
 * How big the menus are drawn for a screen (client/ui/style.ts), as plain numbers so the tests can check it.
 * Design pixels: a 1280×720 screen is drawn at scale 1.
 */

/** The widest and tallest menu (the Locker is 1120×640), with a little air either side. */
export const MENU_ROOM = { x: 1140, y: 640 } as const;

/**
 * The room a menu laid out for a phone needs (launch audit, phone menus): a phone held sideways is
 * only about 330 to 390 tall, so drawing the desktop menus on it made their words half size.
 */
export const PHONE_ROOM = { x: 760, y: 420 } as const;

/** A phone rather than a tablet: touch, and short whichever way it is held. */
export function phoneSized(x: number, y: number, touch: boolean): boolean {
  return touch && math.min(x, y) < 560;
}

/** The scale a phone menu is drawn at: as big as `room` allows, and never smaller than the rest of the game. */
export function phoneFit(x: number, y: number, room: { x: number; y: number } = PHONE_ROOM): number {
  return math.max(math.min(x / room.x, y / room.y), fitScale(x, y, true));
}

/** The scale at which the biggest menu just fits. */
export function menuFit(x: number, y: number): number {
  return math.min(x / MENU_ROOM.x, y / MENU_ROOM.y);
}

/**
 * The scale for a screen: smaller on phones, larger on 4K. On phones and tablets everything is drawn
 * about a third bigger, so buttons and text stay easy to hit and read (launch phase 3, items 101 and
 * 102), up to the size where the biggest menu still fits. Width counts too: on a 4:3 tablet the
 * Locker ran off both sides, its close button with it (launch audit 6).
 */
export function fitScale(x: number, y: number, touch: boolean): number {
  const k = math.clamp(math.min(x / 1280, y / 720), 0.5, 3);
  if (!touch) return k;
  return math.max(k, math.min(k * 1.35, menuFit(x, y)));
}
