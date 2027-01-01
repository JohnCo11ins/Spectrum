import { MOODS, type CityMood } from 'shared/citylife';
import { CollectionService, Lighting, Players, RunService, Workspace } from '@rbxts/services';
import type { Weather } from 'shared/mapgen';
import { type Look, NIGHT_CONTRAST, type RGB, WEATHER_LOOKS, airDensity, airHaze, resolveLook, timeAt, weatherBlend } from 'shared/looks';
import { matchState } from 'shared/net';
import { qualityLevel, flashScale } from './fxbudget';
import { play, setRoom } from './sound';
import { scopeStatus } from './scopeState';
import { everyone } from 'shared/roster';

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
/** The moon, drawn large on purpose: moonlit nights are meant to look painted, not realistic. */
const MOON_SIZE = 26;
const MOONLIGHT = Color3.fromRGB(150, 190, 255);
/** How much of the moonlight's blue the zombie hill keeps. */
const HILL_BLUE = 0.3;
/** The hill's night mist (zombie plan 4.01): how thick, and its colour lit and in shadow.
 * The night air adds a strong blue of its own, so these are warm: together they read as grey-green
 * mist round the treeline under a dark sky (launch audit: a paler, cooler mist came out bright blue). */
const HILL_FOG_DENSITY = 0.47;
const HILL_FOG_HAZE = 2;
const HILL_FOG = Color3.fromRGB(150, 110, 80);
const HILL_FOG_DECAY = Color3.fromRGB(80, 62, 48);

/** `c` moved most of the way to a neutral grey as bright, by night: the blue cast goes, the light level stays. */
function lessBlue(c: Color3, night: number): Color3 {
  const grey = c.R * 0.3 + c.G * 0.59 + c.B * 0.11;
  const warm = new Color3(math.min(1, grey * 1.04), grey, grey * 0.94);
  return c.Lerp(warm, 0.65 * night);
}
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
/**
 * The sky drifts slowly, so it is redrawn SKY_HZ times a second rather than every frame, and every
 * frame only while something in it moves fast: lightning, a fade, your eyes adjusting to a barn, a
 * show (performance audit 4). `redo` asks for the very next frame.
 */
const SKY_HZ = 10;
let redo = true;
let look: Look = resolveLook(13, 'clear', 'clear', 1);
let weatherNow: Weather = 'clear';
let clockNow = 13;
let nightNow = 0;
let precipNow = 0;

/** The look this client is showing now (night, wetness, gloom...). */
export function currentLook(): Look {
  return look;
}

/** The weather the sky is turning towards. */
export function currentWeather(): Weather {
  return weatherNow;
}

/** The hour the sky is showing (0..24), eased across jumps between rounds. */
export function currentClock(): number {
  return clockNow;
}

/** How far into night it is, 0 (day) to 1 (night), easing over dusk and dawn rather than flipping. */
let gustNow = 1;
/** How hard the wind is gusting just now: about 1, from about 0.3 (a lull) to 1.7 (a gust). */
export function currentGust(): number {
  return gustNow;
}

export function currentNight(): number {
  return nightNow;
}

/**
 * How much is falling from the sky, 0..1: the weather's wetness before winter turns it to snow
 * (look.wet is kept at 0 in winter so the ground stays dry).
 */
export function currentPrecip(): number {
  return precipNow;
}

/** Stop lighting the scene (the animal picker lights its own stage while open). */
export function pauseSky(on: boolean): void {
  paused = on;
  redo = true;
}

/** The light for a show on the film set (client/showfarm.ts): its own hour, always fair, whatever the farm's sky is doing. */
export interface FilmLight {
  hour: number;
  /** How far off the stars stand, which is where it's sharp. */
  focus: number;
}
let film: FilmLight | undefined;
let light: ((dt: number) => void) | undefined;
export function filmSky(to: FilmLight | undefined): void {
  const cut = (to === undefined) !== (film === undefined);
  film = to;
  // The change of light lands in the same frame as the change of picture.
  if (cut) light?.(0);
}

/** Soft focus for the kill cam and menus; off during play so distant enemies stay sharp. */
export function setCinematic(on: boolean): void {
  cinematic = on;
  redo = true;
}

// ---------------------------------------------------------------- smooth looks

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const mixRGB = (a: RGB, b: RGB, t: number): RGB => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const mulRGB = (a: RGB, k: number): RGB => [math.min(255, a[0] * k), math.min(255, a[1] * k), math.min(255, a[2] * k)];
const tintRGB = (a: RGB, b: RGB): RGB => [(a[0] * b[0]) / 255, (a[1] * b[1]) / 255, (a[2] * b[2]) / 255];
const smooth01 = (x: number) => {
  const t = math.clamp(x, 0, 1);
  return t * t * (3 - 2 * t);
};

/**
 * 0 by day, 1 by night. resolveLook switches night on at 18.6 and off at 6.1 in one step, which
 * dropped the sky, clouds and moonlight by half in a single frame at dusk; this eases the same
 * switch over about 50 game minutes centred on those hours.
 */
function nightness(clock: number): number {
  const c = ((clock % 24) + 24) % 24;
  return math.max(smooth01((c - 18.2) / 0.8), 1 - smooth01((c - 5.7) / 0.8));
}

/**
 * resolveLook (shared/looks.ts) with its night switch eased by nightness(), and the golden-hour
 * sun-ray boost eased too. Matches resolveLook exactly in full day and full night.
 */
function smoothLook(clock: number, from: Weather, to: Weather, blend: number, fog: number, winter: boolean): Look {
  const time = timeAt(clock);
  const w = weatherBlend(from, to, math.clamp(blend, 0, 1));
  const nk = nightness(clock);
  const light = lerp(w.light, lerp(1, w.light, 0.4), nk);
  const brightness = time.sun * light;
  const sky = mixRGB(w.atmosphere, time.sky, time.skyMix);
  const dark = lerp(1, 0.55, nk);
  return {
    brightness,
    ambient: mulRGB(time.ambient, w.fill),
    outdoor: mulRGB(time.outdoor, w.fill),
    tint: tintRGB(time.tint, w.tint),
    saturation: time.saturation + w.saturation,
    contrast: w.contrast + NIGHT_CONTRAST * nk,
    exposure: time.exposure + (1 - light) * 0.25 - (winter ? 0.15 : 0),
    sunSize: time.sunSize,
    density: airDensity(w.density, fog),
    haze: airHaze(w.haze, fog),
    glare: w.glare * (1 - nk),
    atmosphere: mixRGB(mulRGB(sky, dark), [235, 238, 242], fog * 0.6),
    decay: mulRGB(w.decay, dark),
    cover: w.cover,
    cloudDensity: w.cloudDensity,
    cloud: mulRGB(w.cloud, lerp(1, 0.45, nk)),
    wind: w.wind,
    wet: winter ? 0 : w.wet,
    rays: w.rays * (1 + 0.6 * smooth01((time.sunSize - 14) / 2)) * (1 - nk),
    gloom: math.clamp((2.6 - brightness) / 1.8, 0, 1),
    night: nk >= 0.5,
  };
}

/** Cross-fade between two looks (for jumps: a new round's clock or weather arriving at once). */
function mixLook(a: Look, b: Look, t: number): Look {
  return {
    brightness: lerp(a.brightness, b.brightness, t),
    ambient: mixRGB(a.ambient, b.ambient, t),
    outdoor: mixRGB(a.outdoor, b.outdoor, t),
    tint: mixRGB(a.tint, b.tint, t),
    saturation: lerp(a.saturation, b.saturation, t),
    contrast: lerp(a.contrast, b.contrast, t),
    exposure: lerp(a.exposure, b.exposure, t),
    sunSize: lerp(a.sunSize, b.sunSize, t),
    density: lerp(a.density, b.density, t),
    haze: lerp(a.haze, b.haze, t),
    glare: lerp(a.glare, b.glare, t),
    atmosphere: mixRGB(a.atmosphere, b.atmosphere, t),
    decay: mixRGB(a.decay, b.decay, t),
    cover: lerp(a.cover, b.cover, t),
    cloudDensity: lerp(a.cloudDensity, b.cloudDensity, t),
    cloud: mixRGB(a.cloud, b.cloud, t),
    wind: lerp(a.wind, b.wind, t),
    wet: lerp(a.wet, b.wet, t),
    rays: lerp(a.rays, b.rays, t),
    gloom: lerp(a.gloom, b.gloom, t),
    night: t < 0.5 ? a.night : b.night,
  };
}

/** The signed shortest step from hour `a` to hour `b` round the clock. */
function hourStep(a: number, b: number): number {
  return ((((b - a) % 24) + 36) % 24) - 12;
}

// ---------------------------------------------------------------- lightning (7.09)

const BOLT_COLOR = Color3.fromRGB(225, 232, 255);
const boltPool: Part[] = [];
const boltLive: Part[] = [];

function boltPart(): Part {
  let p = boltPool.pop();
  if (!p) {
    p = new Instance('Part');
    p.Anchored = true;
    p.CanCollide = false;
    p.CanQuery = false;
    p.CanTouch = false;
    p.CastShadow = false;
    p.Material = Enum.Material.Neon;
    p.Color = BOLT_COLOR;
    p.Name = 'CluckBolt';
  }
  p.Transparency = 0;
  p.Parent = Workspace;
  boltLive.push(p);
  return p;
}

function clearBolt(): void {
  for (const p of boltLive) {
    p.Parent = undefined;
    boltPool.push(p);
  }
  boltLive.clear();
}

/** A jagged line from `from` to `to`: midpoints pushed sideways, less at each finer level. */
function jagged(from: Vector3, to: Vector3, levels: number, rough: number): Vector3[] {
  let pts = [from, to];
  let amp = from.sub(to).Magnitude * rough;
  for (let l = 0; l < levels; l++) {
    const finer: Vector3[] = [pts[0]];
    for (let i = 1; i < pts.size(); i++) {
      const a = pts[i - 1];
      const b = pts[i];
      const off = new Vector3((math.random() - 0.5) * 2 * amp, (math.random() - 0.5) * amp * 0.4, (math.random() - 0.5) * 2 * amp);
      finer.push(a.Lerp(b, 0.5).add(off), b);
    }
    pts = finer;
    amp *= 0.5;
  }
  return pts;
}

function strokeLine(pts: Vector3[], w0: number, w1: number): void {
  const n = pts.size() - 1;
  for (let i = 1; i <= n; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const w = lerp(w0, w1, i / n);
    const p = boltPart();
    // A touch longer than the gap so the joints don't show cracks.
    p.Size = new Vector3(w, w, a.sub(b).Magnitude + w * 0.6);
    p.CFrame = CFrame.lookAt(a.Lerp(b, 0.5), b);
  }
}

/** A forked bolt: a tapering trunk and one or two branches peeling off it. */
function bolt(from: Vector3, to: Vector3): void {
  clearBolt();
  const trunk = jagged(from, to, 4, 0.12);
  strokeLine(trunk, 2, 0.9);
  const branches = math.random(1, 2);
  for (let k = 0; k < branches; k++) {
    const i = math.random(3, math.floor(trunk.size() * 0.6));
    const start = trunk[i];
    const dropLeft = start.Y - to.Y;
    const out = new Vector3(math.random() - 0.5, 0, math.random() - 0.5).Unit.mul(dropLeft * (0.25 + math.random() * 0.25));
    const tip = start.add(out).sub(new Vector3(0, dropLeft * (0.35 + math.random() * 0.25), 0));
    strokeLine(jagged(start, tip, 3, 0.15), 0.9, 0.35);
  }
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

const DUSK = Color3.fromRGB(176, 182, 206);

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
  sky.MoonAngularSize = MOON_SIZE;
  sky.CelestialBodiesShown = true;
  const atmo = own('Atmosphere', 'CluckAtmosphere');
  atmo.Offset = 0.2;
  const bloom = own('BloomEffect', 'CluckBloom');
  bloom.Size = 18;
  bloom.Threshold = 2.2;
  const rays = own('SunRaysEffect', 'CluckSunRays');
  // A tighter spread: at 0.5 the rays bloomed over a quarter of the screen facing the sun (playtest #111).
  rays.Spread = 0.3;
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
  const WALLS = [new Vector3(25, 0, 0), new Vector3(-25, 0, 0), new Vector3(0, 0, 25), new Vector3(0, 0, -25)];
  const ROOF = new Vector3(0, 40, 0);
  const FLASH_TINT = Color3.fromRGB(215, 225, 255);
  const CLOUD_FLASH = Color3.fromRGB(235, 240, 255);
  const WHITE = new Color3(1, 1, 1);

  // Lightning: each strike is a few return strokes in quick succession (a flicker, not one blink).
  const strokes: [number, number][] = [];
  let strikeAge = 0;
  let boltShown = false;

  // Jumps (a new round's clock, or weather set outright) cross-fade over a few seconds instead
  // of snapping: the last look shown is kept and blended out.
  let shown: Look | undefined;
  let fadeFrom: Look | undefined;
  let fadeClock = 13;
  let fadeT = 1;
  let shownClock = 13;
  // What was published last frame, to spot a change.
  let lastClock0 = -1;
  let lastClockAt = -1;
  let lastFrom: Weather | undefined;
  let lastTo: Weather | undefined;
  let lastWeatherAt = -1;
  let lastWinter = false;
  const FADE_SECONDS = 3;
  /** How far the eyes still have to adjust, and whether the last sky drawn was through a scope. */
  let exposureLeft = 0;
  let scopedShown = false;

  const step = (dt: number) => {
    // A show lights its set even while the hero picker has the sky stopped.
    if (paused && !film) return;
    const now = Workspace.GetServerTimeNow();
    const clock0 = num('clock', 13);
    const clockAt = num('clockAt', now);
    const clock = clock0 + num('clockRate', 0) * math.max(0, now - clockAt);
    const from = weatherAttr('weatherFrom');
    weatherNow = weatherAttr('weather');
    const weatherAt = num('weatherAt', 0);
    const blend = from === weatherNow ? 1 : math.clamp((now - weatherAt) / TURN_SECONDS, 0, 1);
    const eased = blend * blend * (3 - 2 * blend);
    // Mist in early-morning rounds, lifting over the first two minutes or so.
    // (In the city the morning's mist stays as it is all match: see shared/citylife.ts.)
    const mood = state.GetAttribute('cityMood');
    const fog = typeIs(mood, 'string') ? MOODS[mood as CityMood].mist : clock0 < 8.5 ? 1 - math.clamp((now - clockAt - 20) / 130, 0, 1) : 0;
    const winter = state.GetAttribute('biome') === 'winter';
    const target = smoothLook(clock, from, weatherNow, eased, fog, winter);

    // Something published outright (not a turn that starts from where we are)? Fade to it.
    if (
      clock0 !== lastClock0 || clockAt !== lastClockAt || from !== lastFrom || weatherNow !== lastTo ||
      weatherAt !== lastWeatherAt || winter !== lastWinter
    ) {
      const jumped = shown !== undefined && (math.abs(hourStep(shownClock, clock)) > 0.2 || blend > 0.05);
      lastClock0 = clock0;
      lastClockAt = clockAt;
      lastFrom = from;
      lastTo = weatherNow;
      lastWeatherAt = weatherAt;
      lastWinter = winter;
      if (jumped) {
        fadeFrom = shown;
        fadeClock = shownClock;
        fadeT = 0;
      }
    }
    if (fadeT < 1 && fadeFrom) {
      fadeT = math.min(1, fadeT + dt / FADE_SECONDS);
      const k = smooth01(fadeT);
      look = mixLook(fadeFrom, target, k);
      shownClock = (fadeClock + hourStep(fadeClock, clock) * k + 24) % 24;
    } else {
      look = target;
      shownClock = ((clock % 24) + 24) % 24;
    }
    if (film) {
      // Cut straight to the show's light, and straight back after it.
      look = smoothLook(film.hour, 'clear', 'clear', 0, 0, winter);
      shownClock = film.hour;
      fadeT = 1;
      strokes.clear();
      flashLevel = 0;
    }
    shown = look;
    clockNow = shownClock;
    nightNow = nightness(shownClock);
    // Rain or snow, eased so a fade or a jump never pops the weather on or off.
    const wantPrecip = lerp(WEATHER_LOOKS[from].wet, WEATHER_LOOKS[weatherNow].wet, eased);
    precipNow = wantPrecip + (precipNow - wantPrecip) * math.exp(-dt / 1.2);
    const q = qualityLevel();

    // Lightning: a flash that lights the farm and the clouds from inside, flickering through a
    // few strokes, with a forked bolt off in the distance (some strikes stay inside the clouds).
    const storminess = (look.wind - 16) / 12;
    if (storminess > 0.5 && strokes.size() === 0) {
      nextBolt -= dt;
      if (nextBolt <= 0) {
        nextBolt = 6 + math.random() * 12;
        strikeAge = 0;
        const n = math.random(2, 4);
        let t = 0;
        for (let i = 0; i < n; i++) {
          strokes.push([t, i === 0 ? 1 : 0.45 + math.random() * 0.5]);
          t += 0.06 + math.random() * 0.12;
        }
        const cam = Workspace.CurrentCamera;
        boltShown = cam !== undefined && math.random() < 0.65;
        // Thunder follows the flash: sooner and sharper when the strike is near.
        const away = boltShown ? 0.5 + math.random() * 1.2 : 1.5 + math.random() * 2.5;
        task.delay(away, () => play('thunder', { vol: boltShown ? 1 : 0.65, pitch: boltShown ? 1 : 0.85 }));
        if (cam && boltShown) {
          // Near enough that the storm's haze doesn't swallow it.
          const a = math.random() * math.pi * 2;
          const d = 170 + math.random() * 220;
          const p = cam.CFrame.Position;
          const ground = new Vector3(p.X + math.cos(a) * d, p.Y - 30, p.Z + math.sin(a) * d);
          bolt(ground.add(new Vector3(math.random(-60, 60), 400, math.random(-60, 60))), ground);
        }
      }
    }
    if (strokes.size() > 0) {
      strikeAge += dt;
      while (strokes.size() > 0 && strokes[0][0] <= strikeAge) {
        flashLevel = math.max(flashLevel, strokes[0][1] * flashScale());
        strokes.remove(0);
      }
    }
    // Each stroke dies away fast (about a tenth of a second), the bolt with it.
    flashLevel *= math.exp(-dt * 14);
    if (flashLevel < 0.01) flashLevel = 0;
    if (boltLive.size() > 0) {
      if (flashLevel === 0 && strokes.size() === 0) clearBolt();
      else {
        const tr = 1 - math.clamp(flashLevel * 1.6, 0, 1);
        for (const p of boltLive) p.Transparency = tr;
      }
    }
    flash.Brightness = flashLevel * 0.35;
    flash.TintColor = WHITE.Lerp(FLASH_TINT, flashLevel);

    // Eyes adjusting: brighter inside a barn, back to normal outside (7.18).
    indoorCheck -= dt;
    const cam = Workspace.CurrentCamera;
    if (indoorCheck <= 0 && cam) {
      indoorCheck = 0.25;
      const farm = Workspace.FindFirstChild('Farm');
      indoor = false;
      let roomIn = 0;
      let roomSize = 20;
      if (farm) {
        farmRay.FilterDescendantsInstances = [farm];
        const p = cam.CFrame.Position;
        const up = Workspace.Raycast(p, ROOF, farmRay);
        // Under a roof with walls close on at least two sides counts as inside.
        // (The city's lid is no roof.)
        if (up && up.Instance.Name !== 'Lid') {
          let walls = 0;
          let round = 0;
          let wide = 0;
          for (const d of WALLS) {
            // Far walls still echo in a big barn, though only near ones make it dim.
            const w = Workspace.Raycast(p, d.mul(2), farmRay);
            if (!w) continue;
            if (w.Distance <= d.Magnitude) walls++;
            round++;
            wide += w.Distance;
          }
          indoor = walls >= 2;
          // The echo comes in with each wall round you, so it fades at an open door (AAA audit 11.20).
          roomIn = math.clamp((round / WALLS.size() - 0.4) / 0.5, 0, 1);
          roomSize = round > 0 ? (wide / round) * 2 + up.Distance : 20;
        }
      }
      setRoom(roomIn, roomSize);
    }
    const want = look.exposure + (indoor ? lerp(0.2, 0.1, nightNow) : 0);
    exposure = want + (exposure - want) * math.exp(-dt * 1.5);
    exposureLeft = exposure - want;

    Lighting.ClockTime = shownClock;
    // Moonlight itself silver-blue, so lit grass and roofs shine cool against the dark.
    // On Last Chopper Out's hill the moonlight is kept nearer white, so the fence, the chopper,
    // the Rotters and your own hero keep their colours under the floodlights (playtest: all blue).
    const hill = state.GetAttribute('mode') === 'zombie_survival';
    const blue = hill ? HILL_BLUE : 1;
    Lighting.ColorShift_Top = WHITE.Lerp(MOONLIGHT, nightNow * blue);
    Lighting.Brightness = look.brightness + flashLevel * 2.5;
    // New Yolk City on a rainy evening: between tall walls it gets dark at your feet long before the
    // sky does, so the streets are lifted until everyone in them stands out.
    const dusk = state.GetAttribute('cityMood') === 'evening';
    Lighting.Ambient = hill ? lessBlue(color(look.ambient), nightNow) : dusk ? color(look.ambient).Lerp(DUSK, 0.45) : color(look.ambient);
    Lighting.OutdoorAmbient = hill ? lessBlue(color(look.outdoor), nightNow) : dusk ? color(look.outdoor).Lerp(DUSK, 0.45) : color(look.outdoor);
    Lighting.ExposureCompensation = exposure;
    Lighting.EnvironmentSpecularScale = 1 + look.wet * 0.5;
    Lighting.GlobalShadows = q >= 3;
    sky.SunAngularSize = look.sunSize;
    atmo.Density = look.density;
    atmo.Haze = look.haze;
    atmo.Glare = look.glare;
    atmo.Color = color(look.atmosphere);
    atmo.Decay = color(look.decay);
    if (hill) {
      // Chopper Hill by moonlight (zombie plan 4.01): a cold mist that thickens down the slope, so
      // the forest fades into grey-green murk (and the Rotters' eyes glow out of it) while the lit
      // hilltop and the kill zone stay sharp. A little more moon, to pick out the treeline.
      atmo.Density = lerp(look.density, HILL_FOG_DENSITY, nightNow);
      atmo.Offset = 0;
      atmo.Haze = lerp(look.haze, HILL_FOG_HAZE, nightNow);
      atmo.Glare = lerp(look.glare, 0, nightNow);
      atmo.Color = color(look.atmosphere).Lerp(HILL_FOG, nightNow);
      atmo.Decay = color(look.decay).Lerp(HILL_FOG_DECAY, nightNow);
      Lighting.Brightness = look.brightness + flashLevel * 2.5 + 0.35 * nightNow;
    } else atmo.Offset = 0;
    clouds.Enabled = q >= 3;
    clouds.Cover = look.cover;
    clouds.Density = look.cloudDensity * (q < 6 ? 0.7 : 1);
    clouds.Color = flashLevel > 0 ? color(look.cloud).Lerp(CLOUD_FLASH, flashLevel * 0.7) : color(look.cloud);
    bloom.Enabled = q >= 4;
    // By moonlight the moon itself glows big and soft, and lights bloom more.
    bloom.Intensity = lerp(0.35, 0.75, nightNow);
    bloom.Threshold = lerp(2.2, 1.6, nightNow);
    sky.MoonAngularSize = MOON_SIZE;
    sky.StarCount = math.floor(lerp(3000, 5000, nightNow * (1 - look.cover * 0.6)));
    rays.Enabled = q >= 4;
    rays.Intensity = look.rays;
    grade.Saturation = look.saturation - look.wet * 0.05;
    grade.Contrast = look.contrast;
    grade.Brightness = 0.01 - look.wet * 0.03;
    grade.TintColor = hill ? color(look.tint).Lerp(WHITE, 0.6 * nightNow) : color(look.tint);
    // Through the railgun's scope the eyecup, a hand's width from the eye, is out of focus and
    // the world through the glass is sharp (scope.ts).
    const scoped = scopeStatus.lens > 0.3;
    dof.Enabled = cinematic || scoped || (film !== undefined && q >= 5);
    dof.FocusDistance = film ? film.focus : scoped ? 200 : 14;
    dof.InFocusRadius = film ? 26 : scoped ? 199.4 : 12;
    dof.NearIntensity = scoped && !film ? 1 : 0;
    dof.FarIntensity = film ? 0.16 : scoped ? 0 : 0.35;
    // Wind in gusts: the strength breathes by about a sixth and the direction wanders a little
    // round the prevailing one, so grass, clouds and rain never move like a machine.
    // On Chopper Hill the wind is stronger and comes in real gusts through the pines (zombie plan 4.07).
    // math.noise works in 32-bit floats, and server time is far too big for those: the wind stood still
    // (playtest). Wrapped at 25600 s, where both noises below come round to where they began.
    const blow = now % 25600;
    const gust = 1 + math.noise(blow * 0.13, 3.7) * (hill ? 0.7 : 0.34);
    gustNow = gust;
    const heading = 0.3805 + math.noise(blow * 0.05, 9.1) * 0.35;
    const strength = look.wind * 1.077 * gust * (hill ? 1.5 : 1);
    Workspace.GlobalWind = new Vector3(math.cos(heading) * strength, 0, math.sin(heading) * strength);

    // The slower things, a few times a second.
    slow -= dt;
    if (slow > 0) return;
    slow = 0.25;
    if (math.abs(look.wet - shownWet) > 0.02) {
      shownWet = look.wet;
      for (const [m, c] of dryColors) Workspace.Terrain.SetMaterialColor(m, c.Lerp(new Color3(0, 0, 0), look.wet * 0.3));
      for (const p of CollectionService.GetTagged('Puddle')) if (p.IsA('BasePart')) showPuddle(p);
    }
    // Readability: every animal's back light lifts as it gets dark (7.15). Outlines are outlines.ts's alone.
    for (const pl of everyone()) {
      const c = pl.Character;
      if (!c) continue;
      const rim = c.FindFirstChild('RimLight', true)?.FindFirstChildWhichIsA('PointLight');
      if (rim) rim.Brightness = 0.6 + look.gloom * 0.9;
    }
  };
  light = step;
  let waited = 0;
  RunService.RenderStepped.Connect((dt) => {
    waited += dt;
    const scoped = scopeStatus.lens > 0.3;
    const fast = flashLevel > 0 || strokes.size() > 0 || fadeT < 1 || film !== undefined || math.abs(exposureLeft) > 0.01 || scoped !== scopedShown;
    if (!redo && !fast && waited < 1 / SKY_HZ) return;
    redo = false;
    scopedShown = scoped;
    step(waited);
    waited = 0;
  });
  CollectionService.GetInstanceAddedSignal('Puddle').Connect((p) => {
    if (p.IsA('BasePart')) showPuddle(p);
  });
}
