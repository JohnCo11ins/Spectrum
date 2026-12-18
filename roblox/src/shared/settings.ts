import { isPlaylistId } from './playlists';
/**
 * A player's settings (plan 8.07, 8.18, 9.20), saved per player on the server
 * (server/game/settingsStore.ts) and applied on the client (client/settings.ts, client/camera.ts,
 * client/binds.ts).
 */
export type Motion = 'full' | 'reduced' | 'off';
export type Quality = 'auto' | 'low' | 'medium' | 'high';
export type Colorblind = 'standard' | 'deuteranopia' | 'protanopia' | 'tritanopia';
export type Effects = 'full' | 'reduced';
/** How big menus and the HUD are drawn, for reading on small screens or with low vision (UI audit A25). */
export type UiSize = 'normal' | 'large' | 'larger';
export const UI_SIZES: UiSize[] = ['normal', 'large', 'larger'];
export const UI_SIZE_SCALE: Record<UiSize, number> = { normal: 1, large: 1.15, larger: 1.3 };
/** Which knockouts the feed shows: all of them, your team's, only ones you were part of, or none (UX audit C21). */
export type KillFeed = 'all' | 'team' | 'mine' | 'off';
/** How much a controller's aim assist helps (UX audit C2). */
export type AimAssist = 'off' | 'low' | 'normal' | 'strong';
export const AIM_ASSISTS: AimAssist[] = ['off', 'low', 'normal', 'strong'];
export const AIM_ASSIST_SCALE: Record<AimAssist, number> = { off: 0, low: 0.5, normal: 1, strong: 1.4 };
/** How the look stick answers: as it came, finer near the middle, or straight (UX audit C3). */
export type StickCurve = 'standard' | 'precise' | 'linear';
/** Tilt's own invert (AAA audit 1.17). */
export type GyroInvert = 'match' | 'on' | 'off';
export const GYRO_INVERTS: GyroInvert[] = ['match', 'on', 'off'];
/** Does tilting turn the view the other way up? */
export function gyroFlips(s: { invertY: boolean; gyroInvert: GyroInvert }): boolean {
  return s.gyroInvert === 'match' ? s.invertY : s.gyroInvert === 'on';
}
export const STICK_CURVES: StickCurve[] = ['standard', 'precise', 'linear'];
/** Single-shot weapons keep firing while the trigger is held (AAA audit 2.7): 'auto' is on for touch only. */
export type HoldFire = 'auto' | 'on' | 'off';
export const HOLD_FIRES: HoldFire[] = ['auto', 'on', 'off'];
export type Shoulder = 'right' | 'left';
/** Crosshair look (UX audit C8). */
export type CrossColor = 'white' | 'yellow' | 'green' | 'pink' | 'cyan';
export const CROSS_COLORS: CrossColor[] = ['white', 'yellow', 'green', 'pink', 'cyan'];
export type CrossShape = 'standard' | 'dot' | 'plus';
export const CROSS_SHAPES: CrossShape[] = ['standard', 'dot', 'plus'];

/** Things a key can be bound to. Weapon slots stay on 1 and 2. */
export type BindAction = 'jet' | 'slide' | 'reload' | 'cycle' | 'view' | 'shoulder' | 'hero' | 'emote' | 'settings' | 'photo' | 'locker' | 'cursor' | 'ping' | 'chat' | 'melee' | 'map' | 'ability' | 'inspect';
export const BIND_ACTIONS: BindAction[] = ['jet', 'slide', 'ability', 'reload', 'cycle', 'melee', 'view', 'shoulder', 'hero', 'emote', 'settings', 'photo', 'locker', 'cursor', 'ping', 'chat', 'map', 'inspect'];
export const BIND_NAMES: Record<BindAction, string> = {
  jet: 'Jetpack (jumps too)',
  slide: 'Slide (crouch when still)',
  ability: "Your hero's ability",
  reload: 'Reload',
  cycle: 'Swap weapon (to the last one)',
  melee: 'Bonk (close-range hit)',
  view: 'First / third person',
  shoulder: 'Swap shoulder',
  hero: 'Hero and loadout',
  emote: 'Emote',
  settings: 'Settings',
  photo: 'Photo mode',
  locker: 'Locker',
  cursor: 'Mouse pointer (hold; Option on a Mac)',
  ping: 'Ping a spot for your team',
  chat: 'Quick chat',
  map: 'Map of the farm',
  inspect: 'Look over your weapon',
};
/** Default keys, by Enum.KeyCode name. */
export const DEFAULT_KEYS: Record<BindAction, string> = {
  jet: 'Space',
  slide: 'LeftShift',
  ability: 'E',
  reload: 'R',
  cycle: 'Q',
  melee: 'F',
  view: 'V',
  shoulder: 'C',
  hero: 'H',
  emote: 'B',
  settings: 'P',
  photo: 'K',
  locker: 'L',
  cursor: 'LeftAlt',
  ping: 'Z',
  chat: 'X',
  map: 'M',
  inspect: 'I',
};
/**
 * Default controller buttons, by Enum.KeyCode name (launch phase 3, item 86). The
 * hero's ability has the right bumper, so Settings moved to the D-pad; quick chat, Locker and Photo
 * can be given a button (UX audit C5). It comes before settings here, so that a save with Settings
 * still on the bumper gives it up. Aiming is the left
 * trigger, as in most shooters, so slide moved to the left bumper (C4). The bonk took the left
 * stick's click, where most shooters keep it near to hand; swapping shoulders can be given a button.
 */
export const PAD_ACTIONS: BindAction[] = ['jet', 'slide', 'reload', 'cycle', 'view', 'melee', 'shoulder', 'hero', 'emote', 'ping', 'chat', 'ability', 'settings', 'locker', 'photo', 'map', 'inspect'];
export const DEFAULT_PAD: Record<string, string> = {
  jet: 'ButtonA',
  slide: 'ButtonL1',
  ability: 'ButtonR1',
  reload: 'ButtonX',
  cycle: 'ButtonY',
  view: 'ButtonR3',
  melee: 'ButtonL3',
  shoulder: '',
  hero: 'DPadUp',
  emote: 'DPadDown',
  ping: 'DPadLeft',
  chat: '',
  settings: 'DPadRight',
  locker: '',
  photo: '',
  map: '',
  inspect: '',
};
/** Buttons a controller action can move to. Right trigger fires, left trigger aims, B and Start belong to menus. */
export const PAD_BUTTONS = ['ButtonA', 'ButtonX', 'ButtonY', 'ButtonL1', 'ButtonR1', 'ButtonL3', 'ButtonR3', 'DPadUp', 'DPadDown', 'DPadLeft', 'DPadRight'];

/** Touch buttons a player can move and resize (launch phase 3, item 99). */
export const TOUCH_BUTTONS = ['fire', 'jet', 'slide', 'reload', 'cycle', 'view', 'hero', 'aim', 'melee', 'ability'] as const;
export type TouchButton = (typeof TOUCH_BUTTONS)[number];
/** A moved touch button: its centre as a share of the screen, and its size against the default. */
export interface TouchPlace {
  x: number;
  y: number;
  size: number;
}

/** Keys a newly added action takes when its default is already bound by the player. */
const SPARE_KEYS = ['G', 'N', 'M', 'J', 'U', 'Y', 'I', 'O', 'T', 'F'];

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
  /** Music: the lobby tune, the match-start sting and the last minute (launch phase 7, item 140). */
  musicVolume: number;
  /** Look speed while aiming down the sights, against the normal speed: 0.2 to 1.5. */
  aimSensitivity: number;
  /** The jetpack key toggles thrust instead of being held (launch phase 3, item 88). */
  jetToggle: boolean;
  /** Touch: fire by itself while the crosshair is on an enemy (item 100). */
  autoFire: boolean;
  /** Controller and phone vibration on hits and knockouts (item 110). */
  vibration: boolean;
  /** Numbers that float up from animals you hit (launch phase 4, item 75). */
  damageNumbers: boolean;
  /** One number per enemy that grows with each hit, instead of one for every hit (AAA audit 2.14). */
  runningTotal: boolean;
  holdFire: HoldFire;
  /** Which knockouts the feed shows (item 151). */
  killFeed: KillFeed;
  /** Controller button for each action that has one, by Enum.KeyCode name. */
  pad: Record<string, string>;
  /** Touch buttons the player moved; missing ones stay where the game puts them. */
  touch: Partial<Record<TouchButton, TouchPlace>>;
  /** How big menus and the HUD are drawn (UI audit A25). */
  uiSize: UiSize;
  /** Menus without bobbing, spinning, sliding or confetti (UI audit A24). */
  calmMenus: boolean;
  /** The lobby's last playlist pick and AI level, kept between visits (UX audit L2). '' for none. */
  playlist: string;
  aiSkill: string;
  /** Controller aim assist strength, look stick dead zone (0.05 to 0.35) and response (UX audit C2, C3). */
  aimAssist: AimAssist;
  deadzone: number;
  stickCurve: StickCurve;
  /** Aim and slide toggle on a press instead of being held (C6). */
  aimToggle: boolean;
  slideToggle: boolean;
  /** Words on screen for warnings you'd otherwise only hear (C7). */
  captions: boolean;
  /** Crosshair colour, shape and size (C8). */
  crossColor: CrossColor;
  crossShape: CrossShape;
  crossSize: number;
  /** The match-start sting, last minute and sudden-death music, apart from the lobby tune (C20). */
  alertVolume: number;
  /** Phones: tilt the phone to fine-tune aim (C13). */
  gyroAim: boolean;
  /** Which way tilting up and down goes: the same as Invert look, or its own choice. */
  gyroInvert: GyroInvert;
  /** Frames a second and ping in a corner (C16). */
  showStats: boolean;
  /** The first-time comfort check has been answered (C23). */
  comfortDone: boolean;
  /** Which shoulder the camera sits over, as last swapped (AAA audit 3.11). */
  shoulder: Shoulder;
  /** The camera swaps shoulders by itself beside a wall (3.12). */
  autoShoulder: boolean;
  /** Field of view while aiming, for everything but the railgun's scope (3.13). */
  aimFov: number;
  /** The round map in the corner (4.7). */
  minimap: boolean;
  /** The scoreboard and the full map open and close on a press instead of being held (4.22). */
  boardToggle: boolean;
  /** Best time round the farm run in seconds, 0 for none yet (3.20). */
  courseBest: number;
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
  musicVolume: 0.5,
  aimSensitivity: 0.7,
  jetToggle: false,
  // On for phones: aiming and tapping fire at once is the hardest thing there (UX audit C12).
  autoFire: true,
  vibration: true,
  damageNumbers: true,
  runningTotal: false,
  holdFire: 'auto',
  killFeed: 'all',
  pad: { ...DEFAULT_PAD },
  touch: {},
  uiSize: 'normal',
  calmMenus: false,
  playlist: '',
  aiSkill: '',
  aimAssist: 'normal',
  deadzone: 0.1,
  stickCurve: 'standard',
  aimToggle: false,
  slideToggle: false,
  captions: false,
  crossColor: 'white',
  crossShape: 'standard',
  crossSize: 1,
  alertVolume: 0.6,
  gyroAim: false,
  gyroInvert: 'match',
  showStats: false,
  comfortDone: false,
  shoulder: 'right',
  autoShoulder: false,
  aimFov: 56,
  minimap: true,
  boardToggle: false,
  courseBest: 0,
};

export const FOV_RANGE: [number, number] = [60, 110];
export const AIM_FOV_RANGE: [number, number] = [40, 70];
export const DEADZONE_RANGE: [number, number] = [0.05, 0.35];
export const CROSS_SIZE_RANGE: [number, number] = [0.6, 1.8];
export const SENSITIVITY_RANGE: [number, number] = [0.2, 3];
export const AIM_SENSITIVITY_RANGE: [number, number] = [0.2, 1.5];
export const TOUCH_SIZE_RANGE: [number, number] = [0.6, 1.6];

/** How much of each motion effect a setting keeps. */
export function motionScale(m: Motion): number {
  return m === 'full' ? 1 : m === 'reduced' ? 0.35 : 0;
}

function oneOf<T extends string>(v: unknown, options: T[]): T | undefined {
  return options.find((o) => o === v);
}

/** Settings from anywhere (a save, a client) made safe: unknown or bad values fall back to defaults. */
export function cleanSettings(raw: unknown): PlayerSettings {
  const out: PlayerSettings = { ...DEFAULT_SETTINGS, keys: { ...DEFAULT_KEYS }, pad: { ...DEFAULT_PAD }, touch: {} };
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
  for (const k of ['effectsVolume', 'interfaceVolume', 'ambienceVolume', 'musicVolume', 'alertVolume'] as const) {
    const v = r[k];
    // Whole tenths, so the menu's steps land exactly.
    if (typeIs(v, 'number') && v === v) out[k] = math.clamp(math.floor(v * 10 + 0.5) / 10, 0, 1);
  }
  if (typeIs(r.aimSensitivity, 'number') && r.aimSensitivity === r.aimSensitivity)
    out.aimSensitivity = math.clamp(math.floor(r.aimSensitivity * 10 + 0.5) / 10, AIM_SENSITIVITY_RANGE[0], AIM_SENSITIVITY_RANGE[1]);
  out.killFeed = oneOf(r.killFeed, ['all', 'team', 'mine', 'off'] as KillFeed[]) ?? out.killFeed;
  out.uiSize = oneOf(r.uiSize, UI_SIZES) ?? out.uiSize;
  out.aimAssist = oneOf(r.aimAssist, AIM_ASSISTS) ?? out.aimAssist;
  out.gyroInvert = oneOf(r.gyroInvert, GYRO_INVERTS) ?? out.gyroInvert;
  out.holdFire = oneOf(r.holdFire, HOLD_FIRES) ?? out.holdFire;
  out.stickCurve = oneOf(r.stickCurve, STICK_CURVES) ?? out.stickCurve;
  out.crossColor = oneOf(r.crossColor, CROSS_COLORS) ?? out.crossColor;
  out.crossShape = oneOf(r.crossShape, CROSS_SHAPES) ?? out.crossShape;
  if (typeIs(r.deadzone, 'number') && r.deadzone === r.deadzone)
    out.deadzone = math.clamp(math.floor(r.deadzone * 100 + 0.5) / 100, DEADZONE_RANGE[0], DEADZONE_RANGE[1]);
  if (typeIs(r.crossSize, 'number') && r.crossSize === r.crossSize)
    out.crossSize = math.clamp(math.floor(r.crossSize * 10 + 0.5) / 10, CROSS_SIZE_RANGE[0], CROSS_SIZE_RANGE[1]);
  for (const k of ['jetToggle', 'autoFire', 'vibration', 'damageNumbers', 'runningTotal', 'calmMenus', 'aimToggle', 'slideToggle', 'captions', 'gyroAim', 'showStats', 'comfortDone', 'autoShoulder', 'minimap', 'boardToggle'] as const) {
    const v = r[k];
    if (typeIs(v, 'boolean')) out[k] = v;
  }
  out.shoulder = oneOf(r.shoulder, ['right', 'left'] as Shoulder[]) ?? out.shoulder;
  if (typeIs(r.aimFov, 'number') && r.aimFov === r.aimFov) out.aimFov = math.clamp(math.floor(r.aimFov + 0.5), AIM_FOV_RANGE[0], AIM_FOV_RANGE[1]);
  // Hundredths of a second; nobody gets round in under five.
  if (typeIs(r.courseBest, 'number') && r.courseBest >= 5 && r.courseBest < 3600) out.courseBest = math.floor(r.courseBest * 100 + 0.5) / 100;
  if (isPlaylistId(r.playlist)) out.playlist = r.playlist;
  out.aiSkill = oneOf(r.aiSkill, ['easy', 'normal', 'hard']) ?? out.aiSkill;
  if (typeIs(r.pad, 'table')) {
    const pad = r.pad as Record<string, unknown>;
    const used = new Set<string>();
    for (const a of PAD_ACTIONS) {
      const b = pad[a];
      if (typeIs(b, 'string') && (PAD_BUTTONS.includes(b) || b === '') && !used.has(b)) out.pad[a] = b;
      // An action added since this was saved, whose default the player gave to something else:
      // it takes a free button instead (ping and quick chat, launch phase 8).
      else if (b === undefined && used.has(out.pad[a])) out.pad[a] = PAD_BUTTONS.find((x) => !used.has(x)) ?? out.pad[a];
      if (out.pad[a] !== '') used.add(out.pad[a]);
    }
    // Two actions left on one button: both back to their defaults. (No button at all is fine.)
    const seen = new Map<string, string>();
    for (const a of PAD_ACTIONS) {
      if (out.pad[a] === '') continue;
      const other = seen.get(out.pad[a]);
      if (other !== undefined) {
        out.pad[a] = DEFAULT_PAD[a];
        out.pad[other] = DEFAULT_PAD[other];
      }
      seen.set(out.pad[a], a);
    }
  }
  if (typeIs(r.touch, 'table')) {
    const touch = r.touch as Record<string, unknown>;
    for (const b of TOUCH_BUTTONS) {
      const t = touch[b];
      if (!typeIs(t, 'table')) continue;
      const { x, y, size } = t as Record<string, unknown>;
      if (!typeIs(x, 'number') || !typeIs(y, 'number') || !typeIs(size, 'number')) continue;
      if (x !== x || y !== y || size !== size) continue;
      out.touch[b] = { x: math.clamp(x, 0, 1), y: math.clamp(y, 0, 1), size: math.clamp(size, TOUCH_SIZE_RANGE[0], TOUCH_SIZE_RANGE[1]) };
    }
  }
  if (typeIs(r.keys, 'table')) {
    const keys = r.keys as Record<string, unknown>;
    const used = new Set<string>();
    // What the player chose: an action added since never takes one of these.
    const chosen = new Set<string>();
    for (const a of BIND_ACTIONS) if (typeIs(keys[a], 'string')) chosen.add(keys[a] as string);
    for (const a of BIND_ACTIONS) {
      const k = keys[a];
      // A valid key name, not reserved, and not already taken by another action.
      if (typeIs(k, 'string') && k.size() > 0 && k.size() < 24 && !RESERVED_KEYS.includes(k) && !used.has(k)) out.keys[a] = k;
      else if (k === undefined && (used.has(out.keys[a]) || chosen.has(out.keys[a]))) out.keys[a] = SPARE_KEYS.find((x) => !used.has(x) && !chosen.has(x)) ?? out.keys[a];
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

/**
 * The jetpack on a key of its own, or back on the jump key (AAA audit 3.2). Space always jumps, so
 * moving the jetpack off it is all it takes.
 */
export function splitJet(keys: Record<BindAction, string>, apart: boolean): Record<BindAction, string> {
  if (!apart) return rebind(keys, 'jet', DEFAULT_KEYS.jet);
  if (keys.jet !== DEFAULT_KEYS.jet) return keys;
  const used = new Set<string>();
  for (const a of BIND_ACTIONS) used.add(keys[a]);
  return { ...keys, jet: SPARE_KEYS.find((k) => !used.has(k)) ?? 'G' };
}

/** Put `action` on controller `button`; an action already there swaps to `action`'s old button. */
export function rebindPad(pad: Record<string, string>, action: BindAction, button: string): Record<string, string> {
  if (!PAD_BUTTONS.includes(button) || !PAD_ACTIONS.includes(action)) return pad;
  const out = { ...pad };
  for (const a of PAD_ACTIONS) if (a !== action && out[a] === button) out[a] = pad[action];
  out[action] = button;
  return out;
}
