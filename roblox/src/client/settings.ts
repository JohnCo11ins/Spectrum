import { Players, UserInputService } from '@rbxts/services';
import { TEAM_COLORS, remote } from 'shared/net';
import {
  BIND_ACTIONS,
  BIND_NAMES,
  DEFAULT_KEYS,
  DEFAULT_SETTINGS,
  FOV_RANGE,
  RESERVED_KEYS,
  SENSITIVITY_RANGE,
  cleanSettings,
  rebind,
  type BindAction,
  type Colorblind,
  type Effects,
  type Motion,
  type PlayerSettings,
  type Quality,
} from 'shared/settings';
import { setEffectsChoice } from './fxbudget';
import { setBusVolume } from './sound';

const pct = (v: number) => `${math.floor(v * 100 + 0.5)}%`;
import { C, body, button, make, popIn, screen, sign, teamColor, setColorblind, title } from './ui/style';

/**
 * Settings (plan 8.07, 8.18, 9.20), in a wood-sign menu with four tabs:
 * - Controls: mouse sensitivity, invert look, field of view and key bindings.
 * - Graphics: quality, effects and camera motion.
 * - Sound: effects, menus and news, and the farm and weather, each 0 to 100%.
 * - Accessibility: colour-blind team colours, effects and motion again for quick reach.
 * P (or its rebound key) or the cog opens it; changes apply at once and the server saves them to
 * the player's account.
 */
const player = Players.LocalPlayer;

export const settingsStatus = { open: false };
let current: PlayerSettings = { ...DEFAULT_SETTINGS, keys: { ...DEFAULT_KEYS } };
const listeners: ((s: PlayerSettings) => void)[] = [];

/** The settings in force now. */
export function playerSettings(): PlayerSettings {
  return current;
}

/** Called now and whenever the settings change. */
export function onSettings(fn: (s: PlayerSettings) => void): void {
  listeners.push(fn);
  fn(current);
}

const QUALITY_LEVEL: Record<Quality, number> = { auto: 0, low: 2, medium: 5, high: 10 };

function apply(s: PlayerSettings, send: boolean): void {
  current = s;
  UserInputService.MouseDeltaSensitivity = s.sensitivity;
  setEffectsChoice(QUALITY_LEVEL[s.quality], s.effects === 'reduced');
  setColorblind(s.colorblind);
  setBusVolume('sfx', s.effectsVolume);
  setBusVolume('ui', s.interfaceVolume);
  setBusVolume('amb', s.ambienceVolume);
  // Team colours everywhere on this screen (pennants, outlines, markers) follow the choice.
  TEAM_COLORS[0] = teamColor(0);
  TEAM_COLORS[1] = teamColor(1);
  for (const fn of listeners) fn(s);
  if (send) remote('Settings').FireServer(s);
}

function cycle<T extends defined>(list: T[], value: T, step: number): T {
  return list[(list.indexOf(value) + step + list.size()) % list.size()];
}

const MOTIONS: Motion[] = ['full', 'reduced', 'off'];
const QUALITIES: Quality[] = ['auto', 'low', 'medium', 'high'];
const BLINDS: Colorblind[] = ['standard', 'deuteranopia', 'protanopia', 'tritanopia'];
const EFFECTS: Effects[] = ['full', 'reduced'];
const NAMES: Record<string, string> = {
  full: 'Full', reduced: 'Reduced', off: 'Off', auto: 'Automatic', low: 'Low', medium: 'Medium', high: 'High',
  standard: 'Standard', deuteranopia: 'Deuteranopia', protanopia: 'Protanopia', tritanopia: 'Tritanopia',
};

interface Row {
  name: string;
  value: () => string;
  step: (dir: number) => void;
}

type Tab = 'Controls' | 'Graphics' | 'Sound' | 'Accessibility';

export function startSettings(): void {
  remote('Settings').OnClientEvent.Connect((raw: unknown) => apply(cleanSettings(raw), false));
  apply(current, false);

  const canvas = screen('Settings', 20);
  const cog = button(canvas, { Text: '⚙', Size: UDim2.fromOffset(40, 40), Position: UDim2.fromOffset(10, 10), TextColor3: C.ink }, C.barn);
  const panel = sign(canvas, { AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.5), Size: UDim2.fromOffset(600, 560), Visible: false }, 6);
  title(panel, { Text: 'SETTINGS', Position: UDim2.fromOffset(0, 12), Size: new UDim2(1, 0, 0, 36), TextColor3: C.hay });
  const close = button(panel, { Text: 'X', AnchorPoint: new Vector2(1, 0), Position: new UDim2(1, -12, 0, 12), Size: UDim2.fromOffset(36, 36) }, C.cream);
  const body0 = make('Frame', { BackgroundTransparency: 1, Position: UDim2.fromOffset(24, 110), Size: new UDim2(1, -48, 1, -150) }, panel);
  const hint = body(panel, { Text: 'Saved to your account.', AnchorPoint: new Vector2(0.5, 1), Position: new UDim2(0.5, 0, 1, -10), Size: new UDim2(1, -40, 0, 20), TextColor3: C.creamDark });

  let tab: Tab = 'Controls';
  let listening: BindAction | undefined;
  const tabButtons = new Map<Tab, TextButton>();
  (['Controls', 'Graphics', 'Sound', 'Accessibility'] as Tab[]).forEach((t, i) => {
    const b = button(panel, { Text: t.upper(), Position: UDim2.fromOffset(24 + i * 140, 58), Size: UDim2.fromOffset(132, 40) }, C.cream);
    b.Activated.Connect(() => {
      tab = t;
      listening = undefined;
      build();
    });
    tabButtons.set(t, b);
  });

  const set = (patch: Partial<PlayerSettings>) => apply(cleanSettings({ ...current, ...patch }), true);
  const motionRow: Row = { name: 'Camera shake and motion', value: () => NAMES[current.motion], step: (d) => set({ motion: cycle(MOTIONS, current.motion, d) }) };
  const effectsRow: Row = { name: 'Particles and screen effects', value: () => NAMES[current.effects], step: (d) => set({ effects: cycle(EFFECTS, current.effects, d) }) };
  const rows: Record<Tab, Row[]> = {
    Controls: [
      { name: 'Mouse sensitivity', value: () => string.format('%.1f', current.sensitivity), step: (d) => set({ sensitivity: math.clamp(current.sensitivity + d * 0.1, SENSITIVITY_RANGE[0], SENSITIVITY_RANGE[1]) }) },
      { name: 'Invert look', value: () => (current.invertY ? 'On' : 'Off'), step: () => set({ invertY: !current.invertY }) },
      { name: 'Field of view', value: () => `${current.fov}°`, step: (d) => set({ fov: math.clamp(current.fov + d * 5, FOV_RANGE[0], FOV_RANGE[1]) }) },
    ],
    Graphics: [
      { name: 'Graphics quality', value: () => NAMES[current.quality], step: (d) => set({ quality: cycle(QUALITIES, current.quality, d) }) },
      effectsRow,
      motionRow,
    ],
    Sound: [
      { name: 'Effects volume', value: () => pct(current.effectsVolume), step: (d) => set({ effectsVolume: math.clamp(current.effectsVolume + d * 0.1, 0, 1) }) },
      { name: 'Menus and news volume', value: () => pct(current.interfaceVolume), step: (d) => set({ interfaceVolume: math.clamp(current.interfaceVolume + d * 0.1, 0, 1) }) },
      { name: 'Farm and weather volume', value: () => pct(current.ambienceVolume), step: (d) => set({ ambienceVolume: math.clamp(current.ambienceVolume + d * 0.1, 0, 1) }) },
    ],
    Accessibility: [
      { name: 'Colour-blind team colours', value: () => NAMES[current.colorblind], step: (d) => set({ colorblind: cycle(BLINDS, current.colorblind, d) }) },
      effectsRow,
      motionRow,
    ],
  };

  const refreshers: (() => void)[] = [];
  const build = () => {
    body0.ClearAllChildren();
    refreshers.clear();
    for (const [t, b] of tabButtons) b.BackgroundColor3 = t === tab ? C.hay : C.cream;
    let y = 0;
    for (const r of rows[tab]) {
      title(body0, { Text: r.name, TextXAlignment: Enum.TextXAlignment.Left, Size: UDim2.fromOffset(280, 26), Position: UDim2.fromOffset(0, y + 6), TextColor3: C.ink });
      const minus = button(body0, { Text: '‹', Size: UDim2.fromOffset(40, 38), Position: UDim2.fromOffset(310, y) }, C.cream);
      const shown = title(body0, { Text: r.value(), Size: UDim2.fromOffset(150, 26), Position: UDim2.fromOffset(354, y + 6) });
      const plus = button(body0, { Text: '›', Size: UDim2.fromOffset(40, 38), Position: UDim2.fromOffset(508, y) }, C.cream);
      minus.Activated.Connect(() => r.step(-1));
      plus.Activated.Connect(() => r.step(1));
      refreshers.push(() => (shown.Text = r.value()));
      y += 48;
    }
    if (tab === 'Controls') {
      title(body0, { Text: 'KEYS  (click one, then press the new key)', TextXAlignment: Enum.TextXAlignment.Left, Size: UDim2.fromOffset(540, 20), Position: UDim2.fromOffset(0, y + 4), TextColor3: C.hay });
      y += 30;
      BIND_ACTIONS.forEach((a, i) => {
        const col = i % 2;
        const row = math.floor(i / 2);
        const x = col * 280;
        const yy = y + row * 34;
        body(body0, { Text: BIND_NAMES[a], TextXAlignment: Enum.TextXAlignment.Left, Size: UDim2.fromOffset(150, 22), Position: UDim2.fromOffset(x, yy + 5), TextColor3: C.cream });
        const b = button(body0, { Text: current.keys[a], Size: UDim2.fromOffset(110, 30), Position: UDim2.fromOffset(x + 156, yy) }, C.cream);
        b.Activated.Connect(() => {
          listening = a;
          b.Text = '…';
          popIn(b);
        });
        refreshers.push(() => (b.Text = listening === a ? 'press a key' : current.keys[a]));
      });
      const reset = button(body0, { Text: 'RESET KEYS', Size: UDim2.fromOffset(150, 30), Position: UDim2.fromOffset(436, y + math.ceil(BIND_ACTIONS.size() / 2) * 34) }, C.cream);
      reset.Activated.Connect(() => set({ keys: { ...DEFAULT_KEYS } }));
    }
  };
  build();
  onSettings(() => refreshers.forEach((f) => f()));

  const toggle = () => {
    settingsStatus.open = !settingsStatus.open;
    listening = undefined;
    panel.Visible = settingsStatus.open;
    if (settingsStatus.open) {
      build();
      popIn(panel);
    }
  };
  cog.Activated.Connect(toggle);
  close.Activated.Connect(toggle);
  UserInputService.InputBegan.Connect((input, processed) => {
    if (listening && input.UserInputType === Enum.UserInputType.Keyboard) {
      const name = input.KeyCode.Name;
      if (name === 'Escape') listening = undefined;
      else if (RESERVED_KEYS.includes(name)) hint.Text = `${name} is kept for the game. Pick another key.`;
      else {
        set({ keys: rebind(current.keys, listening, name) });
        hint.Text = 'Saved to your account.';
        listening = undefined;
      }
      refreshers.forEach((f) => f());
      return;
    }
    if (processed) return;
    if (input.KeyCode.Name === current.keys.settings) toggle();
    else if (settingsStatus.open && (input.KeyCode === Enum.KeyCode.Escape || input.KeyCode === Enum.KeyCode.ButtonB)) toggle();
  });
}
