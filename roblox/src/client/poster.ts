import { Players } from '@rbxts/services';
import { matchState } from 'shared/net';
import { pickerStatus } from './pickerStage';
import { preparePoster, showStage } from './showstage';

/**
 * The picture behind the first loading screen: the real heroes on the real farm (client/showstage.ts).
 * The loading screen (first/loading.client.ts) starts long before the game's models are here, so it
 * opens on a plain dark sheet; when everything on the set has arrived this puts the set up behind it
 * and says so with the Poster attribute, and the sheet clears. The loading screen covers the view
 * again before it sets Poster back to false, so the change to the lobby is never seen.
 */
const player = Players.LocalPlayer;

export function startPoster(): void {
  const gui = player.WaitForChild('PlayerGui').FindFirstChild('Loading');
  if (!gui) return;
  task.spawn(() => {
    // The lobby's stage sets its own light as it opens: go after it.
    const t0 = os.clock();
    while (!pickerStatus.open && os.clock() - t0 < 1.5) task.wait();
    const biome = matchState().GetAttribute('biome');
    preparePoster(typeIs(biome, 'string') ? biome : undefined, true);
    if (!showStage.settle(10)) return;
    if (!gui.Parent || player.GetAttribute('Poster') === false) return showStage.close();
    showStage.open();
    // The lobby is already up behind the sheet: out of the picture until the loading screen is done.
    const hidden: GuiObject[] = [];
    for (const g of (gui.Parent as PlayerGui).GetChildren())
      if (g !== gui && g.IsA('ScreenGui'))
        for (const c of g.GetChildren())
          if (c.IsA('GuiObject') && c.Visible) {
            c.Visible = false;
            hidden.push(c);
          }
    // A few frames for the grass and the light to come up.
    task.wait(0.35);
    player.SetAttribute('Poster', true);
    const put = () => {
      for (const c of hidden) c.Visible = true;
      hidden.clear();
      if (showStage.isPoster()) showStage.close();
    };
    player.GetAttributeChangedSignal('Poster').Once(put);
    gui.Destroying.Once(put);
  });
}
