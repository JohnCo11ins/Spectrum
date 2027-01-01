import { Players, ReplicatedStorage, RunService, Workspace } from '@rbxts/services';
import { matchState } from 'shared/net';
import { cityHeight } from 'shared/city';
import { budget, fxScale } from './fxbudget';
import { FX } from './fxstyle';
import { scareCritters } from './propfx';
import { currentLook, currentNight, currentPrecip } from './sky';
import { cinemaStatus } from './showstatus';
import { Pool, TEX, emitter, fade, grow, kit } from './weaponfx';
import { play } from './sound';

/**
 * Weather and ambient life round the camera (plan 4.19, 4.20):
 * - rain that slants with the wind and builds up and dies away with the weather, falling from a
 *   grid of cells over the camera so it stops at the ground (not underneath) and leaves out the
 *   patches over roofs: no rain indoors, still rain outside the barn door; little ripples and
 *   droplets where it lands; straw and leaves skittering along the ground in a storm,
 * - snow from the same cells in the winter farm, drifting downwind,
 * - butterflies by day, flapping in bursts and gliding on curling paths round a spot,
 * - fireflies that wander and blink on through dusk and off at dawn,
 * - small flocks that fly in and land, hop and peck, and burst into the air at a bang or a shot,
 *   flapping hard, then climbing and banking away in glides.
 * All local to this player and scaled by fxScale(). Motion is framerate-independent
 * (exponential easing on dt) and parts are pooled.
 */
const state = matchState();
const camera = () => Workspace.CurrentCamera;

const UP = new Vector3(0, 1, 0);
const DOWN = new Vector3(0, -400, 0);

const damp = (a: number, b: number, rate: number, dt: number) => b + (a - b) * math.exp(-rate * dt);
const dampV = (a: Vector3, b: Vector3, rate: number, dt: number) => b.add(a.sub(b).mul(math.exp(-rate * dt)));
const smooth01 = (x: number) => {
  const t = math.clamp(x, 0, 1);
  return t * t * (3 - 2 * t);
};
/** Signed shortest turn from angle `a` to `b`. */
const angleTo = (a: number, b: number) => ((((b - a) % (math.pi * 2)) + math.pi * 3) % (math.pi * 2)) - math.pi;
/** Forward along the ground for a yaw (matches CFrame.Angles(0, yaw, 0).LookVector). */
const forward = (yaw: number) => new Vector3(-math.sin(yaw), 0, -math.cos(yaw));
const yawOf = (v: Vector3) => math.atan2(-v.X, -v.Z);

const terrainOnly = new RaycastParams();
terrainOnly.FilterType = Enum.RaycastFilterType.Include;
terrainOnly.FilterDescendantsInstances = [Workspace.Terrain];

/** Everything solid except this player's own animal and camera. Rebuilt only when those change. */
const worldParams = new RaycastParams();
worldParams.FilterType = Enum.RaycastFilterType.Exclude;
let worldFor: Instance | undefined;
let worldCam: Instance | undefined;
/** The city's lid (server/world/city.ts): nobody sees it, and it is no roof. */
let lid: Instance | undefined;
let worldLid: Instance | undefined;
const cityLid = (): Instance | undefined => Workspace.FindFirstChild('Farm')?.FindFirstChild('Names')?.FindFirstChild('Lid');
function world(): RaycastParams {
  const c = Players.LocalPlayer.Character;
  const cam = camera();
  if (c !== worldFor || cam !== worldCam || lid !== worldLid) {
    worldLid = lid;
    worldFor = c;
    worldCam = cam;
    const skip: Instance[] = [];
    if (c) skip.push(c);
    if (cam) skip.push(cam);
    if (lid) skip.push(lid);
    worldParams.FilterDescendantsInstances = skip;
  }
  return worldParams;
}

/** The ground or floor straight below (x, z), looking down from `fromY`. */
function floorAt(x: number, z: number, fromY: number): RaycastResult | undefined {
  return Workspace.Raycast(new Vector3(x, fromY, z), DOWN, world());
}

let folder: Folder | undefined;
function holder(): Folder {
  if (!folder || !folder.Parent) {
    folder = new Instance('Folder');
    folder.Name = 'CluckstormWeather';
    folder.Parent = Workspace;
  }
  return folder;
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
  p.Parent = holder();
  return p;
}

/**
 * Pieces of a library model (art/props/animals.py) as loose parts with their offsets from the
 * model's origin, tinted; undefined until it is uploaded.
 */
function artBits(name: string, tint?: Color3): [BasePart, CFrame][] | undefined {
  const src = ReplicatedStorage.FindFirstChild('Props')?.FindFirstChild(name);
  if (!src) return undefined;
  const out: [BasePart, CFrame][] = [];
  for (const s of src.GetChildren()) {
    if (!s.IsA('BasePart')) continue;
    const p = s.Clone();
    p.Anchored = true;
    p.CanCollide = false;
    p.CanQuery = false;
    p.CanTouch = false;
    p.CastShadow = false;
    const sa = p.FindFirstChildOfClass('SurfaceAppearance');
    if (sa && tint && (s.Name === 'feather' || s.Name === 'birdwing' || s.Name === 'butterfly')) sa.Color = tint;
    p.Parent = holder();
    out.push([p, s.CFrame]);
  }
  return out.size() > 0 ? out : undefined;
}

function show(parts: BasePart[], alpha: number, base = 0): void {
  const tr = 1 - (1 - base) * alpha;
  for (const p of parts) p.Transparency = tr;
}

// ---------------------------------------------------------------- birds

const GROUND = 0;
const FLEE = 1;
const ARRIVE = 2;

interface Bird {
  body: BasePart;
  wings: [BasePart, BasePart];
  parts: BasePart[];
  /** The sculpted bird's pieces and their offsets from its body frame, and each wing's own offset. */
  look?: [BasePart, CFrame][];
  wingOff: [CFrame, CFrame];
  mode: number;
  home: Vector3;
  pos: Vector3;
  vel: Vector3;
  yaw: number;
  yawTarget: number;
  roll: number;
  pitch: number;
  flap: number;
  amp: number;
  t: number;
  peck: number;
  peckAnim: number;
  hop: number;
  hopFrom: Vector3;
  hopTo: Vector3;
  delay: number;
  alpha: number;
  seed: number;
  // Arrival: a curved glide path in.
  p0: Vector3;
  p1: Vector3;
  p2: Vector3;
  u: number;
  len: number;
}
interface Flock {
  birds: Bird[];
  center: Vector3;
  /** Seconds since the flock took off, or -1 while it's on the ground or coming in. */
  away: number;
  heading: number;
  /** One of the city's own (client/modes/citylife.ts): it stays at its spot by day and night, and goes straight up between the walls. */
  kept?: boolean;
}
const flocks: Flock[] = [];
const spareBirds: Bird[] = [];
const HOP_TIME = 0.26;
const PIGEON = Color3.fromRGB(150, 160, 178);

function takeBird(at: Vector3, grey = false): Bird {
  let b = spareBirds.pop();
  if (!b) {
    // Brown-grey rather than near-black: on snow and at dusk the dark ones read as holes in the
    // ground or as flat red damage marks in the sky (playtest #119, #172).
    const dark = Color3.fromRGB(98 + math.random(0, 26), 88 + math.random(0, 14), 78 + math.random(0, 14));
    // The sculpted bird with feathered wing cards once uploaded, else blocks.
    const look = artBits('birdbody', dark.Lerp(new Color3(1, 1, 1), 0.15));
    const wl = look ? artBits('birdwingl', dark) : undefined;
    const wr = look ? artBits('birdwingr', dark) : undefined;
    let body: BasePart;
    let wings: [BasePart, BasePart];
    let wingOff: [CFrame, CFrame] = [new CFrame(), new CFrame()];
    let parts: BasePart[];
    if (look && wl && wr) {
      body = look[0][0];
      wings = [wl[0][0], wr[0][0]];
      wingOff = [wl[0][1], wr[0][1]];
      parts = [...look.map((l) => l[0]), wings[0], wings[1]];
    } else {
      body = bit(new Vector3(0.5, 0.45, 0.9), dark);
      wings = [bit(new Vector3(0.9, 0.08, 0.5), dark), bit(new Vector3(0.9, 0.08, 0.5), dark)];
      parts = [body, wings[0], wings[1]];
    }
    b = {
      body, wings, parts, look: look && wl && wr ? look : undefined, wingOff, mode: GROUND, home: at, pos: at, vel: Vector3.zero, yaw: 0, yawTarget: 0,
      roll: 0, pitch: 0, flap: 0, amp: 0, t: 0, peck: 0, peckAnim: 0, hop: 0, hopFrom: at, hopTo: at, delay: 0, alpha: 0,
      seed: 0, p0: at, p1: at, p2: at, u: 0, len: 1,
    };
  } else {
    for (const p of b.parts) p.Parent = holder();
  }
  // Town pigeons are blue-grey.
  if (grey) for (const p of b.parts) {
    p.Color = PIGEON;
    const sa = p.FindFirstChildOfClass('SurfaceAppearance');
    if (sa) sa.Color = PIGEON;
  }
  b.mode = GROUND;
  b.home = at;
  b.pos = at;
  b.vel = Vector3.zero;
  b.yaw = math.random() * math.pi * 2;
  b.yawTarget = b.yaw;
  b.roll = 0;
  b.pitch = 0;
  b.flap = math.random();
  b.amp = 0;
  b.t = 0;
  b.peck = math.random() * 2;
  b.peckAnim = 0;
  b.hop = 0;
  b.delay = 0;
  b.alpha = 1;
  b.seed = math.random() * 1000;
  show(b.parts, 1);
  return b;
}

function dropBird(b: Bird): void {
  for (const p of b.parts) p.Parent = undefined;
  spareBirds.push(b);
}

/** Send a flock up and away from `at` (a bang, nightfall, or too many flocks). */
function flush(f: Flock, at: Vector3, quiet = false): void {
  if (f.away >= 0) return;
  const off = f.center.sub(at);
  const flat = new Vector3(off.X, 0, off.Z);
  f.heading = flat.Magnitude > 0.5 ? yawOf(flat) : math.random() * math.pi * 2;
  f.away = 0;
  if (!quiet) play('wings', { at: f.center, vol: math.clamp(f.birds.size() / 6, 0.5, 1.2) });
  for (const b of f.birds) {
    const mine = b.pos.sub(at);
    const dir = new Vector3(mine.X, 0, mine.Z).Magnitude > 0.1 ? new Vector3(mine.X, 0, mine.Z).Unit : forward(f.heading);
    // A ripple through the flock as it takes off; birds already in the air just turn away.
    const flying = b.mode === ARRIVE && b.delay <= 0;
    b.delay = b.mode === GROUND ? math.random() * 0.25 : 0;
    b.mode = FLEE;
    b.t = 0;
    if (flying) b.yaw = yawOf(b.vel);
    else {
      b.yaw = yawOf(dir);
      b.vel = dir.mul(8).add(new Vector3(0, 12 + math.random() * 4, 0));
    }
  }
}

/** Scare any birds within `radius` of a bang or shot. */
export function startle(at: Vector3, radius: number): void {
  scareCritters(at, radius);
  for (const f of flocks) {
    if (f.away >= 0 || f.center.sub(at).Magnitude > radius + 10) continue;
    flush(f, at);
  }
}

/**
 * Birds bursting out of the treetops at `at` (zombie plan 4.03: something is climbing through the
 * woods below), flying off away from `from`. Silent here: the caller sounds it, heard further off.
 */
export function burstFromTrees(at: Vector3, from: Vector3, n: number): void {
  if (flocks.size() >= 10) return;
  const birds: Bird[] = [];
  for (let i = 0; i < n; i++) {
    const b = takeBird(at.add(new Vector3(math.random(-6, 6), math.random(-3, 3), math.random(-6, 6))));
    birds.push(b);
  }
  const f: Flock = { birds, center: at, away: -1, heading: 0 };
  flocks.push(f);
  flush(f, from, true);
}

/** A flock at one spot in the city's streets, already there or coming down to it. */
export interface KeptFlock {
  /** Has it gone, and been put away? */
  gone: () => boolean;
  flying: () => boolean;
  scare: (from: Vector3) => void;
  clear: () => void;
}
export function keepFlock(spots: Vector3[], center: Vector3, landing: boolean): KeptFlock {
  const birds = spots.map((s, i) => {
    const land = s.add(new Vector3(0, 0.22, 0));
    const b = takeBird(land, true);
    if (!landing) return b;
    b.mode = ARRIVE;
    b.p2 = land;
    // Down between the walls.
    b.p0 = land.add(new Vector3(math.random(-10, 10), 75 + math.random() * 10, math.random(-10, 10)));
    b.p1 = land.add(new Vector3(math.random(-4, 4), 24, math.random(-4, 4)));
    b.len = b.p0.sub(b.p1).Magnitude + b.p1.sub(b.p2).Magnitude;
    b.u = 0;
    b.delay = i * 0.2 + math.random() * 0.3;
    b.pos = b.p0;
    b.alpha = 0;
    show(b.parts, 0);
    return b;
  });
  const f: Flock = { birds, center, away: -1, heading: 0, kept: true };
  flocks.push(f);
  return {
    gone: () => !flocks.includes(f),
    flying: () => f.away >= 0,
    scare: (from) => flush(f, from),
    clear: () => {
      const i = flocks.indexOf(f);
      if (i < 0) return;
      for (const b of f.birds) dropBird(b);
      flocks.remove(i);
    },
  };
}

/** A flock that glides in from afar and lands on open ground 40 to 110 studs from `near`. */
function placeFlock(near: Vector3): Flock | undefined {
  const a = math.random() * math.pi * 2;
  const d = 40 + math.random() * 70;
  const x = near.X + math.cos(a) * d;
  const z = near.Z + math.sin(a) * d;
  const hit = floorAt(x, z, near.Y + 150);
  // Open ground only: not water, not a roof, not inside a prop.
  if (!hit || hit.Instance !== Workspace.Terrain || hit.Material === Enum.Material.Water) return undefined;
  const from = math.random() * math.pi * 2;
  const back = forward(from);
  const side = new Vector3(-back.Z, 0, back.X).mul((math.random() - 0.5) * 60);
  const birds: Bird[] = [];
  const n = math.random(3, 6);
  for (let i = 0; i < n; i++) {
    const g = floorAt(x + math.random(-5, 5), z + math.random(-5, 5), hit.Position.Y + 20);
    if (!g || g.Instance !== Workspace.Terrain || g.Material === Enum.Material.Water) continue;
    const land = g.Position.add(new Vector3(0, 0.22, 0));
    const b = takeBird(land);
    b.mode = ARRIVE;
    b.p2 = land;
    b.p0 = land.add(back.mul(85 + math.random() * 15)).add(side).add(new Vector3(0, 32 + math.random() * 10, 0));
    b.p1 = land.add(back.mul(26)).add(side.mul(0.6)).add(new Vector3(0, 14, 0));
    b.len = b.p0.sub(b.p1).Magnitude + b.p1.sub(b.p2).Magnitude;
    b.u = 0;
    b.delay = i * 0.12 + math.random() * 0.25;
    b.pos = b.p0;
    b.alpha = 0;
    show(b.parts, 0);
    birds.push(b);
  }
  if (birds.size() === 0) return undefined;
  return { birds, center: hit.Position, away: -1, heading: 0 };
}

function bezier(b: Bird, u: number): Vector3 {
  const v = 1 - u;
  return b.p0.mul(v * v).add(b.p1.mul(2 * v * u)).add(b.p2.mul(u * u));
}
function bezierTangent(b: Bird, u: number): Vector3 {
  return b.p1.sub(b.p0).mul(2 * (1 - u)).add(b.p2.sub(b.p1).mul(2 * u));
}

/** Wings hinge at the shoulders: `up` lifts them (radians), `sweep` folds them back along the body. */
function poseBird(b: Bird, cf: CFrame, up: number, sweep: number): void {
  if (b.look) for (const [p, off] of b.look) p.CFrame = cf.mul(off);
  else b.body.CFrame = cf;
  b.wings[0].CFrame = cf.mul(new CFrame(-0.2, 0.12, 0)).mul(CFrame.Angles(0, sweep, -up)).mul(new CFrame(-0.42, 0, 0)).mul(b.wingOff[0]);
  b.wings[1].CFrame = cf.mul(new CFrame(0.2, 0.12, 0)).mul(CFrame.Angles(0, -sweep, up)).mul(new CFrame(0.42, 0, 0)).mul(b.wingOff[1]);
}

/** Flapping (amp near 1) or gliding (amp near 0); the beat and the stroke ease between them. */
function wingUp(b: Bird, dt: number, wantAmp: number, hz: number): number {
  b.amp = damp(b.amp, wantAmp, 8, dt);
  b.flap += dt * hz;
  return 0.15 + b.amp * 0.85 * math.sin(b.flap * math.pi * 2) + (1 - b.amp) * 0.05;
}

function stepGroundBird(b: Bird, dt: number, paved = false): void {
  b.peck -= dt;
  if (b.hop > 0) {
    b.hop = math.max(0, b.hop - dt);
    const k = 1 - b.hop / HOP_TIME;
    b.pos = b.hopFrom.Lerp(b.hopTo, k).add(UP.mul(math.sin(k * math.pi) * 0.35));
  }
  if (b.peck < 0 && b.hop === 0) {
    if (math.random() < 0.4) {
      // Turn and hop a step, drifting back towards the flock when it strays.
      const toHome = b.home.sub(b.pos);
      const flat = new Vector3(toHome.X, 0, toHome.Z);
      b.yawTarget = flat.Magnitude > 3 ? yawOf(flat) : b.yaw + (math.random() - 0.5) * 2.6;
      const to = b.pos.add(forward(b.yawTarget).mul(0.5 + math.random() * 0.7));
      const g = paved ? undefined : Workspace.Raycast(to.add(new Vector3(0, 3, 0)), new Vector3(0, -8, 0), terrainOnly);
      if (paved || (g && g.Material !== Enum.Material.Water)) {
        b.hopFrom = b.pos;
        b.hopTo = g ? g.Position.add(new Vector3(0, 0.22, 0)) : new Vector3(to.X, b.home.Y, to.Z);
        b.hop = HOP_TIME;
      }
      b.peck = 0.35 + math.random() * 0.9;
    } else {
      b.peckAnim = 0.22;
      b.peck = 0.5 + math.random() * 1.8;
    }
  }
  b.yaw += angleTo(b.yaw, b.yawTarget) * (1 - math.exp(-12 * dt));
  b.peckAnim = math.max(0, b.peckAnim - dt);
  const peck = b.peckAnim > 0 ? math.sin((1 - b.peckAnim / 0.22) * math.pi) : 0;
  b.pitch = -peck * 0.7;
  const cf = new CFrame(b.pos).mul(CFrame.Angles(0, b.yaw, 0)).mul(CFrame.Angles(b.pitch, 0, 0));
  // Folded along the back, with a little lift as it hops.
  poseBird(b, cf, 0.25 + (b.hop > 0 ? 0.5 : 0), 1.25);
}

function stepFleeBird(b: Bird, f: Flock, dt: number): void {
  if (b.delay > 0) {
    b.delay -= dt;
    stepGroundBird(b, dt, f.kept);
    return;
  }
  b.t += dt;
  // Climb hard off the ground, then level out and cruise away, weaving a little.
  const climb = f.kept ? (b.t < 3.2 ? 24 : 4) : b.t < 1.2 ? 14 : b.t < 3 ? 7 : 2.5;
  const speed = f.kept && b.t < 3 ? 7 : math.min(36, 14 + b.t * 10);
  const head = f.heading + math.noise(b.seed, b.t * 0.45) * 1.4;
  const turn = angleTo(b.yaw, head);
  const before = b.yaw;
  b.yaw += turn * (1 - math.exp(-2.2 * dt));
  const want = forward(b.yaw).mul(speed).add(new Vector3(0, climb, 0));
  b.vel = dampV(b.vel, want, 2.4, dt);
  b.pos = b.pos.add(b.vel.mul(dt));
  // Bank into the turn.
  const yawRate = angleTo(before, b.yaw) / math.max(dt, 1e-3);
  b.roll = damp(b.roll, math.clamp(-yawRate * 0.45, -0.9, 0.9), 6, dt);
  // Hard flapping for the take-off, then bursts of flaps between glides.
  const flapping = b.t < 1.6 || math.sin(b.t * 2.6 + b.seed) > -0.1;
  const up = wingUp(b, dt, flapping ? 1 : 0.06, b.t < 1.6 ? 11 : 7.5);
  const cf = CFrame.lookAt(b.pos, b.pos.add(b.vel)).mul(CFrame.Angles(0, 0, b.roll));
  poseBird(b, cf, up, 0.12);
}

function stepArriveBird(b: Bird, dt: number): boolean {
  if (b.delay > 0) {
    b.delay -= dt;
    return false;
  }
  b.t += dt;
  // Slow down for the landing.
  const speed = 24 * (1 - 0.65 * smooth01((b.u - 0.7) / 0.3));
  b.u = math.min(1, b.u + (speed * dt) / b.len);
  const pos = bezier(b, b.u);
  const tan = bezierTangent(b, b.u);
  const before = b.yaw;
  b.yaw = yawOf(tan);
  const yawRate = angleTo(before, b.yaw) / math.max(dt, 1e-3);
  b.roll = damp(b.roll, math.clamp(-yawRate * 0.45, -0.8, 0.8), 6, dt);
  b.pos = pos;
  b.vel = tan.Unit.mul(speed);
  if (b.alpha < 1) {
    b.alpha = math.min(1, b.alpha + dt * 1.5);
    show(b.parts, b.alpha);
  }
  if (b.u >= 1) {
    b.mode = GROUND;
    b.home = b.p2;
    b.pos = b.p2;
    b.yawTarget = b.yaw;
    b.peck = 0.3 + math.random();
    b.alpha = 1;
    show(b.parts, 1);
    return true;
  }
  // Flap on the way in, glide down, then flare: nose up, wings beating hard to stop.
  const flare = smooth01((b.u - 0.82) / 0.18);
  const flapping = b.u < 0.3 || flare > 0;
  const up = wingUp(b, dt, flapping ? 1 : 0.08, flare > 0 ? 10 : 7);
  const cf = CFrame.lookAt(pos, pos.add(tan)).mul(CFrame.Angles(flare * 0.6, 0, b.roll));
  poseBird(b, cf, up, 0.12 - flare * 0.3);
  return false;
}

function stepBirds(dt: number, cam: Vector3, night: number): void {
  const want = budget(4, 1);
  for (let i = flocks.size() - 1; i >= 0; i--) {
    const f = flocks[i];
    // Off to roost at nightfall, and the extras leave when the budget drops.
    if (!f.kept && f.away < 0 && (i >= want || night > 0.6) && math.random() < dt * 0.4)
      flush(f, f.center.add(new Vector3(math.random(-10, 10), 0, math.random(-10, 10))));
    const far = f.center.sub(cam).Magnitude > 230;
    let gone = false;
    if (f.away >= 0) {
      f.away += dt;
      // Fade out once they're well away.
      const alpha = 1 - math.clamp((f.away - 6) / 1.5, 0, 1);
      if (alpha <= 0) gone = true;
      else if (alpha < 1) for (const b of f.birds) show(b.parts, alpha);
    } else if (far && !f.kept) gone = true;
    if (gone) {
      for (const b of f.birds) dropBird(b);
      flocks.remove(i);
      continue;
    }
    for (const b of f.birds) {
      if (b.mode === FLEE) stepFleeBird(b, f, dt);
      else if (b.mode === ARRIVE) stepArriveBird(b, dt);
      else stepGroundBird(b, dt, f.kept);
    }
  }
  // New flocks fly in now and then, by day.
  if (flocks.size() < want && night < 0.4 && math.random() < dt * 0.35) {
    const f = placeFlock(cam);
    if (f) flocks.push(f);
  }
}

// ---------------------------------------------------------------- butterflies

interface Fly {
  body: Part;
  wings: [BasePart, BasePart];
  parts: BasePart[];
  wingOff: [CFrame, CFrame];
  pos: Vector3;
  anchor: Vector3;
  yaw: number;
  turn: number;
  roll: number;
  vy: number;
  seed: number;
  flap: number;
  amp: number;
  /** Seconds left in this burst of flapping (> 0) or glide (< 0). */
  burst: number;
  floor: number;
  nextFloor: number;
  height: number;
  alpha: number;
  leaving: boolean;
}
const flies: Fly[] = [];
const spareFlies: Fly[] = [];
const PASTELS = [
  Color3.fromRGB(255, 232, 110),
  Color3.fromRGB(255, 170, 200),
  Color3.fromRGB(165, 205, 255),
  Color3.fromRGB(255, 252, 240),
  Color3.fromRGB(255, 170, 80),
];
const FLY_BODY = Color3.fromRGB(60, 45, 40);

function takeFly(at: Vector3, floor: number): Fly {
  let f = spareFlies.pop();
  const c = PASTELS[math.random(0, PASTELS.size() - 1)];
  if (!f) {
    const body = bit(new Vector3(0.07, 0.07, 0.32), FLY_BODY);
    // Painted wing cards (dark rims, pale spots, veins) once uploaded, else glowing blocks.
    const wl = artBits('flywingl', c);
    const wr = wl ? artBits('flywingr', c) : undefined;
    let wings: [BasePart, BasePart];
    let wingOff: [CFrame, CFrame] = [new CFrame(), new CFrame()];
    if (wl && wr) {
      wings = [wl[0][0], wr[0][0]];
      wingOff = [wl[0][1], wr[0][1]];
    } else wings = [bit(new Vector3(0.42, 0.04, 0.36), c, Enum.Material.Neon), bit(new Vector3(0.42, 0.04, 0.36), c, Enum.Material.Neon)];
    f = {
      body, wings, wingOff, parts: [body, wings[0], wings[1]], pos: at, anchor: at, yaw: 0, turn: 0, roll: 0, vy: 0, seed: 0, flap: 0,
      amp: 1, burst: 0, floor, nextFloor: 0, height: 2.5, alpha: 0, leaving: false,
    };
  } else {
    for (const p of f.parts) p.Parent = holder();
    for (const w of f.wings) {
      w.Color = c;
      const sa = w.FindFirstChildOfClass('SurfaceAppearance');
      if (sa) sa.Color = c;
    }
  }
  f.pos = at;
  f.anchor = at;
  f.yaw = math.random() * math.pi * 2;
  f.turn = 0;
  f.roll = 0;
  f.vy = 0;
  f.seed = math.random() * 1000;
  f.flap = math.random();
  f.amp = 1;
  f.burst = 0.3 + math.random() * 0.5;
  f.floor = floor;
  f.nextFloor = math.random() * 0.3;
  f.height = 1.4 + math.random() * 2;
  f.alpha = 0;
  f.leaving = false;
  show(f.parts, 0);
  return f;
}

function stepButterflies(dt: number, cam: Vector3, clock: number, amount: number): void {
  const want = math.floor(budget(8, 2) * amount + 0.5);
  // Too many (dusk, rain): the extras fade away rather than vanish.
  let staying = 0;
  for (const f of flies) if (!f.leaving) staying++;
  for (let i = flies.size() - 1; i >= 0 && staying > want; i--) {
    if (!flies[i].leaving) {
      flies[i].leaving = true;
      staying--;
    }
  }
  for (let i = flies.size() - 1; i >= 0; i--) {
    const f = flies[i];
    if (f.pos.sub(cam).Magnitude > 80) f.leaving = true;
    const a = f.leaving ? math.max(0, f.alpha - dt * 1.2) : math.min(1, f.alpha + dt * 1.5);
    if (a !== f.alpha) {
      f.alpha = a;
      show(f.parts, a);
    }
    if (f.leaving && a <= 0) {
      for (const p of f.parts) p.Parent = undefined;
      spareFlies.push(f);
      flies.remove(i);
      continue;
    }
    // Keep track of the ground (or the top of a fence or roof) below, a few times a second.
    f.nextFloor -= dt;
    if (f.nextFloor <= 0) {
      f.nextFloor = 0.25;
      const g = floorAt(f.pos.X, f.pos.Z, f.pos.Y + 20);
      if (g) f.floor = g.Position.Y;
    }
    // Wander: the turn rate drifts on noise, with a pull back round its patch of meadow.
    const toAnchor = f.anchor.sub(f.pos);
    const flat = new Vector3(toAnchor.X, 0, toAnchor.Z);
    let wantTurn = math.noise(f.seed, clock * 0.7) * 6;
    if (flat.Magnitude > 10) wantTurn += math.clamp(angleTo(f.yaw, yawOf(flat)), -1, 1) * 2.5;
    f.turn = damp(f.turn, wantTurn, 3, dt);
    f.yaw += f.turn * dt;
    // Bursts of flapping that lift it, then short glides that let it sink.
    if (f.burst > 0) {
      f.burst -= dt;
      if (f.burst <= 0) f.burst = -(0.15 + math.random() * 0.35);
    } else {
      f.burst += dt;
      if (f.burst >= 0) f.burst = 0.3 + math.random() * 0.7;
    }
    const above = f.pos.Y - f.floor;
    // Too low: flap now.
    if (above < f.height - 0.8 && f.burst < 0) f.burst = 0.4;
    const flapping = f.burst > 0;
    const lift = flapping ? (above > f.height + 1.5 ? 0.2 : 1.6) : -1.3;
    f.vy = damp(f.vy, lift, 4, dt);
    const speed = flapping ? 4.2 : 3;
    f.pos = f.pos.add(forward(f.yaw).mul(speed * dt)).add(new Vector3(0, f.vy * dt, 0));
    // Never through the ground.
    if (f.pos.Y < f.floor + 0.5) f.pos = new Vector3(f.pos.X, f.floor + 0.5, f.pos.Z);
    f.roll = damp(f.roll, math.clamp(-f.turn * 0.12, -0.5, 0.5), 6, dt);
    // A quick beat (about 9 a second), wings held in a high V while gliding.
    f.amp = damp(f.amp, flapping ? 1 : 0, 10, dt);
    f.flap += dt * (flapping ? 9 : 4);
    const beat = 0.5 + 0.5 * math.sin(f.flap * math.pi * 2);
    const up = (1 - f.amp) * (0.75 + 0.05 * beat) + f.amp * (-0.2 + 1.4 * beat);
    const cf = new CFrame(f.pos).mul(CFrame.Angles(0, f.yaw, 0)).mul(CFrame.Angles(f.vy * 0.08, 0, f.roll));
    f.body.CFrame = cf;
    f.wings[0].CFrame = cf.mul(CFrame.Angles(0, 0, -up)).mul(new CFrame(-0.22, 0, 0)).mul(f.wingOff[0]);
    f.wings[1].CFrame = cf.mul(CFrame.Angles(0, 0, up)).mul(new CFrame(0.22, 0, 0)).mul(f.wingOff[1]);
  }
  if (staying < want) {
    const a = math.random() * math.pi * 2;
    const d = 15 + math.random() * 45;
    const x = cam.X + math.cos(a) * d;
    const z = cam.Z + math.sin(a) * d;
    const g = floorAt(x, z, cam.Y + 60);
    if (g && g.Instance === Workspace.Terrain && g.Material !== Enum.Material.Water) {
      flies.push(takeFly(g.Position.add(new Vector3(0, 1.5 + math.random() * 1.5, 0)), g.Position.Y));
    }
  }
}

// ---------------------------------------------------------------- fireflies

interface Bug {
  part: Part;
  pos: Vector3;
  vel: Vector3;
  seed: number;
  phase: number;
  period: number;
  floor: number;
  nextFloor: number;
  height: number;
  alpha: number;
  leaving: boolean;
}
const bugs: Bug[] = [];
const spareBugs: Part[] = [];

function stepFireflies(dt: number, cam: Vector3, clock: number, amount: number): void {
  const want = math.floor(budget(16, 4) * amount + 0.5);
  let staying = 0;
  for (const b of bugs) if (!b.leaving) staying++;
  for (let i = bugs.size() - 1; i >= 0 && staying > want; i--) {
    if (!bugs[i].leaving) {
      bugs[i].leaving = true;
      staying--;
    }
  }
  for (let i = bugs.size() - 1; i >= 0; i--) {
    const b = bugs[i];
    if (b.pos.sub(cam).Magnitude > 60) b.leaving = true;
    b.alpha = b.leaving ? math.max(0, b.alpha - dt * 0.7) : math.min(1, b.alpha + dt * 0.5);
    if (b.leaving && b.alpha <= 0) {
      b.part.Parent = undefined;
      spareBugs.push(b.part);
      bugs.remove(i);
      continue;
    }
    b.nextFloor -= dt;
    if (b.nextFloor <= 0) {
      b.nextFloor = 0.5;
      const g = floorAt(b.pos.X, b.pos.Z, b.pos.Y + 15);
      if (g) b.floor = g.Position.Y;
    }
    // Lazy, looping drift on a slow noise field, held loosely at its own height.
    const s = clock * 0.3;
    const above = b.pos.Y - b.floor;
    const want3 = new Vector3(
      math.noise(b.seed, s) * 5,
      math.noise(b.seed + 31, s) * 1.6 + (b.height - above) * 0.8,
      math.noise(b.seed + 67, s) * 5,
    );
    b.vel = dampV(b.vel, want3, 1.2, dt);
    b.pos = b.pos.add(b.vel.mul(dt));
    b.part.CFrame = new CFrame(b.pos);
    // A soft blink: swell on, glow a moment, ease off, then dark for a while.
    b.phase = (b.phase + dt / b.period) % 1;
    const p = b.phase;
    const glow = p < 0.4 ? math.sin((p / 0.4) * math.pi) ** 2 : 0;
    b.part.Transparency = 1 - (0.08 + glow * 0.87) * b.alpha;
  }
  if (staying < want) {
    const a = math.random() * math.pi * 2;
    const d = 8 + math.random() * 40;
    const x = cam.X + math.cos(a) * d;
    const z = cam.Z + math.sin(a) * d;
    const g = floorAt(x, z, cam.Y + 40);
    if (g) {
      let part = spareBugs.pop();
      if (!part) {
        part = bit(new Vector3(0.22, 0.22, 0.22), FX.firefly, Enum.Material.Neon);
        part.Shape = Enum.PartType.Ball;
      } else part.Parent = holder();
      part.Transparency = 1;
      const height = 0.8 + math.random() * 3;
      bugs.push({
        part, pos: g.Position.add(new Vector3(0, height, 0)), vel: Vector3.zero, seed: math.random() * 1000, phase: math.random(),
        period: 1.6 + math.random() * 2.2, floor: g.Position.Y, nextFloor: math.random() * 0.5, height, alpha: 0, leaving: false,
      });
    }
  }
}

// ---------------------------------------------------------------- rain and snow cells

/**
 * Rain falls from a 4 x 4 grid of cells snapped to the world over the camera. Each cell looks
 * down where its rain lands: its drops live just long enough to reach the ground, and a cell
 * over a roof shuts off (all of it when the camera is indoors, so nothing falls through the
 * barn roof in front of you; only when its middle is covered when outside, where the roof hides
 * what falls through it anyway). Cells ease on and off.
 */
const CELL = 22;
const GRID = 4;
const RAIN_FALL = 100;
const SNOW_FALL = 9;
const SNOW_DRAG = 1.2;
/** Where a cell's four samples sit, as fractions of a cell from its middle. */
const SAMPLES = [new Vector2(-0.25, -0.25), new Vector2(0.25, -0.25), new Vector2(-0.25, 0.25), new Vector2(0.25, 0.25)];

interface Cell {
  box: Part;
  e: ParticleEmitter;
  gx: number;
  gz: number;
  /** How many of the four samples are under a roof (0..4), and whether the middle is. */
  roofs: number;
  middleRoof: boolean;
  /** Surveyed since it last moved. */
  fresh: boolean;
  floor: number;
  on: number;
  life: number;
}

type Mode = 'rain' | 'snow';
const RAIN_TRANSPARENCY = new NumberSequence([
  new NumberSequenceKeypoint(0, 1),
  new NumberSequenceKeypoint(0.12, 0.35),
  new NumberSequenceKeypoint(1, 0.3),
]);
const SNOW_TRANSPARENCY = new NumberSequence([
  new NumberSequenceKeypoint(0, 1),
  new NumberSequenceKeypoint(0.1, 0.12),
  new NumberSequenceKeypoint(0.88, 0.12),
  new NumberSequenceKeypoint(1, 0.7),
]);

function configure(e: ParticleEmitter, mode: Mode): void {
  if (mode === 'rain') {
    e.Texture = TEX.streak;
    e.Color = new ColorSequence(FX.rain);
    e.Size = new NumberSequence(0.45);
    e.Transparency = RAIN_TRANSPARENCY;
    e.Orientation = Enum.ParticleOrientation.VelocityParallel;
    e.Squash = new NumberSequence(-3);
    e.SpreadAngle = new Vector2(1.5, 1.5);
    e.Rotation = new NumberRange(0, 0);
    e.RotSpeed = new NumberRange(0, 0);
    e.Drag = 0;
    e.Acceleration = Vector3.zero;
    e.LightEmission = 0.25;
  } else {
    e.Texture = TEX.flake;
    e.Color = new ColorSequence(new Color3(1, 1, 1));
    e.Size = new NumberSequence([new NumberSequenceKeypoint(0, 0.3, 0.08), new NumberSequenceKeypoint(1, 0.22, 0.06)]);
    e.Transparency = SNOW_TRANSPARENCY;
    e.Orientation = Enum.ParticleOrientation.FacingCamera;
    e.Squash = new NumberSequence(0);
    e.SpreadAngle = new Vector2(25, 25);
    e.Rotation = new NumberRange(0, 360);
    e.RotSpeed = new NumberRange(-60, 60);
    e.Drag = SNOW_DRAG;
    e.Speed = new NumberRange(6, 10);
    e.LightEmission = 0.1;
  }
  e.EmissionDirection = Enum.NormalId.Bottom;
}

// ---------------------------------------------------------------- start

export function startWorldFx(): void {
  let mode: Mode = state.GetAttribute('biome') === 'winter' ? 'snow' : 'rain';
  const cells: Cell[] = [];
  for (let i = 0; i < GRID * GRID; i++) {
    const box = bit(new Vector3(CELL, 1, CELL), new Color3());
    box.Transparency = 1;
    box.Name = 'CluckstormSky';
    const e = emitter(box, { texture: TEX.streak, color: FX.rain, size: 0.2, lifetime: [0.6, 0.6] });
    configure(e, mode);
    cells.push({ box, e, gx: math.huge, gz: math.huge, roofs: 0, middleRoof: false, fresh: false, floor: 0, on: 0, life: 0 });
  }

  /** In New Yolk City the streets are narrower than a cell, and walls are solid: only a cell that is all roof goes dry. */
  let streets = false;
  /** Look down at a cell's landing patch: roofs, and how far down the ground is. */
  const survey = (c: Cell, fromY: number) => {
    const cx = (c.gx + 0.5) * CELL;
    const cz = (c.gz + 0.5) * CELL;
    let roofs = 0;
    let floor = -math.huge;
    let anyGround = false;
    for (let k = 0; k < 5; k++) {
      const s = k < 4 ? SAMPLES[k] : Vector2.zero;
      const origin = new Vector3(cx + s.X * CELL, fromY, cz + s.Y * CELL);
      const hit = Workspace.Raycast(origin, DOWN, world());
      let roof = false;
      let y = fromY - 200;
      if (hit) {
        y = hit.Position.Y;
        if (streets) {
          // No terrain here: the drawing knows how high the street is.
          const gy = cityHeight(origin.X, origin.Z);
          if (y - gy > 6) roof = true;
          else y = gy;
        } else if (hit.Instance !== Workspace.Terrain) {
          // Something over the ground: a roof or canopy if there's real headroom under it.
          const t = Workspace.Raycast(origin, DOWN, terrainOnly);
          const gy = t ? t.Position.Y : y - 100;
          if (y - gy > 6) roof = true;
          else y = math.max(y, gy);
        }
      }
      if (k < 4 && roof) roofs++;
      if (k === 4) c.middleRoof = roof;
      if (!roof) {
        // The lowest open ground decides how far the drops fall, so they reach all of it.
        floor = anyGround ? math.min(floor, y) : y;
        anyGround = true;
      }
    }
    c.roofs = roofs;
    c.floor = anyGround ? floor : fromY - 200;
    c.fresh = true;
  };

  const debrisBox = bit(new Vector3(100, 10, 100), new Color3());
  debrisBox.Transparency = 1;
  debrisBox.Name = 'CluckstormGust';
  // Straw and leaves skittering along the ground before a storm wind (two emitters so each
  // bit keeps one colour instead of fading from straw into leaf).
  const debrisSpec = (color: Color3) => ({
    texture: TEX.chip, color, size: grow(0.45, 0.3),
    transparency: new NumberSequence([new NumberSequenceKeypoint(0, 1), new NumberSequenceKeypoint(0.12, 0.05), new NumberSequenceKeypoint(0.8, 0.1), new NumberSequenceKeypoint(1, 1)]),
    lifetime: [2.5, 3.5] as [number, number], speed: [0, 3] as [number, number], spread: 180, spin: [-400, 400] as [number, number], drag: 1.4,
  });
  const straw = emitter(debrisBox, debrisSpec(FX.straw));
  const leaves = emitter(debrisBox, debrisSpec(FX.leaf));
  for (const e of [straw, leaves]) {
    e.Shape = Enum.ParticleEmitterShape.Box;
    e.ShapeStyle = Enum.ParticleEmitterShapeStyle.Volume;
    e.Squash = new NumberSequence(0.6);
  }

  // Splashes that sit on the surface: a ripple lying flat on it and a crown of droplets.
  const splash = new Pool((at) => {
    const emit = kit(at, [
      [{ texture: TEX.ring, color: FX.rain, size: grow(0.15, 1.2), transparency: fade(0.35, 1), lifetime: [0.3, 0.4], speed: [0.05, 0.05], rot: [0, 0] }, 1],
      [{ texture: TEX.drop, color: FX.rain, size: 0.16, transparency: fade(0.15, 1), lifetime: [0.18, 0.3], speed: [4, 7], spread: 55, accel: new Vector3(0, -70, 0) }, 3],
    ]);
    for (const e of at.GetChildren())
      if (e.IsA('ParticleEmitter') && e.Texture === TEX.ring) e.Orientation = Enum.ParticleOrientation.VelocityPerpendicular;
    return emit;
  }, 16);

  let clock = 0;
  let shelterCheck = 0;
  let sheltered = false;
  let shelter = 0;
  let survey0 = 0;
  let surveyAt = 0;
  let splashDue = 0;
  let windAt = -1;
  RunService.RenderStepped.Connect((dt) => {
    clock += dt;
    const cam = camera();
    if (!cam) return;
    const pos = cam.CFrame.Position;
    const scale = fxScale();
    const look = currentLook();
    const night = currentNight();
    const precip = currentPrecip();
    const winter = state.GetAttribute('biome') === 'winter';
    streets = state.GetAttribute('cityMood') !== undefined;
    const wantMode: Mode = winter ? 'snow' : 'rain';
    if (wantMode !== mode) {
      mode = wantMode;
      for (const c of cells) {
        configure(c.e, mode);
        c.life = 0;
      }
    }
    const wind = Workspace.GlobalWind;
    const storm = smooth01((look.wind - 18) / 8);

    // Is the camera itself under a roof? Then the cells over that roof go off entirely.
    shelterCheck -= dt;
    if (shelterCheck <= 0) {
      shelterCheck = 0.3;
      lid = streets ? cityLid() : undefined;
      sheltered = Workspace.Raycast(pos, new Vector3(0, 80, 0), world()) !== undefined;
    }
    shelter = damp(shelter, sheltered ? 1 : 0, 4, dt);

    // How much is coming down: rain builds and dies with the weather; in winter grey skies drop
    // a few flakes and drizzle and storms turn into heavier snow.
    const amount = winter ? math.max(precip, smooth01((look.cover - 0.6) / 0.25) * 0.2) : look.wet;
    const snowing = mode === 'snow';
    const fall = snowing ? SNOW_FALL : RAIN_FALL;
    const hv = new Vector3(wind.X, 0, wind.Z).mul(snowing ? 0.75 : 0.9);
    const rate = (snowing ? 260 * amount : 900 * amount ** 1.6 * (streets ? 2 : 1)) * scale / (GRID * GRID);
    const top = pos.Y + (snowing ? 24 : 34);
    // Rain slants with the wind: tilt the boxes so they shoot straight along the fall.
    const dir = new Vector3(hv.X, -fall, hv.Z);
    const rainSpeed = dir.Magnitude;
    const upAxis = dir.Unit.mul(-1);
    const sideAxis = upAxis.Cross(new Vector3(0, 0, 1)).Unit;
    const updateWind = clock - windAt > 0.1;
    if (updateWind) windAt = clock;

    // Landing cells round the camera, snapped to the world so a cell's survey stays valid.
    const ix0 = math.floor(pos.X / CELL + 0.5) - GRID / 2;
    const iz0 = math.floor(pos.Z / CELL + 0.5) - GRID / 2;
    let surveys = 0;
    for (let i = 0; i < GRID; i++) {
      for (let j = 0; j < GRID; j++) {
        const c = cells[i * GRID + j];
        const gx = ix0 + i;
        const gz = iz0 + j;
        if (c.gx !== gx || c.gz !== gz) {
          c.gx = gx;
          c.gz = gz;
          c.fresh = false;
        }
        // Only look while something is falling (a row or two of cells at a time when moving).
        if (!c.fresh && amount > 0.01 && surveys < 8) {
          survey(c, pos.Y + 150);
          surveys++;
        }
        const covered = !c.fresh || (sheltered ? c.roofs > 0 || c.middleRoof : streets ? c.middleRoof && c.roofs >= 4 : c.middleRoof || c.roofs >= 3);
        c.on = damp(c.on, amount > 0.01 && !covered ? 1 : 0, 4, dt);
        const r = rate * c.on;
        if (r < 0.05) {
          c.e.Rate = 0;
          continue;
        }
        c.e.Rate = r;
        // Long enough to reach the ground; snow is slower and slides downwind as it goes.
        const drop = math.max(4, top - c.floor);
        const life = snowing ? math.clamp(drop / SNOW_FALL, 1, 7) : math.clamp(drop / RAIN_FALL + 0.02, 0.12, 1.4);
        if (math.abs(life - c.life) > 0.03) {
          c.life = life;
          c.e.Lifetime = snowing ? new NumberRange(life * 0.9, life) : new NumberRange(life, life);
        }
        const drift = hv.mul(snowing ? math.max(0, life - 1 / SNOW_DRAG) : life);
        const at = new Vector3((gx + 0.5) * CELL, top, (gz + 0.5) * CELL).sub(drift);
        if (snowing) {
          c.box.CFrame = new CFrame(at);
          if (updateWind) c.e.Acceleration = new Vector3(hv.X * SNOW_DRAG, -SNOW_FALL * SNOW_DRAG, hv.Z * SNOW_DRAG);
        } else {
          c.box.CFrame = CFrame.fromMatrix(at, sideAxis, upAxis);
          if (updateWind) c.e.Speed = new NumberRange(rainSpeed * 0.95, rainSpeed * 1.05);
        }
      }
    }
    // Refresh a cell's survey 20 times a second too, for new rounds and anything moved.
    if (amount > 0.01 && surveys === 0 && clock - surveyAt > 0.05) {
      surveyAt = clock;
      survey0 = (survey0 + 1) % cells.size();
      survey(cells[survey0], pos.Y + 150);
    }

    // Straw and leaves along the ground in a storm, blown past from upwind.
    const g = floorAt(pos.X, pos.Z, pos.Y + 20);
    const groundY = g ? g.Position.Y : pos.Y - 5;
    debrisBox.CFrame = new CFrame(new Vector3(pos.X - wind.X * 1.2, groundY + 5, pos.Z - wind.Z * 1.2));
    const debris = scale >= 0.5 ? 14 * storm * scale * (1 - shelter) : 0;
    straw.Rate = debris;
    leaves.Rate = winter ? 0 : debris * 0.7;
    if (updateWind) {
      const push = new Vector3(wind.X * 1.1 * 1.4, -2, wind.Z * 1.1 * 1.4);
      straw.Acceleration = push;
      leaves.Acceleration = push;
    }

    // Splashes on the ground in front of you, at a steady rate whatever the framerate.
    if (!snowing && look.wet > 0.05 && scale >= 0.5) {
      splashDue += dt * 70 * look.wet ** 1.2 * scale;
      const lookFlat = new Vector3(cam.CFrame.LookVector.X, 0, cam.CFrame.LookVector.Z);
      const ahead = lookFlat.Magnitude > 0.05 ? yawOf(lookFlat) : 0;
      while (splashDue >= 1) {
        splashDue -= 1;
        const a = ahead + (math.random() - 0.5) * 2.6;
        const d = 4 + math.random() * 34;
        const p = pos.add(forward(a).mul(d));
        const hit = floorAt(p.X, p.Z, pos.Y + 60);
        if (!hit) continue;
        // Lifted a hair off the surface so the flat ripple doesn't sink into it.
        const at = hit.Position.add(hit.Normal.mul(0.08));
        const big = hit.Material === Enum.Material.Water ? 1.6 : 1;
        splash.fire(CFrame.lookAt(at, at.add(hit.Normal)).mul(CFrame.Angles(-math.pi / 2, 0, 0)), big);
      }
    } else splashDue = 0;

    // Ambient life: fireflies come out over dusk and fade at dawn (not in snow, sheltering from
    // heavy rain); butterflies by day in fair weather; birds by day.
    const fair = 1 - smooth01(precip * 3);
    const bugsOut = winter ? 0 : night * (1 - smooth01((precip - 0.3) / 0.4));
    stepFireflies(dt, pos, clock, bugsOut);
    // None on the film set: one close to its camera is a dark shape hanging in front of the heroes.
    const fliesOut = winter || scale < 0.5 || cinemaStatus.stage ? 0 : (1 - night) * fair * (1 - smooth01((look.cover - 0.7) / 0.25) * 0.7);
    stepButterflies(dt, pos, clock, fliesOut);
    stepBirds(dt, pos, night);
  });
}
