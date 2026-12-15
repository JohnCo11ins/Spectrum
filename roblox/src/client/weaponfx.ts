import { Debris, Players, RunService, TweenService, Workspace } from '@rbxts/services';
import { perf } from './perf';
import { GRAVITY } from 'shared/movement';
import { WEAPON_ART, WEAPON_HOLD, type WeaponId } from 'shared/weapons';
import { everyone } from 'shared/roster';

/**
 * Weapon effects, in the farmyard style of the guns: the Egg Launcher goes off with a soft
 * flour-white poof and a couple of loose feathers; the Corn Popper pops with a butter-yellow
 * starburst, a wisp of steam and spent kernel husks flicked out of the side. Shots land as a
 * yolk splat (shell shards, a yolk puddle left on the ground) or a little burst of popcorn and dust.
 *
 * Particles use Roblox's own built-in textures (rbxasset://, shipped with every client), and the
 * impact emitters are pooled: a handful of holders moved to each hit rather than built per shot.
 */

export const TEX = {
  // The game's own painted set (object overhaul 11, art/fx/fxtex.py), replacing Roblox's stock
  // particles: soft lit puffs, a warm flash, a broken-up shockwave, a twinkle, and embers drawn as
  // tiny flashes. The plain square stays for chips, straw bits and confetti.
  smoke: 'rbxassetid://95699298649893',
  core: 'rbxassetid://105545767452699',
  ring: 'rbxassetid://140302127564419',
  sparks: 'rbxassetid://105545767452699',
  glint: 'rbxassetid://107452601866554',
  streak: 'rbxassetid://110516867133009', // painted rain streak (11.02)
  /** A torn, folded chip: confetti, eggshell, straw, splinters, leaves (overhaul 13). */
  chip: 'rbxassetid://71220460372446',
  feather: 'rbxassetid://126720404699177',
  dust: 'rbxassetid://89840777116820',
  drop: 'rbxassetid://137352966072611',
  flake: 'rbxassetid://76595681946452',
};

const CREAM = Color3.fromRGB(255, 249, 232);
const YOLK = Color3.fromRGB(255, 186, 28);
const BUTTER = Color3.fromRGB(255, 214, 90);
const HUSK = Color3.fromRGB(214, 150, 52);

const player = Players.LocalPlayer;

/** Flash colours for the guns that use the plain starburst. */
const FLASH: Partial<Record<WeaponId, Color3>> = {
  Thresher: Color3.fromRGB(255, 190, 80),
  PeaRailgun: Color3.fromRGB(150, 255, 110),
  TurnipSeeker: Color3.fromRGB(230, 150, 255),
  PumpkinLobber: Color3.fromRGB(255, 150, 50),
  BigThump: Color3.fromRGB(235, 245, 255),
  ChiliSizzler: Color3.fromRGB(255, 90, 40),
  SunflowerPip: Color3.fromRGB(255, 220, 60),
  BeeZapper: Color3.fromRGB(255, 235, 80),
  PatchCan: Color3.fromRGB(150, 210, 255),
  Haybaler: Color3.fromRGB(255, 215, 120),
};

export interface Spec {
  texture: string;
  color: ColorSequence | Color3;
  size: NumberSequence | number;
  transparency?: NumberSequence | number;
  lifetime: [number, number];
  speed?: [number, number];
  spread?: number;
  drag?: number;
  accel?: Vector3;
  rot?: [number, number];
  spin?: [number, number];
  light?: number;
  locked?: boolean;
  zoff?: number;
  direction?: Enum.NormalId;
}

export function emitter(parent: Instance, spec: Spec, scale = 1): ParticleEmitter {
  const e = new Instance('ParticleEmitter');
  e.Texture = spec.texture;
  e.Color = typeIs(spec.color, 'Color3') ? new ColorSequence(spec.color) : spec.color;
  const size = typeIs(spec.size, 'number') ? new NumberSequence(spec.size) : spec.size;
  e.Size = new NumberSequence(
    size.Keypoints.map((k) => new NumberSequenceKeypoint(k.Time, k.Value * scale, k.Envelope * scale)),
  );
  const tr = spec.transparency ?? new NumberSequence(0, 1);
  e.Transparency = typeIs(tr, 'number') ? new NumberSequence(tr) : tr;
  e.Lifetime = new NumberRange(spec.lifetime[0], spec.lifetime[1]);
  const sp = spec.speed ?? [0, 0];
  e.Speed = new NumberRange(sp[0] * scale, sp[1] * scale);
  const spread = spec.spread ?? 0;
  e.SpreadAngle = new Vector2(spread, spread);
  e.Drag = spec.drag ?? 0;
  e.Acceleration = (spec.accel ?? Vector3.zero).mul(scale);
  const rot = spec.rot ?? [0, 360];
  e.Rotation = new NumberRange(rot[0], rot[1]);
  const spin = spec.spin ?? [0, 0];
  e.RotSpeed = new NumberRange(spin[0], spin[1]);
  e.LightEmission = spec.light ?? 0;
  e.LockedToPart = spec.locked ?? false;
  e.ZOffset = spec.zoff ?? 0;
  e.EmissionDirection = spec.direction ?? Enum.NormalId.Top;
  e.Rate = 0;
  e.Parent = parent;
  return e;
}

export const fade = (a: number, b = 1) => new NumberSequence([new NumberSequenceKeypoint(0, a), new NumberSequenceKeypoint(1, b)]);
export const grow = (a: number, b: number) => new NumberSequence([new NumberSequenceKeypoint(0, a), new NumberSequenceKeypoint(1, b)]);

// ---------------------------------------------------------------- muzzle flashes

interface Muzzle {
  part: BasePart;
  at: Attachment;
  bursts: [ParticleEmitter, number][];
  light: PointLight;
}

const muzzles = new Map<BasePart, Muzzle>();

/** The weapon model this shooter is drawn holding: in first person our own is the camera's copy. */
function weaponPart(shooter: Player | undefined): BasePart | undefined {
  if (!shooter) return undefined;
  if (shooter === player) {
    const vm = Workspace.CurrentCamera?.FindFirstChild('ViewModel');
    const p = vm?.FindFirstChild('HeldWeapon');
    if (p && p.IsA('BasePart')) return p;
  }
  const p = shooter.Character?.FindFirstChild('HeldWeapon');
  return p && p.IsA('BasePart') ? p : undefined;
}

function buildMuzzle(part: BasePart, id: WeaponId): Muzzle {
  const hold = WEAPON_HOLD[WEAPON_ART[id]];
  const [mx, my, mz] = hold?.muzzle ?? [0, 0, 0.5];
  const at = new Instance('Attachment');
  at.Name = 'Muzzle';
  // Points in WEAPON_HOLD are fractions of the model's length, measured from its centre.
  const L = part.Size.Z;
  at.Position = new Vector3(mx * L, my * L, mz * L);
  // Emitters fire along the attachment's up axis: turn it to point down the barrel (+Z).
  at.Orientation = new Vector3(90, 0, 0);
  at.Parent = part;
  const s = L / 2.5; // effects sized to the gun, so the small first-person copy gets small ones
  const bursts: [ParticleEmitter, number][] = [];
  const light = new Instance('PointLight');
  light.Shadows = false;
  light.Enabled = false;
  light.Parent = at;
  if (id === 'EggLauncher') {
    light.Color = Color3.fromRGB(255, 230, 180);
    light.Range = 10 * s;
    // A soft flour-white poof that rolls forward and hangs for a moment.
    bursts.push([emitter(at, { texture: TEX.smoke, color: CREAM, size: grow(0.5, 2.4), transparency: fade(0.25),
      lifetime: [0.45, 0.8], speed: [5, 10], spread: 22, drag: 6, accel: new Vector3(0, 1.5, 0), spin: [-40, 40] }, s), 6]);
    // The pop itself: a warm white core, gone in a blink.
    bursts.push([emitter(at, { texture: TEX.core, color: new ColorSequence(Color3.fromRGB(255, 250, 225), Color3.fromRGB(255, 196, 90)), size: grow(2, 0.4),
      transparency: fade(0.1), lifetime: [0.07, 0.1], light: 1, locked: true, zoff: 0.5 }, s), 1]);
    // A couple of feathers knocked loose, fluttering down.
    bursts.push([emitter(at, { texture: TEX.feather, color: Color3.fromRGB(255, 255, 250), size: 0.3,
      transparency: fade(0, 0.6), lifetime: [0.9, 1.4], speed: [5, 9], spread: 55, drag: 3.5,
      accel: new Vector3(0, -6, 0), spin: [-260, 260] }, s), 2]);
  } else if (id !== 'CornPopper') {
    // The other guns: a starburst in the weapon's own colour and a little smoke.
    const c = FLASH[id] ?? BUTTER;
    light.Color = c;
    light.Range = 8 * s;
    bursts.push([emitter(at, { texture: TEX.core, color: new ColorSequence(Color3.fromRGB(255, 252, 235), c),
      size: grow(1.2, 0.4), transparency: fade(0, 1), lifetime: [0.06, 0.09], light: 1, locked: true, zoff: 0.3 }, s), 1]);
    bursts.push([emitter(at, { texture: TEX.sparks, color: c, size: 0.22, transparency: fade(0, 1),
      lifetime: [0.08, 0.16], speed: [14, 26], spread: 22, light: 1 }, s), 2]);
    bursts.push([emitter(at, { texture: TEX.smoke, color: Color3.fromRGB(240, 236, 228), size: grow(0.3, 1.2),
      transparency: fade(0.6), lifetime: [0.4, 0.7], speed: [1, 3], spread: 30, drag: 2,
      accel: new Vector3(0, 3, 0), spin: [-30, 30] }, s), 1]);
    if (id === 'Thresher' || id === 'Haybaler') {
      const eject = new Instance('Attachment');
      eject.Name = 'Eject';
      eject.Position = new Vector3(-0.1 * L, 0.04 * L, -0.05 * L);
      eject.Orientation = new Vector3(0, 0, 70);
      eject.Parent = part;
    }
  } else {
    light.Color = Color3.fromRGB(255, 205, 110);
    light.Range = 8 * s;
    // A butter-yellow starburst, a different turn every shot.
    bursts.push([emitter(at, { texture: TEX.core, color: new ColorSequence(Color3.fromRGB(255, 250, 220), BUTTER),
      size: grow(1.3, 0.5), transparency: fade(0, 1), lifetime: [0.06, 0.08], light: 1, locked: true, zoff: 0.3 }, s), 1]);
    // A bright four-point glint on top, like a kernel bursting open.
    bursts.push([emitter(at, { texture: TEX.glint, color: Color3.fromRGB(255, 252, 230), size: grow(1, 0.2),
      transparency: fade(0, 1), lifetime: [0.05, 0.07], light: 1, locked: true, zoff: 0.35 }, s), 1]);
    bursts.push([emitter(at, { texture: TEX.sparks, color: BUTTER, size: 0.25, transparency: fade(0, 1),
      lifetime: [0.08, 0.16], speed: [18, 30], spread: 18, light: 1 }, s), 2]);
    // A thin wisp of steam off the hot barrel.
    bursts.push([emitter(at, { texture: TEX.smoke, color: Color3.fromRGB(245, 240, 230), size: grow(0.3, 1.4),
      transparency: fade(0.5), lifetime: [0.5, 0.8], speed: [1, 3], spread: 30, drag: 2,
      accel: new Vector3(0, 3, 0), spin: [-30, 30] }, s), 1]);
    // Spent husks flicked out to the right side and tumbling down.
    const eject = new Instance('Attachment');
    eject.Name = 'Eject';
    eject.Position = new Vector3(-0.08 * L, 0.04 * L, 0.05 * L);
    eject.Orientation = new Vector3(0, 0, 70); // up axis tipped to the holder's right
    eject.Parent = part;
  }
  const m = { part, at, bursts, light };
  muzzles.set(part, m);
  part.Destroying.Connect(() => muzzles.delete(part));
  return m;
}

/** Where a shot leaves this shooter's barrel, if their weapon is on screen. */
export function muzzlePoint(shooter: Player | undefined, id: WeaponId): Vector3 | undefined {
  const part = weaponPart(shooter);
  if (!part) return undefined;
  const m = muzzles.get(part) ?? buildMuzzle(part, id);
  return m.at.WorldPosition;
}

/** The flash at the barrel when this shooter fires. */
export function muzzleFlash(shooter: Player | undefined, id: WeaponId): void {
  const part = weaponPart(shooter);
  if (!part) return;
  const m = muzzles.get(part) ?? buildMuzzle(part, id);
  for (const [e, n] of m.bursts) e.Emit(n);
  // A spent husk flicked out of the Corn Popper, if it's near enough to see.
  const eject = part.FindFirstChild('Eject');
  const cam = Workspace.CurrentCamera;
  if (eject && eject.IsA('Attachment') && cam && eject.WorldPosition.sub(cam.CFrame.Position).Magnitude < 60)
    husk(eject.WorldCFrame);
  m.light.Brightness = id === 'EggLauncher' || id === 'BigThump' ? 3 : id === 'PatchCan' ? 0.5 : 2;
  m.light.Enabled = true;
  task.delay(id === 'EggLauncher' ? 0.07 : 0.035, () => (m.light.Enabled = false));
}

// ---------------------------------------------------------------- husks

interface Husk {
  part: Part;
  vel: Vector3;
  spin: Vector3;
  rest: number; // seconds lying on the ground so far, or -1 while flying
}

const husks: Husk[] = [];
let nextHusk = 0;
const HUSK_REST = 3;

function huskPart(): Part {
  const p = new Instance('Part');
  p.Anchored = true;
  p.CanCollide = false;
  p.CanQuery = false;
  p.CanTouch = false;
  p.CastShadow = false;
  p.Size = new Vector3(0.22, 0.1, 0.18);
  p.Color = HUSK;
  p.Material = Enum.Material.SmoothPlastic;
  const mesh = new Instance('SpecialMesh');
  mesh.MeshType = Enum.MeshType.Sphere; // a flattened kernel hull
  mesh.Parent = p;
  return p;
}

/** Throw a husk out of the ejector: it tumbles, lands, lies a few seconds and fades. */
function husk(from: CFrame): void {
  let h: Husk;
  const cap = perf().husks;
  if (husks.size() < cap) {
    h = { part: huskPart(), vel: Vector3.zero, spin: Vector3.zero, rest: -1 };
    husks.push(h);
  } else {
    h = husks[nextHusk % husks.size()];
    nextHusk++;
  }
  // Out along the ejector's up axis (the holder's right), up a bit, with some scatter.
  const out = from.UpVector.mul(7 + math.random() * 4)
    .add(new Vector3(0, 4 + math.random() * 3, 0))
    .add(new Vector3(math.random() - 0.5, 0, math.random() - 0.5).mul(3));
  h.vel = out;
  h.spin = new Vector3(math.random() - 0.5, math.random() - 0.5, math.random() - 0.5).mul(30);
  h.rest = -1;
  h.part.Transparency = 0;
  h.part.CFrame = new CFrame(from.Position);
  h.part.Parent = Workspace;
}

RunService.RenderStepped.Connect((dt) => {
  if (husks.size() === 0) return;
  let params: RaycastParams | undefined;
  for (const h of husks) {
    if (!h.part.Parent) continue;
    if (h.rest >= 0) {
      h.rest += dt;
      if (h.rest > HUSK_REST) h.part.Transparency = math.min(1, (h.rest - HUSK_REST) / 1);
      if (h.rest > HUSK_REST + 1) h.part.Parent = undefined;
      continue;
    }
    if (!params) {
      params = new RaycastParams();
      params.FilterType = Enum.RaycastFilterType.Exclude;
      const skip: Instance[] = [];
      for (const p of everyone()) if (p.Character) skip.push(p.Character);
      const cam = Workspace.CurrentCamera;
      if (cam) skip.push(cam);
      params.FilterDescendantsInstances = skip;
    }
    h.vel = h.vel.add(new Vector3(0, -GRAVITY * 0.6 * dt, 0));
    const from = h.part.Position;
    const step = h.vel.mul(dt);
    const hit = Workspace.Raycast(from, step, params);
    if (hit) {
      if (h.vel.Y < -6 && h.vel.Magnitude > 8) {
        // A little bounce off the first touch, then it settles.
        h.vel = h.vel.sub(hit.Normal.mul(2 * h.vel.Dot(hit.Normal))).mul(0.3);
        h.part.Position = hit.Position.add(hit.Normal.mul(0.06));
      } else {
        // Lie flat on the surface at a random turn.
        const flat = CFrame.lookAt(hit.Position, hit.Position.add(hit.Normal)).mul(CFrame.Angles(-math.pi / 2, 0, 0));
        h.part.CFrame = flat.mul(new CFrame(0, 0.05, 0)).mul(CFrame.Angles(0, math.random() * math.pi * 2, 0));
        h.rest = 0;
      }
      continue;
    }
    h.part.CFrame = new CFrame(from.add(step)).mul(h.part.CFrame.Rotation).mul(
      CFrame.Angles(h.spin.X * dt, h.spin.Y * dt, h.spin.Z * dt),
    );
    // Give up on one that falls out of the world.
    if (from.Y < -500) h.part.Parent = undefined;
  }
});

// ---------------------------------------------------------------- impacts

interface Burst {
  at: Attachment;
  emit: (scale: number, color?: Color3) => void;
}

/** A few holders for one kind of impact, reused round-robin. */
export class Pool {
  private readonly items: Burst[] = [];
  private next = 0;
  constructor(
    private readonly make: (at: Attachment) => Burst['emit'],
    private readonly size: number,
  ) {}
  fire(where: CFrame, scale: number, color?: Color3): void {
    if (this.items.size() < this.size) {
      const at = new Instance('Attachment');
      at.Parent = Workspace.Terrain;
      this.items.push({ at, emit: this.make(at) });
    }
    const b = this.items[this.next % this.items.size()];
    this.next++;
    b.at.WorldCFrame = where;
    b.emit(scale, color);
  }
}

/** Builds a set of emitters once and returns how to fire them at a scale. */
export function kit(at: Attachment, specs: [Spec, number][], tinted?: number[]): Burst['emit'] {
  const built = specs.map(([spec, n]) => [emitter(at, spec), n, spec] as const);
  return (scale, color) => {
    built.forEach(([e, n, spec], i) => {
      e.Size = new NumberSequence(
        (typeIs(spec.size, 'number') ? new NumberSequence(spec.size) : spec.size).Keypoints.map(
          (k) => new NumberSequenceKeypoint(k.Time, k.Value * scale, k.Envelope * scale),
        ),
      );
      const sp = spec.speed ?? [0, 0];
      e.Speed = new NumberRange(sp[0] * scale, sp[1] * scale);
      if (color && tinted?.includes(i)) e.Color = new ColorSequence(color);
      e.Emit(n);
    });
  };
}

const eggPool = new Pool(
  (at) =>
    kit(at, [
      // Yolk-gold flash at the heart of it.
      [{ texture: TEX.core, color: new ColorSequence(Color3.fromRGB(255, 245, 200), YOLK), size: grow(5, 13),
        transparency: fade(0, 1), lifetime: [0.18, 0.22], light: 0.8, zoff: 1 }, 2],
      // A ring of egg white racing out along the ground.
      [{ texture: TEX.ring, color: CREAM, size: grow(2, 22), transparency: fade(0.2, 1), lifetime: [0.3, 0.3],
        rot: [0, 360], light: 0.3 }, 1],
      // Shell shards: bright white chips that tumble and fall.
      [{ texture: TEX.chip, color: Color3.fromRGB(255, 253, 245), size: new NumberSequence([new NumberSequenceKeypoint(0, 0.5, 0.2), new NumberSequenceKeypoint(1, 0.3, 0.1)]), transparency: fade(0, 0.2),
        lifetime: [0.6, 1.0], speed: [22, 45], spread: 75, accel: new Vector3(0, -GRAVITY * 0.55, 0),
        spin: [-400, 400] }, 22],
      // Yolk blobs, heavier and slower.
      [{ texture: TEX.smoke, color: new ColorSequence(Color3.fromRGB(255, 205, 40), Color3.fromRGB(240, 150, 10)), size: grow(1.6, 0.7),
        transparency: new NumberSequence(0), lifetime: [0.45, 0.75], speed: [12, 26], spread: 70,
        accel: new Vector3(0, -GRAVITY * 0.55, 0), spin: [-90, 90] }, 18],
      // A cloud of cream dust that lingers.
      [{ texture: TEX.smoke, color: Color3.fromRGB(250, 240, 215), size: grow(3, 9), transparency: fade(0.55),
        lifetime: [0.7, 1.1], speed: [4, 9], spread: 90, drag: 2.5, accel: new Vector3(0, 2, 0),
        spin: [-25, 25] }, 10],
    ]),
  4,
);

const popPool = new Pool(
  (at) =>
    kit(
      at,
      [
        // Popped kernels: soft cream puffs flung off the surface.
        [{ texture: TEX.smoke, color: new ColorSequence(CREAM, Color3.fromRGB(255, 236, 170)), size: grow(0.8, 0.5),
          transparency: fade(0, 0.3), lifetime: [0.4, 0.7], speed: [10, 18], spread: 55,
          accel: new Vector3(0, -GRAVITY * 0.45, 0), spin: [-200, 200] }, 4],
        // A butter glint where it struck.
        [{ texture: TEX.glint, color: BUTTER, size: grow(1.1, 0), transparency: fade(0, 1), lifetime: [0.08, 0.12],
          light: 1, zoff: 0.5 }, 1],
        // Dust in the colour of whatever was hit.
        [{ texture: TEX.smoke, color: Color3.fromRGB(160, 140, 110), size: grow(0.5, 1.5), transparency: fade(0.7),
          lifetime: [0.4, 0.7], speed: [3, 6], spread: 40, drag: 3, spin: [-30, 30] }, 2],
      ],
      [2],
    ),
  12,
);

const WOOD = new Set<Enum.Material>([Enum.Material.Wood, Enum.Material.WoodPlanks]);
const METAL = new Set<Enum.Material>([
  Enum.Material.Metal,
  Enum.Material.CorrodedMetal,
  Enum.Material.DiamondPlate,
  Enum.Material.Foil,
]);

/** Extra bits that depend on what was hit: splinters, sparks or a splash. */
const splinterPool = new Pool(
  (at) =>
    kit(at, [
      [{ texture: TEX.chip, color: new ColorSequence(Color3.fromRGB(196, 150, 96), Color3.fromRGB(150, 100, 60)),
        size: new NumberSequence([new NumberSequenceKeypoint(0, 0.22, 0.08), new NumberSequenceKeypoint(1, 0.15, 0.05)]),
        transparency: fade(0, 0.2), lifetime: [0.5, 0.8], speed: [12, 22], spread: 50,
        accel: new Vector3(0, -GRAVITY * 0.5, 0), spin: [-600, 600] }, 5],
    ]),
  8,
);
export const sparkPool = new Pool(
  (at) =>
    kit(at, [
      [{ texture: TEX.sparks, color: new ColorSequence(Color3.fromRGB(255, 250, 220), Color3.fromRGB(255, 170, 60)),
        size: grow(0.35, 0.1), transparency: fade(0, 1), lifetime: [0.15, 0.35], speed: [25, 45], spread: 60,
        accel: new Vector3(0, -GRAVITY * 0.6, 0), light: 1 }, 7],
    ]),
  8,
);
export const splashPool = new Pool(
  (at) =>
    kit(at, [
      // Droplets thrown up and falling back.
      [{ texture: TEX.smoke, color: Color3.fromRGB(225, 240, 255), size: grow(0.5, 0.25), transparency: fade(0.1, 0.6),
        lifetime: [0.5, 0.8], speed: [14, 24], spread: 25, accel: new Vector3(0, -GRAVITY * 0.6, 0) }, 10],
      // A ripple ring on the surface.
      [{ texture: TEX.ring, color: Color3.fromRGB(235, 245, 255), size: grow(0.5, 6), transparency: fade(0.3, 1),
        lifetime: [0.6, 0.6] }, 1],
    ]),
  6,
);

/** The bits that suit the surface. `scale` is bigger for an egg than a kernel. */
function surfaceBits(hit: RaycastResult, scale: number): void {
  const at = hit.Position.add(hit.Normal.mul(0.1));
  const facing = CFrame.lookAt(at, at.add(hit.Normal)).mul(CFrame.Angles(-math.pi / 2, 0, 0));
  if (hit.Material === Enum.Material.Water) splashPool.fire(facing, scale);
  else if (WOOD.has(hit.Material)) splinterPool.fire(facing, scale);
  else if (METAL.has(hit.Material)) sparkPool.fire(facing, scale);
}

/** The colour of the surface a shot hit, for its dust. */
export function surfaceColor(hit: RaycastResult): Color3 {
  const inst = hit.Instance;
  if (inst.IsA('Terrain')) {
    const ok = pcall(() => Workspace.Terrain.GetMaterialColor(hit.Material));
    return ok[0] ? (ok[1] as Color3) : Color3.fromRGB(140, 120, 90);
  }
  return inst.IsA('BasePart') ? inst.Color : Color3.fromRGB(140, 120, 90);
}

const stains: BasePart[] = [];

/** The nearest surface to a point (ground first, then walls), ignoring animals. */
function surfaceNear(at: Vector3, reach: number): RaycastResult | undefined {
  const params = new RaycastParams();
  params.FilterType = Enum.RaycastFilterType.Exclude;
  const skip: Instance[] = [];
  for (const p of everyone()) if (p.Character) skip.push(p.Character);
  const cam = Workspace.CurrentCamera;
  if (cam) skip.push(cam);
  params.FilterDescendantsInstances = skip;
  let best: RaycastResult | undefined;
  for (const d of [new Vector3(0, -1, 0), new Vector3(1, 0, 0), new Vector3(-1, 0, 0), new Vector3(0, 0, 1), new Vector3(0, 0, -1), new Vector3(0, 1, 0)]) {
    const r = Workspace.Raycast(at.sub(d.mul(0.5)), d.mul(reach), params);
    if (r && (!best || r.Distance < best.Distance)) best = r;
  }
  return best;
}

/** A flat mark lying on a surface that stays a while, then fades. */
export function stain(hit: RaycastResult, d: number, color: Color3, lift: number, off: Vector2, spin: number, hold: number, glossy: boolean): void {
  const flat = CFrame.lookAt(hit.Position, hit.Position.add(hit.Normal)).mul(CFrame.Angles(0, math.pi / 2, 0));
  const p = new Instance('Part');
  p.Shape = Enum.PartType.Cylinder;
  p.Anchored = true;
  p.CanCollide = false;
  p.CanQuery = false;
  p.CanTouch = false;
  p.CastShadow = false;
  p.Material = glossy ? Enum.Material.Glass : Enum.Material.SmoothPlastic;
  p.Reflectance = glossy ? 0.15 : 0;
  p.Color = color;
  // Matt marks a little see-through, so a dark one on grass reads as a mark, not a hole
  // in the ground (playtest #51).
  p.Transparency = glossy ? 0 : 0.3;
  p.Size = new Vector3(0.05, d, d);
  p.CFrame = flat.mul(CFrame.Angles(spin, 0, 0)).mul(new CFrame(lift, off.X, off.Y));
  p.Parent = Workspace;
  TweenService.Create(p, new TweenInfo(2, Enum.EasingStyle.Quad, Enum.EasingDirection.In, 0, false, hold), {
    Transparency: 1,
  }).Play();
  Debris.AddItem(p, hold + 2.2);
  stains.push(p);
  // Keep the count to the device's budget in long fights (12.07): the oldest marks fade out first.
  const cap = perf().stains;
  while (stains.size() > cap) {
    const old = stains.shift();
    if (old && old.Parent) TweenService.Create(old, new TweenInfo(0.4), { Transparency: 1 }).Play();
    if (old) Debris.AddItem(old, 0.45);
  }
}

/** A yolk splat left on the nearest ground or wall where an egg burst. */
function yolkSplat(at: Vector3): void {
  const hit = surfaceNear(at, 5);
  if (!hit || hit.Material === Enum.Material.Water) return;
  const spin = math.random() * math.pi * 2;
  // Egg white in a lumpy spill, the yolk sitting off-centre on top.
  stain(hit, 4.2, Color3.fromRGB(250, 248, 240), 0.03, Vector2.zero, spin, 12, true);
  stain(hit, 2.6, Color3.fromRGB(252, 250, 244), 0.035, new Vector2(1.2, 0.7), spin, 12, true);
  stain(hit, 1.2, Color3.fromRGB(252, 250, 244), 0.035, new Vector2(-1.5, -0.9), spin, 12, true);
  stain(hit, 1.6, YOLK, 0.07, new Vector2(0.3, 0.2), spin, 12, true);
}

/** An egg bursting: flash, ring, shards, yolk, dust, and a puddle if it was near the ground. */
export function eggBurst(at: Vector3, radius: number): void {
  eggPool.fire(new CFrame(at), radius / 11);
  const near = surfaceNear(at, 5);
  if (near) surfaceBits(near, 2);
  yolkSplat(at);
  const light = new Instance('PointLight');
  light.Color = Color3.fromRGB(255, 210, 120);
  light.Range = radius * 2.2;
  light.Brightness = 5;
  light.Shadows = false;
  const holder = new Instance('Attachment');
  holder.WorldPosition = at;
  holder.Parent = Workspace.Terrain;
  light.Parent = holder;
  TweenService.Create(light, new TweenInfo(0.4, Enum.EasingStyle.Quad, Enum.EasingDirection.Out), { Brightness: 0 }).Play();
  Debris.AddItem(holder, 0.5);
}

/** A popcorn round striking a surface. */
export function popHit(hit: RaycastResult): void {
  const at = hit.Position.add(hit.Normal.mul(0.1));
  popPool.fire(CFrame.lookAt(at, at.add(hit.Normal)).mul(CFrame.Angles(-math.pi / 2, 0, 0)), 1, surfaceColor(hit));
  surfaceBits(hit, 1);
  // A small toasted kernel mark with a buttery edge, on anything but water.
  if (hit.Material !== Enum.Material.Water) {
    const spin = math.random() * math.pi * 2;
    stain(hit, 0.7, Color3.fromRGB(235, 190, 80), 0.02, Vector2.zero, spin, 6, false);
    stain(hit, 0.45, Color3.fromRGB(120, 72, 30), 0.03, Vector2.zero, spin, 6, false);
  }
}

/** A popcorn round striking an animal: a burst of popcorn and butter right on the body. */
export function bodyHit(at: Vector3): void {
  const cam = Workspace.CurrentCamera;
  const toward = cam ? cam.CFrame.Position.sub(at).Unit : new Vector3(0, 1, 0);
  popPool.fire(CFrame.lookAt(at, at.add(toward)).mul(CFrame.Angles(-math.pi / 2, 0, 0)), 1.3, Color3.fromRGB(255, 220, 120));
}

/**
 * A blast for the other exploding weapons, in their own colours: a flash, a ring, chunks of
 * whatever it was (pumpkin, turnip, milk churn) and a cloud of dust.
 */
const blastPool = new Pool(
  (at) =>
    kit(
      at,
      [
        [{ texture: TEX.core, color: new ColorSequence(Color3.fromRGB(255, 245, 210), YOLK), size: grow(5, 13),
          transparency: fade(0, 1), lifetime: [0.18, 0.22], light: 0.8, zoff: 1 }, 2],
        [{ texture: TEX.ring, color: CREAM, size: grow(2, 22), transparency: fade(0.2, 1), lifetime: [0.3, 0.3],
          light: 0.3 }, 1],
        [{ texture: TEX.chip, color: Color3.fromRGB(255, 150, 50), size: new NumberSequence([new NumberSequenceKeypoint(0, 0.7, 0.3), new NumberSequenceKeypoint(1, 0.45, 0.15)]),
          transparency: fade(0, 0.2), lifetime: [0.6, 1.0], speed: [20, 42], spread: 75,
          accel: new Vector3(0, -GRAVITY * 0.55, 0), spin: [-400, 400] }, 20],
        [{ texture: TEX.smoke, color: Color3.fromRGB(255, 150, 50), size: grow(1.6, 0.7), transparency: new NumberSequence(0),
          lifetime: [0.45, 0.75], speed: [12, 26], spread: 70, accel: new Vector3(0, -GRAVITY * 0.55, 0),
          spin: [-90, 90] }, 12],
        [{ texture: TEX.smoke, color: Color3.fromRGB(235, 225, 205), size: grow(3, 9), transparency: fade(0.55),
          lifetime: [0.7, 1.1], speed: [4, 9], spread: 90, drag: 2.5, accel: new Vector3(0, 2, 0),
          spin: [-25, 25] }, 10],
      ],
      [0, 2, 3],
    ),
  4,
);

/** One of the other weapons going off: `color` tints the flash, chunks and blobs. */
export function farmBlast(at: Vector3, radius: number, color: Color3): void {
  blastPool.fire(new CFrame(at), radius / 11, color);
  const near = surfaceNear(at, 5);
  if (near) surfaceBits(near, 2);
  const light = new Instance('PointLight');
  light.Color = color;
  light.Range = radius * 2.2;
  light.Brightness = 5;
  light.Shadows = false;
  const holder = new Instance('Attachment');
  holder.WorldPosition = at;
  holder.Parent = Workspace.Terrain;
  light.Parent = holder;
  TweenService.Create(light, new TweenInfo(0.4, Enum.EasingStyle.Quad, Enum.EasingDirection.Out), { Brightness: 0 }).Play();
  Debris.AddItem(holder, 0.5);
}

/** A small round striking a surface: a puff tinted like the surface, and a mark if `mark` is given. */
export function smallHit(hit: RaycastResult, scale: number, mark?: Color3): void {
  const at = hit.Position.add(hit.Normal.mul(0.1));
  popPool.fire(CFrame.lookAt(at, at.add(hit.Normal)).mul(CFrame.Angles(-math.pi / 2, 0, 0)), scale, surfaceColor(hit));
  surfaceBits(hit, scale);
  if (mark && hit.Material !== Enum.Material.Water)
    stain(hit, 0.6 * scale, mark, 0.02, Vector2.zero, math.random() * math.pi * 2, 5, false);
}
