import { GuiService, RunService, UserInputService } from '@rbxts/services';
import type { BindAction } from 'shared/settings';
import { WHEEL_MAX, wheelSpot } from 'shared/social';
import { actionDown, inputKind, keyLabel } from '../binds';
import { play } from '../sound';
import { wheelStatus } from './menus';
import { C, LAYER, MOTION, TYPE, body, button, corner, make, popIn, screen, stroke, title, tween } from './style';

/**
 * The wheel (AAA audit 7.13 and 7.17): hold its key, point, let go. One wheel serves quick chat
 * and emotes. A quick press leaves it up, to choose with a click or a tap instead; a controller
 * points with the right stick. The ping key flips between the two while it is open.
 */
export interface WheelItem {
  label: string;
  /** Draws a picture into a square frame of `size`; without one the place shows only words. */
  picture?: (parent: Frame, size: number) => void;
  go: () => void;
}
export interface WheelPage {
  name: string;
  action: BindAction;
  items: () => WheelItem[];
}

const RADIUS = 234;
const RING = 164;
/** A press shorter than this, with nothing pointed at, leaves the wheel up. */
const QUICK = 0.3;

const pages: WheelPage[] = [];
let page = 0;
let root: Frame | undefined;
let face: Frame | undefined;
let nameLabel: TextLabel | undefined;
let hintLabel: TextLabel | undefined;
let flipButton: TextButton | undefined;
let items: WheelItem[] = [];
let cells: { cell: Frame; edge: UIStroke; text: TextLabel }[] = [];
let picked: number | undefined;
let openedAt = 0;
/** Held open by its key; false once it has been let go of quickly. */
let holding = false;
let mouseFrom = Vector2.zero;
let moved = false;

export function addWheelPage(p: WheelPage): void {
  pages.push(p);
}

function choose(i: number | undefined): void {
  if (i === picked) return;
  picked = i;
  cells.forEach((c, k) => {
    const on = k === i;
    tween(c.cell, MOTION.QUICK, { BackgroundColor3: on ? C.hay : C.pill, BackgroundTransparency: on ? 0 : 0.1 });
    c.edge.Color = on ? C.light : C.cream;
    c.edge.Transparency = on ? 0 : 0.7;
    c.text.TextColor3 = on ? C.dark : C.light;
  });
  if (nameLabel) nameLabel.Text = i !== undefined ? items[i].label.upper() : pages[page].name;
  if (i !== undefined) play('hover');
}

function fill(): void {
  if (!face) return;
  items = pages[page].items().filter((_, i) => i < WHEEL_MAX);
  face.ClearAllChildren();
  cells = [];
  picked = undefined;
  const n = items.size();
  items.forEach((it, i) => {
    const a = (i / n) * math.pi * 2;
    const tall = it.picture ? 92 : 42;
    const cell = make('Frame', {
      BackgroundColor3: C.pill, BackgroundTransparency: 0.1, BorderSizePixel: 0, AnchorPoint: new Vector2(0.5, 0.5),
      Position: new UDim2(0.5, math.sin(a) * RING, 0.5, -math.cos(a) * RING), Size: UDim2.fromOffset(it.picture ? 92 : 132, tall),
    }, face);
    corner(cell, 14);
    const edge = stroke(cell, C.cream, 2, 0.7);
    if (it.picture) {
      const pic = make('Frame', { BackgroundTransparency: 1, AnchorPoint: new Vector2(0.5, 0), Position: new UDim2(0.5, 0, 0, 6), Size: UDim2.fromOffset(56, 56) }, cell);
      it.picture(pic, 56);
    }
    const text = title(cell, {
      Text: it.label, TextScaled: false, TextSize: it.picture ? TYPE.small : 17, TextWrapped: true, TextColor3: C.light, TextStrokeTransparency: 1,
      AnchorPoint: new Vector2(0.5, 1), Position: new UDim2(0.5, 0, 1, it.picture ? -4 : 0), Size: new UDim2(1, -8, 0, it.picture ? 26 : tall),
    });
    cells.push({ cell, edge, text });
  });
  if (nameLabel) nameLabel.Text = pages[page].name;
  const other = pages[(page + 1) % pages.size()];
  if (flipButton) {
    flipButton.Text = other.name;
    flipButton.Visible = pages.size() > 1;
  }
  if (hintLabel) {
    const kind = inputKind();
    hintLabel.Text = kind === 'touch' ? 'Tap one' : kind === 'pad' ? `Right stick, then let go\n${keyLabel('ping')} for ${other.name.lower()}` : `Point and let go\n${keyLabel('ping')} for ${other.name.lower()}`;
  }
}

export function closeWheel(use = false): void {
  if (!wheelStatus.open) return;
  const it = use && picked !== undefined ? items[picked] : undefined;
  wheelStatus.open = false;
  if (root) root.Visible = false;
  if (it) {
    play('click');
    it.go();
  }
}

/** The other page of the wheel. */
export function flipWheel(): void {
  if (!wheelStatus.open) return;
  page = (page + 1) % pages.size();
  moved = false;
  mouseFrom = UserInputService.GetMouseLocation();
  fill();
  play('swap');
}

/** Open a page by name; `held` when its key is down and letting go should choose. */
export function openWheel(name: string, held: boolean): void {
  const i = pages.findIndex((p) => p.name === name);
  if (i < 0 || !root) return;
  if (wheelStatus.open) {
    if (i === page) return closeWheel();
    return flipWheel();
  }
  page = i;
  wheelStatus.open = true;
  holding = held;
  openedAt = os.clock();
  moved = false;
  mouseFrom = UserInputService.GetMouseLocation();
  root.Visible = true;
  fill();
  if (face) popIn(face);
}

export function startWheel(): void {
  const canvas = screen('Wheel', LAYER.settings);
  root = make('Frame', { BackgroundTransparency: 1, Size: UDim2.fromScale(1, 1), Visible: false }, canvas);
  const disc = make('Frame', { BackgroundColor3: C.panelBottom, BackgroundTransparency: 0.25, BorderSizePixel: 0, AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.5), Size: UDim2.fromOffset(RADIUS * 2, RADIUS * 2) }, root);
  corner(disc, 999);
  stroke(disc, C.hay, 2, 0.4);
  face = make('Frame', { BackgroundTransparency: 1, AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.5), Size: UDim2.fromScale(1, 1) }, disc);
  nameLabel = title(disc, { AnchorPoint: new Vector2(0.5, 0.5), Position: new UDim2(0.5, 0, 0.5, -18), Size: UDim2.fromOffset(150, 26), TextScaled: true, TextColor3: C.hay });
  hintLabel = body(disc, { AnchorPoint: new Vector2(0.5, 0.5), Position: new UDim2(0.5, 0, 0.5, 18), Size: UDim2.fromOffset(150, 36), TextScaled: false, TextSize: TYPE.small, TextColor3: C.cream });
  flipButton = button(root, { Text: '', AnchorPoint: new Vector2(0.5, 0), Position: new UDim2(0.5, 0, 0.5, RADIUS + 14), Size: UDim2.fromOffset(170, 40) }, C.secondary);
  make('UITextSizeConstraint', { MaxTextSize: 18 }, flipButton);
  flipButton.Activated.Connect(flipWheel);

  /** Where the pointer is on the wheel, as shares of its radius. */
  const aimAt = (x: number, y: number) => {
    const r = disc.AbsoluteSize.X / 2;
    const c = disc.AbsolutePosition.add(disc.AbsoluteSize.div(2));
    const dx = (x - c.X) / r;
    const dy = (y - c.Y) / r;
    // Well off the wheel (over the flip button, say) is nothing.
    return math.sqrt(dx * dx + dy * dy) > 1.35 ? undefined : wheelSpot(dx, dy, items.size());
  };
  let stick = Vector2.zero;
  UserInputService.InputChanged.Connect((input) => {
    if (input.KeyCode === Enum.KeyCode.Thumbstick2) stick = new Vector2(input.Position.X, input.Position.Y);
  });
  UserInputService.InputBegan.Connect((input) => {
    if (!wheelStatus.open) return;
    if (input.KeyCode === Enum.KeyCode.Escape || input.KeyCode === Enum.KeyCode.ButtonB) return closeWheel();
    if (input.UserInputType === Enum.UserInputType.MouseButton1 || input.UserInputType === Enum.UserInputType.Touch) {
      const at = aimAt(input.Position.X, input.Position.Y);
      const b = flipButton!;
      const p = input.Position;
      if (p.X >= b.AbsolutePosition.X && p.X <= b.AbsolutePosition.X + b.AbsoluteSize.X && p.Y >= b.AbsolutePosition.Y && p.Y <= b.AbsolutePosition.Y + b.AbsoluteSize.Y) return;
      choose(at);
      closeWheel(true);
    }
  });
  RunService.RenderStepped.Connect(() => {
    if (!wheelStatus.open) return;
    const kind = inputKind();
    if (kind === 'pad') {
      if (stick.Magnitude > 0.5) choose(wheelSpot(stick.X, -stick.Y, items.size()));
    } else if (kind === 'keys') {
      const m = UserInputService.GetMouseLocation();
      // Only once it moves: in the lobby the pointer may already be out on one side.
      if (!moved && m.sub(mouseFrom).Magnitude > 10) moved = true;
      const [inset] = GuiService.GetGuiInset();
      if (moved) choose(aimAt(m.X - inset.X, m.Y - inset.Y));
    }
    if (holding && !pages.some((p) => actionDown(p.action))) {
      holding = false;
      if (picked !== undefined) closeWheel(true);
      else if (os.clock() - openedAt > QUICK) closeWheel();
    }
  });
}
