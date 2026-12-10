import { Players, RunService, Workspace } from '@rbxts/services';
import { matchState } from 'shared/net';
import { budget, fxScale } from './fxbudget';
import { FX } from './fxstyle';
import { scareCritters } from './propfx';
import { currentLook, currentWeather } from './sky';
import { Pool, TEX, emitter, fade, grow, kit } from './weaponfx';

/**
 * Weather and ambient life round the camera (plan 4.19, 4.20):
 * - rain streaks in drizzle and storms, little splashes where it lands, and blown straw and
 *   leaves in a storm; it stops under a roof,
 * - butterflies by day, fireflies at dusk and night,
 * - small flocks of birds pecking about that burst into the air at a bang or a shot nearby.
 * All local to this player and scaled by fxScale().
 */
const state = matchState();
const camera = () => Workspace.CurrentCamera;

const groundParams = new RaycastParams();
groundParams.FilterType = Enum.RaycastFilterType.Include;
groundParams.FilterDescendantsInstances = [Workspace.Terrain];

function ground(x: number, z: number, from = 600): RaycastResult | undefined {
  return Workspace.Raycast(new Vector3(x, from, z), new Vector3(0, -1200, 0), groundParams);
}

function looseParts(): RaycastParams {
  const p = new RaycastParams();
  p.FilterType = Enum.RaycastFilterType.Exclude;
  const skip: Instance[] = [];
  const c = Players.LocalPlayer.Character;
  if (c) skip.push(c);
  const cam = camera();
  if (cam) skip.push(cam);
  p.FilterDescendantsInstances = skip;
  return p;
}

function bit(size: Vector3, color: Color3, material: Enum.Material = Enum.Material.SmoothPlastic): Part {
  const p = new Instance('Part');
  p.Size = size;
  p.Color = color;
  p.Material = material;
  p.Anchored = true;
  p.CanCollide = false;
  p.CanQuery = false;
  p.CanTouch = false;
  p.CastShadow = false;
  p.Parent = Workspace;
  return p;
}

// ---------------------------------------------------------------- birds

interface Bird {
  body: Part;
  wings: [Part, Part];
  home: Vector3;
  pos: Vector3;
  vel: Vector3;
  flying: boolean;
  t: number;
  peck: number;
}
interface Flock {
  birds: Bird[];
  center: Vector3;
  gone: number;
}
const flocks: Flock[] = [];

function makeBird(at: Vector3): Bird {
  const dark = Color3.fromRGB(60 + math.random(0, 30), 55, 50 + math.random(0, 20));
  const body = bit(new Vector3(0.5, 0.45, 0.9), dark);
  const wings: [Part, Part] = [bit(new Vector3(0.9, 0.08, 0.5), dark), bit(new Vector3(0.9, 0.08, 0.5), dark)];
  return { body, wings, home: at, pos: at, vel: Vector3.zero, flying: false, t: math.random() * 5, peck: math.random() * 2 };
}

/** Scare any birds within `radius` of a bang or shot. */
export function startle(at: Vector3, radius: number): void {
  scareCritters(at, radius);
  for (const f of flocks) {
    if (f.gone > 0 || f.center.sub(at).Magnitude > radius + 10) continue;
    for (const b of f.birds) {
      if (b.flying) continue;
      b.flying = true;
      const away = b.pos.sub(at);
      const flat = new Vector3(away.X, 0, away.Z);
      const dir = flat.Magnitude > 0.1 ? flat.Unit : new Vector3(math.random() - 0.5, 0, math.random() - 0.5).Unit;
      b.vel = dir.mul(28 + math.random() * 14).add(new Vector3(0, 24 + math.random() * 10, 0));
    }
    f.gone = 6;
  }
}

function placeFlock(near: Vector3): Flock | undefined {
  const a = math.random() * math.pi * 2;
  const d = 50 + math.random() * 70;
  const x = near.X + math.cos(a) * d;
  const z = near.Z + math.sin(a) * d;
  const hit = ground(x, z);
  if (!hit || hit.Material === Enum.Material.Water) return undefined;
  const birds: Bird[] = [];
  const n = math.random(3, 6);
  for (let i = 0; i < n; i++) {
    const g = ground(x + math.random(-5, 5), z + math.random(-5, 5));
    if (g) birds.push(makeBird(g.Position.add(new Vector3(0, 0.25, 0))));
  }
  return { birds, center: hit.Position, gone: 0 };
}

function stepBirds(dt: number, cam: Vector3, clock: number): void {
  const want = budget(4, 1);
  for (let i = flocks.size() - 1; i >= 0; i--) {
    const f = flocks[i];
    const far = f.center.sub(cam).Magnitude > 220;
    if (f.gone > 0) f.gone -= dt;
    if ((f.gone < 0 && f.gone > -1) || (far && f.gone <= 0) || i >= want) {
      for (const b of f.birds) {
        b.body.Destroy();
        for (const w of b.wings) w.Destroy();
      }
      flocks.remove(i);
      continue;
    }
    for (const b of f.birds) {
      b.t += dt;
      let cf: CFrame;
      let flap: number;
      if (b.flying) {
        b.vel = b.vel.add(new Vector3(0, 6 * dt, 0));
        b.pos = b.pos.add(b.vel.mul(dt));
        cf = CFrame.lookAt(b.pos, b.pos.add(b.vel));
        flap = math.sin(b.t * 28) * 0.9;
      } else {
        // Hop about and peck.
        b.peck -= dt;
        if (b.peck < 0) b.peck = 0.6 + math.random() * 2;
        const bob = b.peck < 0.25 ? math.sin((b.peck / 0.25) * math.pi) * 0.3 : 0;
        const yaw = math.noise(b.home.X, clock * 0.3) * math.pi * 2;
        cf = new CFrame(b.home).mul(CFrame.Angles(0, yaw, 0)).mul(CFrame.Angles(-bob * 1.5, 0, 0));
        b.pos = b.home;
        flap = 0.15;
      }
      b.body.CFrame = cf;
      b.wings[0].CFrame = cf.mul(new CFrame(-0.6, 0.1, 0)).mul(CFrame.Angles(0, 0, flap));
      b.wings[1].CFrame = cf.mul(new CFrame(0.6, 0.1, 0)).mul(CFrame.Angles(0, 0, -flap));
    }
  }
  // New flocks once the old ones have flown off, a few seconds later.
  if (flocks.size() < want && math.random() < dt * 0.5) {
    const f = placeFlock(cam);
    if (f) flocks.push(f);
  }
}

// ---------------------------------------------------------------- butterflies

interface Fly {
  wings: [Part, Part];
  pos: Vector3;
  seed: number;
}
const flies: Fly[] = [];
const PASTELS = [
  Color3.fromRGB(255, 240, 120),
  Color3.fromRGB(255, 170, 200),
  Color3.fromRGB(170, 210, 255),
  Color3.fromRGB(255, 255, 250),
  Color3.fromRGB(255, 180, 90),
];

function stepButterflies(dt: number, cam: Vector3, clock: number, on: boolean): void {
  const want = on ? budget(8, 2) : 0;
  while (flies.size() > want) {
    const f = flies.pop()!;
    for (const w of f.wings) w.Destroy();
  }
  for (let i = flies.size() - 1; i >= 0; i--) {
    const f = flies[i];
    // Wander on a noise field, staying near the ground.
    const nx = math.noise(f.seed, clock * 0.25);
    const nz = math.noise(f.seed + 50, clock * 0.25);
    f.pos = f.pos.add(new Vector3(nx, 0, nz).mul(dt * 14));
    if (f.pos.sub(cam).Magnitude > 90) {
      for (const w of f.wings) w.Destroy();
      flies.remove(i);
      continue;
    }
    const g = ground(f.pos.X, f.pos.Z, f.pos.Y + 40);
    const y = (g ? g.Position.Y : f.pos.Y) + 2.5 + math.noise(f.seed, clock) * 1.5;
    f.pos = new Vector3(f.pos.X, y, f.pos.Z);
    const flap = math.abs(math.sin(clock * 16 + f.seed)) * 1.3;
    const cf = CFrame.lookAt(f.pos, f.pos.add(new Vector3(nx, 0, nz).add(new Vector3(0.001, 0, 0))));
    f.wings[0].CFrame = cf.mul(CFrame.Angles(0, 0, flap)).mul(new CFrame(-0.25, 0, 0));
    f.wings[1].CFrame = cf.mul(CFrame.Angles(0, 0, -flap)).mul(new CFrame(0.25, 0, 0));
  }
  if (flies.size() < want) {
    const a = math.random() * math.pi * 2;
    const d = 15 + math.random() * 50;
    const x = cam.X + math.cos(a) * d;
    const z = cam.Z + math.sin(a) * d;
    const g = ground(x, z);
    if (g && g.Material !== Enum.Material.Water) {
      const c = PASTELS[math.random(0, PASTELS.size() - 1)];
      flies.push({
        wings: [bit(new Vector3(0.5, 0.05, 0.4), c, Enum.Material.Neon), bit(new Vector3(0.5, 0.05, 0.4), c, Enum.Material.Neon)],
        pos: g.Position.add(new Vector3(0, 2.5, 0)),
        seed: math.random() * 1000,
      });
    }
  }
}

// ---------------------------------------------------------------- start

export function startWorldFx(): void {
  // A box that follows the camera, high up, raining down through it.
  const sky = bit(new Vector3(90, 1, 90), new Color3(), Enum.Material.SmoothPlastic);
  sky.Transparency = 1;
  sky.Name = 'CluckstormSky';
  const rain = emitter(sky, {
    texture: TEX.square, color: FX.rain, size: 0.22, transparency: 0.25, lifetime: [0.6, 0.8], speed: [95, 110], light: 0.3, rot: [0, 0],
  });
  rain.EmissionDirection = Enum.NormalId.Bottom;
  rain.Orientation = Enum.ParticleOrientation.VelocityParallel;
  rain.Squash = new NumberSequence(-2.5);
  const debris = emitter(sky, {
    texture: TEX.square, color: new ColorSequence(FX.straw, FX.leaf), size: grow(0.5, 0.35), transparency: fade(0, 1),
    lifetime: [3, 4], speed: [15, 30], spread: 40, spin: [-400, 400], accel: new Vector3(0, -8, 0),
  });
  debris.EmissionDirection = Enum.NormalId.Bottom;
  // Snow in the winter farm: soft flakes drifting down and sideways.
  const snow = emitter(sky, {
    texture: TEX.glint, color: new Color3(1, 1, 1), size: grow(0.35, 0.25), transparency: 0.15, lifetime: [4, 6],
    speed: [8, 14], spread: 25, spin: [-60, 60], drag: 0.3,
  });
  snow.EmissionDirection = Enum.NormalId.Bottom;

  // Fireflies in a low box over the ground near the camera.
  const meadow = bit(new Vector3(90, 8, 90), new Color3(), Enum.Material.SmoothPlastic);
  meadow.Transparency = 1;
  meadow.Name = 'CluckstormMeadow';
  const fireflies = emitter(meadow, {
    texture: TEX.glint, color: FX.firefly, size: new NumberSequence([
      new NumberSequenceKeypoint(0, 0), new NumberSequenceKeypoint(0.2, 0.7), new NumberSequenceKeypoint(0.5, 0.2),
      new NumberSequenceKeypoint(0.8, 0.7), new NumberSequenceKeypoint(1, 0),
    ]), transparency: 0.1, lifetime: [4, 7], speed: [0.5, 2], spread: 180, light: 1, drag: 0.5,
  });
  fireflies.Shape = Enum.ParticleEmitterShape.Box;
  fireflies.ShapeStyle = Enum.ParticleEmitterShapeStyle.Volume;

  const splash = new Pool(
    (at) =>
      kit(at, [
        [{ texture: TEX.ring, color: FX.rain, size: grow(0.2, 1.4), transparency: fade(0.3, 1), lifetime: [0.25, 0.3], direction: Enum.NormalId.Top }, 1],
        [{ texture: TEX.square, color: FX.rain, size: 0.12, transparency: fade(0.2, 1), lifetime: [0.2, 0.35], speed: [4, 8], spread: 50, accel: new Vector3(0, -60, 0) }, 3],
      ]),
    12,
  );

  let clock = 0;
  let coverCheck = 0;
  let covered = false;
  RunService.RenderStepped.Connect((dt) => {
    clock += dt;
    const cam = camera();
    if (!cam) return;
    const pos = cam.CFrame.Position;
    const scale = fxScale();
    const weather = currentWeather();
    const look = currentLook();
    const winter = state.GetAttribute('biome') === 'winter';
    // In winter the rain falls as snow (and light snow drifts from grey skies). Rain builds up
    // and dies away as the weather turns.
    const wet = !winter && look.wet > 0.05;
    const snowing = winter && (weather === 'drizzle' || weather === 'storm' || weather === 'overcast');

    // Under a roof? Then no rain or blown straw.
    coverCheck -= dt;
    if (coverCheck <= 0) {
      coverCheck = 0.3;
      covered = Workspace.Raycast(pos, new Vector3(0, 80, 0), looseParts()) !== undefined;
    }
    const wind = Workspace.GlobalWind;
    sky.CFrame = new CFrame(pos.add(new Vector3(0, 32, 0)).sub(new Vector3(wind.X, 0, wind.Z).mul(0.6)));
    const raining = wet && !covered;
    rain.Rate = raining ? 900 * look.wet ** 1.6 * scale : 0;
    rain.Acceleration = new Vector3(wind.X * 2, 0, wind.Z * 2);
    debris.Rate = raining && look.wet > 0.85 ? 25 * scale : 0;
    snow.Rate = snowing && !covered ? (weather === 'storm' ? 260 : weather === 'drizzle' ? 140 : 50) * scale : 0;
    snow.Acceleration = new Vector3(wind.X * 0.8, -2, wind.Z * 0.8);
    debris.Acceleration = new Vector3(wind.X * 2.5, -8, wind.Z * 2.5);

    // Splashes on the ground round you.
    if (raining && scale >= 0.5) {
      const n = math.random() < (weather === 'storm' ? 1 : 0.5) ? 2 : 0;
      for (let i = 0; i < n; i++) {
        const x = pos.X + math.random(-35, 35);
        const z = pos.Z + math.random(-35, 35);
        const hit = Workspace.Raycast(new Vector3(x, pos.Y + 40, z), new Vector3(0, -120, 0), looseParts());
        if (hit) splash.fire(CFrame.lookAt(hit.Position, hit.Position.add(hit.Normal)).mul(CFrame.Angles(-math.pi / 2, 0, 0)), 1);
      }
    }

    // Time of day: fireflies after dusk, butterflies by day in fair weather.
    const night = look.night;
    const g = ground(pos.X, pos.Z, pos.Y + 20);
    meadow.CFrame = new CFrame(new Vector3(pos.X, (g ? g.Position.Y : pos.Y - 5) + 4, pos.Z));
    fireflies.Rate = night && weather !== 'storm' && !winter ? 10 * scale : 0;
    stepButterflies(dt, pos, clock, !night && !wet && !winter && scale >= 0.5);
    stepBirds(dt, pos, clock);
  });
}
