import { RunService, UserInputService, Workspace } from '@rbxts/services';
import { matchState } from 'shared/net';
import { padButton, type BindAction, type PlayerSettings } from 'shared/settings';
import { padName } from './padnames';

const STUDIO = RunService.IsStudio();

/**
 * What the player is holding, and what to call its keys. Apart from binds.ts and settings.ts,
 * which both need it: each importing the other stops the whole client from loading.
 */

/** Is a controller the last thing the player used? */
export function usingPad(): boolean {
  // Studio play-tests: the Workspace attribute DevPad reads every press as a controller's.
  if (STUDIO && Workspace.GetAttribute('DevPad') === true) return true;
  return UserInputService.GetLastInputType().Name.find('Gamepad')[0] !== undefined;
}

/** Keyboard and mouse, a controller, or a touch screen. Hints speak its words. */
export function inputKind(): 'keys' | 'pad' | 'touch' {
  // Studio play-tests: the Workspace attribute DevTouch reads every press as a thumb's.
  if (STUDIO && Workspace.GetAttribute('DevTouch') === true) return 'touch';
  if (UserInputService.GetLastInputType() === Enum.UserInputType.Touch) return 'touch';
  if (usingPad()) return 'pad';
  return UserInputService.TouchEnabled && !UserInputService.KeyboardEnabled ? 'touch' : 'keys';
}

/** Names people know their keys and mouse buttons by. Alt is Option on a Mac (UX audit M14). */
const PRETTY: Record<string, string> = {
  LeftShift: 'Shift', RightShift: 'Right Shift', LeftControl: 'Ctrl', RightControl: 'Right Ctrl', LeftAlt: 'Alt/Option', RightAlt: 'Right Alt',
  MouseButton1: 'Left click', MouseButton2: 'Right click', MouseButton3: 'Middle click', MouseBackButton: 'Mouse back',
  One: '1', Two: '2', Three: '3', Four: '4', Five: '5', Six: '6', Seven: '7', Eight: '8', Nine: '9', Zero: '0',
  CapsLock: 'Caps Lock', LeftBracket: '[', RightBracket: ']', Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Minus: '-', Equals: '=', BackSlash: '\\',
};

/** What to call a key or mouse button. */
export function keyName(key: string): string {
  return key === '' ? 'None' : PRETTY[key] ?? key;
}

/**
 * The name a key, mouse button or controller button is bound by: a key's own name, or
 * "MouseButton3" and the like, which Roblox reports as a kind of input instead of a key.
 */
export function bindName(input: InputObject): string | undefined {
  const t = input.UserInputType.Name;
  if (t === 'MouseButton1' || t === 'MouseButton2' || t === 'MouseButton3') return t;
  return input.KeyCode === Enum.KeyCode.Unknown ? undefined : input.KeyCode.Name;
}

/** The controller button for `action` right now: flares borrow one in Last Chopper Out. */
export function padNow(s: PlayerSettings, action: BindAction): string {
  return padButton(s.pad, action, matchState().GetAttribute('mode') === 'zombie_survival');
}

/**
 * A display name for the key `s` gives an action, for hints ("R to reload"): the controller
 * button instead while a controller is in use (item 108).
 */
export function labelIn(s: PlayerSettings, action: BindAction): string {
  if (usingPad()) {
    const b = padNow(s, action);
    if (b !== '') return padName(b);
  }
  return keyName(s.keys[action]);
}
