import { GuiService, Players, TweenService } from '@rbxts/services';
import { fitScale, menuFit, phoneFit, phoneSized } from 'shared/uifit';
import { healthBand } from 'shared/hud';

/**
 * Cluckstorm's UI style guide, as code so every screen follows it (rewritten for the UI audit,
 * phase 2).
 *
 * Panels: one house style. Every panel is warm dark glass with a thin gold rim and a faint
 * highlight along its top: plate() for small ones (it adds a glowing accent bar down the left),
 * sign() for big ones (menus, the scoreboard, the score sign), glass() for see-through ones over
 * the 3D hero stage. Nothing is a white or cream box.
 *
 * Text: light on dark, always. C.light for main text, C.muted for secondary lines, C.hay for
 * headings and highlights. C.dark is only for lettering on gold or other bright fills. Sizes
 * come from TYPE; body text never drops under TYPE.min, and titles on a panel lose the dark
 * outline they wear over the 3D world.
 *
 * Fonts: DISPLAY (Fredoka One) for names, numbers and headings; Builder Sans for sentences, in
 * medium weight (BODY_FACE) so paragraphs read lightly.
 *
 * Colour: barn red, wood brown and hay gold make the frame; team colours (teamColor, which
 * follows the colour-blind setting) mark sides; C.good, C.warn and C.bad are kept for health,
 * ammo and danger; C.reward is for things you earn.
 *
 * Shape and motion: RADIUS for corners, RIM for edges, Z for layers inside a screen and LAYER
 * for screens, MOTION for timings.
 */

export const DISPLAY = Enum.Font.FredokaOne;
export const BODY = Enum.Font.BuilderSansBold;
/** Builder Sans in medium weight, for sentences (UI audit A8). */
export const BODY_FACE = new Font('rbxasset://fonts/families/BuilderSans.json', Enum.FontWeight.Medium);

export const C = {
  barn: Color3.fromRGB(150, 48, 38),
  barnDark: Color3.fromRGB(96, 30, 24),
  wood: Color3.fromRGB(122, 78, 46),
  woodDark: Color3.fromRGB(70, 44, 28),
  cream: Color3.fromRGB(255, 244, 222),
  creamDark: Color3.fromRGB(226, 206, 170),
  /** Main text on dark panels (was called `ink`). */
  light: Color3.fromRGB(255, 250, 240),
  /** Secondary text on dark panels: brighter than creamDark so it stays readable (UI audit A27). */
  muted: Color3.fromRGB(236, 222, 196),
  /** Lettering on gold and other bright fills, and outlines (was called `shadow`). */
  dark: Color3.fromRGB(40, 30, 20),
  hay: Color3.fromRGB(255, 214, 90),
  hayDark: Color3.fromRGB(200, 150, 40),
  good: Color3.fromRGB(120, 210, 90),
  warn: Color3.fromRGB(255, 170, 60),
  bad: Color3.fromRGB(235, 80, 60),
  sky: Color3.fromRGB(110, 180, 235),
  /** Things you earn: sacks, rewards, finished challenges (UI audit A5). */
  reward: Color3.fromRGB(80, 200, 175),
  /** The house panel's dark glass, top to bottom, and a quiet button (UI audit A32). */
  panelTop: Color3.fromRGB(62, 40, 27),
  panelBottom: Color3.fromRGB(30, 19, 12),
  /** A dark pill on a panel or over the world (feed lines, tags). */
  pill: Color3.fromRGB(46, 30, 20),
  secondary: Color3.fromRGB(70, 46, 30),
};

/** A quiet button's warm dark glass (see button()). */
const SECONDARY = C.secondary;

/** The house panel's warm dark glass, top to bottom (see plate()). */
const PLATE_TOP = C.panelTop;
const PLATE_BOTTOM = C.panelBottom;

/** Text sizes in design pixels (UI audit A10). */
export const TYPE = {
  hero: 48,
  title: 32,
  heading: 24,
  sub: 19,
  body: 16,
  small: 14,
  /** Nothing smaller than this (UI audit A11). */
  min: 12,
} as const;

/** Corner radii (UI audit A17). */
export const RADIUS = { small: 6, medium: 10, large: 14, round: 9999 } as const;

/** Edge strokes: colour, thickness and transparency (UI audit A18). */
export const RIM = {
  panel: { color: C.hay, thickness: 1.5, transparency: 0.55 },
  quiet: { color: C.hay, thickness: 1.5, transparency: 0.5 },
  bold: { color: C.dark, thickness: 3, transparency: 0.3 },
} as const;

/** ZIndex steps inside a screen, so badges and overlays always sit above content (UI audit A21). */
export const Z = { base: 1, content: 2, badge: 4, overlay: 8, popup: 30 } as const;

/**
 * Every screen's layer (its ScreenGui DisplayOrder), lowest first. Each screen has its own number
 * so two never tie and draw in a random order (UI audit A20). The unboxing sits above the lobby's
 * news board and the report window, so nothing covers its buttons (C58).
 */
export const LAYER = {
  hud: 0,
  /** The match's score box and compass, up in the strip beside Roblox's own buttons. */
  hudTop: 1,
  touch: 2,
  /** The replay's plate and the spectator's list (AAA audit 8.9, 8.11). */
  killcam: 4,
  /** Words for warning sounds (UX audit C7). */
  captions: 3,
  picker: 5,
  endScreen: 6,
  /** The whole farm, while its key is held (AAA audit 4.8). */
  map: 7,
  scoreboard: 8,
  /** The replay's plate and the skip prompt. */
  cinema: 13,
  lobbyShade: 15,
  lobby: 16,
  locker: 18,
  photoButton: 19,
  settings: 20,
  social: 22,
  /** The dark between the lobby, one match and the next, over the results and every button (ui/fade.ts). */
  fade: 23,
  saveNote: 30,
  ops: 40,
  perfHud: 42,
  rewards: 45,
  /** The report window: its own layer, above the performance overlay (UI audit E31). */
  report: 46,
  /** "Are you sure?" questions, above every menu (UI audit B9). */
  confirm: 48,
  photo: 50,
  /** Tooltips, above everything they could explain (UI audit B10). */
  tooltip: 55,
} as const;

/** Timings (seconds) and easing for every UI movement. */
export const MOTION = {
  SLIDE: new TweenInfo(0.28, Enum.EasingStyle.Quint, Enum.EasingDirection.Out),
  POP: new TweenInfo(0.22, Enum.EasingStyle.Back, Enum.EasingDirection.Out),
  FADE: new TweenInfo(0.2, Enum.EasingStyle.Quad, Enum.EasingDirection.Out),
  /** A quick press or flash. */
  QUICK: new TweenInfo(0.12, Enum.EasingStyle.Quad, Enum.EasingDirection.Out),
  /** Something big growing into place (a podium, a card). */
  GROW: new TweenInfo(0.55, Enum.EasingStyle.Back, Enum.EasingDirection.Out),
  /** A shine sweeping across. */
  GLEAM: new TweenInfo(0.9, Enum.EasingStyle.Quad, Enum.EasingDirection.InOut),
  /** How long a banner or toast stays before fading. */
  HOLD: 2.2,
};

/** Team colours for each colourblind setting: two sides that never rely on red against green. */
const TEAM_SETS: Record<string, [Color3, Color3]> = {
  standard: [Color3.fromRGB(235, 92, 64), Color3.fromRGB(70, 140, 235)],
  deuteranopia: [Color3.fromRGB(240, 150, 30), Color3.fromRGB(60, 120, 230)],
  protanopia: [Color3.fromRGB(235, 200, 50), Color3.fromRGB(70, 110, 230)],
  tritanopia: [Color3.fromRGB(230, 70, 110), Color3.fromRGB(40, 170, 170)],
};
let teamSet = 'standard';

export function setColorblind(mode: string): void {
  teamSet = TEAM_SETS[mode] !== undefined ? mode : 'standard';
}

/** Colours a player can choose for friends, enemies and alerts (AAA audit 10.16). */
export const OWN_INK: Record<string, Color3> = {
  red: Color3.fromRGB(235, 70, 56), orange: Color3.fromRGB(245, 140, 40), yellow: Color3.fromRGB(250, 214, 60), lime: Color3.fromRGB(176, 226, 60),
  green: Color3.fromRGB(70, 190, 80), teal: Color3.fromRGB(40, 180, 160), cyan: Color3.fromRGB(70, 210, 240), blue: Color3.fromRGB(70, 130, 240),
  purple: Color3.fromRGB(160, 96, 236), pink: Color3.fromRGB(244, 110, 190), white: Color3.fromRGB(240, 240, 240),
};
const own: { friend?: Color3; foe?: Color3; alert?: Color3 } = {};
export function setOwnColors(friend: string, foe: string, alert: string): void {
  own.friend = OWN_INK[friend];
  own.foe = OWN_INK[foe];
  own.alert = OWN_INK[alert];
}

/** The player's own colour for being hit and nearly out, if they chose one. */
export function alertInk(): Color3 | undefined {
  return own.alert;
}

/**
 * Friend or foe, whatever barn you're in (playtest #186): your side always wears the palette's
 * blue, the other side its red, so red means enemy everywhere, as in the solo modes.
 */
export function sideColor(mate: boolean): Color3 {
  const set = TEAM_SETS[teamSet];
  return mate ? own.friend ?? set[1] : own.foe ?? set[0];
}

/** Health plenty, hurt and nearly out, for each colourblind setting: the first and last never rely on red against green (AAA audit 4.18). */
const HEALTH_SETS: Record<string, [Color3, Color3, Color3]> = {
  standard: [C.good, C.hay, C.bad],
  deuteranopia: [Color3.fromRGB(90, 170, 245), Color3.fromRGB(255, 224, 110), Color3.fromRGB(232, 96, 30)],
  protanopia: [Color3.fromRGB(90, 170, 245), Color3.fromRGB(255, 232, 130), Color3.fromRGB(240, 120, 40)],
  tritanopia: [Color3.fromRGB(70, 200, 190), Color3.fromRGB(245, 210, 215), Color3.fromRGB(230, 50, 90)],
};

export function healthColor(share: number): Color3 {
  const band = healthBand(share);
  return band === 2 && own.alert ? own.alert : HEALTH_SETS[teamSet][band];
}

/** Being hit: the colour of nearly out. */
export function hurtColor(): Color3 {
  return own.alert ?? HEALTH_SETS[teamSet][2];
}

export function teamColor(team: number): Color3 {
  const set = TEAM_SETS[teamSet];
  return team >= 0 && team < 2 ? set[team] : C.hay;
}

/**
 * A team's colour in a match: friend or foe for someone on a side, so the score, banners and
 * markers agree with the names over heads; the barns' own colours for anyone watching.
 */
export function matchColor(team: number, mine: number): Color3 {
  return mine >= 0 && team >= 0 ? sideColor(team === mine) : teamColor(team);
}

/** The team of whoever's at this screen, -1 for none (the solo modes, or watching). */
export function mySide(): number {
  const t = Players.LocalPlayer.GetAttribute('Team');
  return typeIs(t, 'number') ? t : -1;
}

type Props<T extends Instance> = Partial<WritableInstanceProperties<T>>;

export function make<T extends keyof CreatableInstances>(
  className: T,
  props: Props<CreatableInstances[T]>,
  parent?: Instance,
): CreatableInstances[T] {
  const inst = new Instance(className);
  for (const [k, v] of pairs(props as object)) (inst as unknown as Record<string, unknown>)[k as string] = v;
  if (parent) inst.Parent = parent;
  return inst;
}

export function corner(parent: Instance, px = 10): UICorner {
  return make('UICorner', { CornerRadius: new UDim(0, px) }, parent);
}

export function stroke(parent: Instance, color = C.dark, thickness = 2, transparency = 0): UIStroke {
  return make('UIStroke', { Color: color, Thickness: thickness, Transparency: transparency, ApplyStrokeMode: Enum.ApplyStrokeMode.Border }, parent);
}

export function pad(parent: Instance, px: number): void {
  make('UIPadding', { PaddingTop: new UDim(0, px), PaddingBottom: new UDim(0, px), PaddingLeft: new UDim(0, px), PaddingRight: new UDim(0, px) }, parent);
}

/** Whether `inst` sits on a house panel (a plate, sign or glass, marked with the Panel attribute). */
function onPanel(inst: Instance | undefined): boolean {
  let at = inst;
  for (let i = 0; i < 12 && at; i++) {
    if (at.GetAttribute('Panel') === true) return true;
    at = at.Parent;
  }
  return false;
}

/**
 * Display text. Over the 3D world it wears a dark outline; on a panel it doesn't, so the letters
 * stay crisp (UI audit A12).
 */
export function title(parent: Instance, props: Props<TextLabel>): TextLabel {
  const label = make('TextLabel', {
    // Text: '' first, so a label filled in later never shows Roblox's own "Label" (playtest #13).
    Text: '', BackgroundTransparency: 1, Font: DISPLAY, TextColor3: C.light, TextStrokeColor3: C.dark,
    TextStrokeTransparency: 0.35, TextScaled: true, ...props,
  }, parent);
  if (props.TextStrokeTransparency === undefined && onPanel(parent)) label.TextStrokeTransparency = 1;
  return label;
}

/**
 * Body text for sentences: light on the dark panels (UI audit A2), in Builder Sans medium (A8).
 * A floor of TYPE.min for scaled text is left to each screen's own pass (A11): forced here, it
 * cut off labels sized for smaller text.
 */
export function body(parent: Instance, props: Props<TextLabel>): TextLabel {
  const label = make('TextLabel', {
    Text: '', BackgroundTransparency: 1, Font: BODY, TextColor3: C.light, TextScaled: true, TextWrapped: true, ...props,
  }, parent);
  if (props.Font === undefined) label.FontFace = BODY_FACE;
  return label;
}

/** Mark a frame as a house panel, so titles on it drop their world outline. */
function markPanel(f: GuiObject): void {
  f.SetAttribute('Panel', true);
}

/**
 * A big house panel: menus, the scoreboard, the score sign (UI audit A6). Once a wood sign, now
 * the same warm dark glass and gold rim as plate(), without the accent bar. `planks` is kept so
 * old calls still compile; it no longer draws seams.
 */
export function sign(parent: Instance, props: Props<Frame>, planks = 3): Frame {
  void planks;
  const f = make('Frame', { BackgroundColor3: new Color3(1, 1, 1), BackgroundTransparency: 0.04, BorderSizePixel: 0, ...props }, parent);
  corner(f, RADIUS.large);
  make('UIGradient', { Color: new ColorSequence(PLATE_TOP, PLATE_BOTTOM), Rotation: 90 }, f);
  const rim = stroke(f, RIM.panel.color, 2, 0.35);
  rim.Name = 'Rim';
  make('Frame', {
    Name: 'Gloss', BackgroundColor3: new Color3(1, 1, 1), BackgroundTransparency: 0.88, BorderSizePixel: 0,
    Size: new UDim2(1, -24, 0, 1), Position: UDim2.fromOffset(12, 1), ZIndex: f.ZIndex + 1,
  }, f);
  markPanel(f);
  return f;
}

/**
 * The house panel (UI overhaul): dark warm glass with a thin gold rim, a faint
 * highlight along its top edge and a glowing accent bar down its left side. Every small panel in
 * matches, menus and events is one of these, so nothing is a white box. Text on it is cream or
 * gold (`C.light`, `C.hay`), never dark.
 */
export function plate(parent: Instance, props: Props<Frame>, accent: Color3 | undefined = C.hay): Frame {
  const f = make('Frame', { BackgroundColor3: new Color3(1, 1, 1), BackgroundTransparency: 0.06, BorderSizePixel: 0, ...props }, parent);
  corner(f, 12);
  make('UIGradient', { Color: new ColorSequence(PLATE_TOP, PLATE_BOTTOM), Rotation: 90 }, f);
  markPanel(f);
  const rim = stroke(f, RIM.panel.color, RIM.panel.thickness, RIM.panel.transparency);
  rim.Name = 'Rim';
  make('Frame', {
    Name: 'Gloss', BackgroundColor3: new Color3(1, 1, 1), BackgroundTransparency: 0.88, BorderSizePixel: 0,
    Size: new UDim2(1, -16, 0, 1), Position: UDim2.fromOffset(8, 1), ZIndex: f.ZIndex + 1,
  }, f);
  if (accent) {
    const bar = make('Frame', {
      Name: 'Stub', BackgroundColor3: accent, BorderSizePixel: 0, Size: new UDim2(0, 4, 1, -12),
      Position: new UDim2(0, 6, 0, 6), ZIndex: f.ZIndex + 1,
    }, f);
    corner(bar, 2);
    // Its glow, spilling a little onto the panel.
    const glow = make('Frame', {
      Name: 'Glow', BackgroundColor3: accent, BackgroundTransparency: 0.6, BorderSizePixel: 0, Size: new UDim2(0, 40, 1, -6),
      Position: new UDim2(0, 4, 0, 3), ZIndex: f.ZIndex,
    }, f);
    corner(glow, 10);
    make('UIGradient', { Transparency: new NumberSequence([new NumberSequenceKeypoint(0, 0.2), new NumberSequenceKeypoint(1, 1)]) }, glow);
  }
  return f;
}

/**
 * A gold ribbon for the biggest titles (a win, a level up), or a calm steel one for a match lost (AAA audit 8.16): a bright gold bar with dark lettering, a cream rim and a gleam that sweeps across it now and then.
 */
export function ribbon(parent: Instance, props: Props<Frame>, text: string, silver = false): Frame {
  const f = make('Frame', { BackgroundColor3: new Color3(1, 1, 1), BorderSizePixel: 0, ...props }, parent);
  corner(f, 14);
  const [hi, mid, lo] = silver
    ? [Color3.fromRGB(84, 100, 136), Color3.fromRGB(54, 66, 98), Color3.fromRGB(30, 38, 62)]
    : [Color3.fromRGB(255, 236, 150), Color3.fromRGB(255, 200, 70), Color3.fromRGB(226, 140, 30)];
  make('UIGradient', { Color: new ColorSequence([new ColorSequenceKeypoint(0, hi), new ColorSequenceKeypoint(0.5, mid), new ColorSequenceKeypoint(1, lo)]), Rotation: 90 }, f);
  stroke(f, silver ? Color3.fromRGB(176, 194, 226) : C.cream, silver ? 2 : 3, 0);
  title(f, { Text: text, AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.52), Size: new UDim2(1, -60, 0.72, 0), TextColor3: silver ? Color3.fromRGB(236, 242, 255) : Color3.fromRGB(70, 34, 14), TextStrokeColor3: silver ? Color3.fromRGB(16, 22, 40) : Color3.fromRGB(255, 240, 190), TextStrokeTransparency: 0.2, ZIndex: f.ZIndex + 2 });
  // The gleam: a slanted white band that crosses every few seconds.
  const clip = make('Frame', { BackgroundTransparency: 1, Size: UDim2.fromScale(1, 1), ClipsDescendants: true, ZIndex: f.ZIndex + 1 }, f);
  const gleam = make('Frame', { BackgroundColor3: new Color3(1, 1, 1), BackgroundTransparency: silver ? 0.85 : 0.55, BorderSizePixel: 0, Size: new UDim2(0, 46, 1.6, 0), AnchorPoint: new Vector2(0.5, 0.5), Position: new UDim2(-0.2, 0, 0.5, 0), Rotation: 18, ZIndex: f.ZIndex + 1 }, clip);
  make('UIGradient', { Transparency: new NumberSequence([new NumberSequenceKeypoint(0, 1), new NumberSequenceKeypoint(0.5, 0.2), new NumberSequenceKeypoint(1, 1)]) }, gleam);
  task.spawn(() => {
    while (gleam.Parent) {
      gleam.Position = new UDim2(-0.2, 0, 0.5, 0);
      tween(gleam, new TweenInfo(0.9, Enum.EasingStyle.Quad, Enum.EasingDirection.InOut), { Position: new UDim2(1.2, 0, 0.5, 0) });
      task.wait(3.2);
    }
  });
  return f;
}

/** Slowly turning rays of warm light behind something worth celebrating. */
export function sunburst(parent: Instance, props: Props<Frame>, color = C.hay, rays = 14): Frame {
  const f = make('Frame', { BackgroundTransparency: 1, ...props }, parent);
  for (let i = 0; i < rays; i++) {
    // A frame turns about its own middle, so each ray sits in the top half of a full-size holder.
    const arm = make('Frame', { BackgroundTransparency: 1, Size: UDim2.fromScale(1, 1), Rotation: (360 / rays) * i, ZIndex: f.ZIndex }, f);
    const r = make('Frame', {
      BackgroundColor3: color, BackgroundTransparency: 0.55, BorderSizePixel: 0, AnchorPoint: new Vector2(0.5, 0),
      Position: UDim2.fromScale(0.5, 0), Size: new UDim2(0.07, 0, 0.5, 0), ZIndex: f.ZIndex,
    }, arm);
    make('UIGradient', { Rotation: 90, Transparency: new NumberSequence([new NumberSequenceKeypoint(0, 1), new NumberSequenceKeypoint(0.6, 0.6), new NumberSequenceKeypoint(1, 0.4)]) }, r);
  }
  // A soft glow in the middle.
  const core = make('Frame', { BackgroundColor3: color, BackgroundTransparency: 0.35, BorderSizePixel: 0, AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.5), Size: UDim2.fromScale(0.45, 0.45), ZIndex: f.ZIndex }, f);
  corner(core, 9999);
  make('UIGradient', { Transparency: new NumberSequence([new NumberSequenceKeypoint(0, 1), new NumberSequenceKeypoint(0.5, 0.3), new NumberSequenceKeypoint(1, 1)]) }, core);
  task.spawn(() => {
    // Each ray pivots on the centre: turn the whole thing.
    let a = 0;
    while (f.Parent) {
      a += task.wait() * 8;
      f.Rotation = a % 360;
    }
  });
  return f;
}

const CONFETTI = [Color3.fromRGB(255, 214, 90), Color3.fromRGB(235, 92, 64), Color3.fromRGB(110, 180, 235), Color3.fromRGB(120, 210, 90), Color3.fromRGB(255, 150, 200), Color3.fromRGB(255, 250, 240)];

/** A burst of confetti that flutters down over `parent` for `seconds`. */
export function confetti(parent: GuiObject, count = 60, seconds = 6, z = 40): void {
  if (uiPrefs.calm) return;
  for (let i = 0; i < count; i++) {
    const delay = math.random() * seconds * 0.6;
    task.delay(delay, () => {
      if (!parent.Parent) return;
      const w = math.random(6, 12);
      const bit = make('Frame', {
        BackgroundColor3: CONFETTI[math.random(0, CONFETTI.size() - 1)], BorderSizePixel: 0, AnchorPoint: new Vector2(0.5, 0.5),
        Position: new UDim2(math.random(), 0, 0, -20), Size: UDim2.fromOffset(w, w * (0.4 + math.random() * 0.4)),
        Rotation: math.random(0, 360), ZIndex: z,
      }, parent);
      corner(bit, 2);
      const fall = 2.5 + math.random() * 2;
      const drift = (math.random() - 0.5) * 0.25;
      tween(bit, new TweenInfo(fall, Enum.EasingStyle.Sine, Enum.EasingDirection.In), {
        Position: new UDim2(bit.Position.X.Scale + drift, 0, 1, 30), Rotation: bit.Rotation + math.random(-540, 540),
      });
      task.delay(fall, () => bit.Destroy());
    });
  }
}

/** A seed packet: a tall cream card with a coloured band across the top. */
export function packet(parent: Instance, props: Props<TextButton>, band = C.barn): TextButton {
  const b = make('TextButton', {
    BackgroundColor3: C.cream, BorderSizePixel: 0, AutoButtonColor: false, Text: '', ...props,
  }, parent);
  corner(b, 10);
  const s = stroke(b, C.dark, 3, 0.5);
  s.Name = 'Edge';
  const top = make('Frame', {
    Name: 'Band', BackgroundColor3: band, BorderSizePixel: 0, Size: new UDim2(1, 0, 0.26, 0), ZIndex: b.ZIndex,
  }, b);
  corner(top, 10);
  // Square off the band's bottom corners.
  make('Frame', { BackgroundColor3: band, BorderSizePixel: 0, Size: new UDim2(1, 0, 0.5, 0), Position: new UDim2(0, 0, 0.5, 0), ZIndex: b.ZIndex }, top);
  return b;
}

/**
 * A glass panel: dark, see-through, rounded, with the house's thin gold edge. The menus that sit over
 * the 3D hero stage (lobby, hero picker) use it so the stage shows through.
 */
export function glass(className: 'Frame', parent: Instance, props: Props<Frame>): Frame;
export function glass(className: 'TextButton', parent: Instance, props: Props<TextButton>): TextButton;
export function glass(className: 'Frame' | 'TextButton', parent: Instance, props: Props<Frame> | Props<TextButton>): Frame | TextButton {
  const f = className === 'Frame' ? make('Frame', props as Props<Frame>, parent) : make('TextButton', props as Props<TextButton>, parent);
  // The plate's own gradient, a little see-through, with the same gold rim, so it sits with plates
  // (UI audit A7, C22).
  const own = (props as Props<Frame>).BackgroundColor3;
  f.BackgroundColor3 = own ?? new Color3(1, 1, 1);
  if (!own) make('UIGradient', { Color: new ColorSequence(PLATE_TOP, PLATE_BOTTOM), Rotation: 90 }, f);
  f.BackgroundTransparency = (props as Props<Frame>).BackgroundTransparency ?? 0.25;
  f.BorderSizePixel = 0;
  if (f.IsA('TextButton')) {
    f.Text = '';
    f.AutoButtonColor = false;
  }
  corner(f, RADIUS.large);
  stroke(f, RIM.panel.color, RIM.panel.thickness, RIM.panel.transparency).Name = 'Edge';
  markPanel(f);
  return f;
}

/**
 * A frame covering a button() edge to edge, for its hover and disabled looks: button() pads its
 * content (8 px each side, 18% top and bottom), and children are placed inside that padding.
 */
function cover(b: GuiObject, name: string, color: Color3, z: number): Frame {
  const f = make('Frame', {
    Name: name, BackgroundColor3: color, BackgroundTransparency: 1, BorderSizePixel: 0,
    Position: new UDim2(0, -8, -0.18 / 0.64, 0), Size: new UDim2(1, 16, 1 / 0.64, 0), ZIndex: b.ZIndex + z,
  }, b);
  corner(f, 12);
  return f;
}

/**
 * A chunky button in hay gold (or another colour) with the display font. Gold and coloured
 * buttons are "main"; cream, cream-dark or C.secondary make a "quiet" one: the house's dark
 * glass with a gold rim and light lettering (UI audit A15). Every button brightens on hover or
 * controller focus and presses down a little when clicked or tapped (A13, B25); setDisabled()
 * and setSelected() give its other two states (A14, A16).
 */
export function button(parent: Instance, props: Props<TextButton>, color = C.hay): TextButton {
  const b = make('TextButton', {
    BackgroundColor3: color, AutoButtonColor: false, Font: DISPLAY, TextScaled: true, TextColor3: C.dark, ...props,
  }, parent);
  corner(b, 12);
  const rim = stroke(b, C.dark, 3, 0.3);
  make('UIPadding', { PaddingTop: new UDim(0.18, 0), PaddingBottom: new UDim(0.18, 0), PaddingLeft: new UDim(0, 8), PaddingRight: new UDim(0, 8) }, b);
  const text = b.TextColor3;
  const look = () => {
    if (b.BackgroundColor3 === C.cream || b.BackgroundColor3 === C.creamDark) b.BackgroundColor3 = SECONDARY;
    const quiet = b.BackgroundColor3 === SECONDARY;
    b.TextColor3 = quiet ? C.light : text;
    const r = quiet ? RIM.quiet : RIM.bold;
    rim.Color = r.color;
    rim.Thickness = r.thickness;
    rim.Transparency = r.transparency;
  };
  look();
  b.GetPropertyChangedSignal('BackgroundColor3').Connect(look);

  // Hover and focus: a soft white wash. Press: a quick squeeze to 95%.
  const wash = cover(b, 'Hover', new Color3(1, 1, 1), 1);
  const press = make('UIScale', { Name: 'Press' }, b);
  let over = false;
  let focused = false;
  const lit = () => tween(wash, MOTION.QUICK, { BackgroundTransparency: (over || focused) && b.Interactable ? 0.86 : 1 });
  b.MouseEnter.Connect(() => { over = true; lit(); });
  b.MouseLeave.Connect(() => {
    over = false;
    lit();
    tween(press, MOTION.QUICK, { Scale: 1 });
  });
  b.SelectionGained.Connect(() => { focused = true; lit(); });
  b.SelectionLost.Connect(() => { focused = false; lit(); });
  b.InputBegan.Connect((input) => {
    if (!b.Interactable) return;
    const t = input.UserInputType;
    if (t === Enum.UserInputType.MouseButton1 || t === Enum.UserInputType.Touch || input.KeyCode === Enum.KeyCode.ButtonA) tween(press, MOTION.QUICK, { Scale: 0.95 });
  });
  b.InputEnded.Connect(() => tween(press, MOTION.QUICK, { Scale: 1 }));
  return b;
}

/**
 * Turn a button off or on again (UI audit A14): an off button is dimmed, can't be clicked,
 * tapped or picked with a controller, and makes no sound.
 */
export function setDisabled(b: GuiButton, off: boolean): void {
  b.Interactable = !off;
  b.Selectable = !off;
  b.SetAttribute('Quiet', off ? true : undefined);
  let dim = b.FindFirstChild('Dim') as Frame | undefined;
  if (!dim) {
    dim = b.FindFirstChildOfClass('UIPadding') ? cover(b, 'Dim', C.panelBottom, 6) : make('Frame', { Name: 'Dim', BackgroundColor3: C.panelBottom, BorderSizePixel: 0, Size: UDim2.fromScale(1, 1), ZIndex: b.ZIndex + 6 }, b);
    if (!dim.FindFirstChildOfClass('UICorner')) corner(dim, 12);
  }
  dim.BackgroundTransparency = off ? 0.45 : 1;
  const wash = b.FindFirstChild('Hover') as Frame | undefined;
  if (wash && off) wash.BackgroundTransparency = 1;
}

/** Mark one of a set of buttons (a tab, a slot, a choice) as the picked one (UI audit A16, B1). */
export function setSelected(b: GuiButton, on: boolean): void {
  b.BackgroundColor3 = on ? C.hay : SECONDARY;
  b.SetAttribute('Selected', on);
}

/** Play a tween and return it. */
export function tween<T extends Instance>(inst: T, info: TweenInfo, goal: Partial<ExtractMembers<T, Tweenable>>): Tween {
  const t = TweenService.Create(inst, info, goal as never);
  t.Play();
  return t;
}

/** The player's menu choices: how big to draw, and whether menus stay still (UI audit A24, A25). */
export const uiPrefs = { size: 1, calm: false, tv: false };
/** On a TV: how much bigger everything is drawn, and the margin left round the edge (AAA audit 12.20). */
const TV_SCALE = 1.2;
const TV_MARGIN = 0.04;
const fits: (() => void)[] = [];

/** Apply the size and calm-menus settings; every screen refits at once. */
export function setUiPrefs(size: number, calm: boolean, tv = false): void {
  const changed = size !== uiPrefs.size || tv !== uiPrefs.tv;
  uiPrefs.tv = tv;
  uiPrefs.size = size;
  uiPrefs.calm = calm;
  if (changed) for (const f of [...fits]) f();
}

/**
 * Whether a thing is drawn at all: it and every frame above it visible, in an enabled screen.
 * Per-frame work on hidden screens can stop here (UI audit A30).
 */
export function onScreen(f: GuiObject): boolean {
  let o: Instance | undefined = f;
  while (o) {
    if (o.IsA('GuiObject') && !o.Visible) return false;
    if (o.IsA('LayerCollector')) return o.Enabled;
    o = o.Parent;
  }
  return false;
}

/** Menus should keep still: no bobbing, spinning, sliding or confetti. */
export function calmUi(): boolean {
  return uiPrefs.calm;
}

const pops = new Map<UIScale, Tween>();

/**
 * Pop a thing in: scale from small with a little overshoot. It has its own scale, apart from a
 * button's press, and a new pop replaces one still running, so two never fight (UI audit B26).
 */
export function popIn(inst: GuiObject): void {
  const s = (inst.FindFirstChild('Pop') as UIScale | undefined) ?? make('UIScale', { Name: 'Pop' }, inst);
  // A button already has its press scale, and only the first UIScale counts: pop that one instead.
  const press = inst.FindFirstChild('Press') as UIScale | undefined;
  const target = press ?? s;
  if (press) s.Destroy();
  pops.get(target)?.Cancel();
  if (uiPrefs.calm) {
    target.Scale = 1;
    return;
  }
  target.Scale = 0.6;
  const t = tween(target, MOTION.POP, { Scale: 1 });
  pops.set(target, t);
  t.Completed.Once(() => pops.get(target) === t && pops.delete(target));
}

/**
 * Slide a frame in from an edge to where it is placed, by its own size plus a margin, so small
 * things and big panels travel alike (UI audit B27).
 */
export function slideIn(inst: GuiObject, from: 'left' | 'right' | 'top' | 'bottom'): void {
  if (uiPrefs.calm) return;
  const to = inst.Position;
  // Design pixels: its size in the canvas, less any scale share.
  const w = inst.Size.X.Offset + inst.Size.X.Scale * 1280 + 40;
  const h = inst.Size.Y.Offset + inst.Size.Y.Scale * 720 + 40;
  const off = from === 'left' ? UDim2.fromOffset(-w, 0) : from === 'right' ? UDim2.fromOffset(w, 0) : from === 'top' ? UDim2.fromOffset(0, -h) : UDim2.fromOffset(0, h);
  inst.Position = to.add(off);
  tween(inst, MOTION.SLIDE, { Position: to });
}

/**
 * A screen laid out for a 1280×720 design and scaled to the real one, kept inside the device's
 * safe area (notches, rounded corners, the Roblox buttons) unless `edgeToEdge` (plan 9.15).
 * Returns the canvas to build on: positions and sizes in it are design pixels, and scale
 * anchors (0.5, 1 and so on) still mean the middle and edges of the safe screen.
 * `phoneRoom`: this menu has a layout of its own for phones, needing that much room (launch audit).
 */
export function screen(name: string, order = 0, edgeToEdge = false, minScale = 0, insets?: Enum.ScreenInsets, phoneRoom?: { x: number; y: number }): Frame {
  const player = Players.LocalPlayer;
  const gui = make('ScreenGui', {
    // Not IgnoreGuiInset too: it sets ScreenInsets itself, and which of the two came last was luck.
    Name: name, ResetOnSpawn: false, DisplayOrder: order,
    // A pop-up's shade runs past the safe area to the real edge of the glass.
    ClipToDeviceSafeArea: false,
    ZIndexBehavior: Enum.ZIndexBehavior.Sibling,
    ScreenInsets: insets ?? (edgeToEdge ? Enum.ScreenInsets.None : Enum.ScreenInsets.CoreUISafeInsets),
  }, player.WaitForChild('PlayerGui'));
  const canvas = make('Frame', {
    Name: 'Canvas', BackgroundTransparency: 1, AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.5),
  }, gui);
  const scale = make('UIScale', { Name: 'Fit' }, canvas);
  const phone = phoneRoom !== undefined && phoneMenus() ? phoneRoom : undefined;
  if (phone) canvas.DescendantAdded.Connect(readable);
  const fit = () => {
    const whole = gui.AbsoluteSize;
    if (whole.X < 1 || whole.Y < 1) return;
    // A TV can cut the edges off: everything but the full-screen washes keeps clear of them.
    const size = uiPrefs.tv && !edgeToEdge ? whole.mul(1 - TV_MARGIN * 2) : whole;
    // Its canvas then shrinks, so a larger minimum suits only things pinned to the edges.
    // A screen that also covers Roblox's top bar scales as if it didn't, so it matches the others.
    const bar = insets === Enum.ScreenInsets.DeviceSafeInsets ? GuiService.TopbarInset.Max.Y : 0;
    const base = uiScale(new Vector2(size.X, size.Y - bar)) * (uiPrefs.tv ? TV_SCALE : 1);
    // The player's size choice (UI audit A25), but never so big the widest menu no longer fits.
    const roomy = menuFit(size.X, size.Y - bar);
    const k = math.max(uiPrefs.tv ? math.max(math.min(base, roomy), base / TV_SCALE) : base, math.min(base * uiPrefs.size, roomy), minScale, phone ? phoneFit(size.X, size.Y, phone) : 0);
    scale.Scale = k;
    canvas.Size = UDim2.fromOffset(size.X / k, size.Y / k);
  };
  fit();
  fits.push(fit);
  gui.GetPropertyChangedSignal('AbsoluteSize').Connect(fit);
  gui.Destroying.Connect(() => {
    const i = fits.indexOf(fit);
    if (i >= 0) fits.remove(i);
  });
  return canvas;
}

/** The ScreenGui a canvas from screen() sits in. */
export function guiOf(canvas: Frame): ScreenGui {
  return canvas.Parent as ScreenGui;
}

/** A phone (touch, no keyboard), or a desktop pretending to be one for testing (Workspace DevPhone). */
export function isPhone(): boolean {
  if (game.GetService('RunService').IsStudio() && game.Workspace.GetAttribute('DevPhone') === true) return true;
  const uis = game.GetService('UserInputService');
  return uis.TouchEnabled && !uis.KeyboardEnabled;
}

let phoneSize: boolean | undefined;
/** A phone rather than a tablet: menus use their phone layouts. Settled once, when the first one is built. */
export function phoneMenus(): boolean {
  if (phoneSize === undefined) {
    const size = () => game.Workspace.CurrentCamera?.ViewportSize ?? Vector2.zero;
    // The very first frames can report a screen of nothing.
    for (let i = 0; i < 60 && size().Y < 10; i++) task.wait();
    phoneSize = phoneSized(size().X, size().Y, isPhone());
  }
  return phoneSize;
}

/** The smallest words on a phone menu, in design pixels: 11 or more on the real screen. */
const PHONE_MIN = 14;
/** Nothing on a phone menu is written smaller than that. */
function readable(d: Instance): void {
  if (d.IsA('TextLabel') || d.IsA('TextButton') || d.IsA('TextBox')) {
    if (!d.TextScaled && d.TextSize < PHONE_MIN) d.TextSize = PHONE_MIN;
  } else if (d.IsA('UITextSizeConstraint') && d.MaxTextSize < PHONE_MIN) d.MaxTextSize = PHONE_MIN;
}

/** UI scale for a screen size (shared/uifit.ts). */
export function uiScale(size: Vector2): number {
  return fitScale(size.X, size.Y, isPhone());
}
