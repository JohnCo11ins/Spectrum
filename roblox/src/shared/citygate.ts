/**
 * Who can see Bad Egg and its city. Closed, the published game offers it nowhere, except that the
 * game's owner can make a custom match of it and hand out the code: that is how real groups try it
 * before anyone else knows. Open it (after John says so) and it is a card in everyone's lobby.
 * Studio always shows it.
 */
export const CITY_OPEN: boolean = false;

/** Is it offered to everyone on this copy of the game? */
export const CITY_SHOWN: boolean = CITY_OPEN || game.GetService('RunService').IsStudio();

/** On a Player: may make a custom match of it while it is closed (server/game/ops.ts). */
export const CITY_TESTER = 'CityTester';

/** May somebody choose this mode for a custom match? */
export function mayChoose(mode: string, tester: boolean, shown = CITY_SHOWN): boolean {
  return mode !== 'bad_egg' || shown || tester;
}
