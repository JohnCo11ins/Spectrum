import { Players, RunService, UserInputService } from '@rbxts/services';
import { AutoQuality } from 'shared/autoquality';
import { matchState } from 'shared/net';
import { autoGraphics, isPhone, setAutoCap } from './fxbudget';
import { C } from './ui/style';
import { toast } from './ui/kit';

/** Watches the frame rate in a match and moves the automatic graphics level (shared/autoquality.ts). */
export function startAutoQuality(): void {
  const auto = new AutoQuality(isPhone());
  const state = matchState();
  const player = Players.LocalPlayer;
  let focused = true;
  let told = false;
  let frames = 0;
  let time = 0;
  UserInputService.WindowFocusReleased.Connect(() => (focused = false));
  UserInputService.WindowFocused.Connect(() => (focused = true));
  // The word that focus came back can go missing (seen in Studio), which would leave this off for good.
  // Input only reaches the window in front, so any press says the same.
  UserInputService.InputBegan.Connect(() => (focused = true));
  RunService.Heartbeat.Connect((dt) => {
    // Only real play counts: menus, a farm being built and a window in the background run at their own pace.
    if (!focused || state.GetAttribute('phase') !== 'live' || player.GetAttribute('InLobby') === true || !autoGraphics()) {
      frames = 0;
      time = 0;
      return;
    }
    frames++;
    time += dt;
    if (time < 1) return;
    const moved = auto.second(frames / time);
    frames = 0;
    time = 0;
    if (!moved) return;
    setAutoCap(auto.cap());
    if (moved === 'down' && !told) {
      told = true;
      toast('GRAPHICS LOWERED', 'This keeps the game smooth on this device. You can pick a level yourself in Settings.', C.warn);
    }
  });
}
