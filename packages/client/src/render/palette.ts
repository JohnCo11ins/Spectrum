import { Color } from 'three';

/**
 * Preliminary palette (Sprint 5's art director locks the final one).
 * Team colours are bright and reserved: they never appear in environments.
 */
export const Palette = {
  team: [new Color('#ff8a1f'), new Color('#19c8ff')] as const,
  teamName: ['Sunflare', 'Tidewave'] as const,
  skyTop: new Color('#2f7fff'),
  skyHorizon: new Color('#bfe9ff'),
  skyGround: new Color('#f7d9c4'),
  sun: new Color('#fff1cf'),
  fog: new Color('#c6e6ff'),
  greyLow: new Color('#8f97b5'),
  greyHigh: new Color('#e9e4dd'),
  gridMinor: new Color('#5b6386'),
  gridMajor: new Color('#38406a'),
  block: new Color('#d9dbe6'),
};
