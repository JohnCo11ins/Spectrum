import { GuiService, Players, UserInputService } from '@rbxts/services';
import { TEAM_COLORS, matchState, remote } from 'shared/net';
import {
  AIM_FOV_RANGE,
  splitJet,
  GYRO_INVERTS,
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
  UI_SIZES,
  UI_SIZE_SCALE,
  AIM_ASSISTS,
  STICK_CURVES,
  HOLD_FIRES,
  CROSS_COLORS,
  CROSS_SHAPES,
  CROSS_SIZE_RANGE,
  DEADZONE_RANGE,
} from 'shared/settings';
import { setEffectsChoice } from './fxbudget';
import { FEEDBACK_MAX, type FeedbackKind } from 'shared/feedback';
import { setBusVolume } from './sound';
import { padName } from './padnames';
import { inputKind, labelIn } from './holding';
import { RECOVER_DELAY } from 'shared/recovery';

const pct = (v: number) => `${math.floor(v * 100 + 0.5)}%`;
import { BODY, C, body, button, corner, isPhone, make, plate, popIn, screen, setSelected, setUiPrefs, stroke, sideColor, teamColor, setColorblind, title, LAYER } from './ui/style';
import { backdrop, closeButton, confirm, keepScroll, keyCap, scrollArea, setBusy, slider, toggleSwitch, tooltip } from './ui/kit';
import { animalIcon, glyphIcon, modeIcon } from './ui/icons';
import { play } from './sound';
import { ANIMALS, ANIMAL_IDS } from 'shared/animals';
import { ABILITIES } from 'shared/abilities';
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

/**
 * The "How to play" tab (launch phase 2, item 41), as short cards rather than a page of text
 * (UI audit E11): one per control, then the jetpack and health, each animal and each mode, every
 * card with a picture.
 */
function howToPlay(parent: Instance): void {
  const scroll = make('ScrollingFrame', {
    BackgroundTransparency: 1, BorderSizePixel: 0, Size: UDim2.fromScale(1, 1), CanvasSize: UDim2.fromOffset(0, 0),
    AutomaticCanvasSize: Enum.AutomaticSize.Y, ScrollBarThickness: 6,
  }, parent);
  scrollArea(scroll, undefined, true);
  make('UIListLayout', { Padding: new UDim(0, 10), SortOrder: Enum.SortOrder.LayoutOrder }, scroll);
  let order = 0;
  // In the words, keys and buttons of whatever the player is holding.
  const kind = inputKind();
  const k = {} as Record<BindAction, string>;
  for (const a of BIND_ACTIONS) k[a] = labelIn(playerSettings(), a);
  const head = (text: string) =>
    title(scroll, { Text: text, LayoutOrder: order++, Size: new UDim2(1, -12, 0, 24), TextXAlignment: Enum.TextXAlignment.Left, TextColor3: C.hay });
  /** A grid of cards: a picture on the left, a name and one or two lines beside it. */
  const cards = (list: { name: string; line: string; picture: (f: Frame) => void }[]) => {
    const grid = make('Frame', { BackgroundTransparency: 1, LayoutOrder: order++, Size: new UDim2(1, -12, 0, 0), AutomaticSize: Enum.AutomaticSize.Y }, scroll);
    make('UIGridLayout', { CellSize: UDim2.fromOffset(290, 82), CellPadding: UDim2.fromOffset(10, 10), SortOrder: Enum.SortOrder.LayoutOrder }, grid);
    list.forEach((c, i) => {
      const card = make('Frame', { BackgroundColor3: C.pill, BackgroundTransparency: 0.15, BorderSizePixel: 0, LayoutOrder: i }, grid);
      corner(card, 10);
      stroke(card, C.hay, 1, 0.75);
      const pic = make('Frame', { BackgroundTransparency: 1, Position: UDim2.fromOffset(10, 11), Size: UDim2.fromOffset(60, 60) }, card);
      c.picture(pic);
      title(card, { Text: c.name, Position: UDim2.fromOffset(80, 8), Size: UDim2.fromOffset(200, 22), TextScaled: false, TextSize: 17, TextXAlignment: Enum.TextXAlignment.Left, TextTruncate: Enum.TextTruncate.AtEnd, TextColor3: C.hay });
      body(card, { Text: c.line, Position: UDim2.fromOffset(80, 32), Size: UDim2.fromOffset(200, 44), TextScaled: false, TextSize: 14, TextWrapped: true, TextXAlignment: Enum.TextXAlignment.Left, TextYAlignment: Enum.TextYAlignment.Top, TextColor3: C.light });
    });
  };
  const cap = (label: string) => (f: Frame) => {
    const c = keyCap(f, { AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.5) }, label);
    // A long name ("Alt/Option") shrinks to the picture's place rather than covering the words.
    if (c.Size.X.Offset > 60) c.Size = UDim2.fromOffset(60, 30);
  };
  const icon = (kind: Parameters<typeof drawIcon>[1]) => (f: Frame) => drawIcon(f, kind, 44, C.hay, C.pill);
  head('CONTROLS');
  if (kind === 'touch')
    cards([
      { name: 'MOVE', line: 'Drag on the left of the screen to run. Drag on the right to look.', picture: icon('hero') },
      { name: 'SHOOT', line: 'Hold FIRE.', picture: icon('crosshair') },
      { name: 'FLY', line: 'Tap JET to jump, then hold it in the air for the jetpack.', picture: icon('jet') },
      { name: 'SLIDE', line: 'Hold SLIDE while running. Stand still and it crouches.', picture: icon('slide') },
      { name: 'HERO ABILITY', line: 'Tap the round button above SWAP. Each hero has their own.', picture: icon('star') },
      { name: 'SWITCH WEAPON', line: 'Tap SWAP.', picture: icon('swap') },
      { name: 'RELOAD', line: 'Tap RELOAD.', picture: icon('reload') },
      { name: 'BONK', line: 'Tap BONK to hit someone right in front of you.', picture: icon('star') },
      { name: 'YOUR HERO', line: 'Tap HERO to change hero or weapons.', picture: icon('hero') },
      { name: 'PING', line: 'Tap TALK, then PING, to mark a spot for your team.', picture: icon('eye') },
    ]);
  else {
    const pad = kind === 'pad';
    cards([
      { name: 'MOVE', line: pad ? `Left stick to run, ${k.jet} to jump.` : 'W A S D to run, Space to jump.', picture: cap(pad ? 'L' : 'WASD') },
      { name: 'SHOOT', line: pad ? 'Right trigger fires, left trigger aims.' : 'Click to fire, right click to aim.', picture: icon('crosshair') },
      { name: 'FLY', line: `Jump, then hold ${k.jet} in the air for the jetpack.`, picture: icon('jet') },
      { name: 'SLIDE', line: `${k.slide} slides while you run, and crouches when still.`, picture: icon('slide') },
      { name: 'HERO ABILITY', line: `${k.ability} uses it. Each hero has their own.`, picture: cap(k.ability) },
      { name: 'SWITCH WEAPON', line: pad ? `${k.cycle} swaps your two weapons.` : `1 and 2, or ${k.cycle}.`, picture: icon('swap') },
      { name: 'RELOAD', line: `${k.reload} reloads. Firing calls it off.`, picture: icon('reload') },
      { name: 'BONK', line: `${k.melee} hits someone right in front of you.`, picture: icon('star') },
      { name: 'HEAD HITS', line: 'The railgun, chili and sunflower do half as much again on the head.', picture: icon('crosshair') },
      { name: 'MAP', line: `${k.map} shows the whole farm, Tab the scores.`, picture: cap(k.map) },
      pad
        ? { name: 'YOUR HERO', line: `${k.hero} changes hero or weapons.`, picture: icon('hero') }
        : { name: 'MOUSE POINTER', line: `Hold ${k.cursor} to use the menus mid-match.`, picture: cap(k.cursor) },
      { name: 'PING', line: `${k.ping} marks a spot for your team.`, picture: cap(k.ping) },
    ]);
  }
  head('MOVING FASTER');
  cards([
    { name: 'SLIDE, THEN JUMP', line: 'Jumping out of a slide keeps its speed, and a bit more.', picture: icon('slide') },
    { name: 'SLIDE AS YOU LAND', line: 'Press slide just before you touch down to turn the fall into speed.', picture: icon('slide') },
    { name: 'CLIMB', line: 'Run or fly at a fence, bale or porch and you pull yourself up.', picture: icon('hero') },
    { name: 'SPRINT', line: 'Run three seconds without firing and you speed up.', picture: icon('hero') },
    { name: 'JET BURST', line: 'While flying, move and press slide for a quick dash. It costs fuel.', picture: icon('jet') },
    { name: 'THE FARM RUN', line: 'A row of gold hoops at the edge of the farm. Beat your best time.', picture: icon('star') },
  ]);
  head('STAYING UP');
  cards([
    { name: 'THE JETPACK', line: 'Refills on the ground. Run it dry and it overheats until half full.', picture: (f) => glyphIcon('fuel', 56, f) },
    { name: 'HEALTH', line: `${RECOVER_DELAY} seconds without damage or firing and you heal by yourself.`, picture: (f) => glyphIcon('heart', 56, f) },
  ]);
  head('HEROES');
  cards(ANIMAL_IDS.map((id) => ({ name: ANIMALS[id].displayName.upper(), line: `${ABILITIES[id].name}: ${ABILITIES[id].line}`, picture: (f: Frame) => animalIcon(id, 56, f, C.dark) })));
  head('GAME MODES');
  cards(MODE_IDS.map((id) => ({ name: MODES[id].name.upper(), line: MODES[id].tagline, picture: (f: Frame) => modeIcon(id, 56, f) })));
}

import { backToLobby, cornerButtons, lockerStatus, padTabs, settingsStatus } from './ui/menus';
import { replayCoach } from './onboarding';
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

/**
 * Remember something small that nothing on screen needs told about (a shoulder, a best time):
 * saved, without redrawing the HUD and menus mid-fight.
 */
export function noteSettings(patch: Partial<PlayerSettings>): void {
  current = cleanSettings({ ...current, ...patch });
  remote('Settings').FireServer(current);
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
  // On a TV, read from the sofa: never smaller than Large (UX audit C24).
  const [tvOk, tv] = pcall(() => GuiService.IsTenFootInterface());
  setUiPrefs(math.max(UI_SIZE_SCALE[s.uiSize], tvOk && tv === true ? UI_SIZE_SCALE.large : 0), s.calmMenus);
  setBusVolume('sfx', s.effectsVolume);
  setBusVolume('ui', s.interfaceVolume);
  setBusVolume('amb', s.ambienceVolume);
  setBusVolume('music', s.musicVolume);
  setBusVolume('alert', s.alertVolume);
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
  normal: 'Normal', large: 'Large', larger: 'Larger',
  strong: 'Strong', precise: 'Precise', linear: 'Straight',
  white: 'White', yellow: 'Yellow', green: 'Green', pink: 'Pink', cyan: 'Cyan', dot: 'Dot only', plus: 'Plus',
};

interface Row {
  name: string;
  /** One line on what it changes (UI audit E5). */
  info?: string;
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

const FEED_NAMES: Record<KillFeed, string> = { all: 'Everyone', team: 'My team', mine: 'Only mine', off: 'Hidden' };
const FEEDS: KillFeed[] = ['all', 'team', 'mine', 'off'];

/** What each page's RESET puts back (UX audit C9). Keys have their own reset. */
const PAGE_FIELDS: Record<string, (keyof PlayerSettings)[]> = {
  Controls: ['sensitivity', 'invertY', 'fov', 'aimSensitivity', 'jetToggle', 'aimToggle', 'slideToggle', 'vibration', 'autoFire', 'holdFire', 'gyroAim', 'gyroInvert', 'aimAssist', 'deadzone', 'stickCurve', 'aimFov', 'autoShoulder', 'boardToggle'],
  Gameplay: ['damageNumbers', 'runningTotal', 'killFeed', 'crossColor', 'crossShape', 'crossSize', 'minimap'],
  Graphics: ['quality', 'effects', 'motion', 'showStats'],
  Sound: ['effectsVolume', 'interfaceVolume', 'ambienceVolume', 'musicVolume', 'alertVolume'],
  Accessibility: ['colorblind', 'uiSize', 'calmMenus', 'captions', 'motion'],
};

/** What kind of device the note came from, for bug reports. */
function deviceName(): string {
  if (UserInputService.GamepadEnabled && !UserInputService.KeyboardEnabled) return 'controller';
  if (UserInputService.TouchEnabled && !UserInputService.KeyboardEnabled) return 'touch';
  return UserInputService.TouchEnabled ? 'keyboard+touch' : 'keyboard';
}

export function startSettings(): void {
  let loaded = false;
  remote('Settings').OnClientEvent.Connect((raw: unknown) => {
    loaded = true;
    apply(cleanSettings(raw), false);
  });
  remote('Feedback').OnClientEvent.Connect((ok: unknown, message: unknown) => feedbackReply?.(ok === true, typeIs(message, 'string') ? message : ''));
  apply(current, false);

  const canvas = screen('Settings', LAYER.settings);
  // The same wood as LOCKER and the camera beside it (UI audit C13), and it says what it is (C15).
  const cog = button(canvas, { Text: '', Size: UDim2.fromOffset(40, 40), Position: UDim2.fromOffset(10, 10) }, C.wood);
  drawIcon(cog, 'gear', 22, C.light, C.wood);
  cornerButtons.push(cog);
  tooltip(cog, () => `Settings (${current.keys.settings})`);
  // A dark plate like the other menus, with the tabs down the left (UI audit E1).
  const panel = plate(canvas, { AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.5), Size: UDim2.fromOffset(880, 600), Visible: false }, C.hay);
  title(panel, { Text: 'SETTINGS', Position: UDim2.fromOffset(28, 14), Size: UDim2.fromOffset(300, 36), TextXAlignment: Enum.TextXAlignment.Left, TextColor3: C.hay });
  // The game doesn't stop behind the menu: say so mid-match (UI audit E10).
  // And that you can still be knocked out while it's open (UX audit C17).
  const still = make('Frame', { BackgroundColor3: C.bad, BorderSizePixel: 0, AnchorPoint: new Vector2(0.5, 0), Position: new UDim2(0.5, 30, 0, 18), Size: UDim2.fromOffset(380, 30), Visible: false }, panel);
  corner(still, 15);
  title(still, { Text: 'THE MATCH GOES ON: YOU CAN STILL BE HIT', Size: UDim2.fromScale(1, 1), TextScaled: false, TextSize: 16, TextColor3: C.light });
  backdrop(panel);
  closeButton(panel, { Position: new UDim2(1, -12, 0, 12) }, () => toggle());
  // A way out of the match, back to the lobby menu (UX audit K1). Only shown while you're in one.
  const leave = button(panel, { Text: 'BACK TO LOBBY', AnchorPoint: new Vector2(0, 1), Position: new UDim2(0, 24, 1, -18), Size: UDim2.fromOffset(184, 40), Visible: false }, C.secondary);
  tooltip(leave, 'Leave this match for the menu. You keep the XP you have earned in it.');
  leave.Activated.Connect(() =>
    confirm('LEAVE THIS MATCH?', 'You go back to the menu and keep the XP you have earned so far. Your team plays on without you.', 'LEAVE', () => {
      if (settingsStatus.open) toggle();
      backToLobby();
    }),
  );
  // The first-match coach again, for anyone who skipped it or wants a refresher (UX audit O11, O12).
  const replay = button(panel, { Text: 'REPLAY TUTORIAL', AnchorPoint: new Vector2(1, 1), Position: new UDim2(1, -24, 1, -8), Size: UDim2.fromOffset(190, 30) }, C.secondary);
  new Instance('UITextSizeConstraint', replay).MaxTextSize = 15;
  tooltip(replay, 'The how-to-play steps run again, in a match');
  replay.Activated.Connect(() => {
    replayCoach();
    replay.Text = 'OK: IN YOUR MATCH';
    task.delay(2.5, () => (replay.Text = 'REPLAY TUTORIAL'));
  });
  // Scrolls when a tab holds more than fits (Controls does).
  const body0 = make('ScrollingFrame', {
    BackgroundTransparency: 1, BorderSizePixel: 0, Position: UDim2.fromOffset(232, 66), Size: new UDim2(1, -248, 1, -110),
    CanvasSize: UDim2.fromOffset(0, 0), AutomaticCanvasSize: Enum.AutomaticSize.Y,
  }, panel);
  scrollArea(body0);
  // Says "Saved" when a change is saved, and warns when something can't be done (UI audit E9).
  const HINT = 'Changes save to your account as you make them.';
  const hint = body(panel, { Text: HINT, AnchorPoint: new Vector2(0, 1), Position: new UDim2(0, 232, 1, -12), Size: new UDim2(1, -260, 0, 22), TextScaled: false, TextSize: 15, TextXAlignment: Enum.TextXAlignment.Left, TextColor3: C.muted });
  let hintAt = 0;
  const say = (text: string, color: Color3) => {
    // A short "no" when something can't be done (UI audit A35).
    if (color === C.warn || color === C.bad) play('dryFire');
    hint.Text = text;
    hint.TextColor3 = color;
    const at = ++hintAt;
    task.delay(3, () => {
      if (at !== hintAt) return;
      hint.Text = HINT;
      hint.TextColor3 = C.muted;
    });
  };

  let tab: Tab = 'Controls';
  let listening: BindAction | undefined;
  /** Waiting for a controller button for this action (item 86). */
  let listeningPad: BindAction | undefined;
  // Tabs down the left, each an icon and a full-size name (UI audit E1).
  const TAB_ICONS: Record<Tab, Parameters<typeof drawIcon>[1]> = {
    Controls: 'crosshair', Gameplay: 'hero', Graphics: 'eye', Sound: 'sound', Accessibility: 'access', 'How to play': 'book',
  };
  const TABS: Tab[] = ['Controls', 'Gameplay', 'Graphics', 'Sound', 'Accessibility', 'How to play'];
  const tabMap = new Map<Tab, TextButton>();
  TABS.forEach((t, i) => {
    const b = button(panel, { Text: '', Position: UDim2.fromOffset(20, 66 + i * 54), Size: UDim2.fromOffset(196, 46) }, C.secondary);
    const ic = drawIcon(b, TAB_ICONS[t], 24, C.light, C.secondary);
    ic.AnchorPoint = new Vector2(0, 0.5);
    ic.Position = new UDim2(0, 12, 0.5, 0);
    title(b, { Text: t.upper(), Position: UDim2.fromOffset(46, 0), Size: new UDim2(1, -52, 1, 0), TextScaled: false, TextSize: 17, TextXAlignment: Enum.TextXAlignment.Left, ZIndex: b.ZIndex + 1 });
    b.Activated.Connect(() => pickTab(t));
    b.SetAttribute('Sound', 'tab');
    tabMap.set(t, b);
  });
  // The picked tab is gold: its name and icon turn dark to read on it.
  const tint = (b: TextButton, on: boolean) => {
    const ink = on ? C.dark : C.light;
    for (const d of b.GetDescendants()) {
      if (d.IsA('TextLabel')) d.TextColor3 = ink;
      else if (d.IsA('Frame') && d.Parent?.Name === 'Icon' && d.BackgroundTransparency < 1) d.BackgroundColor3 = ink;
      else if (d.IsA('UIStroke') && d.Parent?.Parent?.Name === 'Icon') d.Color = ink;
    }
  };
  const tabButtons = {
    buttons: tabMap,
    select: (key: Tab) =>
      tabMap.forEach((b, k) => {
        setSelected(b, k === key);
        tint(b, k === key);
        // A controller starts on the open tab (UI audit E22).
        b.SetAttribute('PadFirst', k === key);
      }),
  };
  const pickTab = (t: Tab) => {
    tab = t;
    listening = undefined;
    listeningPad = undefined;
    build();
  };
  padTabs.set('Settings', (dir) => pickTab(TABS[(TABS.indexOf(tab) + dir + TABS.size()) % TABS.size()]));

  const set = (patch: Partial<PlayerSettings>) => {
    apply(cleanSettings({ ...current, ...patch }), true);
    say('Saved', C.good);
  };
  // Hear a volume while setting it (UI audit E4), at most a few times a second while dragging.
  const heard = new Map<string, number>();
  const sample = (bus: string, cue: Parameters<typeof play>[0]) => {
    if (os.clock() - (heard.get(bus) ?? 0) < 0.35) return;
    heard.set(bus, os.clock());
    play(cue);
  };
  const volume = (name: string, info: string, key: 'effectsVolume' | 'interfaceVolume' | 'ambienceVolume' | 'musicVolume' | 'alertVolume', cue: Parameters<typeof play>[0]): Row => ({
    name, info, value: () => pct(current[key]),
    step: (d) => set({ [key]: math.clamp(current[key] + d * 0.1, 0, 1) }),
    range: { min: 0, max: 1, step: 0.1, get: () => current[key], set: (v) => { set({ [key]: v }); sample(key, cue); } },
  });
  const motionRow: Row = { name: 'Camera shake and motion', info: 'Shake on hits, tilt at speed, dips on landing.', value: () => NAMES[current.motion], step: (d) => set({ motion: cycle(MOTIONS, current.motion, d) }) };
  const effectsRow: Row = { name: 'Particles and screen effects', info: 'Fewer flashes, sparks and smoke on screen.', value: () => NAMES[current.effects], step: (d) => set({ effects: cycle(EFFECTS, current.effects, d) }) };
  const rows: Record<Tab, Row[]> = {
    Controls: [
      // Sliders for anything with a range (UI audit E3).
      { name: 'Mouse sensitivity', info: 'How far the camera turns as you move the mouse.', value: () => string.format('%.1f', current.sensitivity), step: () => {},
        range: { min: SENSITIVITY_RANGE[0], max: SENSITIVITY_RANGE[1], step: 0.1, get: () => current.sensitivity, set: (v) => set({ sensitivity: v }) } },
      { name: 'Invert look', info: 'Pushing up looks down, like a plane.', value: () => (current.invertY ? 'On' : 'Off'), step: () => set({ invertY: !current.invertY }), on: () => current.invertY },
      { name: 'Field of view', info: 'How wide you see. Wider shows more.', value: () => `${current.fov}°`, step: () => {},
        range: { min: FOV_RANGE[0], max: FOV_RANGE[1], step: 5, get: () => current.fov, set: (v) => set({ fov: v }) } },
      { name: 'Aiming look speed', info: 'How fast you turn while aiming.', value: () => `${math.floor(current.aimSensitivity * 100 + 0.5)}%`, step: () => {},
        range: { min: AIM_SENSITIVITY_RANGE[0], max: AIM_SENSITIVITY_RANGE[1], step: 0.1, get: () => current.aimSensitivity, set: (v) => set({ aimSensitivity: v }) } },
      { name: 'Aiming field of view', info: 'Lower zooms in more. The railgun scope keeps its own.', value: () => `${current.aimFov}°`, step: () => {},
        range: { min: AIM_FOV_RANGE[0], max: AIM_FOV_RANGE[1], step: 1, get: () => current.aimFov, set: (v) => set({ aimFov: v }) } },
      { name: 'Camera swaps shoulder by itself', info: 'Beside a wall it looks round the open side.', value: () => (current.autoShoulder ? 'On' : 'Off'), step: () => set({ autoShoulder: !current.autoShoulder }), on: () => current.autoShoulder },
      { name: 'Jetpack key', info: 'On the jump key, or on a key of its own.', value: () => (current.keys.jet === DEFAULT_KEYS.jet ? 'Same as jump' : `Its own: ${current.keys.jet}`), step: () => { set({ keys: splitJet(current.keys, current.keys.jet === DEFAULT_KEYS.jet) }); } },
      { name: 'Jetpack', info: 'Hold to fly, or tap once to start and stop.', value: () => (current.jetToggle ? 'Press to toggle' : 'Hold'), step: () => set({ jetToggle: !current.jetToggle }) },
      // Toggles for every held action, for players who can't hold a button (UX audit C6).
      { name: 'Aim', info: 'Hold to aim, or press once to start and stop.', value: () => (current.aimToggle ? 'Press to toggle' : 'Hold'), step: () => set({ aimToggle: !current.aimToggle }) },
      { name: 'Slide', info: 'Hold to slide, or press once to start and stop.', value: () => (current.slideToggle ? 'Press to toggle' : 'Hold'), step: () => set({ slideToggle: !current.slideToggle }) },
      { name: 'Scoreboard and map', info: 'Hold their keys, or press once to open and close.', value: () => (current.boardToggle ? 'Press to toggle' : 'Hold'), step: () => set({ boardToggle: !current.boardToggle }), on: () => current.boardToggle },
      { name: 'Hold to keep firing', info: 'Single-shot weapons fire again while you hold.', value: () => (current.holdFire === 'auto' ? 'On touch only' : current.holdFire === 'on' ? 'On' : 'Off'), step: (d) => set({ holdFire: cycle(HOLD_FIRES, current.holdFire, d) }) },
      { name: 'Vibration', info: 'Controller and phone buzz on hits and knockouts.', value: () => (current.vibration ? 'On' : 'Off'), step: () => set({ vibration: !current.vibration }), on: () => current.vibration },
      // Controllers (UX audit C2, C3).
      { name: 'Controller aim assist', info: 'How much the aim slows and pulls on an enemy.', value: () => NAMES[current.aimAssist] ?? 'Normal', step: (d) => set({ aimAssist: cycle(AIM_ASSISTS, current.aimAssist, d) }) },
      { name: 'Look stick dead zone', info: 'Raise it if the view drifts on its own.', value: () => pct(current.deadzone), step: () => {},
        range: { min: DEADZONE_RANGE[0], max: DEADZONE_RANGE[1], step: 0.01, get: () => current.deadzone, set: (v) => set({ deadzone: v }) } },
      { name: 'Look stick response', info: 'Precise is finer near the middle. Straight is even.', value: () => NAMES[current.stickCurve], step: (d) => set({ stickCurve: cycle(STICK_CURVES, current.stickCurve, d) }) },
      ...(UserInputService.TouchEnabled || isPhone()
        ? [{ name: 'Touch auto-fire', info: 'Fires by itself while your crosshair is on an enemy.', value: () => (current.autoFire ? 'On' : 'Off'), step: () => set({ autoFire: !current.autoFire }), on: () => current.autoFire }]
        : []),
      ...(UserInputService.GyroscopeEnabled
        ? [{ name: 'Tilt to aim', info: 'Tilt the phone to fine-tune your aim.', value: () => (current.gyroAim ? 'On' : 'Off'), step: () => set({ gyroAim: !current.gyroAim }), on: () => current.gyroAim },
          { name: 'Invert tilt', info: 'Which way tilting up and down moves your aim.', value: () => (current.gyroInvert === 'match' ? 'Same as look' : current.gyroInvert === 'on' ? 'On' : 'Off'), step: (d: number) => set({ gyroInvert: cycle(GYRO_INVERTS, current.gyroInvert, d) }) }]
        : []),
    ],
    Gameplay: [
      { name: 'Damage numbers', info: 'Numbers float up from whoever you hit.', value: () => (current.damageNumbers ? 'On' : 'Off'), step: () => set({ damageNumbers: !current.damageNumbers }), on: () => current.damageNumbers },
      { name: 'One growing total', info: 'Hits on the same enemy add up in one number.', value: () => (current.runningTotal ? 'On' : 'Off'), step: () => set({ runningTotal: !current.runningTotal }), on: () => current.runningTotal },
      { name: 'Knockouts in the feed', info: 'Which knockouts show at the top right, or none.', value: () => FEED_NAMES[current.killFeed], step: (d) => set({ killFeed: cycle(FEEDS, current.killFeed, d) }) },
      { name: 'Round map', info: 'A small map in the corner: your team, pings and goals.', value: () => (current.minimap ? 'On' : 'Off'), step: () => set({ minimap: !current.minimap }), on: () => current.minimap },
      // So it shows on bright farm scenes (UX audit C8).
      { name: 'Crosshair colour', info: 'Pick one that stands out for you.', value: () => NAMES[current.crossColor], step: (d) => set({ crossColor: cycle(CROSS_COLORS, current.crossColor, d) }) },
      { name: 'Crosshair shape', info: 'Standard shows each weapon\'s spread.', value: () => NAMES[current.crossShape], step: (d) => set({ crossShape: cycle(CROSS_SHAPES, current.crossShape, d) }) },
      { name: 'Crosshair size', info: 'How big the crosshair is drawn.', value: () => pct(current.crossSize), step: () => {},
        range: { min: CROSS_SIZE_RANGE[0], max: CROSS_SIZE_RANGE[1], step: 0.1, get: () => current.crossSize, set: (v) => set({ crossSize: v }) } },
    ],
    Graphics: [
      { name: 'Graphics quality', info: 'Lighting and effects detail. Automatic follows Roblox.', value: () => NAMES[current.quality], step: (d) => set({ quality: cycle(QUALITIES, current.quality, d) }) },
      effectsRow,
      motionRow,
      // So lag can be seen for what it is (UX audit C16).
      { name: 'Frame rate and ping', info: 'Small numbers at the foot of the screen.', value: () => (current.showStats ? 'On' : 'Off'), step: () => set({ showStats: !current.showStats }), on: () => current.showStats },
    ],
    Sound: [
      volume('Effects volume', 'Weapons, hits, footsteps and the jetpack.', 'effectsVolume', 'fireEgg'),
      volume('Menus and news volume', 'Buttons, round news and hit sounds.', 'interfaceVolume', 'hitConfirm'),
      volume('Farm and weather volume', 'Animals, birds, wind and rain around the farm.', 'ambienceVolume', 'sheep'),
      volume('Music volume', 'The lobby song and the quiet music in a match.', 'musicVolume', 'click'),
      // The warnings apart from the tune (UX audit C20).
      volume('Warning music volume', 'The match start, the last minute and sudden death.', 'alertVolume', 'matchSting'),
    ],
    // Its own options rather than a copy of Graphics (UI audit E2).
    Accessibility: [
      { name: 'Colour-blind colours', info: 'Team colours and highlights picked to tell apart.', value: () => NAMES[current.colorblind], step: (d) => set({ colorblind: cycle(BLINDS, current.colorblind, d) }) },
      { name: 'Menu and HUD size', info: 'Draws text, buttons and the HUD bigger.', value: () => NAMES[current.uiSize], step: (d) => set({ uiSize: cycle(UI_SIZES, current.uiSize, d) }) },
      { name: 'Calm menus', info: 'No bobbing, spinning, sliding or confetti in menus.', value: () => (current.calmMenus ? 'On' : 'Off'), step: () => set({ calmMenus: !current.calmMenus }), on: () => current.calmMenus },
      { name: 'Sound captions', info: 'Warnings you would hear also show as words.', value: () => (current.captions ? 'On' : 'Off'), step: () => set({ captions: !current.captions }), on: () => current.captions },
      motionRow,
    ],
    'How to play': [],
  };

  const refreshers: (() => void)[] = [];
  const keyButtons = new Map<BindAction, TextButton>();
  let shownTab: Tab | undefined;
  const build = () => {
    // Changing a setting rebuilds the list; keep its scroll place (UI audit B21).
    const restore = shownTab === tab ? keepScroll(body0) : undefined;
    shownTab = tab;
    body0.ClearAllChildren();
    refreshers.clear();
    keyButtons.clear();
    tabButtons.select(tab);
    if (restore) restore(body0);
    else body0.CanvasPosition = Vector2.zero;
    if (tab === 'How to play') {
      howToPlay(body0);
      return;
    }
    let y = 0;
    const X = 330;
    for (const r of rows[tab]) {
      // The name, and under it one line on what it changes (UI audit E5).
      title(body0, { Text: r.name, TextXAlignment: Enum.TextXAlignment.Left, TextScaled: false, TextSize: 18, Size: UDim2.fromOffset(310, 22), Position: UDim2.fromOffset(0, y + 2), TextColor3: C.light });
      if (r.info !== undefined)
        body(body0, { Text: r.info, TextXAlignment: Enum.TextXAlignment.Left, TextScaled: false, TextSize: 14, TextWrapped: true, Size: UDim2.fromOffset(316, 20), Position: UDim2.fromOffset(0, y + 26), TextColor3: C.muted });
      const step = 60;
      if (r.on) {
        const sw = toggleSwitch(body0, { Position: UDim2.fromOffset(X, y + 8) }, r.on(), () => r.step(1));
        refreshers.push(() => sw.set(r.on!()));
        y += step;
        continue;
      }
      if (r.range) {
        const g = r.range;
        const sl = slider(body0, { Position: UDim2.fromOffset(X, y + 8), Size: UDim2.fromOffset(268, 32) }, g.min, g.max, g.step, g.get(), () => r.value(), g.set);
        refreshers.push(() => sl.set(g.get()));
        y += step;
        continue;
      }
      const minus = button(body0, { Text: '', Size: UDim2.fromOffset(40, 38), Position: UDim2.fromOffset(X, y + 5) }, C.cream);
      drawIcon(minus, 'left', 18, C.light);
      const shown = title(body0, { Text: r.value(), TextScaled: false, TextSize: 18, Size: UDim2.fromOffset(180, 26), Position: UDim2.fromOffset(X + 44, y + 11) });
      const plus = button(body0, { Text: '', Size: UDim2.fromOffset(40, 38), Position: UDim2.fromOffset(X + 228, y + 5) }, C.cream);
      drawIcon(plus, 'right', 18, C.light);
      minus.Activated.Connect(() => r.step(-1));
      plus.Activated.Connect(() => r.step(1));
      refreshers.push(() => (shown.Text = r.value()));
      y += step;
      // The team colours as they'll look, beside the colour-blind choice (UX audit C10).
      if (r.name === 'Colour-blind colours') {
        body(body0, { Text: 'Your team and theirs:', TextXAlignment: Enum.TextXAlignment.Left, TextScaled: false, TextSize: 14, Size: UDim2.fromOffset(200, 20), Position: UDim2.fromOffset(0, y - 6), TextColor3: C.muted });
        for (const t of [0, 1]) {
          const sw = make('Frame', { BackgroundColor3: sideColor(t === 0), BorderSizePixel: 0, Position: UDim2.fromOffset(X + t * 140, y - 10), Size: UDim2.fromOffset(128, 26) }, body0);
          corner(sw, 8);
          stroke(sw, C.dark, 1.5);
          title(sw, { Text: t === 0 ? 'YOUR TEAM' : 'THEIR TEAM', Size: UDim2.fromScale(1, 1), TextScaled: false, TextSize: 14, TextColor3: C.light });
          refreshers.push(() => (sw.BackgroundColor3 = sideColor(t === 0)));
        }
        y += 26;
      }
    }
    // Put this page back as the game came (UX audit C9).
    const fields = PAGE_FIELDS[tab];
    if (fields) {
      const resetPage = button(body0, { Text: 'RESET THIS PAGE', Size: UDim2.fromOffset(200, 32), Position: UDim2.fromOffset(X + 68, y) }, C.cream);
      resetPage.Activated.Connect(() =>
        confirm(`RESET ${tab.upper()}?`, 'Everything on this page goes back to how the game came. Other pages stay as they are.', 'RESET', () => {
          const patch: Record<string, unknown> = {};
          for (const f of fields) patch[f] = DEFAULT_SETTINGS[f];
          set(patch as Partial<PlayerSettings>);
          build();
        }),
      );
      // Controls: try the look speed out without the menu in the way (UX audit C18).
      if (tab === 'Controls') {
        const tryIt = button(body0, { Text: 'TRY IT OUT', Size: UDim2.fromOffset(160, 32), Position: UDim2.fromOffset(0, y) }, C.hay);
        tooltip(tryIt, 'Closes this for 6 seconds so you can look around, then opens it again here');
        tryIt.Activated.Connect(() => trial());
      }
      y += 46;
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
      // A short header, and the how-to as plain text under it (UI audit E6).
      title(body0, { Text: 'KEYS AND BUTTONS', TextXAlignment: Enum.TextXAlignment.Left, Size: UDim2.fromOffset(540, 22), Position: UDim2.fromOffset(0, y + 4), TextColor3: C.hay });
      body(body0, { Text: 'Click one, then press the new key or button. Taking a key from another action swaps them.', TextXAlignment: Enum.TextXAlignment.Left, TextScaled: false, TextSize: 14, TextWrapped: true, Size: UDim2.fromOffset(598, 20), Position: UDim2.fromOffset(0, y + 28), TextColor3: C.muted });
      y += 56;
      BIND_ACTIONS.forEach((a, i) => {
        const yy = y + i * 36;
        body(body0, { Text: BIND_NAMES[a], TextXAlignment: Enum.TextXAlignment.Left, Size: UDim2.fromOffset(190, 22), Position: UDim2.fromOffset(0, yy + 5), TextColor3: C.cream });
        const b = button(body0, { Text: current.keys[a], Size: UDim2.fromOffset(190, 32), Position: UDim2.fromOffset(200, yy) }, C.cream);
        keyButtons.set(a, b);
        b.Activated.Connect(() => {
          listening = a;
          listeningPad = undefined;
          refreshers.forEach((f) => f());
          popIn(b);
        });
        refreshers.push(() => (b.Text = listening === a ? 'Press a key (Esc cancels)' : current.keys[a]));
        if (PAD_ACTIONS.includes(a)) {
          const pb = button(body0, { Text: padName(current.pad[a]), Size: UDim2.fromOffset(190, 32), Position: UDim2.fromOffset(402, yy) }, C.cream);
          pb.Activated.Connect(() => {
            listeningPad = a;
            listening = undefined;
            refreshers.forEach((f) => f());
            popIn(pb);
          });
          refreshers.push(() => (pb.Text = listeningPad === a ? 'Press a button (B cancels)' : padName(current.pad[a])));
        }
      });
      const reset = button(body0, { Text: 'RESET KEYS AND BUTTONS', Size: UDim2.fromOffset(260, 32), Position: UDim2.fromOffset(332, y + BIND_ACTIONS.size() * 36 + 6) }, C.cream);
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

  // A few seconds with the menu out of the way to try the controls (UX audit C18).
  const trialNote = title(canvas, { Text: '', AnchorPoint: new Vector2(0.5, 0), Position: new UDim2(0.5, 0, 0, 120), Size: UDim2.fromOffset(520, 40), BackgroundColor3: C.dark, BackgroundTransparency: 0.2, TextScaled: false, TextSize: 20, TextColor3: C.hay, Visible: false });
  corner(trialNote, 12);
  let trialRun = 0;
  const trial = () => {
    const run = ++trialRun;
    if (settingsStatus.open) toggle();
    trialNote.Visible = true;
    for (let i = 6; i >= 1; i--)
      task.delay(6 - i, () => {
        if (run === trialRun) trialNote.Text = `Look around and try it. Settings come back in ${i}`;
      });
    task.delay(6, () => {
      if (run !== trialRun) return;
      trialNote.Visible = false;
      tab = 'Controls';
      if (!settingsStatus.open) toggle();
    });
  };
  const toggle = () => {
    // Opening it by hand ends a try-out.
    if (trialNote.Visible) {
      trialRun++;
      trialNote.Visible = false;
    }
    settingsStatus.open = !settingsStatus.open;
    listening = undefined;
    listeningPad = undefined;
    panel.Visible = settingsStatus.open;
    if (settingsStatus.open) {
      const hum = player.Character?.FindFirstChildOfClass('Humanoid');
      still.Visible = matchState().GetAttribute('phase') === 'live' && hum !== undefined && hum.Health > 0;
      leave.Visible = player.GetAttribute('InLobby') !== true;
      build();
      popIn(panel);
    }
  };
  cog.Activated.Connect(toggle);

  // A one-time comfort check (UX audit C23): camera motion, colours and size, asked once in the
  // lobby, so the players who need them don't have to find them.
  task.spawn(() => {
    for (let i = 0; i < 120 && !loaded; i++) task.wait(0.5);
    if (!loaded || current.comfortDone) return;
    while (player.GetAttribute('InLobby') !== true || settingsStatus.open) task.wait(1);
    task.wait(1.5);
    if (current.comfortDone) return;
    const card = plate(canvas, { AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.5), Size: UDim2.fromOffset(560, 330) }, C.hay);
    backdrop(card);
    settingsStatus.comfort = true;
    title(card, { Text: 'COMFORT CHECK', Position: UDim2.fromOffset(28, 16), Size: UDim2.fromOffset(400, 34), TextXAlignment: Enum.TextXAlignment.Left, TextColor3: C.hay });
    body(card, { Text: 'Three quick choices. You can change them any time in Settings.', Position: UDim2.fromOffset(28, 52), Size: UDim2.fromOffset(500, 20), TextXAlignment: Enum.TextXAlignment.Left, TextColor3: C.cream });
    const choice = (y: number, name: string, value: () => string, step: (d: number) => void) => {
      title(card, { Text: name, Position: UDim2.fromOffset(28, y + 8), Size: UDim2.fromOffset(230, 24), TextScaled: false, TextSize: 18, TextXAlignment: Enum.TextXAlignment.Left, TextColor3: C.light });
      const minus = button(card, { Text: '', Size: UDim2.fromOffset(40, 38), Position: UDim2.fromOffset(262, y) }, C.cream);
      drawIcon(minus, 'left', 18, C.light);
      const shown = title(card, { Text: value(), TextScaled: false, TextSize: 18, Size: UDim2.fromOffset(170, 26), Position: UDim2.fromOffset(306, y + 6) });
      const plus = button(card, { Text: '', Size: UDim2.fromOffset(40, 38), Position: UDim2.fromOffset(480, y) }, C.cream);
      drawIcon(plus, 'right', 18, C.light);
      minus.Activated.Connect(() => step(-1));
      plus.Activated.Connect(() => step(1));
      onSettings(() => shown.Parent && (shown.Text = value()));
    };
    choice(88, 'Camera shake and motion', () => NAMES[current.motion], (d) => set({ motion: cycle(MOTIONS, current.motion, d) }));
    choice(140, 'Colour-blind colours', () => NAMES[current.colorblind], (d) => set({ colorblind: cycle(BLINDS, current.colorblind, d) }));
    choice(192, 'Text and button size', () => NAMES[current.uiSize], (d) => set({ uiSize: cycle(UI_SIZES, current.uiSize, d) }));
    const done = button(card, { Text: 'DONE', AnchorPoint: new Vector2(0.5, 1), Position: new UDim2(0.5, 0, 1, -18), Size: UDim2.fromOffset(200, 46) }, C.hay);
    done.SetAttribute('PadFirst', true);
    popIn(card);
    const links: RBXScriptConnection[] = [];
    const shut = () => {
      for (const l of links) l.Disconnect();
      card.Destroy();
      // A moment later, so the same press of Enter can't also press PLAY in the lobby behind.
      task.delay(0.2, () => (settingsStatus.comfort = false));
    };
    const finish = () => {
      set({ comfortDone: true });
      shut();
    };
    done.Activated.Connect(finish);
    links.push(
      UserInputService.InputBegan.Connect((input, typing) => {
        if (!typing && input.KeyCode === Enum.KeyCode.Return) finish();
      }),
      // Off to a match with it still up (a friend called): it asks again next time.
      Players.LocalPlayer.GetAttributeChangedSignal('InLobby').Connect(() => {
        if (Players.LocalPlayer.GetAttribute('InLobby') !== true) shut();
      }),
    );
  });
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
      else if (!PAD_BUTTONS.includes(name)) say(`${padName(name)} is kept for the game. Pick another button.`, C.warn);
      else {
        const was = current.pad[listeningPad];
        const moved = PAD_ACTIONS.find((o) => o !== listeningPad && current.pad[o] === name);
        set({ pad: rebindPad(current.pad, listeningPad, name) });
        if (moved) say(`Swapped: ${BIND_NAMES[moved]} is now on ${padName(was)}.`, C.hay);
        listeningPad = undefined;
      }
      refreshers.forEach((f) => f());
      return;
    }
    if (listening && input.UserInputType === Enum.UserInputType.Keyboard) {
      const name = input.KeyCode.Name;
      if (name === 'Escape') listening = undefined;
      else if (RESERVED_KEYS.includes(name)) say(`${name} is kept for the game. Pick another key.`, C.warn);
      else {
        // Taking another action's key swaps them; say so and point at it (UI audit E8).
        const was = current.keys[listening];
        const moved = BIND_ACTIONS.find((o) => o !== listening && current.keys[o] === name);
        set({ keys: rebind(current.keys, listening, name) });
        listening = undefined;
        if (moved) {
          say(`Swapped: ${BIND_NAMES[moved]} is now on ${was}.`, C.hay);
          task.defer(() => {
            const other = keyButtons.get(moved);
            if (other) popIn(other);
          });
        }
      }
      refreshers.forEach((f) => f());
      return;
    }
    // Escape or B closes it even when Roblox (or the note box) has also seen the key (item 155).
    if (settingsStatus.open && (input.KeyCode === Enum.KeyCode.Escape || input.KeyCode === Enum.KeyCode.ButtonB)) return toggle();
    if (processed) return;
    // The settings key, or its controller button (D-pad right unless moved: UX audit C5).
    if (input.KeyCode.Name === current.keys.settings) toggle();
    // Its controller button only opens it: in menus the bumpers also step through tabs.
    else if (current.pad.settings !== '' && input.KeyCode.Name === current.pad.settings && !settingsStatus.open && !lockerStatus.open) toggle();
  });
}
