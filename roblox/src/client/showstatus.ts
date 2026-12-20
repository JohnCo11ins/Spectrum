import { Players } from '@rbxts/services';

/**
 * What the match's shows (client/cinema.ts, ui/lineup.ts) are doing, in a file of its own so the
 * HUD, the results and the kill cam can ask without importing them.
 */
export const cinemaStatus = {
  /** A title card, the lineup or a replay has the screen: the HUD and the corner buttons hide. */
  titleCard: false,
  /** The winners are on the podium: the results can come up (AAA audit 8.13). */
  podium: false,
  /** The card for the next farm is up (ui/nextfarm.ts). */
  nextFarm: false,
  /** The film set is in view (client/showstage.ts): a loading picture, the lineup or the podium. */
  stage: false,
};

/** Take the screen for a show, or give it back. The settings cog and the talk button step aside too. */
export function titleCard(on: boolean): void {
  cinemaStatus.titleCard = on;
  for (const name of ['Settings', 'Social']) {
    const g = Players.LocalPlayer.FindFirstChild('PlayerGui')?.FindFirstChild(name);
    if (g && g.IsA('ScreenGui')) g.Enabled = !on;
  }
}

/**
 * Rewards land the moment a match ends, when the replays have the screen. Hold them until the
 * winners are up (or there is no ending to wait for), so nothing covers the final blow.
 */
export function afterShows(state: Instance, fn: () => void): void {
  task.spawn(() => {
    // The reward can arrive a moment before the news that the match is over.
    task.wait(0.3);
    const since = os.clock();
    while (state.GetAttribute('phase') === 'ended' && !cinemaStatus.podium && Players.LocalPlayer.GetAttribute('InLobby') !== true && os.clock() - since < 15) task.wait(0.2);
    fn();
  });
}
