import { qualityLevel } from './fxbudget';

/**
 * Performance budgets per device tier (plan 12.01, 12.02). The tier follows the player's
 * graphics choice in settings, or Roblox's own graphics slider when that is on automatic
 * (phones are capped at medium). Every system that can cost frames reads its limits from here,
 * so one table tunes the whole game.
 *
 * Targets (12.01): 60 frames a second on a mid-range PC at high, 30 on a three-year-old phone
 * at low. The triangle, draw call and memory figures are what the performance overlay (F3)
 * compares against; the rest are enforced directly by the systems named beside them.
 */
export type Tier = 'low' | 'medium' | 'high';

export interface Budget {
  /** Frame time to aim for, in milliseconds. */
  frameMs: number;
  /** Targets the overlay checks: triangles on screen (thousands), draw calls, client memory (MB). */
  trianglesK: number;
  drawCalls: number;
  memoryMb: number;
  /** Animals (animals.ts): full-rate animation within `animFull` studs, every 2nd frame to `animHalf`, then every 4th. */
  animFull: number;
  animHalf: number;
  /** Animals behind the camera update at the slowest rate past this distance. */
  animUnseen: number;
  /** Cosmetics, eyes and body splats are hidden on animals farther than this (12.03). */
  animalDetail: number;
  /** Small prop pieces (trim, clutter, bolts) are hidden past this distance (lod.ts, 12.03). */
  propDetail: number;
  /** Most lasting marks on the ground (weaponfx stains, footprints) and spent husks (12.07). */
  stains: number;
  husks: number;
  /** Big weapon bursts (eggs, blasts) that can play at once; small hits get twice that and 4 (weapon effects plan 1.09). */
  bursts: number;
  /** Most prop lamps switched on at night (propfx). */
  lights: number;
  /** Foliage sway and grass rustle reach (foliage.ts). */
  sway: number;
  /** Soft contact shadows under props and pools of lamplight on the ground (lod.ts, propfx; 10, 12). */
  groundShade: boolean;
}

export const BUDGETS: Record<Tier, Budget> = {
  low: {
    frameMs: 33.3, trianglesK: 300, drawCalls: 600, memoryMb: 1200,
    animFull: 45, animHalf: 110, animUnseen: 30, animalDetail: 70, propDetail: 90,
    stains: 14, husks: 10, bursts: 3, lights: 6, sway: 60, groundShade: false,
  },
  medium: {
    frameMs: 16.7, trianglesK: 900, drawCalls: 1500, memoryMb: 1800,
    animFull: 90, animHalf: 200, animUnseen: 60, animalDetail: 140, propDetail: 180,
    stains: 28, husks: 24, bursts: 5, lights: 14, sway: 110, groundShade: true,
  },
  high: {
    frameMs: 16.7, trianglesK: 2500, drawCalls: 3000, memoryMb: 2500,
    animFull: 130, animHalf: 260, animUnseen: 90, animalDetail: 220, propDetail: 320,
    stains: 48, husks: 40, bursts: 8, lights: 30, sway: 160, groundShade: true,
  },
};

/** The device's tier right now: graphics levels 1 to 3 are low, 4 to 6 medium, 7 and up high. */
export function tier(): Tier {
  const q = qualityLevel();
  return q <= 3 ? 'low' : q <= 6 ? 'medium' : 'high';
}

/** This device's budget. Cheap to call every frame (the level is re-read every few seconds). */
export function perf(): Budget {
  return BUDGETS[tier()];
}
