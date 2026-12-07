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
}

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
};

/** Ranges for sliders and for clamping saved values (a hand-edited store can't break the game). */
export const SETTING_RANGES = {
  sensitivity: [0.2, 3, 0.05],
  fov: [65, 105, 1],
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
