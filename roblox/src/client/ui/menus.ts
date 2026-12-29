import { Players, UserInputService } from '@rbxts/services';
import { matchState, remote } from 'shared/net';
import { topLayer } from 'shared/padstack';

/**
 * Which full-screen menus are open, in a module of its own so any screen can ask without
 * importing the menu itself (the lobby steps aside for them: UI audit C21).
 */
export const lockerStatus = { open: false };
/** `comfort`: the one-time comfort card is up over the lobby, so nothing may start behind it. */
export const settingsStatus = { open: false, comfort: false };

/** The custom match card is up over the lobby. */
export const customStatus = { open: false };

/** The scoreboard is up: the mouse wheel, arrow keys and right stick scroll it. */
export const boardStatus = { open: false };

/**
 * The menu buttons in the top-left corner (settings, Locker, photo). In a match they step aside
 * until the pointer is let out (UI audit D1): see hud.ts.
 */
export const cornerButtons: GuiObject[] = [];

/**
 * LB and RB step through a menu's tabs on a controller (UI audit E24): each menu registers how,
 * by its ScreenGui's name.
 */
export const padTabs = new Map<string, (dir: number) => void>();

/** Is this really on screen: it, everything it sits in, and its ScreenGui? */
export function onScreen(g: Instance): boolean {
  let x: Instance | undefined = g;
  while (x && x.IsA('GuiObject')) {
    if (!x.Visible) return false;
    x = x.Parent;
  }
  return x !== undefined && x.IsA('ScreenGui') && x.Enabled && x.Parent !== undefined;
}

/** A card, sign or question that a controller can be in: what it is, how high, and what B does there. */
export interface PadPopup {
  root: GuiObject;
  order: number;
  back?: () => void;
  when?: () => boolean;
}
const popups: PadPopup[] = [];

/**
 * Let a controller into a pop-up (launch audit 7). Every card with buttons says so here when it is
 * made, with the layer it draws on: while it is up and nothing is over it, the stick, D-pad and A
 * work its buttons, B does `back`, and whatever is behind it is left alone (ui/padnav.ts). One that
 * is destroyed drops out by itself; one that stays and hides can say when it counts with `when`.
 */
export function padPopup(root: GuiObject, order: number, back?: () => void, when?: () => boolean): void {
  for (let i = popups.size() - 1; i >= 0; i--) if (!popups[i].root.IsDescendantOf(game)) popups.remove(i);
  popups.push({ root, order, back, when });
}

/** Fighting: a card that comes up now mustn't take the stick and A away. It waits until you're out or the match is over. */
function midFight(): boolean {
  const me = Players.LocalPlayer;
  if (me.GetAttribute('InLobby') === true || matchState().GetAttribute('phase') !== 'live') return false;
  return (me.Character?.FindFirstChildOfClass('Humanoid')?.Health ?? 0) > 0;
}

/** The pop-up on top, if any is up. */
export function topPopup(): PadPopup | undefined {
  if (popups.size() === 0 || midFight()) return undefined;
  const i = topLayer(popups.map((p) => ({ order: p.order, open: p.root.IsDescendantOf(game) && onScreen(p.root) && (p.when === undefined || p.when()) })));
  return i >= 0 ? popups[i] : undefined;
}

/** B was pressed with a pop-up over a menu drawn at `order`: it is for the pop-up, and the menu stays. */
export function backIsForPopup(input: InputObject, order: number): boolean {
  return input.KeyCode === Enum.KeyCode.ButtonB && (topPopup()?.order ?? -1) > order;
}

/** B on a controller backs out of the pop-up on top. */
export function startPadBack(): void {
  UserInputService.InputBegan.Connect((input) => {
    if (input.KeyCode !== Enum.KeyCode.ButtonB) return;
    const back = topPopup()?.back;
    // Once every menu has heard this press, so the one behind still sees the pop-up and stays.
    if (back) task.defer(back);
  });
}

/** Leave the match for the lobby menu (UX audit K1, K2, E2); the lobby reopens when the server says so. */
export function backToLobby(): void {
  remote('ToLobby').FireServer();
}

/** The quick chat and emote wheel is up: the pointer is free, and the right stick turns the wheel, not the view. */
export const wheelStatus = { open: false };

/** Open or shut the scoreboard (set by boards.ts), for the phone's SCORES button. */
export const scoresPage: { toggle?: () => void } = {};

/** Open the Locker on one of its tabs (set by locker.ts). */
export const lockerPage: { show?: (tab: 'SEASON' | 'CHALLENGES' | 'LOCKER') => void } = {};
