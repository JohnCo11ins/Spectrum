/**
 * The railgun scope's state (scope.ts drives it), in a file of its own with no imports so the
 * sky, the camera and the view model can read it without an import loop.
 * `raise` (0..1): the gun lifting to the eye; `lens` (0..1): the scope tube and glass in view.
 */
export const scopeStatus = { raise: 0, lens: 0, wanted: false };

/** The field of view once fully scoped; the scope tube is sized for it. */
export const SCOPE_FOV = 14;

/**
 * Taps of the phone's SCOPE button (touch.ts): each one turns aiming on or off (aimarc.ts),
 * since phones have no right mouse button and the fire button sits where a second finger would.
 */
export const touchAim = { taps: 0 };
