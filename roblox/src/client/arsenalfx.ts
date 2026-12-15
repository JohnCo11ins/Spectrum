import { skinEgg, wearing } from './cosmetics/fx';
import { Debris, TweenService, Workspace } from '@rbxts/services';
import type { WeaponDef, WeaponId } from 'shared/weapons';
import { eggBurst, farmBlast, popHit, smallHit } from './weaponfx';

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
  trail: [Color3, Color3, number, number]; // head colour, tail colour, lifetime, glow
}

const LOOKS: Partial<Record<WeaponId, Look>> = {
  EggLauncher: {
    shape: Enum.PartType.Ball, size: new Vector3(1.4, 1.4, 1.4), color: Color3.fromRGB(250, 243, 226),
    material: Enum.Material.SmoothPlastic, stretch: new Vector3(0.85, 0.85, 1.15),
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
    shape: Enum.PartType.Cylinder, size: new Vector3(2.4, 1.8, 1.8), color: Color3.fromRGB(150, 205, 235),
    material: Enum.Material.SmoothPlastic,
    trail: [Color3.fromRGB(255, 255, 255), Color3.fromRGB(220, 235, 245), 0.35, 0.2],
  },
  ChiliSizzler: {
    shape: Enum.PartType.Ball, size: new Vector3(0.6, 0.6, 0.6), color: Color3.fromRGB(255, 90, 30),
    material: Enum.Material.Neon, trail: [Color3.fromRGB(255, 230, 120), Color3.fromRGB(255, 50, 20), 0.12, 1],
  },
  SunflowerPip: {
    shape: Enum.PartType.Ball, size: new Vector3(0.35, 0.35, 0.35), color: Color3.fromRGB(60, 45, 30),
    material: Enum.Material.SmoothPlastic, stretch: new Vector3(0.6, 0.6, 1.3),
    trail: [Color3.fromRGB(255, 235, 120), Color3.fromRGB(255, 200, 40), 0.08, 0.8],
  },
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
    p.Destroy();
    return;
  }
  for (const d of p.GetDescendants()) if (d.IsA('Trail')) d.Enabled = false;
  p.Parent = undefined;
  shelf.push(p);
}

/** Call once a shot from the shelf has been moved to where it starts, so its trail doesn't streak from its last flight. */
export function wakeShot(p: BasePart): void {
  for (const d of p.GetDescendants())
    if (d.IsA('Trail') && !d.Enabled) {
      d.Clear();
      d.Enabled = true;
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
    // A green leafy top (turnip) or stalk (pumpkin) at the back.
    const leaf = new Instance('Part');
    leaf.Anchored = true;
    leaf.CanCollide = false;
    leaf.CanQuery = false;
    leaf.CanTouch = false;
    leaf.Size = def.id === 'TurnipSeeker' ? new Vector3(0.7, 0.15, 0.6) : new Vector3(0.2, 0.2, 0.35);
    leaf.Color = Color3.fromRGB(90, 160, 60);
    leaf.Material = Enum.Material.SmoothPlastic;
    const weld = new Instance('WeldConstraint');
    leaf.Parent = p;
    leaf.CFrame = p.CFrame.mul(new CFrame(0, def.id === 'PumpkinLobber' ? 0.7 : 0, def.id === 'TurnipSeeker' ? 0.85 : 0));
    weld.Part0 = p;
    weld.Part1 = leaf;
    weld.Parent = p;
    leaf.Anchored = false;
    leaf.Massless = true;
  }
  const half = math.max(look.size.X, look.size.Y) * 0.25;
  const a0 = new Instance('Attachment');
  a0.Position = new Vector3(0, half, 0);
  a0.Parent = p;
  const a1 = new Instance('Attachment');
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

/** A non-exploding shot (or a hitscan pellet) striking a surface. */
export function shotHit(id: WeaponId, hit: RaycastResult): void {
  if (id === 'CornPopper') popHit(hit);
  else if (id === 'Thresher') smallHit(hit, 0.9, Color3.fromRGB(90, 70, 50));
  else if (id === 'ChiliSizzler') smallHit(hit, 1, Color3.fromRGB(70, 30, 20));
  else if (id === 'SunflowerPip') smallHit(hit, 0.7, Color3.fromRGB(60, 45, 30));
  else if (id === 'PeaRailgun') smallHit(hit, 1.6, Color3.fromRGB(110, 200, 70));
  else if (id === 'Haybaler') smallHit(hit, 0.6, Color3.fromRGB(200, 170, 90));
  else if (id === 'PatchCan') smallHit(hit, 0.5);
  else smallHit(hit, 0.8);
}

const BLAST: Partial<Record<WeaponId, Color3>> = {
  TurnipSeeker: Color3.fromRGB(215, 130, 230),
  PumpkinLobber: Color3.fromRGB(245, 135, 35),
  BigThump: Color3.fromRGB(250, 252, 255),
};

/** An exploding shot going off. */
export function blast(at: Vector3, id: WeaponId, radius: number): void {
  if (id === 'EggLauncher') eggBurst(at, radius);
  else farmBlast(at, radius, BLAST[id] ?? Color3.fromRGB(255, 200, 80));
}

/** A straight glowing bar from `a` to `b` that fades out. */
function bar(a: Vector3, b: Vector3, width: number, color: Color3, life: number, transparency = 0, material: Enum.Material = Enum.Material.Neon): Part {
  const len = b.sub(a).Magnitude;
  const p = new Instance('Part');
  p.Anchored = true;
  p.CanCollide = false;
  p.CanQuery = false;
  p.CanTouch = false;
  p.CastShadow = false;
  p.Material = material;
  p.Color = color;
  p.Transparency = transparency;
  p.Size = new Vector3(width, width, math.max(len, 0.05));
  p.CFrame = CFrame.lookAt(a.add(b).div(2), b);
  p.Parent = Workspace;
  TweenService.Create(p, new TweenInfo(life, Enum.EasingStyle.Quad, Enum.EasingDirection.Out), {
    Transparency: 1,
    Size: new Vector3(width * 0.3, width * 0.3, math.max(len, 0.05)),
  }).Play();
  Debris.AddItem(p, life + 0.05);
  return p;
}

/** A jagged bolt of lightning from `a` to `b`. */
function bolt(a: Vector3, b: Vector3, color: Color3): void {
  const steps = math.max(3, math.floor(b.sub(a).Magnitude / 2.5));
  let prev = a;
  for (let i = 1; i <= steps; i++) {
    const k = i / steps;
    const jitter = i === steps ? Vector3.zero : new Vector3(math.random() - 0.5, math.random() - 0.5, math.random() - 0.5).mul(1.6);
    const p = a.Lerp(b, k).add(jitter);
    bar(prev, p, 0.12, color, 0.14);
    prev = p;
  }
}

/** The lines of a hitscan shot, from the barrel to where each pellet stopped. */
export function tracer(id: WeaponId, from: Vector3, stops: Vector3[]): void {
  for (const to of stops) {
    if (id === 'PeaRailgun') {
      // A bright pea-green rail with a soft glow around it, gone in a blink: a full second
      // left a line hanging across the whole screen (playtest #82, #173).
      bar(from, to, 0.35, Color3.fromRGB(190, 255, 140), 0.3);
      bar(from, to, 1.1, Color3.fromRGB(120, 230, 80), 0.4, 0.6, Enum.Material.ForceField);
      // Peas left hanging along the line.
      const len = to.sub(from).Magnitude;
      for (let d = 6; d < math.min(len, 120); d += 6) {
        const pea = bar(from.Lerp(to, d / len), from.Lerp(to, (d + 0.5) / len), 0.5, Color3.fromRGB(130, 220, 80), 0.5);
        pea.Shape = Enum.PartType.Ball;
      }
    } else if (id === 'BeeZapper') bolt(from, to, Color3.fromRGB(255, 235, 90));
    else if (id === 'PatchCan') bar(from, to, 0.3, Color3.fromRGB(150, 210, 255), 0.14, 0.35, Enum.Material.Glass);
    else if (id === 'Haybaler') bar(from, to, 0.06, Color3.fromRGB(255, 220, 130), 0.07);
    else bar(from, to, 0.07, Color3.fromRGB(255, 210, 120), 0.06);
  }
}
