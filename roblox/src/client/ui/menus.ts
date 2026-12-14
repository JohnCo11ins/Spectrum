import { remote } from 'shared/net';

/**
 * Which full-screen menus are open, in a module of its own so any screen can ask without
 * importing the menu itself (the lobby steps aside for them: UI audit C21).
 */
export const lockerStatus = { open: false };
export const settingsStatus = { open: false };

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
