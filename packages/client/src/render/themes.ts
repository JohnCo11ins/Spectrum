import { Color, type DirectionalLight, type FogExp2, type HemisphereLight } from 'three';
import { Swatches } from '../assets/swatches.js';
import { Palette } from './palette.js';

type SwatchName = keyof typeof Swatches;

/**
 * Map themes (Sprint 9). A theme recolours the scene (sky, sun, fill light, fog) and repaints the
 * terrain with locked palette swatches in its roles (ground, shade, basins, rock bands), and
 * weights the scatter. Terrain and props stay on the locked palette (docs/ART_DIRECTION.md);
 * only the scene light changes per map. Team colours never appear in a theme.
 */
export interface Theme {
  id: string;
  sky: { top: string; horizon: string; ground: string; sun: string };
  light: { sun: string; sunIntensity: number; fill: string; fillIntensity: number };
  fog: { color: string; density: number };
  terrain: {
    ground: SwatchName;
    groundShade: SwatchName;
    basin: SwatchName;
    rock: SwatchName;
    rockWarm: SwatchName;
    rockDark: SwatchName;
    /** Snow glints (0 to 1): off on ground that isn't snow. */
    glint: number;
    /** Patchwork crop fields on flat ground (0 to 1): the farm. */
    fields?: number;
  };
  scatter: {
    /** Forest clusters, relative to Frostline. */
    forest: number;
    /** Chance of shards on flat open ground, and which: ice or crystal. */
    shards: number;
    shardSwatch: 'ice' | 'crystal';
    /** Chance of drifts on gentle ground. */
    drifts: number;
    /** Farm dressing: orchards, hay bales, scarecrows, barns and silos instead of pines and rock. */
    farm?: boolean;
  };
}

export const THEMES: Record<string, Theme> = {
  // Frostline: late-afternoon snowfield (the Sprint 5 vertical slice).
  frost: {
    id: 'frost',
    sky: { top: '#2f7fff', horizon: '#bfe9ff', ground: '#ecdcd2', sun: '#fff1cf' },
    light: { sun: '#ffd7a8', sunIntensity: 3.0, fill: '#8fc4ff', fillIntensity: 1.25 },
    fog: { color: '#c6e6ff', density: 0.00045 },
    terrain: {
      ground: 'snow',
      groundShade: 'snowShade',
      basin: 'ice',
      rock: 'rock',
      rockWarm: 'rockWarm',
      rockDark: 'rockDark',
      glint: 1,
    },
    scatter: { forest: 1, shards: 0.35, shardSwatch: 'ice', drifts: 1 },
  },
  // Emberfall: warm mesas and canyons under a high sun; peach ground, warm rock, sky-blue pools.
  ember: {
    id: 'ember',
    sky: { top: '#3f74f2', horizon: '#ffe0c2', ground: '#f0cdb4', sun: '#fff0d8' },
    light: { sun: '#ffc896', sunIntensity: 3.2, fill: '#a9c8ff', fillIntensity: 1.0 },
    fog: { color: '#f4d9c4', density: 0.0004 },
    terrain: {
      ground: 'peach',
      groundShade: 'rockWarm',
      basin: 'sky',
      rock: 'rockWarm',
      rockWarm: 'peach',
      rockDark: 'bark',
      glint: 0,
    },
    scatter: { forest: 0.2, shards: 0, shardSwatch: 'ice', drifts: 0 },
  },
  // Verdance: bright mint highlands with deep teal forests and clear sky-blue tarns.
  grove: {
    id: 'grove',
    sky: { top: '#2a86ff', horizon: '#d2f6ff', ground: '#d8eadc', sun: '#fff6dc' },
    light: { sun: '#ffe2b8', sunIntensity: 3.0, fill: '#8fd0ff', fillIntensity: 1.2 },
    fog: { color: '#cdeef2', density: 0.0005 },
    terrain: {
      ground: 'mint',
      groundShade: 'pine',
      basin: 'sky',
      rock: 'rock',
      rockWarm: 'rockWarm',
      rockDark: 'rockDark',
      glint: 0,
    },
    scatter: { forest: 2.2, shards: 0, shardSwatch: 'ice', drifts: 0 },
  },
  // Duskreach: a lavender plateau at dusk; pink horizon, crystal basins and crystal outcrops.
  dusk: {
    id: 'dusk',
    sky: { top: '#3b3596', horizon: '#ffb9cf', ground: '#dcc8ec', sun: '#ffe0c4' },
    light: { sun: '#ffb487', sunIntensity: 2.4, fill: '#9d8fff', fillIntensity: 1.45 },
    fog: { color: '#dcc6f0', density: 0.0005 },
    terrain: {
      ground: 'snowShade',
      groundShade: 'rock',
      basin: 'crystal',
      rock: 'rockDark',
      rockWarm: 'crystal',
      rockDark: 'trim',
      glint: 0.6,
    },
    scatter: { forest: 0.35, shards: 0.5, shardSwatch: 'crystal', drifts: 0.4 },
  },
  // Cluckstorm farmland: green pasture, patchwork fields, barns, a pond in the hollow.
  farm: {
    id: 'farm',
    sky: { top: '#3a8cff', horizon: '#dff4ff', ground: '#e2eccf', sun: '#fff4d2' },
    light: { sun: '#ffe3b0', sunIntensity: 3.1, fill: '#9fd2ff', fillIntensity: 1.15 },
    fog: { color: '#d8eef6', density: 0.00042 },
    terrain: {
      ground: 'grass',
      groundShade: 'grassShade',
      basin: 'sky',
      rock: 'grassShade',
      rockWarm: 'leaf',
      rockDark: 'pineDark',
      glint: 0,
      fields: 1,
    },
    scatter: { forest: 0.55, shards: 0, shardSwatch: 'ice', drifts: 0, farm: true },
  },
};

export function themeFor(id: string | undefined): Theme {
  return THEMES[id ?? 'frost'] ?? THEMES.frost!;
}

/** Recolour the scene for a theme (the sky dome shares the Palette colours, so it follows). */
export function applySceneTheme(
  t: Theme,
  scene: { fog: FogExp2 },
  fill: HemisphereLight,
  sun: DirectionalLight,
): void {
  Palette.skyTop.set(t.sky.top);
  Palette.skyHorizon.set(t.sky.horizon);
  Palette.skyGround.set(t.sky.ground);
  Palette.sun.set(t.sky.sun);
  Palette.sunLight.set(t.light.sun);
  Palette.skyFill.set(t.light.fill);
  Palette.fog.set(t.fog.color);
  scene.fog.color.copy(Palette.fog);
  scene.fog.density = t.fog.density;
  fill.color.copy(Palette.skyFill);
  fill.groundColor.copy(Palette.skyGround);
  fill.intensity = t.light.fillIntensity;
  sun.color.copy(Palette.sunLight);
  sun.intensity = t.light.sunIntensity;
}

export const swatchColor = (n: SwatchName) => new Color(Swatches[n].color);
