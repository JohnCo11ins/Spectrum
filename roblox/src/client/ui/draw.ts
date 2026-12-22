import { corner, make } from './style';

/**
 * Drawn interface icons (UI audit A28, E16, E29): small flat pictures built from frames, so they
 * look the same on every platform. Symbols typed as text (⚙, ★, ✓, ‹ ›, an emoji camera) came out
 * in a different font, or a different picture, depending on the device.
 *
 * Every icon is drawn in a square box measured from 0 to 1, so it scales with whatever holds it.
 * `cut` is the colour used for holes (a camera's lens, a lock's keyhole): the colour behind it.
 */
export type DrawnIcon =
  | 'gear' | 'camera' | 'check' | 'cross' | 'left' | 'right' | 'up' | 'down' | 'lock' | 'star' | 'favourite'
  | 'crosshair' | 'scope' | 'level' | 'more' | 'hand' | 'jet' | 'slide' | 'swap' | 'reload' | 'eye' | 'hero' | 'clock'
  | 'steps' | 'pad' | 'sound' | 'book' | 'access' | 'thumb'
  // The heroes' abilities and jobs (shared/abilities.ts, shared/heroes.ts): the same ids.
  | 'flapDash' | 'mudRush' | 'barnDoor' | 'vanish' | 'quickDraw' | 'sanctuary'
  | 'flanker' | 'allRounder' | 'tank' | 'duelist' | 'healer'
  // What each weapon is for (shared/arsenal.ts): the same ids.
  | 'close' | 'medium' | 'long' | 'support';

type Box = Frame;

/** A straight stroke from (x1, y1) to (x2, y2), rounded at the ends. */
function line(box: Box, x1: number, y1: number, x2: number, y2: number, w: number, color: Color3): Frame {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = math.sqrt(dx * dx + dy * dy) + w;
  const f = make('Frame', {
    BackgroundColor3: color, BorderSizePixel: 0, AnchorPoint: new Vector2(0.5, 0.5),
    Position: UDim2.fromScale((x1 + x2) / 2, (y1 + y2) / 2), Size: UDim2.fromScale(len, w),
    Rotation: math.deg(math.atan2(dy, dx)), ZIndex: box.ZIndex,
  }, box);
  corner(f, 999);
  return f;
}

function disc(box: Box, x: number, y: number, r: number, color: Color3): Frame {
  const f = make('Frame', {
    BackgroundColor3: color, BorderSizePixel: 0, AnchorPoint: new Vector2(0.5, 0.5),
    Position: UDim2.fromScale(x, y), Size: UDim2.fromScale(r * 2, r * 2), ZIndex: box.ZIndex,
  }, box);
  corner(f, 999);
  return f;
}

function rect(box: Box, x: number, y: number, w: number, h: number, color: Color3, round = 0.2, rot = 0): Frame {
  const f = make('Frame', {
    BackgroundColor3: color, BorderSizePixel: 0, AnchorPoint: new Vector2(0.5, 0.5),
    Position: UDim2.fromScale(x, y), Size: UDim2.fromScale(w, h), Rotation: rot, ZIndex: box.ZIndex,
  }, box);
  make('UICorner', { CornerRadius: new UDim(round, 0) }, f);
  return f;
}

/** A ring: a clear circle with a stroke that scales with the box. */
function ring(box: Box, x: number, y: number, r: number, w: number, color: Color3): Frame {
  const f = disc(box, x, y, r, color);
  f.BackgroundTransparency = 1;
  const s = make('UIStroke', { Color: color, ApplyStrokeMode: Enum.ApplyStrokeMode.Border }, f);
  const fit = () => (s.Thickness = math.max(1, box.AbsoluteSize.X * w));
  box.GetPropertyChangedSignal('AbsoluteSize').Connect(fit);
  fit();
  return f;
}

/** Draw `kind` in a new square box of `size` pixels (its position is up to the caller). */
export function drawIcon(parent: Instance, kind: DrawnIcon, size: number, color: Color3, cut = Color3.fromRGB(46, 30, 20)): Frame {
  const box = make('Frame', { Name: 'Icon', BackgroundTransparency: 1, Size: UDim2.fromOffset(size, size), AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.5) }, parent);
  if (parent.IsA('GuiObject')) box.ZIndex = parent.ZIndex + 1;
  make('UIAspectRatioConstraint', {}, box);
  const w = 0.13;
  switch (kind) {
    case 'gear':
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * math.pi * 2;
        rect(box, 0.5 + math.cos(a) * 0.36, 0.5 + math.sin(a) * 0.36, 0.17, 0.17, color, 0.25, math.deg(a));
      }
      disc(box, 0.5, 0.5, 0.33, color);
      disc(box, 0.5, 0.5, 0.13, cut);
      break;
    case 'camera':
      rect(box, 0.5, 0.57, 0.86, 0.56, color, 0.2);
      rect(box, 0.38, 0.27, 0.3, 0.16, color, 0.3);
      disc(box, 0.5, 0.58, 0.18, cut);
      disc(box, 0.5, 0.58, 0.1, color);
      break;
    case 'check':
      line(box, 0.18, 0.52, 0.4, 0.74, w * 1.2, color);
      line(box, 0.4, 0.74, 0.84, 0.26, w * 1.2, color);
      break;
    case 'thumb':
      // A thumbs up: the fist, its cuff, and the thumb leaning back.
      rect(box, 0.6, 0.62, 0.5, 0.46, color, 0.28);
      rect(box, 0.2, 0.64, 0.16, 0.46, color, 0.25);
      line(box, 0.46, 0.44, 0.58, 0.18, 0.2, color);
      for (const y of [0.52, 0.64, 0.76]) rect(box, 0.72, y, 0.2, 0.025, cut, 0.5);
      break;
    case 'cross':
      line(box, 0.24, 0.24, 0.76, 0.76, w, color);
      line(box, 0.76, 0.24, 0.24, 0.76, w, color);
      break;
    case 'left':
      line(box, 0.62, 0.2, 0.34, 0.5, w * 1.2, color);
      line(box, 0.34, 0.5, 0.62, 0.8, w * 1.2, color);
      break;
    case 'right':
      line(box, 0.38, 0.2, 0.66, 0.5, w * 1.2, color);
      line(box, 0.66, 0.5, 0.38, 0.8, w * 1.2, color);
      break;
    case 'up':
      line(box, 0.2, 0.62, 0.5, 0.34, w * 1.2, color);
      line(box, 0.5, 0.34, 0.8, 0.62, w * 1.2, color);
      break;
    case 'down':
      line(box, 0.2, 0.38, 0.5, 0.66, w * 1.2, color);
      line(box, 0.5, 0.66, 0.8, 0.38, w * 1.2, color);
      break;
    case 'lock':
      ring(box, 0.5, 0.36, 0.2, 0.1, color);
      rect(box, 0.5, 0.65, 0.66, 0.5, color, 0.18);
      disc(box, 0.5, 0.6, 0.07, cut);
      rect(box, 0.5, 0.7, 0.06, 0.14, cut, 0.5);
      break;
    case 'star':
      // An eight-point burst: two squares, one turned.
      rect(box, 0.5, 0.5, 0.56, 0.56, color, 0.12);
      rect(box, 0.5, 0.5, 0.56, 0.56, color, 0.12, 45);
      break;
    case 'favourite': {
      // A five-pointed star: its five long strokes, filled in the middle.
      const tip = (i: number): [number, number] => [0.5 + math.sin((i * math.pi * 2) / 5) * 0.4, 0.53 - math.cos((i * math.pi * 2) / 5) * 0.4];
      for (let i = 0; i < 5; i++) {
        const [x1, y1] = tip(i);
        const [x2, y2] = tip(i + 2);
        line(box, x1, y1, x2, y2, 0.13, color);
      }
      disc(box, 0.5, 0.53, 0.17, color);
      break;
    }
    case 'crosshair':
      ring(box, 0.5, 0.5, 0.3, 0.08, color);
      line(box, 0.5, 0.04, 0.5, 0.2, 0.08, color);
      line(box, 0.5, 0.8, 0.5, 0.96, 0.08, color);
      line(box, 0.04, 0.5, 0.2, 0.5, 0.08, color);
      line(box, 0.8, 0.5, 0.96, 0.5, 0.08, color);
      disc(box, 0.5, 0.5, 0.07, color);
      break;
    case 'scope':
      // A scope's glass with its cross hairs reaching in from the rim.
      ring(box, 0.5, 0.5, 0.42, 0.11, color);
      for (const [x1, y1, x2, y2] of [[0.5, 0.1, 0.5, 0.38], [0.5, 0.62, 0.5, 0.9], [0.1, 0.5, 0.38, 0.5], [0.62, 0.5, 0.9, 0.5]]) line(box, x1, y1, x2, y2, 0.07, color);
      disc(box, 0.5, 0.5, 0.06, color);
      break;
    case 'level':
      // The horizon, with an arrow down to it and one up.
      line(box, 0.08, 0.5, 0.92, 0.5, w * 0.8, color);
      line(box, 0.32, 0.12, 0.5, 0.32, w * 0.8, color);
      line(box, 0.5, 0.32, 0.68, 0.12, w * 0.8, color);
      line(box, 0.32, 0.88, 0.5, 0.68, w * 0.8, color);
      line(box, 0.5, 0.68, 0.68, 0.88, w * 0.8, color);
      break;
    case 'more':
      for (const x of [0.18, 0.5, 0.82]) disc(box, x, 0.5, 0.11, color);
      break;
    case 'hand':
      // A pointing hand: one finger up, the rest folded, and the thumb out to the side.
      rect(box, 0.46, 0.34, 0.17, 0.6, color, 0.5);
      rect(box, 0.56, 0.68, 0.5, 0.42, color, 0.35);
      line(box, 0.36, 0.72, 0.2, 0.54, 0.15, color);
      for (const x of [0.62, 0.76]) rect(box, x, 0.5, 0.13, 0.26, color, 0.5);
      for (const x of [0.55, 0.69]) line(box, x, 0.5, x, 0.62, 0.025, cut);
      break;
    case 'jet':
      // Two chevrons pointing up: lift.
      for (const y of [0.36, 0.66]) {
        line(box, 0.2, y + 0.14, 0.5, y - 0.14, w, color);
        line(box, 0.5, y - 0.14, 0.8, y + 0.14, w, color);
      }
      break;
    case 'slide':
      // Speed lines over the ground, and a chevron to the right.
      line(box, 0.12, 0.84, 0.88, 0.84, w * 0.8, color);
      line(box, 0.14, 0.36, 0.42, 0.36, w * 0.8, color);
      line(box, 0.08, 0.58, 0.38, 0.58, w * 0.8, color);
      line(box, 0.52, 0.22, 0.82, 0.47, w, color);
      line(box, 0.82, 0.47, 0.52, 0.72, w, color);
      break;
    case 'swap':
      line(box, 0.14, 0.34, 0.82, 0.34, w * 0.9, color);
      line(box, 0.82, 0.34, 0.64, 0.16, w * 0.9, color);
      line(box, 0.18, 0.66, 0.86, 0.66, w * 0.9, color);
      line(box, 0.18, 0.66, 0.36, 0.84, w * 0.9, color);
      break;
    case 'reload':
      ring(box, 0.5, 0.52, 0.3, 0.12, color);
      // A gap at the top right, closed by an arrowhead.
      rect(box, 0.76, 0.3, 0.26, 0.24, cut, 0, 0);
      line(box, 0.62, 0.22, 0.86, 0.2, w, color);
      line(box, 0.86, 0.2, 0.82, 0.44, w, color);
      break;
    case 'eye': {
      const lid = rect(box, 0.5, 0.5, 0.86, 0.5, color, 0.5);
      lid.BackgroundTransparency = 1;
      const s = make('UIStroke', { Color: color }, lid);
      const fit = () => (s.Thickness = math.max(1, box.AbsoluteSize.X * 0.09));
      box.GetPropertyChangedSignal('AbsoluteSize').Connect(fit);
      fit();
      disc(box, 0.5, 0.5, 0.13, color);
      break;
    }
    case 'clock':
      ring(box, 0.5, 0.5, 0.38, 0.1, color);
      line(box, 0.5, 0.5, 0.5, 0.26, 0.1, color);
      line(box, 0.5, 0.5, 0.68, 0.6, 0.1, color);
      break;
    case 'hero':
      disc(box, 0.5, 0.3, 0.19, color);
      rect(box, 0.5, 0.78, 0.7, 0.4, color, 0.45);
      break;
    case 'sound':
      // A speaker and two waves.
      rect(box, 0.22, 0.5, 0.18, 0.3, color, 0.15);
      line(box, 0.3, 0.4, 0.5, 0.2, w, color);
      line(box, 0.3, 0.6, 0.5, 0.8, w, color);
      line(box, 0.5, 0.2, 0.5, 0.8, w, color);
      line(box, 0.66, 0.38, 0.72, 0.5, w * 0.8, color);
      line(box, 0.72, 0.5, 0.66, 0.62, w * 0.8, color);
      line(box, 0.8, 0.26, 0.9, 0.5, w * 0.8, color);
      line(box, 0.9, 0.5, 0.8, 0.74, w * 0.8, color);
      break;
    case 'book':
      // An open book: two pages meeting at the spine.
      rect(box, 0.29, 0.5, 0.36, 0.62, color, 0.12, -6);
      rect(box, 0.71, 0.5, 0.36, 0.62, color, 0.12, 6);
      line(box, 0.5, 0.2, 0.5, 0.82, w * 0.6, cut);
      break;
    case 'steps':
      // Two feet, one ahead of the other.
      rect(box, 0.32, 0.62, 0.24, 0.4, color, 0.5, -8);
      rect(box, 0.3, 0.9, 0.18, 0.13, color, 0.5);
      rect(box, 0.68, 0.3, 0.24, 0.4, color, 0.5, 8);
      rect(box, 0.7, 0.58, 0.18, 0.13, color, 0.5);
      break;
    case 'pad':
      rect(box, 0.5, 0.48, 0.8, 0.4, color, 0.45);
      rect(box, 0.2, 0.62, 0.26, 0.46, color, 0.5, 14);
      rect(box, 0.8, 0.62, 0.26, 0.46, color, 0.5, -14);
      rect(box, 0.3, 0.48, 0.2, 0.06, cut, 0.3);
      rect(box, 0.3, 0.48, 0.06, 0.2, cut, 0.3);
      disc(box, 0.65, 0.53, 0.045, cut);
      disc(box, 0.76, 0.43, 0.045, cut);
      break;
    case 'access':
      // A figure with open arms in a ring.
      ring(box, 0.5, 0.5, 0.42, 0.08, color);
      disc(box, 0.5, 0.27, 0.08, color);
      line(box, 0.26, 0.4, 0.74, 0.4, w * 0.8, color);
      line(box, 0.5, 0.4, 0.5, 0.58, w * 0.8, color);
      line(box, 0.5, 0.58, 0.38, 0.76, w * 0.8, color);
      line(box, 0.5, 0.58, 0.62, 0.76, w * 0.8, color);
      break;
    case 'flapDash':
      // A wing, three feathers fanned back.
      line(box, 0.84, 0.26, 0.2, 0.2, w * 1.2, color);
      line(box, 0.82, 0.36, 0.28, 0.48, w * 1.2, color);
      line(box, 0.8, 0.46, 0.44, 0.76, w * 1.2, color);
      disc(box, 0.82, 0.34, 0.13, color);
      break;
    case 'mudRush':
      // A round rump at speed over a puddle.
      disc(box, 0.62, 0.44, 0.23, color);
      line(box, 0.1, 0.32, 0.3, 0.32, w * 0.8, color);
      line(box, 0.06, 0.52, 0.28, 0.52, w * 0.8, color);
      rect(box, 0.5, 0.83, 0.86, 0.17, color, 0.5);
      break;
    case 'barnDoor':
      rect(box, 0.5, 0.5, 0.76, 0.84, color, 0.08);
      line(box, 0.24, 0.2, 0.76, 0.8, w * 0.75, cut);
      line(box, 0.76, 0.2, 0.24, 0.8, w * 0.75, cut);
      break;
    case 'vanish':
      // A cloud with nobody in it.
      disc(box, 0.3, 0.6, 0.2, color);
      disc(box, 0.52, 0.42, 0.25, color);
      disc(box, 0.73, 0.6, 0.19, color);
      rect(box, 0.51, 0.7, 0.5, 0.2, color, 0.5);
      disc(box, 0.42, 0.5, 0.055, cut);
      disc(box, 0.62, 0.5, 0.055, cut);
      break;
    case 'quickDraw':
      // A bolt.
      line(box, 0.62, 0.08, 0.3, 0.52, w * 1.15, color);
      line(box, 0.3, 0.52, 0.7, 0.46, w * 1.15, color);
      line(box, 0.7, 0.46, 0.38, 0.92, w * 1.15, color);
      break;
    case 'close':
      // A burst spreading from one corner: short and wide.
      for (const y of [0.16, 0.5, 0.84]) line(box, 0.2, 0.5, 0.72, y, w, color);
      disc(box, 0.18, 0.5, 0.15, color);
      break;
    case 'medium':
      // Three rounds on their way.
      for (const x of [0.18, 0.5, 0.82]) disc(box, x, 0.5, 0.13, color);
      break;
    case 'long':
      // A long arrow.
      line(box, 0.08, 0.5, 0.9, 0.5, w, color);
      line(box, 0.9, 0.5, 0.64, 0.26, w, color);
      line(box, 0.9, 0.5, 0.64, 0.74, w, color);
      break;
    case 'support':
      line(box, 0.5, 0.2, 0.5, 0.8, w * 1.7, color);
      line(box, 0.2, 0.5, 0.8, 0.5, w * 1.7, color);
      break;
    case 'flanker':
      // An arrow curling round.
      line(box, 0.2, 0.84, 0.2, 0.42, w, color);
      line(box, 0.2, 0.42, 0.42, 0.24, w, color);
      line(box, 0.42, 0.24, 0.8, 0.24, w, color);
      line(box, 0.8, 0.24, 0.62, 0.08, w, color);
      line(box, 0.8, 0.24, 0.62, 0.42, w, color);
      break;
    case 'allRounder':
      ring(box, 0.5, 0.5, 0.36, 0.1, color);
      disc(box, 0.5, 0.5, 0.15, color);
      break;
    case 'tank':
      // A shield.
      rect(box, 0.5, 0.36, 0.7, 0.5, color, 0.12);
      rect(box, 0.5, 0.56, 0.5, 0.5, color, 0.12, 45);
      break;
    case 'duelist':
      // Two blades crossed.
      line(box, 0.16, 0.14, 0.8, 0.82, w * 0.95, color);
      line(box, 0.84, 0.14, 0.2, 0.82, w * 0.95, color);
      line(box, 0.14, 0.64, 0.36, 0.86, w * 0.8, color);
      line(box, 0.86, 0.64, 0.64, 0.86, w * 0.8, color);
      break;
    case 'healer':
      // A cross in a ring of light.
      ring(box, 0.5, 0.5, 0.42, 0.08, color);
      line(box, 0.5, 0.3, 0.5, 0.7, w * 1.2, color);
      line(box, 0.3, 0.5, 0.7, 0.5, w * 1.2, color);
      break;
    case 'sanctuary':
      // The sun coming up out of a circle on the ground.
      disc(box, 0.5, 0.6, 0.2, color);
      rect(box, 0.5, 0.78, 0.86, 0.14, color, 0.5);
      line(box, 0.5, 0.1, 0.5, 0.28, w * 0.8, color);
      line(box, 0.16, 0.24, 0.29, 0.38, w * 0.8, color);
      line(box, 0.84, 0.24, 0.71, 0.38, w * 0.8, color);
      break;
  }
  return box;
}
