import { UserInputService } from '@rbxts/services';
import type { BindAction, PlayerSettings } from 'shared/settings';
import { padName } from './padnames';

/**
 * What the player is holding, and what to call its keys. Apart from binds.ts and settings.ts,
 * which both need it: each importing the other stops the whole client from loading.
 */

/** Is a controller the last thing the player used? */
export function usingPad(): boolean {
  return UserInputService.GetLastInputType().Name.find('Gamepad')[0] !== undefined;
}

/** Keyboard and mouse, a controller, or a touch screen. Hints speak its words. */
export function inputKind(): 'keys' | 'pad' | 'touch' {
  if (UserInputService.GetLastInputType() === Enum.UserInputType.Touch) return 'touch';
  if (usingPad()) return 'pad';
  return UserInputService.TouchEnabled && !UserInputService.KeyboardEnabled ? 'touch' : 'keys';
}

/**
 * A display name for the key `s` gives an action, for hints ("R to reload"): the controller
 * button instead while a controller is in use (item 108).
 */
export function labelIn(s: PlayerSettings, action: BindAction): string {
  if (usingPad()) {
    const b = s.pad[action];
    if (b !== undefined && b !== '') return padName(b);
  }
  const name = s.keys[action];
  // Alt is Option on a Mac (UX audit M14).
  const pretty: Record<string, string> = { LeftShift: 'Shift', RightShift: 'Shift', Space: 'Space', LeftControl: 'Ctrl', LeftAlt: 'Alt/Option', RightAlt: 'Alt/Option' };
  return pretty[name] ?? name;
}
