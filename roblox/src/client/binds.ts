import { UserInputService } from '@rbxts/services';
import { BIND_ACTIONS, type BindAction } from 'shared/settings';
import { playerSettings } from './settings';
import { bindName, inputKind, keyName, labelIn, usingPad } from './holding';
import { padName } from './padnames';

export { inputKind, keyName, padName, usingPad };

/**
 * One place that knows which key does what (plan 9.20): the player's own keys, mouse buttons and
 * controller buttons (each action may have two keys: AAA audit 10.5 to 10.7), and the on-screen touch buttons (ui/touch.ts), which press
 * actions directly. Scripts ask actionDown('jet') or listen with onAction('reload', fn) and
 * never look at keys themselves.
 */
const KEYCODES = Enum.KeyCode.GetEnumItems();
const byName = new Map<string, Enum.KeyCode>();
for (const k of KEYCODES) byName.set(k.Name, k);

const held = new Set<BindAction>();
const listeners = new Map<BindAction, (() => void)[]>();

/** Is the key or mouse button of this name held? */
function nameDown(name: string): boolean {
  if (name === '') return false;
  if (name === 'MouseButton1') return UserInputService.IsMouseButtonPressed(Enum.UserInputType.MouseButton1);
  if (name === 'MouseButton2') return UserInputService.IsMouseButtonPressed(Enum.UserInputType.MouseButton2);
  if (name === 'MouseButton3') return UserInputService.IsMouseButtonPressed(Enum.UserInputType.MouseButton3);
  const key = byName.get(name);
  return key !== undefined && UserInputService.IsKeyDown(key);
}

/** The controller button for `action`, if it has one (the player can move them: item 86). */
export function padFor(action: BindAction): Enum.KeyCode | undefined {
  const name = playerSettings().pad[action];
  return name !== undefined ? byName.get(name) : undefined;
}

/** Does this input press `action`? */
export function isAction(input: InputObject, action: BindAction): boolean {
  const name = bindName(input);
  if (name === undefined) return false;
  const s = playerSettings();
  return name === s.keys[action] || name === s.keys2[action] || name === s.pad[action];
}

/** Does this key or button belong to some action other than the jetpack's jump? */
export function takenElsewhere(name: string): boolean {
  const s = playerSettings();
  return BIND_ACTIONS.some((a) => a !== 'jet' && (s.keys[a] === name || s.keys2[a] === name || s.pad[a] === name));
}

/** Is `action` held right now (key, controller button or touch button)? */
export function actionDown(action: BindAction): boolean {
  if (inputGate.blocked) return false;
  if (held.has(action)) return true;
  if (UserInputService.GetFocusedTextBox() !== undefined) return false;
  const s = playerSettings();
  if (nameDown(s.keys[action]) || nameDown(s.keys2[action])) return true;
  const pad = padFor(action);
  return pad !== undefined && UserInputService.IsGamepadButtonDown(Enum.UserInputType.Gamepad1, pad);
}

/** Run `fn` each time `action` is pressed. */
export function onAction(action: BindAction, fn: () => void): void {
  const list = listeners.get(action) ?? [];
  list.push(fn);
  listeners.set(action, list);
}

/**
 * The mouse pointer is out (a menu is open, or the free-mouse key is held): clicks go to
 * buttons, not the trigger. Set each frame by hud.ts.
 */
export const cursorStatus = { free: false };

/** While true (photo mode), game actions and held keys are ignored; only photo mode's own key still works. */
export const inputGate = { blocked: false };

function fire(action: BindAction): void {
  if (inputGate.blocked && action !== 'photo') return;
  for (const fn of listeners.get(action) ?? []) task.spawn(fn);
}

/** For on-screen buttons: press and hold, or let go of, an action. */
export function setHeld(action: BindAction, on: boolean): void {
  if (on && !held.has(action)) fire(action);
  if (on) held.add(action);
  else held.delete(action);
}

/** The name of the player's key for an action (see holding.ts). */
export function keyLabel(action: BindAction): string {
  return labelIn(playerSettings(), action);
}

export function startBinds(): void {
  UserInputService.InputBegan.Connect((input, processed) => {
    if (processed) return;
    // With the pointer out, clicks are for the menus.
    if (cursorStatus.free && input.UserInputType.Name.find('MouseButton')[0] !== undefined) return;
    for (const [action] of listeners) if (isAction(input, action)) fire(action);
  });
}
