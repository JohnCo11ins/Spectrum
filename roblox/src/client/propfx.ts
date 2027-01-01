import { CollectionService, Debris, Players, ReplicatedStorage, RunService, TweenService, Workspace } from '@rbxts/services';
import { matchState, remote } from 'shared/net';
import { fxScale } from './fxbudget';
import { perf } from './perf';
import { currentLook } from './sky';
import { Pool, TEX, emitter, fade, grow, kit } from './weaponfx';
import { play } from './sound';
import { everyone } from 'shared/roster';

/**
 * The farm's props coming alive on this screen (plan 6.10, 6.16, 6.20, 6.21):
 *   breaks and cracks from the server: flying splinters, shards or pumpkin chunks;
 *   straw flying off hay that is shot;
 *   lamps catching one by one at dusk and flickering, windows lighting up at night;
 *   sheep, goats and ducks grazing round each "Pasture" marker, scattering from gunfire.
 */

const STRAW = Color3.fromRGB(236, 200, 110);

// ---------------------------------------------------------------- breaks

const straw = new Pool(
  (at) =>
    kit(at, [
      [{ texture: TEX.chip, color: STRAW, size: grow(0.5, 0.3), transparency: fade(0, 1), lifetime: [0.8, 1.4], speed: [8, 18], spread: 70, spin: [-300, 300], accel: new Vector3(0, -20, 0), drag: 1.5 }, 14],
      // A few light stalks that float down slowly, tumbling.
      [{ texture: TEX.chip, color: STRAW, size: grow(0.35, 0.25), transparency: fade(0, 1), lifetime: [1.8, 2.8], speed: [4, 9], spread: 80, spin: [-160, 160], accel: new Vector3(0, -3, 0), drag: 2.5 }, 8],
      [{ texture: TEX.smoke, color: STRAW, size: grow(1.5, 4), transparency: fade(0.5, 1), lifetime: [0.6, 0.9], speed: [1, 3], spread: 180 }, 3],
    ]),
  6,
);
const dust = new Pool(
  (at) =>
    kit(at, [[{ texture: TEX.smoke, color: new Color3(0.8, 0.75, 0.65), size: grow(2, 6), transparency: fade(0.4, 1), lifetime: [0.6, 1], speed: [2, 6], spread: 180 }, 6]], [0]),
  4,
);
// Light enough that a chunk landing on your animal can't shove it.
const CHUNK_PHYSICS = new PhysicalProperties(0.05, 0.6, 0.35);

/** A hydrant knocked open: water up in the air for a few seconds, thin enough to see through. */
const SPRAY_SECONDS = 6;
function spray(at: Vector3): void {
  const a = new Instance('Attachment');
  a.WorldPosition = at;
  a.Parent = Workspace.Terrain;
  const water = new Color3(0.8, 0.9, 1);
  const jet = emitter(a, { texture: TEX.drop, color: water, size: grow(0.5, 0.25), transparency: fade(0.25, 1), lifetime: [0.9, 1.3], speed: [24, 30], spread: 9, accel: new Vector3(0, -50, 0) });
  const mist = emitter(a, { texture: TEX.smoke, color: water, size: grow(0.8, 3), transparency: fade(0.8, 1), lifetime: [0.6, 1], speed: [8, 14], spread: 14, accel: new Vector3(0, -14, 0) });
  jet.Rate = 60 * fxScale();
  mist.Rate = 9 * fxScale();
  play('hydrant', { at });
  task.delay(SPRAY_SECONDS, () => {
    jet.Rate = 0;
    mist.Rate = 0;
  });
  Debris.AddItem(a, SPRAY_SECONDS + 1.5);
}

const SOFT = new Set(['fruit', 'cloth', 'metal', 'hydrant']);

function chunks(at: Vector3, size: Vector3, color: Color3, kind: string): void {
  if (kind === 'hydrant') spray(at);
  const glass = kind === 'glass';
  const pumpkin = kind === 'pumpkin';
  const n = math.floor((glass ? 10 : 7) * math.max(0.4, fxScale()));
  const reach = math.max(size.X, size.Y, size.Z);
  for (let i = 0; i < n; i++) {
    const p = new Instance('Part');
    const s = glass ? math.random() * 0.8 + 0.3 : (reach / 4) * (0.5 + math.random() * 0.6);
    p.Size = glass ? new Vector3(s, s * 1.4, 0.1) : pumpkin ? new Vector3(s, s * 0.6, s) : new Vector3(s * 0.4, s * 0.25, s * 1.4);
    p.CFrame = new CFrame(at.add(new Vector3(math.random() - 0.5, math.random() - 0.5, math.random() - 0.5).mul(reach * 0.5))).mul(
      CFrame.Angles(math.random() * 6, math.random() * 6, math.random() * 6),
    );
    if (kind === 'fruit') {
      p.Shape = Enum.PartType.Ball;
      p.Size = Vector3.one.mul(0.45 + math.random() * 0.25);
    } else if (kind === 'cloth') p.Size = new Vector3(0.9 + math.random(), 0.08, 1.2 + math.random());
    p.Color = pumpkin && i % 3 === 0 ? Color3.fromRGB(250, 220, 120) : color;
    p.Material = glass ? Enum.Material.Glass : pumpkin ? Enum.Material.SmoothPlastic : kind === 'cloth' ? Enum.Material.Fabric : SOFT.has(kind) ? Enum.Material.SmoothPlastic : Enum.Material.WoodPlanks;
    p.Transparency = glass ? 0.3 : 0;
    p.CanTouch = false;
    p.CanQuery = false;
    p.CastShadow = !glass && s > 0.6;
    p.CustomPhysicalProperties = CHUNK_PHYSICS;
    p.Parent = Workspace;
    const out = new Vector3(math.random() - 0.5, math.random() * 0.8 + 0.4, math.random() - 0.5).Unit;
    p.AssemblyLinearVelocity = out.mul(18 + math.random() * 16);
    p.AssemblyAngularVelocity = new Vector3(math.random() - 0.5, math.random() - 0.5, math.random() - 0.5).mul(20);
    TweenService.Create(p, new TweenInfo(1, Enum.EasingStyle.Linear, Enum.EasingDirection.In, 0, false, 1.6), { Transparency: 1 }).Play();
    Debris.AddItem(p, 2.8);
  }
  dust.fire(new CFrame(at), math.max(0.5, reach / 4), pumpkin ? Color3.fromRGB(240, 150, 50) : glass ? new Color3(0.9, 0.95, 1) : undefined);
}

// ---------------------------------------------------------------- lamps and windows

/**
 * At dusk the lamps catch one by one over a few seconds, each with a little sputter, and the
 * windows light up in the same loose order as the farm's folk get home; at dawn they go out the
 * same way. Lanterns in barns stay on all day, dimmer (7.17). Real lights cost a lot, so only
 * the lamps nearest the camera cast light, up to the device's budget (12.01), and those flicker
 * softly like flames; the rest still glow, they just don't light their surroundings.
 */
interface LampRec {
  part: BasePart;
  lights: Light[];
  base: number[];
  color: Color3;
  indoor: boolean;
  seed: number;
  on: boolean;
  want: boolean;
  at: number;
  sputter: number;
  near: boolean;
  /** The pool of light the lamp throws on the ground under it (10), if it has one. */
  pool?: Frame[];
}
interface Look {
  color: Color3;
  material: Enum.Material;
  transparency: number;
}
interface WindowRec {
  part: BasePart;
  day: Look;
  tint: Color3;
  on: boolean;
  want: boolean;
  at: number;
  /** Seconds into its warm-up, while the glow comes up. */
  warm: number;
}
const lamps = new Map<BasePart, LampRec>();
const windows = new Map<BasePart, WindowRec>();
const pendingLamps = new Set<LampRec>();
const pendingWindows = new Set<WindowRec>();
const WARM = [Color3.fromRGB(255, 168, 76), Color3.fromRGB(255, 184, 100), Color3.fromRGB(250, 150, 66), Color3.fromRGB(255, 196, 120)];
const EMBER = Color3.fromRGB(255, 150, 70);
const DIM = Color3.fromRGB(90, 60, 40);
let lit = false;
let lampClock = 0;
/** A lamp just came on: re-rank which lamps get real light at the end of the frame. */
let rankSoon = false;

function addLamp(p: Instance): void {
  if (!p.IsA('BasePart') || lamps.has(p)) return;
  const lights: Light[] = [];
  const base: number[] = [];
  for (const l of p.GetChildren())
    if (l.IsA('Light')) {
      lights.push(l);
      base.push(l.Brightness);
    }
  const indoor = p.GetAttribute('Indoor') === true;
  // Takes the current state at once (a fresh farm each round), without the sputter (-1).
  const want = lit || indoor;
  const rec: LampRec = {
    part: p, lights, base, color: p.Color, indoor, seed: math.random() * 100,
    on: !want, want, at: lampClock, sputter: -1, near: false,
  };
  if (!indoor) rec.pool = lightPool(p, lights[0]);
  lamps.set(p, rec);
  pendingLamps.add(rec);
}

const POOL_WARM = Color3.fromRGB(255, 206, 140);
const poolRay = new RaycastParams();
poolRay.FilterType = Enum.RaycastFilterType.Include;
poolRay.FilterDescendantsInstances = [Workspace.Terrain];

/**
 * A warm pool of light on the ground under an outdoor lamp (10). Real lamp light only reaches
 * the few lamps nearest the camera (12.01), so without it a farm at night is lanterns hanging over
 * darkness; the pool shows where every lamp falls. Warm rings stacked on the ground, brightest in
 * the middle, drawn by the engine (no image). Local, pure looks.
 */
function lightPool(p: BasePart, light: Light | undefined): Frame[] | undefined {
  const hit = Workspace.Raycast(p.Position, new Vector3(0, -40, 0), poolRay);
  if (!hit || hit.Material === Enum.Material.Water) return undefined;
  const range = light && (light.IsA('PointLight') || light.IsA('SpotLight')) ? light.Range : 20;
  const size = math.clamp(range * 0.9, 8, 26) * math.clamp(1.2 - (p.Position.Y - hit.Position.Y) / 30, 0.6, 1);
  const pad = new Instance('Part');
  pad.Name = 'LightPool';
  pad.Anchored = true;
  pad.CanCollide = false;
  pad.CanQuery = false;
  pad.CanTouch = false;
  pad.CastShadow = false;
  pad.Transparency = 1;
  pad.Size = new Vector3(size, 0.05, size);
  pad.CFrame = new CFrame(hit.Position.add(new Vector3(0, 0.15, 0)));
  const gui = new Instance('SurfaceGui');
  gui.Face = Enum.NormalId.Top;
  gui.SizingMode = Enum.SurfaceGuiSizingMode.PixelsPerStud;
  gui.PixelsPerStud = 5;
  gui.LightInfluence = 0;
  gui.Brightness = 1.4;
  gui.MaxDistance = 300;
  const rings: Frame[] = [];
  for (let i = 0; i < 9; i++) {
    const f = new Instance('Frame');
    const k = 1 - i * 0.095;
    f.Size = UDim2.fromScale(k, k);
    f.Position = UDim2.fromScale(0.5, 0.5);
    f.AnchorPoint = new Vector2(0.5, 0.5);
    f.BackgroundColor3 = POOL_WARM;
    f.BackgroundTransparency = 1;
    f.BorderSizePixel = 0;
    const r = new Instance('UICorner');
    r.CornerRadius = new UDim(0.5, 0);
    r.Parent = f;
    f.Parent = gui;
    rings.push(f);
  }
  gui.Parent = pad;
  pad.Parent = p;
  return rings;
}

function addWindow(p: Instance): void {
  if (!p.IsA('BasePart') || windows.has(p)) return;
  const rec: WindowRec = {
    part: p, day: { color: p.Color, material: p.Material, transparency: p.Transparency },
    tint: WARM[math.random(0, WARM.size() - 1)], on: false, want: lit, at: lampClock, warm: 9,
  };
  windows.set(p, rec);
  if (lit) pendingWindows.add(rec);
}

/** A lamp's glow, 0 to 1: steady, or the stutter of a lamp catching. */
function showLamp(l: LampRec, glow: number): void {
  l.part.Material = glow > 0.5 ? Enum.Material.Neon : Enum.Material.Glass;
  if (glow <= 0.5) l.part.Color = l.color;
  // The ground may not have streamed in when the lamp did: try again as it lights.
  if (!l.indoor && !l.pool && glow > 0) l.pool = lightPool(l.part, l.lights[0]);
  if (l.pool) for (const f of l.pool) f.BackgroundTransparency = 1 - 0.055 * glow;
  for (let i = 0; i < l.lights.size(); i++) {
    const light = l.lights[i];
    const b = l.indoor ? (lit ? 1.2 : 0.8) : l.base[i];
    light.Brightness = b * glow;
    light.Enabled = l.on && l.near;
  }
}

/** Sun shafts in the barns (10): gone at night, back by day. */
function showSunbeam(s: Instance): void {
  if (s.IsA('Beam')) s.Enabled = !lit;
}

function setNight(night: boolean): void {
  if (night === lit) return;
  lit = night;
  for (const s of CollectionService.GetTagged('Sunbeam')) showSunbeam(s);
  for (const [, l] of lamps) {
    const want = night || l.indoor;
    if (l.indoor) showLamp(l, 1);
    if (want === l.want) continue;
    l.want = want;
    l.at = lampClock + math.random() * (night ? 4 : 2.5);
    l.sputter = 0;
    pendingLamps.add(l);
  }
  for (const [, w] of windows) {
    if (w.want === night) continue;
    w.want = night;
    w.at = lampClock + math.random() * (night ? 7 : 3);
    pendingWindows.add(w);
  }
}

function stepLights(dt: number): void {
  lampClock += dt;
  for (const l of pendingLamps) {
    if (!l.part.Parent) {
      pendingLamps.delete(l);
      continue;
    }
    if (lampClock < l.at) continue;
    if (l.on !== l.want) {
      l.on = l.want;
      // Catching: a quick on-off stutter before it holds. Going out is just out.
      l.sputter = l.on && l.sputter === 0 ? 0.42 : 0;
      if (l.on) rankSoon = true;
    }
    if (l.sputter > 0) {
      l.sputter -= dt;
      const t = 0.42 - l.sputter;
      showLamp(l, t < 0.06 ? 0.9 : t < 0.13 ? 0.1 : t < 0.22 ? 0.7 : t < 0.3 ? 0.25 : 1);
      continue;
    }
    showLamp(l, l.on ? 1 : 0);
    pendingLamps.delete(l);
  }
  for (const w of pendingWindows) {
    const p = w.part;
    if (!p.Parent) {
      pendingWindows.delete(w);
      continue;
    }
    if (lampClock < w.at) continue;
    // Cracked panes (frosted, from the server) are left as they are.
    if (p.Material === Enum.Material.Ice) {
      w.on = w.want;
      pendingWindows.delete(w);
      continue;
    }
    if (w.want && !w.on) {
      w.on = true;
      w.warm = 0;
      const soft = p.GetAttribute('Soft') === true;
      p.Material = soft ? Enum.Material.SmoothPlastic : Enum.Material.Neon;
      p.Transparency = soft ? 0 : 0.25;
    } else if (!w.want && w.on) {
      w.on = false;
      p.Color = w.day.color;
      p.Material = w.day.material;
      p.Transparency = w.day.transparency;
      pendingWindows.delete(w);
      continue;
    }
    // The glow comes up over half a second, like a lamp being turned up inside.
    w.warm += dt;
    const k = math.min(1, w.warm / 0.5);
    p.Color = DIM.Lerp(w.tint, k * k * (3 - 2 * k) * (p.GetAttribute('Soft') === true ? 0.55 : 1));
    if (k >= 1) pendingWindows.delete(w);
  }
}

/** Ranks the lit lamps by distance and gives real light to the nearest few (12.01). */
function nearestLights(): void {
  const cam = Workspace.CurrentCamera;
  if (!cam) return;
  const eye = cam.CFrame.Position;
  const ranked: [number, LampRec][] = [];
  for (const [p, l] of lamps) {
    if (!p.Parent) {
      lamps.delete(p);
      continue;
    }
    if (l.lights.size() === 0) continue;
    if (!l.on) {
      if (l.near) {
        l.near = false;
        for (const light of l.lights) light.Enabled = false;
      }
      continue;
    }
    ranked.push([p.Position.sub(eye).Magnitude, l]);
  }
  ranked.sort((a, b) => a[0] < b[0]);
  const cap = perf().lights;
  for (let i = 0; i < ranked.size(); i++) {
    const l = ranked[i][1];
    const near = i < cap;
    if (near !== l.near) {
      l.near = near;
      for (const light of l.lights) light.Enabled = near;
      if (!near) l.part.Color = l.color;
    }
  }
}

/** The near lamps' flames: two layers of smooth noise on brightness and a warm shift in colour. */
function flicker(): void {
  for (const [, l] of lamps) {
    if (!l.near || !l.on || l.sputter > 0) continue;
    const f = 0.9 + math.noise(lampClock * 3.1, l.seed) * 0.16 + math.noise(lampClock * 9.7, l.seed + 17.3) * 0.08;
    for (let i = 0; i < l.lights.size(); i++) l.lights[i].Brightness = (l.indoor ? (lit ? 1.2 : 0.8) : l.base[i]) * f;
    l.part.Color = l.color.Lerp(EMBER, math.clamp((1 - f) * 2.5, 0, 0.5));
  }
}

// ---------------------------------------------------------------- grazing animals

/**
 * Sheep, goats and ducks are little puppets of parts on a skeleton of joints, posed on this
 * screen only. Legs swing from their hips in a trot whose stride matches the ground covered (so
 * feet don't skate), lifting on the forward swing; the body dips as the legs spread, rolls a
 * touch (ducks waddle) and breathes when still. Necks and heads are two joints: grazing reaches
 * the muzzle down past the chest to the grass, looking around turns the head toward whoever is
 * near. They turn before they walk, ease in and out of speed, keep a little apart, follow the
 * slope under them, steer round fences and buildings, and ducks swim. A bang makes them jump,
 * then bolt away, each a little differently.
 */
type CritterKind = 'sheep' | 'goat' | 'duck';

// Joints. The legs hang off the base (feet frame plus bob); everything else off the body.
const BODY = 0;
const NECK = 1;
const HEAD = 2;
const EAR_L = 3;
const EAR_R = 4;
const LEG0 = 5; // front left, front right, back left, back right (ducks: left, right)
const TAIL = 9;
const WING_L = 10;
const WING_R = 11;
const JOINTS = 12;

type Paint = 'coat' | 'dark' | 'horn' | 'bill' | 'eye' | 'pupil' | 'snout' | 'neck';
type V3 = [number, number, number];
/** Joint, size, place in the joint's frame, turn (radians, XYZ), paint, round. */
type PartDef = [number, V3, V3, V3 | undefined, Paint, boolean?];

interface Rig {
  parts: PartDef[];
  hips: V3[];
  /** Hip to foot, for the stride. */
  leg: number;
  /** How high a foot lifts on its forward swing. */
  lift: number;
  /** Where the neck turns on the body, and its length to the head joint. */
  neck: V3;
  neckLen: number;
  /** The left ear's hinge on the head (the right mirrors it), and how far ears hang. */
  ear?: V3;
  earDroop: number;
  tail: V3;
  /** The left wing's hinge on the body (ducks). */
  wing?: V3;
  /** What the body pitches and rolls about. */
  pivot: V3;
  /** Poses: neck elevation and head pitch (both from level, radians; up is positive). */
  rest: [number, number];
  graze: [number, number];
  alert: [number, number];
  walk: number;
  flee: number;
  turn: number;
  /** Personal space, the highest step up it takes, and the jump when startled. */
  gap: number;
  step: number;
  hop: number;
}

const U = undefined;
const RIGS: Record<CritterKind, Rig> = {
  sheep: {
    parts: [
      [BODY, [3.4, 2.8, 4.4], [0, 2.8, 0.1], U, 'coat', true],
      [NECK, [1.3, 1.3, 1.9], [0, 0, -0.55], U, 'coat', true],
      [HEAD, [1.1, 1.3, 1.6], [0, 0.05, -0.55], U, 'dark'],
      [HEAD, [1.4, 0.8, 1.1], [0, 0.68, -0.25], U, 'coat', true],
      [HEAD, [0.3, 0.3, 0.3], [-0.5, 0.3, -0.95], U, 'eye', true],
      [HEAD, [0.3, 0.3, 0.3], [0.5, 0.3, -0.95], U, 'eye', true],
      [HEAD, [0.15, 0.15, 0.15], [-0.6, 0.3, -1.04], U, 'pupil', true],
      [HEAD, [0.15, 0.15, 0.15], [0.6, 0.3, -1.04], U, 'pupil', true],
      [EAR_L, [0.7, 0.22, 0.4], [-0.32, 0, 0], U, 'dark'],
      [EAR_R, [0.7, 0.22, 0.4], [0.32, 0, 0], U, 'dark'],
      [LEG0, [0.45, 2.25, 0.45], [0, -0.95, 0], U, 'dark'],
      [LEG0 + 1, [0.45, 2.25, 0.45], [0, -0.95, 0], U, 'dark'],
      [LEG0 + 2, [0.45, 2.25, 0.45], [0, -0.95, 0], U, 'dark'],
      [LEG0 + 3, [0.45, 2.25, 0.45], [0, -0.95, 0], U, 'dark'],
      [TAIL, [0.7, 0.7, 0.6], [0, 0, 0.2], U, 'coat', true],
    ],
    hips: [[-0.9, 2, -1.3], [0.9, 2, -1.3], [-0.9, 2, 1.3], [0.9, 2, 1.3]],
    leg: 2,
    lift: 0.3,
    neck: [0, 3, -1.9],
    neckLen: 1.3,
    ear: [-0.5, 0.35, -0.3],
    earDroop: 0.35,
    tail: [0, 3.1, 2.25],
    pivot: [0, 2, 0],
    rest: [0.85, 0.1],
    graze: [-1.2, -1.5],
    alert: [1.1, 0.15],
    walk: 3,
    flee: 12,
    turn: 3.2,
    gap: 3.8,
    step: 1.4,
    hop: 7,
  },
  goat: {
    parts: [
      [BODY, [2.2, 2, 3.8], [0, 3, 0], U, 'coat'],
      [NECK, [0.95, 0.95, 2], [0, 0, -0.7], U, 'coat'],
      [HEAD, [1, 1.1, 1.6], [0, 0.05, -0.55], U, 'coat'],
      [HEAD, [0.8, 0.6, 0.5], [0, -0.2, -1.4], U, 'snout'],
      [HEAD, [0.22, 1.1, 0.22], [-0.28, 0.85, 0.05], [0.6, 0, 0.25], 'horn'],
      [HEAD, [0.22, 1.1, 0.22], [0.28, 0.85, 0.05], [0.6, 0, -0.25], 'horn'],
      [HEAD, [0.32, 0.7, 0.25], [0, -0.7, -0.95], U, 'horn'],
      [HEAD, [0.2, 0.2, 0.2], [-0.5, 0.22, -0.85], U, 'pupil', true],
      [HEAD, [0.2, 0.2, 0.2], [0.5, 0.22, -0.85], U, 'pupil', true],
      [EAR_L, [0.65, 0.2, 0.32], [-0.3, 0, 0], U, 'coat'],
      [EAR_R, [0.65, 0.2, 0.32], [0.3, 0, 0], U, 'coat'],
      [LEG0, [0.4, 2.45, 0.4], [0, -1, 0], U, 'dark'],
      [LEG0 + 1, [0.4, 2.45, 0.4], [0, -1, 0], U, 'dark'],
      [LEG0 + 2, [0.4, 2.45, 0.4], [0, -1, 0], U, 'dark'],
      [LEG0 + 3, [0.4, 2.45, 0.4], [0, -1, 0], U, 'dark'],
      [TAIL, [0.3, 0.7, 0.3], [0, 0.27, 0.15], [0.5, 0, 0], 'coat'],
    ],
    hips: [[-0.7, 2.2, -1.3], [0.7, 2.2, -1.3], [-0.7, 2.2, 1.3], [0.7, 2.2, 1.3]],
    leg: 2.2,
    lift: 0.3,
    neck: [0, 3.6, -1.95],
    neckLen: 1.6,
    ear: [-0.45, 0.3, -0.15],
    earDroop: 0.5,
    tail: [0, 3.85, 1.85],
    pivot: [0, 2.2, 0],
    rest: [0.75, 0.25],
    graze: [-1.25, -1.45],
    alert: [1, 0.3],
    walk: 3.6,
    flee: 14,
    turn: 3.6,
    gap: 3.4,
    step: 1.6,
    hop: 8,
  },
  duck: {
    parts: [
      [BODY, [1.4, 1.1, 2], [0, 0.85, 0], U, 'coat', true],
      [NECK, [0.5, 0.5, 0.85], [0, 0, -0.25], U, 'neck', true],
      [HEAD, [0.75, 0.75, 0.8], [0, 0.1, -0.1], U, 'neck', true],
      [HEAD, [0.42, 0.15, 0.55], [0, 0, -0.62], U, 'bill'],
      [HEAD, [0.13, 0.13, 0.13], [-0.33, 0.22, -0.25], U, 'pupil', true],
      [HEAD, [0.13, 0.13, 0.13], [0.33, 0.22, -0.25], U, 'pupil', true],
      [WING_L, [0.2, 0.6, 1.3], [-0.05, -0.22, 0.5], U, 'coat', true],
      [WING_R, [0.2, 0.6, 1.3], [0.05, -0.22, 0.5], U, 'coat', true],
      [LEG0, [0.12, 0.42, 0.12], [0, -0.2, 0], U, 'bill'],
      [LEG0, [0.42, 0.08, 0.5], [0, -0.41, -0.12], U, 'bill'],
      [LEG0 + 1, [0.12, 0.42, 0.12], [0, -0.2, 0], U, 'bill'],
      [LEG0 + 1, [0.42, 0.08, 0.5], [0, -0.41, -0.12], U, 'bill'],
      [TAIL, [0.5, 0.25, 0.45], [0, 0.05, 0.15], [0.5, 0, 0], 'coat'],
    ],
    hips: [[-0.3, 0.45, 0.2], [0.3, 0.45, 0.2]],
    leg: 0.45,
    lift: 0.12,
    neck: [0, 1.1, -0.7],
    neckLen: 0.55,
    earDroop: 0,
    tail: [0, 1.05, 0.95],
    wing: [-0.6, 1.15, -0.3],
    pivot: [0, 0.4, -0.2],
    rest: [1.25, 0.1],
    graze: [-0.25, -1.05],
    alert: [1.45, 0.2],
    walk: 2.4,
    flee: 9,
    turn: 4.5,
    gap: 1.7,
    step: 1.8,
    hop: 5,
  },
};
/** Each leg's place in the stride: a trot (diagonal pairs together); a duck's feet alternate. */
const GAIT = [0, math.pi, math.pi, 0];
const COUNT: Record<CritterKind, number> = { sheep: 6, goat: 4, duck: 5 };

interface Critter {
  kind: CritterKind;
  rig: Rig;
  model: Model;
  parts: BasePart[];
  offs: CFrame[];
  joint: number[];
  seed: number;
  home: Vector3;
  x: number;
  z: number;
  y: number;
  yaw: number;
  yawVel: number;
  speed: number;
  /** Stride phase, and how much the legs are swinging (0 standing to 1 walking). */
  phase: number;
  move: number;
  walking: boolean;
  shy: boolean;
  goalX: number;
  goalZ: number;
  wait: number;
  grazing: boolean;
  idleLeft: number;
  lookYaw: number;
  startle: number;
  flee: number;
  fleeX: number;
  fleeZ: number;
  hopY: number;
  hopV: number;
  hover: number;
  sink: number;
  // Pose, eased toward its targets.
  elev: number;
  head: number;
  neckYaw: number;
  pitch: number;
  earUp: number;
  earAge: number;
  earIn: number;
  earSide: number;
  tailAge: number;
  tailIn: number;
  flap: number;
  // The ground: the last point and normal found, the eased tilt, and an eased correction.
  gx: number;
  gy: number;
  gz: number;
  hx: number;
  hy: number;
  hz: number;
  nx: number;
  ny: number;
  nz: number;
  yErr: number;
  water: boolean;
  grounded: boolean;
  rayIn: number;
  t: number;
  acc: number;
}

interface Flock {
  marker: BasePart;
  critters: Critter[];
}

const flocks = new Map<BasePart, Flock>();
const holder = new Instance('Folder');
holder.Name = 'Critters';
const rayParams = new RaycastParams();
rayParams.FilterType = Enum.RaycastFilterType.Exclude;
rayParams.IgnoreWater = false;
rayParams.FilterDescendantsInstances = [holder];

function paints(kind: CritterKind, seed: number): Record<Paint, Color3> {
  const pupil = Color3.fromRGB(22, 20, 20);
  if (kind === 'sheep') {
    const coat = seed % 5 === 0 ? Color3.fromRGB(70, 64, 60) : Color3.fromRGB(240, 238, 230);
    const dark = Color3.fromRGB(40, 36, 34);
    return { coat, dark, horn: dark, bill: dark, eye: Color3.fromRGB(245, 245, 238), pupil, snout: dark, neck: coat };
  }
  if (kind === 'goat') {
    const coat = seed % 2 === 0 ? Color3.fromRGB(150, 110, 70) : Color3.fromRGB(230, 226, 214);
    const horn = Color3.fromRGB(90, 80, 70);
    return { coat, dark: coat.Lerp(new Color3(), 0.3), horn, bill: horn, eye: pupil, pupil, snout: coat.Lerp(Color3.fromRGB(60, 50, 45), 0.45), neck: coat };
  }
  const coat = seed % 3 === 0 ? Color3.fromRGB(120, 90, 60) : Color3.fromRGB(245, 245, 240);
  const bill = Color3.fromRGB(250, 160, 40);
  return { coat, dark: coat, horn: bill, bill, eye: pupil, pupil, snout: bill, neck: seed % 3 === 0 ? Color3.fromRGB(40, 110, 60) : coat };
}

/** Which sculpted piece (art/props/animals.py, "<kind><piece>") rides on each joint. */
const PIECES: [number, string][] = [
  [BODY, 'body'], [NECK, 'neck'], [HEAD, 'head'], [EAR_L, 'earl'], [EAR_R, 'earr'], [TAIL, 'tail'],
  [WING_L, 'wingl'], [WING_R, 'wingr'], [LEG0, 'leg'], [LEG0 + 1, 'leg'], [LEG0 + 2, 'leg'], [LEG0 + 3, 'leg'],
];

/** The paint a sculpted piece's material takes for this animal (black sheep, brown goats, mallards). */
function artPaint(kind: CritterKind, piece: string, mat: string): Paint | undefined {
  if (mat === 'rubber') return 'pupil';
  if (mat === 'wool') return 'coat';
  if (mat === 'horn') return kind === 'goat' ? 'horn' : kind === 'duck' ? 'bill' : 'dark';
  if (mat === 'hide') return kind === 'sheep' || piece === 'leg' ? 'dark' : 'coat';
  if (mat === 'feather') return piece === 'head' || piece === 'neck' ? 'neck' : 'coat';
  return undefined;
}

/** The sculpted pieces on the joints, when uploaded; false leaves the block puppet to be built. */
function artCritter(kind: CritterKind, rig: Rig, colors: Record<Paint, Color3>, model: Model, parts: BasePart[], offs: CFrame[], joint: number[]): boolean {
  const lib = ReplicatedStorage.FindFirstChild('Props');
  if (!lib || !lib.FindFirstChild(kind + 'body')) return false;
  for (const [j, piece] of PIECES) {
    if (j >= LEG0 && j < TAIL && j - LEG0 >= rig.hips.size()) continue;
    const src = lib.FindFirstChild(kind + piece);
    if (!src) continue;
    for (const s of src.GetChildren()) {
      if (!s.IsA('BasePart')) continue;
      const p = s.Clone();
      p.Anchored = true;
      p.CanCollide = false;
      p.CanQuery = false;
      p.CanTouch = false;
      p.CastShadow = piece === 'body' || piece === 'neck' || piece === 'head';
      const paint = artPaint(kind, piece, s.Name);
      const sa = p.FindFirstChildOfClass('SurfaceAppearance');
      if (paint && sa) sa.Color = colors[paint];
      p.Parent = model;
      parts.push(p);
      offs.push(s.CFrame);
      joint.push(j);
    }
  }
  return true;
}

function spawnCritter(kind: CritterKind, seed: number, home: Vector3, x: number, z: number): Critter {
  const rig = RIGS[kind];
  const model = new Instance('Model');
  model.Name = kind;
  const colors = paints(kind, seed);
  const parts: BasePart[] = [];
  const offs: CFrame[] = [];
  const joint: number[] = [];
  const fluffy = kind !== 'duck';
  const sculpted = artCritter(kind, rig, colors, model, parts, offs, joint);
  if (!sculpted) for (const [j, size, at, turn, paint, round] of rig.parts) {
    const p = new Instance('Part');
    // Ball parts are always perfectly round (sized by their smallest side), so a long fleecy
    // body or an egg-shaped head is a block wearing a sphere mesh instead.
    const oval = round && (size[0] !== size[1] || size[1] !== size[2]);
    p.Shape = round && !oval ? Enum.PartType.Ball : Enum.PartType.Block;
    p.Size = new Vector3(size[0], size[1], size[2]);
    if (oval) {
      const mesh = new Instance('SpecialMesh');
      mesh.MeshType = Enum.MeshType.Sphere;
      mesh.Parent = p;
    }
    p.Color = colors[paint];
    p.Material = fluffy && (paint === 'coat' || paint === 'neck') ? Enum.Material.Fabric : Enum.Material.SmoothPlastic;
    p.Anchored = true;
    p.CanCollide = false;
    p.CanQuery = false;
    p.CanTouch = false;
    // Little bits (eyes, ears, feet, horns) cast no shadow: nobody would see it, and it costs.
    p.CastShadow = math.max(size[0], size[1], size[2]) > 0.8;
    p.Parent = model;
    parts.push(p);
    let cf = new CFrame(at[0], at[1], at[2]);
    if (turn) cf = cf.mul(CFrame.Angles(turn[0], turn[1], turn[2]));
    offs.push(cf);
    joint.push(j);
  }
  model.Parent = holder;
  const r = (seed * 0.618034) % 1;
  return {
    kind, rig, model, parts, offs, joint, seed, home,
    x, z, y: home.Y - 1,
    yaw: math.random() * math.pi * 2, yawVel: 0, speed: 0, phase: math.random() * 6, move: 0,
    walking: false, shy: false, goalX: x, goalZ: z, wait: 1 + math.random() * 5,
    grazing: r < 0.6, idleLeft: 1 + math.random() * 3, lookYaw: 0,
    startle: 0, flee: 0, fleeX: 0, fleeZ: 1, hopY: 0, hopV: 0, hover: 0, sink: 0,
    elev: rig.rest[0], head: rig.rest[1], neckYaw: 0, pitch: 0,
    earUp: 0, earAge: 9, earIn: math.random() * 4, earSide: 0, tailAge: 9, tailIn: math.random() * 6, flap: 0,
    gx: x, gy: home.Y - 1, gz: z, hx: 0, hy: 1, hz: 0, nx: 0, ny: 1, nz: 0, yErr: 0,
    water: false, grounded: false, rayIn: 0, t: math.random() * 10, acc: 0,
  };
}

function spawnFlock(marker: BasePart): Flock {
  const said = marker.GetAttribute('Kind');
  const kind: CritterKind = said === 'goat' || said === 'duck' ? said : 'sheep';
  const out: Critter[] = [];
  const n = COUNT[kind];
  for (let i = 0; i < n; i++) {
    // Loosely bunched, not in a ring.
    const a = (i / n) * math.pi * 2 + math.random() * 0.8;
    const r = 3 + math.random() * 7;
    out.push(spawnCritter(kind, i + math.floor(marker.Position.X), marker.Position, marker.Position.X + math.cos(a) * r, marker.Position.Z + math.sin(a) * r));
  }
  return { marker, critters: out };
}

function dropFlock(f: Flock): void {
  for (const c of f.critters) c.model.Destroy();
}

/** Gunfire or a blast at `at`: animals within `radius` jump, then bolt away from it. */
export function scareCritters(at: Vector3, radius: number): void {
  const reach = radius * 1.5;
  for (const [, f] of flocks)
    for (const c of f.critters) {
      const dx = c.x - at.X;
      const dz = c.z - at.Z;
      const d = math.sqrt(dx * dx + dz * dz);
      if (d > reach) continue;
      // Away from the bang, each a little off to one side, so the flock scatters.
      const a = (d > 0.1 ? math.atan2(dx, dz) : math.random() * math.pi * 2) + (math.random() - 0.5) * 1.1;
      c.fleeX = math.sin(a);
      c.fleeZ = math.cos(a);
      if (c.flee > 0) c.flee = math.max(c.flee, 1.5 + math.random());
      else if (c.startle <= 0) c.startle = 0.02 + math.random() * 0.22 + (d / reach) * 0.15;
    }
}

const ease = (rate: number, dt: number) => 1 - math.exp(-rate * dt);
function wrap(a: number): number {
  while (a > math.pi) a -= math.pi * 2;
  while (a < -math.pi) a += math.pi * 2;
  return a;
}

// Players nearby (the critters watch them and shy away when they come close), gathered 4 times a second.
const nearX: number[] = [];
const nearZ: number[] = [];

/** Ground under (x, z) from a little above `y`: its height, normal and whether it's water. */
function probe(x: number, y: number, z: number): RaycastResult | undefined {
  return Workspace.Raycast(new Vector3(x, y + 4, z), new Vector3(0, -40, 0), rayParams);
}

function planeY(c: Critter, x: number, z: number): number {
  return c.gy - (c.hx * (x - c.gx) + c.hz * (z - c.gz)) / math.max(c.hy, 0.3);
}

// Joint frames for the critter being posed, and everything to move this frame (one BulkMoveTo).
const J: CFrame[] = [];
for (let i = 0; i < JOINTS; i++) J.push(new CFrame());
const moveParts: BasePart[] = [];
const moveFrames: CFrame[] = [];

function stepCritter(c: Critter, flock: Critter[], dt: number): void {
  const rig = c.rig;
  const duck = c.kind === 'duck';
  c.t += dt;

  // ---- what it wants to do
  if (c.startle > 0) {
    c.startle -= dt;
    if (c.startle <= 0) {
      c.hopV = rig.hop * (0.8 + math.random() * 0.4);
      c.flee = 2.2 + math.random() * 1.3;
      c.walking = false;
      c.tailAge = 0;
    }
  }
  const fleeing = c.flee > 0;
  let wantYaw = c.yaw;
  let wantSpeed = 0;
  let turnFast = false;
  if (fleeing) {
    c.flee -= dt;
    wantYaw = math.atan2(-c.fleeX, -c.fleeZ);
    wantSpeed = rig.flee * math.clamp(c.flee / 1.2, 0.3, 1);
    turnFast = true;
    if (c.flee <= 0) {
      // Calm down where it ended up, then drift back toward the others.
      c.wait = 1 + math.random() * 2;
      c.grazing = false;
      c.idleLeft = c.wait;
    }
  } else if (c.walking) {
    const dx = c.goalX - c.x;
    const dz = c.goalZ - c.z;
    const dist = math.sqrt(dx * dx + dz * dz);
    if (dist < 0.8) {
      c.walking = false;
      c.shy = false;
      c.wait = 2 + math.random() * 6;
      c.grazing = math.random() < 0.65;
      c.idleLeft = 1.5 + math.random() * 2.5;
    } else {
      wantYaw = math.atan2(-dx, -dz);
      wantSpeed = rig.walk * (c.shy ? 1.4 : 1) * math.clamp(dist / 3, 0.35, 1);
    }
  } else {
    c.wait -= dt;
    c.idleLeft -= dt;
    if (c.idleLeft <= 0) {
      c.grazing = !c.grazing || math.random() < 0.3;
      c.idleLeft = 1.5 + math.random() * 3;
      c.lookYaw = (math.random() - 0.5) * 1.4;
    }
    if (c.wait <= 0) {
      // Wander to somewhere new near home (straying ones head back).
      const a = math.random() * math.pi * 2;
      const r = math.random() * 22;
      c.goalX = c.home.X + math.cos(a) * r;
      c.goalZ = c.home.Z + math.sin(a) * r;
      c.walking = true;
    }
  }
  // Someone close: look at them, and step away if they come right up.
  if (!fleeing && nearX.size() > 0) {
    let best = 400;
    let bx = 0;
    let bz = 0;
    for (let i = 0; i < nearX.size(); i++) {
      const dx = nearX[i] - c.x;
      const dz = nearZ[i] - c.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < best) {
        best = d2;
        bx = dx;
        bz = dz;
      }
    }
    if (best < 400) {
      if (!c.walking) c.lookYaw = math.clamp(wrap(math.atan2(-bx, -bz) - c.yaw), -1.1, 1.1);
      const close = rig.gap + 3;
      if (best < close * close && best > 0.01 && !c.shy) {
        const d = math.sqrt(best);
        c.goalX = c.x - (bx / d) * 8;
        c.goalZ = c.z - (bz / d) * 8;
        c.walking = true;
        c.shy = true;
      }
    }
  }

  // ---- turning and speed: it faces where it goes before it gets going
  const diff = wrap(wantYaw - c.yaw);
  if (wantSpeed > 0 || fleeing) {
    const max = (turnFast ? 7 : 2.6) * dt;
    const turn = math.clamp(diff * ease(rig.turn * (turnFast ? 2 : 1), dt), -max, max);
    c.yaw = wrap(c.yaw + turn);
    c.yawVel = turn / math.max(dt, 1e-3);
    const facing = math.max(0, math.cos(diff));
    wantSpeed *= turnFast ? math.max(0.3, facing) : facing * facing;
  } else c.yawVel = 0;
  c.speed += (wantSpeed - c.speed) * ease(fleeing ? 5 : 2.5, dt);
  if (wantSpeed === 0 && c.speed < 0.02) c.speed = 0;
  const fx = -math.sin(c.yaw);
  const fz = -math.cos(c.yaw);

  // ---- feeling the ground ahead and under it
  c.rayIn -= dt;
  if (c.rayIn <= 0 && (!c.grounded || c.speed > 0.05)) {
    c.rayIn = math.clamp(0.8 / math.max(c.speed, 0.1), 0.06, 0.4);
    const here = probe(c.x, c.y, c.z);
    if (here) {
      const before = c.grounded ? planeY(c, c.x, c.z) : here.Position.Y;
      c.gx = here.Position.X;
      c.gy = here.Position.Y;
      c.gz = here.Position.Z;
      c.hx = here.Normal.X;
      c.hy = here.Normal.Y;
      c.hz = here.Normal.Z;
      c.water = here.Material === Enum.Material.Water;
      const err = before - here.Position.Y;
      c.yErr = math.abs(c.yErr + err) < 1.5 ? c.yErr + err : 0;
      if (!c.grounded) {
        c.grounded = true;
        c.nx = c.hx;
        c.ny = c.hy;
        c.nz = c.hz;
      }
    }
    if (c.speed > 0.2) {
      // Look a stride ahead: a wall, a fence, a drop or (for the land animals) water turns it.
      const reach = rig.gap * 0.6 + 1;
      const ax = c.x + fx * reach;
      const az = c.z + fz * reach;
      const ahead = probe(ax, c.y, az);
      // Measured against the slope it's on, so hillsides are fine but a step, a wall or a drop isn't.
      const rise = ahead ? ahead.Position.Y - planeY(c, ax, az) : -99;
      const steep = ahead !== undefined && ahead.Normal.Y < 0.7;
      const wet = ahead !== undefined && ahead.Material === Enum.Material.Water;
      // And straight ahead at chest height, for walls and fences too tall to look down on.
      const wall = Workspace.Raycast(new Vector3(c.x, c.y + rig.step + 0.3, c.z), new Vector3(fx * reach, 0, fz * reach), rayParams);
      const blocked = wall !== undefined && wall.Instance !== Workspace.Terrain;
      if (blocked || rise > rig.step || rise < -3 || steep || (wet && !duck)) {
        const toHome = math.atan2(-(c.home.X - c.x), -(c.home.Z - c.z));
        if (fleeing) {
          // Swerve, to whichever side leads more toward home.
          const side = wrap(toHome - c.yaw) > 0 ? 1 : -1;
          const a = math.atan2(-c.fleeX, -c.fleeZ) + side * (1.6 + math.random());
          c.fleeX = -math.sin(a);
          c.fleeZ = -math.cos(a);
        } else {
          // Pick somewhere else, between here and home.
          const a = math.random() * math.pi * 2;
          const r = 2 + math.random() * 6;
          c.goalX = (c.x + c.home.X) * 0.5 + math.cos(a) * r;
          c.goalZ = (c.z + c.home.Z) * 0.5 + math.sin(a) * r;
          c.walking = true;
          c.speed *= 0.4;
        }
      }
    }
  }

  // ---- moving
  c.x += fx * c.speed * dt;
  c.z += fz * c.speed * dt;
  // Personal space: nudge apart from flock-mates.
  const push = ease(4, dt);
  for (const o of flock) {
    if (o === c) continue;
    const dx = c.x - o.x;
    const dz = c.z - o.z;
    const d2 = dx * dx + dz * dz;
    if (d2 < rig.gap * rig.gap && d2 > 1e-4) {
      const d = math.sqrt(d2);
      const k = ((rig.gap - d) / d) * 0.5 * push;
      c.x += dx * k;
      c.z += dz * k;
    }
  }
  c.yErr *= math.exp(-dt * 8);
  c.y = planeY(c, c.x, c.z) + c.yErr;
  // The slope under it, eased, tilts it.
  const kn = ease(5, dt);
  c.nx += (c.hx - c.nx) * kn;
  c.ny += (c.hy - c.ny) * kn;
  c.nz += (c.hz - c.nz) * kn;
  const swimming = duck && c.water;
  c.sink += ((swimming ? 0.5 : 0) - c.sink) * ease(4, dt);
  // The jump when startled.
  if (c.hopY > 0 || c.hopV > 0) {
    c.hopV -= 35 * dt;
    c.hopY += c.hopV * dt;
    if (c.hopY <= 0) {
      c.hopY = 0;
      c.hopV = 0;
    }
  }
  c.hover += ((duck && fleeing && !swimming ? 0.45 : 0) - c.hover) * ease(5, dt);

  // ---- the stride, matched to the ground covered so the feet don't slide
  const moving = math.clamp(c.speed / (rig.walk * 0.35) + math.abs(c.yawVel) * 0.5, 0, 1);
  c.move += (moving - c.move) * ease(6, dt);
  const amp = duck ? math.clamp(0.2 + c.speed * 0.1, 0.2, 0.5) : math.clamp(0.12 + c.speed * 0.04, 0.12, 0.45);
  const rate = (c.speed * math.pi) / (2 * rig.leg * math.sin(amp)) + math.abs(c.yawVel) * 2.5;
  c.phase += math.min(rate, duck ? 30 : 24) * dt;
  const fast = duck ? 0 : math.clamp((c.speed - rig.walk) / (rig.flee - rig.walk), 0, 1);
  const swing = amp * c.move * math.sin(c.phase);
  let bob = -rig.leg * (1 - math.cos(swing)) + fast * 0.35 * math.abs(math.sin(c.phase));
  if (swimming) bob = 0.05 * math.sin(c.t * 2.1 + c.seed);
  const breath = (1 - c.move) * 0.025 * math.sin(c.t * 2.3 + c.seed);
  const roll = swimming ? 0 : (duck ? 0.13 : 0.025) * c.move * math.sin(c.phase);

  // ---- pose: neck and head, ears, tail, wings
  const alert = fleeing || c.startle > 0 || c.hopY > 0;
  const grazing = !alert && !c.walking && c.grazing && c.speed < 0.3;
  const pose = alert ? rig.alert : grazing ? rig.graze : rig.rest;
  let wantNeckYaw = 0;
  if (c.walking && !alert) wantNeckYaw = math.clamp(diff * 0.7, -0.6, 0.6);
  else if (grazing) wantNeckYaw = 0.15 * math.sin(c.t * 0.5 + c.seed);
  else if (!alert) wantNeckYaw = c.lookYaw;
  const headRate = alert ? 9 : grazing ? 2.2 : 3.5;
  c.elev += (pose[0] + (c.walking ? 0.04 * math.sin(c.phase * 2) : 0) - c.elev) * ease(headRate, dt);
  c.head += (pose[1] - c.head) * ease(headRate * 1.3, dt);
  c.neckYaw += (wantNeckYaw - c.neckYaw) * ease(3, dt);
  // Nibbling, in little bursts.
  const chew = grazing ? math.max(0, math.noise(c.t * 0.7, c.seed * 0.37)) * 0.18 * math.sin(c.t * 11) : 0;
  const wantPitch = duck ? (grazing ? (swimming ? -0.6 : -0.35) : fleeing ? 0.15 : 0) : fast * 0.07 * math.sin(c.phase * 2);
  c.pitch += (wantPitch - c.pitch) * ease(duck ? 4 : 10, dt);
  c.earUp += ((alert ? 1 : 0) - c.earUp) * ease(6, dt);
  c.earIn -= dt;
  if (c.earIn <= 0) {
    c.earIn = 1.5 + math.random() * 5;
    c.earAge = 0;
    c.earSide = math.random(0, 1);
  }
  c.earAge += dt;
  const flick = c.earAge < 0.3 ? math.sin((c.earAge / 0.3) * math.pi) * 0.7 : 0;
  c.tailIn -= dt;
  if (c.tailIn <= 0) {
    c.tailIn = 2 + math.random() * 7;
    c.tailAge = 0;
  }
  c.tailAge += dt;
  const wag = c.tailAge < 0.8 ? 0.5 * math.sin(c.tailAge * 28) * (1 - c.tailAge / 0.8) : 0;
  c.flap += ((fleeing && duck ? 1 : 0) - c.flap) * ease(6, dt);

  // ---- joints, then the parts on them
  let root = new CFrame(c.x, c.y + c.hopY + c.hover - c.sink, c.z);
  const tilt = math.min(math.acos(math.clamp(c.ny, -1, 1)), 0.45);
  if (tilt > 0.01) {
    const axis = new Vector3(c.nz, 0, -c.nx);
    if (axis.Magnitude > 1e-3) root = root.mul(CFrame.fromAxisAngle(axis.Unit, tilt));
  }
  root = root.mul(CFrame.Angles(0, c.yaw, 0));
  const base = root.mul(new CFrame(0, bob, 0));
  const [px, py, pz] = rig.pivot;
  const body = base.mul(new CFrame(px, py + breath, pz)).mul(CFrame.Angles(c.pitch, 0, roll)).mul(new CFrame(-px, -py, -pz));
  J[BODY] = body;
  const [nx, ny, nz] = rig.neck;
  J[NECK] = body.mul(new CFrame(nx, ny, nz)).mul(CFrame.Angles(0, c.neckYaw, 0)).mul(CFrame.Angles(c.elev - c.pitch, 0, 0));
  J[HEAD] = J[NECK].mul(new CFrame(0, 0, -rig.neckLen)).mul(CFrame.Angles(c.head - c.elev + chew, 0, c.neckYaw * -0.25));
  if (rig.ear) {
    const [ex, ey, ez] = rig.ear;
    const droop = rig.earDroop * (1 - c.earUp * 0.8);
    J[EAR_L] = J[HEAD].mul(new CFrame(ex, ey, ez)).mul(CFrame.Angles(0, 0, droop - (c.earSide === 0 ? flick : 0)));
    J[EAR_R] = J[HEAD].mul(new CFrame(-ex, ey, ez)).mul(CFrame.Angles(0, 0, -droop + (c.earSide === 1 ? flick : 0)));
  }
  for (let i = 0; i < rig.hips.size(); i++) {
    const [hx, hy, hz] = rig.hips[i];
    const step = c.phase + GAIT[duck ? i * 2 : i];
    const lift = rig.lift * c.move * math.max(0, math.cos(step));
    J[LEG0 + i] = base.mul(new CFrame(hx, hy + lift, hz)).mul(CFrame.Angles(amp * c.move * math.sin(step) - (duck ? c.hover * 1.2 : 0), 0, 0));
  }
  const [tx, ty, tz] = rig.tail;
  J[TAIL] = body.mul(new CFrame(tx, ty, tz)).mul(CFrame.Angles(c.earUp * (duck ? 0 : 0.5), wag, 0));
  if (rig.wing) {
    const [wx, wy, wz] = rig.wing;
    const a = 0.05 + c.flap * (0.8 + 0.7 * math.sin(c.t * 26)) + (c.tailAge < 0.5 && duck ? 0.25 * math.sin(c.tailAge * 30) : 0);
    J[WING_L] = body.mul(new CFrame(wx, wy, wz)).mul(CFrame.Angles(0, 0, -a));
    J[WING_R] = body.mul(new CFrame(-wx, wy, wz)).mul(CFrame.Angles(0, 0, a));
  }
  for (let i = 0; i < c.parts.size(); i++) {
    moveParts.push(c.parts[i]);
    moveFrames.push(J[c.joint[i]].mul(c.offs[i]));
  }
}

let crowdCheck = 0;

let callIn = 3;
function stepCritters(dt: number, cam: Camera): void {
  const eye = cam.CFrame.Position;
  const look = cam.CFrame.LookVector;
  const budget = perf();
  // Fewer animals on weaker devices: they only come to life closer in.
  const spawnR = math.min(320, budget.animHalf * 1.3 + 40);
  for (const marker of CollectionService.GetTagged('Pasture')) {
    if (!marker.IsA('BasePart')) continue;
    const d = marker.Position.sub(eye).Magnitude;
    const flock = flocks.get(marker);
    if (!flock && d < spawnR) flocks.set(marker, spawnFlock(marker));
    else if (flock && d > spawnR + 100) {
      dropFlock(flock);
      flocks.delete(marker);
    }
  }
  crowdCheck -= dt;
  if (crowdCheck <= 0) {
    crowdCheck = 0.25;
    nearX.clear();
    nearZ.clear();
    const chars: Instance[] = [holder];
    for (const pl of everyone()) {
      const ch = pl.Character;
      if (!ch) continue;
      chars.push(ch);
      const r = ch.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
      if (r) {
        nearX.push(r.Position.X);
        nearZ.push(r.Position.Z);
      }
    }
    // Animals walk on the ground, not on players.
    rayParams.FilterDescendantsInstances = chars;
  }
  moveParts.clear();
  moveFrames.clear();
  for (const [marker, flock] of flocks) {
    if (!marker.Parent) {
      dropFlock(flock);
      flocks.delete(marker);
      continue;
    }
    // Close flocks move every frame; far ones, and ones behind the camera, less often.
    const off = marker.Position.sub(eye);
    const d = off.Magnitude;
    let every = d < budget.animFull ? 0 : d < budget.animHalf ? 1 / 30 : 1 / 12;
    if (d > budget.animUnseen && off.Dot(look) < 0) every = math.max(every, 1 / 8);
    for (const c of flock.critters) {
      c.acc += dt;
      if (c.acc < every) continue;
      const h = math.min(c.acc, 0.25);
      c.acc = 0;
      stepCritter(c, flock.critters, h);
    }
  }
  if (moveParts.size() > 0) Workspace.BulkMoveTo(moveParts, moveFrames, Enum.BulkMoveMode.FireCFrameChanged);
  // Now and then one of the animals near the camera calls out.
  callIn -= dt;
  if (callIn <= 0) {
    callIn = 2.5 + math.random() * 5;
    const near: Critter[] = [];
    for (const [, flock] of flocks)
      for (const c of flock.critters) if ((c.x - eye.X) ** 2 + (c.z - eye.Z) ** 2 < 90 * 90) near.push(c);
    if (near.size() > 0) {
      const c = near[math.random(1, near.size()) - 1];
      play(c.kind, { at: new Vector3(c.x, c.y + 1.5, c.z) });
    }
  }
}

// ---------------------------------------------------------------- start


// ---------------------------------------------------------------- vanes and flags
// Weathervanes ("Vane" models pivoting on their spindle, arrow point along -Z) swing round to
// point into the wind, overshooting a little and hunting about it the way a real vane does.
// Flag cloths ("Flag", with a "Hinge" CFrame attribute) swing about the hinge's Y axis: a
// fluttering pole flag when the hinge stands up, a gentle sway for banners hung from an arm.
// Both only move near the camera; far ones hold their last pose.

interface Vane { model: Model; at: Vector3; yaw: number; spin: number; seed: number }
interface Flag { part: BasePart; hinge: CFrame; rest: CFrame; upright: boolean; angle: number; seed: number }
const vanes = new Map<Model, Vane>();
const flags = new Map<BasePart, Flag>();
const NEAR_SWING = 260;

function addVane(m: Instance): void {
  if (!m.IsA('Model') || vanes.has(m)) return;
  const pivot = m.GetPivot();
  const look = pivot.LookVector;
  vanes.set(m, { model: m, at: pivot.Position, yaw: math.atan2(-look.X, -look.Z), spin: 0, seed: math.random() * 100 });
}

function addFlag(p: Instance): void {
  if (!p.IsA('BasePart') || flags.has(p)) return;
  const hinge = p.GetAttribute('Hinge');
  if (!typeIs(hinge, 'CFrame')) return;
  flags.set(p, {
    part: p,
    hinge,
    rest: hinge.Inverse().mul(p.CFrame),
    upright: math.abs(hinge.UpVector.Y) > 0.7,
    angle: 0,
    seed: math.random() * 100,
  });
}

/** The angle to turn toward, wrapped to the short way round. */
function wrapPi(a: number): number {
  return ((a + math.pi) % (2 * math.pi)) - math.pi;
}

function stepSwingers(dt: number, cam: Vector3): void {
  const wind = Workspace.GlobalWind;
  const flat = new Vector3(wind.X, 0, wind.Z);
  const strength = math.clamp(flat.Magnitude / 12, 0.15, 1.6);
  const t = os.clock();
  // The arrow points to where the wind comes from: its -Z looks along -wind.
  const windYaw = flat.Magnitude > 0.01 ? math.atan2(flat.X, flat.Z) : undefined;
  const h = math.min(dt, 1 / 20);
  for (const [, v] of vanes) {
    if (v.at.sub(cam).Magnitude > NEAR_SWING) continue;
    // Gusts nudge the target about so it never sits dead still.
    const target = (windYaw ?? v.yaw) + math.noise(t * 0.25, v.seed) * 0.5 / strength;
    // A lightly damped spring on the yaw: swings past and settles, like a free vane.
    const accel = wrapPi(target - v.yaw) * 6 * strength - v.spin * 1.6;
    v.spin += accel * h;
    v.yaw = wrapPi(v.yaw + v.spin * h);
    v.model.PivotTo(new CFrame(v.at).mul(CFrame.Angles(0, v.yaw, 0)));
  }
  for (const [, f] of flags) {
    if (f.hinge.Position.sub(cam).Magnitude > NEAR_SWING) continue;
    let target: number;
    if (f.upright) {
      // A pole flag streams out and flutters: a fast ripple over a slower billow, harder in wind.
      target = (math.sin(t * (5 + strength * 3) + f.seed) * 0.12 + math.noise(t * 1.3, f.seed) * 0.35) * strength;
    } else {
      // A banner hung from an arm sways gently, mostly with the gusts.
      target = (math.noise(t * 0.6, f.seed) * 0.12 + math.sin(t * 1.7 + f.seed) * 0.025) * strength;
    }
    f.angle += (target - f.angle) * (1 - math.exp(-dt * 8));
    f.part.CFrame = f.hinge.mul(CFrame.Angles(0, f.angle, 0)).mul(f.rest);
  }
}


// ---------------------------------------------------------------- barn doors
// The home barns' door leaves ("BarnDoor"): the server moves each leaf straight to where it ends
// up and sets "Open" (round.ts swingDoors); here the swing is played locally, every frame, so it
// is smooth instead of arriving in network-rate steps. Opening swings out with a little bounce
// past the stop; closing is a quicker, firm push.

/** Where a leaf sits when open: turned 105 degrees outward about its outer edge (as round.ts). */
function doorSwung(closed: CFrame, hinge: CFrame, side: number): CFrame {
  return hinge.mul(CFrame.Angles(0, math.rad(-side * 105), 0)).mul(hinge.Inverse()).mul(closed);
}

const doorTweens = new Map<BasePart, Tween>();

function addDoor(p: Instance): void {
  if (!p.IsA('BasePart')) return;
  // A new barn's doors start with no "Open" at all; being marked shut then is not a swing.
  let was = p.GetAttribute('Open') === true;
  p.GetAttributeChangedSignal('Open').Connect(() => {
    const now = p.GetAttribute('Open') === true;
    if (now === was) return;
    was = now;
    const closed = p.GetAttribute('Closed');
    const hinge = p.GetAttribute('Hinge');
    const side = p.GetAttribute('Side');
    if (!typeIs(closed, 'CFrame') || !typeIs(hinge, 'CFrame') || !typeIs(side, 'number')) return;
    const open = now;
    const swung = doorSwung(closed, hinge, side);
    // Start from wherever a swing already under way has got to; otherwise from the other end
    // (the server's jump to the end may have landed a moment before this signal).
    const running = doorTweens.get(p);
    let from = open ? closed : swung;
    if (running && running.PlaybackState === Enum.PlaybackState.Playing) {
      from = p.CFrame;
      running.Cancel();
    }
    p.CFrame = from;
    const tween = TweenService.Create(
      p,
      new TweenInfo(open ? 2.2 : 1.2, open ? Enum.EasingStyle.Back : Enum.EasingStyle.Quad, Enum.EasingDirection.Out),
      { CFrame: open ? swung : closed },
    );
    doorTweens.set(p, tween);
    tween.Play();
    play('creak', { at: p.Position, pitch: open ? 0.9 : 1.1 });
  });
}

export function startPropFx(): void {
  holder.Parent = Workspace;
  remote('Prop').OnClientEvent.Connect((what: unknown, at: unknown, size: unknown, color: unknown, kind: unknown) => {
    if (!typeIs(at, 'Vector3') || !typeIs(size, 'Vector3') || !typeIs(color, 'Color3')) return;
    if (what === 'straw') straw.fire(new CFrame(at), 1);
    else if (what === 'break') chunks(at, size, color, tostring(kind));
    else if (what === 'crack') dust.fire(new CFrame(at), 0.4, new Color3(0.9, 0.95, 1));
  });
  lit = currentLook().night || matchState().GetAttribute('cityMood') === 'evening';
  for (const p of CollectionService.GetTagged('Lamp')) addLamp(p);
  for (const p of CollectionService.GetTagged('Window')) addWindow(p);
  CollectionService.GetInstanceAddedSignal('Lamp').Connect(addLamp);
  CollectionService.GetInstanceAddedSignal('Window').Connect(addWindow);
  for (const d of CollectionService.GetTagged('BarnDoor')) addDoor(d);
  CollectionService.GetInstanceAddedSignal('BarnDoor').Connect(addDoor);
  CollectionService.GetInstanceRemovedSignal('BarnDoor').Connect((d) => {
    if (d.IsA('BasePart')) doorTweens.delete(d);
  });
  for (const m of CollectionService.GetTagged('Vane')) addVane(m);
  for (const p of CollectionService.GetTagged('Flag')) addFlag(p);
  CollectionService.GetInstanceAddedSignal('Vane').Connect(addVane);
  CollectionService.GetInstanceAddedSignal('Flag').Connect(addFlag);
  CollectionService.GetInstanceRemovedSignal('Vane').Connect((m) => {
    if (m.IsA('Model')) vanes.delete(m);
  });
  CollectionService.GetInstanceRemovedSignal('Flag').Connect((p) => {
    if (p.IsA('BasePart')) flags.delete(p);
  });
  CollectionService.GetInstanceAddedSignal('Sunbeam').Connect(showSunbeam);
  for (const s of CollectionService.GetTagged('Sunbeam')) showSunbeam(s);
  CollectionService.GetInstanceRemovedSignal('Lamp').Connect((p) => {
    if (p.IsA('BasePart')) lamps.delete(p);
  });
  CollectionService.GetInstanceRemovedSignal('Window').Connect((p) => {
    if (p.IsA('BasePart')) windows.delete(p);
  });
  let check = 0;
  let flick = 0;
  RunService.RenderStepped.Connect((dt) => {
    check -= dt;
    if (check <= 0) {
      check = 1;
      // The city's evening is lit before it is dark.
      setNight(currentLook().night || matchState().GetAttribute('cityMood') === 'evening');
      nearestLights();
    }
    stepLights(dt);
    if (rankSoon) {
      rankSoon = false;
      nearestLights();
    }
    flick -= dt;
    if (flick <= 0) {
      flick = 1 / 15;
      flicker();
    }
    const cam = Workspace.CurrentCamera;
    if (cam) {
      stepCritters(dt, cam);
      stepSwingers(dt, cam.CFrame.Position);
    }
  });
}
