import type { Weather } from './mapgen';

/**
 * Lighting presets as data (plan 7.01, 7.19). A look is a time-of-day key blended with a
 * weather grade; new looks are new rows here, no code changes. Colours are [r, g, b] in 0..255
 * so this module runs in the tests as well as in the game. The client turns a resolved look into
 * Lighting properties each frame (client/sky.ts).
 */
export type RGB = [number, number, number];

/** How the light changes through the day, before weather. */
export interface TimeKey {
  /** Clock time in hours. */
  t: number;
  /** Lighting.Brightness in clear weather. */
  sun: number;
  ambient: RGB;
  outdoor: RGB;
  /** Colour grade tint. */
  tint: RGB;
  /** The sky's own colour at this hour, mixed into the weather's atmosphere colour by `skyMix`. */
  sky: RGB;
  skyMix: number;
  saturation: number;
  /** Lighting.ExposureCompensation: lifts the night so it stays fightable (7.08). */
  exposure: number;
  /** The sun's size in the sky: big and soft low down, small at noon (7.05). */
  sunSize: number;
}

/** How a kind of weather grades the light. */
export interface WeatherLook {
  /** Multiplies the sun's brightness. */
  light: number;
  /** Multiplies the ambient light (overcast skies light the shadows more evenly). */
  fill: number;
  density: number;
  haze: number;
  glare: number;
  cover: number;
  cloudDensity: number;
  cloud: RGB;
  saturation: number;
  contrast: number;
  tint: RGB;
  atmosphere: RGB;
  decay: RGB;
  /** Wind speed in studs per second (sways grass, pushes clouds and rain). */
  wind: number;
  /** How wet the ground looks, 0..1 (7.10). */
  wet: number;
  /** Sun rays strength (kept low: 7.06). */
  rays: number;
}

/**
 * Moonlit night, overstated on purpose: a strong silver-blue moon throwing long shadows, deep
 * blue shadows, and a richer grade, rather than a dim grey night. Exposure keeps it fightable.
 */
const NIGHT: TimeKey = {
  t: 0,
  sun: 2.8,
  ambient: [62, 82, 150],
  outdoor: [92, 122, 205],
  tint: [140, 176, 255],
  sky: [30, 52, 120],
  skyMix: 0.75,
  saturation: -0.16,
  exposure: 0.6,
  sunSize: 11,
};

/** Extra contrast by moonlight: crisp silver highlights against deep blue shadow. */
export const NIGHT_CONTRAST = 0.12;

export const TIME_KEYS: TimeKey[] = [
  NIGHT,
  { ...NIGHT, t: 5.2 },
  // Dawn: pink and low, long soft shadows.
  { t: 6.3, sun: 1.8, ambient: [72, 60, 64], outdoor: [150, 124, 120], tint: [255, 218, 196], sky: [255, 178, 150], skyMix: 0.5, saturation: 0.02, exposure: 0.15, sunSize: 17 },
  { t: 8, sun: 2.6, ambient: [62, 62, 68], outdoor: [136, 136, 142], tint: [255, 246, 232], sky: [255, 214, 180], skyMix: 0.15, saturation: 0.05, exposure: 0, sunSize: 13 },
  // Midday: a touch warmer and richer than plain white light, so the overhead sun isn't flat.
  { t: 12, sun: 3, ambient: [62, 62, 66], outdoor: [140, 138, 136], tint: [255, 248, 232], sky: [196, 220, 255], skyMix: 0.05, saturation: 0.07, exposure: 0, sunSize: 11 },
  { t: 15.5, sun: 2.9, ambient: [58, 60, 66], outdoor: [134, 134, 138], tint: [255, 248, 236], sky: [230, 220, 200], skyMix: 0.1, saturation: 0.06, exposure: 0, sunSize: 12 },
  // Golden hour: warm, saturated, long shadows.
  { t: 17.4, sun: 2.5, ambient: [78, 60, 46], outdoor: [162, 126, 100], tint: [255, 222, 182], sky: [255, 186, 132], skyMix: 0.45, saturation: 0.12, exposure: 0.05, sunSize: 19 },
  // Dusk: the sun's gone, the sky goes rose and violet.
  { t: 18.5, sun: 1.6, ambient: [62, 52, 66], outdoor: [124, 104, 128], tint: [240, 206, 222], sky: [214, 138, 156], skyMix: 0.55, saturation: 0.02, exposure: 0.25, sunSize: 15 },
  { ...NIGHT, t: 19.6 },
  { ...NIGHT, t: 24 },
];

export const WEATHER_LOOKS: Record<Weather, WeatherLook> = {
  clear: {
    light: 1, fill: 1, density: 0.26, haze: 1, glare: 0.3, cover: 0.42, cloudDensity: 0.55, cloud: [255, 255, 255],
    saturation: 0.14, contrast: 0.08, tint: [255, 252, 246], atmosphere: [199, 220, 255], decay: [120, 150, 200],
    wind: 7, wet: 0, rays: 0.06,
  },
  hazy: {
    light: 0.94, fill: 1.04, density: 0.32, haze: 1.7, glare: 0.9, cover: 0.5, cloudDensity: 0.45, cloud: [255, 248, 236],
    saturation: 0.08, contrast: 0.04, tint: [255, 242, 222], atmosphere: [240, 222, 192], decay: [190, 150, 110],
    wind: 6, wet: 0, rays: 0.05,
  },
  overcast: {
    light: 0.76, fill: 1.12, density: 0.32, haze: 1.4, glare: 0, cover: 0.85, cloudDensity: 0.75, cloud: [228, 230, 236],
    saturation: 0.04, contrast: 0.08, tint: [236, 241, 250], atmosphere: [200, 205, 215], decay: [130, 135, 150],
    wind: 11, wet: 0, rays: 0,
  },
  drizzle: {
    light: 0.55, fill: 1.08, density: 0.35, haze: 1.7, glare: 0, cover: 0.92, cloudDensity: 0.85, cloud: [200, 204, 214],
    saturation: -0.06, contrast: 0.04, tint: [222, 232, 246], atmosphere: [170, 180, 195], decay: [100, 110, 130],
    wind: 16, wet: 0.6, rays: 0,
  },
  storm: {
    light: 0.42, fill: 0.95, density: 0.37, haze: 1.9, glare: 0, cover: 0.97, cloudDensity: 1, cloud: [140, 146, 162],
    saturation: -0.1, contrast: 0.12, tint: [204, 218, 242], atmosphere: [122, 132, 152], decay: [60, 70, 95],
    wind: 28, wet: 1, rays: 0,
  },
};

/** Everything the client needs to light the scene, resolved for one moment. */
export interface Look {
  brightness: number;
  ambient: RGB;
  outdoor: RGB;
  tint: RGB;
  saturation: number;
  contrast: number;
  exposure: number;
  sunSize: number;
  density: number;
  haze: number;
  glare: number;
  atmosphere: RGB;
  decay: RGB;
  cover: number;
  cloudDensity: number;
  cloud: RGB;
  wind: number;
  wet: number;
  rays: number;
  /** 0 in bright daylight, 1 in the darkest night storm: outlines and beacons lift with it. */
  gloom: number;
  /** Night, for lamps, windows and fireflies. */
  night: boolean;
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const mix = (a: RGB, b: RGB, t: number): RGB => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const mul = (a: RGB, k: number): RGB => [math.min(255, a[0] * k), math.min(255, a[1] * k), math.min(255, a[2] * k)];
const tintBy = (a: RGB, b: RGB): RGB => [(a[0] * b[0]) / 255, (a[1] * b[1]) / 255, (a[2] * b[2]) / 255];

/** The time-of-day key at `clock`, blended between its neighbours. */
export function timeAt(clock: number): TimeKey {
  const c = ((clock % 24) + 24) % 24;
  for (let i = 0; i < TIME_KEYS.size() - 1; i++) {
    const a = TIME_KEYS[i];
    const b = TIME_KEYS[i + 1];
    if (c < a.t || c > b.t) continue;
    const t = b.t > a.t ? (c - a.t) / (b.t - a.t) : 0;
    return {
      t: c,
      sun: lerp(a.sun, b.sun, t),
      ambient: mix(a.ambient, b.ambient, t),
      outdoor: mix(a.outdoor, b.outdoor, t),
      tint: mix(a.tint, b.tint, t),
      sky: mix(a.sky, b.sky, t),
      skyMix: lerp(a.skyMix, b.skyMix, t),
      saturation: lerp(a.saturation, b.saturation, t),
      exposure: lerp(a.exposure, b.exposure, t),
      sunSize: lerp(a.sunSize, b.sunSize, t),
    };
  }
  return NIGHT;
}

/** One weather's grade blended towards another's (`t` 0 = all `a`). */
export function weatherBlend(a: Weather, b: Weather, t: number): WeatherLook {
  const x = WEATHER_LOOKS[a];
  const y = WEATHER_LOOKS[b];
  return {
    light: lerp(x.light, y.light, t),
    fill: lerp(x.fill, y.fill, t),
    density: lerp(x.density, y.density, t),
    haze: lerp(x.haze, y.haze, t),
    glare: lerp(x.glare, y.glare, t),
    cover: lerp(x.cover, y.cover, t),
    cloudDensity: lerp(x.cloudDensity, y.cloudDensity, t),
    cloud: mix(x.cloud, y.cloud, t),
    saturation: lerp(x.saturation, y.saturation, t),
    contrast: lerp(x.contrast, y.contrast, t),
    tint: mix(x.tint, y.tint, t),
    atmosphere: mix(x.atmosphere, y.atmosphere, t),
    decay: mix(x.decay, y.decay, t),
    wind: lerp(x.wind, y.wind, t),
    wet: lerp(x.wet, y.wet, t),
    rays: lerp(x.rays, y.rays, t),
  };
}

/**
 * How thick the air is: the weather's own, plus morning mist, never past MAX_DENSITY. Thicker
 * fog hid enemies at 80 to 120 studs while the guns reach further (playtest #45, #133).
 */
export const MAX_DENSITY = 0.4;
export const MAX_HAZE = 2.2;
export function airDensity(density: number, fog: number): number {
  return math.min(density + fog * 0.12, MAX_DENSITY);
}
export function airHaze(haze: number, fog: number): number {
  return math.min(haze + fog * 1, MAX_HAZE);
}

/**
 * The look at `clock` in weather `from` turning into `to` (`blend` 0..1), with `fog` 0..1 of
 * morning mist on top (7.11) and `winter` keeping the ground dry (it snows instead).
 */
export function resolveLook(clock: number, from: Weather, to: Weather, blend: number, fog = 0, winter = false): Look {
  const time = timeAt(clock);
  const w = weatherBlend(from, to, math.clamp(blend, 0, 1));
  const c = ((clock % 24) + 24) % 24;
  const night = c < 6.1 || c > 18.6;
  // At night the moon is dimmed less by cloud than the sun is: there's less to lose.
  const light = night ? lerp(1, w.light, 0.4) : w.light;
  const brightness = time.sun * light;
  const sky = mix(w.atmosphere, time.sky, time.skyMix);
  const dark = night ? 0.55 : 1;
  return {
    brightness,
    ambient: mul(time.ambient, w.fill),
    outdoor: mul(time.outdoor, w.fill),
    tint: tintBy(time.tint, w.tint),
    saturation: time.saturation + w.saturation,
    contrast: w.contrast + (night ? NIGHT_CONTRAST : 0),
    // Snow fields bounce a lot of light: a touch less exposure keeps them from glaring white.
    exposure: time.exposure + (1 - light) * 0.25 - (winter ? 0.15 : 0),
    sunSize: time.sunSize,
    density: airDensity(w.density, fog),
    haze: airHaze(w.haze, fog),
    glare: night ? 0 : w.glare,
    atmosphere: mix(mul(sky, dark), [235, 238, 242], fog * 0.6),
    decay: mul(w.decay, dark),
    cover: w.cover,
    cloudDensity: w.cloudDensity,
    cloud: mul(w.cloud, night ? 0.45 : 1),
    wind: w.wind,
    wet: winter ? 0 : w.wet,
    rays: night ? 0 : w.rays * (time.sunSize > 15 ? 1.25 : 1),
    gloom: math.clamp((2.6 - brightness) / 1.8, 0, 1),
    night,
  };
}

/** Where weather can drift to mid-round, one step at a time (7.14). */
export const WEATHER_NEXT: Record<Weather, Weather[]> = {
  clear: ['hazy', 'overcast'],
  hazy: ['clear', 'overcast'],
  overcast: ['drizzle', 'clear'],
  drizzle: ['storm', 'overcast'],
  storm: ['drizzle'],
};
