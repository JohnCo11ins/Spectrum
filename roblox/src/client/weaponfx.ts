import { Debris, Players, TweenService, Workspace } from '@rbxts/services';
import { GRAVITY } from 'shared/movement';
import { WEAPON_ART, WEAPON_HOLD, type WeaponId } from 'shared/weapons';

/**
 * Weapon effects, in the farmyard style of the guns: the Egg Launcher goes off with a soft
 * flour-white poof and a couple of loose feathers; the Corn Popper pops with a butter-yellow
 * starburst, a wisp of steam and spent kernel husks flicked out of the side. Shots land as a
 * yolk splat (shell shards, a yolk puddle left on the ground) or a little burst of popcorn and dust.
 *
 * Particles use Roblox's own built-in textures (rbxasset://, shipped with every client), and the
 * impact emitters are pooled: a handful of holders moved to each hit rather than built per shot.
 */

const TEX = {
  smoke: 'rbxasset://textures/particles/smoke_main.dds',
  core: 'rbxasset://textures/particles/explosion01_core_main.dds',
  ring: 'rbxasset://textures/particles/explosion01_shockwave_main.dds',
  sparks: 'rbxasset://textures/particles/fire_sparks_main.dds',
  glint: 'rbxasset://textures/particles/sparkles_main.dds',
  square: 'rbxasset://textures/particles/SquareParticle.png',
};

const CREAM = Color3.fromRGB(255, 249, 232);
const YOLK = Color3.fromRGB(255, 186, 28);
const BUTTER = Color3.fromRGB(255, 214, 90);
const HUSK = Color3.fromRGB(214, 150, 52);

const player = Players.LocalPlayer;

interface Spec {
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

function emitter(parent: Instance, spec: Spec, scale = 1): ParticleEmitter {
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

const fade = (a: number, b = 1) => new NumberSequence([new NumberSequenceKeypoint(0, a), new NumberSequenceKeypoint(1, b)]);
const grow = (a: number, b: number) => new NumberSequence([new NumberSequenceKeypoint(0, a), new NumberSequenceKeypoint(1, b)]);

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
    bursts.push([emitter(at, { texture: TEX.square, color: Color3.fromRGB(255, 255, 250), size: 0.1,
      transparency: fade(0, 0.6), lifetime: [0.9, 1.4], speed: [5, 9], spread: 55, drag: 3.5,
      accel: new Vector3(0, -6, 0), spin: [-260, 260] }, s), 2]);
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
    bursts.push([emitter(eject, { texture: TEX.square, color: HUSK, size: 0.13, transparency: fade(0, 0.3),
      lifetime: [0.5, 0.7], speed: [7, 11], spread: 20, accel: new Vector3(0, -GRAVITY * 0.4, 0),
      spin: [-500, 500] }, s), 1]);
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
  m.light.Brightness = id === 'EggLauncher' ? 3 : 2;
  m.light.Enabled = true;
  task.delay(id === 'EggLauncher' ? 0.07 : 0.035, () => (m.light.Enabled = false));
}

// ---------------------------------------------------------------- impacts

interface Burst {
  at: Attachment;
  emit: (scale: number, color?: Color3) => void;
}

/** A few holders for one kind of impact, reused round-robin. */
class Pool {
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
function kit(at: Attachment, specs: [Spec, number][], tinted?: number[]): Burst['emit'] {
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
      [{ texture: TEX.square, color: Color3.fromRGB(255, 253, 245), size: new NumberSequence([new NumberSequenceKeypoint(0, 0.5, 0.2), new NumberSequenceKeypoint(1, 0.3, 0.1)]), transparency: fade(0, 0.2),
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
        [{ texture: TEX.smoke, color: Color3.fromRGB(160, 140, 110), size: grow(0.6, 2), transparency: fade(0.5),
          lifetime: [0.4, 0.7], speed: [3, 6], spread: 40, drag: 3, spin: [-30, 30] }, 2],
      ],
      [2],
    ),
  12,
);

/** The colour of the surface a shot hit, for its dust. */
function surfaceColor(hit: RaycastResult): Color3 {
  const inst = hit.Instance;
  if (inst.IsA('Terrain')) {
    const ok = pcall(() => Workspace.Terrain.GetMaterialColor(hit.Material));
    return ok[0] ? (ok[1] as Color3) : Color3.fromRGB(140, 120, 90);
  }
  return inst.IsA('BasePart') ? inst.Color : Color3.fromRGB(140, 120, 90);
}

/** A yolk puddle left where an egg burst on the ground, fading out after a few seconds. */
function puddle(at: Vector3): void {
  const params = new RaycastParams();
  params.FilterType = Enum.RaycastFilterType.Include;
  params.FilterDescendantsInstances = [Workspace.Terrain];
  const down = Workspace.Raycast(at.add(new Vector3(0, 2, 0)), new Vector3(0, -14, 0), params);
  if (!down) return;
  const flat = CFrame.lookAt(down.Position, down.Position.add(down.Normal)).mul(CFrame.Angles(0, math.pi / 2, 0));
  const spin = CFrame.Angles(math.random() * math.pi * 2, 0, 0);
  const disc = (d: number, color: Color3, lift: number, off: Vector3) => {
    const p = new Instance('Part');
    p.Shape = Enum.PartType.Cylinder;
    p.Anchored = true;
    p.CanCollide = false;
    p.CanQuery = false;
    p.CanTouch = false;
    p.CastShadow = false;
    p.Material = Enum.Material.Glass;
    p.Reflectance = 0.15;
    p.Color = color;
    p.Size = new Vector3(0.06, d, d);
    p.CFrame = flat.mul(spin).mul(new CFrame(lift, off.Y, off.Z));
    p.Parent = Workspace;
    TweenService.Create(p, new TweenInfo(1.5, Enum.EasingStyle.Quad, Enum.EasingDirection.In, 0, false, 5), {
      Transparency: 1,
    }).Play();
    Debris.AddItem(p, 7);
  };
  // Egg white in a lumpy spill, the yolk sitting off-centre on top.
  disc(4.2, Color3.fromRGB(250, 248, 240), 0.03, Vector3.zero);
  disc(2.6, Color3.fromRGB(252, 250, 244), 0.035, new Vector3(0, 1.2, 0.7));
  disc(1.6, YOLK, 0.07, new Vector3(0, 0.3, 0.2));
}

/** An egg bursting: flash, ring, shards, yolk, dust, and a puddle if it was near the ground. */
export function eggBurst(at: Vector3, radius: number): void {
  eggPool.fire(new CFrame(at), radius / 11);
  puddle(at);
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
}
