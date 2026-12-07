/**
 * Rebindable keys (Sprint 9). Every action has up to two codes: KeyboardEvent codes, or
 * `Mouse0`/`Mouse1`/`Mouse2` for buttons. Saved in localStorage; the controls read them every
 * tick, and the settings screen rebinds by listening for the next key.
 */
export const ACTIONS = [
  'forward',
  'back',
  'left',
  'right',
  'ski',
  'jet',
  'jump',
  'fire',
  'grenade',
  'use',
  'deploy',
  'loadout',
  'respawn',
  'scores',
  'view',
  'quickChat',
  'ping',
  'map',
  'weapon1',
  'weapon2',
  'weapon3',
  'weapon4',
] as const;
export type Action = (typeof ACTIONS)[number];
export type Bindings = Record<Action, string[]>;

export const ACTION_LABELS: Record<Action, string> = {
  forward: 'Forward',
  back: 'Back',
  left: 'Left',
  right: 'Right',
  ski: 'Ski (hold)',
  jet: 'Jet',
  jump: 'Jump',
  fire: 'Fire',
  grenade: 'Grenade',
  use: 'Use station / pad',
  deploy: 'Deploy',
  loadout: 'Class and loadout',
  respawn: 'Respawn',
  scores: 'Scores',
  view: 'First / third person',
  quickChat: 'Quick chat',
  ping: 'Ping',
  map: 'Command map',
  weapon1: 'Weapon 1',
  weapon2: 'Weapon 2',
  weapon3: 'Weapon 3',
  weapon4: 'Weapon 4',
};

export const DEFAULT_BINDINGS: Bindings = {
  forward: ['KeyW', 'ArrowUp'],
  back: ['KeyS', 'ArrowDown'],
  left: ['KeyA', 'ArrowLeft'],
  right: ['KeyD', 'ArrowRight'],
  ski: ['Space'],
  jet: ['Mouse2', 'ShiftLeft'],
  jump: ['KeyC'],
  fire: ['Mouse0'],
  grenade: ['KeyG', 'Mouse1'],
  use: ['KeyE'],
  deploy: ['KeyQ'],
  loadout: ['KeyB'],
  respawn: ['KeyR'],
  scores: ['Tab'],
  view: ['KeyV'],
  quickChat: ['KeyZ'],
  ping: ['KeyF'],
  map: ['KeyM'],
  weapon1: ['Digit1'],
  weapon2: ['Digit2'],
  weapon3: ['Digit3'],
  weapon4: ['Digit4'],
};

const KEY = 'spectrum.bindings';

export function loadBindings(): Bindings {
  const b = structuredClone(DEFAULT_BINDINGS);
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Bindings>;
    for (const a of ACTIONS) {
      const v = raw[a];
      if (Array.isArray(v) && v.every((c) => typeof c === 'string')) b[a] = v.slice(0, 2);
    }
  } catch {
    /* storage blocked or corrupt */
  }
  return b;
}

export function saveBindings(b: Bindings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(b));
  } catch {
    /* storage blocked */
  }
}

/**
 * Bind `code` as the first key of `action`. A code can do one thing: it is taken off any
 * other action (which keeps its second key, or goes unbound until rebound).
 */
export function rebind(b: Bindings, action: Action, code: string): Bindings {
  for (const a of ACTIONS) b[a] = b[a].filter((c) => c !== code);
  b[action] = [code, ...b[action]].slice(0, 2);
  return b;
}

/** Readable key name: "KeyW" → "W", "Mouse2" → "Right mouse". */
export function keyName(code: string | undefined): string {
  if (!code) return '—';
  const named: Record<string, string> = {
    Mouse0: 'Left mouse',
    Mouse1: 'Middle mouse',
    Mouse2: 'Right mouse',
    Space: 'Space',
    ShiftLeft: 'Left Shift',
    ShiftRight: 'Right Shift',
    ControlLeft: 'Left Ctrl',
    AltLeft: 'Left Alt',
    ArrowUp: '↑',
    ArrowDown: '↓',
    ArrowLeft: '←',
    ArrowRight: '→',
    Tab: 'Tab',
    CapsLock: 'Caps Lock',
  };
  if (named[code]) return named[code];
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  return code;
}

/** "W / ↑" for an action. */
export const bindingLabel = (b: Bindings, a: Action): string =>
  b[a].length ? b[a].map(keyName).join(' / ') : '—';
