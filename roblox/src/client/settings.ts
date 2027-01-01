import { inYard, yardStatus } from './yardStatus';
import { GuiService, Players, RunService, UserInputService, Workspace } from '@rbxts/services';
import { TEAM_COLORS, matchState, remote } from 'shared/net';
import {
  AIM_ASSISTS,
  AIM_FOV_RANGE,
  AIM_SENSITIVITY_RANGE,
  BIND_ACTIONS,
  BIND_NAMES,
  CAPTION_BACKS,
  CROSS_COLORS,
  CROSS_GAP_RANGE,
  CROSS_OPACITY_RANGE,
  CROSS_OUTLINE_RANGE,
  CROSS_SHAPES,
  CROSS_SIZE_RANGE,
  CROSS_THICK_RANGE,
  DEADZONE_RANGE,
  DEFAULT_KEYS,
  DEFAULT_PAD,
  DEFAULT_SETTINGS,
  FOV_RANGE,
  GYRO_INVERTS,
  HOLD_FIRES,
  HUD_OPACITY_RANGE,
  NO_KEYS,
  OWN_COLORS,
  PAD_ACTIONS,
  PAD_BUTTONS,
  PAD_LAYOUTS,
  POINTERS,
  RESERVED_KEYS,
  SENSITIVITY_RANGE,
  STICK_CURVES,
  UI_SIZES,
  UI_SIZE_SCALE,
  GYRO_SPEED_RANGE,
  GYRO_WHENS,
  MOVE_STICKS,
  TV_SIZES,
  VIBRATION_RANGE,
  bindKey,
  cleanSettings,
  keyClash,
  padLayoutOf,
  rebindPad,
  splitJet,
  tvOn,
  type AimAssist,
  type BindAction,
  type Colorblind,
  type Effects,
  type KillFeed,
  type Motion,
  type OwnColor,
  type PlayerSettings,
  type Quality,
} from 'shared/settings';
import { setEffectsChoice } from './fxbudget';
import { FEEDBACK_MAX, type FeedbackKind } from 'shared/feedback';
import { setAnnouncer, setBusVolume, setMaster, setMix } from './sound';
import { SOUND_MIXES, type SoundMix } from 'shared/mix';
import { heroPhrase } from './herovoice';
import { say as speak } from './speech';
import { padName } from './padnames';
import { bindName, inputKind, keyName, labelIn, usingPad } from './holding';
import { RECOVER_DELAY } from 'shared/recovery';

const pct = (v: number) => `${math.floor(v * 100 + 0.5)}%`;
import { PHONE_ROOM } from 'shared/uifit';
import { BODY, C, body, button, corner, isPhone, make, phoneMenus, plate, popIn, screen, setSelected, setUiPrefs, setOwnColors, hurtColor, OWN_INK, stroke, sideColor, teamColor, setColorblind, title, LAYER } from './ui/style';
import { crossPreview } from './ui/crosspreview';
import { captionLine } from './ui/captionline';
import { drawPad, PAD_PICTURE_H } from './ui/padpicture';
import { backdrop, closeButton, confirm, confirmStatus, keepScroll, keyCap, scrollArea, setBusy, slider, toggleSwitch, tooltip } from './ui/kit';
import { animalIcon, glyphIcon, modeIcon } from './ui/icons';
import { play } from './sound';
import { ANIMALS, ANIMAL_IDS } from 'shared/animals';
import { ABILITIES } from 'shared/abilities';
import { CITY_TESTER, mayChoose } from 'shared/citygate';
import { MODES, MODE_IDS } from 'shared/modes';
import { drawIcon } from './ui/draw';

/**
 * Settings (plan 8.07, 8.18, 9.20), in a wood-sign menu with tabs:
 * - Controls: mouse look speeds, field of view, holds and toggles, and every key and mouse button.
 * - Controller: its own look speeds, aim assist, ready-made layouts, a picture of the pad and its buttons.
 * - Gameplay: damage numbers, which knockouts the feed shows, and a box to report a bug or
 *   share an idea (launch phase 4, items 75, 149, 151 and 156).
 * - Graphics: quality, effects and camera motion.
 * - Sound: effects, menus and news, and the farm and weather, each 0 to 100%.
 * - Accessibility: colour-blind team colours, effects and motion again for quick reach.
 * A box under the tabs searches every page, and CHANGED lists only what you've changed (AAA audit 10.17);
 * a changed setting has an arrow that puts just that one back (10.18).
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
  // Two cards to a row on every screen.
  const wide = phoneMenus() ? 262 : 290;
  // In the words, keys and buttons of whatever the player is holding.
  const kind = inputKind();
  const k = {} as Record<BindAction, string>;
  for (const a of BIND_ACTIONS) k[a] = labelIn(playerSettings(), a);
  const head = (text: string) =>
    title(scroll, { Text: text, LayoutOrder: order++, Size: new UDim2(1, -12, 0, 24), TextXAlignment: Enum.TextXAlignment.Left, TextColor3: C.hay });
  /** A grid of cards: a picture on the left, a name and one or two lines beside it. */
  const cards = (list: { name: string; line: string; picture: (f: Frame) => void }[]) => {
    const grid = make('Frame', { BackgroundTransparency: 1, LayoutOrder: order++, Size: new UDim2(1, -12, 0, 0), AutomaticSize: Enum.AutomaticSize.Y }, scroll);
    make('UIGridLayout', { CellSize: UDim2.fromOffset(wide, phoneMenus() ? 98 : 82), CellPadding: UDim2.fromOffset(10, 10), SortOrder: Enum.SortOrder.LayoutOrder }, grid);
    list.forEach((c, i) => {
      const card = make('Frame', { BackgroundColor3: C.pill, BackgroundTransparency: 0.15, BorderSizePixel: 0, LayoutOrder: i }, grid);
      corner(card, 10);
      stroke(card, C.hay, 1, 0.75);
      const pic = make('Frame', { BackgroundTransparency: 1, Position: UDim2.fromOffset(10, 11), Size: UDim2.fromOffset(60, 60) }, card);
      c.picture(pic);
      title(card, { Text: c.name, Position: UDim2.fromOffset(80, 8), Size: UDim2.fromOffset(wide - 90, 22), TextScaled: false, TextSize: 17, TextXAlignment: Enum.TextXAlignment.Left, TextTruncate: Enum.TextTruncate.AtEnd, TextColor3: C.hay });
      body(card, { Text: c.line, Position: UDim2.fromOffset(80, 32), Size: UDim2.fromOffset(wide - 90, phoneMenus() ? 60 : 44), TextScaled: false, TextSize: 14, TextWrapped: true, TextXAlignment: Enum.TextXAlignment.Left, TextYAlignment: Enum.TextYAlignment.Top, TextColor3: C.light });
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
      { name: 'SLIDE', line: 'Tap MORE, then hold SLIDE while running.', picture: icon('slide') },
      { name: 'HERO ABILITY', line: 'Tap the round button left of FIRE. Each hero has their own.', picture: icon('star') },
      { name: 'SWITCH WEAPON', line: 'Tap MORE, then SWAP.', picture: icon('swap') },
      { name: 'RELOAD', line: 'It happens by itself when empty. To do it early: MORE, then RELOAD.', picture: icon('reload') },
      { name: 'BONK', line: 'Tap MORE, then BONK, to hit someone right in front of you.', picture: icon('star') },
      { name: 'YOUR HERO', line: 'Tap MORE, then HERO, to change your hero.', picture: icon('hero') },
      { name: 'PING', line: 'Tap MORE, then PING, to mark a spot for your team.', picture: icon('eye') },
      { name: 'YOUR OWN LAYOUT', line: 'Want a button on the screen? MOVE TOUCH BUTTONS, under Controls.', picture: icon('more') },
    ]);
  else {
    const pad = kind === 'pad';
    cards([
      { name: 'MOVE', line: pad ? `Left stick to run, ${k.jet} to jump.` : 'W A S D to run, Space to jump.', picture: cap(pad ? 'L' : 'WASD') },
      { name: 'SHOOT', line: `${k.fire} fires, ${k.aim} aims.`, picture: icon('crosshair') },
      { name: 'FLY', line: `Jump, then hold ${k.jet} in the air for the jetpack.`, picture: icon('jet') },
      { name: 'SLIDE', line: `${k.slide} slides while you run, and crouches when still.`, picture: icon('slide') },
      { name: 'HERO ABILITY', line: `${k.ability} uses it. Each hero has their own.`, picture: cap(k.ability) },
      { name: 'SWITCH WEAPON', line: pad ? `${k.cycle} swaps your two weapons.` : `${k.slot1} and ${k.slot2}, or ${k.cycle}.`, picture: icon('swap') },
      { name: 'RELOAD', line: `${k.reload} reloads. Firing calls it off.`, picture: icon('reload') },
      { name: 'BONK', line: `${k.melee} hits someone right in front of you.`, picture: icon('star') },
      { name: 'HEAD HITS', line: 'The railgun, chili and sunflower do half as much again on the head.', picture: icon('crosshair') },
      { name: 'MAP', line: `${k.map} shows the whole farm, Tab the scores.`, picture: cap(k.map) },
      pad
        ? { name: 'YOUR HERO', line: `${k.hero} changes your hero.`, picture: icon('hero') }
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
  cards(MODE_IDS.filter((id) => mayChoose(id, Players.LocalPlayer.GetAttribute(CITY_TESTER) === true)).map((id) => ({ name: MODES[id].name.upper(), line: MODES[id].tagline, picture: (f: Frame) => modeIcon(id, 56, f) })));
}

import { backIsForPopup, backToLobby, cornerButtons, customStatus, lockerStatus, padPopup, padTabs, settingsStatus } from './ui/menus';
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
/** Feels the vibration strength as it's set (from haptics.ts). */
export const tryBuzz: { fn?: () => void } = {};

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

/** The mix last set, so its effects aren't rebuilt for every other change. */
let mixNow: SoundMix = 'full';

/** Menu and HUD size, and whether this is a TV read from across the room (UX audit C24, AAA audit 12.20). */
function fitScreen(): void {
  const [ok, console] = pcall(() => GuiService.IsTenFootInterface());
  const tall = Workspace.CurrentCamera?.ViewportSize.Y ?? 0;
  setUiPrefs(UI_SIZE_SCALE[current.uiSize], current.calmMenus, tvOn(current.tvSize, ok && console === true, usingPad(), tall));
}
// Picking up or putting down a controller settles for a moment first, so a nudged mouse doesn't resize everything.
let fitAsked = 0;
UserInputService.LastInputTypeChanged.Connect(() => {
  const mine = ++fitAsked;
  task.delay(1.5, () => mine === fitAsked && fitScreen());
});

function apply(s: PlayerSettings, send: boolean): void {
  current = s;
  UserInputService.MouseDeltaSensitivity = s.sensitivity;
  setEffectsChoice(QUALITY_LEVEL[s.quality], s.effects === 'reduced', s.reduceFlashes);
  setColorblind(s.colorblind);
  setOwnColors(s.friendColor, s.foeColor, s.alertColor);
  fitScreen();
  setBusVolume('sfx', s.effectsVolume);
  setBusVolume('ui', s.interfaceVolume);
  setBusVolume('amb', s.ambienceVolume);
  setBusVolume('music', s.musicVolume);
  setBusVolume('alert', s.alertVolume);
  setBusVolume('voice', s.voiceVolume);
  setAnnouncer(s.announcerVolume);
  setMaster(s.masterVolume, s.mute);
  if (s.soundMix !== mixNow) {
    mixNow = s.soundMix;
    setMix(mixNow);
  }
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
  red: 'Red', orange: 'Orange', lime: 'Lime', teal: 'Teal', blue: 'Blue', purple: 'Purple',
  night: 'Night', phone: 'Phone speaker',
  small: 'Small', system: "Your computer's", clear: 'None', soft: 'See-through', solid: 'Solid',
};

interface Row {
  name: string;
  /** One line on what it changes (UI audit E5). */
  info?: string | (() => string);
  /** The settings it changes: what its reset puts back, and what RESET THIS PAGE covers. */
  keys: (keyof PlayerSettings)[];
  value: () => string;
  step: (dir: number) => void;
  /** On or off: drawn as a switch (UI audit B3). */
  on?: () => boolean;
  /** A range: drawn as a slider. */
  range?: { min: number; max: number; step: number; get: () => number; set: (v: number) => void };
}

/** A heading, a picture or a preview between the rows: draws itself at `y` and says how tall it is. */
interface Extra {
  draw: (parent: ScrollingFrame, y: number) => number;
}
type Line = Row | Extra;
const isRow = (l: Line): l is Row => (l as Row).name !== undefined;

/** Has the player changed any of these from how the game came? */
function changed(s: PlayerSettings, keys: (keyof PlayerSettings)[]): boolean {
  return keys.some((k) => {
    const now = s[k];
    const was = DEFAULT_SETTINGS[k];
    if (!typeIs(now, 'table') || !typeIs(was, 'table')) return now !== was;
    for (const [field, v] of pairs(was as unknown as Record<string, unknown>)) if ((now as unknown as Record<string, unknown>)[field as string] !== v) return true;
    return false;
  });
}

/** What each aim assist level does, in words (AAA audit 10.4). */
const ASSIST_SAYS: Record<AimAssist, string> = {
  off: 'No help: your stick alone.',
  low: 'A slight slowing as you pass over an enemy.',
  normal: 'Slows over an enemy and follows them a little.',
  strong: 'Holds on to a near enemy. Fades with distance.',
};
/** The same for a thumb on the screen (12.2): mostly a slowdown. */
const TOUCH_ASSIST_SAYS: Record<AimAssist, string> = {
  off: 'No help: your thumb alone.',
  low: 'A slight slowing as you pass over an enemy.',
  normal: 'Slows over an enemy, so you don\'t slide past.',
  strong: 'Slows a lot over an enemy. Fades with distance.',
};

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

type Tab = 'Controls' | 'Controller' | 'Gameplay' | 'Graphics' | 'Sound' | 'Accessibility' | 'How to play';

const FEED_NAMES: Record<KillFeed, string> = { all: 'Everyone', team: 'My team', mine: 'Only mine', off: 'Hidden' };
const FEEDS: KillFeed[] = ['all', 'team', 'mine', 'off'];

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

  const canvas = screen('Settings', LAYER.settings, false, 0, undefined, PHONE_ROOM);
  // A phone gets a layout of its own (launch audit): the tabs down a narrow side, taller rows, and only
  // what a phone can use.
  const ph = phoneMenus();
  /** How wide a page is, and how tall one setting is. */
  const PAGE_W = ph ? 536 : 598;
  const ROW_H = ph ? 68 : 60;
  // The same wood as LOCKER and the camera beside it (UI audit C13), and it says what it is (C15).
  const cogHome = make('Frame', { BackgroundTransparency: 1, Size: UDim2.fromScale(1, 1) }, canvas);
  // It would sit half over the Locker's edge on a small phone.
  if (ph) RunService.Heartbeat.Connect(() => (cogHome.Visible = !lockerStatus.open && !customStatus.open));
  const cog = button(cogHome, { Text: '', Size: UDim2.fromOffset(40, 40), Position: UDim2.fromOffset(10, 10) }, C.wood);
  drawIcon(cog, 'gear', 22, C.light, C.wood);
  cornerButtons.push(cog);
  tooltip(cog, () => `Settings (${keyName(current.keys.settings)})`);
  // A dark plate like the other menus, with the tabs down the left (UI audit E1).
  const panel = plate(canvas, { AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.5), Size: ph ? UDim2.fromOffset(748, 408) : UDim2.fromOffset(880, 600), Visible: false }, C.hay);
  title(panel, { Text: 'SETTINGS', Position: UDim2.fromOffset(ph ? 20 : 28, ph ? 12 : 14), Size: UDim2.fromOffset(ph ? 160 : 300, ph ? 32 : 36), TextXAlignment: Enum.TextXAlignment.Left, TextColor3: C.hay });
  // The game doesn't stop behind the menu: say so mid-match (UI audit E10).
  // And that you can still be knocked out while it's open (UX audit C17).
  const still = make('Frame', { BackgroundColor3: C.bad, BorderSizePixel: 0, AnchorPoint: new Vector2(0.5, 0), Position: new UDim2(0.5, 30, 0, 18), Size: UDim2.fromOffset(380, 30), Visible: false }, panel);
  corner(still, 15);
  title(still, { Text: 'THE MATCH GOES ON: YOU CAN STILL BE HIT', Size: UDim2.fromScale(1, 1), TextScaled: false, TextSize: 16, TextColor3: C.light });
  backdrop(panel);
  closeButton(panel, { Position: new UDim2(1, -12, 0, 12) }, () => toggle());
  // A way out of the match, back to the lobby menu (UX audit K1). Only shown while you're in one.
  const leave = button(panel, { Text: 'BACK TO LOBBY', AnchorPoint: ph ? new Vector2(1, 0) : new Vector2(0, 1), Position: ph ? new UDim2(1, -64, 0, 8) : new UDim2(0, 24, 1, -18), Size: UDim2.fromOffset(ph ? 168 : 184, 40), Visible: false }, C.secondary);
  tooltip(leave, 'Leave this match for the menu. You keep the XP you have earned in it.');
  leave.Activated.Connect(() =>
    confirm('LEAVE THIS MATCH?', 'You go back to the menu and keep the XP you have earned so far. Your team plays on without you.', 'LEAVE', () => {
      if (settingsStatus.open) toggle();
      backToLobby();
    }),
  );
  // The first-match coach again, for anyone who skipped it or wants a refresher (UX audit O11, O12).
  const replay = button(panel, { Text: 'REPLAY TUTORIAL', AnchorPoint: new Vector2(1, ph ? 0 : 1), Position: ph ? new UDim2(1, -242, 0, 8) : new UDim2(1, -24, 1, -8), Size: ph ? UDim2.fromOffset(180, 40) : UDim2.fromOffset(190, 30) }, C.secondary);
  new Instance('UITextSizeConstraint', replay).MaxTextSize = 15;
  tooltip(replay, 'Learn the moves again, step by step');
  replay.Activated.Connect(() => {
    // From the lobby, the whole practice yard (AAA audit 12.16).
    if (yardStatus.open && player.GetAttribute('InLobby') === true && !inYard()) {
      const go = yardStatus.open;
      if (settingsStatus.open) toggle();
      return go();
    }
    replayCoach();
    replay.Text = 'OK: IN YOUR MATCH';
    task.delay(2.5, () => (replay.Text = 'REPLAY TUTORIAL'));
  });
  // Scrolls when a tab holds more than fits (Controls does).
  const body0 = make('ScrollingFrame', {
    // The controls in it are picked, not the list itself.
    Selectable: false,
    BackgroundTransparency: 1, BorderSizePixel: 0, Position: ph ? UDim2.fromOffset(190, 56) : UDim2.fromOffset(232, 66), Size: ph ? new UDim2(1, -198, 1, -88) : new UDim2(1, -248, 1, -110),
    CanvasSize: UDim2.fromOffset(0, 0), AutomaticCanvasSize: Enum.AutomaticSize.Y,
  }, panel);
  scrollArea(body0);
  // Says "Saved" when a change is saved, and warns when something can't be done (UI audit E9).
  const HINT = 'Changes save to your account as you make them.';
  const GOES_ON = 'The match goes on: you can still be hit.';
  /** What the line at the foot says when nothing has just happened. */
  const resting = () => (ph && still.Visible ? GOES_ON : HINT);
  const hint = body(panel, { Text: HINT, AnchorPoint: new Vector2(0, 1), Position: ph ? new UDim2(0, 190, 1, -6) : new UDim2(0, 232, 1, -12), Size: new UDim2(1, ph ? -210 : -260, 0, 22), TextScaled: false, TextSize: 15, TextXAlignment: Enum.TextXAlignment.Left, TextColor3: C.muted });
  let hintAt = 0;
  const rest = () => {
    hint.Text = resting();
    hint.TextColor3 = hint.Text === GOES_ON ? C.warn : C.muted;
  };
  const say = (text: string, color: Color3) => {
    // A short "no" when something can't be done (UI audit A35).
    if (color === C.warn || color === C.bad) play('cant');
    hint.Text = text;
    hint.TextColor3 = color;
    const at = ++hintAt;
    task.delay(3, () => {
      if (at !== hintAt) return;
      rest();
    });
  };

  let tab: Tab = 'Controls';
  let listening: BindAction | undefined;
  /** Waiting for a controller button for this action (item 86). */
  let listeningPad: BindAction | undefined;
  // Tabs down the left, each an icon and a full-size name (UI audit E1).
  const TAB_ICONS: Record<Tab, Parameters<typeof drawIcon>[1]> = {
    Controls: 'crosshair', Controller: 'pad', Gameplay: 'hero', Graphics: 'eye', Sound: 'sound', Accessibility: 'access', 'How to play': 'book',
  };
  const TABS: Tab[] = ['Controls', 'Controller', 'Gameplay', 'Graphics', 'Sound', 'Accessibility', 'How to play'];
  // Seven fit down a phone's side; there is no room, or keyboard, for the search under them.
  const tabH = ph ? 44 : 43;
  const tabMap = new Map<Tab, TextButton>();
  TABS.forEach((t, i) => {
    const b = button(panel, { Text: '', Position: ph ? UDim2.fromOffset(12, 56 + i * 49) : UDim2.fromOffset(20, 66 + i * 49), Size: UDim2.fromOffset(ph ? 166 : 196, tabH) }, C.secondary);
    const ic = drawIcon(b, TAB_ICONS[t], 24, C.light, C.secondary);
    ic.AnchorPoint = new Vector2(0, 0.5);
    ic.Position = new UDim2(0, ph ? 2 : 12, 0.5, 0);
    title(b, { Text: t.upper(), Position: UDim2.fromOffset(ph ? 34 : 46, 0), Size: new UDim2(1, ph ? -34 : -52, 1, 0), TextScaled: false, TextSize: ph ? 15 : 17, TextXAlignment: Enum.TextXAlignment.Left, ZIndex: b.ZIndex + 1 });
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
        const on = k === key && !searching();
        setSelected(b, on);
        tint(b, on);
        // A controller starts on the open tab (UI audit E22).
        b.SetAttribute('PadFirst', k === key);
      }),
  };
  // Find a setting on any page, or list only what's been changed (AAA audit 10.17).
  let onlyChanged = false;
  const find = make('TextBox', {
    BackgroundColor3: C.pill, BorderSizePixel: 0, ClearTextOnFocus: false, TextXAlignment: Enum.TextXAlignment.Left, Font: BODY, TextSize: 16, TextColor3: C.light,
    PlaceholderColor3: Color3.fromRGB(190, 170, 140), PlaceholderText: 'Find a setting', Text: '', Position: UDim2.fromOffset(20, 416), Size: UDim2.fromOffset(196, 36), Visible: !ph,
  }, panel);
  corner(find, 8);
  stroke(find, C.hay, 1.5, 0.55).ApplyStrokeMode = Enum.ApplyStrokeMode.Border;
  make('UIPadding', { PaddingLeft: new UDim(0, 12), PaddingRight: new UDim(0, 8) }, find);
  const changedOnly = button(panel, { Text: 'CHANGED', Position: UDim2.fromOffset(20, 460), Size: UDim2.fromOffset(196, 36), Visible: !ph }, C.secondary);
  tooltip(changedOnly, 'Only what you have changed from how the game came');
  const searching = () => find.Text !== '' || onlyChanged;
  find.GetPropertyChangedSignal('Text').Connect(() => settingsStatus.open && build());
  changedOnly.Activated.Connect(() => {
    onlyChanged = !onlyChanged;
    build();
  });
  const pickTab = (t: Tab) => {
    tab = t;
    onlyChanged = false;
    find.Text = '';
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
  const sample = (bus: string, cue: Parameters<typeof play>[0] | (() => void)) => {
    // Speech takes longer to say than a bang.
    const gap = typeIs(cue, 'string') ? 0.35 : 1.6;
    if (os.clock() - (heard.get(bus) ?? -9) < gap) return;
    heard.set(bus, os.clock());
    if (typeIs(cue, 'string')) play(cue);
    else cue();
  };
  type Num = 'sensitivity' | 'sensitivityY' | 'padSensitivity' | 'padSensitivityY' | 'aimSensitivity' | 'padAimSensitivity' | 'scopeSensitivity' | 'fov' | 'aimFov' | 'deadzone' | 'crossSize' | 'crossGap' | 'crossThick' | 'crossOutline' | 'crossOpacity' | 'hudOpacity' | 'gyroSpeed' | 'vibrationPower' | 'effectsVolume' | 'interfaceVolume' | 'ambienceVolume' | 'musicVolume' | 'alertVolume' | 'masterVolume' | 'announcerVolume' | 'voiceVolume';
  type Flag = 'invertY' | 'linkLook' | 'autoShoulder' | 'boardToggle' | 'vibration' | 'autoFire' | 'touchDrawer' | 'gyroAim' | 'damageNumbers' | 'runningTotal' | 'minimap' | 'crossDot' | 'showStats' | 'calmMenus' | 'captions' | 'soundRing' | 'reduceFlashes' | 'mute' | 'quietAway' | 'lowHealthSound' | 'fightMusic';
  // Sliders for anything with a range (UI audit E3).
  const slide = (name: string, info: string, key: Num, range: [number, number], step: number, say: (v: number) => string, after?: (v: number) => void): Row => ({
    name, info, keys: [key], value: () => say(current[key]), step: () => {},
    range: { min: range[0], max: range[1], step, get: () => current[key], set: (v) => (after ? after(v) : set({ [key]: v })) },
  });
  const flag = (name: string, info: string, key: Flag): Row => ({
    name, info, keys: [key], value: () => (current[key] ? 'On' : 'Off'), step: () => set({ [key]: !current[key] }), on: () => current[key],
  });
  const volume = (name: string, info: string, key: 'effectsVolume' | 'interfaceVolume' | 'ambienceVolume' | 'musicVolume' | 'alertVolume' | 'masterVolume' | 'announcerVolume' | 'voiceVolume', cue: Parameters<typeof play>[0] | (() => void)): Row =>
    slide(name, info, key, [0, 1], 0.1, pct, (v) => { set({ [key]: v }); sample(key, cue); });
  const tenth = (v: number) => string.format('%.1f', v);
  /** Left-right and up-down together while they're linked (AAA audit 10.1). */
  const lookRows = (what: string, x: 'sensitivity' | 'padSensitivity', y: 'sensitivityY' | 'padSensitivityY'): Row[] => [
    slide(`${what} speed, left and right`, 'How far the view turns as you move it.', x, SENSITIVITY_RANGE, 0.1, tenth, (v) => set(current.linkLook ? { [x]: v, [y]: v } : { [x]: v })),
    slide(`${what} speed, up and down`, 'The same as left and right while they are linked.', y, SENSITIVITY_RANGE, 0.1, tenth, (v) => set(current.linkLook ? { [x]: v, [y]: v } : { [y]: v })),
  ];
  const motion = (name: string, info: string, key: 'shake' | 'tilt' | 'speedFx'): Row => ({
    name, info, keys: [key], value: () => NAMES[current[key]], step: (d) => set({ [key]: cycle(MOTIONS, current[key], d) }),
  });
  const motionRows: Row[] = [
    motion('Camera shake', 'Shakes on hits and blasts, dips on landing.', 'shake'),
    motion('View tilt', 'Leaning into slides, and the view floating behind.', 'tilt'),
    motion('Speed effects', 'A wider view and wind streaks when you go fast.', 'speedFx'),
  ];
  const ownColor = (name: string, info: string, key: 'friendColor' | 'foeColor' | 'alertColor'): Row => ({
    name, info, keys: [key], value: () => NAMES[current[key]],
    step: (d) => {
      // Friend and enemy never land on the same colour.
      const other = key === 'friendColor' ? current.foeColor : key === 'foeColor' ? current.friendColor : 'auto';
      const list = [...OWN_COLORS] as OwnColor[];
      let pick = cycle(list, current[key], d);
      if (pick === other && pick !== 'auto') pick = cycle(list, pick, d);
      set({ [key]: pick });
    },
  });
  const head = (text: string): Extra => ({
    draw: (p, y) => {
      title(p, { Text: text, TextXAlignment: Enum.TextXAlignment.Left, TextScaled: false, TextSize: 18, Size: UDim2.fromOffset(580, 24), Position: UDim2.fromOffset(0, y + (y > 0 ? 8 : 0)), TextColor3: C.hay });
      return y > 0 ? 40 : 32;
    },
  });
  // The team colours as they'll look, under the choices (UX audit C10, AAA audit 10.16).
  const colorsShown: Extra = {
    draw: (p, y) => {
      const list: [string, () => Color3][] = [['YOUR TEAM', () => sideColor(true)], ['ENEMIES', () => sideColor(false)], ['ALERTS', () => hurtColor()]];
      list.forEach(([text, color], i) => {
        const sw = make('Frame', { BackgroundColor3: color(), BorderSizePixel: 0, Position: UDim2.fromOffset(i * (PAGE_W + 2) / 3, y), Size: UDim2.fromOffset(PAGE_W / 3 - 11, 30) }, p);
        corner(sw, 8);
        stroke(sw, C.dark, 1.5);
        title(sw, { Text: text, Size: UDim2.fromScale(1, 1), TextScaled: false, TextSize: 15, TextColor3: C.light });
        refreshers.push(() => (sw.BackgroundColor3 = color()));
      });
      return 44;
    },
  };
  const captionShown: Extra = {
    draw: (p, y) => {
      const spot = make('Frame', { BackgroundColor3: Color3.fromRGB(150, 138, 66), BorderSizePixel: 0, Position: UDim2.fromOffset(0, y), Size: UDim2.fromOffset(PAGE_W, 56) }, p);
      corner(spot, 10);
      const draw = () => {
        spot.FindFirstChild('Sample')?.Destroy();
        const line = captionLine(spot, 'Homing shot chasing you', 'left', current.captionSize, current.captionBack);
        line.Name = 'Sample';
        line.AnchorPoint = new Vector2(0.5, 0.5);
        line.Position = UDim2.fromScale(0.5, 0.5);
      };
      draw();
      refreshers.push(draw);
      return 70;
    },
  };
  const crossShown: Extra = {
    draw: (p, y) => {
      const show = crossPreview(p, 0, y, PAGE_W, 150);
      show(current);
      refreshers.push(() => show(current));
      return 166;
    },
  };
  // Ready-made layouts (AAA audit 10.10), and the pad drawn with what each button does (10.8).
  const layouts: Extra = {
    draw: (p, y) => {
      const line = body(p, { Text: '', TextXAlignment: Enum.TextXAlignment.Left, TextScaled: false, TextSize: 14, Size: UDim2.fromOffset(PAGE_W, 20), Position: UDim2.fromOffset(0, y + 48), TextColor3: C.muted });
      const show: (() => void)[] = [];
      PAD_LAYOUTS.forEach((l, i) => {
        const b = button(p, { Text: l.name.upper(), TextScaled: false, TextSize: 17, Size: UDim2.fromOffset(PAGE_W / 3 - 9, 40), Position: UDim2.fromOffset(i * (PAGE_W + 14) / 3, y) }, C.secondary);
        b.Activated.Connect(() => {
          const use = () => set({ pad: { ...l.pad } });
          // A layout of their own would be lost.
          if (padLayoutOf(current.pad) !== undefined) use();
          else confirm(`USE ${l.name.upper()}?`, 'It replaces the controller buttons you chose yourself.', 'USE IT', use);
        });
        show.push(() => setSelected(b, padLayoutOf(current.pad) === l.id));
      });
      const draw = () => {
        show.forEach((f) => f());
        line.Text = PAD_LAYOUTS.find((l) => l.id === padLayoutOf(current.pad))?.line ?? 'Your own layout. Pick one above to start again from it.';
      };
      draw();
      refreshers.push(draw);
      return 78;
    },
  };
  const padShown: Extra = {
    draw: (p, y) => {
      const spot = make('Frame', { Name: 'PadPicture', BackgroundTransparency: 1, Position: UDim2.fromOffset(0, y), Size: UDim2.fromOffset(598, PAD_PICTURE_H) }, p);
      if (ph) make('UIScale', { Scale: (PAGE_W - 12) / 598 }, spot);
      // Its own holder: the drawing clears everything beside it, and the size must stay.
      const holder = make('Frame', { BackgroundTransparency: 1, Size: UDim2.fromScale(1, 1) }, spot);
      let drawn = current.pad;
      drawPad(holder, drawn);
      refreshers.push(() => {
        if (drawn === current.pad) return;
        drawn = current.pad;
        drawPad(holder, drawn);
      });
      return PAD_PICTURE_H + 10;
    },
  };
  const onTouch = UserInputService.TouchEnabled || isPhone();
  const tilts = UserInputService.GyroscopeEnabled || (RunService.IsStudio() && isPhone());
  const buzzes: Line[] = [
    flag('Vibration', 'Hits, your own shots, landing and reloading.', 'vibration'),
    slide('Vibration strength', 'How hard it shakes.', 'vibrationPower', VIBRATION_RANGE, 0.1, pct, (v) => {
      set({ vibrationPower: v });
      tryBuzz.fn?.();
    }),
  ];
  const rows: Record<Tab, Line[]> = {
    Controls: [
      head('LOOKING'),
      ...lookRows(onTouch ? 'Look' : 'Mouse', 'sensitivity', 'sensitivityY'),
      flag('Link the two speeds', 'Moving one look slider moves the other with it.', 'linkLook'),
      slide('Aiming look speed', 'How fast you turn while aiming.', 'aimSensitivity', AIM_SENSITIVITY_RANGE, 0.1, pct),
      slide('Railgun scope speed', 'How fast you turn through the scope.', 'scopeSensitivity', AIM_SENSITIVITY_RANGE, 0.1, pct),
      flag('Invert look', 'Pushing up looks down, like a plane.', 'invertY'),
      slide('Field of view', 'How wide you see. Wider shows more.', 'fov', FOV_RANGE, 5, (v) => `${v}°`),
      slide('Aiming field of view', 'Lower zooms in more. The scope keeps its own.', 'aimFov', AIM_FOV_RANGE, 1, (v) => `${v}°`),
      flag('Swap shoulder by itself', 'Beside a wall the camera looks round the open side.', 'autoShoulder'),
      head('HOLD OR PRESS'),
      ...(ph ? [] : [{ name: 'Jetpack key', info: 'On the jump key, or on a key of its own.', keys: [], value: () => (current.keys.jet === DEFAULT_KEYS.jet ? 'Same as jump' : `Its own: ${keyName(current.keys.jet)}`), step: () => set({ keys: splitJet(current.keys, current.keys.jet === DEFAULT_KEYS.jet) }) } as Row]),
      { name: 'Jetpack', info: 'Hold to fly, or tap once to start and stop.', keys: ['jetToggle'], value: () => (current.jetToggle ? 'Press to toggle' : 'Hold'), step: () => set({ jetToggle: !current.jetToggle }) },
      // Toggles for every held action, for players who can't hold a button (UX audit C6).
      { name: 'Aim', info: 'Hold to aim, or press once to start and stop.', keys: ['aimToggle'], value: () => (current.aimToggle ? 'Press to toggle' : 'Hold'), step: () => set({ aimToggle: !current.aimToggle }) },
      { name: 'Slide', info: 'Hold to slide, or press once to start and stop.', keys: ['slideToggle'], value: () => (current.slideToggle ? 'Press to toggle' : 'Hold'), step: () => set({ slideToggle: !current.slideToggle }) },
      flag('Press for scores and map', 'Press once to open and close, instead of holding.', 'boardToggle'),
      { name: 'Hold to keep firing', info: 'Single-shot weapons fire again while you hold.', keys: ['holdFire'], value: () => (current.holdFire === 'auto' ? 'On touch only' : current.holdFire === 'on' ? 'On' : 'Off'), step: (d) => set({ holdFire: cycle(HOLD_FIRES, current.holdFire, d) }) },
      ...(onTouch
        ? [head('TOUCH'),
          flag('Touch auto-fire', 'Fires while your crosshair is on an enemy.', 'autoFire'),
          flag('MORE button', 'A drawer on the left with every other button.', 'touchDrawer'),
          { name: 'Touch aim assist', info: () => TOUCH_ASSIST_SAYS[current.touchAssist], keys: ['touchAssist'], value: () => NAMES[current.touchAssist], step: (d: number) => set({ touchAssist: cycle(AIM_ASSISTS, current.touchAssist, d) }) } as Row,
          { name: 'Move stick', info: 'Wherever your thumb lands, or always in its corner.', keys: ['moveStick'], value: () => (current.moveStick === 'fixed' ? 'Fixed' : 'Floating'), step: (d: number) => set({ moveStick: cycle([...MOVE_STICKS], current.moveStick, d) }) } as Row,
          ...buzzes]
        : []),
      ...(tilts
        ? [head('TILT'),
          flag('Tilt to aim', 'Tilt the phone to fine-tune your aim.', 'gyroAim'),
          { name: 'Tilt works', info: 'While aiming, walking about never moves the view.', keys: ['gyroWhen'], value: () => (current.gyroWhen === 'always' ? 'Always' : current.gyroWhen === 'firing' ? 'While firing' : 'While aiming'), step: (d: number) => set({ gyroWhen: cycle([...GYRO_WHENS], current.gyroWhen, d) }) } as Row,
          slide('Tilt strength', 'How far a tilt turns you. LEVEL evens the view.', 'gyroSpeed', GYRO_SPEED_RANGE, 0.1, pct),
          { name: 'Invert tilt', info: 'Which way tilting up and down moves your aim.', keys: ['gyroInvert'], value: () => (current.gyroInvert === 'match' ? 'Same as look' : current.gyroInvert === 'on' ? 'On' : 'Off'), step: (d: number) => set({ gyroInvert: cycle(GYRO_INVERTS, current.gyroInvert, d) }) } as Row]
        : []),
    ],
    Controller: [
      head('LAYOUT'),
      layouts,
      padShown,
      head('LOOKING'),
      ...lookRows('Stick', 'padSensitivity', 'padSensitivityY'),
      slide('Stick speed while aiming', 'How fast you turn while aiming.', 'padAimSensitivity', AIM_SENSITIVITY_RANGE, 0.1, pct),
      // Controllers (UX audit C2, C3).
      { name: 'Aim assist', info: () => ASSIST_SAYS[current.aimAssist], keys: ['aimAssist'], value: () => NAMES[current.aimAssist] ?? 'Normal', step: (d) => set({ aimAssist: cycle(AIM_ASSISTS, current.aimAssist, d) }) },
      slide('Look stick dead zone', 'Raise it if the view drifts on its own.', 'deadzone', DEADZONE_RANGE, 0.01, pct),
      { name: 'Look stick response', info: 'Precise is finer near the middle. Straight is even.', keys: ['stickCurve'], value: () => NAMES[current.stickCurve], step: (d) => set({ stickCurve: cycle(STICK_CURVES, current.stickCurve, d) }) },
      ...(onTouch ? [] : buzzes),
    ],
    Gameplay: [
      head('CROSSHAIR'),
      crossShown,
      // So it shows on bright farm scenes (UX audit C8).
      { name: 'Crosshair colour', info: 'Pick one that stands out for you.', keys: ['crossColor'], value: () => NAMES[current.crossColor], step: (d) => set({ crossColor: cycle(CROSS_COLORS, current.crossColor, d) }) },
      { name: 'Crosshair shape', info: 'Standard shows each weapon\'s spread.', keys: ['crossShape'], value: () => NAMES[current.crossShape], step: (d) => set({ crossShape: cycle(CROSS_SHAPES, current.crossShape, d) }) },
      slide('Crosshair size', 'How big the crosshair is drawn.', 'crossSize', CROSS_SIZE_RANGE, 0.1, pct),
      slide('Crosshair gap', 'Moves the lines in or out from the middle.', 'crossGap', CROSS_GAP_RANGE, 1, (v) => (v > 0 ? `+${v}` : `${v}`)),
      slide('Crosshair thickness', 'How thick the lines are.', 'crossThick', CROSS_THICK_RANGE, 1, (v) => `${v}`),
      slide('Crosshair outline', 'The dark edge. 0 takes it away.', 'crossOutline', CROSS_OUTLINE_RANGE, 1, (v) => `${v}`),
      flag('Crosshair dot', 'A dot in the very middle.', 'crossDot'),
      slide('Crosshair opacity', 'How solid the crosshair is.', 'crossOpacity', CROSS_OPACITY_RANGE, 0.1, pct),
      head('IN THE MATCH'),
      flag('Damage numbers', 'Numbers float up from whoever you hit.', 'damageNumbers'),
      flag('One growing total', 'Hits on the same enemy add up in one number.', 'runningTotal'),
      { name: 'Knockouts in the feed', info: 'Which knockouts show at the top right, or none.', keys: ['killFeed'], value: () => FEED_NAMES[current.killFeed], step: (d) => set({ killFeed: cycle(FEEDS, current.killFeed, d) }) },
      flag('Round map', 'A small map in the corner: team, pings and goals.', 'minimap'),
      slide('Match screen opacity', 'Health, ammo, score and map. Warnings stay solid.', 'hudOpacity', HUD_OPACITY_RANGE, 0.1, pct),
    ],
    Graphics: [
      { name: 'Graphics quality', info: 'Automatic lowers itself if the game runs slowly.', keys: ['quality'], value: () => NAMES[current.quality], step: (d) => set({ quality: cycle(QUALITIES, current.quality, d) }) },
      { name: 'Particles and screen effects', info: 'Fewer sparks and less smoke on screen.', keys: ['effects'], value: () => NAMES[current.effects], step: (d) => set({ effects: cycle(EFFECTS, current.effects, d) }) },
      ...motionRows,
      // So lag can be seen for what it is (UX audit C16).
      flag('Frame rate and ping', 'Small numbers at the foot of the screen.', 'showStats'),
    ],
    Sound: [
      head('EVERYTHING'),
      volume('Master volume', 'Everything at once, over the ones below.', 'masterVolume', 'capture'),
      flag('Mute', 'Silence, without losing your levels.', 'mute'),
      { name: 'Listening on', info: 'Night and Phone speaker even out loud and quiet.', keys: ['soundMix'], value: () => (current.soundMix === 'full' ? 'Full' : NAMES[current.soundMix]), step: (d) => set({ soundMix: cycle([...SOUND_MIXES], current.soundMix, d) }) },
      flag('Quiet in the background', 'Nearly silent while you use another window.', 'quietAway'),
      head('LEVELS'),
      volume('Effects volume', 'Weapons, hits, footsteps and the jetpack.', 'effectsVolume', 'fireEgg'),
      volume('Menus and news volume', 'Buttons, round news and hit sounds.', 'interfaceVolume', 'hitConfirm'),
      volume('Announcer volume', 'The voice that calls the match.', 'announcerVolume', () => speak('host', 'First cluck!', { wait: 2 })),
      volume('Hero voices volume', 'What the heroes say, cluck, oink and moo.', 'voiceVolume', () => {
        const a = Players.LocalPlayer.GetAttribute('Animal');
        heroPhrase(ANIMAL_IDS.find((id) => id === a) ?? 'Chicken', 'Follow me!');
      }),
      volume('Farm and weather volume', 'Animals, birds, wind and rain around the farm.', 'ambienceVolume', 'sheep'),
      volume('Music volume', 'The lobby song and the quiet music in a match.', 'musicVolume', 'click'),
      // The warnings apart from the tune (UX audit C20).
      volume('Warning music volume', 'The start, the last minute and sudden death.', 'alertVolume', 'matchSting'),
      head('IN A FIGHT'),
      flag('Low health sound', 'A heartbeat, and far sounds go soft.', 'lowHealthSound'),
      flag('Fight music', 'Very quiet music that rises with a fight nearby.', 'fightMusic'),
    ],
    // Its own options rather than a copy of Graphics (UI audit E2).
    Accessibility: [
      head('COLOURS'),
      colorsShown,
      { name: 'Colour-blind colours', info: 'Colours picked to be told apart.', keys: ['colorblind'], value: () => NAMES[current.colorblind], step: (d) => set({ colorblind: cycle(BLINDS, current.colorblind, d) }) },
      ownColor('Your team', 'Automatic follows the choice above.', 'friendColor'),
      ownColor('Enemies', 'Names, outlines, scores and markers.', 'foeColor'),
      ownColor('Alerts', 'Low health, and where you are hit from.', 'alertColor'),
      head('SEEING'),
      // On touch everything is already drawn as big as fits, so this would do nothing (launch audit).
      ...(isPhone() ? [] : [{ name: 'Menu and HUD size', info: 'Draws text, buttons and the HUD bigger.', keys: ['uiSize'], value: () => NAMES[current.uiSize], step: (d: number) => set({ uiSize: cycle(UI_SIZES, current.uiSize, d) }) } as Row,
      { name: 'TV size', info: 'Bigger, with wider margins, for a sofa and controller.', keys: ['tvSize'], value: () => (current.tvSize === 'auto' ? 'Automatic' : current.tvSize === 'on' ? 'On' : 'Off'), step: (d: number) => set({ tvSize: cycle([...TV_SIZES], current.tvSize, d) }) } as Row,
      { name: 'Mouse pointer', info: 'The farm\'s own in three sizes, or the usual one.', keys: ['pointer'], value: () => NAMES[current.pointer], step: (d: number) => set({ pointer: cycle([...POINTERS], current.pointer, d) }) } as Row]),
      head('HEARING'),
      flag('Sound captions', 'Warnings you would hear also show as words.', 'captions'),
      { name: 'Caption size', info: 'How big the words are.', keys: ['captionSize'], value: () => NAMES[current.captionSize], step: (d) => set({ captionSize: cycle(UI_SIZES, current.captionSize, d) }) },
      { name: 'Caption background', info: 'The box behind the words.', keys: ['captionBack'], value: () => NAMES[current.captionBack], step: (d) => set({ captionBack: cycle([...CAPTION_BACKS], current.captionBack, d) }) },
      captionShown,
      flag('Sound ring', 'Marks round the crosshair for steps, shots and jets.', 'soundRing'),
      head('COMFORT'),
      flag('Reduce flashes', 'Softer blasts, lightning, reveals and pulses.', 'reduceFlashes'),
      ...motionRows,
      flag('Calm menus', 'No bobbing, spinning, sliding or confetti.', 'calmMenus'),
    ],
    'How to play': [],
  };

  const refreshers: (() => void)[] = [];
  const keyButtons = new Map<BindAction, TextButton>();
  let shownTab: string | undefined;
  const X = ph ? 280 : 330;
  const CTRL_W = ph ? 256 : 268;
  /** One setting: its name and what it changes on the left, its control on the right. Returns its height. */
  const drawRow = (r: Row, y: number): number => {
    // The name, and under it one line on what it changes (UI audit E5).
    title(body0, { Text: r.name, TextXAlignment: Enum.TextXAlignment.Left, TextScaled: false, TextSize: ph ? 17 : 18, Size: UDim2.fromOffset(X - 38, 22), Position: UDim2.fromOffset(0, y + 2), TextColor3: C.light, TextTruncate: Enum.TextTruncate.AtEnd });
    if (r.info !== undefined) {
      const info = r.info;
      const say = () => (typeIs(info, 'string') ? info : info());
      const line = body(body0, { Text: say(), TextXAlignment: Enum.TextXAlignment.Left, TextScaled: false, TextSize: 14, TextWrapped: true, Size: UDim2.fromOffset(ph ? X - 18 : X - 4, ph ? 34 : 20), TextYAlignment: Enum.TextYAlignment.Top, Position: UDim2.fromOffset(0, y + 26), TextColor3: C.muted });
      refreshers.push(() => (line.Text = say()));
    }
    // Changed from how the game came: an arrow puts just this one back (AAA audit 10.18).
    if (r.keys.size() > 0) {
      const back = button(body0, { Text: '', Size: ph ? UDim2.fromOffset(32, 32) : UDim2.fromOffset(28, 26), Position: UDim2.fromOffset(X - (ph ? 38 : 34), ph ? y - 4 : y), Visible: changed(current, r.keys) }, C.secondary);
      drawIcon(back, 'reload', 15, C.hay, C.secondary);
      tooltip(back, 'Put this one back');
      back.Activated.Connect(() => {
        const patch: Record<string, unknown> = {};
        for (const k of r.keys) patch[k] = DEFAULT_SETTINGS[k];
        set(patch as Partial<PlayerSettings>);
      });
      refreshers.push(() => (back.Visible = changed(current, r.keys)));
    }
    if (r.on) {
      const sw = toggleSwitch(body0, { Position: UDim2.fromOffset(X, y + 8) }, r.on(), () => r.step(1));
      refreshers.push(() => sw.set(r.on!()));
    } else if (r.range) {
      const g = r.range;
      const sl = slider(body0, { Position: UDim2.fromOffset(X, y + 8), Size: UDim2.fromOffset(CTRL_W, 32) }, g.min, g.max, g.step, g.get(), () => r.value(), g.set);
      refreshers.push(() => sl.set(g.get()));
    } else {
      const minus = button(body0, { Text: '', Size: UDim2.fromOffset(ph ? 46 : 40, ph ? 44 : 38), Position: UDim2.fromOffset(X, y + 5) }, C.cream);
      drawIcon(minus, 'left', 18, C.light);
      const shown = title(body0, { Text: r.value(), TextScaled: false, TextSize: 18, Size: UDim2.fromOffset(ph ? 160 : 180, 26), Position: UDim2.fromOffset(X + (ph ? 48 : 44), y + (ph ? 14 : 11)) });
      const plus = button(body0, { Text: '', Size: UDim2.fromOffset(ph ? 46 : 40, ph ? 44 : 38), Position: UDim2.fromOffset(X + CTRL_W - (ph ? 46 : 40), y + 5) }, C.cream);
      drawIcon(plus, 'right', 18, C.light);
      minus.Activated.Connect(() => r.step(-1));
      plus.Activated.Connect(() => r.step(1));
      refreshers.push(() => (shown.Text = r.value()));
    }
    return ROW_H;
  };

  // Waiting for a key: covers the menu, so the click being bound can't also press something behind it.
  const catcher = make('TextButton', { Name: 'Catcher', Text: '', AutoButtonColor: false, BackgroundColor3: C.dark, BackgroundTransparency: 0.25, BorderSizePixel: 0, Size: UDim2.fromScale(1, 1), ZIndex: 60, Visible: false, Selectable: false }, panel);
  catcher.SetAttribute('Quiet', true);
  corner(catcher, 14);
  const ask = title(catcher, { Text: '', Position: UDim2.fromScale(0, 0.4), Size: new UDim2(1, 0, 0, 40), TextScaled: false, TextSize: 30, TextColor3: C.hay, ZIndex: 61 });
  const askNote = title(catcher, { Text: '', Position: new UDim2(0, 0, 0.4, 46), Size: new UDim2(1, 0, 0, 24), TextScaled: false, TextSize: 17, TextColor3: C.light, ZIndex: 61 });
  let second = false;
  const listen = (a: BindAction, how: 'first' | 'second' | 'pad') => {
    listening = how === 'pad' ? undefined : a;
    listeningPad = how === 'pad' ? a : undefined;
    second = how === 'second';
    ask.Text = how === 'pad' ? 'PRESS A CONTROLLER BUTTON' : 'PRESS A KEY OR MOUSE BUTTON';
    askNote.Text = `${BIND_NAMES[a]}${second ? ', second key' : ''}.  ${how === 'pad' ? 'B cancels.' : second ? 'Esc cancels, Backspace clears it.' : 'Esc cancels.'}`;
    catcher.Visible = true;
  };

  /** One action's keys (AAA audit 10.5 to 10.7), or its controller button. */
  const keyRow = (a: BindAction, y: number, pad: boolean): number => {
    body(body0, { Text: BIND_NAMES[a], TextXAlignment: Enum.TextXAlignment.Left, TextScaled: false, TextSize: 16, Size: UDim2.fromOffset(250, 22), Position: UDim2.fromOffset(0, y + 5), TextColor3: C.cream });
    const cell = (x: number, w: number, label: () => string, how: 'first' | 'second' | 'pad') => {
      const b = button(body0, { Text: label(), Size: UDim2.fromOffset(w, ph ? 40 : 32), Position: UDim2.fromOffset(x, y) }, C.cream);
      b.Activated.Connect(() => listen(a, how));
      refreshers.push(() => (b.Text = label()));
      return b;
    };
    if (pad) keyButtons.set(a, cell(X, CTRL_W, () => padName(current.pad[a]), 'pad'));
    else {
      keyButtons.set(a, cell(262, 164, () => keyName(current.keys[a]), 'first'));
      cell(434, 164, () => (current.keys2[a] === '' ? '+' : keyName(current.keys2[a])), 'second');
    }
    return ph ? 46 : 37;
  };
  const keysHead = (y: number, pad: boolean): number => {
    // A short header, and the how-to as plain text under it (UI audit E6).
    title(body0, { Text: pad ? 'BUTTONS' : 'KEYS AND MOUSE BUTTONS', TextXAlignment: Enum.TextXAlignment.Left, TextScaled: false, TextSize: 18, Size: UDim2.fromOffset(540, 22), Position: UDim2.fromOffset(0, y + 8), TextColor3: C.hay });
    body(body0, { Text: pad ? 'Pick one, then press the new button. If it is taken you can swap them.' : 'Pick one, then press the new key or mouse button. The second column is a spare key.', TextXAlignment: Enum.TextXAlignment.Left, TextScaled: false, TextSize: 14, Size: UDim2.fromOffset(598, 20), Position: UDim2.fromOffset(0, y + 32), TextColor3: C.muted });
    return 60;
  };

  /** Every page's settings that match the search, or that have been changed (AAA audit 10.17). */
  const found = () => {
    const words = find.Text.lower();
    const fits = (...texts: string[]) => words === '' || texts.some((t) => t.lower().find(words, 1, true)[0] !== undefined);
    let y = 0;
    const seen = new Set<Row>();
    const page = (text: string) => {
      title(body0, { Text: text, TextXAlignment: Enum.TextXAlignment.Left, TextScaled: false, TextSize: 18, Size: UDim2.fromOffset(580, 24), Position: UDim2.fromOffset(0, y + (y > 0 ? 8 : 0)), TextColor3: C.hay });
      y += y > 0 ? 40 : 32;
    };
    for (const t of TABS) {
      const list = rows[t].filter((l): l is Row => isRow(l) && !seen.has(l) && (!onlyChanged || changed(current, l.keys)) && fits(l.name, t, l.info === undefined ? '' : typeIs(l.info, 'string') ? l.info : l.info()));
      if (list.size() > 0) page(t.upper());
      for (const r of list) {
        seen.add(r);
        y += drawRow(r, y);
      }
    }
    for (const pad of [false, true]) {
      const list = (pad ? PAD_ACTIONS : BIND_ACTIONS).filter((a) => {
        const moved = pad ? current.pad[a] !== DEFAULT_PAD[a] : current.keys[a] !== DEFAULT_KEYS[a] || current.keys2[a] !== '';
        return (!onlyChanged || moved) && fits(BIND_NAMES[a], pad ? padName(current.pad[a]) : keyName(current.keys[a]));
      });
      if (list.size() === 0) continue;
      page(pad ? 'CONTROLLER BUTTONS' : 'KEYS AND MOUSE BUTTONS');
      for (const a of list) y += keyRow(a, y, pad);
    }
    if (y === 0)
      body(body0, { Text: onlyChanged && words === '' ? 'Nothing changed yet: everything is how the game came.' : 'Nothing found. Try another word.', TextXAlignment: Enum.TextXAlignment.Left, TextScaled: false, TextSize: 17, Size: UDim2.fromOffset(580, 30), TextColor3: C.muted });
  };

  const build = () => {
    const showing = searching() ? `find ${find.Text} ${onlyChanged}` : tab;
    // Changing a setting rebuilds the list; keep its scroll place (UI audit B21).
    const restore = shownTab === showing ? keepScroll(body0) : undefined;
    shownTab = showing;
    body0.ClearAllChildren();
    refreshers.clear();
    keyButtons.clear();
    tabButtons.select(tab);
    setSelected(changedOnly, onlyChanged);
    if (restore) restore(body0);
    else body0.CanvasPosition = Vector2.zero;
    if (searching()) return found();
    if (tab === 'How to play') {
      howToPlay(body0);
      return;
    }
    let y = 0;
    for (const l of rows[tab]) y += isRow(l) ? drawRow(l, y) : l.draw(body0, y);
    // Put this page back as the game came (UX audit C9). Keys have their own reset.
    const resetPage = button(body0, { Text: 'RESET THIS PAGE', Size: UDim2.fromOffset(200, ph ? 40 : 32), Position: UDim2.fromOffset(X + CTRL_W - 200, y + 6) }, C.cream);
    resetPage.Activated.Connect(() =>
      confirm(`RESET ${tab.upper()}?`, 'Everything on this page goes back to how the game came. Other pages stay as they are.', 'RESET', () => {
        const patch: Record<string, unknown> = {};
        for (const l of rows[tab]) if (isRow(l)) for (const f of l.keys) patch[f] = DEFAULT_SETTINGS[f];
        set(patch as Partial<PlayerSettings>);
        build();
      }),
    );
    // Try the look speed out without the menu in the way (UX audit C18).
    if (tab === 'Controls' || tab === 'Controller') {
      const tryIt = button(body0, { Text: 'TRY IT OUT', Size: UDim2.fromOffset(160, ph ? 40 : 32), Position: UDim2.fromOffset(0, y + 6) }, C.hay);
      tooltip(tryIt, 'Closes this for 6 seconds so you can look around, then opens it again here');
      tryIt.Activated.Connect(() => trial());
    }
    y += ph ? 58 : 52;
    if (tab === 'Gameplay') feedbackBox(body0, y + 10);
    if (tab === 'Controls' && (UserInputService.TouchEnabled || isPhone())) {
      const move = button(body0, { Text: 'MOVE TOUCH BUTTONS', Size: UDim2.fromOffset(260, ph ? 44 : 40), Position: UDim2.fromOffset(0, y) }, C.hay);
      move.Activated.Connect(() => {
        toggle();
        touchEditor.open();
      });
      y += 52;
    }
    // A phone has no keys to change.
    if ((tab === 'Controls' && !ph) || tab === 'Controller') {
      const pad = tab === 'Controller';
      y += keysHead(y, pad);
      for (const a of pad ? PAD_ACTIONS : BIND_ACTIONS) y += keyRow(a, y, pad);
      const reset = button(body0, { Text: pad ? 'RESET BUTTONS' : 'RESET KEYS', Size: UDim2.fromOffset(200, ph ? 40 : 32), Position: UDim2.fromOffset(X + CTRL_W - 200, y + 6) }, C.cream);
      // Can't be undone, so ask first (UI audit B9).
      reset.Activated.Connect(() =>
        confirm(pad ? 'RESET EVERY BUTTON?' : 'RESET EVERY KEY?', `Every ${pad ? 'controller button' : 'key and mouse button'} goes back to how the game came. Your other settings stay.`, 'RESET', () =>
          set(pad ? { pad: { ...DEFAULT_PAD } } : { keys: { ...DEFAULT_KEYS }, keys2: { ...NO_KEYS } }),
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
    catcher.Visible = false;
    panel.Visible = settingsStatus.open;
    if (settingsStatus.open) {
      // Start on a page, not last time's search.
      onlyChanged = false;
      find.Text = '';
      const hum = player.Character?.FindFirstChildOfClass('Humanoid');
      still.Visible = matchState().GetAttribute('phase') === 'live' && hum !== undefined && hum.Health > 0;
      if (ph) {
        // The red pill has no room up here: the line at the foot says it instead.
        still.Size = UDim2.fromOffset(0, 0);
        still.ClipsDescendants = true;
        rest();
      }
      leave.Visible = player.GetAttribute('InLobby') !== true;
      replay.Text = player.GetAttribute('InLobby') === true ? 'PRACTICE YARD' : 'REPLAY TUTORIAL';
      replay.Visible = !inYard();
      if (ph) replay.Position = new UDim2(1, leave.Visible ? -242 : -64, 0, 8);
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
    while (player.GetAttribute('InLobby') !== true || inYard() || settingsStatus.open) task.wait(1);
    task.wait(1.5);
    if (current.comfortDone) return;
    const card = plate(canvas, { AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.5), Size: UDim2.fromOffset(560, isPhone() ? 330 : 382) }, C.hay);
    backdrop(card);
    settingsStatus.comfort = true;
    title(card, { Text: 'COMFORT CHECK', Position: UDim2.fromOffset(28, 16), Size: UDim2.fromOffset(400, 34), TextXAlignment: Enum.TextXAlignment.Left, TextColor3: C.hay });
    body(card, { Text: `${isPhone() ? 'Three' : 'Four'} quick choices. You can change them any time in Settings.`, Position: UDim2.fromOffset(28, 52), Size: UDim2.fromOffset(500, 20), TextXAlignment: Enum.TextXAlignment.Left, TextColor3: C.cream });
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
    choice(88, 'Camera shake and motion', () => NAMES[current.shake], (d) => {
      const m = cycle(MOTIONS, current.shake, d);
      set({ shake: m, tilt: m, speedFx: m });
    });
    choice(isPhone() ? 192 : 244, 'Reduce flashes', () => (current.reduceFlashes ? 'On' : 'Off'), () => set({ reduceFlashes: !current.reduceFlashes }));
    choice(140, 'Colour-blind colours', () => NAMES[current.colorblind], (d) => set({ colorblind: cycle(BLINDS, current.colorblind, d) }));
    // Touch screens already draw everything as big as fits.
    if (!isPhone()) choice(192, 'Text and button size', () => NAMES[current.uiSize], (d) => set({ uiSize: cycle(UI_SIZES, current.uiSize, d) }));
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
    padPopup(card, LAYER.settings, finish);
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
        onlyChanged = false;
        find.Text = '';
        if (!settingsStatus.open) toggle();
        else build();
      } else if (settingsStatus.open) toggle();
    });
  /** Stop waiting, once the press that ended it has been let go. */
  const stopListening = (input?: InputObject) => {
    listening = undefined;
    listeningPad = undefined;
    const close = () => task.delay(0.05, () => listening === undefined && listeningPad === undefined && (catcher.Visible = false));
    if (!input || input.UserInputState === Enum.UserInputState.End) return close();
    const link = input.GetPropertyChangedSignal('UserInputState').Connect(() => {
      if (input.UserInputState !== Enum.UserInputState.End && input.UserInputState !== Enum.UserInputState.Cancel) return;
      link.Disconnect();
      close();
    });
  };
  /** Taken already: say by what, and offer to swap (AAA audit 10.5). */
  const offerSwap = (key: string, has: BindAction, wants: BindAction, gives: string, swap: () => void) =>
    confirm(`${key.upper()} IS TAKEN`, `"${BIND_NAMES[has]}" uses it now. Swap them, and "${BIND_NAMES[has]}" moves to ${gives}.`, 'SWAP', () => {
      swap();
      const other = keyButtons.get(has);
      if (other) popIn(other);
      say(`"${BIND_NAMES[wants]}" is now on ${key}.`, C.good);
    });
  const bindPad = (a: BindAction, b: string) => {
    if (current.pad[a] === b) return;
    const after = rebindPad(current.pad, a, b);
    const has = PAD_ACTIONS.find((o) => o !== a && current.pad[o] === b);
    if (has === undefined) return set({ pad: after });
    if (after[a] !== b) return say(`"${BIND_NAMES[has]}" would have no button. Give it another first.`, C.warn);
    offerSwap(padName(b), has, a, current.pad[a] === '' ? 'no button' : padName(current.pad[a]), () => set({ pad: after }));
  };
  const bind = (a: BindAction, key: string, spare: boolean) => {
    const old = spare ? current.keys2[a] : current.keys[a];
    if (old === key) return;
    const after = bindKey(current, a, key, spare);
    const has = keyClash(current, a, key);
    if ((spare ? after.keys2[a] : after.keys[a]) !== key) return say(has ? `"${BIND_NAMES[has]}" would have no key. Give it another first.` : 'That is already its first key.', C.warn);
    if (has === undefined) return set(after);
    const to = current.keys[has] === key ? after.keys[has] : after.keys2[has];
    offerSwap(keyName(key), has, a, to === '' ? 'its other key' : keyName(to), () => set(after));
  };
  UserInputService.InputBegan.Connect((input, processed) => {
    if (listeningPad && input.UserInputType.Name.find('Gamepad')[0] !== undefined) {
      const name = input.KeyCode.Name;
      const a = listeningPad;
      if (name.find('Thumbstick')[0] !== undefined) return;
      if (name !== 'ButtonB' && !PAD_BUTTONS.includes(name)) return say(`${padName(name)} is kept for the game. Pick another button.`, C.warn);
      stopListening(input);
      if (name !== 'ButtonB') bindPad(a, name);
      return;
    }
    // Waiting for a controller but the keyboard or mouse was used: that's a change of mind.
    if (listeningPad) return stopListening(input);
    if (listening) {
      const name = bindName(input);
      if (name === undefined || input.UserInputType.Name.find('Gamepad')[0] !== undefined) return;
      const a = listening;
      const spare = second;
      if (name !== 'Escape' && RESERVED_KEYS.includes(name)) return say(`${keyName(name)} is kept for the game. Pick another key.`, C.warn);
      stopListening(input);
      if (name === 'Escape') return;
      if (spare && name === 'Backspace') bind(a, '', true);
      else bind(a, name, spare);
      return;
    }
    // Escape or B closes it even when Roblox (or the note box) has also seen the key (item 155).
    if (confirmStatus.open || backIsForPopup(input, LAYER.settings)) return;
    if (settingsStatus.open && (input.KeyCode === Enum.KeyCode.Escape || input.KeyCode === Enum.KeyCode.ButtonB)) {
      // Once every menu has heard this press, so the Locker behind stays open.
      task.defer(toggle);
      return;
    }
    if (processed) return;
    // The settings key, or its controller button (D-pad right unless moved: UX audit C5).
    if (input.KeyCode.Name === current.keys.settings || input.KeyCode.Name === current.keys2.settings) toggle();
    // Its controller button only opens it: in menus the bumpers also step through tabs.
    else if (current.pad.settings !== '' && input.KeyCode.Name === current.pad.settings && !settingsStatus.open && !lockerStatus.open) toggle();
  });
}
