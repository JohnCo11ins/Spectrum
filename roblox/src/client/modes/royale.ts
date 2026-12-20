import { CollectionService, Lighting, Players, ReplicatedStorage, RunService, TweenService, Workspace } from '@rbxts/services';
import { TIER_RGB } from 'shared/loot';
import { fxScale } from '../fxbudget';
import { FX } from '../fxstyle';
import { moveStatus } from '../controller';
import { TEX, emitter, fade, grow } from '../weaponfx';
import { deco, ground, modeId, num, serverNow, state } from './kit';
import { Loop, play } from '../sound';
import { eachFighter, everyone } from 'shared/roster';

/**
 * Last Hen Standing (plan 10.01 to 10.05):
 * - a yellow crop-duster biplane crosses the farm at the start (everyone leaps out of it) and
 *   again with each supply drop,
 * - the leap from it is a skydive at a steady speed, steered toward a landing spot (everyone has
 *   a jetpack, so no parachute),
 * - the twister is a real tornado on the horizon, tearing up fence boards and hay as it goes,
 * - loot glows in its tier's colour and bobs; supply drops send up a red smoke flare where they
 *   will land,
 * - the final circle brings a deep sting and a darker, colder sky.
 */
const player = Players.LocalPlayer;
/** Top falling speed in the drop from the crop-duster, studs a second. */
const SKYDIVE_FALL = 55;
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
  hum: Loop;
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
  // The crop-duster's engine drone, heard right across the farm.
  const hum = new Loop('planeHum', root, 2);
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

// ---------------------------------------------------------------- tornado

interface Tornado {
  model: Model;
  /** The funnel: stacked rings of churning cloud, each an invisible disc that emits from its rim. */
  levels: Part[];
  wisps: ParticleEmitter[];
  core: ParticleEmitter[];
  debris: Part[];
  dust: ParticleEmitter[];
  roar: Loop;
  /** The wind howling round its top. */
  howl: Loop;
}

/** Rings of cloud up the funnel, its height, and its radius at the foot and the top. */
const LEVELS = 26;
const FUNNEL_HEIGHT = 330;
const FOOT = 9;
const CROWN = 75;

function funnelRadius(t: number): number {
  return FOOT + t * t * (CROWN - FOOT);
}

/**
 * The twister: a funnel of churning grey-violet cloud, narrow at the ground and flaring at the
 * top, with planks and hay whirling up it. Built from soft cloud particles rising off spinning
 * rings, it used to be 16 stacked plastic discs that read as a wedding cake (playtest #105, #106).
 */
function buildTornado(): Tornado {
  const model = new Instance('Model');
  model.Name = 'Tornado';
  const levels: Part[] = [];
  const wisps: ParticleEmitter[] = [];
  const core: ParticleEmitter[] = [];
  const dusk = Color3.fromRGB(92, 84, 104);
  const pale = Color3.fromRGB(178, 170, 190);
  for (let i = 0; i < LEVELS; i++) {
    const t = i / (LEVELS - 1);
    const r = funnelRadius(t);
    const ring = deco(model, new Vector3(r * 2, 1, r * 2), dusk, Enum.Material.SmoothPlastic);
    ring.Transparency = 1;
    levels.push(ring);
    // The wall of the funnel: puffs on the rim, swirling and lifting, a little bigger than the gap
    // between rings so it reads as one body. Darker low down, paler where it flares.
    // Locked to the spinning ring, so the cloud whirls round with it and holds the funnel's shape.
    const puff = math.max(12, r * 1.4);
    const e = emitter(ring, {
      texture: TEX.smoke, color: new ColorSequence(dusk.Lerp(pale, 0.25 + t * 0.6), pale.Lerp(FX.twister, 0.2)),
      size: grow(puff, puff * 1.25), transparency: new NumberSequence([new NumberSequenceKeypoint(0, 1), new NumberSequenceKeypoint(0.25, 0.32 + t * 0.2), new NumberSequenceKeypoint(1, 1)]),
      lifetime: [1.3, 2], speed: [0, 1], spin: [-60, -20], locked: true,
    });
    e.Shape = Enum.ParticleEmitterShape.Cylinder;
    e.ShapeStyle = Enum.ParticleEmitterShapeStyle.Surface;
    e.ShapeInOut = Enum.ParticleEmitterShapeInOut.Outward;
    wisps.push(e);
    // A darker, tighter core in the lower half, so the funnel has depth instead of being hollow.
    if (t < 0.55) {
      const c = emitter(ring, {
        texture: TEX.smoke, color: dusk.Lerp(Color3.fromRGB(40, 36, 52), 0.35), size: grow(puff * 0.7, puff * 0.85),
        transparency: new NumberSequence([new NumberSequenceKeypoint(0, 1), new NumberSequenceKeypoint(0.25, 0.3), new NumberSequenceKeypoint(1, 1)]),
        lifetime: [0.8, 1.3], speed: [0, 1], spin: [-90, -40], locked: true,
      });
      core.push(c);
    }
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
  // A skirt of dust kicked up where it touches down.
  const dust: ParticleEmitter[] = [];
  const at = new Instance('Attachment');
  at.Parent = levels[0];
  const skirt = emitter(at, {
    texture: TEX.smoke, color: new ColorSequence(FX.dust, Color3.fromRGB(120, 108, 118)), size: grow(14, 40), transparency: fade(0.35, 1),
    lifetime: [2, 3.5], speed: [14, 30], spread: 180, spin: [-40, 40], drag: 1, accel: new Vector3(0, 4, 0),
  });
  dust.push(skirt);
  model.Parent = Workspace;
  // Its roar rides on the middle of the funnel.
  const roar = new Loop('twister', levels[math.floor(levels.size() / 2)], 2);
  const howl = new Loop('twisterHowl', levels[levels.size() - 1], 2);
  return { model, levels, wisps, core, debris, dust, roar, howl };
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
  const spawnedAt = new Map<Model, number>();
  const loot = new Map<Model, LootFx>();
  let clock = 0;

  // Final circle: a deep gong and a colder, darker grade.
  const grade = new Instance('ColorCorrectionEffect');
  grade.Name = 'CluckstormFinalCircle';
  grade.SetAttribute('Cluckstorm', true); // (the sky clears out any effect not marked as ours)
  grade.Parent = Lighting;
  let final = false;


  const watchLoot = (m: Instance) => {
    if (m.IsA('Model')) task.defer(() => m.Parent && dressLoot(m, loot));
  };
  CollectionService.GetInstanceAddedSignal('Loot').Connect(watchLoot);
  CollectionService.GetTagged('Loot').forEach(watchLoot);

  const watchCharacter = (c: Model) => spawnedAt.set(c, os.clock());
  eachFighter((p) => {
    if (p.Character) watchCharacter(p.Character);
    p.CharacterAdded.Connect(watchCharacter);
  });

  RunService.RenderStepped.Connect((dt) => {
    clock += dt;
    const royale = modeId() === 'battle_royale' || modeId() === 'royale_teams';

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
        plane.hum.set(1, 1 / 60);
      }
    }
    if (!flying && plane) {
      plane.model.Destroy();
      plane = undefined;
    }

    // ---- the skydive from the crop-duster: everyone has a jetpack, so no parachute, but the
    // fall is held to a skydiver's speed so there's time to pick a landing spot.
    const me = player.Character;
    const myRoot = me?.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
    // Waiting in the sky for GO: the fall hasn't begun.
    if (me && myRoot?.Anchored) spawnedAt.set(me, os.clock());
    if (royale && me && myRoot && os.clock() - (spawnedAt.get(me) ?? 0) < 30) {
      const v = myRoot.AssemblyLinearVelocity;
      const height = myRoot.Position.Y - ground(myRoot.Position.X, myRoot.Position.Z);
      if (height > 12 && !moveStatus.thrusting && v.Y < -SKYDIVE_FALL)
        myRoot.AssemblyLinearVelocity = new Vector3(v.X, -SKYDIVE_FALL, v.Z);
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
      const scale = fxScale();
      tornado.levels.forEach((ring, i) => {
        const t = i / (LEVELS - 1);
        // The funnel leans and snakes with the wind, more the higher it goes.
        const sway = new Vector3(math.sin(clock * 0.7 + t * 3) * t * t * 30, 0, math.cos(clock * 0.5 + t * 2) * t * t * 30);
        ring.CFrame = new CFrame(new Vector3(fx, gy + 4 + t * FUNNEL_HEIGHT, fz).add(sway))
          .mul(CFrame.Angles(0, clock * (2.4 - t * 1.4) + i, 0));
      });
      tornado.wisps.forEach((e, i) => (e.Rate = (9 + (i / LEVELS) * 7) * scale));
      for (const c of tornado.core) c.Rate = 6 * scale;
      tornado.debris.forEach((d, i) => {
        const t = ((i * 0.37 + clock * 0.04) % 1);
        const r = 14 + t * 90;
        const ang = clock * (1.6 - t) + i * 2.1;
        d.CFrame = new CFrame(fx + math.cos(ang) * r, gy + 10 + t * 260, fz + math.sin(ang) * r).mul(
          CFrame.Angles(clock * (1 + (i % 3)), clock * 2 + i, clock * 0.7),
        );
      });
      for (const e of tornado.dust) e.Rate = 6 * scale;
      tornado.roar.set(1, 1 / 60);
      tornado.howl.set(1, 1 / 60, 0.9);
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
      // It fades out close up, where it read as a solid grey post, and far off, where half a
      // dozen stripes stood up across the horizon like lines on the sky (playtest #19, #30, #97).
      const cam = Workspace.CurrentCamera;
      const far = cam ? fx.last.sub(cam.CFrame.Position).Magnitude : 60;
      const seen = math.clamp((far - 14) / 16, 0, 1) * math.clamp((170 - far) / 50, 0, 1);
      const base = 0.84 + math.sin(clock * 3 + fx.phase) * 0.06;
      fx.beam.Transparency = landed ? 1 - (1 - base) * seen : 1;
    }

    // ---- final circle
    const nowFinal = royale && state.GetAttribute('zoneFinal') === true && state.GetAttribute('phase') === 'live';
    if (nowFinal !== final) {
      final = nowFinal;
      if (final) play('finalCircle');
      const info = new TweenInfo(final ? 3 : 1.5, Enum.EasingStyle.Quad, Enum.EasingDirection.InOut);
      TweenService.Create(grade, info, final
        ? { Brightness: -0.08, Contrast: 0.12, Saturation: -0.25, TintColor: Color3.fromRGB(205, 205, 235) }
        : { Brightness: 0, Contrast: 0, Saturation: 0, TintColor: new Color3(1, 1, 1) }).Play();
    }
  });
}
