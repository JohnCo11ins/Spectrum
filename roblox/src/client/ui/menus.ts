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
