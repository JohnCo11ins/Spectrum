import { Players, RunService, Workspace } from '@rbxts/services';
import { matchState } from 'shared/net';
import { budget, fxScale, flashScale } from './fxbudget';
import { currentLook } from './sky';
import { FX } from './fxstyle';
import { Pool, TEX, emitter, fade, grow, kit } from './weaponfx';
import { onEggCapture } from './modes/kit';
import { everyone } from 'shared/roster';
import { matchColor, mySide } from './ui/style';

/**
 * Effects on the round's objectives (plan 4.14 to 4.17), all drawn on the client from the parts
 * and MatchState attributes the server already sends:
 * - golden eggs shine, leave a sparkle trail while carried and burst into confetti when captured,
 * - the haystack hill drifts straw, pulses rings in the holder's colour,
 * - the twister wall churns with dust and flying debris, and players caught outside it get
 *   dizzy swirls over their heads.
 */
const player = Players.LocalPlayer;
const state = matchState();

const num = (k: string, d = 0) => {
  const v = state.GetAttribute(k);
  return typeIs(v, 'number') ? v : d;
};

// ---------------------------------------------------------------- golden eggs

const captureKit = new Pool(
  (at) =>
    kit(
      at,
      [
        [{ texture: TEX.chip, color: FX.gold, size: grow(0.5, 0.3), transparency: fade(0, 1), lifetime: [1.4, 2.4],
           speed: [25, 55], spread: 70, drag: 2, accel: new Vector3(0, -30, 0), spin: [-400, 400] }, 60],
        [{ texture: TEX.chip, color: FX.cream, size: grow(0.4, 0.25), transparency: fade(0, 1), lifetime: [1.2, 2.2],
           speed: [25, 50], spread: 70, drag: 2, accel: new Vector3(0, -30, 0), spin: [-400, 400] }, 40],
        [{ texture: TEX.ring, color: FX.gold, size: grow(2, 26), transparency: fade(0.1, 1), lifetime: [0.7, 0.7], light: 1, zoff: 1 }, 2],
        [{ texture: TEX.glint, color: FX.butter, size: grow(2, 0.5), transparency: fade(0, 1), lifetime: [0.8, 1.6],
           speed: [8, 30], spread: 180, drag: 3, light: 1 }, 30],
      ],
      [0],
    ),
  2,
);

/** The burst when an egg is brought home, confetti in the scoring team's colour. */
export function captureBurst(at: Vector3, team: number): void {
  captureKit.fire(new CFrame(at), 1, team >= 0 ? matchColor(team, mySide()) : FX.gold);
  const light = new Instance('PointLight');
  light.Color = FX.butter;
  light.Range = 40;
  const peak = 6 * flashScale();
  light.Brightness = peak;
  const holder = new Instance('Attachment');
  holder.WorldPosition = at;
  holder.Parent = Workspace.Terrain;
  light.Parent = holder;
  task.spawn(() => {
    for (let i = 0; i < 20; i++) {
      light.Brightness = peak * (1 - i / 20);
      task.wait(0.04);
    }
    holder.Destroy();
  });
}

interface EggFx {
  part: BasePart;
  shine: ParticleEmitter;
  trail: Trail;
}

function dressEgg(part: BasePart): EggFx {
  const at = new Instance('Attachment');
  at.Name = 'CluckFx';
  at.Parent = part;
  const shine = emitter(at, {
    texture: TEX.glint, color: FX.butter, size: grow(1.2, 0), transparency: fade(0.1, 1),
    lifetime: [0.5, 1], speed: [1, 3], spread: 180, light: 1, spin: [-90, 90],
  });
  shine.Shape = Enum.ParticleEmitterShape.Sphere;
  shine.Rate = 6 * fxScale();
  const a0 = new Instance('Attachment');
  a0.Position = new Vector3(0, 0.9, 0);
  a0.Parent = part;
  const a1 = new Instance('Attachment');
  a1.Position = new Vector3(0, -0.9, 0);
  a1.Parent = part;
  const trail = new Instance('Trail');
  trail.Attachment0 = a0;
  trail.Attachment1 = a1;
  trail.Texture = TEX.glint;
  trail.TextureMode = Enum.TextureMode.Wrap;
  trail.TextureLength = 3;
  trail.Color = new ColorSequence(FX.butter, FX.gold);
  trail.Transparency = fade(0.2, 1);
  trail.LightEmission = 1;
  trail.Lifetime = 0.6;
  trail.FaceCamera = true;
  trail.Enabled = false;
  trail.Parent = part;
  return { part, shine, trail };
}

const EGG_SIZE = new Vector3(3, 3, 3);
const CARRIED_SIZE = new Vector3(1.6, 1.6, 1.6);
/** How far above the carrier's root the carried egg sits, per carrier (their height varies). */
const carryLift = new Map<Model, number>();

function carryEgg(part: BasePart, team: number, carried: boolean): void {
  const id = state.GetAttribute(`egg${team}Carrier`);
  const carrier = carried ? everyone().find((p) => p.UserId === id) : undefined;
  const character = carrier?.Character;
  const root = character?.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
  if (!character || !root) {
    if (part.Size !== EGG_SIZE) part.Size = EGG_SIZE;
    return;
  }
  let lift = carryLift.get(character);
  if (lift === undefined) {
    const [, size] = character.GetBoundingBox();
    lift = size.Y / 2 + 1.4 + (character.GetPivot().Position.Y - root.Position.Y);
    carryLift.set(character, lift);
  }
  if (part.Size !== CARRIED_SIZE) part.Size = CARRIED_SIZE;
  const bob = math.sin(os.clock() * 4) * 0.15;
  part.CFrame = new CFrame(root.Position.add(new Vector3(0, lift + bob, 0))).mul(CFrame.Angles(0, os.clock() * 2, 0));
  for (const [c] of carryLift) if (!c.Parent) carryLift.delete(c);
}

// ---------------------------------------------------------------- hill

/**
 * The twister wall: a ring of panels standing on the ground round the safe circle, each a
 * curtain of wind: violet and fairly solid at the foot, fading out by its top, with painted
 * streaks blowing along it. Built and moved here on each client from the zone attributes rather
 * than replicated from the server.
 *
 * It used to be 700-stud ForceField sheets, which read only as faint vertical lines across the
 * sky with no clear inside or outside (playtest #107, John Dec 14 2026).
 */
const WALL_PANELS = 64;
const WALL_HEIGHT = 120;
/** How far each panel sinks into the ground, so slopes never show a gap under it. */
const WALL_SINK = 14;
const wall = { on: false, x: 0, z: 0, r: 0, parts: [] as Part[], streaks: [] as ImageLabel[], ground: [] as number[], groundAt: -1 };

/** One side of a panel: the glow gradient and a strip of streaks that the wind slides along. */
function curtain(panel: Part, face: Enum.NormalId): ImageLabel {
  const gui = new Instance('SurfaceGui');
  gui.Face = face;
  gui.SizingMode = Enum.SurfaceGuiSizingMode.PixelsPerStud;
  gui.PixelsPerStud = 2;
  gui.LightInfluence = 0;
  gui.Brightness = 1.4;
  gui.ClipsDescendants = true;
  gui.Parent = panel;
  const glow = new Instance('Frame');
  glow.Size = UDim2.fromScale(1, 1);
  glow.BackgroundColor3 = FX.twister;
  glow.BorderSizePixel = 0;
  glow.Parent = gui;
  const g = new Instance('UIGradient');
  g.Rotation = 90;
  // Top of the panel (0) clear, the foot (1) a soft solid band.
  g.Transparency = new NumberSequence([
    new NumberSequenceKeypoint(0, 1),
    new NumberSequenceKeypoint(0.4, 0.84),
    new NumberSequenceKeypoint(0.8, 0.5),
    new NumberSequenceKeypoint(1, 0.3),
  ]);
  g.Color = new ColorSequence(FX.twister.Lerp(new Color3(1, 1, 1), 0.35), FX.twister.Lerp(Color3.fromRGB(70, 40, 120), 0.3));
  g.Parent = glow;
  const streak = new Instance('ImageLabel');
  streak.BackgroundTransparency = 1;
  streak.Image = TEX.streak;
  streak.ImageColor3 = new Color3(1, 1, 1);
  streak.ImageTransparency = 0.35;
  streak.ScaleType = Enum.ScaleType.Tile;
  streak.TileSize = UDim2.fromOffset(60, 90);
  // Twice as wide as the panel, so it can slide one tile and loop.
  streak.Size = new UDim2(2, 0, 1, 0);
  // Rain streaks stand up: lie them down along the wind.
  streak.Rotation = 0;
  streak.Parent = gui;
  const sg = new Instance('UIGradient');
  sg.Rotation = 90;
  sg.Transparency = new NumberSequence([new NumberSequenceKeypoint(0, 1), new NumberSequenceKeypoint(0.6, 0.6), new NumberSequenceKeypoint(1, 0.3)]);
  sg.Parent = streak;
  return streak;
}

function placeWall(x: number, z: number, radius: number, clock: number): void {
  // The overtime closes the last circle right down (shared/zone.ts): keep the panels apart.
  const r = math.max(radius, 1);
  if (wall.parts.size() === 0) {
    for (let i = 0; i < WALL_PANELS; i++) {
      const p = new Instance('Part');
      p.Anchored = true;
      p.CanCollide = false;
      p.CanQuery = false;
      p.CanTouch = false;
      p.CastShadow = false;
      p.Transparency = 1;
      p.Name = 'Twister';
      p.Parent = Workspace;
      wall.parts.push(p);
      wall.streaks.push(curtain(p, Enum.NormalId.Front), curtain(p, Enum.NormalId.Back));
      wall.ground.push(0);
    }
  }
  // The ground under each panel, twice a second (the wall glides between zone updates).
  const regrade = wall.groundAt < 0 || clock - wall.groundAt > 0.5;
  if (regrade) wall.groundAt = clock;
  const width = ((math.pi * 2 * r) / WALL_PANELS) * 1.04;
  const centre = new Vector3(x, 0, z);
  for (let i = 0; i < WALL_PANELS; i++) {
    const a = (i / WALL_PANELS) * math.pi * 2;
    const px = x + math.cos(a) * r;
    const pz = z + math.sin(a) * r;
    if (regrade) wall.ground[i] = groundAt(px, pz);
    const y = wall.ground[i] - WALL_SINK + WALL_HEIGHT / 2;
    const p = wall.parts[i];
    p.Size = new Vector3(width, WALL_HEIGHT, 0.2);
    p.CFrame = CFrame.lookAt(new Vector3(px, y, pz), new Vector3(centre.X, y, centre.Z));
  }
  // The wind blows round the circle: slide the streaks one tile and loop.
  const slide = (clock * 0.35) % 1;
  wall.streaks.forEach((st, i) => {
    // Front faces look inwards, back faces outwards: opposite ways round to agree.
    const dir = i % 2 === 0 ? -1 : 1;
    st.Position = new UDim2(dir < 0 ? -slide : slide - 1, 0, 0, 0);
  });
}

function clearWall(): void {
  for (const p of wall.parts) p.Destroy();
  wall.parts = [];
  wall.streaks = [];
  wall.ground = [];
  wall.groundAt = -1;
  wall.on = false;
}

let hillPart: BasePart | undefined;
let hillBase = 0;
let strawBox: Part | undefined;
let hillStraw: ParticleEmitter | undefined;

/**
 * The server's ring sits at the lowest ground round the stack, so on a slope it hides in the
 * hill. The pulses and straw hang off the stack itself instead (hillY is its top).
 */
function dressHill(part: BasePart): void {
  hillPart = part;
  hillBase = part.Transparency;
  if (!strawBox) {
    strawBox = new Instance('Part');
    strawBox.Name = 'CluckstormHillStraw';
    strawBox.Size = new Vector3(14, 1, 14);
    strawBox.Transparency = 1;
    strawBox.Anchored = true;
    strawBox.CanCollide = false;
    strawBox.CanQuery = false;
    strawBox.CanTouch = false;
    strawBox.Parent = Workspace;
    hillStraw = emitter(strawBox, {
      texture: TEX.chip, color: new ColorSequence(FX.straw, FX.husk), size: grow(0.4, 0.25), transparency: fade(0.05, 1),
      lifetime: [2.5, 4], speed: [3, 7], spread: 35, accel: new Vector3(0, -1.5, 0), spin: [-160, 160], drag: 0.4,
    });
  }
}

// Pulses: the shockwave ring texture laid flat (facing up) and grown outwards.
let pulseAt: Attachment | undefined;
let pulse: ParticleEmitter | undefined;
function hillRing(center: Vector3, color: Color3): void {
  if (!pulseAt || !pulse) {
    pulseAt = new Instance('Attachment');
    pulseAt.Parent = Workspace.Terrain;
    pulse = emitter(pulseAt, {
      texture: TEX.ring, color, size: grow(16, 52), transparency: fade(0.05, 1), lifetime: [1.4, 1.4],
      speed: [0.01, 0.01], rot: [0, 360], light: 1,
    });
    pulse.Orientation = Enum.ParticleOrientation.VelocityPerpendicular;
  }
  pulseAt.WorldPosition = center;
  pulse.Color = new ColorSequence(color);
  pulse.Emit(1);
}

// ---------------------------------------------------------------- twister

const FUNNEL = 20;
interface Funnel {
  at: Attachment;
  dust: ParticleEmitter;
  debris: ParticleEmitter;
  ground: number;
  /** The last ground height found under it; `ground` eases toward it so the funnel never hops. */
  target: number;
  checked: number;
  seed: number;
}
const funnels: Funnel[] = [];

function funnel(): Funnel {
  const at = new Instance('Attachment');
  at.Parent = Workspace.Terrain;
  const dust = emitter(at, {
    texture: TEX.smoke, color: new ColorSequence(FX.twister, FX.dust), size: grow(10, 26), transparency: fade(0.3, 1),
    lifetime: [2.5, 4], speed: [18, 34], spread: 15, accel: new Vector3(0, 6, 0), spin: [-60, 60], drag: 0.3,
  });
  const debris = emitter(at, {
    texture: TEX.chip, color: new ColorSequence(FX.husk, FX.leaf), size: grow(0.8, 0.5), transparency: fade(0, 1),
    lifetime: [2, 3.5], speed: [30, 55], spread: 30, accel: new Vector3(0, -6, 0), spin: [-500, 500],
  });
  return { at, dust, debris, ground: 0, target: 0, checked: -1, seed: math.random() * 50 };
}

const rayParams = new RaycastParams();
rayParams.FilterType = Enum.RaycastFilterType.Include;
rayParams.FilterDescendantsInstances = [Workspace.Terrain];

function groundAt(x: number, z: number): number {
  const hit = Workspace.Raycast(new Vector3(x, 600, z), new Vector3(0, -1200, 0), rayParams);
  return hit ? hit.Position.Y : 0;
}

// Dizzy swirls: three little stars circling above anyone caught outside the twister.
const dizzy = new Map<Model, BasePart[]>();
function swirl(): BasePart[] {
  const out: BasePart[] = [];
  for (let i = 0; i < 3; i++) {
    const p = new Instance('Part');
    p.Shape = Enum.PartType.Ball;
    p.Size = new Vector3(0.45, 0.45, 0.45);
    p.Anchored = true;
    p.CanCollide = false;
    p.CanQuery = false;
    p.CanTouch = false;
    p.CastShadow = false;
    p.Material = Enum.Material.Neon;
    p.Color = FX.twister;
    p.Parent = Workspace;
    out.push(p);
  }
  return out;
}

// ---------------------------------------------------------------- beacons (7.16)

/**
 * A soft column of light over an objective, seen from across the farm in any light: faint at
 * noon, stronger at dusk, at night and in storms (when it's needed most).
 */
interface Beacon {
  beam: Part;
  light: PointLight;
}
function beacon(): Beacon {
  const beam = new Instance('Part');
  beam.Name = 'CluckstormBeacon';
  beam.Shape = Enum.PartType.Cylinder;
  beam.Material = Enum.Material.Neon;
  beam.Anchored = true;
  beam.CanCollide = false;
  beam.CanQuery = false;
  beam.CanTouch = false;
  beam.CastShadow = false;
  beam.Size = new Vector3(160, 2.2, 2.2);
  beam.Transparency = 1;
  beam.Parent = Workspace;
  const light = new Instance('PointLight');
  light.Range = 20;
  light.Shadows = false;
  light.Parent = beam;
  return { beam, light };
}
function placeBeacon(b: Beacon, base: Vector3 | undefined, color: Color3, pulse: number): void {
  if (!base) {
    b.beam.Transparency = 1;
    b.light.Enabled = false;
    return;
  }
  const gloom = currentLook().gloom;
  // Cylinders run along X: stand it up, its foot at the objective.
  b.beam.CFrame = new CFrame(base.add(new Vector3(0, 80, 0))).mul(CFrame.Angles(0, 0, math.pi / 2));
  b.beam.Color = color;
  b.beam.Transparency = 0.82 - gloom * 0.3 - pulse * 0.05;
  b.light.Enabled = gloom > 0.2;
  b.light.Color = color;
  b.light.Brightness = 0.4 + gloom * 0.6;
}

export function startObjectiveFx(): void {
  const hillBeacon = beacon();
  const eggBeacons = [beacon(), beacon()];
  const eggs: (EggFx | undefined)[] = [undefined, undefined];
  let ringTimer = 0;
  let clock = 0;
  // The hill's breathing glow keeps its own phase, so it speeds up or slows without a jump.
  let breathe = 0;
  const glint: number[] = [0, 0];

  onEggCapture((t, at) => captureBurst(at, 1 - t));
  RunService.RenderStepped.Connect((dt) => {
    clock += dt;
    const scale = fxScale();

    // ---- eggs
    for (let t = 0; t < 2; t++) {
      const part = Workspace.FindFirstChild(`GoldenEgg${t}`) as BasePart | undefined;
      if (part && eggs[t]?.part !== part) eggs[t] = dressEgg(part);
      if (!part) eggs[t] = undefined;
      const fx = eggs[t];
      const status = tostring(state.GetAttribute(`egg${t}`) ?? '');
      if (fx) {
        const carried = status === 'carried';
        fx.trail.Enabled = carried;
        fx.shine.Rate = (carried ? 18 : 6) * scale;
        // Now and then a bigger twinkle, so it catches the eye from across the farm.
        glint[t] -= dt;
        if (glint[t] <= 0) {
          glint[t] = 0.9 + math.random() * 0.9;
          fx.shine.Emit(carried ? 3 : 2);
        }
      }
      // A carried egg rides small just over its carrier's head, here on every screen, rather than
      // as the server's full-size egg floating a step behind (playtest #191).
      if (part) carryEgg(part, t, status === 'carried');
      // A golden column over each egg wherever it is, tinted for its team when carried.
      placeBeacon(eggBeacons[t], part?.Position, status === 'carried' ? matchColor(t, mySide()).Lerp(FX.gold, 0.5) : FX.gold, math.sin(clock * 3));
    }

    // ---- hill
    const ring = Workspace.FindFirstChild('HillRing') as BasePart | undefined;
    if (ring && ring !== hillPart) dressHill(ring);
    const top = new Vector3(num('hillX'), num('hillY'), num('hillZ'));
    if (ring && hillPart) {
      // A slow breathing glow, quicker when someone holds it.
      const held = num('hillHolder', -1) >= 0;
      breathe += dt * (held ? 4 : 2);
      ring.Transparency = math.clamp(hillBase + math.sin(breathe) * 0.15, 0, 0.95);
      if (strawBox && hillStraw) {
        strawBox.CFrame = new CFrame(top);
        const wind = Workspace.GlobalWind;
        hillStraw.Acceleration = new Vector3(wind.X * 0.4, -1.5, wind.Z * 0.4);
        hillStraw.Rate = (held ? 24 : 12) * scale;
      }
      ringTimer -= dt;
      if (ringTimer <= 0) {
        ringTimer = held ? 0.9 : 1.6;
        const h = num('hillHolder', -1);
        hillRing(top.sub(new Vector3(0, 13, 0)), h >= 0 ? matchColor(h, mySide()) : h === -1 ? FX.butter : FX.cream);
      }
    } else if (hillStraw) hillStraw.Rate = 0;
    {
      const h = num('hillHolder', -1);
      placeBeacon(hillBeacon, ring && hillPart ? top : undefined, h >= 0 ? matchColor(h, mySide()) : FX.butter, math.sin(clock * 2));
    }
    // ---- twister
    const zrSent = state.GetAttribute('zoneR');
    if (typeIs(zrSent, 'number')) {
      // The server sends the zone a few times a second; glide the wall between updates.
      const k = 1 - math.exp(-dt * 6);
      if (!wall.on) {
        wall.x = num('zoneX');
        wall.z = num('zoneZ');
        wall.r = zrSent;
        wall.on = true;
      }
      wall.x += (num('zoneX') - wall.x) * k;
      wall.z += (num('zoneZ') - wall.z) * k;
      wall.r += (zrSent - wall.r) * k;
      const zr = wall.r;
      const zx = wall.x;
      const zz = wall.z;
      placeWall(zx, zz, zr, clock);
      const want = budget(FUNNEL, 8);
      while (funnels.size() < want) funnels.push(funnel());
      for (let i = 0; i < funnels.size(); i++) {
        const f = funnels[i];
        const on = i < want;
        // Spin the funnels slowly round the wall so the dust swirls.
        const a = (i / want) * math.pi * 2 + clock * 0.15;
        const x = zx + math.cos(a) * zr;
        const z = zz + math.sin(a) * zr;
        if (f.checked < 0 || clock - f.checked > 0.5) {
          f.target = groundAt(x, z);
          if (f.checked < 0) f.ground = f.target;
          f.checked = clock + math.random() * 0.2;
        }
        f.ground += (f.target - f.ground) * (1 - math.exp(-dt * 3));
        // Aim the jets (an attachment emits along its own up) up and along the wall, so they curl round it.
        const tangent = new Vector3(-math.sin(a), 0, math.cos(a));
        const up = new Vector3(0, 1, 0).mul(0.8).add(tangent.mul(0.6)).Unit;
        f.at.WorldCFrame = CFrame.fromMatrix(new Vector3(x, f.ground + 2, z), new Vector3(math.cos(a), 0, math.sin(a)), up);
        // Each funnel puffs in its own rhythm, so the wall churns rather than streams.
        const puff = math.clamp(1 + math.noise(clock * 0.6, f.seed) * 1.6, 0.25, 1.8);
        f.dust.Rate = on ? 5 * scale * puff : 0;
        f.debris.Rate = on ? 5 * scale * puff : 0;
      }

      // Dizzy swirls for anyone outside.
      const seen = new Set<Model>();
      for (const pl of everyone()) {
        const c = pl.Character;
        const root = c?.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
        if (!c || !root) continue;
        const d = new Vector2(root.Position.X - zx, root.Position.Z - zz).Magnitude;
        if (d <= zr) continue;
        seen.add(c);
        let stars = dizzy.get(c);
        if (!stars) {
          stars = swirl();
          dizzy.set(c, stars);
        }
        const top = root.Position.add(new Vector3(0, root.Size.Y * 0.5 + 2.6, 0));
        for (let j = 0; j < stars.size(); j++) {
          const s = stars[j];
          const a = clock * 5 + (j / 3) * math.pi * 2;
          s.CFrame = new CFrame(top.add(new Vector3(math.cos(a) * 1.3, math.sin(clock * 7 + j) * 0.2, math.sin(a) * 1.3)));
          // Your own swirl would sit in front of your eyes in first person.
          s.LocalTransparencyModifier = pl === player ? 1 : 0;
        }
      }
      for (const [c, stars] of dizzy)
        if (!seen.has(c)) {
          for (const s of stars) s.Destroy();
          dizzy.delete(c);
        }
    } else {
      if (wall.on) clearWall();
      for (const f of funnels) {
        f.dust.Rate = 0;
        f.debris.Rate = 0;
      }
      for (const [c, stars] of dizzy) {
        for (const s of stars) s.Destroy();
        dizzy.delete(c);
      }
    }
  });
}
