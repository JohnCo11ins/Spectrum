import { CollectionService, Lighting, Players, RunService, Workspace } from '@rbxts/services';
import type { Weather } from 'shared/mapgen';
import { type Look, type RGB, WEATHER_LOOKS, resolveLook } from 'shared/looks';
import { matchState } from 'shared/net';
import { qualityLevel } from './fxbudget';

/**
 * Lights this player's view (phase 7) from the round's sky clock and weather (MatchState
 * attributes from server/world/lighting.ts) and the presets in shared/looks.ts:
 * - time flows through the round and weather turns over about 50 seconds (7.13, 7.14),
 * - a procedural sky that colours itself through dawn, golden hour, dusk and night (7.03, 7.05),
 * - morning mist that lifts over the first couple of minutes (7.11),
 * - lightning in storms that lights the whole farm (7.09),
 * - wet, darker ground and puddles in rain (7.10),
 * - no depth of field in play, only in the kill cam (7.07),
 * - eyes that adjust going into a dark barn and back out (7.18),
 * - enemy outlines and objective beacons that lift as it gets darker (7.15, 7.16),
 * - fewer shadows, clouds and glows on low graphics settings (7.20).
 * Everything here is local to this client.
 */
const state = matchState();
const OURS = 'Cluckstorm';
/** Seconds weather takes to turn from one kind to the next. */
const TURN_SECONDS = 50;

const color = (c: RGB) => Color3.fromRGB(c[0], c[1], c[2]);
const num = (k: string, d: number) => {
  const v = state.GetAttribute(k);
  return typeIs(v, 'number') ? v : d;
};
const weatherAttr = (k: string): Weather => {
  const v = state.GetAttribute(k);
  return typeIs(v, 'string') && WEATHER_LOOKS[v as Weather] !== undefined ? (v as Weather) : 'clear';
};

function own<T extends keyof CreatableInstances>(className: T, name: string, parent: Instance = Lighting): CreatableInstances[T] {
  const inst = new Instance(className);
  inst.Name = name;
  inst.SetAttribute(OURS, true);
  inst.Parent = parent;
  return inst;
}

let paused = false;
let cinematic = false;
let look: Look = resolveLook(13, 'clear', 'clear', 1);
let weatherNow: Weather = 'clear';

/** The look this client is showing now (night, wetness, gloom...). */
export function currentLook(): Look {
  return look;
}

/** The weather the sky is turning towards. */
export function currentWeather(): Weather {
  return weatherNow;
}

/** Stop lighting the scene (the animal picker lights its own stage while open). */
export function pauseSky(on: boolean): void {
  paused = on;
}

/** Soft focus for the kill cam and menus; off during play so distant enemies stay sharp. */
export function setCinematic(on: boolean): void {
  cinematic = on;
}

// ---------------------------------------------------------------- lightning (7.09)

const boltParts: Part[] = [];
function bolt(from: Vector3, to: Vector3): void {
  const steps = 9;
  let prev = from;
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const jitter = i === steps ? Vector3.zero : new Vector3(math.random(-18, 18), 0, math.random(-18, 18));
    const point = from.Lerp(to, t).add(jitter);
    const p = new Instance('Part');
    p.Anchored = true;
    p.CanCollide = false;
    p.CanQuery = false;
    p.CanTouch = false;
    p.CastShadow = false;
    p.Material = Enum.Material.Neon;
    p.Color = Color3.fromRGB(225, 232, 255);
    const len = point.sub(prev).Magnitude;
    p.Size = new Vector3(1.4, 1.4, len);
    p.CFrame = CFrame.lookAt(prev.Lerp(point, 0.5), point);
    p.Parent = Workspace;
    boltParts.push(p);
    prev = point;
  }
  task.delay(0.18, () => {
    for (const p of boltParts) p.Destroy();
    boltParts.clear();
  });
}

// ---------------------------------------------------------------- puddles (7.10)

const settled = new WeakSet<BasePart>();
const groundOnly = new RaycastParams();
groundOnly.FilterType = Enum.RaycastFilterType.Include;
groundOnly.FilterDescendantsInstances = [Workspace.Terrain];
/** Fade a puddle in with the rain, first settling it onto the ground actually there. */
function showPuddle(p: BasePart): void {
  p.Transparency = 1 - look.wet * 0.7;
  if (look.wet <= 0 || settled.has(p)) return;
  const hit = Workspace.Raycast(p.Position.add(new Vector3(0, 12, 0)), new Vector3(0, -30, 0), groundOnly);
  if (!hit) return;
  settled.add(p);
  p.CFrame = p.CFrame.Rotation.add(hit.Position.add(new Vector3(0, 0.06, 0)));
}

// ---------------------------------------------------------------- start

export function startSky(): void {
  // Ours only: a Sky, Atmosphere or post effect saved in the place would fight these.
  const foreign = (c: Instance) =>
    c.GetAttribute(OURS) !== true && (c.IsA('Sky') || c.IsA('Atmosphere') || c.IsA('PostEffect'));
  for (const c of Lighting.GetChildren()) if (foreign(c)) c.Destroy();
  Lighting.ChildAdded.Connect((c) => {
    if (foreign(c)) task.defer(() => c.Destroy());
  });

  const sky = own('Sky', 'CluckSky');
  // No skybox pictures: with an Atmosphere, Roblox paints the sky itself from the sun's height,
  // so dawn, golden hour, dusk and night each get their own sky.
  for (const k of ['SkyboxBk', 'SkyboxDn', 'SkyboxFt', 'SkyboxLf', 'SkyboxRt', 'SkyboxUp'] as const) sky[k] = '';
  sky.StarCount = 3000;
  sky.MoonAngularSize = 10;
  sky.CelestialBodiesShown = true;
  const atmo = own('Atmosphere', 'CluckAtmosphere');
  atmo.Offset = 0.2;
  const bloom = own('BloomEffect', 'CluckBloom');
  bloom.Size = 18;
  bloom.Threshold = 2.2;
  const rays = own('SunRaysEffect', 'CluckSunRays');
  rays.Spread = 0.5;
  const grade = own('ColorCorrectionEffect', 'CluckGrade');
  const flash = own('ColorCorrectionEffect', 'CluckFlash');
  const dof = own('DepthOfFieldEffect', 'CluckFocus');
  dof.FocusDistance = 14;
  dof.InFocusRadius = 12;
  dof.FarIntensity = 0.35;
  dof.NearIntensity = 0;
  dof.Enabled = false;
  const clouds = (Workspace.Terrain.FindFirstChildOfClass('Clouds') as Clouds | undefined) ?? own('Clouds', 'CluckClouds', Workspace.Terrain);
  Lighting.GeographicLatitude = 35;
  Lighting.ShadowSoftness = 0.15;

  // Wet ground: the terrain's colours as the server set them this round, darkened in rain.
  const WET = [Enum.Material.Grass, Enum.Material.LeafyGrass, Enum.Material.Ground, Enum.Material.Mud, Enum.Material.Sand, Enum.Material.Rock];
  let dryColors = new Map<Enum.Material, Color3>();
  let shownWet = -1;
  const captureDry = () => {
    dryColors = new Map();
    for (const m of WET) dryColors.set(m, Workspace.Terrain.GetMaterialColor(m));
    shownWet = -1;
  };
  captureDry();
  state.GetAttributeChangedSignal('seed').Connect(() => task.delay(2, captureDry));

  let exposure = 0;
  let indoorCheck = 0;
  let indoor = false;
  let flashLevel = 0;
  let nextBolt = 8;
  let slow = 0;
  const farmRay = new RaycastParams();
  farmRay.FilterType = Enum.RaycastFilterType.Include;

  RunService.RenderStepped.Connect((dt) => {
    if (paused) return;
    const now = Workspace.GetServerTimeNow();
    const clock0 = num('clock', 13);
    const clockAt = num('clockAt', now);
    const clock = clock0 + num('clockRate', 0) * math.max(0, now - clockAt);
    const from = weatherAttr('weatherFrom');
    weatherNow = weatherAttr('weather');
    const blend = from === weatherNow ? 1 : math.clamp((now - num('weatherAt', 0)) / TURN_SECONDS, 0, 1);
    // Mist in early-morning rounds, lifting over the first two minutes or so.
    const fog = clock0 < 8.5 ? 1 - math.clamp((now - clockAt - 20) / 130, 0, 1) : 0;
    const winter = state.GetAttribute('biome') === 'winter';
    look = resolveLook(clock, from, weatherNow, blend * blend * (3 - 2 * blend), fog, winter);
    const q = qualityLevel();

    // Lightning: a flash that lights the farm, a flicker, and a bolt off in the distance.
    const storminess = (look.wind - 16) / 12;
    if (storminess > 0.5) {
      nextBolt -= dt;
      if (nextBolt <= 0) {
        nextBolt = math.random(7, 18);
        flashLevel = 1;
        task.delay(0.12, () => (flashLevel = math.max(flashLevel, 0.7)));
        const cam = Workspace.CurrentCamera;
        if (cam) {
          const a = math.random() * math.pi * 2;
          const d = math.random(250, 600);
          const p = cam.CFrame.Position;
          const ground = new Vector3(p.X + math.cos(a) * d, p.Y - 30, p.Z + math.sin(a) * d);
          bolt(ground.add(new Vector3(math.random(-60, 60), 420, math.random(-60, 60))), ground);
        }
      }
    }
    flashLevel = math.max(0, flashLevel - dt * 6);
    flash.Brightness = flashLevel * 0.35;
    flash.TintColor = new Color3(1, 1, 1).Lerp(Color3.fromRGB(215, 225, 255), flashLevel);

    // Eyes adjusting: brighter inside a barn, back to normal outside (7.18).
    indoorCheck -= dt;
    const cam = Workspace.CurrentCamera;
    if (indoorCheck <= 0 && cam) {
      indoorCheck = 0.25;
      const farm = Workspace.FindFirstChild('Farm');
      indoor = false;
      if (farm) {
        farmRay.FilterDescendantsInstances = [farm];
        const p = cam.CFrame.Position;
        const up = Workspace.Raycast(p, new Vector3(0, 40, 0), farmRay);
        // Under a roof with walls close on at least two sides counts as inside.
        if (up) {
          let walls = 0;
          for (const d of [new Vector3(25, 0, 0), new Vector3(-25, 0, 0), new Vector3(0, 0, 25), new Vector3(0, 0, -25)])
            if (Workspace.Raycast(p, d, farmRay)) walls++;
          indoor = walls >= 2;
        }
      }
    }
    const want = look.exposure + (indoor ? (look.night ? 0.15 : 0.4) : 0);
    exposure += (want - exposure) * math.min(1, dt * 1.5);

    Lighting.ClockTime = clock % 24;
    Lighting.Brightness = look.brightness + flashLevel * 2.5;
    Lighting.Ambient = color(look.ambient);
    Lighting.OutdoorAmbient = color(look.outdoor);
    Lighting.ExposureCompensation = exposure;
    Lighting.EnvironmentSpecularScale = 1 + look.wet * 0.5;
    Lighting.GlobalShadows = q >= 3;
    sky.SunAngularSize = look.sunSize;
    atmo.Density = look.density;
    atmo.Haze = look.haze;
    atmo.Glare = look.glare;
    atmo.Color = color(look.atmosphere);
    atmo.Decay = color(look.decay);
    clouds.Enabled = q >= 3;
    clouds.Cover = look.cover;
    clouds.Density = look.cloudDensity * (q < 6 ? 0.7 : 1);
    clouds.Color = color(look.cloud);
    bloom.Enabled = q >= 4;
    bloom.Intensity = look.night ? 0.5 : 0.35;
    rays.Enabled = q >= 4;
    rays.Intensity = look.rays;
    grade.Saturation = look.saturation - look.wet * 0.05;
    grade.Contrast = look.contrast;
    grade.Brightness = 0.01 - look.wet * 0.03;
    grade.TintColor = color(look.tint);
    dof.Enabled = cinematic;
    Workspace.GlobalWind = new Vector3(look.wind, 0, look.wind * 0.4);

    // The slower things, a few times a second.
    slow -= dt;
    if (slow > 0) return;
    slow = 0.25;
    if (math.abs(look.wet - shownWet) > 0.02) {
      shownWet = look.wet;
      for (const [m, c] of dryColors) Workspace.Terrain.SetMaterialColor(m, c.Lerp(new Color3(0, 0, 0), look.wet * 0.3));
      for (const p of CollectionService.GetTagged('Puddle')) if (p.IsA('BasePart')) showPuddle(p);
    }
    // Readability: enemy outlines and every animal's back light lift as it gets dark (7.15).
    for (const pl of Players.GetPlayers()) {
      const c = pl.Character;
      if (!c) continue;
      const h = c.FindFirstChildWhichIsA('Highlight', true);
      if (h) h.OutlineTransparency = 0.7 - look.gloom * 0.4;
      const rim = c.FindFirstChild('RimLight', true)?.FindFirstChildWhichIsA('PointLight');
      if (rim) rim.Brightness = 0.6 + look.gloom * 0.9;
    }
  });
  CollectionService.GetInstanceAddedSignal('Puddle').Connect((p) => {
    if (p.IsA('BasePart')) showPuddle(p);
  });
}
