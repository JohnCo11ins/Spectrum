import { UserInputService } from '@rbxts/services';
import type { BindAction } from 'shared/settings';
import { playerSettings } from './settings';
import { padName } from './padnames';

export { padName };

/**
 * One place that knows which key does what (plan 9.20): the player's own key bindings, the
 * fixed controller buttons, and the on-screen touch buttons (ui/touch.ts), which press
 * actions directly. Scripts ask actionDown('jet') or listen with onAction('reload', fn) and
 * never look at keys themselves.
 */
const KEYCODES = Enum.KeyCode.GetEnumItems();
const byName = new Map<string, Enum.KeyCode>();
for (const k of KEYCODES) byName.set(k.Name, k);

const held = new Set<BindAction>();
const listeners = new Map<BindAction, (() => void)[]>();

export function keyFor(action: BindAction): Enum.KeyCode | undefined {
  return byName.get(playerSettings().keys[action]);
}

/** The controller button for `action`, if it has one (the player can move them: item 86). */
export function padFor(action: BindAction): Enum.KeyCode | undefined {
  const name = playerSettings().pad[action];
  return name !== undefined ? byName.get(name) : undefined;
}

/** Is a controller the last thing the player used? */
export function usingPad(): boolean {
  return UserInputService.GetLastInputType().Name.find('Gamepad')[0] !== undefined;
}


/** What the player is holding: keyboard and mouse, a controller, or a touch screen. Hints speak its words. */
export function inputKind(): 'keys' | 'pad' | 'touch' {
  const t = UserInputService.GetLastInputType();
  if (t === Enum.UserInputType.Touch) return 'touch';
  if (usingPad()) return 'pad';
  return UserInputService.TouchEnabled && !UserInputService.KeyboardEnabled ? 'touch' : 'keys';
}

/** Does this input press `action`? */
export function isAction(input: InputObject, action: BindAction): boolean {
  if (input.KeyCode === Enum.KeyCode.Unknown) return false;
  return input.KeyCode === keyFor(action) || input.KeyCode === padFor(action);
}

/** Is `action` held right now (key, controller button or touch button)? */
export function actionDown(action: BindAction): boolean {
  if (inputGate.blocked) return false;
  if (held.has(action)) return true;
  if (UserInputService.GetFocusedTextBox() !== undefined) return false;
  const key = keyFor(action);
  if (key && UserInputService.IsKeyDown(key)) return true;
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

/**
 * A display name for the key bound to an action, for hints ("R to reload"): the controller
 * button instead while a controller is in use (item 108).
 */
export function keyLabel(action: BindAction): string {
  if (usingPad()) {
    const b = playerSettings().pad[action];
    if (b !== undefined && b !== '') return padName(b);
  }
  const name = playerSettings().keys[action];
  // Alt is Option on a Mac (UX audit M14).
  const pretty: Record<string, string> = { LeftShift: 'Shift', RightShift: 'Shift', Space: 'Space', LeftControl: 'Ctrl', LeftAlt: 'Alt/Option', RightAlt: 'Alt/Option' };
  return pretty[name] ?? name;
}

export function startBinds(): void {
  UserInputService.InputBegan.Connect((input, processed) => {
    if (processed) return;
    for (const [action] of listeners) if (isAction(input, action)) fire(action);
  });
}
