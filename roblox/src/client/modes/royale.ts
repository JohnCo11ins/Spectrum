import { CollectionService, Lighting, Players, ReplicatedStorage, RunService, SoundService, TweenService, Workspace } from '@rbxts/services';
import { TIER_RGB } from 'shared/loot';
import { fxScale } from '../fxbudget';
import { FX } from '../fxstyle';
import { moveStatus } from '../controller';
import { TEX, emitter, fade, grow } from '../weaponfx';
import { deco, ground, modeId, num, serverNow, state } from './kit';

/**
 * Last Hen Standing (plan 10.01 to 10.05):
 * - a yellow crop-duster biplane crosses the farm at the start (everyone leaps out of it) and
 *   again with each supply drop,
 * - animals falling from it open parachutes sewn from feed sacks, which slow the fall,
 * - the twister is a real tornado on the horizon, tearing up fence boards and hay as it goes,
 * - loot glows in its tier's colour and bobs; supply drops send up a red smoke flare where they
 *   will land,
 * - the final circle brings a deep sting and a darker, colder sky.
 */
const player = Players.LocalPlayer;
const CHUTE_FALL = 24;
const tierColor = (t: number) => {
  const [r, g, b] = TIER_RGB[math.clamp(t, 0, 3)];
  return Color3.fromRGB(r, g, b);
};

// ---------------------------------------------------------------- crop-duster

interface Plane {
  model: Model;
  root: Part;
  prop: Part;
  dust: ParticleEmitter;
  hum: Sound;
}

function buildPlane(): Plane {
  const model = new Instance('Model');
  model.Name = 'CropDuster';
  const yellow = Color3.fromRGB(250, 196, 40);
  const red = Color3.fromRGB(200, 50, 40);
  const root = deco(model, new Vector3(4, 4, 20), yellow, Enum.Material.SmoothPlastic);
  const at = (p: BasePart, cf: CFrame) => (p.CFrame = root.CFrame.mul(cf));
  const parts: [BasePart, CFrame][] = [];
  const add = (size: Vector3, cf: CFrame, color: Color3, material = Enum.Material.SmoothPlastic as Enum.Material, shape?: Enum.PartType) => {
    const p = deco(model, size, color, material, shape);
    parts.push([p, cf]);
    return p;
  };
  // Nose and cowling, cockpit, two wings with struts, tail and fin, wheels.
  add(new Vector3(4.6, 4.6, 3), new CFrame(0, 0, -10.5), red, Enum.Material.Metal);
  add(new Vector3(2.4, 1.6, 3), new CFrame(0, 2.6, 1), Color3.fromRGB(150, 210, 240), Enum.Material.Glass).Transparency = 0.3;
  for (const y of [-1.6, 3.4]) add(new Vector3(34, 0.6, 5), new CFrame(0, y, -4), yellow);
  for (const x of [-12, -5, 5, 12]) add(new Vector3(0.4, 5, 0.4), new CFrame(x, 0.9, -4), Color3.fromRGB(80, 60, 40), Enum.Material.Wood);
  add(new Vector3(12, 0.5, 3), new CFrame(0, 0.6, 9.5), yellow);
  add(new Vector3(0.5, 4.5, 3.5), new CFrame(0, 3, 9.8), red);
  for (const x of [-2.6, 2.6]) add(new Vector3(1, 2.2, 2.2), new CFrame(x, -3.4, -6), Color3.fromRGB(40, 40, 40), Enum.Material.SmoothPlastic, Enum.PartType.Cylinder);
  // Red stripe down the side.
  for (const x of [-2.02, 2.02]) add(new Vector3(0.1, 0.8, 16), new CFrame(x, 0.4, 0), red);
  const prop = add(new Vector3(0.4, 11, 0.9), new CFrame(0, 0, -12.3), Color3.fromRGB(60, 45, 35), Enum.Material.Wood);
  prop.SetAttribute('Spin', true);
  // The ready-made biplane and propeller, once uploaded: they take the place of the blocks
  // (the root stays, unseen, as the anchor everything is placed from).
  const lib = ReplicatedStorage.FindFirstChild('Props');
  const art = lib?.FindFirstChild('biplane');
  const propArt = lib?.FindFirstChild('biplaneprop');
  if (art?.IsA('Model') && propArt?.IsA('Model')) {
    for (const [p] of parts) p.Destroy();
    parts.clear();
    root.Transparency = 1;
    const tint: Record<string, Color3> = { body: yellow, wing: yellow, hub: red };
    const copy = (src: Model, base: CFrame, spin: boolean) => {
      for (const d of src.GetDescendants()) {
        if (!d.IsA('BasePart')) continue;
        const c = d.Clone();
        c.Anchored = true;
        c.CanCollide = false;
        c.CanQuery = false;
        c.CastShadow = true;
        const sa = c.FindFirstChildOfClass('SurfaceAppearance');
        const t = tint[c.Name];
        if (sa && t) sa.Color = t;
        if (spin) c.SetAttribute('Spin', true);
        c.Parent = model;
        parts.push([c, base.mul(src.GetPivot().ToObjectSpace(d.CFrame))]);
      }
    };
    copy(art, new CFrame(), false);
    copy(propArt, new CFrame(0, 0, -12.3), true);
  }
  model.PrimaryPart = root;
  root.SetAttribute('Pieces', parts.size());
  model.Parent = Workspace;
  // Remember each piece's place on the plane.
  for (const [p, cf] of parts) p.SetAttribute('Offset', cf);
  const dustAt = new Instance('Attachment');
  dustAt.Position = new Vector3(0, -1.5, 8);
  dustAt.Parent = root;
  const dust = emitter(dustAt, {
    texture: TEX.smoke, color: new ColorSequence(FX.cream, FX.straw), size: grow(3, 12), transparency: fade(0.5, 1),
    lifetime: [2.5, 4], speed: [2, 6], spread: 30, accel: new Vector3(0, -2, 0), drag: 0.5,
  });
  dust.EmissionDirection = Enum.NormalId.Back;
  const hum = new Instance('Sound');
  hum.SoundId = 'rbxasset://sounds/action_falling.ogg';
  hum.Looped = true;
  hum.PlaybackSpeed = 0.35;
  hum.Volume = 0.6;
  hum.RollOffMaxDistance = 700;
  hum.RollOffMinDistance = 40;
  hum.Parent = root;
  void at;
  return { model, root, prop, dust, hum };
}

function placePlane(p: Plane, cf: CFrame, spin: number): void {
  p.root.CFrame = cf;
  for (const c of p.model.GetChildren()) {
    if (!c.IsA('BasePart') || c === p.root) continue;
    const off = c.GetAttribute('Offset');
    if (!typeIs(off, 'CFrame')) continue;
    // Spinning pieces turn about the propeller's hub, 12.3 studs ahead of the root.
    c.CFrame = c.GetAttribute('Spin') === true
      ? cf.mul(new CFrame(0, 0, -12.3)).mul(CFrame.Angles(0, 0, spin)).mul(new CFrame(0, 0, 12.3)).mul(off)
      : cf.mul(off);
  }
}

// ---------------------------------------------------------------- sack parachutes

interface Chute {
  model: Model;
  canopy: Part;
  open: boolean;
  amount: number;
}

function buildChute(): Chute {
  const model = new Instance('Model');
  model.Name = 'SackChute';
  const canopy = deco(model, new Vector3(9, 3.2, 9), Color3.fromRGB(196, 164, 112), Enum.Material.Fabric);
  const mesh = new Instance('SpecialMesh');
  mesh.MeshType = Enum.MeshType.Sphere;
  mesh.Parent = canopy;
  canopy.SetAttribute('Offset', new CFrame(0, 9, 0));
  // Sewn patches and a stencilled band, like the feed sacks.
  const patch = deco(model, new Vector3(2.2, 0.3, 2.2), Color3.fromRGB(150, 118, 76), Enum.Material.Fabric);
  patch.SetAttribute('Offset', new CFrame(1.5, 10.5, 0.6).mul(CFrame.Angles(0, 0, -0.25)));
  const band = deco(model, new Vector3(9.05, 0.5, 9.05), Color3.fromRGB(210, 60, 50), Enum.Material.Fabric);
  band.SetAttribute('Offset', new CFrame(0, 8.6, 0));
  const bandMesh = mesh.Clone();
  bandMesh.Scale = new Vector3(1, 0.2, 1);
  bandMesh.Parent = band;
  for (const [x, z] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
    const from = new Vector3(x * 0.9, 1, z * 0.9);
    const to = new Vector3(x * 3.6, 8, z * 3.6);
    const rope = deco(model, new Vector3(0.1, 0.1, to.sub(from).Magnitude), Color3.fromRGB(235, 225, 200));
    rope.SetAttribute('Offset', CFrame.lookAt(from.add(to).div(2), to));
  }
  model.Parent = Workspace;
  return { model, canopy, open: false, amount: 0 };
}

function placeChute(c: Chute, root: BasePart, sway: number): void {
  const base = new CFrame(root.Position).mul(CFrame.Angles(math.sin(sway) * 0.08, root.CFrame.ToEulerAnglesYXZ()[1], math.cos(sway * 0.8) * 0.08));
  // Opening: the canopy grows out of the pack.
  const k = c.amount;
  for (const p of c.model.GetChildren()) {
    if (!p.IsA('BasePart')) continue;
    const off = p.GetAttribute('Offset') as CFrame;
    p.CFrame = base.mul(new CFrame(off.Position.mul(0.3 + 0.7 * k))).mul(off.Rotation);
    p.LocalTransparencyModifier = 1 - k;
  }
}

// ---------------------------------------------------------------- tornado

interface Tornado {
  model: Model;
  rings: Part[];
  debris: Part[];
  dust: ParticleEmitter[];
}

function buildTornado(): Tornado {
  const model = new Instance('Model');
  model.Name = 'Tornado';
  const rings: Part[] = [];
  const N = 16;
  for (let i = 0; i < N; i++) {
    const t = i / (N - 1);
    const r = 8 + t * t * 120;
    const ring = deco(model, new Vector3(22, r * 2, r * 2), Color3.fromRGB(96, 88, 104).Lerp(FX.twister, t * 0.35), Enum.Material.SmoothPlastic, Enum.PartType.Cylinder);
    ring.Transparency = 0.18 + t * 0.4;
    rings.push(ring);
  }
  const debris: Part[] = [];
  const kinds: [Vector3, Color3, Enum.Material][] = [
    [new Vector3(0.5, 1, 9), Color3.fromRGB(150, 108, 66), Enum.Material.Wood],
    [new Vector3(0.5, 1, 7), Color3.fromRGB(235, 230, 220), Enum.Material.WoodPlanks],
    [new Vector3(4, 3, 3), Color3.fromRGB(226, 196, 110), Enum.Material.Grass],
    [new Vector3(2, 2, 2), Color3.fromRGB(160, 112, 66), Enum.Material.WoodPlanks],
  ];
  for (let i = 0; i < 22; i++) {
    const [size, color, mat] = kinds[i % kinds.size()];
    debris.push(deco(model, size, color, mat));
  }
  const dust: ParticleEmitter[] = [];
  for (let i = 0; i < 3; i++) {
    const at = new Instance('Attachment');
    at.Parent = rings[i * 5];
    const e = emitter(at, {
      texture: TEX.smoke, color: new ColorSequence(FX.dust, Color3.fromRGB(110, 100, 120)), size: grow(20, 60), transparency: fade(0.35, 1),
      lifetime: [3, 5], speed: [10, 30], spread: 180, spin: [-40, 40], drag: 0.5,
    });
    dust.push(e);
  }
  model.Parent = Workspace;
  return { model, rings, debris, dust };
}

// ---------------------------------------------------------------- loot glow

interface LootFx {
  model: Model;
  beam: Part;
  base: CFrame;
  phase: number;
  flare?: Part;
  last: Vector3;
}

const puffAt = new Instance('Attachment');
let puff: ParticleEmitter | undefined;
function takenPuff(at: Vector3, color: Color3): void {
  if (!puff) {
    puffAt.Parent = Workspace.Terrain;
    puff = emitter(puffAt, {
      texture: TEX.glint, color, size: grow(1.6, 0), transparency: fade(0, 1), lifetime: [0.4, 0.9], speed: [6, 18], spread: 180, light: 1,
    });
  }
  puffAt.WorldPosition = at;
  puff.Color = new ColorSequence(color);
  puff.Emit(math.floor(24 * fxScale()) + 4);
}

function dressLoot(model: Model, all: Map<Model, LootFx>, tries = 0): void {
  if (all.has(model)) return;
  const body = model.PrimaryPart;
  if (!body) {
    // Not streamed in yet: look again shortly.
    if (tries < 40 && model.Parent) task.delay(0.5, () => dressLoot(model, all, tries + 1));
    return;
  }
  const tier = (model.GetAttribute('Tier') as number | undefined) ?? 0;
  const kind = model.GetAttribute('Kind');
  const color = kind === 'sack' ? FX.cream : tierColor(tier);
  // A soft column of light, taller for better tiers, and a few sparkles.
  const h = kind === 'sack' ? 6 : 10 + tier * 6;
  const beam = deco(model, new Vector3(h, 1.2, 1.2), color, Enum.Material.Neon, Enum.PartType.Cylinder);
  beam.Name = 'LootBeam';
  beam.Transparency = 0.75;
  const at = new Instance('Attachment');
  at.Parent = body;
  const e = emitter(at, {
    texture: TEX.glint, color, size: grow(0.9, 0), transparency: fade(0.1, 1), lifetime: [0.6, 1.2], speed: [1, 3], spread: 180, light: 1,
  });
  e.Shape = Enum.ParticleEmitterShape.Sphere;
  e.Rate = (kind === 'sack' ? 2 : 3 + tier * 3) * fxScale();
  const fx: LootFx = { model, beam, base: model.GetPivot(), phase: math.random() * 6, last: body.Position };
  if (kind === 'drop') {
    // The red smoke flare where it will land.
    const land = model.GetAttribute('Land');
    if (typeIs(land, 'Vector3')) {
      const flare = deco(Workspace, new Vector3(0.5, 2.4, 0.5), Color3.fromRGB(255, 60, 40), Enum.Material.Neon);
      flare.Name = 'DropFlare';
      flare.CFrame = new CFrame(land.add(new Vector3(6, 1, 0))).mul(CFrame.Angles(0.2, 0, 0.15));
      const fa = new Instance('Attachment');
      fa.Position = new Vector3(0, 1.2, 0);
      fa.Parent = flare;
      const smoke = emitter(fa, {
        texture: TEX.smoke, color: new ColorSequence(Color3.fromRGB(255, 80, 60), Color3.fromRGB(255, 160, 140)), size: grow(2, 14), transparency: fade(0.15, 1),
        lifetime: [5, 8], speed: [12, 20], spread: 8, accel: new Vector3(0, 2, 0), drag: 0.3, spin: [-30, 30],
      });
      smoke.Rate = 10 * fxScale() + 3;
      const glow = new Instance('PointLight');
      glow.Color = Color3.fromRGB(255, 70, 40);
      glow.Range = 20;
      glow.Brightness = 3;
      glow.Parent = flare;
      fx.flare = flare;
    }
  }
  all.set(model, fx);
}

// ---------------------------------------------------------------- start

export function startRoyale(): void {
  let plane: Plane | undefined;
  let tornado: Tornado | undefined;
  const chutes = new Map<Model, Chute>();
  const spawnedAt = new Map<Model, number>();
  const loot = new Map<Model, LootFx>();
  let clock = 0;

  // Final circle: a deep sting and a colder, darker grade.
  const grade = new Instance('ColorCorrectionEffect');
  grade.Name = 'CluckstormFinalCircle';
  grade.SetAttribute('Cluckstorm', true); // (the sky clears out any effect not marked as ours)
  grade.Parent = Lighting;
  let final = false;
  const sting = new Instance('Sound');
  sting.SoundId = 'rbxasset://sounds/impact_explosion_03.mp3';
  sting.PlaybackSpeed = 0.42;
  sting.Volume = 0.9;
  sting.Parent = SoundService;

  const watchLoot = (m: Instance) => {
    if (m.IsA('Model')) task.defer(() => m.Parent && dressLoot(m, loot));
  };
  CollectionService.GetInstanceAddedSignal('Loot').Connect(watchLoot);
  CollectionService.GetTagged('Loot').forEach(watchLoot);

  const watchCharacter = (c: Model) => spawnedAt.set(c, os.clock());
  for (const p of Players.GetPlayers()) {
    if (p.Character) watchCharacter(p.Character);
    p.CharacterAdded.Connect(watchCharacter);
  }
  Players.PlayerAdded.Connect((p) => p.CharacterAdded.Connect(watchCharacter));

  RunService.RenderStepped.Connect((dt) => {
    clock += dt;
    const royale = modeId() === 'battle_royale';

    // ---- plane
    const raw = state.GetAttribute('plane');
    let flying = false;
    if (typeIs(raw, 'string') && royale) {
      const [x1, z1, x2, z2, t0, speed, height] = raw.split(',').map((v) => tonumber(v) ?? 0);
      const from = new Vector3(x1, height, z1);
      const to = new Vector3(x2, height, z2);
      const len = to.sub(from).Magnitude;
      const d = (serverNow() - t0) * speed;
      if (d >= -50 && d <= len + 50 && len > 0) {
        flying = true;
        plane ??= buildPlane();
        const dir = to.sub(from).Unit;
        const pos = from.add(dir.mul(d)).add(new Vector3(0, math.sin(clock * 0.8) * 3, 0));
        placePlane(plane, CFrame.lookAt(pos, pos.add(dir)).mul(CFrame.Angles(0, 0, math.sin(clock * 0.6) * 0.08)), clock * 40);
        plane.dust.Rate = 12 * fxScale();
        if (!plane.hum.IsPlaying) plane.hum.Play();
      }
    }
    if (!flying && plane) {
      plane.model.Destroy();
      plane = undefined;
    }

    // ---- sack parachutes
    for (const p of Players.GetPlayers()) {
      const c = p.Character;
      const root = c?.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
      const hum = c?.FindFirstChildOfClass('Humanoid');
      if (!c || !root || !hum) continue;
      let chute = chutes.get(c);
      const v = root.AssemblyLinearVelocity;
      const height = root.Position.Y - ground(root.Position.X, root.Position.Z);
      const fresh = os.clock() - (spawnedAt.get(c) ?? 0) < 30;
      // Opens after a moment of free fall on the way down from the plane, closes near the ground.
      const want = royale && fresh && hum.Health > 0 && height > 7 && (chute?.open || (height > 25 && v.Y < -18 && os.clock() - (spawnedAt.get(c) ?? 0) > 0.8));
      if (want && !chute) {
        chute = buildChute();
        chutes.set(c, chute);
      }
      if (!chute) continue;
      chute.open = want;
      chute.amount = math.clamp(chute.amount + (want ? dt * 2.5 : -dt * 4), 0, 1);
      placeChute(chute, root, clock * 1.3 + p.UserId);
      if (p === player && want && !moveStatus.thrusting && v.Y < -CHUTE_FALL)
        root.AssemblyLinearVelocity = new Vector3(v.X, -CHUTE_FALL, v.Z);
      if (!want && chute.amount <= 0) {
        chute.model.Destroy();
        chutes.delete(c);
      }
    }
    for (const [c, chute] of chutes)
      if (!c.Parent) {
        chute.model.Destroy();
        chutes.delete(c);
      }

    // ---- tornado on the twister's edge
    const zr = state.GetAttribute('zoneR');
    if (royale && typeIs(zr, 'number')) {
      tornado ??= buildTornado();
      const zx = num('zoneX');
      const zz = num('zoneZ');
      // It walks slowly round the wall, always out on the edge.
      const a = clock * 0.035;
      const fx = zx + math.cos(a) * (zr + 30);
      const fz = zz + math.sin(a) * (zr + 30);
      const gy = ground(fx, fz);
      const n = tornado.rings.size();
      tornado.rings.forEach((ring, i) => {
        const t = i / (n - 1);
        const sway = new Vector3(math.sin(clock * 0.7 + t * 3) * t * 25, 0, math.cos(clock * 0.5 + t * 2) * t * 25);
        ring.CFrame = new CFrame(new Vector3(fx, gy + 6 + t * 320, fz).add(sway))
          .mul(CFrame.Angles(0, clock * (2.2 - t * 1.2) + i, 0))
          .mul(CFrame.Angles(0, 0, math.pi / 2));
      });
      tornado.debris.forEach((d, i) => {
        const t = ((i * 0.37 + clock * 0.04) % 1);
        const r = 14 + t * 90;
        const ang = clock * (1.6 - t) + i * 2.1;
        d.CFrame = new CFrame(fx + math.cos(ang) * r, gy + 10 + t * 260, fz + math.sin(ang) * r).mul(
          CFrame.Angles(clock * (1 + (i % 3)), clock * 2 + i, clock * 0.7),
        );
      });
      for (const e of tornado.dust) e.Rate = 4 * fxScale();
    } else if (tornado) {
      tornado.model.Destroy();
      tornado = undefined;
    }

    // ---- loot: bob, spin, flare
    for (const [m, fx] of loot) {
      if (!m.Parent) {
        takenPuff(fx.last, fx.beam.Color);
        fx.flare?.Destroy();
        loot.delete(m);
        continue;
      }
      const kind = m.GetAttribute('Kind');
      const landed = kind !== 'drop' || m.GetAttribute('Landed') === true;
      const pivot = landed ? fx.base : m.GetPivot();
      if (landed && kind !== 'drop') {
        // Bob and turn a little (the server never moves these again).
        const bob = new CFrame(0, 0.35 + math.sin(clock * 2 + fx.phase) * 0.35, 0).mul(CFrame.Angles(0, math.sin(clock * 0.8 + fx.phase) * 0.4, 0));
        m.PivotTo(pivot.mul(bob));
      }
      fx.last = m.GetPivot().Position;
      fx.beam.CFrame = new CFrame(fx.last.add(new Vector3(0, fx.beam.Size.X / 2, 0))).mul(CFrame.Angles(0, 0, math.pi / 2));
      // A faint column, only once it's on the ground (not through a falling drop's parachute).
      fx.beam.Transparency = landed ? 0.84 + math.sin(clock * 3 + fx.phase) * 0.06 : 1;
    }

    // ---- final circle
    const nowFinal = royale && state.GetAttribute('zoneFinal') === true && state.GetAttribute('phase') === 'live';
    if (nowFinal !== final) {
      final = nowFinal;
      if (final) sting.Play();
      const info = new TweenInfo(final ? 3 : 1.5, Enum.EasingStyle.Quad, Enum.EasingDirection.InOut);
      TweenService.Create(grade, info, final
        ? { Brightness: -0.08, Contrast: 0.12, Saturation: -0.25, TintColor: Color3.fromRGB(205, 205, 235) }
        : { Brightness: 0, Contrast: 0, Saturation: 0, TintColor: new Color3(1, 1, 1) }).Play();
    }
  });
}
