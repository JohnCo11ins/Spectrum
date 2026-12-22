import { skinEgg, wearing } from './cosmetics/fx';
import { Players, RunService, Workspace } from '@rbxts/services';
import type { WeaponDef, WeaponId } from 'shared/weapons';
import { GRAVITY } from 'shared/movement';
import {
  BUTTER,
  Pool,
  TEX,
  detail,
  eggBurst,
  emitter,
  fade,
  farmBlast,
  grow,
  kit,
  kp,
  muzzlePoint,
  popHit,
  scuff,
  smallHit,
  surfaceColor,
  type Spec,
} from './weaponfx';
import { chiliHit, bees, hayHit, lidOff, milkPool, peaHit, pumpkinPool, seedHit, shredHit, turnipPool, waterHit } from './weaponhits';
import { line, travel } from './beams';
import { fxScale } from './fxbudget';

/**
 * What each weapon's shots look like in flight and where they land: eggs, popcorn, pumpkins,
 * turnips, milk churns, chili bolts and seeds for the projectiles; tracers, a pea-green rail,
 * bee-yellow lightning, a water stream and hay pellets for the hitscan weapons.
 */

interface Look {
  shape: Enum.PartType;
  size: Vector3;
  color: Color3;
  material: Enum.Material;
  /** Mesh stretch (for egg and turnip shapes). */
  stretch?: Vector3;
  /** A soft shine. */
  shine?: number;
  trail: [Color3, Color3, number, number]; // head colour, tail colour, lifetime, glow
}

const LOOKS: Partial<Record<WeaponId, Look>> = {
  DawnFlare: {
    shape: Enum.PartType.Ball, size: new Vector3(1.1, 1.1, 1.1), color: Color3.fromRGB(255, 236, 170),
    material: Enum.Material.Neon, trail: [Color3.fromRGB(255, 250, 225), Color3.fromRGB(255, 190, 90), 0.45, 1],
  },
  StarCrossbow: {
    shape: Enum.PartType.Ball, size: new Vector3(0.75, 0.75, 0.75), color: Color3.fromRGB(255, 214, 84),
    material: Enum.Material.Neon, stretch: new Vector3(0.75, 0.75, 1.5), trail: [Color3.fromRGB(255, 226, 110), Color3.fromRGB(255, 150, 20), 0.22, 1],
  },
  EggLauncher: {
    shape: Enum.PartType.Ball, size: new Vector3(1.4, 1.4, 1.4), color: Color3.fromRGB(250, 243, 226),
    material: Enum.Material.SmoothPlastic, stretch: new Vector3(0.8, 0.8, 1.12), shine: 0.12,
    trail: [Color3.fromRGB(255, 252, 240), Color3.fromRGB(255, 205, 110), 0.3, 0.35],
  },
  CornPopper: {
    shape: Enum.PartType.Ball, size: new Vector3(0.45, 0.45, 0.45), color: Color3.fromRGB(255, 236, 160),
    material: Enum.Material.Neon, trail: [Color3.fromRGB(255, 250, 215), Color3.fromRGB(255, 190, 60), 0.07, 1],
  },
  TurnipSeeker: {
    shape: Enum.PartType.Ball, size: new Vector3(1.3, 1.3, 1.3), color: Color3.fromRGB(205, 120, 220),
    material: Enum.Material.SmoothPlastic, stretch: new Vector3(0.8, 0.8, 1.4),
    trail: [Color3.fromRGB(255, 245, 255), Color3.fromRGB(190, 190, 190), 0.6, 0.1],
  },
  PumpkinLobber: {
    shape: Enum.PartType.Ball, size: new Vector3(1.5, 1.5, 1.5), color: Color3.fromRGB(240, 130, 30),
    material: Enum.Material.SmoothPlastic, stretch: new Vector3(1.1, 0.85, 1.1),
    trail: [Color3.fromRGB(255, 190, 110), Color3.fromRGB(255, 140, 40), 0.2, 0.2],
  },
  BigThump: {
    // A steel milk churn (plan 3.23): lid, knob, neck band and handles are added in buildShot.
    shape: Enum.PartType.Cylinder, size: new Vector3(2.4, 1.8, 1.8), color: Color3.fromRGB(206, 213, 222),
    material: Enum.Material.SmoothPlastic, shine: 0.15,
    trail: [Color3.fromRGB(255, 255, 255), Color3.fromRGB(220, 235, 245), 0.35, 0.2],
  },
  ChiliSizzler: {
    shape: Enum.PartType.Ball, size: new Vector3(0.6, 0.6, 0.6), color: Color3.fromRGB(255, 90, 30),
    material: Enum.Material.Neon, stretch: new Vector3(0.7, 0.7, 1.6), trail: [Color3.fromRGB(255, 230, 120), Color3.fromRGB(255, 50, 20), 0.12, 1],
  },
  SunflowerPip: {
    shape: Enum.PartType.Ball, size: new Vector3(0.35, 0.35, 0.35), color: Color3.fromRGB(60, 45, 30),
    material: Enum.Material.SmoothPlastic, stretch: new Vector3(0.6, 0.6, 1.3),
    trail: [Color3.fromRGB(255, 235, 120), Color3.fromRGB(255, 200, 40), 0.08, 0.8],
  },
};

/**
 * Set a shot's trail colours for this flight: an enemy's shot (team modes) fades into a thin edge
 * of their team colour, so incoming fire stands out from your team's (plan 2.14).
 */
export function tintShot(p: BasePart, def: WeaponDef, enemy?: Color3): void {
  const look = LOOKS[def.id] ?? LOOKS.CornPopper!;
  let [head, tail] = look.trail;
  const trail = p.FindFirstChildOfClass('Trail');
  // Every third popcorn round is a tracer: a longer butter-gold streak, so a stream of fire reads
  // as a stream (plan 3.06).
  if (def.id === 'CornPopper') {
    cornRounds++;
    const tracerRound = cornRounds % 3 === 0;
    if (trail) trail.Lifetime = tracerRound ? 0.2 : look.trail[2];
    if (tracerRound) [head, tail] = [Color3.fromRGB(255, 245, 200), BUTTER];
    const w = tracerRound ? 0.17 : 0.11;
    const a0 = p.FindFirstChild('TrailA') as Attachment | undefined;
    const a1 = p.FindFirstChild('TrailB') as Attachment | undefined;
    if (a0 && a1) {
      a0.Position = new Vector3(0, w, 0);
      a1.Position = new Vector3(0, -w, 0);
    }
    // A kernel until it pops partway out (plan 3.04).
    p.Size = look.size;
    p.Color = look.color;
    p.Material = look.material;
  }
  if (trail) trail.Color = new ColorSequence(head, enemy ? tail.Lerp(enemy, 0.55) : tail);
  popped.delete(p);
}

let cornRounds = 0;
/** Popcorn rounds that have popped this flight. */
const popped = new Set<BasePart>();

/** A kernel bursting open in flight: a butter glint and a couple of flakes of husk. */
const kernelPop = new Pool(
  (at) =>
    kit(at, [
      [{ texture: TEX.glint, color: Color3.fromRGB(255, 250, 225), size: grow(1.1, 0), transparency: fade(0, 1), lifetime: [0.06, 0.09], light: 1, zoff: 0.5 }, 1],
      [{ texture: TEX.chip, color: Color3.fromRGB(214, 150, 52), size: 0.12, transparency: fade(0, 0.4), lifetime: [0.3, 0.5],
        speed: [4, 8], spread: 180, accel: new Vector3(0, -GRAVITY * 0.4, 0), spin: [-500, 500] }, 2],
    ]),
  6,
);

/**
 * Called every frame a shot flies (weapons.ts): popcorn pops partway out (plan 3.04), and the
 * pumpkin's carved face flickers, faster as its fuse runs down (plan 3.20).
 */
export function shotTick(p: BasePart, id: WeaponId, t: number, life: number): void {
  if (id === 'CornPopper') {
    if (t > 0.05 && !popped.has(p)) {
      popped.add(p);
      p.Size = new Vector3(0.72, 0.72, 0.72);
      p.Color = Color3.fromRGB(255, 248, 228);
      p.Material = Enum.Material.SmoothPlastic;
      const cam = Workspace.CurrentCamera;
      if (cam && p.Position.sub(cam.CFrame.Position).Magnitude < 120) kernelPop.fire(new CFrame(p.Position), 1, undefined, detail(p.Position, 1));
    }
  } else if (id === 'PumpkinLobber') {
    const glow = p.FindFirstChildOfClass('PointLight');
    const k = math.clamp(t / life, 0, 1);
    const rate = 5 + 28 * k * k;
    const flick = 0.5 + 0.5 * math.sin(os.clock() * rate * math.pi);
    if (glow) glow.Brightness = 0.8 + 1.6 * flick * (0.5 + k * 0.5);
    for (const [face] of tops.get(p) ?? []) if (face.Name === 'Face') face.Transparency = 0.35 * (1 - flick);
  }
}

/**
 * How a shot turns as it flies, given its running `spin`: the turnip spirals along its length
 * (plan 3.18), the churn tumbles end over end (3.23), other lobbed shots wobble, small rounds tumble.
 */
export function shotPose(id: WeaponId, spin: number): CFrame {
  if (id === 'TurnipSeeker') return CFrame.Angles(0, 0, spin * 2.4);
  if (id === 'BigThump') return CFrame.Angles(spin * 0.8, 0, 0).mul(CFrame.Angles(0, math.pi / 2, 0));
  return CFrame.Angles(math.sin(spin) * 0.35, 0, spin);
}

/** A shot touching down and bouncing on (plan 3.21). */
export function bounced(id: WeaponId, hit: RaycastResult): void {
  scuff(hit, id === 'PumpkinLobber' ? 1 : 0.8);
}

/**
 * The pieces carried on a shot (leafy tops, stalks, a pumpkin's carved face, a churn's lid and
 * handles) and where each sits on it. `flutter` pieces flap as they fly (the turnip's leaves).
 */
const tops = new Map<BasePart, [BasePart, CFrame, boolean][]>();

/** Put a shot (and the pieces it carries) at `cf`. */
export function placeShot(p: BasePart, cf: CFrame): void {
  p.CFrame = cf;
  const list = tops.get(p);
  if (!list) return;
  const flap = math.sin(os.clock() * 32) * 0.35;
  for (const [piece, off, flutter] of list) piece.CFrame = flutter ? cf.mul(off).mul(CFrame.Angles(flap, 0, 0)) : cf.mul(off);
}

/** Add a piece to shot `p`, at `off` from its centre. */
function piece(p: BasePart, name: string, shape: Enum.PartType, size: Vector3, color: Color3, material: Enum.Material, off: CFrame, flutter = false): BasePart {
  const part = new Instance('Part');
  part.Name = name;
  part.Shape = shape;
  part.Anchored = true;
  part.CanCollide = false;
  part.CanQuery = false;
  part.CanTouch = false;
  part.CastShadow = false;
  part.Size = size;
  part.Color = color;
  part.Material = material;
  part.Parent = p;
  const list = tops.get(p) ?? [];
  list.push([part, off, flutter]);
  tops.set(p, list);
  return part;
}

/**
 * What streams off each shot as it flies (plan 3.16, 3.24, 3.27, 3.30): emitters on the shot that
 * run while it flies, at `rate` a second on the best devices.
 */
const FLYING: Partial<Record<WeaponId, [Spec, number][]>> = {
  DawnFlare: [
    // Sparks fizzing off it, falling away behind.
    [{ texture: TEX.glint, color: Color3.fromRGB(255, 215, 120), size: grow(0.6, 0), transparency: fade(0, 1), lifetime: [0.4, 0.8], speed: [2, 7],
      spread: 180, drag: 2, accel: new Vector3(0, -10, 0), light: 1 }, 40],
  ],
  StarCrossbow: [
    // Gold twinkles left hanging where it passed, and glowing dust between them.
    [{ texture: TEX.glint, color: Color3.fromRGB(255, 206, 80), size: grow(0.75, 0), transparency: fade(0, 1), lifetime: [0.35, 0.8], speed: [0.5, 3],
      spread: 180, drag: 2, light: 1 }, 45],
    [{ texture: TEX.core, color: Color3.fromRGB(255, 180, 40), size: grow(0.9, 0.1), transparency: fade(0.35, 1), lifetime: [0.15, 0.3], speed: [0, 1],
      spread: 180, light: 1 }, 40],
  ],
  TurnipSeeker: [
    // A puffy rocket trail, with clods of earth and bits of leaf.
    [{ texture: TEX.smoke, color: new ColorSequence(Color3.fromRGB(250, 246, 240), Color3.fromRGB(190, 185, 180)), size: grow(0.5, 2.6),
      transparency: new NumberSequence([kp(0, 0.25), kp(0.6, 0.6), kp(1, 1)]), lifetime: [0.7, 1.0], speed: [0.5, 1.5], spread: 180,
      drag: 2, spin: [-60, 60], wind: true }, 40],
    [{ texture: TEX.chip, color: Color3.fromRGB(110, 85, 60), size: 0.18, transparency: fade(0, 0.3), lifetime: [0.5, 0.8], speed: [1, 3],
      spread: 180, accel: new Vector3(0, -GRAVITY * 0.5, 0), spin: [-400, 400] }, 5],
    [{ texture: TEX.chip, color: Color3.fromRGB(100, 170, 65), size: 0.2, transparency: fade(0, 0.4), lifetime: [0.6, 0.9], speed: [1, 3],
      spread: 180, drag: 2, accel: new Vector3(0, -5, 0), spin: [-300, 300] }, 3],
  ],
  BigThump: [
    // Milk sloshing out as it tumbles.
    [{ texture: TEX.smoke, color: Color3.fromRGB(252, 252, 248), size: grow(0.4, 0.2), transparency: fade(0, 0.3), lifetime: [0.5, 0.8],
      speed: [3, 6], spread: 180, accel: new Vector3(0, -GRAVITY * 0.5, 0) }, 16],
  ],
  ChiliSizzler: [
    // Little flames licking off it, and a trail of embers.
    [{ texture: TEX.core, color: new ColorSequence(Color3.fromRGB(255, 230, 130), Color3.fromRGB(255, 60, 20)), size: grow(0.7, 0.1),
      transparency: fade(0.1, 1), lifetime: [0.12, 0.2], speed: [1, 3], spread: 180, accel: new Vector3(0, 6, 0), light: 1 }, 45],
    [{ texture: TEX.sparks, color: new ColorSequence(Color3.fromRGB(255, 200, 90), Color3.fromRGB(255, 70, 20)), size: 0.14,
      transparency: fade(0, 1), lifetime: [0.5, 0.9], speed: [0.5, 2], spread: 180, drag: 1, accel: new Vector3(0, -3, 0), light: 1 }, 16],
  ],
  SunflowerPip: [
    // A few yellow petals shed along the way.
    [{ texture: TEX.chip, color: new ColorSequence(Color3.fromRGB(255, 226, 60), Color3.fromRGB(245, 185, 35)), size: 0.22,
      transparency: fade(0, 0.4), lifetime: [0.5, 0.8], speed: [1, 3], spread: 180, drag: 3, accel: new Vector3(0, -4, 0),
      spin: [-300, 300], wind: true }, 10],
  ],
};

/** The part drawn for a projectile in flight. */
/**
 * Shots are pooled (plan 12.05): a finished shot goes back on a shelf for its weapon and egg
 * skin and is handed out again, rather than built for every trigger pull and thrown away.
 */
const shelves = new Map<string, BasePart[]>();
const SHELF = 24;

function shelfKey(def: WeaponDef, shooter?: Player): string {
  return def.id === 'EggLauncher' ? `${def.id}|${wearing(shooter, 'egg') ?? ''}` : def.id;
}

/** Hand back a shot that has landed or run out of time. */
export function releaseShot(p: BasePart): void {
  const key = p.GetAttribute('Shelf');
  const shelf = typeIs(key, 'string') ? shelves.get(key) : undefined;
  if (!shelf || shelf.size() >= SHELF) {
    tops.delete(p);
    p.Destroy();
    return;
  }
  for (const d of p.GetDescendants()) {
    if (d.IsA('Trail')) d.Enabled = false;
    else if (d.IsA('ParticleEmitter')) d.Enabled = false;
  }
  p.Parent = undefined;
  shelf.push(p);
}

/** Call once a shot from the shelf has been moved to where it starts, so its trail doesn't streak from its last flight. */
export function wakeShot(p: BasePart): void {
  for (const d of p.GetDescendants())
    if (d.IsA('Trail') && !d.Enabled) {
      d.Clear();
      d.Enabled = true;
    } else if (d.IsA('ParticleEmitter')) {
      // What streams off it, fewer on weaker devices and none far off.
      const rate = d.GetAttribute('Rate');
      const k = detail(p.Position, 4);
      d.Rate = typeIs(rate, 'number') ? rate * k : 0;
      d.Clear();
      d.Enabled = k > 0;
    }
}

export function shotPart(def: WeaponDef, shooter?: Player): BasePart {
  const key = shelfKey(def, shooter);
  let shelf = shelves.get(key);
  if (!shelf) {
    shelf = [];
    shelves.set(key, shelf);
  }
  const used = shelf.pop();
  if (used) {
    used.Parent = Workspace;
    return used;
  }
  const p = buildShot(def, shooter);
  p.SetAttribute('Shelf', key);
  return p;
}

function buildShot(def: WeaponDef, shooter?: Player): BasePart {
  const look = LOOKS[def.id] ?? LOOKS.CornPopper!;
  const p = new Instance('Part');
  p.Anchored = true;
  p.CanCollide = false;
  p.CanQuery = false;
  p.CanTouch = false;
  p.CastShadow = false;
  p.Shape = look.shape;
  p.Size = look.size;
  p.Color = look.color;
  p.Material = look.material;
  if (look.stretch) {
    const mesh = new Instance('SpecialMesh');
    mesh.MeshType = Enum.MeshType.Sphere;
    mesh.Scale = look.stretch;
    mesh.Parent = p;
  }
  if (def.id === 'TurnipSeeker' || def.id === 'PumpkinLobber') {
    // A green leafy top (turnip) or stalk (pumpkin) at the back. It is a separate anchored part
    // moved with the shot (`placeShot`), not welded on, so the engine has no assembly to
    // rebuild every frame (weapon effects plan 1.12).
    const leaf = new Instance('Part');
    leaf.Name = 'Top';
    leaf.Anchored = true;
    leaf.CanCollide = false;
    leaf.CanQuery = false;
    leaf.CanTouch = false;
    leaf.CastShadow = false;
    leaf.Size = def.id === 'TurnipSeeker' ? new Vector3(0.7, 0.15, 0.6) : new Vector3(0.2, 0.2, 0.35);
    leaf.Color = Color3.fromRGB(90, 160, 60);
    leaf.Material = Enum.Material.SmoothPlastic;
    leaf.Parent = p;
    tops.set(p, [[leaf, new CFrame(0, def.id === 'PumpkinLobber' ? 0.7 : 0, def.id === 'TurnipSeeker' ? 0.85 : 0), def.id === 'TurnipSeeker']]);
  }
  if (def.id === 'TurnipSeeker') {
    // A second leaf, crossed, so the top reads as a tuft from any side.
    piece(p, 'Top', Enum.PartType.Block, new Vector3(0.15, 0.7, 0.6), Color3.fromRGB(110, 175, 70), Enum.Material.SmoothPlastic, new CFrame(0, 0, 0.85), true);
  } else if (def.id === 'PumpkinLobber') {
    // A carved face glowing from inside, on both sides as it rolls (plan 3.20).
    const glowColor = Color3.fromRGB(255, 200, 80);
    for (const side of [1, -1]) {
      const x = 0.8 * side;
      for (const z of [-0.24, 0.24])
        piece(p, 'Face', Enum.PartType.Block, new Vector3(0.08, 0.2, 0.2), glowColor, Enum.Material.Neon,
          new CFrame(x, 0.16, z).mul(CFrame.Angles(math.pi / 4, 0, 0)));
      piece(p, 'Face', Enum.PartType.Block, new Vector3(0.08, 0.12, 0.56), glowColor, Enum.Material.Neon, new CFrame(x * 0.98, -0.2, 0));
    }
    const light = new Instance('PointLight');
    light.Color = Color3.fromRGB(255, 150, 50);
    light.Range = 7;
    light.Brightness = 1.2;
    light.Shadows = false;
    light.Parent = p;
  } else if (def.id === 'BigThump') {
    // A churn: a lid with a knob at one end, a band round its neck and two handles (plan 3.23).
    const steel = Color3.fromRGB(160, 170, 182);
    piece(p, 'Lid', Enum.PartType.Cylinder, new Vector3(0.22, 1.95, 1.95), steel, Enum.Material.Metal, new CFrame(1.22, 0, 0));
    piece(p, 'Knob', Enum.PartType.Ball, new Vector3(0.45, 0.45, 0.45), steel, Enum.Material.Metal, new CFrame(1.38, 0, 0));
    piece(p, 'Band', Enum.PartType.Cylinder, new Vector3(0.18, 1.86, 1.86), steel, Enum.Material.Metal, new CFrame(0.65, 0, 0));
    for (const z of [-0.97, 0.97])
      piece(p, 'Handle', Enum.PartType.Block, new Vector3(0.5, 0.32, 0.14), steel, Enum.Material.Metal, new CFrame(0.45, 0, z));
  } else if (def.id === 'ChiliSizzler') {
    // A green stalk at the back.
    piece(p, 'Top', Enum.PartType.Block, new Vector3(0.12, 0.12, 0.32), Color3.fromRGB(80, 150, 50), Enum.Material.SmoothPlastic, new CFrame(0, 0.04, 0.48));
  }
  if (def.id === 'StarCrossbow') {
    // A star of a bolt: a hot core inside a gold shell, a wide halo that always faces us, and its light on whatever it passes.
    const gold = Color3.fromRGB(255, 176, 32);
    piece(p, 'Shell', Enum.PartType.Ball, new Vector3(1.25, 1.25, 1.25), gold, Enum.Material.Neon, new CFrame()).Transparency = 0.6;
    const halo = new Instance('BillboardGui');
    halo.Name = 'Halo';
    halo.Size = UDim2.fromScale(5, 5);
    halo.LightInfluence = 0;
    halo.Brightness = 3;
    halo.Adornee = p;
    for (const [image, size, clear] of [[TEX.core, 1, 0.25], [TEX.glint, 0.9, 0]] as const) {
      const l = new Instance('ImageLabel');
      l.BackgroundTransparency = 1;
      l.AnchorPoint = new Vector2(0.5, 0.5);
      l.Position = UDim2.fromScale(0.5, 0.5);
      l.Size = UDim2.fromScale(size, size);
      l.Image = image;
      l.ImageColor3 = Color3.fromRGB(255, 200, 70);
      l.ImageTransparency = clear;
      l.Parent = halo;
    }
    halo.Parent = p;
    const light = new Instance('PointLight');
    // Small and pale: the glow is the halo's; a wide gold light turned the whole ground orange.
    light.Color = Color3.fromRGB(255, 226, 160);
    light.Range = 5;
    light.Brightness = 0.8;
    light.Shadows = false;
    light.Parent = p;
  }
  for (const [spec, rate] of FLYING[def.id] ?? []) {
    const e = emitter(p, spec);
    e.SetAttribute('Rate', rate);
  }
  if (look.shine !== undefined) p.Reflectance = look.shine;
  const half = math.max(look.size.X, look.size.Y) * 0.25;
  const a0 = new Instance('Attachment');
  a0.Name = 'TrailA';
  a0.Position = new Vector3(0, half, 0);
  a0.Parent = p;
  const a1 = new Instance('Attachment');
  a1.Name = 'TrailB';
  a1.Position = new Vector3(0, -half, 0);
  a1.Parent = p;
  const trail = new Instance('Trail');
  trail.Attachment0 = a0;
  trail.Attachment1 = a1;
  trail.FaceCamera = true;
  const [head, tail, life, glow] = look.trail;
  trail.Lifetime = life;
  trail.Color = new ColorSequence(head, tail);
  trail.Transparency = new NumberSequence([new NumberSequenceKeypoint(0, 0.2), new NumberSequenceKeypoint(1, 1)]);
  trail.WidthScale = new NumberSequence([new NumberSequenceKeypoint(0, 1), new NumberSequenceKeypoint(1, 0.1)]);
  trail.LightEmission = glow;
  if (def.id === 'StarCrossbow') trail.Brightness = 4;
  trail.Parent = p;
  if (def.id === 'ChiliSizzler') {
    const light = new Instance('PointLight');
    light.Color = Color3.fromRGB(255, 110, 40);
    light.Range = 8;
    light.Brightness = 2;
    light.Shadows = false;
    light.Parent = p;
  }
  if (def.id === 'EggLauncher') skinEgg(p, shooter);
  p.Parent = Workspace;
  return p;
}

/** A star bolt landing: a bright gold twinkle. */
const starPool = new Pool(
  (at) =>
    kit(at, [
      [{ texture: TEX.core, color: new ColorSequence(Color3.fromRGB(255, 236, 150), Color3.fromRGB(255, 180, 40)), size: grow(0.8, 2.6), transparency: fade(0.2, 1), lifetime: [0.12, 0.16], light: 1, zoff: 0.5 }, 1],
      [{ texture: TEX.glint, color: Color3.fromRGB(255, 228, 150), size: grow(0.5, 0), lifetime: [0.25, 0.5], speed: [4, 10], spread: 80, drag: 3, light: 1 }, 5],
    ]),
  10,
);

/** A healing flare bursting: a soft ball of gold that opens out and hangs, with sparks drifting down out of it. */
const flarePool = new Pool(
  (at) =>
    kit(at, [
      [{ texture: TEX.core, color: new ColorSequence(Color3.fromRGB(255, 252, 235), Color3.fromRGB(255, 220, 140)), size: grow(2, 11), transparency: fade(0.4, 1), lifetime: [0.25, 0.32], light: 0.9, zoff: 0.5 }, 1],
      [{ texture: TEX.smoke, color: new ColorSequence(Color3.fromRGB(255, 244, 205), Color3.fromRGB(255, 205, 120)), size: grow(2, 9), transparency: fade(0.65, 1), lifetime: [0.7, 1], speed: [10, 18], spread: 180, drag: 2.5, light: 0.7 }, 12],
      [{ texture: TEX.glint, color: Color3.fromRGB(255, 236, 170), size: grow(0.9, 0), transparency: fade(0, 1), lifetime: [0.8, 1.4], speed: [14, 30], spread: 180, drag: 2.2, accel: new Vector3(0, -9, 0), light: 1 }, 30],
    ]),
  8,
);
export function flareLight(at: Vector3): void {
  flarePool.fire(new CFrame(at), 1, undefined, detail(at, 10));
}

/** From the burst to someone it healed. */
export function lightThread(from: Vector3, to: Vector3): void {
  line(from, to, { width: 0.35, color: Color3.fromRGB(255, 226, 140), life: 0.4, transparency: 0.35, glow: 1, brightness: 1.5 });
}

/** A non-exploding shot (or a hitscan pellet) striking a surface. */
export function shotHit(id: WeaponId, hit: RaycastResult): void {
  if (id === 'CornPopper') popHit(hit);
  else if (id === 'Thresher') {
    smallHit(hit, 0.9, Color3.fromRGB(90, 70, 50));
    shredHit(hit);
  }
  else if (id === 'ChiliSizzler') chiliHit(hit);
  else if (id === 'SunflowerPip') seedHit(hit);
  else if (id === 'PeaRailgun') peaHit(hit);
  else if (id === 'Haybaler') hayHit(hit);
  else if (id === 'StarCrossbow') starPool.fire(new CFrame(hit.Position.add(hit.Normal.mul(0.2))), 1, undefined, detail(hit.Position, 1));
  else if (id === 'PatchCan') {
    // A wet, darker patch where the water lands (plan 2.07), and droplets thrown off (3.36).
    const c = surfaceColor(hit);
    smallHit(hit, 0.5, new Color3(c.R * 0.55, c.G * 0.55, c.B * 0.6));
    waterHit(hit);
  } else if (id === 'BeeZapper') smallHit(hit, 0.8, Color3.fromRGB(45, 38, 30)); // a singe
  else smallHit(hit, 0.8);
}

/** The splat each exploding weapon leaves, and whether it is glossy (plan 2.07). */
const MARK: Partial<Record<WeaponId, [Color3, boolean]>> = {
  TurnipSeeker: [Color3.fromRGB(70, 45, 70), false], // a purple-black scorch
  PumpkinLobber: [Color3.fromRGB(235, 120, 30), true], // orange goo
  BigThump: [Color3.fromRGB(252, 252, 248), true], // a milk puddle
};

const BLAST: Partial<Record<WeaponId, Color3>> = {
  TurnipSeeker: Color3.fromRGB(215, 130, 230),
  PumpkinLobber: Color3.fromRGB(245, 135, 35),
  BigThump: Color3.fromRGB(250, 252, 255),
};

/** An exploding shot going off. */
const OWN: Partial<Record<WeaponId, Pool>> = {
  TurnipSeeker: turnipPool,
  PumpkinLobber: pumpkinPool,
  BigThump: milkPool,
};

export function blast(at: Vector3, id: WeaponId, radius: number): void {
  if (id === 'EggLauncher') eggBurst(at, radius);
  else farmBlast(at, radius, BLAST[id] ?? Color3.fromRGB(255, 200, 80), MARK[id], OWN[id]);
  if (id === 'BigThump') lidOff(at);
}

// ---------------------------------------------------------------- pea railgun: blaster bolt

/**
 * The Pea Railgun fires a blaster bolt: a white-hot core inside a tight green glow and a soft
 * green halo, all tapering toward the tail, racing to the target far faster than any other shot,
 * with a green light riding along it that lights up whatever it passes.
 */
const BOLT_CORE = Color3.fromRGB(240, 255, 235);
const BOLT = Color3.fromRGB(55, 255, 95);
const BOLT_SPEED = 1000;
const BOLT_LEN = 8;

interface BoltLight {
  at: Attachment;
  light: PointLight;
  a: Vector3;
  dir: Vector3;
  dist: number;
  t: number;
}
const boltLights: BoltLight[] = [];
const spareLights: BoltLight[] = [];

function boltLight(from: Vector3, to: Vector3, color: Color3): void {
  if (fxScale() < 0.3) return;
  let b = spareLights.pop();
  if (!b) {
    if (boltLights.size() >= 6) return;
    const at = new Instance('Attachment');
    at.Name = 'BoltLight';
    at.Parent = Workspace.Terrain;
    const light = new Instance('PointLight');
    light.Shadows = false;
    light.Parent = at;
    b = { at, light, a: from, dir: Vector3.zero, dist: 0, t: 0 };
  }
  const d = to.sub(from);
  b.a = from;
  b.dir = d.Magnitude > 0 ? d.Unit : Vector3.zero;
  b.dist = d.Magnitude;
  b.t = 0;
  b.light.Color = color;
  b.light.Range = 9;
  b.light.Brightness = 2.5;
  b.light.Enabled = true;
  b.at.WorldPosition = from;
  boltLights.push(b);
}

RunService.RenderStepped.Connect((dt) => {
  for (let i = boltLights.size() - 1; i >= 0; i--) {
    const b = boltLights[i];
    b.t += dt;
    const along = b.t * BOLT_SPEED;
    b.at.WorldPosition = b.a.add(b.dir.mul(math.min(along, b.dist)));
    // After it lands it flares wider for a moment, then goes out.
    const after = (along - b.dist) / BOLT_SPEED;
    if (after > 0) {
      b.light.Range = 13;
      b.light.Brightness = 3 * (1 - after / 0.12);
    }
    if (after >= 0.12) {
      b.light.Enabled = false;
      boltLights.remove(i);
      spareLights.push(b);
    }
  }
});

function blasterBolt(from: Vector3, to: Vector3, glow: Color3): void {
  const dist = to.sub(from).Magnitude;
  const len = math.min(BOLT_LEN, math.max(dist * 0.6, 1));
  travel(from, to, { width: 1.2, color: glow, life: 0, transparency: 0.55, glow: 1, brightness: 2, comet: true, softHead: true }, BOLT_SPEED, len);
  travel(from, to, { width: 0.5, color: glow, life: 0, glow: 1, brightness: 5, comet: true }, BOLT_SPEED, len);
  travel(from, to, { width: 0.17, color: BOLT_CORE, life: 0, glow: 1, brightness: 8, comet: true }, BOLT_SPEED, len);
  // The air it burned through glows for a blink after it passes.
  line(from, to, { width: 0.22, color: glow, life: 0.16, transparency: 0.82, brightness: 1.5, thin: 0.7 });
  boltLight(from, to, glow);
}

/** One jagged path of lightning from `a` to `b`, with a short fork off one of its kinks. */
function jag(a: Vector3, b: Vector3, color: Color3, life: number, fork: boolean): void {
  // A kink every 4 studs: enough to crackle, a third fewer pieces than before.
  const steps = math.max(3, math.floor(b.sub(a).Magnitude / 4));
  const forkAt = fork ? math.random(1, steps - 1) : -1;
  let prev = a;
  for (let i = 1; i <= steps; i++) {
    const k = i / steps;
    const jitter = i === steps ? Vector3.zero : new Vector3(math.random() - 0.5, math.random() - 0.5, math.random() - 0.5).mul(2);
    const p = a.Lerp(b, k).add(jitter);
    line(prev, p, { width: 0.14, color, life, brightness: 2, thin: 0.3 });
    if (i === forkAt) {
      const off = b.sub(a).Unit.add(new Vector3(math.random() - 0.5, math.random() - 0.5, math.random() - 0.5).mul(1.6)).Unit;
      const mid = p.add(off.mul(1.5 + math.random()));
      line(p, mid, { width: 0.08, color, life, brightness: 1.6 });
      line(mid, mid.add(off.add(new Vector3(0, -0.4, 0)).Unit.mul(1.5 + math.random() * 1.5)), { width: 0.05, color, life, brightness: 1.4 });
    }
    prev = p;
  }
}

/** A bolt of lightning that re-jags a couple of times in its short life, so it crackles (plan 3.32). */
function bolt(a: Vector3, b: Vector3, color: Color3): void {
  jag(a, b, color, 0.06, true);
  if (detail(b, 2) < 0.5) return;
  task.delay(0.045, () => jag(a, b, color, 0.06, false));
  task.delay(0.09, () => jag(a, b, color, 0.07, true));
}

// ---------------------------------------------------------------- the Patch Can's stream

/**
 * One smooth, gently arcing stream of water for each Patch Can while its trigger is held (plan
 * 3.35), rather than a new glass bar ten times a second. Each new spray moves its far end; the
 * near end follows the spout every frame, and it fades a moment after the spraying stops.
 */
interface Stream {
  who: Player;
  a0: Attachment;
  a1: Attachment;
  core: Beam;
  body: Beam;
  to: Vector3;
  from: Vector3;
  last: number;
}
const streams = new Map<Player, Stream>();

function streamBeam(a0: Attachment, a1: Attachment, width: [number, number], color: Color3, transparency: NumberSequence): Beam {
  const b = new Instance('Beam');
  b.Attachment0 = a0;
  b.Attachment1 = a1;
  b.FaceCamera = true;
  b.Segments = 14;
  b.Width0 = width[0];
  b.Width1 = width[1];
  b.Color = new ColorSequence(color);
  b.Transparency = transparency;
  b.LightEmission = 0.25;
  b.LightInfluence = 0.5;
  b.Parent = a0;
  return b;
}

/** Point attachment `a` at `pos`, its axis (which the beam curves along) along `axis`. */
function aim(a: Attachment, pos: Vector3, axis: Vector3): void {
  let side = axis.Cross(new Vector3(0, 1, 0));
  if (side.Magnitude < 0.01) side = new Vector3(1, 0, 0);
  const up = side.Unit.Cross(axis).Unit;
  a.WorldCFrame = CFrame.fromMatrix(pos, axis, up);
}

function shapeStream(s: Stream, from: Vector3): void {
  const d = s.to.sub(from);
  const len = d.Magnitude;
  if (len < 0.5) return;
  const dir = d.Unit;
  // Leaves the spout tipped up a little and falls onto its target: a gentle arc.
  aim(s.a0, from, dir.add(new Vector3(0, 0.22, 0)).Unit);
  aim(s.a1, s.to, dir.add(new Vector3(0, -0.3, 0)).Unit);
  s.core.CurveSize0 = len * 0.3;
  s.core.CurveSize1 = len * 0.25;
  s.body.CurveSize0 = len * 0.3;
  s.body.CurveSize1 = len * 0.25;
}

function stream(who: Player, from: Vector3, to: Vector3): void {
  let s = streams.get(who);
  if (!s) {
    const a0 = new Instance('Attachment');
    a0.Name = 'StreamA';
    a0.Parent = Workspace.Terrain;
    const a1 = new Instance('Attachment');
    a1.Name = 'StreamB';
    a1.Parent = Workspace.Terrain;
    const core = streamBeam(a0, a1, [0.16, 0.3], Color3.fromRGB(225, 242, 255), new NumberSequence([kp(0, 0.1), kp(0.8, 0.25), kp(1, 0.7)]));
    const body = streamBeam(a0, a1, [0.32, 0.75], Color3.fromRGB(140, 200, 250), new NumberSequence([kp(0, 0.5), kp(0.7, 0.6), kp(1, 0.9)]));
    s = { who, a0, a1, core, body, to, from, last: 0 };
    streams.set(who, s);
  }
  s.to = to;
  s.from = from;
  s.last = os.clock();
  s.core.Enabled = true;
  s.body.Enabled = true;
  shapeStream(s, from);
}

RunService.RenderStepped.Connect(() => {
  if (streams.size() === 0) return;
  const now = os.clock();
  streams.forEach((s, who) => {
    if (!who.Parent) {
      s.a0.Destroy();
      s.a1.Destroy();
      streams.delete(who);
      return;
    }
    if (!s.core.Enabled) return;
    const age = now - s.last;
    if (age > 0.3) {
      s.core.Enabled = false;
      s.body.Enabled = false;
      return;
    }
    shapeStream(s, muzzlePoint(who, 'PatchCan') ?? s.from);
    // Thins out from the spout once the spraying stops.
    const k = math.clamp((age - 0.14) / 0.16, 0, 1);
    s.core.Width0 = 0.16 * (1 - k);
    s.body.Width0 = 0.32 * (1 - k);
  });
});

Players.PlayerRemoving.Connect((p) => {
  const s = streams.get(p);
  if (s) {
    s.a0.Destroy();
    s.a1.Destroy();
    streams.delete(p);
  }
});

/** The lines of a hitscan shot, from the barrel to where each pellet stopped. */
export function tracer(id: WeaponId, from: Vector3, stops: Vector3[], enemy?: Color3, who?: Player): void {
  // An enemy's lines lean a little toward their team colour (plan 2.14).
  const c = (base: Color3) => (enemy ? base.Lerp(enemy, 0.3) : base);
  if (id === 'PatchCan' && who && stops.size() > 0) {
    stream(who, from, stops[0]);
    return;
  }
  if (id === 'BeeZapper' && stops.size() > 0) {
    // Bees along a couple of the zaps.
    bees(from, stops[0]);
    if (stops.size() > 3) bees(from, stops[3]);
  }
  for (const to of stops) {
    // Lines far off screen at both ends and in the middle are left out (weapon effects plan 1.02).
    if (detail(from, 3) <= 0 && detail(to, 3) <= 0 && detail(from.Lerp(to, 0.5), 3) <= 0) continue;
    if (id === 'PeaRailgun') blasterBolt(from, to, c(BOLT));
    else if (id === 'BeeZapper') bolt(from, to, c(Color3.fromRGB(255, 235, 90)));
    else if (id === 'PatchCan')
      line(from, to, { width: 0.3, color: Color3.fromRGB(150, 210, 255), life: 0.14, transparency: 0.35, glow: 0.3 });
    else if (id === 'Haybaler')
      // Short straw streaks flying out (plan 3.38).
      travel(from, to, { width: 0.13, color: c(Color3.fromRGB(245, 215, 125)), life: 0, glow: 0.45, brightness: 1.1 }, 360, 2.4);
    else if (id === 'Thresher') {
      // A bright tracer round racing down a faint line (plan 3.09).
      travel(from, to, { width: 0.13, color: c(Color3.fromRGB(255, 215, 130)), life: 0, brightness: 2 }, 800, 9);
      line(from, to, { width: 0.05, color: c(Color3.fromRGB(255, 210, 120)), life: 0.05, transparency: 0.75, brightness: 1.2 });
    } else line(from, to, { width: 0.07, color: c(Color3.fromRGB(255, 210, 120)), life: 0.06, brightness: 1.2 });
  }
}
