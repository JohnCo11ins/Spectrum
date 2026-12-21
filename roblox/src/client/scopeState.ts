/**
 * The railgun scope's state (scope.ts drives it), in a file of its own with no imports so the
 * sky, the camera and the view model can read it without an import loop.
 * `raise` (0..1): the gun lifting to the eye; `lens` (0..1): the scope tube and glass in view.
 */
export const scopeStatus = { raise: 0, lens: 0, wanted: false, driftYaw: 0, driftPitch: 0 };

/** The aiming zoom (aimarc.ts drives it): how far in (0..1) and to what field of view. */
export const aimZoom = { amount: 0, fov: 56 };

/** The field of view once fully scoped; the scope tube is sized for it. */
export const SCOPE_FOV = 14;

/**
 * Taps of the phone's SCOPE button (touch.ts): each one turns aiming on or off (aimarc.ts),
 * since phones have no right mouse button and the fire button sits where a second finger would.
 */
export const touchAim = { taps: 0 };

/**
 * What the thumbs on the touch buttons ask of the view (ui/touch.ts to camera.ts, AAA audit 12.1 and
 * 12.10): pixels dragged since the last frame with a thumb that landed on FIRE, and when LEVEL was tapped.
 */
export const touchLook = { x: 0, y: 0, levelAt: -10, firing: false };

/** The touch buttons on the screen, by what they do, so the coach's hand can point at them (12.14). */
export const touchSpots = new Map<string, GuiObject>();
