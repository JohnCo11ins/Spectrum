import { Color } from 'three';

/**
 * Scene palette: sky, light and debug colours. Asset colours are the swatches in
 * assets/swatches.ts (the locked palette, docs/ART_DIRECTION.md).
 * Team colours are bright and reserved: they never appear in environments.
 */
export const Palette = {
  team: [new Color('#ff8a1f'), new Color('#19c8ff')] as const,
  teamName: ['Sunflare', 'Tidewave'] as const,
  skyTop: new Color('#2f7fff'),
  skyHorizon: new Color('#bfe9ff'),
  skyGround: new Color('#ecdcd2'),
  sun: new Color('#fff1cf'),
  /** Directional light colour (the sky's sun disc stays paler). */
  sunLight: new Color('#ffd7a8'),
  /** Hemisphere sky colour: bluer than the horizon so shadows go blue. */
  skyFill: new Color('#8fc4ff'),
  fog: new Color('#c6e6ff'),
  greyLow: new Color('#8f97b5'),
  greyHigh: new Color('#e9e4dd'),
  gridMinor: new Color('#5b6386'),
  gridMajor: new Color('#38406a'),
  block: new Color('#d9dbe6'),
};
