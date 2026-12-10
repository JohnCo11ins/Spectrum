import { RunService } from '@rbxts/services';
import { RARITY_NAMES, RARITY_RGB, SLOT_NAMES, type Item } from 'shared/cosmetics';
import { remote } from 'shared/net';
import { itemIcon } from '../cosmetics/icons';
import { TEX } from '../weaponfx';
import { C, DISPLAY, BODY, button, corner, make, stroke, tween } from './style';

/**
 * The feed sack unboxing (plan 11.14) as a proper event: the sack drops in on a straw pile and
 * strains as light leaks from its neck, three shakes building up, then it bursts in a flash
 * and shockwave, straw and sparkles flying. The card flips in over two sets of turning light
 * rays and a pulsing glow: a foil edge that shines in the rarity's colour, the real item
 * turning in a lit window, rarity stars, a ribbon with its name, and a shine that sweeps
 * across it. The rarer the item, the bigger all of it gets; legendaries rain gold coins.
 */

const rgbOf = (c: readonly [number, number, number]) => Color3.fromRGB(c[0], c[1], c[2]);
const WHITE = new Color3(1, 1, 1);
/** What one item of each slot is called. */
const ONE: Record<Item['slot'], string> = {
  hat: 'HAT', face: 'FACE PIECE', jetpack: 'JETPACK', pattern: 'COLOURWAY', jetTrail: 'JET TRAIL', slideTrail: 'SLIDE TRAIL',
  egg: 'EGG SKIN', weaponSkin: 'WEAPON SKIN', knockout: 'KNOCKOUT EFFECT', emote: 'EMOTE', pose: 'VICTORY POSE', card: 'PLAYER CARD',
};
const SACK = Color3.fromRGB(196, 156, 104);
const SACK_DARK = Color3.fromRGB(128, 92, 54);

// ---------------------------------------------------------------- tiny GUI particles

interface Bit {
  g: GuiObject;
  x: number;
  y: number;
  vx: number;
  vy: number;
  spin: number;
  grav: number;
  drag: number;
  life: number;
  age: number;
  fade: boolean;
  shrink: boolean;
  size: Vector2;
}

class Bits {
  private readonly list: Bit[] = [];
  private readonly conn: RBXScriptConnection;

  constructor(private readonly layer: Frame) {
    this.conn = RunService.RenderStepped.Connect((dt) => this.step(dt));
  }

  add(g: GuiObject, x: number, y: number, vx: number, vy: number, o: Partial<Bit> = {}): void {
    g.AnchorPoint = new Vector2(0.5, 0.5);
    g.Parent = this.layer;
    const b: Bit = { g, x, y, vx, vy, spin: 0, grav: 600, drag: 1.2, life: 1.4, age: 0, fade: true, shrink: false, size: new Vector2(g.Size.X.Offset, g.Size.Y.Offset), ...o };
    this.list.push(b);
    this.place(b);
  }

  private place(b: Bit): void {
    b.g.Position = new UDim2(0.5, b.x, 0.5, b.y);
  }

  private step(dt: number): void {
    for (let i = this.list.size() - 1; i >= 0; i--) {
      const b = this.list[i];
      b.age += dt;
      if (b.age >= b.life || !b.g.Parent) {
        b.g.Destroy();
        this.list.remove(i);
        continue;
      }
      const k = math.exp(-b.drag * dt);
      b.vx *= k;
      b.vy = b.vy * k + b.grav * dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.g.Rotation += b.spin * dt;
      const t = b.age / b.life;
      if (b.fade) {
        const a = math.clamp((t - 0.6) / 0.4, 0, 1);
        if (b.g.IsA('TextLabel')) b.g.TextTransparency = a;
        else if (b.g.IsA('ImageLabel')) b.g.ImageTransparency = a;
        else b.g.BackgroundTransparency = math.max(b.g.BackgroundTransparency, a);
      }
      if (b.shrink) {
        const s = 1 - t;
        b.g.Size = UDim2.fromOffset(b.size.X * s, b.size.Y * s);
      }
      this.place(b);
    }
  }

  destroy(): void {
    this.conn.Disconnect();
    for (const b of this.list) b.g.Destroy();
    this.list.clear();
  }
}

function glyph(text: string, size: number, color: Color3, z: number): TextLabel {
  return make('TextLabel', {
    BackgroundTransparency: 1, Text: text, Font: DISPLAY, TextScaled: true, TextColor3: color,
    Size: UDim2.fromOffset(size, size), ZIndex: z,
  });
}

function chip(w: number, h: number, color: Color3, z: number, round = 0): Frame {
  const f = make('Frame', { BackgroundColor3: color, BorderSizePixel: 0, Size: UDim2.fromOffset(w, h), ZIndex: z });
  if (round > 0) corner(f, round);
  return f;
}

function image(tex: string, size: number, color: Color3, z: number, alpha = 0): ImageLabel {
  return make('ImageLabel', {
    BackgroundTransparency: 1, Image: tex, ImageColor3: color, ImageTransparency: alpha,
    Size: UDim2.fromOffset(size, size), AnchorPoint: new Vector2(0.5, 0.5), ZIndex: z,
  });
}

/** A circle outline (for shockwaves and halos). */
function ring(parent: Instance, size: number, color: Color3, thick: number, z: number): Frame {
  const f = make('Frame', {
    BackgroundTransparency: 1, Size: UDim2.fromOffset(size, size), AnchorPoint: new Vector2(0.5, 0.5),
    Position: UDim2.fromScale(0.5, 0.5), ZIndex: z,
  }, parent);
  corner(f, 9999);
  make('UIStroke', { Color: color, Thickness: thick, ApplyStrokeMode: Enum.ApplyStrokeMode.Border }, f);
  return f;
}

/** A set of light rays turning around the centre: bright in the middle, fading out to the tips. */
function rays(parent: Instance, n: number, len: number, width: number, color: Color3, alpha: number, z: number): Frame {
  const hub = make('Frame', { BackgroundTransparency: 1, Size: UDim2.fromOffset(2, 2), AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.5), ZIndex: z }, parent);
  for (let i = 0; i < n; i++) {
    const w = i % 2 === 0 ? width : width * 0.45;
    const r = make('Frame', {
      BackgroundColor3: color, BorderSizePixel: 0, Size: UDim2.fromOffset(w, len), AnchorPoint: new Vector2(0.5, 0.5),
      Position: UDim2.fromScale(0.5, 0.5), Rotation: (i / n) * 180, ZIndex: z,
    }, hub);
    make('UIGradient', {
      Rotation: 90,
      Transparency: new NumberSequence([
        new NumberSequenceKeypoint(0, 1),
        new NumberSequenceKeypoint(0.38, alpha + (1 - alpha) * 0.4),
        new NumberSequenceKeypoint(0.5, alpha),
        new NumberSequenceKeypoint(0.62, alpha + (1 - alpha) * 0.4),
        new NumberSequenceKeypoint(1, 1),
      ]),
      Color: new ColorSequence([
        new ColorSequenceKeypoint(0, color),
        new ColorSequenceKeypoint(0.5, color.Lerp(WHITE, 0.6)),
        new ColorSequenceKeypoint(1, color),
      ]),
    }, r);
  }
  return hub;
}

// ---------------------------------------------------------------- the sack

function buildSack(parent: Instance, z: number): [Frame, Frame] {
  const holder = make('Frame', { BackgroundTransparency: 1, Size: UDim2.fromOffset(220, 260), AnchorPoint: new Vector2(0.5, 1), Position: new UDim2(0.5, 0, 0.5, 130), ZIndex: z }, parent);
  // Straw pile underneath.
  for (let i = 0; i < 26; i++) {
    const s = chip(4, 34 + (i % 4) * 6, i % 3 === 0 ? Color3.fromRGB(214, 170, 80) : Color3.fromRGB(240, 206, 120), z, 2);
    s.AnchorPoint = new Vector2(0.5, 1);
    s.Position = new UDim2(0.5, (i - 13) * 9 + math.sin(i * 7) * 6, 1, 6);
    s.Rotation = (i - 13) * 4 + math.sin(i * 3) * 18;
    s.Parent = holder;
  }
  const body = make('Frame', { BackgroundColor3: SACK, BorderSizePixel: 0, Size: UDim2.fromOffset(190, 200), AnchorPoint: new Vector2(0.5, 1), Position: new UDim2(0.5, 0, 1, -4), ZIndex: z + 1 }, holder);
  corner(body, 70);
  stroke(body, SACK_DARK, 4);
  make('UIGradient', {
    Color: new ColorSequence([
      new ColorSequenceKeypoint(0, Color3.fromRGB(226, 190, 136)),
      new ColorSequenceKeypoint(0.55, SACK),
      new ColorSequenceKeypoint(1, Color3.fromRGB(150, 110, 66)),
    ]),
    Rotation: 70,
  }, body);
  // Burlap weave: faint crossing threads.
  for (let i = 1; i < 9; i++) {
    make('Frame', { BackgroundColor3: SACK_DARK, BackgroundTransparency: 0.82, BorderSizePixel: 0, Size: new UDim2(0.86, 0, 0, 2), AnchorPoint: new Vector2(0.5, 0), Position: new UDim2(0.5, 0, i / 9, 0), ZIndex: z + 2 }, body);
    make('Frame', { BackgroundColor3: SACK_DARK, BackgroundTransparency: 0.86, BorderSizePixel: 0, Size: new UDim2(0, 2, 0.8, 0), AnchorPoint: new Vector2(0, 0.5), Position: new UDim2(i / 9, 0, 0.5, 0), ZIndex: z + 2 }, body);
  }
  // Stitched side seam and a patch.
  for (let i = 0; i < 7; i++) {
    const st = chip(10, 3, Color3.fromRGB(90, 62, 34), z + 3, 1);
    st.Position = new UDim2(0.12, 0, 0.18 + i * 0.1, 0);
    st.Rotation = 20;
    st.Parent = body;
  }
  const patch = chip(40, 34, Color3.fromRGB(170, 120, 74), z + 3, 6);
  patch.Position = new UDim2(0.66, 0, 0.62, 0);
  patch.Rotation = -8;
  stroke(patch, Color3.fromRGB(110, 76, 40), 2).LineJoinMode = Enum.LineJoinMode.Round;
  patch.Parent = body;
  // The stamp.
  const stamp = make('TextLabel', {
    BackgroundTransparency: 1, Text: 'CLUCK\nFEED', Font: DISPLAY, TextScaled: true, TextColor3: C.barn, TextTransparency: 0.1,
    Size: UDim2.fromOffset(120, 70), AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.48, 0.46), Rotation: -6, ZIndex: z + 3,
  }, body);
  make('UIStroke', { Color: C.cream, Thickness: 2, Transparency: 0.3 }, stamp);
  // Neck, rope and straw poking out.
  const neck = make('Frame', { BackgroundColor3: Color3.fromRGB(184, 144, 92), BorderSizePixel: 0, Size: UDim2.fromOffset(84, 54), AnchorPoint: new Vector2(0.5, 1), Position: new UDim2(0.5, 0, 1, -190), ZIndex: z }, holder);
  corner(neck, 20);
  stroke(neck, SACK_DARK, 3);
  for (let i = 0; i < 9; i++) {
    const s = chip(4, 30, Color3.fromRGB(244, 210, 120), z - 1, 2);
    s.AnchorPoint = new Vector2(0.5, 1);
    s.Position = new UDim2(0.5, (i - 4) * 7, 0, 8);
    s.Rotation = (i - 4) * 9;
    s.Parent = neck;
  }
  const rope = make('Frame', { BackgroundColor3: C.barn, BorderSizePixel: 0, Size: UDim2.fromOffset(104, 14), AnchorPoint: new Vector2(0.5, 0.5), Position: new UDim2(0.5, 0, 1, -188), ZIndex: z + 2 }, holder);
  corner(rope, 7);
  stroke(rope, C.barnDark, 2);
  for (const side of [-1, 1]) {
    const tie = chip(10, 30, C.barn, z + 2, 5);
    tie.Position = new UDim2(0.5, side * 14, 1, -184);
    tie.Rotation = side * 25;
    tie.Parent = holder;
  }
  return [holder, neck];
}

// ---------------------------------------------------------------- the card

function buildCard(parent: Instance, it: Item, col: Color3, z: number): { holder: Frame; front: Frame; back: Frame; view?: ViewportFrame; stars: TextLabel[]; shine: UIGradient; foil: UIGradient } {
  const W = 280;
  const H = 390;
  const holder = make('Frame', { BackgroundTransparency: 1, Size: UDim2.fromOffset(W, H), AnchorPoint: new Vector2(0.5, 0.5), Position: new UDim2(0.5, 0, 0.5, -30), ZIndex: z }, parent);
  const dark = col.Lerp(Color3.fromRGB(20, 14, 30), 0.55);

  // The back: rarity-coloured with a big egg emblem.
  const back = make('Frame', { BackgroundColor3: dark, BorderSizePixel: 0, Size: UDim2.fromScale(1, 1), ZIndex: z }, holder);
  corner(back, 18);
  make('UIStroke', { Color: col, Thickness: 6 }, back);
  make('UIGradient', { Color: new ColorSequence(col.Lerp(dark, 0.3), dark), Rotation: 90 }, back);
  for (let i = 0; i < 6; i++) make('Frame', { BackgroundColor3: col, BackgroundTransparency: 0.8, BorderSizePixel: 0, Size: new UDim2(0.8 - i * 0.12, 0, 0.6 - i * 0.09, 0), AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.5), ZIndex: z }, back).Parent = back;
  for (const f of back.GetChildren()) if (f.IsA('Frame')) corner(f, 9999);
  make('TextLabel', { BackgroundTransparency: 1, Text: '?', Font: DISPLAY, TextScaled: true, TextColor3: C.cream, Size: UDim2.fromScale(0.5, 0.36), AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.5), ZIndex: z + 1 }, back);

  // The front.
  const front = make('Frame', { BackgroundColor3: C.cream, BorderSizePixel: 0, Size: UDim2.fromScale(1, 1), Visible: false, ZIndex: z }, holder);
  corner(front, 18);
  const edge = make('UIStroke', { Color: WHITE, Thickness: 7 }, front);
  const foil = make('UIGradient', {
    Color: new ColorSequence([
      new ColorSequenceKeypoint(0, col),
      new ColorSequenceKeypoint(0.25, col.Lerp(WHITE, 0.75)),
      new ColorSequenceKeypoint(0.5, col),
      new ColorSequenceKeypoint(0.75, col.Lerp(WHITE, 0.75)),
      new ColorSequenceKeypoint(1, col),
    ]),
  }, edge);
  // Inner panel: deep rarity colour at the top fading to cream.
  const panel = make('Frame', { BackgroundColor3: WHITE, BorderSizePixel: 0, Size: new UDim2(1, -20, 1, -20), AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.5), ClipsDescendants: true, ZIndex: z + 1 }, front);
  corner(panel, 12);
  make('UIGradient', {
    Color: new ColorSequence([
      new ColorSequenceKeypoint(0, dark),
      new ColorSequenceKeypoint(0.55, col.Lerp(WHITE, 0.25)),
      new ColorSequenceKeypoint(1, C.cream),
    ]),
    Rotation: 90,
  }, panel);
  // Sunburst behind the item, in the panel.
  const burst = rays(panel, 14, 520, 34, WHITE, 0.72, z + 1);
  burst.Position = UDim2.fromScale(0.5, 0.36);
  const spinBurst = RunService.RenderStepped.Connect((dt) => {
    if (!burst.Parent) return spinBurst.Disconnect();
    burst.Rotation += dt * 12;
  });
  const glow = image(TEX.core, 260, col.Lerp(WHITE, 0.5), z + 1, 0.25);
  glow.Position = UDim2.fromScale(0.5, 0.36);
  glow.Parent = panel;
  // The item in a round lit window.
  const plate = make('Frame', { BackgroundColor3: WHITE, BackgroundTransparency: 0.55, BorderSizePixel: 0, Size: UDim2.fromOffset(190, 190), AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.36), ZIndex: z + 2 }, panel);
  corner(plate, 9999);
  make('UIStroke', { Color: col.Lerp(WHITE, 0.4), Thickness: 3, Transparency: 0.2 }, plate);
  itemIcon(plate, it, 190);
  const view = plate.FindFirstChildWhichIsA('ViewportFrame');
  for (const d of plate.GetDescendants()) if (d.IsA('GuiObject')) d.ZIndex = z + 3;
  // Header: the slot.
  make('TextLabel', {
    BackgroundTransparency: 1, Text: SLOT_NAMES[it.slot].upper(), Font: BODY, TextScaled: true, TextColor3: C.cream,
    Size: new UDim2(1, -40, 0, 18), Position: UDim2.fromOffset(20, 10), ZIndex: z + 4,
  }, panel);
  // Rarity stars.
  const stars: TextLabel[] = [];
  const n = it.rarity + 1;
  for (let i = 0; i < n; i++) {
    const s = make('TextLabel', {
      BackgroundTransparency: 1, Text: '★', Font: DISPLAY, TextScaled: true, TextColor3: Color3.fromRGB(255, 214, 60), TextTransparency: 1,
      Size: UDim2.fromOffset(38, 38), AnchorPoint: new Vector2(0.5, 0.5), Position: new UDim2(0.5, (i - (n - 1) / 2) * 42, 0.7, 0), ZIndex: z + 5,
    }, panel);
    make('UIStroke', { Color: C.shadow, Thickness: 2, Transparency: 1 }, s);
    stars.push(s);
  }
  // Name ribbon with folded ends.
  const ribbonY = 0.84;
  for (const side of [-1, 1]) {
    const tail = make('Frame', { BackgroundColor3: col.Lerp(Color3.fromRGB(0, 0, 0), 0.35), BorderSizePixel: 0, Size: UDim2.fromOffset(40, 36), AnchorPoint: new Vector2(0.5, 0.5), Position: new UDim2(0.5, side * 128, ribbonY, 6), ZIndex: z + 4 }, front);
    for (const k of [-1, 1]) {
      const notch = make('Frame', { BackgroundColor3: C.cream, BorderSizePixel: 0, Size: UDim2.fromOffset(16, 16), AnchorPoint: new Vector2(0.5, 0.5), Position: new UDim2(side < 0 ? 0 : 1, 0, 0.5, k * 9), Rotation: 45, ZIndex: z + 4 }, tail);
      notch.BackgroundTransparency = 1;
    }
  }
  const ribbon = make('Frame', { BackgroundColor3: col, BorderSizePixel: 0, Size: UDim2.fromOffset(250, 44), AnchorPoint: new Vector2(0.5, 0.5), Position: new UDim2(0.5, 0, ribbonY, 0), ZIndex: z + 5 }, front);
  corner(ribbon, 6);
  make('UIStroke', { Color: col.Lerp(Color3.fromRGB(0, 0, 0), 0.45), Thickness: 3 }, ribbon);
  make('UIGradient', { Color: new ColorSequence(col.Lerp(WHITE, 0.35), col), Rotation: 90 }, ribbon);
  const name = make('TextLabel', {
    BackgroundTransparency: 1, Text: it.name.upper(), Font: DISPLAY, TextScaled: true, TextColor3: WHITE,
    Size: new UDim2(1, -20, 1, -10), AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.5), ZIndex: z + 6,
  }, ribbon);
  make('UIStroke', { Color: C.shadow, Thickness: 2.5 }, name);
  // Corner gems.
  for (const [x, y] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) {
    const g = make('Frame', { BackgroundColor3: col.Lerp(WHITE, 0.2), BorderSizePixel: 0, Size: UDim2.fromOffset(16, 16), AnchorPoint: new Vector2(0.5, 0.5), Position: new UDim2(x, x === 0 ? 14 : -14, y, y === 0 ? 14 : -14), Rotation: 45, ZIndex: z + 6 }, front);
    make('UIStroke', { Color: C.shadow, Thickness: 2, Transparency: 0.3 }, g);
  }
  // The shine: a bright band that sweeps across the card.
  const sheen = make('Frame', { BackgroundColor3: WHITE, BorderSizePixel: 0, Size: UDim2.fromScale(1, 1), ZIndex: z + 7 }, panel);
  const shine = make('UIGradient', {
    Rotation: 25,
    Transparency: new NumberSequence([
      new NumberSequenceKeypoint(0, 1),
      new NumberSequenceKeypoint(0.42, 1),
      new NumberSequenceKeypoint(0.5, 0.35),
      new NumberSequenceKeypoint(0.58, 1),
      new NumberSequenceKeypoint(1, 1),
    ]),
    Offset: new Vector2(-1, 0),
  }, sheen);
  return { holder, front, back, view, stars, shine, foil };
}

// ---------------------------------------------------------------- the event

/** `hold` keeps the sack waiting longer before it shakes (Studio, to look at it). */
export function reveal(canvas: Frame, it: Item, hold = 0): void {
  const col = rgbOf(RARITY_RGB[it.rarity]);
  const r = it.rarity;
  const Z = 60;
  const root = make('Frame', { BackgroundTransparency: 1, Size: UDim2.fromScale(1, 1), ZIndex: Z }, canvas);
  // Darken the world, with a vignette pulling the eye to the middle.
  const shade = make('TextButton', { Text: '', AutoButtonColor: false, BackgroundColor3: Color3.fromRGB(12, 8, 18), BackgroundTransparency: 1, Size: new UDim2(4, 0, 4, 0), AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.5), ZIndex: Z }, root);
  tween(shade, new TweenInfo(0.35), { BackgroundTransparency: 0.2 });
  const vignette = image(TEX.core, 1400, col, Z, 1);
  vignette.Position = UDim2.fromScale(0.5, 0.5);
  vignette.Parent = root;
  const stage = make('Frame', { BackgroundTransparency: 1, Size: UDim2.fromScale(1, 1), ZIndex: Z + 1 }, root);
  const bits = new Bits(make('Frame', { BackgroundTransparency: 1, Size: UDim2.fromScale(1, 1), ZIndex: Z + 30 }, root));
  const conns: RBXScriptConnection[] = [];
  let alive = true;
  const close = () => {
    if (!alive) return;
    alive = false;
    for (const c of conns) c.Disconnect();
    bits.destroy();
    root.Destroy();
  };

  // ---- the sack drops in and strains
  // A warm spotlight and a shadow on the ground under the sack.
  const spot = image(TEX.core, 700, Color3.fromRGB(255, 236, 190), Z + 2, 1);
  spot.Position = new UDim2(0.5, 0, 0.5, -10);
  spot.Parent = stage;
  tween(spot, new TweenInfo(0.5), { ImageTransparency: 0.45 });
  const shadow = make('Frame', { BackgroundColor3: Color3.fromRGB(0, 0, 0), BackgroundTransparency: 0.55, BorderSizePixel: 0, Size: UDim2.fromOffset(330, 50), AnchorPoint: new Vector2(0.5, 0.5), Position: new UDim2(0.5, 0, 0.5, 190), ZIndex: Z + 3 }, stage);
  corner(shadow, 9999);
  const [sack, neck] = buildSack(stage, Z + 4);
  sack.Position = new UDim2(0.5, 0, 0.5, 190);
  make('UIScale', { Scale: 1.5 }, sack).Name = 'Big';
  const rest = sack.Position;
  sack.Position = rest.sub(new UDim2(0, 0, 0.8, 0));
  tween(sack, new TweenInfo(0.55, Enum.EasingStyle.Bounce, Enum.EasingDirection.Out), { Position: rest });
  const sackScale = sack.FindFirstChild('Big') as UIScale;
  const big = (k: number) => k * 1.5;
  // Light leaking from the neck, growing with each shake.
  const leak = rays(stage, 6, 420, 26, col, 0.55, Z + 3);
  leak.Position = new UDim2(0.5, 0, 0.5, 190 - 285);
  leak.Rotation = 0;
  for (const ray of leak.GetChildren()) if (ray.IsA('Frame')) ray.Rotation = ray.Rotation * 0.22 - 20;
  const leakScale = make('UIScale', { Scale: 0 }, leak);
  const leakGlow = image(TEX.core, 160, col.Lerp(WHITE, 0.4), Z + 3, 1);
  leakGlow.Position = new UDim2(0.5, 0, 0.5, 190 - 285);
  leakGlow.Parent = stage;

  const spark = (n: number, power: number) => {
    for (let i = 0; i < n; i++) {
      const a = -math.pi / 2 + (math.random() - 0.5) * 1.6;
      const sp = power * (0.5 + math.random() * 0.7);
      const g = glyph('✦', 14 + math.random() * 14, col.Lerp(WHITE, math.random() * 0.6), Z + 31);
      bits.add(g, (math.random() - 0.5) * 60, 190 - 285, math.cos(a) * sp, math.sin(a) * sp, { grav: 500, life: 0.9, spin: (math.random() - 0.5) * 400, shrink: true });
    }
  };

  task.spawn(() => {
    task.wait(0.7 + hold);
    for (let i = 0; i < 3 && alive; i++) {
      const k = 5 + i * 5;
      tween(sackScale, new TweenInfo(0.12, Enum.EasingStyle.Quad, Enum.EasingDirection.Out), { Scale: big(1.04 + i * 0.05) });
      for (const [rot, t] of [[k, 0.06], [-k, 0.1], [k * 0.6, 0.08], [0, 0.08]] as const) {
        tween(sack, new TweenInfo(t), { Rotation: rot });
        task.wait(t);
      }
      tween(sackScale, new TweenInfo(0.2), { Scale: big(1 + i * 0.03) });
      tween(leakScale, new TweenInfo(0.25, Enum.EasingStyle.Back), { Scale: 0.4 + i * 0.35 });
      tween(leakGlow, new TweenInfo(0.25), { ImageTransparency: 0.6 - i * 0.2, Size: UDim2.fromOffset(160 + i * 90, 160 + i * 90) });
      spark(4 + i * 4 + r * 2, 260 + i * 120);
      task.wait(0.32 - i * 0.04);
    }
    if (!alive) return;
    // Swell, then burst.
    tween(sackScale, new TweenInfo(0.18, Enum.EasingStyle.Quad, Enum.EasingDirection.In), { Scale: big(1.25) });
    task.wait(0.18);
    if (!alive) return;
    burstOpen();
  });

  const burstOpen = () => {
    // Straw and sack scraps fly out.
    for (let i = 0; i < 26; i++) {
      const a = math.random() * math.pi * 2;
      const sp = 300 + math.random() * 500;
      const s = chip(5, 26 + math.random() * 20, i % 3 === 0 ? Color3.fromRGB(214, 170, 80) : Color3.fromRGB(244, 210, 120), Z + 31, 2);
      s.Rotation = math.deg(a);
      bits.add(s, 0, 20, math.cos(a) * sp, math.sin(a) * sp - 200, { grav: 900, life: 1.4, spin: (math.random() - 0.5) * 700 });
    }
    for (let i = 0; i < 8; i++) {
      const a = math.random() * math.pi * 2;
      const s = chip(30 + math.random() * 20, 24 + math.random() * 16, SACK, Z + 31, 6);
      bits.add(s, 0, 20, math.cos(a) * 420, math.sin(a) * 420 - 250, { grav: 1100, life: 1.2, spin: (math.random() - 0.5) * 500 });
    }
    sack.Destroy();
    shadow.Destroy();
    tween(spot, new TweenInfo(0.3), { ImageTransparency: 1 });
    leak.Destroy();
    leakGlow.Destroy();
    // Flash and shockwaves.
    const flash = make('Frame', { BackgroundColor3: WHITE, Size: new UDim2(4, 0, 4, 0), AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.5), ZIndex: Z + 40 }, root);
    tween(flash, new TweenInfo(0.5, Enum.EasingStyle.Quad, Enum.EasingDirection.Out), { BackgroundTransparency: 1 }).Completed.Connect(() => flash.Destroy());
    for (let w = 0; w < 2 + math.min(r, 2); w++) {
      task.delay(w * 0.09, () => {
        if (!alive) return;
        const wave = ring(stage, 40, w % 2 === 0 ? col.Lerp(WHITE, 0.5) : WHITE, 10 - w * 2, Z + 20);
        const st = wave.FindFirstChildOfClass('UIStroke')!;
        tween(wave, new TweenInfo(0.7, Enum.EasingStyle.Quint, Enum.EasingDirection.Out), { Size: UDim2.fromOffset(1100, 1100) });
        tween(st, new TweenInfo(0.7), { Transparency: 1, Thickness: 1 }).Completed.Connect(() => wave.Destroy());
      });
    }
    // A big burst of sparkles and diamonds in the rarity's colour.
    const n = 30 + r * 22;
    for (let i = 0; i < n; i++) {
      const a = math.random() * math.pi * 2;
      const sp = 350 + math.random() * 650;
      const big = math.random() < 0.4;
      const g = big ? glyph('✦', 22 + math.random() * 22, col.Lerp(WHITE, math.random() * 0.7), Z + 31) : chip(10, 10, col.Lerp(WHITE, math.random() * 0.5), Z + 31, 2);
      if (!big) g.Rotation = 45;
      bits.add(g, 0, -30, math.cos(a) * sp, math.sin(a) * sp, { grav: 380, drag: 2.2, life: 1.2 + math.random() * 0.8, spin: (math.random() - 0.5) * 360, shrink: !big });
    }
    tween(vignette, new TweenInfo(0.6), { ImageTransparency: 0.55 });
    showCard();
  };

  const showCard = () => {
    // Glow and two sets of turning rays behind the card.
    const glow = image(TEX.core, 620 + r * 120, col.Lerp(WHITE, 0.3), Z + 5, 1);
    glow.Position = new UDim2(0.5, 0, 0.5, -30);
    glow.Parent = stage;
    tween(glow, new TweenInfo(0.4), { ImageTransparency: 0.15 });
    const raysA = rays(stage, 12 + r * 4, 1300, 70, col, 0.45, Z + 6);
    const raysB = rays(stage, 10 + r * 4, 1000, 34, col.Lerp(WHITE, 0.6), 0.55, Z + 6);
    for (const h of [raysA, raysB]) {
      h.Position = new UDim2(0.5, 0, 0.5, -30);
      const s = make('UIScale', { Scale: 0.2 }, h);
      tween(s, new TweenInfo(0.6, Enum.EasingStyle.Back, Enum.EasingDirection.Out), { Scale: 1 });
    }
    // A halo of dots turning around the card.
    const halo = make('Frame', { BackgroundTransparency: 1, Size: UDim2.fromOffset(560, 560), AnchorPoint: new Vector2(0.5, 0.5), Position: new UDim2(0.5, 0, 0.5, -30), ZIndex: Z + 7 }, stage);
    const dots = 28;
    for (let i = 0; i < dots; i++) {
      const a = (i / dots) * math.pi * 2;
      const d = chip(i % 4 === 0 ? 12 : 6, i % 4 === 0 ? 12 : 6, col.Lerp(WHITE, 0.6), Z + 7, 9999);
      d.AnchorPoint = new Vector2(0.5, 0.5);
      d.Position = new UDim2(0.5, math.cos(a) * 270, 0.5, math.sin(a) * 270);
      d.BackgroundTransparency = 0.25;
      d.Parent = halo;
    }
    const haloRing = ring(halo, 520, col.Lerp(WHITE, 0.3), 2, Z + 7);
    haloRing.FindFirstChildOfClass('UIStroke')!.Transparency = 0.5;

    const card = buildCard(stage, it, col, Z + 10);
    const scale = make('UIScale', { Scale: 0.3 }, card.holder);
    tween(scale, new TweenInfo(0.45, Enum.EasingStyle.Back, Enum.EasingDirection.Out), { Scale: 1 });
    // Flip: the back spins in, turns edge-on, and the front turns out.
    card.holder.Size = UDim2.fromOffset(0, 390);
    tween(card.holder, new TweenInfo(0.22, Enum.EasingStyle.Quad, Enum.EasingDirection.Out), { Size: UDim2.fromOffset(280, 390) });
    task.delay(0.4, () => {
      if (!alive) return;
      tween(card.holder, new TweenInfo(0.14, Enum.EasingStyle.Quad, Enum.EasingDirection.In), { Size: UDim2.fromOffset(0, 390) }).Completed.Connect(() => {
        if (!alive) return;
        card.back.Visible = false;
        card.front.Visible = true;
        tween(card.holder, new TweenInfo(0.3, Enum.EasingStyle.Back, Enum.EasingDirection.Out), { Size: UDim2.fromOffset(280, 390) });
        // Stars pop in one after another.
        card.stars.forEach((s, i) => {
          task.delay(0.25 + i * 0.12, () => {
            if (!alive) return;
            s.TextTransparency = 0;
            s.FindFirstChildOfClass('UIStroke')!.Transparency = 0;
            s.Size = UDim2.fromOffset(84, 84);
            tween(s, new TweenInfo(0.25, Enum.EasingStyle.Back, Enum.EasingDirection.Out), { Size: UDim2.fromOffset(38, 38) });
            for (let k = 0; k < 6; k++) {
              const a = math.random() * math.pi * 2;
              bits.add(glyph('✦', 14, col.Lerp(WHITE, 0.5), Z + 31), s.AbsolutePosition.X - root.AbsolutePosition.X - root.AbsoluteSize.X / 2 + 15, s.AbsolutePosition.Y - root.AbsolutePosition.Y - root.AbsoluteSize.Y / 2 + 15, math.cos(a) * 160, math.sin(a) * 160, { grav: 0, drag: 3, life: 0.6, shrink: true });
            }
          });
        });
        title();
      });
    });

    // Everything that keeps moving while the card is up.
    let t = 0;
    let sparkleClock = 0;
    let coinClock = 0;
    conns.push(
      RunService.RenderStepped.Connect((dt) => {
        t += dt;
        raysA.Rotation += dt * 9;
        raysB.Rotation -= dt * 14;
        halo.Rotation += dt * 20;
        card.foil.Rotation = (card.foil.Rotation + dt * 140) % 360;
        glow.Size = UDim2.fromOffset((620 + r * 120) * (1 + math.sin(t * 3) * 0.06), (620 + r * 120) * (1 + math.sin(t * 3) * 0.06));
        // The card bobs and leans a little.
        card.holder.Position = new UDim2(0.5, 0, 0.5, -30 + math.sin(t * 1.6) * 6);
        card.holder.Rotation = math.sin(t * 1.1) * 2;
        // The shine sweeps every two and a half seconds.
        const sweep = (t % 2.5) / 0.8;
        card.shine.Offset = new Vector2(sweep <= 1 ? -1 + sweep * 2 : 1.2, 0);
        // The item turns in its window.
        const cam = card.view?.CurrentCamera;
        if (card.view && cam) {
          const focus = (card.view.FindFirstChildWhichIsA('Model') as Model | undefined)?.GetBoundingBox()[0].Position ?? Vector3.zero;
          const off = cam.CFrame.Position.sub(focus);
          const flat = new Vector3(off.X, 0, off.Z);
          const turned = CFrame.Angles(0, dt * 0.8, 0).mul(flat);
          cam.CFrame = CFrame.lookAt(focus.add(new Vector3(turned.X, off.Y, turned.Z)), focus);
        }
        // Sparkles drifting up around the card.
        sparkleClock -= dt;
        if (sparkleClock <= 0) {
          sparkleClock = 0.09 - r * 0.015;
          const x = (math.random() - 0.5) * 520;
          bits.add(glyph('✦', 10 + math.random() * 16, col.Lerp(WHITE, 0.5 + math.random() * 0.5), Z + 31), x, 170 + math.random() * 60, (math.random() - 0.5) * 30, -90 - math.random() * 80, { grav: 0, drag: 0.4, life: 2.2, spin: (math.random() - 0.5) * 120, shrink: true, fade: true });
        }
        // Legendaries rain gold coins.
        if (r === 3) {
          coinClock -= dt;
          if (coinClock <= 0) {
            coinClock = 0.05;
            const coin = chip(22, 22, Color3.fromRGB(255, 205, 60), Z + 31, 9999);
            make('UIStroke', { Color: Color3.fromRGB(190, 130, 20), Thickness: 3 }, coin);
            make('TextLabel', { BackgroundTransparency: 1, Text: '$', Font: DISPLAY, TextScaled: true, TextColor3: Color3.fromRGB(190, 130, 20), Size: UDim2.fromScale(0.7, 0.7), AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.5), ZIndex: Z + 32 }, coin);
            bits.add(coin, (math.random() - 0.5) * 1200, -420, (math.random() - 0.5) * 60, 200 + math.random() * 200, { grav: 500, drag: 0, life: 2.2, spin: (math.random() - 0.5) * 300, fade: false });
          }
        }
      }),
    );
  };

  const title = () => {
    // The rarity name, letter by letter, then what it is, then the buttons.
    const word = RARITY_NAMES[it.rarity].upper();
    const row = make('Frame', { BackgroundTransparency: 1, Size: UDim2.fromOffset(600, 64), AnchorPoint: new Vector2(0.5, 0), Position: new UDim2(0.5, 0, 0.5, 178), ZIndex: Z + 20 }, stage);
    make('UIListLayout', { FillDirection: Enum.FillDirection.Horizontal, HorizontalAlignment: Enum.HorizontalAlignment.Center, VerticalAlignment: Enum.VerticalAlignment.Center, Padding: new UDim(0, 2) }, row);
    word.split('').forEach((ch, i) => {
      const cell = make('Frame', { BackgroundTransparency: 1, Size: UDim2.fromOffset(40, 64), LayoutOrder: i, ZIndex: Z + 20 }, row);
      const l = make('TextLabel', {
        BackgroundTransparency: 1, Text: ch, Font: DISPLAY, TextScaled: true, TextColor3: col.Lerp(WHITE, 0.15), TextTransparency: 1,
        Size: UDim2.fromScale(1, 1), AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.5), ZIndex: Z + 21,
      }, cell);
      const st = make('UIStroke', { Color: col.Lerp(Color3.fromRGB(0, 0, 0), 0.6), Thickness: 3, Transparency: 1 }, l);
      make('UIGradient', { Color: new ColorSequence(WHITE, Color3.fromRGB(200, 200, 200)), Rotation: 90 }, l);
      const s = make('UIScale', { Scale: 2.4 }, l);
      task.delay(0.35 + i * 0.05, () => {
        if (!alive) return;
        tween(l, new TweenInfo(0.15), { TextTransparency: 0 });
        tween(st, new TweenInfo(0.15), { Transparency: 0 });
        tween(s, new TweenInfo(0.3, Enum.EasingStyle.Back, Enum.EasingDirection.Out), { Scale: 1 });
      });
    });
    const sub = make('TextLabel', {
      BackgroundTransparency: 1, Text: `NEW ${ONE[it.slot]}!`, Font: DISPLAY, TextScaled: true, TextColor3: C.cream, TextTransparency: 1,
      Size: UDim2.fromOffset(400, 24), AnchorPoint: new Vector2(0.5, 0), Position: new UDim2(0.5, 0, 0.5, 244), ZIndex: Z + 20,
    }, stage);
    task.delay(0.35 + word.size() * 0.05 + 0.1, () => alive && tween(sub, new TweenInfo(0.25), { TextTransparency: 0 }));
    task.delay(0.9 + word.size() * 0.05, () => {
      if (!alive) return;
      const equip = button(stage, { Text: 'EQUIP', Size: UDim2.fromOffset(150, 48), AnchorPoint: new Vector2(1, 0), Position: new UDim2(0.5, -8, 0.5, 280), ZIndex: Z + 22 }, C.good);
      const ok = button(stage, { Text: 'NICE!', Size: UDim2.fromOffset(150, 48), Position: new UDim2(0.5, 8, 0.5, 280), ZIndex: Z + 22 });
      for (const b of [equip, ok]) {
        const to = b.Position;
        b.Position = to.add(new UDim2(0, 0, 0, 60));
        tween(b, new TweenInfo(0.3, Enum.EasingStyle.Back, Enum.EasingDirection.Out), { Position: to });
      }
      equip.Activated.Connect(() => {
        remote('Equip').FireServer(it.slot, it.id);
        close();
      });
      ok.Activated.Connect(close);
    });
  };
}
