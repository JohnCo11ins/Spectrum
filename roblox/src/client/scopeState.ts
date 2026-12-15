/**
 * The railgun scope's state (scope.ts drives it), in a file of its own with no imports so the
 * sky, the camera and the view model can read it without an import loop.
 * `raise` (0..1): the gun lifting to the eye; `lens` (0..1): the scope tube and glass in view.
 */
export const scopeStatus = { raise: 0, lens: 0, wanted: false };

/** The field of view once fully scoped; the scope tube is sized for it. */
export const SCOPE_FOV = 14;
