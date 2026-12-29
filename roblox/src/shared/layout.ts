/** Sums for menus that must fit however many things are in them. Plain numbers, so they can be tested. */

/** The hero column in the picker: room kept above it, and below for the loadout strip (170 tall, 10 up) and a gap. */
export const HEROES_TOP = 78;
export const HEROES_FOOT = 190;
/** The height every menu is laid out for (ui/style.ts scales it to the real screen). */
const CANVAS_HEIGHT = 720;

/** How far apart the picker's hero cards sit and how tall each is, for `count` heroes. */
export function heroRows(count: number): [number, number] {
  const room = CANVAS_HEIGHT - HEROES_TOP - HEROES_FOOT;
  const pitch = math.min(100, math.floor(room / math.max(1, count)));
  return [pitch, pitch - 8];
}

/** The same on a phone's menu (shared/uifit.ts), where the heroes have the whole height under the title. */
export function phoneHeroRows(count: number, tall = 420): [number, number] {
  const pitch = math.min(72, math.floor((tall - 72) / math.max(1, count)));
  return [pitch, pitch - 6];
}
