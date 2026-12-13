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
  AIM_SENSITIVITY_RANGE,
  DEFAULT_PAD,
  PAD_ACTIONS,
  PAD_BUTTONS,
  cleanSettings,
  rebind,
  rebindPad,
  type BindAction,
  type KillFeed,
  type Colorblind,
  type Effects,
  type Motion,
  type PlayerSettings,
  type Quality,
} from 'shared/settings';
import { setEffectsChoice } from './fxbudget';
import { FEEDBACK_MAX, type FeedbackKind } from 'shared/feedback';
import { setBusVolume } from './sound';
import { padName } from './padnames';

const pct = (v: number) => `${math.floor(v * 100 + 0.5)}%`;
import { BODY, C, DISPLAY, body, button, isPhone, make, popIn, screen, setSelected, sign, teamColor, setColorblind, title, LAYER } from './ui/style';
import { backdrop, closeButton, confirm, keepScroll, scrollArea, setBusy, slider, tabBar, toggleSwitch, tooltip } from './ui/kit';
import { ANIMALS, ANIMAL_IDS } from 'shared/animals';
import { MODES, MODE_IDS } from 'shared/modes';
import { drawIcon } from './ui/draw';

/**
 * Settings (plan 8.07, 8.18, 9.20), in a wood-sign menu with tabs:
 * - Controls: mouse sensitivity, invert look, field of view and key bindings.
 * - Gameplay: damage numbers, which knockouts the feed shows, and a box to report a bug or
 *   share an idea (launch phase 4, items 75, 149, 151 and 156).
 * - Graphics: quality, effects and camera motion.
 * - Sound: effects, menus and news, and the farm and weather, each 0 to 100%.
 * - Accessibility: colour-blind team colours, effects and motion again for quick reach.
 * P (or its rebound key) or the cog opens it; changes apply at once and the server saves them to
 * the player's account.
 */
const player = Players.LocalPlayer;

/** The "How to play" tab (launch phase 2, item 41): controls, animals, survival and each mode's goal. */
function howToPlay(parent: Instance): void {
  const scroll = make('ScrollingFrame', {
    BackgroundTransparency: 1,
    BorderSizePixel: 0,
    Size: UDim2.fromScale(1, 1),
    CanvasSize: UDim2.fromOffset(0, 0),
    AutomaticCanvasSize: Enum.AutomaticSize.Y,
    ScrollBarThickness: 6,
  }, parent);
  scrollArea(scroll);
  make('UIListLayout', { Padding: new UDim(0, 6), SortOrder: Enum.SortOrder.LayoutOrder }, scroll);
  let order = 0;
  const line = (text: string, head = false) =>
    make('TextLabel', {
      BackgroundTransparency: 1,
      Font: head ? DISPLAY : BODY,
      TextSize: head ? 18 : 15,
      TextColor3: head ? C.hay : C.light,
      TextWrapped: true,
      TextXAlignment: Enum.TextXAlignment.Left,
      AutomaticSize: Enum.AutomaticSize.Y,
      Size: new UDim2(1, -12, 0, 0),
      Text: text,
      LayoutOrder: order++,
    }, scroll);
  const raw = playerSettings().keys;
  const k = {} as Record<BindAction, string>;
  for (const a of BIND_ACTIONS) k[a] = raw[a].gsub('^Left', '')[0].gsub('^Right', '')[0];
  line('CONTROLS', true);
  line(`Move with W A S D. Space jumps; hold ${k.jet} in the air to fly with the jetpack. Click to shoot, 1 and 2 (or ${k.cycle}) switch weapons, ${k.reload} reloads, ${k.slide} slides downhill. Hold ${k.cursor} for the mouse pointer. Controllers: left stick, A, right trigger, Y and X.`);
  line('THE JETPACK', true);
  line('It refills once you have been on the ground for a moment. Run it dry and it overheats: it only works again once it is half full.');
  line('HEALTH', true);
  line('Go 5 seconds without taking damage or firing and you heal by yourself, a little faster as it goes on.');
  line('ANIMALS', true);
  for (const id of ANIMAL_IDS) line(`${ANIMALS[id].displayName}: ${ANIMALS[id].role}`);
  line('GAME MODES', true);
  for (const id of MODE_IDS) line(`${MODES[id].name}: ${MODES[id].tagline}`);
}

import { cornerButtons, settingsStatus } from './ui/menus';
export { settingsStatus };
let current: PlayerSettings = cleanSettings(undefined);
const listeners: ((s: PlayerSettings) => void)[] = [];

/** The settings in force now. */
export function playerSettings(): PlayerSettings {
  return current;
}

/** Opens the touch layout editor (set by ui/touch.ts, which this module mustn't import). */
export const touchEditor = { open: () => {} };

/** Change some settings from elsewhere (the touch layout editor): applied at once and saved. */
export function changeSettings(patch: Partial<PlayerSettings>): void {
  apply(cleanSettings({ ...current, ...patch }), true);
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
  setBusVolume('music', s.musicVolume);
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
  /** On or off: drawn as a switch (UI audit B3). */
  on?: () => boolean;
  /** A range: drawn as a slider. */
  range?: { min: number; max: number; step: number; get: () => number; set: (v: number) => void };
}

/** Sending a note: the reply from the server lands here. */
let feedbackReply: ((ok: boolean, message: string) => void) | undefined;

/** Report a bug or share an idea (launch phase 4, item 156): pick which, write, send. */
function feedbackBox(parent: GuiObject, y: number): void {
  title(parent, { Text: 'TELL US', TextXAlignment: Enum.TextXAlignment.Left, Size: UDim2.fromOffset(540, 20), Position: UDim2.fromOffset(0, y), TextColor3: C.hay });
  let kind: FeedbackKind = 'bug';
  const bug = button(parent, { Text: 'SOMETHING BROKE', Size: UDim2.fromOffset(200, 36), Position: UDim2.fromOffset(0, y + 28) }, C.secondary);
  const idea = button(parent, { Text: 'AN IDEA', Size: UDim2.fromOffset(150, 36), Position: UDim2.fromOffset(210, y + 28) }, C.secondary);
  setSelected(bug, true);
  setSelected(idea, false);
  const box = make('TextBox', {
    BackgroundColor3: C.pill, BorderSizePixel: 0, ClearTextOnFocus: false, MultiLine: true, TextWrapped: true,
    TextXAlignment: Enum.TextXAlignment.Left, TextYAlignment: Enum.TextYAlignment.Top, Font: BODY, TextSize: 16,
    TextColor3: C.light, PlaceholderColor3: Color3.fromRGB(176, 156, 128), PlaceholderText: 'What happened, and where? (a few words is fine)', Text: '',
    Position: UDim2.fromOffset(0, y + 74), Size: UDim2.fromOffset(522, 90),
  }, parent);
  make('UICorner', { CornerRadius: new UDim(0, 8) }, box);
  make('UIStroke', { Color: C.hay, Thickness: 1.5, Transparency: 0.55, ApplyStrokeMode: Enum.ApplyStrokeMode.Border }, box);
  make('UIPadding', { PaddingLeft: new UDim(0, 8), PaddingRight: new UDim(0, 8), PaddingTop: new UDim(0, 6) }, box);
  const send = button(parent, { Text: 'SEND', Size: UDim2.fromOffset(120, 36), Position: UDim2.fromOffset(402, y + 172) }, C.hay);
  const note = body(parent, { Text: 'Only the people making the game see this.', TextXAlignment: Enum.TextXAlignment.Left, Size: UDim2.fromOffset(390, 22), Position: UDim2.fromOffset(0, y + 179), TextColor3: C.muted });
  const pick = (k: FeedbackKind) => {
    kind = k;
    setSelected(bug, k === 'bug');
    setSelected(idea, k === 'idea');
    box.PlaceholderText = k === 'bug' ? 'What happened, and where? (a few words is fine)' : 'What would make the game more fun?';
  };
  bug.Activated.Connect(() => pick('bug'));
  idea.Activated.Connect(() => pick('idea'));
  // How much room is left (UI audit B24).
  const count = body(parent, { Text: `0 / ${FEEDBACK_MAX}`, TextXAlignment: Enum.TextXAlignment.Right, TextScaled: false, TextSize: 13, AnchorPoint: new Vector2(1, 0), Size: UDim2.fromOffset(120, 16), Position: UDim2.fromOffset(522, y + 52), TextColor3: C.muted });
  box.GetPropertyChangedSignal('Text').Connect(() => {
    if (box.Text.size() > FEEDBACK_MAX) box.Text = box.Text.sub(1, FEEDBACK_MAX);
    count.Text = `${box.Text.size()} / ${FEEDBACK_MAX}`;
    count.TextColor3 = box.Text.size() >= FEEDBACK_MAX ? C.warn : C.muted;
  });
  let busy = false;
  send.Activated.Connect(() => {
    if (busy) return;
    busy = true;
    note.Text = 'Sending...';
    setBusy(send, true);
    feedbackReply = (ok, message) => {
      busy = false;
      setBusy(send, false);
      if (!note.Parent) return;
      note.Text = message;
      note.TextColor3 = ok ? C.good : C.bad;
      if (ok) box.Text = '';
    };
    remote('Feedback').FireServer(kind, box.Text, deviceName());
    // No answer (a dropped message): let them try again.
    task.delay(10, () => {
      if (busy) feedbackReply?.(false, 'No answer. Please try again.');
    });
  });
}

type Tab = 'Controls' | 'Gameplay' | 'Graphics' | 'Sound' | 'Accessibility' | 'How to play';

const FEED_NAMES: Record<KillFeed, string> = { all: 'Everyone', team: 'My team', mine: 'Only mine' };
const FEEDS: KillFeed[] = ['all', 'team', 'mine'];

/** What kind of device the note came from, for bug reports. */
function deviceName(): string {
  if (UserInputService.GamepadEnabled && !UserInputService.KeyboardEnabled) return 'controller';
  if (UserInputService.TouchEnabled && !UserInputService.KeyboardEnabled) return 'touch';
  return UserInputService.TouchEnabled ? 'keyboard+touch' : 'keyboard';
}

export function startSettings(): void {
  remote('Settings').OnClientEvent.Connect((raw: unknown) => apply(cleanSettings(raw), false));
  remote('Feedback').OnClientEvent.Connect((ok: unknown, message: unknown) => feedbackReply?.(ok === true, typeIs(message, 'string') ? message : ''));
  apply(current, false);

  const canvas = screen('Settings', LAYER.settings);
  // The same wood as LOCKER and the camera beside it (UI audit C13), and it says what it is (C15).
  const cog = button(canvas, { Text: '', Size: UDim2.fromOffset(40, 40), Position: UDim2.fromOffset(10, 10) }, C.wood);
  drawIcon(cog, 'gear', 22, C.light, C.wood);
  cornerButtons.push(cog);
  tooltip(cog, () => `Settings (${current.keys.settings})`);
  const panel = sign(canvas, { AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.5), Size: UDim2.fromOffset(680, 560), Visible: false }, 6);
  title(panel, { Text: 'SETTINGS', Position: UDim2.fromOffset(0, 12), Size: new UDim2(1, 0, 0, 36), TextColor3: C.hay });
  backdrop(panel);
  closeButton(panel, { Position: new UDim2(1, -12, 0, 12) }, () => toggle());
  // Scrolls when a tab holds more than fits (Controls does).
  const body0 = make('ScrollingFrame', {
    BackgroundTransparency: 1, BorderSizePixel: 0, Position: UDim2.fromOffset(24, 110), Size: new UDim2(1, -36, 1, -150),
    CanvasSize: UDim2.fromOffset(0, 0), AutomaticCanvasSize: Enum.AutomaticSize.Y,
  }, panel);
  scrollArea(body0);
  const hint = body(panel, { Text: 'Saved to your account.', AnchorPoint: new Vector2(0.5, 1), Position: new UDim2(0.5, 0, 1, -10), Size: new UDim2(1, -40, 0, 20), TextColor3: C.muted });

  let tab: Tab = 'Controls';
  let listening: BindAction | undefined;
  /** Waiting for a controller button for this action (item 86). */
  let listeningPad: BindAction | undefined;
  // One text size for every tab, so the long names don't shrink alone.
  const tabButtons = tabBar<Tab>(panel, UDim2.fromOffset(24, 58),
    (['Controls', 'Gameplay', 'Graphics', 'Sound', 'Accessibility', 'How to play'] as Tab[]).map((t) => ({ key: t, label: t.upper(), width: 100 })),
    40, (t) => {
      tab = t;
      listening = undefined;
      listeningPad = undefined;
      build();
    }, 6, 12);

  const set = (patch: Partial<PlayerSettings>) => apply(cleanSettings({ ...current, ...patch }), true);
  const motionRow: Row = { name: 'Camera shake and motion', value: () => NAMES[current.motion], step: (d) => set({ motion: cycle(MOTIONS, current.motion, d) }) };
  const effectsRow: Row = { name: 'Particles and screen effects', value: () => NAMES[current.effects], step: (d) => set({ effects: cycle(EFFECTS, current.effects, d) }) };
  const rows: Record<Tab, Row[]> = {
    Controls: [
      { name: 'Mouse sensitivity', value: () => string.format('%.1f', current.sensitivity), step: (d) => set({ sensitivity: math.clamp(current.sensitivity + d * 0.1, SENSITIVITY_RANGE[0], SENSITIVITY_RANGE[1]) }) },
      { name: 'Invert look', value: () => (current.invertY ? 'On' : 'Off'), step: () => set({ invertY: !current.invertY }), on: () => current.invertY },
      { name: 'Field of view', value: () => `${current.fov}°`, step: (d) => set({ fov: math.clamp(current.fov + d * 5, FOV_RANGE[0], FOV_RANGE[1]) }) },
      { name: 'Aiming look speed', value: () => `${math.floor(current.aimSensitivity * 100 + 0.5)}%`, step: (d) => set({ aimSensitivity: math.clamp(current.aimSensitivity + d * 0.1, AIM_SENSITIVITY_RANGE[0], AIM_SENSITIVITY_RANGE[1]) }) },
      { name: 'Jetpack', value: () => (current.jetToggle ? 'Press to toggle' : 'Hold'), step: () => set({ jetToggle: !current.jetToggle }) },
      { name: 'Vibration', value: () => (current.vibration ? 'On' : 'Off'), step: () => set({ vibration: !current.vibration }), on: () => current.vibration },
      ...(UserInputService.TouchEnabled || isPhone()
        ? [{ name: 'Touch auto-fire', value: () => (current.autoFire ? 'On' : 'Off'), step: () => set({ autoFire: !current.autoFire }), on: () => current.autoFire }]
        : []),
    ],
    Gameplay: [
      { name: 'Damage numbers', value: () => (current.damageNumbers ? 'On' : 'Off'), step: () => set({ damageNumbers: !current.damageNumbers }), on: () => current.damageNumbers },
      { name: 'Knockouts in the feed', value: () => FEED_NAMES[current.killFeed], step: (d) => set({ killFeed: cycle(FEEDS, current.killFeed, d) }) },
    ],
    Graphics: [
      { name: 'Graphics quality', value: () => NAMES[current.quality], step: (d) => set({ quality: cycle(QUALITIES, current.quality, d) }) },
      effectsRow,
      motionRow,
    ],
    Sound: [
      { name: 'Effects volume', value: () => pct(current.effectsVolume), step: (d) => set({ effectsVolume: math.clamp(current.effectsVolume + d * 0.1, 0, 1) }), range: { min: 0, max: 1, step: 0.05, get: () => current.effectsVolume, set: (v) => set({ effectsVolume: v }) } },
      { name: 'Menus and news volume', value: () => pct(current.interfaceVolume), step: (d) => set({ interfaceVolume: math.clamp(current.interfaceVolume + d * 0.1, 0, 1) }), range: { min: 0, max: 1, step: 0.05, get: () => current.interfaceVolume, set: (v) => set({ interfaceVolume: v }) } },
      { name: 'Farm and weather volume', value: () => pct(current.ambienceVolume), step: (d) => set({ ambienceVolume: math.clamp(current.ambienceVolume + d * 0.1, 0, 1) }), range: { min: 0, max: 1, step: 0.05, get: () => current.ambienceVolume, set: (v) => set({ ambienceVolume: v }) } },
      { name: 'Music volume', value: () => pct(current.musicVolume), step: (d) => set({ musicVolume: math.clamp(current.musicVolume + d * 0.1, 0, 1) }), range: { min: 0, max: 1, step: 0.05, get: () => current.musicVolume, set: (v) => set({ musicVolume: v }) } },
    ],
    Accessibility: [
      { name: 'Colour-blind team colours', value: () => NAMES[current.colorblind], step: (d) => set({ colorblind: cycle(BLINDS, current.colorblind, d) }) },
      effectsRow,
      motionRow,
    ],
    'How to play': [],
  };

  const refreshers: (() => void)[] = [];
  let shownTab: Tab | undefined;
  const build = () => {
    // Changing a setting rebuilds the list; keep its scroll place (UI audit B21).
    const restore = shownTab === tab ? keepScroll(body0) : undefined;
    shownTab = tab;
    body0.ClearAllChildren();
    refreshers.clear();
    tabButtons.select(tab);
    if (restore) restore(body0);
    else body0.CanvasPosition = Vector2.zero;
    if (tab === 'How to play') {
      howToPlay(body0);
      return;
    }
    let y = 0;
    for (const r of rows[tab]) {
      title(body0, { Text: r.name, TextXAlignment: Enum.TextXAlignment.Left, Size: UDim2.fromOffset(280, 26), Position: UDim2.fromOffset(0, y + 6), TextColor3: C.light });
      if (r.on) {
        const sw = toggleSwitch(body0, { Position: UDim2.fromOffset(310, y + 3) }, r.on(), () => r.step(1));
        refreshers.push(() => sw.set(r.on!()));
        y += 48;
        continue;
      }
      if (r.range) {
        const g = r.range;
        const sl = slider(body0, { Position: UDim2.fromOffset(310, y + 3), Size: UDim2.fromOffset(238, 32) }, g.min, g.max, g.step, g.get(), () => r.value(), g.set);
        refreshers.push(() => sl.set(g.get()));
        y += 48;
        continue;
      }
      const minus = button(body0, { Text: '', Size: UDim2.fromOffset(40, 38), Position: UDim2.fromOffset(310, y) }, C.cream);
      drawIcon(minus, 'left', 18, C.light);
      const shown = title(body0, { Text: r.value(), Size: UDim2.fromOffset(150, 26), Position: UDim2.fromOffset(354, y + 6) });
      const plus = button(body0, { Text: '', Size: UDim2.fromOffset(40, 38), Position: UDim2.fromOffset(508, y) }, C.cream);
      drawIcon(plus, 'right', 18, C.light);
      minus.Activated.Connect(() => r.step(-1));
      plus.Activated.Connect(() => r.step(1));
      refreshers.push(() => (shown.Text = r.value()));
      y += 48;
    }
    if (tab === 'Gameplay') feedbackBox(body0, y + 10);
    if (tab === 'Controls') {
      if (UserInputService.TouchEnabled || isPhone()) {
        const move = button(body0, { Text: 'MOVE TOUCH BUTTONS', Size: UDim2.fromOffset(260, 40), Position: UDim2.fromOffset(0, y) }, C.hay);
        move.Activated.Connect(() => {
          toggle();
          touchEditor.open();
        });
        y += 52;
      }
      title(body0, { Text: 'KEYS AND CONTROLLER  (click one, then press the new key or button)', TextXAlignment: Enum.TextXAlignment.Left, Size: UDim2.fromOffset(540, 20), Position: UDim2.fromOffset(0, y + 4), TextColor3: C.hay });
      y += 30;
      BIND_ACTIONS.forEach((a, i) => {
        const yy = y + i * 36;
        body(body0, { Text: BIND_NAMES[a], TextXAlignment: Enum.TextXAlignment.Left, Size: UDim2.fromOffset(190, 22), Position: UDim2.fromOffset(0, yy + 5), TextColor3: C.cream });
        const b = button(body0, { Text: current.keys[a], Size: UDim2.fromOffset(150, 32), Position: UDim2.fromOffset(200, yy) }, C.cream);
        b.Activated.Connect(() => {
          listening = a;
          listeningPad = undefined;
          refreshers.forEach((f) => f());
          popIn(b);
        });
        refreshers.push(() => (b.Text = listening === a ? 'press a key' : current.keys[a]));
        if (PAD_ACTIONS.includes(a)) {
          const pb = button(body0, { Text: padName(current.pad[a]), Size: UDim2.fromOffset(160, 32), Position: UDim2.fromOffset(362, yy) }, C.cream);
          pb.Activated.Connect(() => {
            listeningPad = a;
            listening = undefined;
            refreshers.forEach((f) => f());
            popIn(pb);
          });
          refreshers.push(() => (pb.Text = listeningPad === a ? 'press a button' : padName(current.pad[a])));
        }
      });
      const reset = button(body0, { Text: 'RESET KEYS AND BUTTONS', Size: UDim2.fromOffset(260, 32), Position: UDim2.fromOffset(262, y + BIND_ACTIONS.size() * 36 + 6) }, C.cream);
      // Can't be undone, so ask first (UI audit B9).
      reset.Activated.Connect(() =>
        confirm('RESET EVERY KEY?', 'Every key and controller button goes back to how the game came. Your other settings stay.', 'RESET', () =>
          set({ keys: { ...DEFAULT_KEYS }, pad: { ...DEFAULT_PAD } }),
        ),
      );
    }
  };
  build();
  onSettings(() => refreshers.forEach((f) => f()));

  const toggle = () => {
    settingsStatus.open = !settingsStatus.open;
    listening = undefined;
    listeningPad = undefined;
    panel.Visible = settingsStatus.open;
    if (settingsStatus.open) {
      build();
      popIn(panel);
    }
  };
  cog.Activated.Connect(toggle);
  // In Studio, DevSettings (a tab's name) opens Settings on that tab, to look at it from a script.
  if (game.GetService('RunService').IsStudio())
    Players.LocalPlayer.GetAttributeChangedSignal('DevSettings').Connect(() => {
      const v = Players.LocalPlayer.GetAttribute('DevSettings');
      if (typeIs(v, 'string')) {
        tab = v as Tab;
        if (!settingsStatus.open) toggle();
        else build();
      } else if (settingsStatus.open) toggle();
    });
  UserInputService.InputBegan.Connect((input, processed) => {
    if (listeningPad && input.UserInputType.Name.find('Gamepad')[0] !== undefined) {
      const name = input.KeyCode.Name;
      if (name === 'ButtonB') listeningPad = undefined;
      else if (!PAD_BUTTONS.includes(name)) hint.Text = `${padName(name)} is kept for the game. Pick another button.`;
      else {
        set({ pad: rebindPad(current.pad, listeningPad, name) });
        hint.Text = 'Saved to your account.';
        listeningPad = undefined;
      }
      refreshers.forEach((f) => f());
      return;
    }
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
    // Escape or B closes it even when Roblox (or the note box) has also seen the key (item 155).
    if (settingsStatus.open && (input.KeyCode === Enum.KeyCode.Escape || input.KeyCode === Enum.KeyCode.ButtonB)) return toggle();
    if (processed) return;
    if (input.KeyCode.Name === current.keys.settings) toggle();
  });
}
