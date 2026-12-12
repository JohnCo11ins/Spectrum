import { Players, TweenService } from '@rbxts/services';

/**
 * Cluckstorm's UI style guide (plan 9.01, 9.03), as code so every screen follows it.
 *
 * Shapes: three farm things, each with a job.
 * - Wood sign: painted planks with a cream border and nail heads. Anything that names or
 *   frames: panels, the scoreboard, menus, the end-of-round podium.
 * - Ticket: a cream fair ticket with notched ends. Small bits of news: kill feed lines,
 *   banners, awards.
 * - Seed packet: a tall card with a coloured band on top. Things to choose: animals, weapons,
 *   modes and playlists.
 *
 * Type: two fonts. DISPLAY (Fredoka One) for names, numbers and headings, always with a dark
 * outline in the world; BODY (Builder Sans) for sentences, tips and descriptions.
 *
 * Colour: barn red, cream, wood brown and hay gold make the frame; team colours (see
 * teamColor, which follows the colourblind setting) mark sides; GOOD, WARN and BAD are kept for
 * health, ammo and danger and nothing else.
 *
 * Icons (ui/icons.ts): small 3D models in a round badge, lit the same way, so weapons and
 * animals look like the real thing. One badge size per place: 28 in feeds, 44 in the HUD, 96
 * in menus.
 *
 * Motion: one set of timings. Panels slide in from the edge they live on (SLIDE), small things
 * pop with a little overshoot (POP), and anything leaving fades (FADE). Nothing on screen
 * moves for longer than half a second.
 */

export const DISPLAY = Enum.Font.FredokaOne;
export const BODY = Enum.Font.BuilderSansBold;

export const C = {
  barn: Color3.fromRGB(150, 48, 38),
  barnDark: Color3.fromRGB(96, 30, 24),
  wood: Color3.fromRGB(122, 78, 46),
  woodDark: Color3.fromRGB(70, 44, 28),
  cream: Color3.fromRGB(255, 244, 222),
  creamDark: Color3.fromRGB(226, 206, 170),
  ink: Color3.fromRGB(255, 250, 240),
  shadow: Color3.fromRGB(40, 30, 20),
  hay: Color3.fromRGB(255, 214, 90),
  hayDark: Color3.fromRGB(200, 150, 40),
  good: Color3.fromRGB(120, 210, 90),
  warn: Color3.fromRGB(255, 170, 60),
  bad: Color3.fromRGB(235, 80, 60),
  sky: Color3.fromRGB(110, 180, 235),
};

/** Timings (seconds) and easing for every UI movement. */
export const MOTION = {
  SLIDE: new TweenInfo(0.28, Enum.EasingStyle.Quint, Enum.EasingDirection.Out),
  POP: new TweenInfo(0.22, Enum.EasingStyle.Back, Enum.EasingDirection.Out),
  FADE: new TweenInfo(0.2, Enum.EasingStyle.Quad, Enum.EasingDirection.Out),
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

export function teamColor(team: number): Color3 {
  const set = TEAM_SETS[teamSet];
  return team >= 0 && team < 2 ? set[team] : C.hay;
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

export function stroke(parent: Instance, color = C.shadow, thickness = 2, transparency = 0): UIStroke {
  return make('UIStroke', { Color: color, Thickness: thickness, Transparency: transparency, ApplyStrokeMode: Enum.ApplyStrokeMode.Border }, parent);
}

export function pad(parent: Instance, px: number): void {
  make('UIPadding', { PaddingTop: new UDim(0, px), PaddingBottom: new UDim(0, px), PaddingLeft: new UDim(0, px), PaddingRight: new UDim(0, px) }, parent);
}

/** Display text with the world outline. */
export function title(parent: Instance, props: Props<TextLabel>): TextLabel {
  return make('TextLabel', {
    BackgroundTransparency: 1, Font: DISPLAY, TextColor3: C.ink, TextStrokeColor3: C.shadow,
    TextStrokeTransparency: 0.35, TextScaled: true, ...props,
  }, parent);
}

/** Body text for sentences, on a panel (no outline). */
export function body(parent: Instance, props: Props<TextLabel>): TextLabel {
  return make('TextLabel', {
    BackgroundTransparency: 1, Font: BODY, TextColor3: C.shadow, TextScaled: true, TextWrapped: true, ...props,
  }, parent);
}

/** A wood sign: planks, a cream rim and four nail heads. */
export function sign(parent: Instance, props: Props<Frame>, planks = 3): Frame {
  const f = make('Frame', { BackgroundColor3: C.wood, BorderSizePixel: 0, ...props }, parent);
  corner(f, 12);
  stroke(f, C.cream, 3);
  make('UIGradient', {
    Color: new ColorSequence([
      new ColorSequenceKeypoint(0, Color3.fromRGB(150, 98, 60)),
      new ColorSequenceKeypoint(1, Color3.fromRGB(108, 66, 38)),
    ]),
    Rotation: 90,
  }, f);
  for (let i = 1; i < planks; i++)
    make('Frame', {
      Name: 'Seam', BackgroundColor3: C.woodDark, BackgroundTransparency: 0.55, BorderSizePixel: 0,
      Size: new UDim2(1, -16, 0, 2), Position: new UDim2(0, 8, i / planks, -1), ZIndex: f.ZIndex,
    }, f);
  for (const [x, y] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) {
    const n = make('Frame', {
      Name: 'Nail', BackgroundColor3: Color3.fromRGB(205, 190, 165), BorderSizePixel: 0, Size: new UDim2(0, 6, 0, 6),
      AnchorPoint: new Vector2(x, y), Position: new UDim2(x, x === 0 ? 7 : -7, y, y === 0 ? 7 : -7), ZIndex: f.ZIndex + 1,
    }, f);
    corner(n, 3);
  }
  return f;
}

/** A fair ticket: cream with notched round ends and a dashed tear line. */
export function ticket(parent: Instance, props: Props<Frame>, accent = C.barn): Frame {
  const f = make('Frame', { BackgroundColor3: C.cream, BorderSizePixel: 0, ...props }, parent);
  corner(f, 6);
  stroke(f, C.shadow, 1.5, 0.4);
  for (const x of [0, 1]) {
    const notch = make('Frame', {
      Name: 'Notch', BackgroundColor3: C.shadow, BackgroundTransparency: 0.55, BorderSizePixel: 0,
      AnchorPoint: new Vector2(0.5, 0.5), Position: new UDim2(x, 0, 0.5, 0), Size: new UDim2(0, 10, 0, 10), ZIndex: f.ZIndex + 1,
    }, f);
    corner(notch, 5);
  }
  make('Frame', {
    Name: 'Stub', BackgroundColor3: accent, BorderSizePixel: 0, Size: new UDim2(0, 6, 1, -8),
    Position: new UDim2(0, 9, 0, 4), ZIndex: f.ZIndex + 1,
  }, f);
  return f;
}

/** A seed packet: a tall cream card with a coloured band across the top. */
export function packet(parent: Instance, props: Props<TextButton>, band = C.barn): TextButton {
  const b = make('TextButton', {
    BackgroundColor3: C.cream, BorderSizePixel: 0, AutoButtonColor: false, Text: '', ...props,
  }, parent);
  corner(b, 10);
  const s = stroke(b, C.shadow, 3, 0.5);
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
 * A glass panel: dark, see-through, rounded, with a faint cream edge. The menus that sit over
 * the 3D hero stage (lobby, hero picker) use it so the stage shows through.
 */
export function glass(className: 'Frame', parent: Instance, props: Props<Frame>): Frame;
export function glass(className: 'TextButton', parent: Instance, props: Props<TextButton>): TextButton;
export function glass(className: 'Frame' | 'TextButton', parent: Instance, props: Props<Frame> | Props<TextButton>): Frame | TextButton {
  const f = className === 'Frame' ? make('Frame', props as Props<Frame>, parent) : make('TextButton', props as Props<TextButton>, parent);
  f.BackgroundColor3 = (props as Props<Frame>).BackgroundColor3 ?? Color3.fromRGB(28, 18, 12);
  f.BackgroundTransparency = (props as Props<Frame>).BackgroundTransparency ?? 0.25;
  f.BorderSizePixel = 0;
  if (f.IsA('TextButton')) {
    f.Text = '';
    f.AutoButtonColor = false;
  }
  corner(f, 14);
  stroke(f, C.cream, 2, 0.75).Name = 'Edge';
  return f;
}

/** A chunky button in hay gold (or another colour) with the display font. */
export function button(parent: Instance, props: Props<TextButton>, color = C.hay): TextButton {
  const b = make('TextButton', {
    BackgroundColor3: color, AutoButtonColor: true, Font: DISPLAY, TextScaled: true, TextColor3: C.shadow, ...props,
  }, parent);
  corner(b, 12);
  stroke(b, C.shadow, 3, 0.3);
  make('UIPadding', { PaddingTop: new UDim(0.18, 0), PaddingBottom: new UDim(0.18, 0), PaddingLeft: new UDim(0, 8), PaddingRight: new UDim(0, 8) }, b);
  return b;
}

/** Play a tween and return it. */
export function tween<T extends Instance>(inst: T, info: TweenInfo, goal: Partial<ExtractMembers<T, Tweenable>>): Tween {
  const t = TweenService.Create(inst, info, goal as never);
  t.Play();
  return t;
}

/** Pop a thing in: scale from small with a little overshoot. */
export function popIn(inst: GuiObject): void {
  const s = (inst.FindFirstChildOfClass('UIScale') as UIScale | undefined) ?? make('UIScale', {}, inst);
  s.Scale = 0.6;
  tween(s, MOTION.POP, { Scale: 1 });
}

/** Slide a frame in from an edge to where it is placed. */
export function slideIn(inst: GuiObject, from: 'left' | 'right' | 'top' | 'bottom'): void {
  const to = inst.Position;
  const off = from === 'left' ? new UDim2(-0.4, 0, 0, 0) : from === 'right' ? new UDim2(0.4, 0, 0, 0) : from === 'top' ? new UDim2(0, 0, -0.3, 0) : new UDim2(0, 0, 0.3, 0);
  inst.Position = to.add(off);
  tween(inst, MOTION.SLIDE, { Position: to });
}

/**
 * A screen laid out for a 1280×720 design and scaled to the real one, kept inside the device's
 * safe area (notches, rounded corners, the Roblox buttons) unless `edgeToEdge` (plan 9.15).
 * Returns the canvas to build on: positions and sizes in it are design pixels, and scale
 * anchors (0.5, 1 and so on) still mean the middle and edges of the safe screen.
 */
export function screen(name: string, order = 0, edgeToEdge = false, minScale = 0): Frame {
  const player = Players.LocalPlayer;
  const gui = make('ScreenGui', {
    Name: name, ResetOnSpawn: false, IgnoreGuiInset: true, DisplayOrder: order,
    ZIndexBehavior: Enum.ZIndexBehavior.Sibling,
    ScreenInsets: edgeToEdge ? Enum.ScreenInsets.None : Enum.ScreenInsets.CoreUISafeInsets,
  }, player.WaitForChild('PlayerGui'));
  const canvas = make('Frame', {
    Name: 'Canvas', BackgroundTransparency: 1, AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.5),
  }, gui);
  const scale = make('UIScale', { Name: 'Fit' }, canvas);
  const fit = () => {
    const size = gui.AbsoluteSize;
    if (size.X < 1 || size.Y < 1) return;
    // Its canvas then shrinks, so a larger minimum suits only things pinned to the edges.
    const k = math.max(uiScale(size), minScale);
    scale.Scale = k;
    canvas.Size = UDim2.fromOffset(size.X / k, size.Y / k);
  };
  fit();
  gui.GetPropertyChangedSignal('AbsoluteSize').Connect(fit);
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

/**
 * UI scale for a screen size: 1 at 1280×720, smaller on phones, larger on 4K. On phones
 * everything is drawn about a third bigger, so buttons and text stay easy to hit and read
 * (launch phase 3, items 101 and 102), up to the size where the lobby (laid out 640 tall) still fits.
 */
export function uiScale(size: Vector2): number {
  const k = math.clamp(math.min(size.X / 1280, size.Y / 720), 0.5, 3);
  if (!isPhone()) return k;
  return math.max(k, math.min(k * 1.35, size.Y / 640));
}
