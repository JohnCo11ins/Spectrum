/**
 * Camera impulses any script can ask for: shake, the knockout hit-stop and a sprayed weapon's climb (degrees), and when you last
 * fired. client/camera.ts reads
 * and fades them each frame (kept apart so weapons and effects don't depend on the camera).
 */
export const impulses = { trauma: 0, hitStop: 0, fovPunch: 0, climb: 0, sway: 0, firedAt: -math.huge };

/** Shake the camera: 0..1, stronger shakes win over weaker ones and fade over about half a second. */
export function shake(amount: number): void {
  impulses.trauma = math.clamp(math.max(impulses.trauma, amount), 0, 1);
}

/** Hold the view still for a moment, with a small punch in, for weight (8.08). */
export function freezeFrame(seconds: number): void {
  impulses.hitStop = math.max(impulses.hitStop, seconds);
  impulses.fovPunch = 1;
}
