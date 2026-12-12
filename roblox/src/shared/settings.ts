/**
 * A player's settings (plan 8.07, 8.18, 9.20), saved per player on the server
 * (server/game/settingsStore.ts) and applied on the client (client/settings.ts, client/camera.ts,
 * client/binds.ts).
 */
export type Motion = 'full' | 'reduced' | 'off';
export type Quality = 'auto' | 'low' | 'medium' | 'high';
export type Colorblind = 'standard' | 'deuteranopia' | 'protanopia' | 'tritanopia';
export type Effects = 'full' | 'reduced';

/** Things a key can be bound to. Weapon slots stay on 1 and 2. */
export type BindAction = 'jet' | 'slide' | 'reload' | 'cycle' | 'view' | 'shoulder' | 'hero' | 'emote' | 'settings' | 'photo' | 'locker' | 'cursor';
export const BIND_ACTIONS: BindAction[] = ['jet', 'slide', 'reload', 'cycle', 'view', 'shoulder', 'hero', 'emote', 'settings', 'photo', 'locker', 'cursor'];
export const BIND_NAMES: Record<BindAction, string> = {
  jet: 'Jetpack',
  slide: 'Slide',
  reload: 'Reload',
  cycle: 'Next weapon',
  view: 'First / third person',
  shoulder: 'Swap shoulder',
  hero: 'Hero and loadout',
  emote: 'Emote',
  settings: 'Settings',
  photo: 'Photo mode',
  locker: 'Locker',
  cursor: 'Mouse pointer (hold)',
};
/** Default keys, by Enum.KeyCode name. */
export const DEFAULT_KEYS: Record<BindAction, string> = {
  jet: 'Space',
  slide: 'LeftShift',
  reload: 'R',
  cycle: 'Q',
  view: 'V',
  shoulder: 'C',
  hero: 'H',
  emote: 'B',
  settings: 'P',
  photo: 'K',
  locker: 'L',
  cursor: 'LeftAlt',
};
/** Keys that can't be bound: the game, Roblox and the weapon slots use them. */
export const RESERVED_KEYS = ['Escape', 'Tab', 'One', 'Two', 'Three', 'W', 'A', 'S', 'D', 'Slash', 'Backquote', 'F9', 'F11', 'Unknown'];

export interface PlayerSettings {
  /** Camera shake, tilt, speed widening and landing dips: full, reduced or off. */
  motion: Motion;
  /** Mouse look speed, 0.2 to 3 (1 is Roblox's own). */
  sensitivity: number;
  /** Pushing the mouse or stick up looks down. */
  invertY: boolean;
  /** Field of view at rest, in degrees (it widens with speed unless motion is off). */
  fov: number;
  /** Graphics detail for effects and lighting: auto follows Roblox's own graphics slider. */
  quality: Quality;
  /** Team colours and highlights picked for a kind of colour blindness. */
  colorblind: Colorblind;
  /** Fewer particles, flashes and screen effects. */
  effects: Effects;
  /** Key for each action, by Enum.KeyCode name. */
  keys: Record<BindAction, string>;
  /** Sound levels, 0 to 1: weapons and the action, menus and round news, the farm and weather. */
  effectsVolume: number;
  interfaceVolume: number;
  ambienceVolume: number;
}

export const DEFAULT_SETTINGS: PlayerSettings = {
  motion: 'full',
  sensitivity: 1,
  invertY: false,
  fov: 70,
  quality: 'auto',
  colorblind: 'standard',
  effects: 'full',
  keys: { ...DEFAULT_KEYS },
  effectsVolume: 1,
  interfaceVolume: 0.8,
  ambienceVolume: 0.8,
};

export const FOV_RANGE: [number, number] = [60, 90];
export const SENSITIVITY_RANGE: [number, number] = [0.2, 3];

/** How much of each motion effect a setting keeps. */
export function motionScale(m: Motion): number {
  return m === 'full' ? 1 : m === 'reduced' ? 0.35 : 0;
}

function oneOf<T extends string>(v: unknown, options: T[]): T | undefined {
  return options.find((o) => o === v);
}

/** Settings from anywhere (a save, a client) made safe: unknown or bad values fall back to defaults. */
export function cleanSettings(raw: unknown): PlayerSettings {
  const out: PlayerSettings = { ...DEFAULT_SETTINGS, keys: { ...DEFAULT_KEYS } };
  if (!typeIs(raw, 'table')) return out;
  const r = raw as Record<string, unknown>;
  out.motion = oneOf(r.motion, ['full', 'reduced', 'off'] as Motion[]) ?? out.motion;
  if (typeIs(r.sensitivity, 'number') && r.sensitivity === r.sensitivity)
    out.sensitivity = math.clamp(r.sensitivity, SENSITIVITY_RANGE[0], SENSITIVITY_RANGE[1]);
  if (typeIs(r.invertY, 'boolean')) out.invertY = r.invertY;
  if (typeIs(r.fov, 'number') && r.fov === r.fov) out.fov = math.clamp(math.floor(r.fov + 0.5), FOV_RANGE[0], FOV_RANGE[1]);
  out.quality = oneOf(r.quality, ['auto', 'low', 'medium', 'high'] as Quality[]) ?? out.quality;
  out.colorblind = oneOf(r.colorblind, ['standard', 'deuteranopia', 'protanopia', 'tritanopia'] as Colorblind[]) ?? out.colorblind;
  out.effects = oneOf(r.effects, ['full', 'reduced'] as Effects[]) ?? out.effects;
  for (const k of ['effectsVolume', 'interfaceVolume', 'ambienceVolume'] as const) {
    const v = r[k];
    // Whole tenths, so the menu's steps land exactly.
    if (typeIs(v, 'number') && v === v) out[k] = math.clamp(math.floor(v * 10 + 0.5) / 10, 0, 1);
  }
  if (typeIs(r.keys, 'table')) {
    const keys = r.keys as Record<string, unknown>;
    const used = new Set<string>();
    for (const a of BIND_ACTIONS) {
      const k = keys[a];
      // A valid key name, not reserved, and not already taken by another action.
      if (typeIs(k, 'string') && k.size() > 0 && k.size() < 24 && !RESERVED_KEYS.includes(k) && !used.has(k)) out.keys[a] = k;
      used.add(out.keys[a]);
    }
    // Two actions left on the same key (a bad save): put both back to their defaults.
    const seen = new Map<string, BindAction>();
    for (const a of BIND_ACTIONS) {
      const other = seen.get(out.keys[a]);
      if (other !== undefined) {
        out.keys[a] = DEFAULT_KEYS[a];
        out.keys[other] = DEFAULT_KEYS[other];
      }
      seen.set(out.keys[a], a);
    }
  }
  return out;
}

/** Bind `action` to `key`; an action already on that key swaps to `action`'s old key. */
export function rebind(keys: Record<BindAction, string>, action: BindAction, key: string): Record<BindAction, string> {
  if (RESERVED_KEYS.includes(key)) return keys;
  const out = { ...keys };
  for (const a of BIND_ACTIONS) if (a !== action && out[a] === key) out[a] = keys[action];
  out[action] = key;
  return out;
}
