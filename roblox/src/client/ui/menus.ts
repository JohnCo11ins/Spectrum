import { remote } from 'shared/net';

/**
 * Which full-screen menus are open, in a module of its own so any screen can ask without
 * importing the menu itself (the lobby steps aside for them: UI audit C21).
 */
export const lockerStatus = { open: false };
/** `comfort`: the one-time comfort card is up over the lobby, so nothing may start behind it. */
export const settingsStatus = { open: false, comfort: false };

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
