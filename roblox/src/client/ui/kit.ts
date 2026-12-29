import { GuiService, UserInputService } from '@rbxts/services';
import { PHONE_ROOM } from 'shared/uifit';
import { play } from '../sound';
import {
  C, DISPLAY, LAYER, MOTION, RADIUS, TYPE, body, button, corner, make, plate, popIn, screen, setDisabled, setSelected,
  stroke, title, tween,
} from './style';

/**
 * The shared interface parts (UI audit phase 3): tab bars, the close button, switches and
 * sliders, progress bars, the dimmed backdrop behind a menu, "are you sure?" questions,
 * tooltips, toasts, empty states, scroll areas, busy buttons, key caps, count badges and
 * countdowns. Screens build from these so every one gets the same looks and states.
 */

// ---------------------------------------------------------------- tabs

export interface TabBar<K extends string> {
  readonly buttons: Map<K, TextButton>;
  select: (key: K) => void;
}

/**
 * A row of tabs (UI audit B1): quiet buttons with the picked one in gold. `items` are laid out
 * left to right from `at`, each its own width; `onPick` runs when the player picks one.
 */
export function tabBar<K extends string>(
  parent: Instance, at: UDim2, items: readonly { key: K; label: string; width: number }[], height: number,
  onPick: (key: K) => void, gap = 6, textSize?: number,
): TabBar<K> {
  const buttons = new Map<K, TextButton>();
  let x = 0;
  for (const it of items) {
    const b = button(parent, { Text: it.label, Position: at.add(UDim2.fromOffset(x, 0)), Size: UDim2.fromOffset(it.width, height) }, C.secondary);
    if (textSize !== undefined) make('UITextSizeConstraint', { MaxTextSize: textSize }, b);
    b.Activated.Connect(() => onPick(it.key));
    b.SetAttribute('Sound', 'tab');
    buttons.set(it.key, b);
    x += it.width + gap;
  }
  return {
    buttons,
    select: (key) => {
      for (const [k, b] of buttons) setSelected(b, k === key);
    },
  };
}

// ---------------------------------------------------------------- close

/**
 * The one way out of every menu (UI audit B2, A29): a round dark button with a gold rim and a
 * drawn cross, top right.
 */
export function closeButton(parent: Instance, props: Partial<WritableInstanceProperties<TextButton>>, onClose: () => void): TextButton {
  const b = button(parent, { Text: '', Size: UDim2.fromOffset(40, 40), AnchorPoint: new Vector2(1, 0), ...props }, C.secondary);
  (b.FindFirstChildOfClass('UICorner') as UICorner).CornerRadius = new UDim(1, 0);
  (b.FindFirstChild('Hover') as Frame).FindFirstChildOfClass('UICorner')!.CornerRadius = new UDim(1, 0);
  for (const r of [45, -45])
    make('Frame', {
      Name: 'Cross', BackgroundColor3: C.light, BorderSizePixel: 0, AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.5),
      Size: new UDim2(0, 18, 0, 3), Rotation: r, ZIndex: b.ZIndex + 2,
    }, b);
  b.Name = 'Close';
  b.Activated.Connect(onClose);
  return b;
}

// ---------------------------------------------------------------- switches and sliders

export interface Switch {
  readonly frame: TextButton;
  set: (on: boolean) => void;
}

/** An on/off switch (UI audit B3): a pill with a knob that slides, gold when on. */
export function toggleSwitch(parent: Instance, props: Partial<WritableInstanceProperties<TextButton>>, on: boolean, onChange: (on: boolean) => void): Switch {
  const b = make('TextButton', {
    Text: '', AutoButtonColor: false, BackgroundColor3: C.secondary, BorderSizePixel: 0, Size: UDim2.fromOffset(64, 32), ...props,
  }, parent);
  corner(b, 16);
  const rim = stroke(b, C.hay, 1.5, 0.5);
  rim.ApplyStrokeMode = Enum.ApplyStrokeMode.Border;
  const knob = make('Frame', { BackgroundColor3: C.light, BorderSizePixel: 0, AnchorPoint: new Vector2(0, 0.5), Size: UDim2.fromOffset(24, 24), ZIndex: b.ZIndex + 1 }, b);
  corner(knob, 12);
  const word = body(b, { Text: '', Size: UDim2.fromOffset(28, 16), AnchorPoint: new Vector2(0, 0.5), TextScaled: false, TextSize: TYPE.min, ZIndex: b.ZIndex + 1 });
  let state = on;
  const show = (animate: boolean) => {
    const info = animate ? MOTION.QUICK : new TweenInfo(0);
    tween(knob, info, { Position: state ? new UDim2(1, -28, 0.5, 0) : new UDim2(0, 4, 0.5, 0) });
    tween(b, info, { BackgroundColor3: state ? C.hay : C.secondary });
    word.Text = state ? 'ON' : 'OFF';
    word.TextColor3 = state ? C.dark : C.muted;
    word.Position = state ? new UDim2(0, 6, 0.5, 0) : new UDim2(1, -32, 0.5, 0);
    knob.BackgroundColor3 = state ? C.dark : C.light;
  };
  show(false);
  b.Activated.Connect(() => {
    state = !state;
    show(true);
    onChange(state);
  });
  return { frame: b, set: (v) => { state = v; show(true); } };
}

export interface Slider {
  readonly frame: Frame;
  set: (value: number) => void;
}

/**
 * A slider (UI audit B3) for a value from `min` to `max` in steps of `step`: drag the knob, click
 * the track, or with a controller press left and right while it is picked. `label` writes the
 * value beside it.
 */
export function slider(
  parent: Instance, props: Partial<WritableInstanceProperties<Frame>>, min: number, max: number, step: number, value: number,
  label: (v: number) => string, onChange: (v: number) => void,
): Slider {
  const f = make('Frame', { BackgroundTransparency: 1, Size: UDim2.fromOffset(240, 32), ...props }, parent);
  const w = f.Size.X.Offset - 64;
  const track = make('TextButton', {
    Text: '', AutoButtonColor: false, BackgroundColor3: new Color3(1, 1, 1), BackgroundTransparency: 0.86, BorderSizePixel: 0,
    AnchorPoint: new Vector2(0, 0.5), Position: new UDim2(0, 10, 0.5, 0), Size: UDim2.fromOffset(w - 20, 8), SelectionImageObject: undefined,
  }, f);
  corner(track, 4);
  const fill = make('Frame', { BackgroundColor3: C.hay, BorderSizePixel: 0, Size: UDim2.fromScale(0, 1) }, track);
  corner(fill, 4);
  const knob = make('Frame', { BackgroundColor3: C.light, BorderSizePixel: 0, AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0, 0.5), Size: UDim2.fromOffset(22, 22), ZIndex: track.ZIndex + 1 }, track);
  corner(knob, 11);
  stroke(knob, C.hayDark, 2, 0);
  const shown = title(f, { Text: '', AnchorPoint: new Vector2(1, 0.5), Position: new UDim2(1, 0, 0.5, 0), Size: UDim2.fromOffset(60, 24), TextXAlignment: Enum.TextXAlignment.Right });
  let v = value;
  const draw = () => {
    const k = (v - min) / math.max(max - min, 1e-6);
    fill.Size = UDim2.fromScale(k, 1);
    knob.Position = UDim2.fromScale(k, 0.5);
    shown.Text = label(v);
  };
  const setTo = (nv: number, tell: boolean) => {
    nv = math.clamp(math.round((nv - min) / step) * step + min, min, max);
    if (nv === v) return;
    v = nv;
    draw();
    if (tell) onChange(v);
  };
  draw();
  let dragging = false;
  const at = (x: number) => setTo(min + ((x - track.AbsolutePosition.X) / math.max(track.AbsoluteSize.X, 1)) * (max - min), true);
  track.InputBegan.Connect((input) => {
    const t = input.UserInputType;
    if (t === Enum.UserInputType.MouseButton1 || t === Enum.UserInputType.Touch) {
      dragging = true;
      at(input.Position.X);
    }
  });
  // They go when the slider does: Settings draws new ones each time it opens (launch audit).
  const links = [
  UserInputService.InputChanged.Connect((input) => {
    if (!dragging) return;
    const t = input.UserInputType;
    if (t === Enum.UserInputType.MouseMovement || t === Enum.UserInputType.Touch) at(input.Position.X);
  }),
  UserInputService.InputEnded.Connect((input) => {
    const t = input.UserInputType;
    if (t === Enum.UserInputType.MouseButton1 || t === Enum.UserInputType.Touch) dragging = false;
  }),
  // A controller, or the arrow keys: left and right step it while it's picked.
  UserInputService.InputBegan.Connect((input) => {
    if (GuiService.SelectedObject !== track) return;
    const k = input.KeyCode;
    if (k === Enum.KeyCode.DPadLeft || k === Enum.KeyCode.Left) setTo(v - step, true);
    else if (k === Enum.KeyCode.DPadRight || k === Enum.KeyCode.Right) setTo(v + step, true);
  }),
  ];
  f.Destroying.Connect(() => links.forEach((c) => c.Disconnect()));
  // Left and right change it rather than moving on to something else.
  track.NextSelectionLeft = track;
  track.NextSelectionRight = track;
  return { frame: f, set: (nv) => { v = nv; draw(); } };
}

// ---------------------------------------------------------------- bars

export interface Bar {
  readonly frame: Frame;
  readonly fill: Frame;
  set: (share: number, animate?: boolean) => void;
}

/**
 * A progress bar (UI audit B4, B5): a light track you can see even when empty, a fill in
 * `color`, and the same rounded ends everywhere.
 */
export function bar(parent: Instance, props: Partial<WritableInstanceProperties<Frame>>, color = C.hay, share = 0): Bar {
  const f = make('Frame', { BackgroundColor3: new Color3(1, 1, 1), BackgroundTransparency: 0.86, BorderSizePixel: 0, Size: UDim2.fromOffset(200, 12), ...props }, parent);
  corner(f, RADIUS.round);
  stroke(f, C.dark, 1, 0.5);
  const fill = make('Frame', { Name: 'Fill', BackgroundColor3: color, BorderSizePixel: 0, Size: UDim2.fromScale(math.clamp(share, 0, 1), 1), ZIndex: f.ZIndex }, f);
  corner(fill, RADIUS.round);
  return {
    frame: f,
    fill,
    set: (s, animate) => {
      const goal = UDim2.fromScale(math.clamp(s, 0, 1), 1);
      if (animate) tween(fill, MOTION.SLIDE, { Size: goal });
      else fill.Size = goal;
    },
  };
}

// ---------------------------------------------------------------- backdrop

/**
 * Dim everything around a menu panel and stop clicks reaching the screens behind it (UI audit
 * B8). The dimming stops at the panel's edge, so a see-through panel (the Locker's try-on
 * window) stays bright inside. Shown and hidden with the panel.
 */
export function backdrop(panel: GuiObject): void {
  // Four sheets round the panel. One very thick outline did this before, but phones cut it short and
  // left a hard edge across the menu behind (launch audit).
  const ring = make('Frame', { Name: 'Backdrop', BackgroundTransparency: 1, Size: UDim2.fromScale(1, 1), ZIndex: 0 }, panel);
  const sheet = (x: UDim, y: UDim, w: UDim, h: UDim) =>
    make('Frame', { BackgroundColor3: new Color3(0, 0, 0), BackgroundTransparency: 0.5, BorderSizePixel: 0, Position: new UDim2(x, y), Size: new UDim2(w, h), ZIndex: 0 }, ring);
  const far = new UDim(0, 3000);
  const back = new UDim(0, -3000);
  const none = new UDim(0, 0);
  const all = new UDim(1, 6000);
  const own = new UDim(1, 0);
  sheet(back, back, all, far);
  sheet(back, own, all, far);
  sheet(back, none, far, own);
  sheet(own, none, far, own);
  // The rounded corners, which the sheets leave bare: a thin outline reads as the panel's own shadow.
  const edge = make('Frame', { BackgroundTransparency: 1, Size: UDim2.fromScale(1, 1), ZIndex: 0 }, ring);
  corner(edge, RADIUS.large);
  make('UIStroke', { Color: new Color3(0, 0, 0), Thickness: 7, Transparency: 0.5, ApplyStrokeMode: Enum.ApplyStrokeMode.Border }, edge);
  // Solid, so the words of the menu behind don't show through it.
  panel.BackgroundTransparency = math.min(panel.BackgroundTransparency, 0.02);
  // Catches clicks outside the panel (and under it), so the lobby behind can't be pressed.
  make('Frame', { Name: 'Blocker', BackgroundTransparency: 1, Active: true, Position: UDim2.fromScale(-3, -3), Size: UDim2.fromScale(7, 7), ZIndex: 0 }, panel);
}

// ---------------------------------------------------------------- confirm

let confirmCanvas: Frame | undefined;
/** A question is up: the same press of Escape or B that answers it mustn't also close the menu behind. */
export const confirmStatus = { open: false };

/**
 * Ask "are you sure?" before something that can't be undone (UI audit B9). `yes` names the
 * action on the red button; CANCEL, Escape or B backs out.
 */
export function confirm(question: string, detail: string, yes: string, onYes: () => void): void {
  // A holder inside the canvas, so clearing it keeps the canvas's own scale.
  confirmCanvas ??= make('Frame', { Name: 'Ask', BackgroundTransparency: 1, Size: UDim2.fromScale(1, 1) }, screen('Confirm', LAYER.confirm, false, 0, undefined, PHONE_ROOM));
  const canvas = confirmCanvas;
  canvas.ClearAllChildren();
  confirmStatus.open = true;
  make('Frame', { BackgroundColor3: new Color3(0, 0, 0), BackgroundTransparency: 0.45, Active: true, Position: UDim2.fromScale(-1, -1), Size: UDim2.fromScale(3, 3) }, canvas);
  const p = plate(canvas, { AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.5), Size: UDim2.fromOffset(480, 210), ZIndex: 2 }, C.bad);
  title(p, { Text: question, Position: UDim2.fromOffset(28, 18), Size: new UDim2(1, -48, 0, 34), TextXAlignment: Enum.TextXAlignment.Left, TextColor3: C.hay, ZIndex: 3 });
  body(p, { Text: detail, Position: UDim2.fromOffset(28, 60), Size: new UDim2(1, -48, 0, 60), TextScaled: false, TextSize: TYPE.body, TextXAlignment: Enum.TextXAlignment.Left, TextYAlignment: Enum.TextYAlignment.Top, ZIndex: 3 });
  const done = () => {
    canvas.ClearAllChildren();
    conn.Disconnect();
    task.defer(() => (confirmStatus.open = false));
  };
  const no = button(p, { Text: 'CANCEL', AnchorPoint: new Vector2(1, 1), Position: new UDim2(1, -200, 1, -20), Size: UDim2.fromOffset(140, 44), ZIndex: 3 }, C.secondary);
  const ok = button(p, { Text: yes, AnchorPoint: new Vector2(1, 1), Position: new UDim2(1, -20, 1, -20), Size: UDim2.fromOffset(170, 44), TextColor3: C.light, ZIndex: 3 }, C.bad);
  no.Activated.Connect(done);
  ok.Activated.Connect(() => {
    done();
    onYes();
  });
  const conn = UserInputService.InputBegan.Connect((input) => {
    if (input.KeyCode === Enum.KeyCode.Escape || input.KeyCode === Enum.KeyCode.ButtonB) done();
  });
  popIn(p);
  // A controller starts on CANCEL, the safe choice.
  no.SetAttribute('PadFirst', true);
  if (UserInputService.GamepadEnabled || GuiService.SelectedObject !== undefined) GuiService.SelectedObject = no;
}

// ---------------------------------------------------------------- tooltips

/** Seconds a finger rests on something before its note shows. */
const LONG_PRESS = 0.45;
let tipCanvas: Frame | undefined;
let tipFrame: Frame | undefined;
let tipLabel: TextLabel | undefined;
let tipOwner: GuiObject | undefined;

export function canvasScale(canvas: Frame): number {
  return (canvas.FindFirstChild('Fit') as UIScale | undefined)?.Scale ?? 1;
}

/**
 * A tooltip (UI audit B10): a small dark note above `target` when the mouse rests on it or a
 * controller picks it. `text` may change, so it is asked each time.
 */
export function tooltip(target: GuiObject, text: string | (() => string)): void {
  const show = () => {
    const say = typeIs(text, 'string') ? text : text();
    if (say === '') return;
    if (!tipCanvas) {
      tipCanvas = screen('Tooltip', LAYER.tooltip, false, 0, undefined, PHONE_ROOM);
      tipFrame = plate(tipCanvas, { AnchorPoint: new Vector2(0.5, 1), Size: UDim2.fromOffset(0, 0), AutomaticSize: Enum.AutomaticSize.XY, Visible: false }, undefined);
      make('UIPadding', { PaddingLeft: new UDim(0, 12), PaddingRight: new UDim(0, 12), PaddingTop: new UDim(0, 8), PaddingBottom: new UDim(0, 8) }, tipFrame);
      tipLabel = body(tipFrame, { Text: '', TextScaled: false, TextSize: TYPE.body, AutomaticSize: Enum.AutomaticSize.XY, Size: UDim2.fromOffset(0, 0), TextWrapped: false, ZIndex: 3 });
      make('UISizeConstraint', { MaxSize: new Vector2(320, 200) }, tipLabel);
    }
    tipOwner = target;
    const k = canvasScale(tipCanvas);
    const top = target.AbsolutePosition.add(new Vector2(target.AbsoluteSize.X / 2, 0)).sub(tipCanvas.AbsolutePosition).div(k);
    tipLabel!.Text = say;
    tipFrame!.Position = UDim2.fromOffset(math.clamp(top.X, 170, tipCanvas.AbsoluteSize.X / k - 170), math.max(top.Y - 6, 40));
    tipFrame!.Visible = true;
  };
  const hide = () => {
    if (tipOwner === target && tipFrame) tipFrame.Visible = false;
  };
  let token = 0;
  const later = () => {
    const mine = ++token;
    task.delay(0.35, () => mine === token && target.Visible && show());
  };
  // Things that aren't buttons can be picked with a controller too, unless they sit inside one.
  if (!target.IsA('GuiButton'))
    task.defer(() => {
      if (target.FindFirstAncestorWhichIsA('GuiButton') === undefined) target.Selectable = true;
    });
  // A finger's touch also sends MouseEnter; holding covers that.
  target.MouseEnter.Connect(() => UserInputService.GetLastInputType() !== Enum.UserInputType.Touch && later());
  target.SelectionGained.Connect(later);
  target.MouseLeave.Connect(() => { token++; hide(); });
  target.SelectionLost.Connect(() => { token++; hide(); });
  // A finger has no hover: hold it there instead (AAA audit 7.8). A button that has shown its note
  // doesn't also press when the finger lifts.
  target.InputBegan.Connect((input) => {
    if (input.UserInputType !== Enum.UserInputType.Touch) return;
    const mine = ++token;
    let shownByHold = false;
    const was = target.Interactable;
    const ended = input.GetPropertyChangedSignal('UserInputState').Connect(() => {
      if (input.UserInputState !== Enum.UserInputState.End && input.UserInputState !== Enum.UserInputState.Cancel) return;
      ended.Disconnect();
      if (mine === token) token++;
      if (shownByHold) {
        // Long enough to finish reading.
        task.delay(1.2, hide);
        task.defer(() => (target.Interactable = was));
      } else hide();
    });
    task.delay(LONG_PRESS, () => {
      if (mine !== token || !target.Visible || !target.IsDescendantOf(game)) return;
      shownByHold = true;
      if (target.IsA('GuiButton')) target.Interactable = false;
      show();
    });
  });
  // Pressed: it has done its job, and the button may be gone.
  if (target.IsA('GuiButton')) target.Activated.Connect(() => { token++; hide(); });
  target.AncestryChanged.Connect(() => { if (!target.IsDescendantOf(game)) { token++; hide(); } });
}

// ---------------------------------------------------------------- toasts

interface ToastSpec {
  head: string;
  line: string;
  accent: Color3;
  /** Draws a picture into a 48×48 frame on the left. */
  picture?: (frame: Frame) => void;
}

let toastStack: Frame | undefined;
const toastQueue: ToastSpec[] = [];
let toastOrder = 0;
let toastsUp = 0;
const TOASTS_AT_ONCE = 3;

/**
 * Where toasts stack: the top right of `canvas`. Set once by the screen that owns the rewards
 * layer; toasts sent before then wait.
 */
export function toastHome(canvas: Frame): void {
  toastStack = make('Frame', { Name: 'Toasts', BackgroundTransparency: 1, Size: UDim2.fromOffset(360, 400), AnchorPoint: new Vector2(1, 0), Position: new UDim2(1, -16, 0, 120) }, canvas);
  make('UIListLayout', { Padding: new UDim(0, 8), SortOrder: Enum.SortOrder.LayoutOrder, HorizontalAlignment: Enum.HorizontalAlignment.Right }, toastStack);
  nextToast();
}

function nextToast(): void {
  if (!toastStack || toastsUp >= TOASTS_AT_ONCE) return;
  const spec = toastQueue.shift();
  if (!spec) return;
  toastsUp++;
  // Good news and trouble sound different.
  play(spec.accent === C.warn || spec.accent === C.bad ? 'noteBad' : 'noteGood');
  const t = plate(toastStack, { Size: UDim2.fromOffset(340, 64), LayoutOrder: toastOrder++ }, spec.accent);
  const x = spec.picture ? 78 : 22;
  if (spec.picture) {
    const pic = make('Frame', { BackgroundColor3: C.secondary, Size: UDim2.fromOffset(48, 48), Position: UDim2.fromOffset(22, 8) }, t);
    corner(pic, RADIUS.medium);
    spec.picture(pic);
  }
  title(t, { Text: spec.head, TextXAlignment: Enum.TextXAlignment.Left, Size: new UDim2(1, -x - 10, 0, 26), Position: UDim2.fromOffset(x, 6), TextColor3: spec.accent });
  body(t, { Text: spec.line, TextXAlignment: Enum.TextXAlignment.Left, Size: new UDim2(1, -x - 10, 0, 22), Position: UDim2.fromOffset(x, 34), TextColor3: C.muted });
  popIn(t);
  task.delay(MOTION.HOLD * 2, () => {
    tween(t, MOTION.FADE, { BackgroundTransparency: 1 });
    for (const d of t.GetDescendants()) {
      if (d.IsA('TextLabel')) tween(d, MOTION.FADE, { TextTransparency: 1 });
      else if (d.IsA('Frame')) tween(d, MOTION.FADE, { BackgroundTransparency: 1 });
      else if (d.IsA('UIStroke')) tween(d, MOTION.FADE, { Transparency: 1 });
      else if (d.IsA('ImageLabel') || d.IsA('ViewportFrame')) tween(d, MOTION.FADE, { ImageTransparency: 1 });
    }
    task.delay(MOTION.FADE.Time + 0.05, () => {
      t.Destroy();
      toastsUp--;
      nextToast();
    });
  });
}

/**
 * A short note in the corner (UI audit B7): a heading, one line and an optional picture. At most
 * three show at once; more wait their turn, so they never pile over other panels.
 */
export function toast(head: string, line: string, accent = C.hay, picture?: (frame: Frame) => void): void {
  toastQueue.push({ head, line, accent, picture });
  nextToast();
}

// ---------------------------------------------------------------- empty states

/**
 * What an empty list shows (UI audit B29): a heading that says what will be here, and a line on
 * how to get it, centred in `parent`.
 */
export function emptyState(parent: Instance, props: Partial<WritableInstanceProperties<Frame>>, heading: string, line: string): Frame {
  const f = make('Frame', { BackgroundTransparency: 1, Size: UDim2.fromOffset(420, 90), ...props }, parent);
  const ring = make('Frame', { BackgroundColor3: C.hay, BackgroundTransparency: 0.85, BorderSizePixel: 0, AnchorPoint: new Vector2(0.5, 0), Position: UDim2.fromScale(0.5, 0), Size: UDim2.fromOffset(28, 28) }, f);
  corner(ring, RADIUS.round);
  stroke(ring, C.hay, 2, 0.4);
  title(f, { Text: heading, AnchorPoint: new Vector2(0.5, 0), Position: UDim2.fromOffset(f.Size.X.Offset / 2, 34), Size: new UDim2(1, 0, 0, 24), TextColor3: C.hay });
  body(f, { Text: line, AnchorPoint: new Vector2(0.5, 0), Position: UDim2.fromOffset(f.Size.X.Offset / 2, 62), Size: new UDim2(1, 0, 0, 20), TextScaled: false, TextSize: TYPE.small, TextColor3: C.muted });
  return f;
}

// ---------------------------------------------------------------- scroll areas

/**
 * Make a scroll area look and behave like the rest (UI audit B20): a slim gold bar, and soft
 * fades at the top and bottom while there is more to see that way.
 */
export function scrollArea(sf: ScrollingFrame, fadeColor = C.panelBottom, moreHint = false): void {
  sf.ScrollBarThickness = 6;
  sf.ScrollBarImageColor3 = C.hay;
  sf.ScrollBarImageTransparency = 0.25;
  sf.ScrollingDirection = Enum.ScrollingDirection.Y;
  const parent = sf.Parent;
  if (!parent) return;
  const fade = (top: boolean) => {
    const f = make('Frame', {
      Name: top ? 'FadeTop' : 'FadeBottom', BackgroundColor3: fadeColor, BorderSizePixel: 0, Active: false,
      AnchorPoint: new Vector2(0, top ? 0 : 1), Size: new UDim2(sf.Size.X.Scale, sf.Size.X.Offset - 10, 0, 28), ZIndex: sf.ZIndex + 5, Visible: false,
    }, parent);
    make('UIGradient', { Rotation: top ? 90 : -90, Transparency: new NumberSequence(0, 1) }, f);
    return f;
  };
  const top = fade(true);
  const bottom = fade(false);
  // A "MORE BELOW" pill on the fade, for lists whose last row might pass for the end (UI audit C57).
  let more: Frame | undefined;
  if (moreHint) {
    more = make('Frame', { Name: 'More', BackgroundColor3: C.pill, BorderSizePixel: 0, AnchorPoint: new Vector2(0.5, 1), Size: UDim2.fromOffset(0, 24), AutomaticSize: Enum.AutomaticSize.X, ZIndex: sf.ZIndex + 6, Visible: false }, parent);
    corner(more, RADIUS.round);
    stroke(more, C.hay, 1.5, 0.3);
    make('UIPadding', { PaddingLeft: new UDim(0, 12), PaddingRight: new UDim(0, 12) }, more);
    title(more, { Text: 'MORE BELOW', AutomaticSize: Enum.AutomaticSize.X, Size: UDim2.fromOffset(0, 24), TextScaled: false, TextSize: TYPE.small, TextColor3: C.hay, ZIndex: sf.ZIndex + 7 });
  }
  const place = () => {
    top.Position = new UDim2(sf.Position.X.Scale, sf.Position.X.Offset, sf.Position.Y.Scale, sf.Position.Y.Offset);
    bottom.Position = new UDim2(sf.Position.X.Scale, sf.Position.X.Offset, sf.Position.Y.Scale + sf.Size.Y.Scale, sf.Position.Y.Offset + sf.Size.Y.Offset);
    const room = sf.AbsoluteCanvasSize.Y - sf.AbsoluteWindowSize.Y;
    top.Visible = sf.Visible && room > 2 && sf.CanvasPosition.Y > 2;
    bottom.Visible = sf.Visible && room > 2 && sf.CanvasPosition.Y < room - 2;
    if (more) {
      more.Position = new UDim2(sf.Position.X.Scale + sf.Size.X.Scale / 2, sf.Position.X.Offset + sf.Size.X.Offset / 2, sf.Position.Y.Scale + sf.Size.Y.Scale, sf.Position.Y.Offset + sf.Size.Y.Offset - 4);
      more.Visible = bottom.Visible && sf.CanvasPosition.Y < 8;
    }
  };
  place();
  sf.GetPropertyChangedSignal('CanvasPosition').Connect(place);
  sf.GetPropertyChangedSignal('AbsoluteCanvasSize').Connect(place);
  sf.GetPropertyChangedSignal('AbsoluteWindowSize').Connect(place);
  sf.GetPropertyChangedSignal('Visible').Connect(place);
  sf.Destroying.Connect(() => {
    top.Destroy();
    bottom.Destroy();
    more?.Destroy();
  });
}

/** Keep a list's scroll place across a rebuild (UI audit B21): call before clearing, then `restore` after. */
export function keepScroll(sf: ScrollingFrame | undefined): (next: ScrollingFrame) => void {
  const y = sf?.CanvasPosition.Y ?? 0;
  return (fresh) => {
    if (y <= 0) return;
    // The canvas grows a frame later, once its contents are laid out.
    task.defer(() => (fresh.CanvasPosition = new Vector2(0, y)));
  };
}

// ---------------------------------------------------------------- busy

/**
 * Show a button is waiting on the server (UI audit B28): its word swaps to "…" with a soft
 * pulse and it can't be pressed again. Call with false to put it back.
 */
export function setBusy(b: TextButton, on: boolean): void {
  if (on) {
    if (b.GetAttribute('Word') === undefined) b.SetAttribute('Word', b.Text);
    b.Text = '•  •  •';
    setDisabled(b, true);
    task.spawn(() => {
      while (b.Parent && b.GetAttribute('Word') !== undefined) {
        tween(b, new TweenInfo(0.45, Enum.EasingStyle.Sine, Enum.EasingDirection.InOut, 0, true), { TextTransparency: 0.6 });
        task.wait(0.9);
      }
    });
  } else {
    const w = b.GetAttribute('Word');
    if (typeIs(w, 'string')) b.Text = w;
    b.SetAttribute('Word', undefined);
    b.TextTransparency = 0;
    setDisabled(b, false);
  }
}

// ---------------------------------------------------------------- key caps, badges, countdowns

/** A key or button drawn as a key cap (UI audit B31): a light rounded square with the key's name. */
export function keyCap(parent: Instance, props: Partial<WritableInstanceProperties<Frame>>, label: string): Frame {
  const w = math.max(30, 14 + label.size() * 10);
  const f = make('Frame', { BackgroundColor3: C.light, BorderSizePixel: 0, Size: UDim2.fromOffset(w, 30), ...props }, parent);
  corner(f, RADIUS.small);
  make('Frame', { BackgroundColor3: C.creamDark, BorderSizePixel: 0, AnchorPoint: new Vector2(0, 1), Position: UDim2.fromScale(0, 1), Size: new UDim2(1, 0, 0, 5), ZIndex: f.ZIndex }, f);
  stroke(f, C.dark, 1.5, 0.3);
  title(f, { Text: label, Font: DISPLAY, Size: new UDim2(1, -6, 1, -10), Position: UDim2.fromOffset(3, 3), TextColor3: C.dark, TextStrokeTransparency: 1, ZIndex: f.ZIndex + 2 });
  return f;
}

/**
 * A count on a button's corner (UI audit B19): a gold circle that sits outside the lettering.
 * Returns its label; set the text to "" to hide it.
 */
export function badge(parent: GuiObject, text: string): TextLabel {
  // Buttons pad their content (8 px each side), so their corner sits further out.
  const padded = parent.FindFirstChildOfClass('UIPadding') !== undefined;
  const dot = make('Frame', {
    Name: 'Badge', BackgroundColor3: C.hay, Size: UDim2.fromOffset(26, 26), AnchorPoint: new Vector2(0.5, 0.5),
    Position: padded ? new UDim2(1, 14, 0, -8) : new UDim2(1, -4, 0, 4), ZIndex: parent.ZIndex + 8,
  }, parent);
  corner(dot, 13);
  stroke(dot, C.dark, 2, 0.2);
  const label = title(dot, { Text: text, Size: UDim2.fromScale(0.78, 0.78), AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.5), TextColor3: C.dark, TextStrokeTransparency: 1, ZIndex: parent.ZIndex + 9 });
  const vis = () => (dot.Visible = label.Text !== '');
  vis();
  label.GetPropertyChangedSignal('Text').Connect(vis);
  return label;
}

export interface Countdown {
  readonly label: TextLabel;
  /** Show this number (0 or less shows `go`, an empty string hides it). */
  set: (n: number) => void;
}

/**
 * A countdown number (UI audit B32): big gold digits that pop and tick on each new second, and a
 * word (GO!) at the end.
 */
export function countdown(parent: Instance, props: Partial<WritableInstanceProperties<TextLabel>>, go = 'GO!'): Countdown {
  const label = title(parent, { Text: '', TextColor3: C.hay, Size: UDim2.fromOffset(160, 110), ...props });
  let last = -1;
  return {
    label,
    set: (n) => {
      const whole = math.max(math.ceil(n), 0);
      if (whole === last) return;
      last = whole;
      label.Text = whole > 0 ? `${whole}` : go;
      popIn(label);
      play(whole > 0 ? 'countTick' : 'go');
    },
  };
}
