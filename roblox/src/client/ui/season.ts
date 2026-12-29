import { Players, RunService } from '@rbxts/services';
import { PREMIUM_ROAD, RARITY_NAMES, RARITY_RGB, SEASON, SEASON_ENDS, SEASON_NAME, SEASON_TIERS, item, tierAt, type Item, type ProfileView } from 'shared/cosmetics';
import { itemIcon } from '../cosmetics/icons';
import { BONUS_EVERY, ROAD_LEVELS, nextBonus } from 'shared/wardrobe';
import { C, DISPLAY, TYPE, body, button, calmUi, corner, make, stroke, title, tween, phoneMenus } from './style';
import { drawIcon } from './draw';
import { tooltip } from './kit';
import { PASSES } from 'shared/store';

/**
 * The season road (plan 11.15), drawn as a farm at harvest-moon dusk. The sky fades from
 * indigo to a peach horizon under a huge glowing moon, twinkling stars and drifting clouds;
 * far hills, then a farm with a barn, silo, lit farmhouse and a turning windmill slide past
 * at their own speeds as you scroll, so the scene has depth. A winding dirt road runs through
 * the fields with a stone marker at every step, the road you have travelled lit gold. Each
 * reward hangs on a wooden signpost as a framed card in its rarity's colours; the next one
 * glows and bounces, every fifth step is a feed sack, and the last is the golden crown under
 * turning rays. Your tractor, a chicken at the wheel, headlight on and puffing smoke, drives
 * in and pulls up where you are, wheels rolling with the ground and the body rocking on its
 * springs; parked, the driver looks about. Fireflies drift and wheat sways over the crops.
 */

const H = 486; // height of the road picture
const VW = 1080; // width of the visible window
const STEP = 150;
const X0 = 210;
const RY = 392; // road centre line
const W = X0 * 2 + (SEASON_TIERS - 1) * STEP + 220;
const WHITE = new Color3(1, 1, 1);
const BLACK = new Color3(0, 0, 0);
const rgb = Color3.fromRGB;
const rarityCol = (it: Item) => rgb(RARITY_RGB[it.rarity][0], RARITY_RGB[it.rarity][1], RARITY_RGB[it.rarity][2]);

const roadY = (x: number) => RY + math.sin(x / 170) * 14 + math.sin(x / 61) * 3;
const roadAngle = (x: number) => math.deg(math.atan2(roadY(x + 4) - roadY(x - 4), 8));
const nodeX = (tier: number) => X0 + (tier - 1) * STEP;
/** The start gate, and where the tractor waits before step one (between the gate and the first stone). */
const GATE_X = X0 - 165;
const START_X = X0 - 72;
/** Clouds sit on a layer sliding at this share of the road's speed, and wrap over this width. */
const CLOUD_K = 0.12;
const CLOUD_M = 170;
const CLOUD_SPAN = VW + CLOUD_M * 2;
const WHEAT_X0 = 20;
const WHEAT_STEP = 14;
const GRASS_STEP = 9;

function box(parent: Instance, x: number, y: number, w: number, h: number, color: Color3, props: Partial<WritableInstanceProperties<Frame>> = {}): Frame {
  return make('Frame', { BackgroundColor3: color, BorderSizePixel: 0, Position: UDim2.fromOffset(x, y), Size: UDim2.fromOffset(w, h), ...props }, parent);
}

function blob(parent: Instance, cx: number, cy: number, w: number, h: number, color: Color3, z = 1, alpha = 0): Frame {
  const f = box(parent, cx, cy, w, h, color, { AnchorPoint: new Vector2(0.5, 0.5), ZIndex: z, BackgroundTransparency: alpha });
  corner(f, 9999);
  return f;
}

/** A soft round glow: stacked faint discs, brightest in the middle. */
function glowAt(parent: Instance, cx: number, cy: number, size: number, color: Color3, alpha: number, z = 1): Frame {
  const g = make('Frame', { BackgroundTransparency: 1, Size: UDim2.fromOffset(size, size), AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromOffset(cx, cy), ZIndex: z }, parent);
  const n = 12;
  const each = 1 - (1 - alpha) / 6.5;
  for (let i = 0; i < n; i++) {
    const k = 1 - i / n;
    const d = make('Frame', { BackgroundColor3: color, BackgroundTransparency: each, BorderSizePixel: 0, Size: UDim2.fromScale(k, k), AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.5), ZIndex: z }, g);
    corner(d, 9999);
  }
  return g;
}

function vgrad(f: GuiObject, top: Color3, bottom: Color3): UIGradient {
  return make('UIGradient', { Color: new ColorSequence(top, bottom), Rotation: 90 }, f);
}

// ---------------------------------------------------------------- scenery pieces

function tree(parent: Instance, x: number, base: number, s: number, leaf: Color3, z: number): void {
  box(parent, x, base, 8 * s, 30 * s, rgb(70, 46, 36), { AnchorPoint: new Vector2(0.5, 1), ZIndex: z });
  blob(parent, x, base - 34 * s, 46 * s, 42 * s, leaf, z);
  blob(parent, x - 12 * s, base - 26 * s, 30 * s, 26 * s, leaf.Lerp(BLACK, 0.12), z);
  blob(parent, x + 8 * s, base - 46 * s, 26 * s, 22 * s, leaf.Lerp(WHITE, 0.12), z);
}

function barn(parent: Instance, x: number, base: number, z: number): void {
  const red = rgb(170, 52, 44);
  const roof = box(parent, x, base - 70, 96, 96, rgb(90, 40, 38), { AnchorPoint: new Vector2(0.5, 0.5), Rotation: 45, ZIndex: z });
  roof.Size = UDim2.fromOffset(84, 84);
  const b = box(parent, x, base, 120, 76, red, { AnchorPoint: new Vector2(0.5, 1), ZIndex: z + 1 });
  vgrad(b, red.Lerp(WHITE, 0.08), red.Lerp(BLACK, 0.25));
  stroke(b, rgb(240, 230, 214), 3);
  // Big doors with the white cross.
  const door = box(b, 60, 76, 50, 48, rgb(130, 36, 32), { AnchorPoint: new Vector2(0.5, 1), ZIndex: z + 2 });
  stroke(door, rgb(240, 230, 214), 3);
  for (const r of [40, -40]) box(door, 25, 24, 64, 4, rgb(240, 230, 214), { AnchorPoint: new Vector2(0.5, 0.5), Rotation: r, ZIndex: z + 3 });
  // Hay loft window, lit.
  const loft = box(b, 60, 6, 22, 16, rgb(255, 210, 120), { AnchorPoint: new Vector2(0.5, 0), ZIndex: z + 2 });
  stroke(loft, rgb(240, 230, 214), 2);
  glowAt(parent, x, base - 64, 70, rgb(255, 200, 110), 0.5, z + 2);
  // Silo.
  const silo = box(parent, x + 84, base, 38, 110, rgb(196, 196, 204), { AnchorPoint: new Vector2(0.5, 1), ZIndex: z });
  make('UIGradient', { Color: new ColorSequence([new ColorSequenceKeypoint(0, rgb(150, 150, 170)), new ColorSequenceKeypoint(0.4, rgb(226, 226, 236)), new ColorSequenceKeypoint(1, rgb(130, 130, 150))]) }, silo);
  for (let i = 1; i < 6; i++) box(silo, 0, i * 18, 38, 2, rgb(140, 140, 160), { ZIndex: z });
  blob(parent, x + 84, base - 110, 38, 34, rgb(120, 130, 160), z);
}

function farmhouse(parent: Instance, x: number, base: number, z: number): void {
  const roof = box(parent, x, base - 52, 70, 70, rgb(70, 60, 80), { AnchorPoint: new Vector2(0.5, 0.5), Rotation: 45, ZIndex: z });
  roof.Size = UDim2.fromOffset(62, 62);
  const h = box(parent, x, base, 90, 54, rgb(236, 222, 196), { AnchorPoint: new Vector2(0.5, 1), ZIndex: z + 1 });
  vgrad(h, rgb(244, 232, 210), rgb(190, 170, 150));
  for (const wx of [18, 56]) {
    const win = box(h, wx, 14, 16, 16, rgb(255, 214, 120), { ZIndex: z + 2 });
    stroke(win, rgb(110, 80, 60), 2);
    glowAt(parent, x - 45 + wx + 8, base - 54 + 22, 46, rgb(255, 200, 110), 0.55, z + 2);
  }
  box(h, 38, 54, 14, 24, rgb(110, 70, 46), { AnchorPoint: new Vector2(0, 1), ZIndex: z + 2 });
  box(parent, x + 22, base - 86, 12, 26, rgb(120, 70, 60), { ZIndex: z }); // chimney
}

/** Returns the hub to turn. */
function windmill(parent: Instance, x: number, base: number, z: number): Frame {
  // A tapering tower of stacked courses, lit from the moon's side.
  const shade = new ColorSequence([new ColorSequenceKeypoint(0, rgb(246, 238, 222)), new ColorSequenceKeypoint(0.45, rgb(224, 210, 190)), new ColorSequenceKeypoint(1, rgb(160, 140, 122))]);
  for (let i = 0; i < 4; i++) {
    const seg = box(parent, x, base - i * 29, 30 - i * 4, 31, rgb(226, 214, 196), { AnchorPoint: new Vector2(0.5, 1), ZIndex: z });
    make('UIGradient', { Color: shade }, seg);
    box(seg, 0, 0, 30 - i * 4, 2, rgb(150, 128, 110), { ZIndex: z, BackgroundTransparency: 0.3 });
  }
  const door = box(parent, x, base, 10, 15, rgb(110, 70, 46), { AnchorPoint: new Vector2(0.5, 1), ZIndex: z });
  corner(door, 4);
  const hubY = base - 126;
  const cap = box(parent, x, base - 112, 30, 22, rgb(150, 60, 50), { AnchorPoint: new Vector2(0.5, 1), ZIndex: z });
  corner(cap, 11);
  vgrad(cap, rgb(180, 76, 62), rgb(110, 40, 34));
  const hub = box(parent, x, hubY, 4, 4, WHITE, { BackgroundTransparency: 1, AnchorPoint: new Vector2(0.5, 0.5), ZIndex: z + 1 });
  // Two crossed arms, each centred on the hub so turning the hub swings all four sails around it.
  const L = 74;
  for (let i = 0; i < 2; i++) {
    const arm = box(hub, 2, 2, 14, L * 2, WHITE, { BackgroundTransparency: 1, AnchorPoint: new Vector2(0.5, 0.5), Rotation: i * 90, ZIndex: z + 1 });
    box(arm, 7, L, 3, L * 2, rgb(96, 72, 60), { AnchorPoint: new Vector2(0.5, 0.5), ZIndex: z + 1 }); // the spar
    for (const side of [0, 1]) {
      // A lattice sail on the trailing side of the spar (opposite sides at each end, like a pinwheel).
      const sail = box(arm, side === 0 ? 14 : 0, side === 0 ? 0 : L * 2, 11, L - 10, rgb(236, 226, 210), { AnchorPoint: new Vector2(0.5, side), ZIndex: z + 1 });
      stroke(sail, rgb(120, 96, 84), 1);
      for (let k = 1; k < 5; k++) box(sail, 0, (k * (L - 10)) / 5, 11, 1, rgb(150, 120, 100), { ZIndex: z + 1 });
    }
  }
  blob(parent, x, hubY, 10, 10, rgb(80, 60, 60), z + 2);
  return hub;
}

interface Cloud {
  f: Frame;
  x: number;
  y: number;
  speed: number;
}

function cloud(parent: Instance, cx: number, cy: number, s: number): Frame {
  const c = box(parent, cx, cy, 10, 10, WHITE, { BackgroundTransparency: 1, AnchorPoint: new Vector2(0.5, 0.5), ZIndex: 3 });
  // A flat shadowed underside first, then the puffs on top, so no puff's own shading cuts across another.
  const under = blob(c, 5 + 2 * s, 5 + 14 * s, 150 * s, 24 * s, rgb(150, 104, 150), 3);
  vgrad(under, rgb(186, 128, 164), rgb(130, 92, 140));
  for (const [dx, dy, w, h] of [[-42, 4, 66, 36], [42, 2, 64, 38], [0, -8, 82, 54], [-14, -16, 44, 34]] as const) {
    const p = blob(c, 5 + dx * s, 5 + dy * s, w * s, h * s, WHITE, 3);
    vgrad(p, rgb(255, 214, 200), rgb(206, 150, 178));
  }
  return c;
}

function hay(parent: Instance, x: number, y: number, z: number): void {
  const b = blob(parent, x, y, 46, 34, rgb(232, 190, 96), z);
  b.FindFirstChildOfClass('UICorner')!.CornerRadius = new UDim(0, 14);
  vgrad(b, rgb(246, 210, 120), rgb(190, 140, 60));
  stroke(b, rgb(160, 112, 50), 2);
  for (const dx of [-12, 0, 12]) box(b, 23 + dx, 4, 2, 26, rgb(176, 130, 60), { ZIndex: z });
}

function pumpkin(parent: Instance, x: number, y: number, s: number, z: number): void {
  for (const [dx, w] of [[-8, 18], [8, 18], [0, 20]] as const) {
    const p = blob(parent, x + dx * s, y, w * s, 22 * s, rgb(236, 128, 40), z);
    vgrad(p, rgb(255, 160, 60), rgb(200, 90, 30));
  }
  box(parent, x, y - 11 * s, 4 * s, 7 * s, rgb(90, 120, 50), { AnchorPoint: new Vector2(0.5, 1), Rotation: 12, ZIndex: z });
}

export function sackIcon(parent: Instance, size: number, z: number, n: number): void {
  const s = size / 100;
  const holder = box(parent, size / 2, size / 2, size, size, WHITE, { BackgroundTransparency: 1, AnchorPoint: new Vector2(0.5, 0.5), ZIndex: z });
  for (let i = 0; i < 7; i++) box(holder, 50 * s + (i - 3) * 5 * s, 22 * s, 3 * s, 18 * s, rgb(246, 212, 120), { AnchorPoint: new Vector2(0.5, 1), Rotation: (i - 3) * 12, ZIndex: z });
  const neck = box(holder, 50 * s, 30 * s, 34 * s, 16 * s, rgb(184, 144, 92), { AnchorPoint: new Vector2(0.5, 1), ZIndex: z });
  corner(neck, 6);
  const bag = box(holder, 50 * s, 96 * s, 74 * s, 70 * s, rgb(196, 156, 104), { AnchorPoint: new Vector2(0.5, 1), ZIndex: z + 1 });
  corner(bag, math.floor(28 * s));
  stroke(bag, rgb(128, 92, 54), 2);
  vgrad(bag, rgb(226, 190, 136), rgb(150, 110, 66));
  box(holder, 50 * s, 30 * s, 42 * s, 7 * s, C.barn, { AnchorPoint: new Vector2(0.5, 0.5), ZIndex: z + 2 });
  const t = make('TextLabel', {
    BackgroundTransparency: 1, Text: 'FEED', Font: DISPLAY, TextScaled: true, TextColor3: C.barn, Rotation: -6,
    Size: UDim2.fromOffset(50 * s, 22 * s), AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromOffset(37 * s, 30 * s), ZIndex: z + 2,
  }, bag);
  t.TextTransparency = 0.1;
  if (n > 1) {
    const badge = blob(holder, 84 * s, 80 * s, 34 * s, 34 * s, C.barn, z + 3);
    stroke(badge, C.cream, 2);
    title(badge, { Text: `×${n}`, Size: UDim2.fromScale(0.8, 0.7), AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.5), ZIndex: z + 4, TextStrokeTransparency: 1 });
  }
}

// ---------------------------------------------------------------- the tractor

interface Tractor {
  root: Frame;
  /** Cab, hood and fender: they ride on the springs while the wheels stay on the road. */
  sprung: Frame[];
  rear: Frame;
  front: Frame;
  rearR: number;
  frontR: number;
  beam: Frame;
  /** The driver's head and the parts that move as she looks around. */
  head: Frame;
  beak: Frame;
  wattle: Frame;
  comb: Frame;
  eyes: [Frame, Frame];
  /** Top of the exhaust stack, in the tractor's own 110×90 box. */
  exhaust: Vector2;
}

const TW = 110;
const TH = 90;

function buildTractor(parent: Instance, z: number): Tractor {
  const root = box(parent, 0, 0, TW, TH, WHITE, { BackgroundTransparency: 1, AnchorPoint: new Vector2(0.5, 1), ZIndex: z });
  const red = rgb(214, 54, 44);
  const redDark = rgb(110, 26, 22);
  // A soft shadow on the road, then the sprung body behind the wheels, the wheels, and the fender in front.
  blob(root, 58, TH - 1, 116, 12, BLACK, 1, 0.6);
  const back = box(root, 0, 0, TW, TH, WHITE, { BackgroundTransparency: 1, ZIndex: 2 });
  const fore = box(root, 0, 0, TW, TH, WHITE, { BackgroundTransparency: 1, ZIndex: 4 });

  // Headlight beam reaching down the road.
  const beam = box(back, 104, 44, 170, 40, rgb(255, 236, 170), { AnchorPoint: new Vector2(0, 0.5), ZIndex: 1 });
  make('UIGradient', { Transparency: new NumberSequence([new NumberSequenceKeypoint(0, 0.5), new NumberSequenceKeypoint(0.7, 0.88), new NumberSequenceKeypoint(1, 1)]) }, beam);
  corner(beam, 20);
  // Exhaust stack with a cap, behind the hood.
  box(back, 73, 32, 6, 28, rgb(70, 70, 76), { AnchorPoint: new Vector2(0.5, 1), ZIndex: 1 });
  const capT = box(back, 73, 6, 10, 4, rgb(46, 46, 52), { AnchorPoint: new Vector2(0.5, 0.5), ZIndex: 1 });
  corner(capT, 2);
  // Cab with a window and a roof.
  const cab = box(back, 14, 10, 46, 46, red.Lerp(BLACK, 0.1), { ZIndex: 2 });
  corner(cab, 6);
  vgrad(cab, red.Lerp(WHITE, 0.05), red.Lerp(BLACK, 0.3));
  stroke(cab, redDark, 2);
  const glass = box(cab, 8, 6, 30, 22, rgb(170, 220, 240), { ZIndex: 3 });
  corner(glass, 4);
  make('UIGradient', { Color: new ColorSequence(rgb(220, 244, 255), rgb(120, 180, 210)), Rotation: 60 }, glass);
  // The driver: a chicken, kept inside the window (a turned tractor cannot clip, so nothing may stick out).
  const bodyC = blob(glass, 12, 18, 16, 8, WHITE, 4);
  vgrad(bodyC, WHITE, rgb(220, 220, 228));
  const wing = blob(glass, 19, 17, 8, 4, rgb(236, 236, 240), 5);
  wing.Rotation = -18;
  const wheelC = box(glass, 25, 15, 3, 10, rgb(50, 40, 40), { AnchorPoint: new Vector2(0.5, 0.5), Rotation: 18, ZIndex: 6 });
  corner(wheelC, 1);
  const head = box(glass, 13, 10, 14, 14, WHITE, { BackgroundTransparency: 1, AnchorPoint: new Vector2(0.5, 0.5), ZIndex: 4 });
  const comb = box(head, 7, 1, 11, 6, WHITE, { BackgroundTransparency: 1, AnchorPoint: new Vector2(0.5, 0.5), ZIndex: 4 });
  for (const [cx, cy, d] of [[2.5, 3.5, 5], [5.5, 2.5, 6], [8.5, 3.5, 5]] as const) blob(comb, cx, cy, d, d, rgb(230, 50, 40), 4);
  const ball = blob(head, 7, 7, 13, 13, WHITE, 5);
  vgrad(ball, WHITE, rgb(222, 222, 230));
  const wattle = blob(head, 12, 12, 3, 5, rgb(230, 50, 40), 6);
  const beak = box(head, 14, 8, 5, 5, rgb(255, 180, 40), { AnchorPoint: new Vector2(0.5, 0.5), Rotation: 45, ZIndex: 7 });
  const eyes: [Frame, Frame] = [blob(head, 10, 6, 3, 3, BLACK, 7), blob(head, 10, 6, 3, 3, BLACK, 7)];
  // A glint on the glass, over the driver.
  box(glass, 23, 1, 3, 14, WHITE, { BackgroundTransparency: 0.65, Rotation: 25, ZIndex: 8 });
  const roofBar = box(back, 8, 6, 58, 8, rgb(60, 40, 36), { ZIndex: 3 });
  corner(roofBar, 3);
  // Hood, grille and headlamp.
  const hood = box(back, 54, 30, 50, 30, red, { ZIndex: 2 });
  corner(hood, 8);
  vgrad(hood, red.Lerp(WHITE, 0.15), red.Lerp(BLACK, 0.2));
  stroke(hood, redDark, 2);
  for (let i = 0; i < 3; i++) box(hood, 40, 7 + i * 7, 8, 3, rgb(60, 40, 36), { ZIndex: 3 });
  glowAt(back, 104, 44, 36, rgb(255, 236, 170), 0.4, 3);
  blob(back, 103, 44, 10, 10, rgb(255, 244, 200), 3);
  // Wheels: a big rear one and a small front one, with spokes so they can be seen turning.
  const wheel = (cx: number, cy: number, d: number) => {
    const w = blob(root, cx, cy, d, d, rgb(36, 32, 32), 3);
    stroke(w, rgb(20, 18, 18), 3);
    // Tread bumps first, so the hub sits over them.
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * math.pi * 2;
      box(w, d / 2 + (math.cos(a) * d) / 2, d / 2 + (math.sin(a) * d) / 2, 6, 6, rgb(36, 32, 32), { AnchorPoint: new Vector2(0.5, 0.5), Rotation: math.deg(a), ZIndex: 3 });
    }
    const hub = blob(w, d / 2, d / 2, d * 0.55, d * 0.55, rgb(250, 196, 50), 4);
    stroke(hub, rgb(170, 120, 20), 2);
    for (let i = 0; i < 3; i++) box(hub, d * 0.275, d * 0.275, d * 0.5, 3, rgb(170, 120, 20), { AnchorPoint: new Vector2(0.5, 0.5), Rotation: i * 60, ZIndex: 5 });
    blob(hub, d * 0.275, d * 0.275, 7, 7, rgb(90, 60, 20), 6);
    return w;
  };
  const rear = wheel(32, 64, 50);
  const front = wheel(88, 74, 30);
  // Fender over the big wheel, riding with the body.
  const fender = box(fore, 32, 40, 60, 12, red.Lerp(BLACK, 0.2), { AnchorPoint: new Vector2(0.5, 0.5), ZIndex: 1 });
  corner(fender, 6);
  stroke(fender, redDark, 2);
  return { root, sprung: [back, fore], rear, front, rearR: 25, frontR: 15, beam, head, beak, wattle, comb, eyes, exhaust: new Vector2(73, 4) };
}

// ---------------------------------------------------------------- reward cards

interface Live {
  shimmer: UIGradient[];
  pulse?: { glow: Frame; arrow: Frame; card: Frame; base: number; height: number };
  rays?: Frame;
  /** Cards waiting to be opened: they bob until they are (AAA audit 9.11). */
  ready: { card: GuiObject; base: number; p: number }[];
}

/** What pressing things on the road does, set by the Locker. */
export interface RoadActions {
  /** Look at a step's reward on your hero (AAA audit 9.9). */
  look: (tier: number) => void;
  /** Open a waiting reward: its step, or every one. */
  claim: (tier: number | 'all') => void;
}

function rewardCard(layer: Instance, tier: number, got: boolean, nextUp: boolean, live: Live, waiting: boolean, act: RoadActions, at?: { x: number; y: number }): void {
  const r = SEASON[tier - 1];
  const x = at ? at.x : nodeX(tier);
  const y = at ? at.y : roadY(x);
  const grand = tier === SEASON_TIERS;
  const sack = r.sacks !== undefined && !grand;
  const it = r.item !== undefined ? item(r.item) : undefined;
  const cw = grand ? 150 : 120;
  // Room for a name on two lines (AAA audit 9.10).
  const ch = grand ? 202 : 170;
  const lift = at ? 26 : grand ? 62 : 50 + (tier % 2) * 18; // alternate heights so the row has rhythm
  const bottom = y - lift;
  const col = grand ? rgb(255, 200, 60) : sack ? rgb(214, 170, 80) : it ? rarityCol(it) : C.hay;

  // Post down to the road.
  const post = box(layer, x, y - 18, 10, lift, rgb(96, 62, 38), { AnchorPoint: new Vector2(0.5, 1), ZIndex: 6 });
  vgrad(post, rgb(130, 86, 52), rgb(70, 44, 28));
  // Grand prize: turning rays and a glow behind.
  if (grand) {
    glowAt(layer, x, bottom - ch / 2, 420, rgb(255, 210, 90), 0.2, 5);
    const hub = box(layer, x, bottom - ch / 2, 2, 2, WHITE, { BackgroundTransparency: 1, AnchorPoint: new Vector2(0.5, 0.5), ZIndex: 5 });
    for (let i = 0; i < 12; i++) {
      const ray = box(hub, 1, 1, i % 2 === 0 ? 40 : 18, 520, rgb(255, 226, 130), { AnchorPoint: new Vector2(0.5, 0.5), Rotation: i * 15, ZIndex: 5 });
      make('UIGradient', { Rotation: 90, Transparency: new NumberSequence([new NumberSequenceKeypoint(0, 1), new NumberSequenceKeypoint(0.5, 0.45), new NumberSequenceKeypoint(1, 1)]) }, ray);
    }
    live.rays = hub;
  }
  let glow: Frame | undefined;
  if (nextUp) glow = glowAt(layer, x, bottom - ch / 2, 300, col.Lerp(WHITE, 0.3), 0.3, 6);

  const card = box(layer, x, bottom, cw, ch, C.wood, { AnchorPoint: new Vector2(0.5, 1), ZIndex: 7 });
  corner(card, 14);
  vgrad(card, rgb(150, 98, 58), rgb(96, 62, 38));
  const edge = stroke(card, col, grand ? 5 : 3);
  if (grand || (it && it.rarity >= 2)) {
    const g = make('UIGradient', {
      Color: new ColorSequence([
        new ColorSequenceKeypoint(0, col), new ColorSequenceKeypoint(0.25, col.Lerp(WHITE, 0.8)),
        new ColorSequenceKeypoint(0.5, col), new ColorSequenceKeypoint(0.75, col.Lerp(WHITE, 0.8)), new ColorSequenceKeypoint(1, col),
      ]),
    }, edge);
    live.shimmer.push(g);
  }
  // Inner panel in the rarity's colours.
  const inner = box(card, cw / 2, 8, cw - 16, ch - 58, col, { AnchorPoint: new Vector2(0.5, 0), ZIndex: 8, ClipsDescendants: true });
  corner(inner, 9);
  make('UIGradient', {
    Color: new ColorSequence([new ColorSequenceKeypoint(0, col.Lerp(WHITE, 0.55)), new ColorSequenceKeypoint(0.6, col), new ColorSequenceKeypoint(1, col.Lerp(BLACK, 0.35))]),
    Rotation: 90,
  }, inner);
  glowAt(inner, (cw - 16) / 2, (ch - 58) / 2 + 4, cw * 1.1, WHITE, 0.35, 8);
  // Rarity strip at the top.
  const label = grand ? 'GRAND PRIZE' : sack ? 'FEED SACK' : it ? RARITY_NAMES[it.rarity].upper() : '';
  const strip = box(inner, 0, 0, cw - 16, at ? 22 : 18, col.Lerp(BLACK, 0.45), { BackgroundTransparency: 0.25, ZIndex: 9 });
  body(strip, { Text: label, Size: new UDim2(1, -8, 1, -4), AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.5), ZIndex: 10, TextColor3: C.cream });
  // The picture.
  const ps = grand ? 104 : 84;
  const pic = box(inner, (cw - 16) / 2, 20 + (ch - 78 - ps) / 2, ps, ps, WHITE, { BackgroundTransparency: 1, AnchorPoint: new Vector2(0.5, 0), ZIndex: 10 });
  if (it && !sack) itemIcon(pic, it, ps);
  if (sack) sackIcon(pic, ps, 10, r.sacks ?? 1);
  if (grand) {
    const extra = box(inner, cw - 30, ch - 80, 36, 36, WHITE, { BackgroundTransparency: 1, AnchorPoint: new Vector2(0.5, 0.5), ZIndex: 12 });
    sackIcon(extra, 36, 12, 3);
  }
  for (const d of pic.GetDescendants()) if (d.IsA('GuiObject')) d.ZIndex = math.max(d.ZIndex, 10);
  // Name plank.
  const plank = box(card, cw / 2, ch - 7, cw - 12, 42, C.cream, { AnchorPoint: new Vector2(0.5, 1), ZIndex: 9 });
  corner(plank, 6);
  vgrad(plank, C.cream, C.creamDark);
  stroke(plank, rgb(96, 62, 38), 2);
  const name = grand ? 'Golden Crown' : sack ? (r.sacks! > 1 ? `${r.sacks} Feed Sacks` : 'Feed Sack') : it ? it.name : '';
  // Every name one size, over two lines when it's long (AAA audit 9.10).
  body(plank, { Text: name, Size: new UDim2(1, -8, 1, -6), AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.5), ZIndex: 10, TextColor3: C.dark, TextScaled: false, TextSize: 16, TextWrapped: true, LineHeight: 0.92 });
  // Nails.
  for (const nx of [10, cw - 10]) blob(card, nx, 10, 6, 6, rgb(200, 190, 170), 9);

  // The whole card is a button: open it if it's waiting, otherwise see it on your hero.
  const press = make('TextButton', { Text: '', BackgroundTransparency: 1, Size: UDim2.fromScale(1, 1), ZIndex: 16 }, card);
  press.Activated.Connect(() => (waiting ? act.claim(tier) : act.look(tier)));
  tooltip(press, () => (waiting ? `Open your ${name}` : it && !sack ? `See ${name} on your hero` : 'What a feed sack can hold'));
  if (waiting) {
    const open = box(card, cw / 2, -14, 92, 30, C.reward, { AnchorPoint: new Vector2(0.5, 0), ZIndex: 14 });
    corner(open, 15);
    stroke(open, C.cream, 2);
    title(open, { Text: 'OPEN!', Size: new UDim2(1, -10, 1, -6), AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.5), ZIndex: 15, TextColor3: C.dark, TextStrokeTransparency: 1 });
    glowAt(layer, x, bottom - ch / 2, 280, C.reward.Lerp(WHITE, 0.3), 0.35, 6);
    live.ready.push({ card, base: bottom, p: tier });
  } else if (got) {
    const tick = blob(card, cw - 6, 4, 32, 32, C.reward, 13);
    stroke(tick, C.cream, 3);
    drawIcon(tick, 'check', 22, C.light).ZIndex = 14;
  } else if (!nextUp) {
    const dim = box(card, 0, 0, cw, ch, rgb(30, 20, 50), { BackgroundTransparency: 0.72, ZIndex: 12 });
    corner(dim, 14);
    // Locked: a tag saying the step it unlocks at, not just a padlock (UI audit C46).
    const lock = box(card, cw - 4, -16, 78, 26, rgb(60, 46, 70), { AnchorPoint: new Vector2(1, 0), ZIndex: 13 });
    corner(lock, 13);
    stroke(lock, C.cream, 2);
    const pad = drawIcon(lock, 'lock', 16, C.cream, rgb(60, 46, 70));
    pad.Position = UDim2.fromOffset(16, 13);
    title(lock, { Text: `STEP ${tier}`, Position: UDim2.fromOffset(26, 3), Size: new UDim2(1, -32, 1, -6), TextScaled: false, TextSize: 14, TextColor3: C.cream, ZIndex: 14 });
  }
  if (nextUp && glow) {
    const arrow = box(layer, x, bottom - ch - 14, 90, 30, C.hay, { AnchorPoint: new Vector2(0.5, 1), ZIndex: 14 });
    corner(arrow, 15);
    stroke(arrow, C.dark, 2);
    title(arrow, { Text: 'NEXT ▼', Size: new UDim2(1, -10, 1, -6), AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.5), ZIndex: 15, TextColor3: C.dark, TextStrokeTransparency: 1 });
    live.pulse = { glow, arrow, card, base: bottom, height: ch };
  }
}

// ---------------------------------------------------------------- the road

/**
 * The road on a phone (launch audit): the same reward cards at full size on one row to slide along,
 * without the painted farm, which would have to shrink until its words couldn't be read.
 */
function phoneRoad(parent: Frame, v: ProfileView, act: RoadActions, tier: number): void {
  const LEFT = Enum.TextXAlignment.Left;
  const left = math.max(0, math.ceil((SEASON_ENDS - os.time()) / 86400));
  const after = math.max(0, v.level - ROAD_LEVELS);
  const waiting = v.profile.waiting;
  title(parent, { Text: SEASON_NAME.upper(), TextXAlignment: LEFT, Size: UDim2.fromOffset(330, 26), Position: UDim2.fromOffset(4, 0), TextColor3: C.hay });
  title(parent, { Text: after > 0 ? `BONUS LEVEL ${after}` : `STEP ${tier} / ${SEASON_TIERS}`, TextXAlignment: Enum.TextXAlignment.Right, Size: UDim2.fromOffset(160, 24), AnchorPoint: new Vector2(1, 0), Position: new UDim2(1, -4, 0, 0), TextColor3: C.hay });
  const toGo = math.max(1, math.ceil((v.need - v.into) / 300));
  body(parent, {
    Text: `${v.level >= ROAD_LEVELS ? `Road finished! Next bonus sack at level ${nextBonus(v.level)}` : `Next step in about ${toGo} match${toGo === 1 ? '' : 'es'}`}  ·  ${left > 0 ? `Ends in ${left} day${left === 1 ? '' : 's'}` : 'Season over'}`,
    TextXAlignment: LEFT, TextScaled: false, TextSize: TYPE.body, Size: UDim2.fromOffset(500, 20), Position: UDim2.fromOffset(4, 28), TextColor3: C.cream,
  });
  const gap = 134;
  const x0 = 78;
  const wide = x0 * 2 + (SEASON_TIERS - 1) * gap + 30;
  const view = make('Frame', { BackgroundColor3: WHITE, BorderSizePixel: 0, ClipsDescendants: true, Position: UDim2.fromOffset(0, 54), Size: new UDim2(1, 0, 1, -54) }, parent);
  corner(view, 12);
  make('UIGradient', { Color: new ColorSequence([new ColorSequenceKeypoint(0, rgb(52, 46, 108)), new ColorSequenceKeypoint(0.7, rgb(196, 118, 130)), new ColorSequenceKeypoint(1, rgb(244, 176, 116))]), Rotation: 90 }, view);
  const scroll = make('ScrollingFrame', {
    BackgroundTransparency: 1, BorderSizePixel: 0, Size: UDim2.fromScale(1, 1), CanvasSize: UDim2.fromOffset(wide, 0), ScrollingDirection: Enum.ScrollingDirection.X,
    ScrollBarThickness: 5, ScrollBarImageColor3: C.hay, ElasticBehavior: Enum.ElasticBehavior.Never, ZIndex: 6,
  }, view);
  // The road the cards stand on, gold as far as you have come.
  const floor = 248;
  const live: Live = { shimmer: [], ready: [] };
  box(scroll, 0, floor - 14, wide, 24, rgb(150, 108, 70), { ZIndex: 6 });
  if (tier > 0) box(scroll, 0, floor - 14, x0 + (tier - 1) * gap + 20, 24, rgb(255, 206, 70), { ZIndex: 6 });
  for (let t = 1; t <= SEASON_TIERS; t++) rewardCard(scroll, t, t <= tier, t === tier + 1, live, waiting.includes(`t${t}`), act, { x: x0 + (t - 1) * gap + (t === SEASON_TIERS ? 15 : 0), y: floor });
  const home = () => {
    const k = scroll.AbsoluteCanvasSize.X / wide;
    if (k > 0) scroll.CanvasPosition = new Vector2(math.max(0, (x0 + (math.max(tier, 1) - 1) * gap - 200) * k), 0);
  };
  home();
  // The real size only arrives after layout.
  task.delay(0.1, () => scroll.Parent && home());
  if (waiting.size() > 0) {
    const all = button(parent, { Text: waiting.size() > 1 ? `CLAIM ALL ${waiting.size()}` : 'OPEN REWARD', AnchorPoint: new Vector2(1, 0), Position: new UDim2(1, -170, 0, 2), Size: UDim2.fromOffset(160, 42) }, C.reward);
    all.Activated.Connect(() => act.claim('all'));
  }
  let t = 0;
  const conn = RunService.RenderStepped.Connect((dt) => {
    if (!scroll.Parent) return conn.Disconnect();
    if (calmUi()) return;
    t += math.min(dt, 0.1);
    for (const r of live.ready) r.card.Position = UDim2.fromOffset(r.card.Position.X.Offset, r.base - (math.sin(t * 3 + r.p) * 0.5 + 0.5) * 5);
    for (const g of live.shimmer) g.Rotation = (t * 120) % 360;
  });
}

export function seasonRoad(parent: Frame, v: ProfileView, act: RoadActions): void {
  const dev = RunService.IsStudio() ? Players.LocalPlayer.GetAttribute('DevTier') : undefined;
  const tier = typeIs(dev, 'number') ? dev : tierAt(v.level);
  if (phoneMenus()) return phoneRoad(parent, v, act, tier);
  title(parent, { Text: SEASON_NAME.upper(), TextXAlignment: Enum.TextXAlignment.Left, Size: UDim2.fromOffset(600, 30), Position: UDim2.fromOffset(4, 0), TextColor3: C.hay });
  // When it ends, and the Golden Road (launch phase 8, items 26 and 168).
  const left = math.max(0, math.ceil((SEASON_ENDS - os.time()) / 86400));
  body(parent, {
    Text: `${left > 0 ? `Ends in ${left} day${left === 1 ? '' : 's'}` : 'Season over'}${v.seasonPass ? '  ·  Golden Road: on' : ''}`,
    // Left of STEP x / 40, not under it (UI audit C45).
    TextXAlignment: Enum.TextXAlignment.Right, Size: UDim2.fromOffset(300, 22), AnchorPoint: new Vector2(1, 0), Position: new UDim2(1, -216, 0, 6), TextColor3: C.hay,
  });
  // How far the next step is, in matches (UX audit P12): about 300 XP a match.
  const toGo = math.max(1, math.ceil((v.need - v.into) / 300));
  const after = math.max(0, v.level - ROAD_LEVELS);
  const waiting = v.profile.waiting;
  body(parent, { Text: v.level >= ROAD_LEVELS ? `You finished the road! A bonus feed sack every ${BONUS_EVERY} levels: the next at level ${nextBonus(v.level)}.` : `Every level moves your tractor one step. Next step in about ${toGo} match${toGo === 1 ? '' : 'es'}. Press a reward to see it on your hero.`, TextXAlignment: Enum.TextXAlignment.Left, TextScaled: false, TextSize: TYPE.body, Size: UDim2.fromOffset(740, 20), Position: UDim2.fromOffset(4, 36), TextColor3: C.cream });
  // Progress along the season, top right.
  title(parent, { Text: after > 0 ? `BONUS LEVEL ${after}` : `STEP ${tier} / ${SEASON_TIERS}`, TextXAlignment: Enum.TextXAlignment.Right, Size: UDim2.fromOffset(200, 26), AnchorPoint: new Vector2(1, 0), Position: new UDim2(1, -4, 0, 2), TextColor3: C.hay });
  const bar = box(parent, 0, 36, 320, 16, C.woodDark, { AnchorPoint: new Vector2(1, 0), Position: new UDim2(1, -4, 0, 38) });
  corner(bar, 8);
  stroke(bar, C.dark, 2);
  const fill = box(bar, 0, 0, 0, 16, C.hay, { Size: UDim2.fromScale(after > 0 ? math.max((after % BONUS_EVERY) / BONUS_EVERY, 0.02) : math.max(tier / SEASON_TIERS, 0.02), 1) });
  corner(fill, 8);
  vgrad(fill, rgb(255, 236, 140), C.hayDark);
  for (let i = 1; i < 8; i++) box(bar, 0, 0, 2, 16, C.dark, { Position: new UDim2(i / 8, -1, 0, 0), BackgroundTransparency: 0.6 });

  // The picture: background layers that slide at their own speed, the scrolling road, and a frame on top.
  const view = box(parent, 0, 66, VW, H, rgb(40, 40, 90), { ClipsDescendants: true });
  corner(view, 12);
  // The Golden Road's rewards beside the free ones (UX audit P24), once it's on sale.
  if (PASSES.some((p) => p.key === 'seasonPass' && p.id !== 0)) {
    const strip = box(parent, 0, 0, 0, 40, C.pill, { AutomaticSize: Enum.AutomaticSize.X, Position: UDim2.fromOffset(12, 74), ZIndex: 40, BackgroundTransparency: 0.15 });
    corner(strip, 12);
    stroke(strip, C.hay, 1.5, 0.3);
    make('UIPadding', { PaddingLeft: new UDim(0, 12), PaddingRight: new UDim(0, 8) }, strip);
    make('UIListLayout', { FillDirection: Enum.FillDirection.Horizontal, VerticalAlignment: Enum.VerticalAlignment.Center, Padding: new UDim(0, 6), SortOrder: Enum.SortOrder.LayoutOrder }, strip);
    body(strip, { Text: v.seasonPass ? 'GOLDEN ROAD: YOURS' : 'GOLDEN ROAD ADDS', AutomaticSize: Enum.AutomaticSize.X, Size: UDim2.fromOffset(0, 20), TextScaled: false, TextSize: 15, TextColor3: C.hay, ZIndex: 41, LayoutOrder: 0 });
    PREMIUM_ROAD.forEach((r, i) => {
      const it = r.item !== undefined ? item(r.item) : undefined;
      if (!it) return;
      const pic = box(strip, 0, 0, 30, 30, rgb(RARITY_RGB[it.rarity][0], RARITY_RGB[it.rarity][1], RARITY_RGB[it.rarity][2]).Lerp(C.pill, 0.5), { LayoutOrder: i + 1, ZIndex: 41 });
      corner(pic, 6);
      itemIcon(pic, it, 30);
    });
  }
  const layers: { f: Frame; k: number; drift?: number }[] = [];
  const layer = (k: number, z: number) => {
    const f = box(view, 0, 0, VW + k * W + 40, H, WHITE, { BackgroundTransparency: 1, ZIndex: z });
    layers.push({ f, k });
    return f;
  };
  // Sky.
  const sky = box(view, 0, 0, VW, H, WHITE, { ZIndex: 1 });
  make('UIGradient', {
    Color: new ColorSequence([
      new ColorSequenceKeypoint(0, rgb(34, 34, 86)),
      new ColorSequenceKeypoint(0.22, rgb(80, 60, 130)),
      new ColorSequenceKeypoint(0.4, rgb(196, 110, 140)),
      new ColorSequenceKeypoint(0.52, rgb(255, 170, 110)),
      new ColorSequenceKeypoint(0.62, rgb(255, 214, 150)),
      new ColorSequenceKeypoint(1, rgb(255, 214, 150)),
    ]),
    Rotation: 90,
  }, sky);
  // Stars and the harvest moon, barely moving.
  const far = layer(0.04, 2);
  const stars: { f: Frame; p: number }[] = [];
  for (let i = 0; i < 90; i++) {
    const s = 1.5 + (i % 3);
    const st = blob(far, (i * 137.5) % (VW + 0.04 * W), 6 + ((i * 61) % 120), s, s, rgb(255, 250, 230), 2);
    stars.push({ f: st, p: i * 1.7 });
  }
  const moonX = 700;
  glowAt(far, moonX, 96, 420, rgb(255, 190, 120), 0.35, 2);
  glowAt(far, moonX, 96, 230, rgb(255, 230, 170), 0.15, 2);
  const moon = blob(far, moonX, 96, 124, 124, rgb(255, 226, 160), 2);
  make('UIGradient', { Color: new ColorSequence(rgb(255, 240, 200), rgb(250, 190, 110)), Rotation: 45 }, moon);
  for (const [cx, cy, d] of [[40, 44, 22], [80, 70, 16], [56, 92, 12], [86, 36, 10], [30, 76, 9]] as const) blob(moon, cx, cy, d, d, rgb(232, 180, 110), 2, 0.4);
  // Clouds drifting across.
  const cloudLayer = layer(CLOUD_K, 3);
  // They wrap around just outside the window, wherever it is scrolled to, so the sky never runs out of them.
  const clouds: Cloud[] = [];
  for (let i = 0; i < 7; i++) {
    const x = (i + 0.3 * (i % 2)) * (CLOUD_SPAN / 7);
    const y = 54 + ((i * 47) % 100);
    clouds.push({ f: cloud(cloudLayer, x, y, 0.7 + (i % 3) * 0.22), x, y, speed: 6 + (i % 3) * 2.5 });
  }
  // Far hills, misty purple.
  const hills1 = layer(0.22, 4);
  for (let x = -100; x < VW + 0.22 * W + 200; x += 230) {
    const hgt = 120 + ((x * 7) % 60);
    const h = blob(hills1, x, 290, 380, hgt * 2, rgb(130, 100, 150), 4);
    vgrad(h, rgb(150, 112, 160), rgb(110, 90, 140));
  }
  // Near hills with the farm on them.
  const hills2 = layer(0.5, 5);
  const hillsW = VW + 0.5 * W + 200;
  for (let x = -100; x < hillsW; x += 300) {
    const h = blob(hills2, x, 330, 460, 200 + ((x * 3) % 50), rgb(90, 130, 80), 5);
    vgrad(h, rgb(120, 156, 90), rgb(70, 110, 64));
  }
  const mills: Frame[] = [];
  for (let x = 160; x < hillsW; x += 900) {
    barn(hills2, x, 262, 6);
    farmhouse(hills2, x + 330, 262, 6);
    mills.push(windmill(hills2, x + 560, 262, 6));
    // Trees in the gaps between the buildings, never over them: two groves per farm.
    [140, 180, 222, 252, 672, 712, 756, 800].forEach((dx, k) => tree(hills2, x + dx, 262 + (k % 2) * 6, 0.8 + (k % 3) * 0.2, rgb(70, 110, 70).Lerp(rgb(96, 124, 70), (k % 2) * 0.5), 6));
  }

  // The scrolling ground with the road, rewards and tractor.
  const scroll = make('ScrollingFrame', {
    BackgroundTransparency: 1, BorderSizePixel: 0, Size: UDim2.fromScale(1, 1), CanvasSize: UDim2.fromOffset(W, 0),
    ScrollingDirection: Enum.ScrollingDirection.X, ScrollBarThickness: 8, ScrollBarImageColor3: C.hay, ElasticBehavior: Enum.ElasticBehavior.Never, ZIndex: 6,
  }, view);
  const ground = box(scroll, 0, 270, W, H - 270, rgb(110, 150, 70), { ZIndex: 6 });
  vgrad(ground, rgb(150, 170, 90), rgb(76, 120, 56));
  // Field furrows: long rows that get wider and darker toward the front.
  for (let i = 0; i < 9; i++) {
    const yy = 278 + i * i * 2.6;
    box(scroll, 0, yy, W, 2 + i * 0.4, rgb(70, 110, 50), { BackgroundTransparency: 0.55, ZIndex: 6 });
  }
  // Wheat in the field behind the road (it sways in the breeze; see the loop below).
  const wheat: { f: Frame; lean: number; x: number }[] = [];
  for (let x = WHEAT_X0; x < W; x += WHEAT_STEP) {
    const hgt = 16 + ((x * 13) % 14);
    const s = box(scroll, x, 330 + ((x * 7) % 10), 3, hgt, rgb(236, 196, 100), { AnchorPoint: new Vector2(0.5, 1), Rotation: math.sin(x) * 8, ZIndex: 6 });
    blob(s, 1.5, 0, 6, 9, rgb(250, 214, 120), 6);
    wheat.push({ f: s, lean: math.sin(x) * 8, x });
  }
  for (let x = 260; x < W; x += 520) hay(scroll, x, 318, 6);

  // The road: overlapping segments following the curve, a darker edge under a lighter top.
  const travelled = tier <= 0 ? START_X : nodeX(tier);
  for (let x = -10; x < W + 10; x += 18) {
    const a = roadAngle(x);
    box(scroll, x, roadY(x), 24, 66, rgb(130, 92, 58), { AnchorPoint: new Vector2(0.5, 0.5), Rotation: a, ZIndex: 6 });
  }
  // A golden glow along the travelled part, following the bends, showing either side of the road.
  for (let x = -10; x < travelled; x += 18) {
    const g = box(scroll, x, roadY(x), 24, 96, rgb(255, 210, 100), { AnchorPoint: new Vector2(0.5, 0.5), Rotation: roadAngle(x), ZIndex: 6 });
    const fadeIn = math.clamp((travelled - x) / 120, 0, 1); // soften the glow's leading end
    const edge = 1 - (1 - 0.35) * fadeIn;
    make('UIGradient', { Rotation: 90, Transparency: new NumberSequence([new NumberSequenceKeypoint(0, 1), new NumberSequenceKeypoint(0.5, edge), new NumberSequenceKeypoint(1, 1)]) }, g);
  }
  for (let x = -10; x < W + 10; x += 18) {
    const a = roadAngle(x);
    const seg = box(scroll, x, roadY(x), 24, 56, rgb(196, 150, 100), { AnchorPoint: new Vector2(0.5, 0.5), Rotation: a, ZIndex: 6 });
    vgrad(seg, rgb(214, 170, 120), rgb(170, 124, 80));
    // Wheel ruts and the grassy middle.
    box(seg, 0, 12, 24, 4, rgb(150, 108, 70), { ZIndex: 6, BackgroundTransparency: 0.2 });
    box(seg, 0, 40, 24, 4, rgb(150, 108, 70), { ZIndex: 6, BackgroundTransparency: 0.2 });
    if (math.floor(x / 18) % 2 === 0) {
      const lit = x < travelled;
      box(seg, 3, 26, 16, 4, lit ? rgb(255, 214, 80) : rgb(120, 150, 70), { ZIndex: 6, BackgroundTransparency: lit ? 0 : 0.2 });
    }
  }
  // Pebbles and pumpkins by the roadside.
  for (let x = 30; x < W; x += 37) blob(scroll, x, roadY(x) + ((x * 11) % 40) - 20, 4 + (x % 3), 3 + (x % 2), rgb(150, 120, 90), 6, 0.2);
  for (let x = 205; x < W; x += 300) pumpkin(scroll, x, roadY(x) + 46, 1, 7);

  // Stone markers on the road and the reward cards.
  const live: Live = { shimmer: [], ready: [] };
  for (let t = 1; t <= SEASON_TIERS; t++) {
    const x = nodeX(t);
    const got = t <= tier;
    const big = t % 5 === 0;
    const d = big ? 46 : 36;
    blob(scroll, x, roadY(x) + 4, d + 8, d * 0.5, BLACK, 6, 0.7);
    const stone = blob(scroll, x, roadY(x), d, d, got ? rgb(255, 206, 70) : rgb(170, 160, 150), 7);
    vgrad(stone, got ? rgb(255, 236, 150) : rgb(206, 198, 190), got ? rgb(220, 150, 30) : rgb(120, 112, 106));
    stroke(stone, got ? rgb(150, 90, 20) : rgb(80, 74, 70), 3);
    title(stone, { Text: `${t}`, Size: UDim2.fromScale(0.7, 0.6), AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.5), ZIndex: 8, TextColor3: got ? C.dark : C.cream, TextStrokeTransparency: got ? 1 : 0.4 });
    rewardCard(scroll, t, got, t === tier + 1, live, waiting.includes(`t${t}`), act);
  }
  // The start gate and the finish barn arch.
  for (const [gx, txt] of [[GATE_X, 'START'], [nodeX(SEASON_TIERS) + 170, 'FINISH']] as const) {
    for (const side of [-1, 1]) box(scroll, gx + side * 34, roadY(gx) + 34, 10, 120, rgb(110, 70, 44), { AnchorPoint: new Vector2(0.5, 1), ZIndex: 8 });
    const sign = box(scroll, gx, roadY(gx) - 86, 90, 28, txt === 'FINISH' ? C.hay : C.barn, { AnchorPoint: new Vector2(0.5, 0.5), ZIndex: 9 });
    corner(sign, 6);
    stroke(sign, C.dark, 2);
    title(sign, { Text: txt, Size: new UDim2(1, -8, 1, -6), AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.5), ZIndex: 10, TextColor3: txt === 'FINISH' ? C.dark : C.cream, TextStrokeTransparency: 1 });
  }

  // The tractor: it drives in from the left edge of the window and pulls up just short of your step.
  const tr = buildTractor(scroll, 16);
  const tx = tier <= 0 ? START_X : nodeX(tier) - 78;
  const homeX = math.clamp(tx - 380, 0, W - VW);
  const fromX = math.min(homeX - TW, tx - 120);
  const driveTime = 1.1 + (tx - fromX) / 380;
  tr.root.Position = UDim2.fromOffset(fromX, roadY(fromX) + 22);
  // Fireflies over the field.
  const flies: { f: Frame; core: Frame; x: number; y: number; p: number; sx: number; sy: number }[] = [];
  for (let i = 0; i < 70; i++) {
    const fx = (i * 97.3) % W;
    const fy = 290 + ((i * 37) % 170);
    const fly = blob(scroll, fx, fy, 14, 14, rgb(255, 230, 120), 18, 0.7);
    const core = blob(fly, 7, 7, 5, 5, rgb(255, 255, 210), 18);
    flies.push({ f: fly, core, x: fx, y: fy, p: i * 2.3, sx: 0.5 + ((i * 7) % 5) * 0.08, sy: 0.7 + ((i * 3) % 4) * 0.1 });
  }

  // Foreground grass that slides faster than the road, for depth.
  const FRONT_K = 1.3;
  const front = box(view, 0, 0, VW + FRONT_K * W, H, WHITE, { BackgroundTransparency: 1, ZIndex: 20 });
  layers.push({ f: front, k: FRONT_K });
  const blades: { f: Frame; lean: number }[] = [];
  for (let x = 0; x < VW + FRONT_K * W; x += GRASS_STEP) {
    const hgt = 18 + ((x * 17) % 26);
    const lean = math.sin(x * 0.7) * 14;
    blades.push({ f: box(front, x, H + 4, 5, hgt, x % 2 === 0 ? rgb(60, 100, 44) : rgb(76, 120, 52), { AnchorPoint: new Vector2(0.5, 1), Rotation: lean, ZIndex: 20 }), lean });
  }
  for (let x = 400; x < VW + FRONT_K * W; x += 760) pumpkin(front, x, H - 10, 1.6, 21);

  // A wooden frame around the picture.
  const rim = box(view, 0, 0, VW, H, WHITE, { BackgroundTransparency: 1, ZIndex: 30 });
  corner(rim, 12);
  stroke(rim, C.woodDark, 5);

  // CanvasPosition is in screen pixels, while everything here is laid out before the UI scale.
  const px = () => (scroll.AbsoluteSize.X > 0 ? scroll.AbsoluteSize.X / VW : 1);
  const camX = () => scroll.CanvasPosition.X / px();

  // Arrows to drive along the road. Presses made while it is still gliding add on to where it is
  // heading, rather than to wherever it happens to be mid-glide.
  let aim: number | undefined;
  let glide: Tween | undefined;
  const arrow = (side: number) => {
    const b = make('TextButton', {
      Text: '', BackgroundColor3: C.hay, AutoButtonColor: true,
      Size: UDim2.fromOffset(44, 44), AnchorPoint: new Vector2(0.5, 0.5), Position: new UDim2(side < 0 ? 0 : 1, side * -34, 0, 66 + 150), ZIndex: 31,
    }, parent);
    corner(b, 22);
    stroke(b, C.dark, 3);
    drawIcon(b, side < 0 ? 'left' : 'right', 24, C.dark).ZIndex = 32;
    b.Activated.Connect(() => {
      aim = math.clamp((aim ?? camX()) + side * STEP * 5, 0, W - VW);
      glide?.Cancel();
      const g = tween(scroll, new TweenInfo(0.55, Enum.EasingStyle.Quart, Enum.EasingDirection.Out), { CanvasPosition: new Vector2(aim * px(), 0) });
      glide = g;
      g.Completed.Connect((state) => {
        if (state === Enum.PlaybackState.Completed && glide === g) aim = undefined;
      });
    });
  };
  arrow(-1);
  arrow(1);
  // Open everything that's waiting at once (AAA audit 9.11).
  if (waiting.size() > 0) {
    const all = button(parent, { Text: waiting.size() > 1 ? `CLAIM ALL ${waiting.size()}` : 'OPEN REWARD', AnchorPoint: new Vector2(0.5, 0), Position: new UDim2(0.5, 0, 0, 78), Size: UDim2.fromOffset(230, 46), ZIndex: 42 }, C.reward);
    tooltip(all, 'They are already yours and safe. This opens them all.');
    all.Activated.Connect(() => act.claim('all'));
  }
  // Dragging the bar yourself takes over from the arrows.
  scroll.InputBegan.Connect((io) => {
    if (io.UserInputType !== Enum.UserInputType.MouseButton1 && io.UserInputType !== Enum.UserInputType.Touch) return;
    glide?.Cancel();
    aim = undefined;
  });

  const sync = () => {
    const cx = camX();
    for (const l of layers) l.f.Position = UDim2.fromOffset(-cx * l.k, 0);
  };
  scroll.GetPropertyChangedSignal('CanvasPosition').Connect(sync);
  const home = () => {
    scroll.CanvasPosition = new Vector2(homeX * px(), 0);
    sync();
  };
  home();
  // The real size only arrives after layout: keep the tractor in view until then.
  const born = os.clock();
  scroll.GetPropertyChangedSignal('AbsoluteSize').Connect(() => (os.clock() - born < 1 ? home() : sync()));
  task.delay(0.1, () => scroll.Parent && home());

  // ---- everything that moves
  let t = 0;
  let puff = 0;
  // The drive in.
  let driven = 0; // seconds into the drive
  let x = fromX;
  let vel = (3 * (tx - fromX)) / driveTime; // it arrives already rolling
  // Springs: the body's pitch and bounce on the suspension.
  let pitch = 0;
  let pitchV = 0;
  let bounce = 0;
  let bounceV = 0;
  // The driver.
  let look = 1;
  let lookAim = 1;
  let lookClock = 2;
  let blink = 3;
  const hen = new Random(tier + 7);

  const panel = parent.Parent as GuiObject | undefined;
  const gui = parent.FindFirstAncestorWhichIsA('ScreenGui');
  const smoke = (ex: number, ey: number, moving: boolean) => {
    const d = moving ? 9 : 7;
    const p = blob(scroll, ex, ey, d, d, moving ? rgb(120, 114, 122) : rgb(160, 154, 162), 17, 0.2);
    vgrad(p, WHITE, rgb(190, 184, 196));
    const life = 1.7 + hen.NextNumber() * 0.6;
    const grow = 26 + hen.NextNumber() * 14;
    // Rises and drifts back on the breeze, swelling quickly then slowly, thinning out as it goes.
    tween(p, new TweenInfo(life, Enum.EasingStyle.Sine, Enum.EasingDirection.Out), {
      Position: UDim2.fromOffset(ex - 22 - hen.NextNumber() * 18, ey - 58 - hen.NextNumber() * 18),
      Rotation: hen.NextNumber(-40, 40),
    });
    tween(p, new TweenInfo(life, Enum.EasingStyle.Quart, Enum.EasingDirection.Out), { Size: UDim2.fromOffset(grow, grow * 0.9) });
    tween(p, new TweenInfo(life, Enum.EasingStyle.Quad, Enum.EasingDirection.In), { BackgroundTransparency: 1, BackgroundColor3: rgb(226, 220, 230) }).Completed.Connect(() => p.Destroy());
  };

  const conn = RunService.RenderStepped.Connect((rawDt) => {
    if (!scroll.Parent) return conn.Disconnect();
    if ((panel && !panel.Visible) || (gui && !gui.Enabled)) return;
    // A hitch should not fling things; calm menus keep the scene still (UI audit A24).
    const dt = calmUi() ? 0 : math.min(rawDt, 0.1);
    t += dt;
    const cx = camX();

    // Sky.
    for (const s of stars) s.f.BackgroundTransparency = 0.2 + (math.sin(t * 2 + s.p) * 0.5 + 0.5) * 0.7;
    const cloudLeft = cx * CLOUD_K - CLOUD_M; // the cloud layer's x at the window's left edge, less a margin
    for (const c of clouds) {
      c.x += dt * c.speed;
      c.f.Position = UDim2.fromOffset(cloudLeft + ((((c.x - cloudLeft) % CLOUD_SPAN) + CLOUD_SPAN) % CLOUD_SPAN), c.y);
    }
    for (const m of mills) m.Rotation = (m.Rotation + dt * 40) % 360;

    // Rewards.
    for (const r of live.ready) r.card.Position = UDim2.fromOffset(r.card.Position.X.Offset, r.base - (math.sin(t * 3 + r.p) * 0.5 + 0.5) * 8);
    for (const g of live.shimmer) g.Rotation = (g.Rotation + dt * 120) % 360;
    if (live.rays) live.rays.Rotation = (live.rays.Rotation + dt * 10) % 360;
    if (live.pulse) {
      const pl = live.pulse;
      const s = 300 * (1 + math.sin(t * 3) * 0.12);
      pl.glow.Size = UDim2.fromOffset(s, s);
      const lift = (math.sin(t * 2.4) * 0.5 + 0.5) * 4;
      pl.card.Position = UDim2.fromOffset(pl.card.Position.X.Offset, pl.base - lift);
      pl.arrow.Rotation = math.sin(t * 2) * 3;
      pl.arrow.Position = new UDim2(pl.arrow.Position.X, new UDim(0, pl.base - lift - pl.height - 14 - math.abs(math.sin(t * 4)) * 8));
    }

    // Field: only what is in the window.
    const lo = cx - 40;
    const hi = cx + VW + 40;
    for (const f of flies) {
      if (f.x < lo || f.x > hi) continue;
      const a = 0.15 + (math.sin(t * 3 + f.p) * 0.5 + 0.5) * 0.85;
      f.f.BackgroundTransparency = 0.55 + a * 0.45;
      f.core.BackgroundTransparency = a;
      f.f.Position = UDim2.fromOffset(f.x + math.sin(t * f.sx + f.p) * 16 + math.sin(t * 1.9 + f.p * 3) * 3, f.y + math.cos(t * f.sy + f.p) * 10);
    }
    const w0 = math.max(0, math.floor((lo - WHEAT_X0) / WHEAT_STEP));
    const w1 = math.min(wheat.size() - 1, math.ceil((hi - WHEAT_X0) / WHEAT_STEP));
    for (let i = w0; i <= w1; i++) {
      const w = wheat[i];
      w.f.Rotation = w.lean + math.sin(t * 1.7 - w.x * 0.012) * 4;
    }
    const fx = cx * FRONT_K;
    const g0 = math.max(0, math.floor((fx - 20) / GRASS_STEP));
    const g1 = math.min(blades.size() - 1, math.ceil((fx + VW + 20) / GRASS_STEP));
    for (let i = g0; i <= g1; i++) {
      const b = blades[i];
      b.f.Rotation = b.lean + math.sin(t * 1.5 - i * 0.35) * 5;
    }

    // The tractor drives in, easing to a stop.
    const lastX = x;
    const lastVel = vel;
    if (driven < driveTime) {
      driven = math.min(driven + dt, driveTime);
      const u = driven / driveTime;
      x = fromX + (tx - fromX) * (1 - (1 - u) ** 3);
    }
    const dx = x - lastX;
    vel = dt > 0 ? dx / dt : 0;
    const acc = dt > 0 ? (vel - lastVel) / dt : 0;
    const moving = math.abs(vel) > 4;
    // Wheels roll exactly as far as the tractor moves.
    tr.rear.Rotation = (tr.rear.Rotation + math.deg(dx / tr.rearR)) % 360;
    tr.front.Rotation = (tr.front.Rotation + math.deg(dx / tr.frontR)) % 360;
    // Springs, in small fixed steps so they behave the same at any frame rate.
    const pitchAim = math.clamp(-acc * 0.005, -4, 4);
    const steps = math.ceil(dt / (1 / 120));
    const h = dt / steps;
    for (let i = 0; i < steps; i++) {
      pitchV += ((pitchAim - pitch) * 140 - pitchV * 10) * h;
      pitch += pitchV * h;
      bounceV += (-bounce * 260 - bounceV * 9) * h;
      bounce += bounceV * h;
    }
    // Bumps in the road while rolling, and the engine's idle shiver.
    const road = roadY(x);
    const bumps = moving ? math.sin(x * 0.21) * 1.1 + math.sin(x * 0.53) * 0.5 : 0;
    const rumble = math.sin(t * 31) * 0.6 + math.sin(t * 17) * 0.3;
    if (moving && math.floor(x / 60) !== math.floor(lastX / 60)) bounceV -= 18; // a rut every so often
    const bodyY = bounce + bumps + rumble;
    tr.root.Position = UDim2.fromOffset(x, road + 22);
    tr.root.Rotation = roadAngle(x);
    for (const f of tr.sprung) {
      f.Position = UDim2.fromOffset(0, bodyY);
      f.Rotation = pitch;
    }
    tr.beam.BackgroundTransparency = 0.05 * (math.sin(t * 13) * 0.5 + 0.5); // the lamp flickers with the engine

    // The driver: bobs with the body, looks ahead while driving, and looks around when parked.
    lookClock -= dt;
    if (moving) lookAim = 1;
    else if (lookClock <= 0) {
      const choices = [1, 1, 0.35, 0, -0.9];
      lookAim = choices[hen.NextInteger(0, choices.size() - 1)];
      lookClock = hen.NextNumber(1.2, 3.4);
    }
    look += (lookAim - look) * (1 - math.exp(-dt * 9));
    const side = math.abs(look);
    tr.head.Position = UDim2.fromOffset(13 + look * 0.6, 10 + math.sin(t * 6.5) * 0.5 + bumps * 0.4 - pitch * 0.2);
    tr.head.Rotation = math.sin(t * 2.3) * 4 + (moving ? -4 : 0);
    tr.beak.Position = UDim2.fromOffset(7 + 7 * look, 8);
    tr.wattle.Position = UDim2.fromOffset(7 + 5 * look, 12);
    tr.comb.Position = UDim2.fromOffset(7 - 1.5 * look, 1);
    tr.eyes[0].Position = UDim2.fromOffset(7 + 3.5 * look - 3 * (1 - side), 6);
    tr.eyes[1].Position = UDim2.fromOffset(7 + 3.5 * look + 3 * (1 - side), 6);
    tr.eyes[1].BackgroundTransparency = side;
    blink -= dt;
    if (blink <= 0) blink = hen.NextNumber(2, 5);
    const shut = blink < 0.12;
    for (const e of tr.eyes) e.Size = UDim2.fromOffset(3, shut ? 1 : 3);

    // Smoke: quick dark puffs while driving, lazy pale ones at idle.
    puff -= dt;
    if (puff <= 0) {
      puff = moving ? 0.09 : 0.38 + hen.NextNumber() * 0.12;
      smoke(x - TW / 2 + tr.exhaust.X, road + 22 - TH + tr.exhaust.Y + bodyY, moving);
    }
  });
  scroll.Destroying.Connect(() => conn.Disconnect());
}
