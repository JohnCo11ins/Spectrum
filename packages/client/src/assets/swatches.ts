/**
 * The locked palette (Gate 3 art direction, docs/ART_DIRECTION.md). Every
 * asset material comes from a swatch, so the whole game stays on palette and
 * the validator can check it. Team colours are reserved: only swatches with
 * a `team` pair may use them, and only team-tinted assets may use those.
 */
export interface Swatch {
  color: string;
  roughness: number;
  metalness?: number;
  /** Flat shading (faceted rock and ice read better at speed). */
  flat?: boolean;
  /** Team variants: [Sunflare, Tidewave]. */
  team?: readonly [string, string];
  /** What the swatch is for (docs and the asset report). */
  use: string;
}

export const TEAM_COLORS = ['#ff8a1f', '#19c8ff'] as const;
export const HAZARD_COLOR = '#ff2bd6';

export const Swatches = {
  // Environment: warm neutrals with pastel accents.
  snow: { color: '#f4f6ff', roughness: 0.85, use: 'snow caps, drifts' },
  snowShade: { color: '#c9d2f2', roughness: 0.9, use: 'snow in shade, under-sides' },
  ice: {
    color: '#a8e6f0',
    roughness: 0.15,
    metalness: 0.05,
    flat: true,
    use: 'ice shards, frozen lakes',
  },
  rock: { color: '#8a86a8', roughness: 0.8, flat: true, use: 'cliffs, boulders (lavender grey)' },
  rockDark: { color: '#5d5a7d', roughness: 0.85, flat: true, use: 'rock crevices, cairn bases' },
  rockWarm: { color: '#b49a8f', roughness: 0.8, flat: true, use: 'sun-side rock bands' },
  pine: { color: '#3fa386', roughness: 0.7, flat: true, use: 'pine needles (mint teal)' },
  pineDark: { color: '#2a7366', roughness: 0.75, flat: true, use: 'inner pine layers' },
  bark: { color: '#7a5a52', roughness: 0.9, use: 'trunks, wooden posts' },
  crystal: {
    color: '#c7a6ff',
    roughness: 0.2,
    metalness: 0.1,
    flat: true,
    use: 'lavender crystals',
  },
  peach: { color: '#ffc3a0', roughness: 0.6, use: 'banners, warm accents' },
  mint: { color: '#9ff0cf', roughness: 0.5, use: 'signage, lights' },
  sky: { color: '#9fd4ff', roughness: 0.45, use: 'glass, neutral lights' },
  // Farm (Cluckstorm, ADR-0003): pasture, crops, barns and hay.
  grass: { color: '#8fd46a', roughness: 0.85, use: 'pasture (farm ground)' },
  grassShade: { color: '#5aa860', roughness: 0.9, use: 'pasture in shade, hedgerows' },
  wheat: { color: '#f2cf6b', roughness: 0.8, use: 'wheat fields, straw' },
  soil: { color: '#a8735a', roughness: 0.95, use: 'ploughed fields, farmyard dirt' },
  hay: { color: '#f5c95a', roughness: 0.9, use: 'hay bales, haystacks' },
  barnRed: { color: '#cf4a44', roughness: 0.7, use: 'barn walls, silo bands' },
  wood: { color: '#c08a5e', roughness: 0.85, use: 'fences, planks, windmill sails' },
  paintWhite: { color: '#f7f2e6', roughness: 0.6, use: 'barn trim, fence rails' },
  apple: { color: '#ff5a5f', roughness: 0.5, use: 'apples, scarecrow patches' },
  gold: {
    color: '#ffc93c',
    roughness: 0.25,
    metalness: 0.75,
    use: 'the golden egg (the flag)',
  },
  leaf: { color: '#4fb86a', roughness: 0.75, flat: true, use: 'orchard canopies' },
  // Built structures: clean painted metal, dark trims, team accents.
  panel: { color: '#eceaf4', roughness: 0.45, metalness: 0.15, use: 'structure panels' },
  panelShade: { color: '#c7c5d9', roughness: 0.5, metalness: 0.15, use: 'recessed panels' },
  trim: { color: '#2e3354', roughness: 0.5, metalness: 0.3, use: 'trims, frames, machinery' },
  metal: { color: '#9aa0bf', roughness: 0.35, metalness: 0.6, use: 'barrels, pipes, rails' },
  glow: { color: '#fff4d6', roughness: 0.4, use: 'neutral emissive lamps' },
  teamPaint: {
    color: '#d9dbe6',
    roughness: 0.4,
    metalness: 0.1,
    team: TEAM_COLORS,
    use: 'team stripes and panels (team assets only)',
  },
  teamGlow: {
    color: '#ffffff',
    roughness: 0.3,
    team: TEAM_COLORS,
    use: 'team emissives: cores, rings, visors (team assets only)',
  },
  // Characters.
  suit: { color: '#f2eef8', roughness: 0.5, use: 'pilot suit base' },
  suitDark: { color: '#363b5e', roughness: 0.55, use: 'gloves, boots, joints' },
  visor: { color: '#bff6ff', roughness: 0.05, metalness: 0.4, use: 'helmet visor' },
  hazard: { color: HAZARD_COLOR, roughness: 0.4, use: 'hazards only (out of bounds, danger)' },
} satisfies Record<string, Swatch>;

export type SwatchName = keyof typeof Swatches;
