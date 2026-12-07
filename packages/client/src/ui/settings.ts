import type { QualityTier } from '../render/quality.js';

/** Player settings, kept in localStorage. URL parameters still win for one session. */
export interface Settings {
  name: string;
  server: string;
  /** Mouse sensitivity multiplier (1 = 0.0022 rad per pixel). */
  sensitivity: number;
  invertY: boolean;
  /** Base horizontal field of view in degrees (speed adds to it). */
  fov: number;
  quality: QualityTier | '';
  master: number;
  sfx: number;
  ui: number;
  ambience: number;
  /** Show the controls hint strip on the HUD. */
  hints: boolean;
  /** Team voice (asks for the microphone when turned on). */
  voice: boolean;
  /** Push-to-talk key (a KeyboardEvent code). */
  pushToTalk: string;
  voiceVolume: number;
  /** Sprint 9: language (a string table in i18n/). */
  language: string;
  music: number;
  announcer: number;
  /** Colour-blind correction applied to the whole picture (post-processing). */
  colorBlind: ColorBlindMode;
  /** Captions for the announcer and important sounds. */
  subtitles: boolean;
  /** No camera shake, speed FOV kick or screen flashes. */
  reducedMotion: boolean;
  /** Aim assist with a controller; only ever active on controller-pool servers. */
  aimAssist: boolean;
  crosshair: CrosshairSettings;
  /** HUD scale and opacity. */
  hudScale: number;
  hudOpacity: number;
  /** HUD elements that can be hidden. */
  hudKillFeed: boolean;
  hudCompass: boolean;
  hudSpeed: boolean;
}

export type ColorBlindMode = 'off' | 'protan' | 'deutan' | 'tritan';
export const COLOR_BLIND_MODES: ColorBlindMode[] = ['off', 'protan', 'deutan', 'tritan'];

export interface CrosshairSettings {
  style: 'cross' | 'dot' | 'circle' | 'chevron';
  /** Arm length or radius (px). */
  size: number;
  gap: number;
  thickness: number;
  color: string;
  outline: boolean;
  /** Centre dot with the cross and circle. */
  dot: boolean;
}

export const CROSSHAIR_STYLES: CrosshairSettings['style'][] = ['cross', 'dot', 'circle', 'chevron'];
export const DEFAULT_CROSSHAIR: CrosshairSettings = {
  style: 'cross',
  size: 8,
  gap: 4,
  thickness: 2,
  color: '#ffffff',
  outline: true,
  dot: false,
};

/** Keys offered for push to talk (free in the default bindings). */
export const PUSH_TO_TALK_KEYS: [string, string][] = [
  ['KeyX', 'X'],
  ['KeyZ', 'Z'],
  ['CapsLock', 'Caps Lock'],
  ['AltLeft', 'Left Alt'],
];

const KEY = 'spectrum.settings';

export const DEFAULT_SETTINGS: Settings = {
  name: '',
  server: '',
  sensitivity: 1,
  invertY: false,
  fov: 80,
  quality: '',
  master: 0.8,
  sfx: 1,
  ui: 0.8,
  ambience: 0.7,
  hints: true,
  voice: false,
  pushToTalk: 'KeyX',
  voiceVolume: 0.9,
  language: '',
  music: 0.5,
  announcer: 0.9,
  colorBlind: 'off',
  subtitles: false,
  reducedMotion: false,
  aimAssist: true,
  crosshair: DEFAULT_CROSSHAIR,
  hudScale: 1,
  hudOpacity: 1,
  hudKillFeed: true,
  hudCompass: true,
  hudSpeed: true,
};

/** Ranges for sliders and for clamping saved values (a hand-edited store can't break the game). */
export const SETTING_RANGES = {
  sensitivity: [0.2, 3, 0.05],
  fov: [65, 120, 1],
  music: [0, 1, 0.05],
  announcer: [0, 1, 0.05],
  hudScale: [0.7, 1.4, 0.05],
  hudOpacity: [0.3, 1, 0.05],
  master: [0, 1, 0.05],
  sfx: [0, 1, 0.05],
  ui: [0, 1, 0.05],
  ambience: [0, 1, 0.05],
  voiceVolume: [0, 1, 0.05],
} as const;

export function loadSettings(): Settings {
  let raw: Partial<Settings> = {};
  try {
    raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Settings>;
  } catch {
    /* storage blocked or corrupt */
  }
  const s = { ...DEFAULT_SETTINGS, ...raw };
  for (const [k, [lo, hi]] of Object.entries(SETTING_RANGES)) {
    const key = k as keyof typeof SETTING_RANGES;
    const v = Number(s[key]);
    s[key] = Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : DEFAULT_SETTINGS[key];
  }
  s.name = String(s.name ?? '').slice(0, 20);
  s.server = String(s.server ?? '');
  s.voice = s.voice === true;
  if (!PUSH_TO_TALK_KEYS.some(([k]) => k === s.pushToTalk)) s.pushToTalk = 'KeyX';
  s.language = typeof s.language === 'string' ? s.language.slice(0, 5) : '';
  if (!COLOR_BLIND_MODES.includes(s.colorBlind)) s.colorBlind = 'off';
  for (const k of ['subtitles', 'reducedMotion'] as const) s[k] = s[k] === true;
  for (const k of ['aimAssist', 'hudKillFeed', 'hudCompass', 'hudSpeed'] as const)
    s[k] = s[k] !== false;
  s.crosshair = cleanCrosshair(s.crosshair);
  return s;
}

export function saveSettings(s: Settings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* storage blocked */
  }
}

/** A player name the server will take: letters, digits, spaces, a few marks; 2-20 characters. */
export function cleanName(n: string): string {
  return n
    .replace(/[^\p{L}\p{N} _\-.]/gu, '')
    .trim()
    .slice(0, 20);
}

const clampN = (v: unknown, lo: number, hi: number, d: number) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d;
};

export function cleanCrosshair(c: Partial<CrosshairSettings> | undefined): CrosshairSettings {
  const d = DEFAULT_CROSSHAIR;
  const o = c ?? {};
  return {
    style: CROSSHAIR_STYLES.includes(o.style!) ? o.style! : d.style,
    size: clampN(o.size, 1, 30, d.size),
    gap: clampN(o.gap, 0, 20, d.gap),
    thickness: clampN(o.thickness, 1, 6, d.thickness),
    color: typeof o.color === 'string' && /^#[0-9a-f]{6}$/i.test(o.color) ? o.color : d.color,
    outline: o.outline !== false,
    dot: o.dot === true,
  };
}
