import { UserInputService } from '@rbxts/services';
import { onSettings, playerSettings } from './settings';
import { setAway, startLevels } from './sound';

/** Starts the sound levels, and drops them while the game's window isn't in front (AAA audit 11.16). */
export function startMixer(): void {
  startLevels();
  let away = false;
  const show = () => setAway(away && playerSettings().quietAway);
  UserInputService.WindowFocusReleased.Connect(() => {
    away = true;
    show();
  });
  UserInputService.WindowFocused.Connect(() => {
    away = false;
    show();
  });
  onSettings(show);
}
