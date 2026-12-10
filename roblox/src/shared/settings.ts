/**
 * A player's camera and comfort settings (plan 8.07, 8.18), saved per player on the server
 * (server/game/settingsStore.ts) and applied on the client (client/settings.ts, client/camera.ts).
 */
export type Motion = 'full' | 'reduced' | 'off';

export interface PlayerSettings {
  /** Camera shake, tilt, speed widening and landing dips: full, reduced or off. */
  motion: Motion;
  /** Mouse look speed, 0.2 to 3 (1 is Roblox's own). */
  sensitivity: number;
  /** Pushing the mouse or stick up looks down. */
  invertY: boolean;
  /** Field of view at rest, in degrees (it widens with speed unless motion is off). */
  fov: number;
}

export const DEFAULT_SETTINGS: PlayerSettings = { motion: 'full', sensitivity: 1, invertY: false, fov: 70 };

export const FOV_RANGE: [number, number] = [60, 90];
export const SENSITIVITY_RANGE: [number, number] = [0.2, 3];

/** How much of each motion effect a setting keeps. */
export function motionScale(m: Motion): number {
  return m === 'full' ? 1 : m === 'reduced' ? 0.35 : 0;
}

/** Settings from anywhere (a save, a client) made safe: unknown or bad values fall back to defaults. */
export function cleanSettings(raw: unknown): PlayerSettings {
  const out = { ...DEFAULT_SETTINGS };
  if (!typeIs(raw, 'table')) return out;
  const r = raw as Record<string, unknown>;
  if (r.motion === 'full' || r.motion === 'reduced' || r.motion === 'off') out.motion = r.motion;
  if (typeIs(r.sensitivity, 'number') && r.sensitivity === r.sensitivity)
    out.sensitivity = math.clamp(r.sensitivity, SENSITIVITY_RANGE[0], SENSITIVITY_RANGE[1]);
  if (typeIs(r.invertY, 'boolean')) out.invertY = r.invertY;
  if (typeIs(r.fov, 'number') && r.fov === r.fov) out.fov = math.clamp(math.floor(r.fov + 0.5), FOV_RANGE[0], FOV_RANGE[1]);
  return out;
}
