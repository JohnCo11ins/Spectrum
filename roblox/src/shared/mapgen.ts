import { Rng } from './rng';
import { mountainHeight, mountainSurface, type Mountain } from './mountain';

/**
 * Seeded farm layouts. One number decides the hills and valleys, the creek and pond, the crop
 * fields, paths and slide lanes, where the barns, silos, coops, haystacks and trees go, the
 * spawns, objective sites, loot, the season, the time of day and the weather. The server builds
 * Terrain and props from this plan. Pure data: no Roblox APIs, so it runs in tests too.
 *
 * The ground is a height field (heightAt): rolling waves, gentle in the middle, rising into
 * wooded hills at the edge, with the slide lanes smoothed into it and the creek and pond cut
 * out of it. What the ground is made of comes from surfaceAt.
 */
export type PropKind =
  | 'barn'
  | 'silo'
  | 'coop'
  | 'homeBarn'
  | 'haystack'
  | 'windmill'
  | 'tree'
  | 'fence'
  | 'tractor'
  | 'farmhouse'
  | 'greenhouse'
  | 'combine'
  | 'truck'
  | 'scarecrow'
  | 'beehive'
  | 'arch'
  | 'clutter'
  | 'pond';
export type Weather = 'clear' | 'hazy' | 'overcast' | 'drizzle' | 'storm';
export type Biome = 'summer' | 'autumn' | 'winter' | 'spring';
export type Crop = 'wheat' | 'corn' | 'sunflower' | 'pumpkin';
/** What a patch of ground is made of; the terrain builder picks a material per season. */
export type Surface = 'grass' | 'lush' | 'worn' | 'soil' | 'path' | 'gravel' | 'mud' | 'rock' | 'slide';

/** Tree kinds (Prop.variant for 'tree'). */
export const TREE = { apple: 0, oak: 1, willow: 2, spruce: 3, pine: 4 } as const;
/** Fence styles (Prop.variant for 'fence'). */
export const FENCE = { rail: 0, picket: 1, wire: 2 } as const;
/** Hay (Prop.variant for small 'haystack' cover). */
export const BALE = { round: 0, square: 1 } as const;
/** Small cover (Prop.variant for 'clutter'). */
export const CLUTTER = {
  trough: 0,
  tank: 1,
  barrels: 2,
  crates: 3,
  wheelbarrow: 4,
  milk: 5,
  // Map objects plan 7.05: six more kinds so the farm repeats less.
  toolrack: 6,
  bucketstool: 7,
  cratestack: 8,
  farmsign: 9,
  haycart: 10,
  waterpump: 11,
} as const;
export const CLUTTER_KINDS = 12;

/** Ground levelled for a building: flat at `y` within `r`, blending back over 20 studs. */
export interface Pad {
  x: number;
  z: number;
  r: number;
  y: number;
}

/** A spot where background farm animals graze. */
export interface Pasture {
  x: number;
  z: number;
  kind: 'sheep' | 'goat' | 'duck';
}

const NAME_A = ['Clucky', 'Muddy', 'Sunny', 'Windy', 'Old Oak', 'Golden', 'Rooster', 'Buttercup', 'Thistle', 'Puddle', 'Barley', 'Honeybee', 'Turnip', 'Haywire'];
const NAME_B = ['Acres', 'Meadows', 'Hollow', 'Farm', 'Fields', 'Ridge', 'Bottom', 'Pastures', 'Croft', 'Orchard', 'Downs', 'Patch'];

export interface Prop {
  kind: PropKind;
  x: number;
  z: number;
  /** Yaw in radians. */
  yaw: number;
  scale: number;
  /** Which version of the prop (tree kind). */
  variant?: number;
}

export interface Spot {
  x: number;
  z: number;
  /** Height to stand at, where it isn't simply the ground (inside a home barn). */
  y?: number;
}

/** A point on a slide lane, with the height the lane is smoothed to there. */
export interface LanePoint {
  x: number;
  z: number;
  y: number;
}

/** A crop field: a rectangle centred on (x, z), `w` across the rows and `d` along them. */
export interface Field {
  x: number;
  z: number;
  yaw: number;
  w: number;
  d: number;
  crop: Crop;
}

/** A hedgerow or dry stone wall from (x1, z1) to (x2, z2). */
export interface Border {
  x1: number;
  z1: number;
  x2: number;
  z2: number;
  kind: 'hedge' | 'wall';
}

export interface Rock {
  x: number;
  z: number;
  /** 1 small, 2 medium, 3 boulder. */
  size: number;
  yaw: number;
}

export interface Patch {
  x: number;
  z: number;
  r: number;
}

export interface Pond {
  x: number;
  z: number;
  r: number;
  /** Ground height at the middle before digging; the water sits a little under it. */
  ground: number;
}

/** Something far outside the farm: a hill, the neighbours' farm, the town. */
export interface Backdrop {
  kind: 'hill' | 'farm' | 'town';
  x: number;
  z: number;
  yaw: number;
  scale: number;
}

/**
 * Home barns (capture the flag): each team starts inside a big barn, its golden egg on a stage.
 * In the barn's own frame (origin at the egg, facing -Z towards the middle of the map) the
 * walls run from HOME_BARN.front to HOME_BARN.back along Z and +-HOME_BARN.halfWidth along X.
 */
export const HOME_BARN = { halfWidth: 30, front: -30, back: 40, wall: 28, door: 30, doorHeight: 22, stage: 3 };

/** A point in a home barn's frame, in the world. */
export function homeBarnPoint(base: Spot, yaw: number, lx: number, lz: number): Spot {
  const c = math.cos(yaw);
  const s = math.sin(yaw);
  return { x: base.x + lx * c + lz * s, z: base.z - lx * s + lz * c };
}

/** The floor height of a home barn: the highest ground under it, so no hill pokes through. */
export function homeBarnFloor(plan: FarmPlan, base: Spot, yaw: number): number {
  let high = -math.huge;
  for (let lx = -HOME_BARN.halfWidth; lx <= HOME_BARN.halfWidth; lx += 10)
    for (let lz = HOME_BARN.front; lz <= HOME_BARN.back; lz += 10) {
      const w = homeBarnPoint(base, yaw, lx, lz);
      high = math.max(high, heightAt(plan, w.x, w.z));
    }
  return high;
}

export interface FarmPlan {
  seed: number;
  /** Half the side length of the square play area, in studs. */
  half: number;
  /** Clock time in hours (Lighting.ClockTime). */
  clock: number;
  weather: Weather;
  biome: Biome;
  props: Prop[];
  /** Spawn points per team; free-for-all modes use team 0's list... and every list. */
  spawns: Spot[][];
  hillSites: Spot[];
  /** Golden egg coop per team (two teams). */
  flagBases: Spot[];
  loot: Spot[];
  /** Height-field octaves, read by heightAt. */
  waves: Wave[];
  pond?: Pond;
  /** The creek's course, from the hills down into the pond. */
  creek: Spot[];
  /** Dirt paths joining the coops, barns, windmill, haystacks and pond. */
  paths: Spot[][];
  /** Smooth downhill runs for sliding. */
  lanes: LanePoint[][];
  fields: Field[];
  borders: Border[];
  rocks: Rock[];
  mud: Patch[];
  /** Flower clusters (and leaf piles in autumn). */
  flowers: Spot[];
  /** Plank bridges where a path crosses the creek (yaw along the path). */
  bridges: Prop[];
  /** The tree line along the hills at the edge (outside the play area proper). */
  rimTrees: Prop[];
  backdrop: Backdrop[];
  /** The farm's name, painted on the entrance arch. */
  name: string;
  /** Where sheep, goats and ducks wander. */
  pastures: Pasture[];
  /** Building sites levelled into the ground. */
  pads: Pad[];
  /** Chopper Hill (zombie survival): the ground is the mountain's, not the farm's (mountain.ts). */
  mountain?: Mountain;
}

export interface Wave {
  ax: number;
  az: number;
  phase: number;
  amp: number;
}

export interface FarmOptions {
  half?: number;
  teams?: number;
  spawnsPerTeam?: number;
  /** Capture the flag: home barns at the egg bases instead of coops, and spawns inside them. */
  homeBarns?: boolean;
  /** Force a season (tests, the Studio seed browser). */
  biome?: Biome;
  /** Loot spots scattered in the open (more for the 64-animal Barnyard War). */
  loot?: number;
}

// ---------------------------------------------------------------- noise and geometry

function fract(x: number): number {
  return x - math.floor(x);
}

function hash(i: number, j: number, seed: number): number {
  return fract(math.sin(i * 127.1 + j * 311.7 + seed * 0.0137) * 43758.5453);
}

function smooth(t: number): number {
  return t * t * (3 - 2 * t);
}

/** Smooth value noise in [0, 1], one cell per `scale` studs. */
export function noise2(seed: number, x: number, z: number, scale: number): number {
  const fx = x / scale;
  const fz = z / scale;
  const i = math.floor(fx);
  const j = math.floor(fz);
  const u = smooth(fx - i);
  const v = smooth(fz - j);
  const a = hash(i, j, seed);
  const b = hash(i + 1, j, seed);
  const c = hash(i, j + 1, seed);
  const d = hash(i + 1, j + 1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

function smoothstep(a: number, b: number, x: number): number {
  return smooth(math.clamp((x - a) / (b - a), 0, 1));
}

/** Distance from (x, z) to a polyline, and where along the nearest segment (0..n-1 as a float). */
function nearest(pts: readonly Spot[], x: number, z: number): [number, number] {
  let best = math.huge;
  let at = 0;
  for (let i = 0; i < pts.size() - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len2 = dx * dx + dz * dz;
    const t = len2 > 0 ? math.clamp(((x - a.x) * dx + (z - a.z) * dz) / len2, 0, 1) : 0;
    const px = a.x + dx * t - x;
    const pz = a.z + dz * t - z;
    const d2 = px * px + pz * pz;
    if (d2 < best) {
      best = d2;
      at = i + t;
    }
  }
  return [math.sqrt(best), at];
}

/** Distance to a polyline, or huge if the point is outside its box grown by `margin`. */
function near(pts: readonly Spot[], x: number, z: number, margin: number): number {
  if (pts.size() < 2) return math.huge;
  let x0 = math.huge;
  let x1 = -math.huge;
  let z0 = math.huge;
  let z1 = -math.huge;
  for (const p of pts) {
    x0 = math.min(x0, p.x);
    x1 = math.max(x1, p.x);
    z0 = math.min(z0, p.z);
    z1 = math.max(z1, p.z);
  }
  if (x < x0 - margin || x > x1 + margin || z < z0 - margin || z > z1 + margin) return math.huge;
  return nearest(pts, x, z)[0];
}

/** Whether (x, z) is inside a field, grown by `margin` studs. */
function inField(f: Field, x: number, z: number, margin: number): boolean {
  const c = math.cos(f.yaw);
  const s = math.sin(f.yaw);
  const dx = x - f.x;
  const dz = z - f.z;
  const lx = dx * c - dz * s;
  const lz = dx * s + dz * c;
  return math.abs(lx) <= f.w / 2 + margin && math.abs(lz) <= f.d / 2 + margin;
}

/** A field's corner in the world (sx, sz are -1 or 1). */
export function fieldCorner(f: Field, sx: number, sz: number): Spot {
  return fieldPoint(f, (sx * f.w) / 2, (sz * f.d) / 2);
}

/** A point in a field's own frame (lx across the rows, lz along them), in the world. */
export function fieldPoint(f: Field, lx: number, lz: number): Spot {
  const c = math.cos(f.yaw);
  const s = math.sin(f.yaw);
  return { x: f.x + lx * c + lz * s, z: f.z - lx * s + lz * c };
}

// ---------------------------------------------------------------- height

/** The rolling hills and the rise at the edge, before the lanes, creek and pond change them. */
function baseHeight(plan: FarmPlan, x: number, z: number): number {
  let h = 0;
  for (const w of plan.waves) h += math.sin(x * w.ax + z * w.az + w.phase) * w.amp;
  // A rounded square, so the hills at the edge curve round the corners.
  const ax = math.abs(x) / plan.half;
  const az = math.abs(z) / plan.half;
  const edge = math.sqrt(math.sqrt(ax * ax * ax * ax + az * az * az * az));
  if (edge > 0.78) {
    // Wooded hills: they keep animals in and frame the farm without a hard wall.
    const t = smoothstep(0.78, 1.25, edge);
    const bumps = noise2(plan.seed + 7, x, z, 110) * 0.6 + noise2(plan.seed + 8, x, z, 45) * 0.4;
    h += t * (62 + bumps * 38);
  }
  return 24 + h;
}

/** Ground height at (x, z), in studs above the base plane. */
export function heightAt(plan: FarmPlan, x: number, z: number): number {
  if (plan.mountain) return mountainHeight(plan.seed, plan.mountain.ridge, x, z, plan.mountain.crags);
  let h = baseHeight(plan, x, z);
  // Slide lanes: blend the ground towards the lane's smooth downhill profile.
  for (const lane of plan.lanes) {
    const d = near(lane, x, z, 24);
    if (d > 22) continue;
    const [, at] = nearest(lane, x, z);
    const i = math.min(math.floor(at), lane.size() - 2);
    const t = at - i;
    const y = lane[i].y + (lane[i + 1].y - lane[i].y) * t;
    const w = 1 - smoothstep(8, 22, d);
    h += (y - h) * w;
  }
  // The creek: a channel with sloping banks.
  const c = near(plan.creek, x, z, 14);
  if (c < 13) h -= 4.5 * (1 - smoothstep(2, 13, c));
  // The pond: level ground round it and a bowl in the middle.
  const p = plan.pond;
  if (p) {
    const dx = x - p.x;
    const dz = z - p.z;
    const d = math.sqrt(dx * dx + dz * dz);
    if (d < p.r + 24) {
      h += (p.ground - h) * (1 - smoothstep(p.r, p.r + 24, d));
      if (d < p.r) h -= 8 * (1 - smooth(d / p.r));
    }
  }
  // Building sites: levelled so nothing sits half in a hillside.
  for (const pad of plan.pads) {
    const dx = x - pad.x;
    const dz = z - pad.z;
    const reach = pad.r + 20;
    if (dx * dx + dz * dz > reach * reach) continue;
    const d = math.sqrt(dx * dx + dz * dz);
    h += (pad.y - h) * (1 - smoothstep(pad.r, reach, d));
  }
  return h;
}

/** The water surface at (x, z) if the creek or pond is there. */
export function waterLevel(plan: FarmPlan, x: number, z: number): number | undefined {
  const p = plan.pond;
  if (p) {
    const dx = x - p.x;
    const dz = z - p.z;
    if (dx * dx + dz * dz < (p.r + 2) * (p.r + 2)) return p.ground - 1.5;
  }
  const c = near(plan.creek, x, z, 8);
  if (c < 6) return baseHeight(plan, x, z) - 1.6;
  return undefined;
}

/** Steepest slope near (x, z), in degrees, sampled across `step` studs. */
export function slopeAt(plan: FarmPlan, x: number, z: number, step = 4): number {
  const dx = (heightAt(plan, x + step, z) - heightAt(plan, x - step, z)) / (2 * step);
  const dz = (heightAt(plan, x, z + step) - heightAt(plan, x, z - step)) / (2 * step);
  return slopeOf(dx, dz);
}

/** Slope in degrees from the height's rise per stud along x and z. */
export function slopeOf(dx: number, dz: number): number {
  return math.deg(math.atan(math.sqrt(dx * dx + dz * dz)));
}

/**
 * What the ground at (x, z) is made of, given its height and slope (passed in, so the terrain
 * builder can use a grid it already has).
 */
export function surfaceAt(plan: FarmPlan, x: number, z: number, h: number, slope: number): Surface {
  if (plan.mountain) return mountainSurface(plan, x, z, slope);
  for (const f of plan.fields) if (inField(f, x, z, 1)) return 'soil';
  if (near(plan.creek, x, z, 10) < 8) return 'gravel';
  const p = plan.pond;
  if (p) {
    const dx = x - p.x;
    const dz = z - p.z;
    if (dx * dx + dz * dz < (p.r + 5) * (p.r + 5)) return 'mud';
  }
  for (const m of plan.mud) {
    const dx = x - m.x;
    const dz = z - m.z;
    // A ragged edge from noise.
    const r = m.r * (0.75 + noise2(plan.seed + 3, x, z, 9) * 0.5);
    if (dx * dx + dz * dz < r * r) return 'mud';
  }
  let path = math.huge;
  for (const pts of plan.paths) path = math.min(path, near(pts, x, z, 8));
  if (path < 3.5 + noise2(plan.seed + 4, x, z, 7) * 1.5) return 'path';
  if (path < 6) return 'worn';
  for (const lane of plan.lanes) if (near(lane, x, z, 8) < 7) return 'slide';
  if (slope > 38) return 'rock';
  if (slope > 30) return 'worn';
  // Lush grass gathers in the low ground and in patches.
  const low = h < 22 + (noise2(plan.seed + 5, x, z, 60) - 0.5) * 8;
  if (low || noise2(plan.seed + 6, x, z, 45) > 0.72) return 'lush';
  return 'grass';
}

// ---------------------------------------------------------------- planning helpers

// Mostly clear or hazy (the best light); grey and wet skies now and then, for variety.
const WEATHERS: Weather[] = ['clear', 'clear', 'clear', 'clear', 'clear', 'hazy', 'hazy', 'hazy', 'overcast', 'drizzle', 'storm'];
// Mostly daytime; now and then a pre-dawn or moonlit round (lit to stay fightable).
/** How far out the egg heist barns sit, as a share of the inner farm (other modes: 0.85). */
const EGG_BASE_REACH = 0.68;
// Mostly low sun, which looks best: long shadows and warm, backlit grass. 4 of 11 golden hour,
// 3 dawn and early morning, 1 mid-morning, 1 midday and 2 moonlit nights.
const CLOCKS = [6.2, 6.8, 7.6, 9, 12.5, 16.3, 17, 17.4, 17.8, 20.3, 20.6];
const BIOMES: Biome[] = ['summer', 'summer', 'summer', 'summer', 'autumn', 'autumn', 'spring', 'spring', 'winter', 'winter'];
const CROPS: Record<Biome, Crop[]> = {
  summer: ['wheat', 'corn', 'sunflower', 'pumpkin', 'wheat', 'corn'],
  autumn: ['pumpkin', 'corn', 'wheat', 'pumpkin'],
  spring: ['wheat', 'sunflower', 'wheat', 'corn'],
  winter: ['wheat', 'pumpkin'],
};
/** How far a prop's footprint reaches, for keeping spawns and other things clear of it. */
const FOOTPRINT: Partial<Record<PropKind, number>> = {
  barn: 36,
  silo: 12,
  coop: 14,
  homeBarn: 50,
  haystack: 8,
  windmill: 12,
  tree: 6,
  fence: 18,
  tractor: 8,
  farmhouse: 24,
  greenhouse: 16,
  combine: 13,
  truck: 9,
  scarecrow: 3,
  beehive: 3,
  arch: 10,
  clutter: 5,
};

function far(spots: Spot[], x: number, z: number, gap: number): boolean {
  for (const s of spots) {
    const dx = s.x - x;
    const dz = s.z - z;
    if (dx * dx + dz * dz < gap * gap) return false;
  }
  return true;
}

/** Scatter up to `count` spots inside `half`, each at least `gap` from `taken` and each other. */
function scatter(
  rng: Rng,
  taken: Spot[],
  count: number,
  half: number,
  gap: number,
  ok?: (x: number, z: number) => boolean,
  tries = 40,
): Spot[] {
  const out: Spot[] = [];
  for (let i = 0; i < count; i++) {
    for (let t = 0; t < tries; t++) {
      const x = rng.range(-half, half);
      const z = rng.range(-half, half);
      if (far(taken, x, z, gap) && far(out, x, z, gap) && (!ok || ok(x, z))) {
        out.push({ x, z });
        break;
      }
    }
  }
  return out;
}

/** Distance from (x, z) to the creek, lanes and pond: the features nothing should sit on. */
function featureGap(plan: FarmPlan, x: number, z: number): number {
  let d = near(plan.creek, x, z, 60);
  for (const lane of plan.lanes) d = math.min(d, near(lane, x, z, 60));
  const p = plan.pond;
  if (p) {
    const dx = x - p.x;
    const dz = z - p.z;
    d = math.min(d, math.sqrt(dx * dx + dz * dz) - p.r);
  }
  return d;
}

function pathGap(plan: FarmPlan, x: number, z: number): number {
  let d = math.huge;
  for (const pts of plan.paths) d = math.min(d, near(pts, x, z, 60));
  return d;
}

/** A wavy line from a to b through `n` points, bending sideways by up to `wobble` studs. */
function wavy(rng: Rng, a: Spot, b: Spot, n: number, wobble: number): Spot[] {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const len = math.sqrt(dx * dx + dz * dz);
  const nx = len > 0 ? -dz / len : 0;
  const nz = len > 0 ? dx / len : 0;
  const phase = rng.range(0, math.pi * 2);
  const turns = rng.range(1, 2.2);
  const out: Spot[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    // Ends stay put; the middle bends.
    const bend = math.sin(t * math.pi * turns + phase) * wobble * math.sin(t * math.pi);
    out.push({ x: a.x + dx * t + nx * bend, z: a.z + dz * t + nz * bend });
  }
  return out;
}

/** Points along a polyline every `step` studs (for keeping things off it). */
function along(pts: Spot[], step: number): Spot[] {
  const out: Spot[] = [];
  for (let i = 0; i < pts.size() - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const len = math.sqrt((b.x - a.x) * (b.x - a.x) + (b.z - a.z) * (b.z - a.z));
    const n = math.max(1, math.floor(len / step));
    for (let k = 0; k < n; k++) out.push({ x: a.x + ((b.x - a.x) * k) / n, z: a.z + ((b.z - a.z) * k) / n });
  }
  if (pts.size() > 0) out.push(pts[pts.size() - 1]);
  return out;
}

/** A slide lane from a high point, stepping down the steepest way, smoothed into one long run. */
function planLane(plan: FarmPlan, rng: Rng, start: Spot, inner: number): LanePoint[] {
  const pts: LanePoint[] = [];
  let x = start.x;
  let z = start.z;
  let hx = 0;
  let hz = 0;
  for (let i = 0; i < 16; i++) {
    const h = baseHeight(plan, x, z);
    pts.push({ x, z, y: h });
    const e = 6;
    let gx = (baseHeight(plan, x + e, z) - baseHeight(plan, x - e, z)) / (2 * e);
    let gz = (baseHeight(plan, x, z + e) - baseHeight(plan, x, z - e)) / (2 * e);
    const g = math.sqrt(gx * gx + gz * gz);
    if (g < 0.02 && i > 4) break;
    if (g > 0) {
      gx /= g;
      gz /= g;
    }
    // Downhill with some momentum, so the lane curves rather than zigzags.
    hx = hx * 0.55 - gx * 0.45;
    hz = hz * 0.55 - gz * 0.45;
    const hl = math.sqrt(hx * hx + hz * hz);
    if (hl < 0.01) break;
    x += (hx / hl) * 26;
    z += (hz / hl) * 26;
    if (math.abs(x) > inner || math.abs(z) > inner) break;
  }
  // Always downhill, then smoothed, so the run never kicks up.
  for (let i = 1; i < pts.size(); i++) pts[i].y = math.min(pts[i].y, pts[i - 1].y - 0.8);
  for (let pass = 0; pass < 2; pass++)
    for (let i = 1; i < pts.size() - 1; i++) pts[i].y = (pts[i - 1].y + pts[i].y * 2 + pts[i + 1].y) / 4;
  return pts;
}

/** A landmark tall enough to see across the farm (its top, roughly, in studs). */
function landmarkTop(p: Prop): number {
  if (p.kind === 'silo') return 46 * p.scale;
  if (p.kind === 'windmill') return 52;
  if (p.kind === 'barn') return 36 * p.scale;
  if (p.kind === 'homeBarn') return 36;
  if (p.kind === 'farmhouse') return 32;
  return 0;
}

/** Whether the top of `p` can be seen from eye height at (x, z), over the hills. */
function canSee(plan: FarmPlan, x: number, z: number, p: Prop): boolean {
  const top = landmarkTop(p);
  if (top <= 0) return false;
  const dx = p.x - x;
  const dz = p.z - z;
  const dist = math.sqrt(dx * dx + dz * dz);
  if (dist > 520) return false;
  const eye = heightAt(plan, x, z) + 6;
  const goal = heightAt(plan, p.x, p.z) + top;
  const steps = math.max(2, math.floor(dist / 15));
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const line = eye + (goal - eye) * t;
    if (heightAt(plan, x + dx * t, z + dz * t) > line) return false;
  }
  return true;
}

/** Spawn rules: not in water, not on a steep slope, not inside a prop, field or creek. */
export function spawnOk(plan: FarmPlan, x: number, z: number): boolean {
  if (waterLevel(plan, x, z) !== undefined) return false;
  if (slopeAt(plan, x, z, 4) > 22) return false;
  if (featureGap(plan, x, z) < 10) return false;
  for (const f of plan.fields) if (inField(f, x, z, 4)) return false;
  for (const p of plan.props) {
    const r = (FOOTPRINT[p.kind] ?? 6) * (p.kind === 'haystack' && p.scale > 2 ? 1.6 : p.scale);
    const dx = p.x - x;
    const dz = p.z - z;
    if (dx * dx + dz * dz < (r + 4) * (r + 4)) return false;
  }
  return true;
}

/** Nudge a spawn to the nearest safe spot, spiralling out. */
function safeSpot(plan: FarmPlan, s: Spot, limit: number): Spot {
  if (spawnOk(plan, s.x, s.z)) return s;
  for (let r = 6; r <= 90; r += 6)
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * math.pi * 2 + r;
      const x = s.x + math.cos(a) * r;
      const z = s.z + math.sin(a) * r;
      if (math.abs(x) < limit && math.abs(z) < limit && spawnOk(plan, x, z)) return { x, z };
    }
  return s;
}

// ---------------------------------------------------------------- the plan

/** Level a building site: flat at the ground's middle height within `r`. */
function level(plan: FarmPlan, x: number, z: number, r: number): void {
  let y = 0;
  for (const [dx, dz] of [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]]) y += heightAt(plan, x + dx * 0.7, z + dz * 0.7);
  plan.pads.push({ x, z, r, y: y / 5 });
}

export function planFarm(seed: number, opts: FarmOptions = {}): FarmPlan {
  const half = opts.half ?? 600;
  const teams = math.max(1, opts.teams ?? 2);
  const perTeam = opts.spawnsPerTeam ?? 8;
  const rng = new Rng(seed);

  const waves: Wave[] = [];
  for (let i = 0; i < 5; i++) {
    // Amplitude follows wavelength so no octave is steeper than about 10 degrees.
    const wavelength = rng.range(220, 560) / (i + 1);
    const angle = rng.range(0, math.pi * 2);
    const k = (math.pi * 2) / wavelength;
    waves.push({
      ax: math.cos(angle) * k,
      az: math.sin(angle) * k,
      phase: rng.range(0, math.pi * 2),
      amp: wavelength * 0.03,
    });
  }

  const clock = rng.pick(CLOCKS) + rng.range(-0.3, 0.3);
  const weather = rng.pick(WEATHERS);
  const biome = opts.biome ?? rng.pick(BIOMES);
  const plan: FarmPlan = {
    seed,
    half,
    clock,
    weather,
    biome,
    props: [],
    spawns: [],
    hillSites: [],
    flagBases: [],
    loot: [],
    waves,
    creek: [],
    paths: [],
    lanes: [],
    fields: [],
    borders: [],
    rocks: [],
    mud: [],
    flowers: [],
    bridges: [],
    rimTrees: [],
    backdrop: [],
    name: '',
    pastures: [],
    pads: [],
  };
  const inner = half * 0.78;
  const taken: Spot[] = [];

  // Two coops on opposite sides: golden egg bases, also each team's home.
  const axis = rng.range(0, math.pi * 2);
  for (let t = 0; t < 2; t++) {
    const a = axis + t * math.pi;
    // Egg heists have the barns closer in: at the usual distance a carrier had nearly 50 seconds
    // to run home and was nearly always caught (QA, Dec 2026: 2 captures in 9 minutes).
    const out = inner * (opts.homeBarns ? EGG_BASE_REACH : 0.85);
    const base = { x: math.cos(a) * out, z: math.sin(a) * out };
    plan.flagBases.push(base);
    plan.props.push({ kind: opts.homeBarns ? 'homeBarn' : 'coop', x: base.x, z: base.z, yaw: a + math.pi, scale: 1 });
    if (!opts.homeBarns) {
      // Level the yard: the egg pad in front and the coop behind it.
      const bx = base.x + math.sin(a + math.pi) * 10;
      const bz = base.z + math.cos(a + math.pi) * 10;
      level(plan, bx, bz, 24);
    }
    taken.push(base);
  }

  // The pond, in fairly low ground off to one side of the coops' line.
  {
    let best: Spot | undefined;
    let bestH = math.huge;
    for (let i = 0; i < 24; i++) {
      const a = axis + math.pi / 2 + (rng.next() < 0.5 ? 0 : math.pi) + rng.range(-0.7, 0.7);
      const r = rng.range(0.2, 0.55) * inner;
      const x = math.cos(a) * r;
      const z = math.sin(a) * r;
      const h = baseHeight(plan, x, z);
      if (h < bestH && far(taken, x, z, 140)) {
        best = { x, z };
        bestH = h;
      }
    }
    if (best) {
      const r = rng.range(26, 40);
      plan.pond = { x: best.x, z: best.z, r, ground: bestH };
      plan.props.push({ kind: 'pond', x: best.x, z: best.z, yaw: 0, scale: r / 34 });
      taken.push(best);
    }
  }

  // The creek: from the hills at the edge, winding down into the pond.
  if (plan.pond) {
    const p = plan.pond;
    const away = math.atan2(p.z, p.x) + rng.range(-0.6, 0.6);
    const start = { x: math.cos(away) * half * 0.9, z: math.sin(away) * half * 0.9 };
    const toPond = math.atan2(start.z - p.z, start.x - p.x);
    const mouth = { x: p.x + math.cos(toPond) * (p.r - 4), z: p.z + math.sin(toPond) * (p.r - 4) };
    plan.creek = wavy(rng, start, mouth, 14, rng.range(25, 50));
  }

  // Slide lanes from the highest inner ground, steepest way down.
  {
    const starts: Spot[] = [];
    for (let n = 0; n < 3; n++) {
      let best: Spot | undefined;
      let bestH = -math.huge;
      for (let i = 0; i < 40; i++) {
        const x = rng.range(-inner * 0.85, inner * 0.85);
        const z = rng.range(-inner * 0.85, inner * 0.85);
        const h = baseHeight(plan, x, z);
        if (h > bestH && far(taken, x, z, 90) && far(starts, x, z, 220) && featureGap(plan, x, z) > 50) {
          best = { x, z };
          bestH = h;
        }
      }
      if (!best) continue;
      const lane = planLane(plan, rng, best, inner);
      // A lane only earns its place if it drops a fair way.
      if (lane.size() >= 5 && lane[0].y - lane[lane.size() - 1].y > 12) {
        plan.lanes.push(lane);
        starts.push(best);
      }
    }
  }
  const featureFree = (gap: number) => (x: number, z: number) => featureGap(plan, x, z) > gap;

  // Landmarks: a barn or two, silos beside them, a windmill on high ground.
  const barns = scatter(rng, taken, rng.int(1, 2), inner * 0.6, 160, featureFree(40));
  for (const b of barns) {
    const yaw = rng.range(0, math.pi * 2);
    const scale = rng.range(0.9, 1.2);
    plan.props.push({ kind: 'barn', x: b.x, z: b.z, yaw, scale });
    level(plan, b.x, b.z, 36 * scale);
    plan.props.push({
      kind: 'silo',
      x: b.x + math.cos(yaw) * 55,
      z: b.z + math.sin(yaw) * 55,
      yaw: 0,
      scale: rng.range(0.9, 1.3),
    });
    // The silo stands on its own level patch too, or a hillside swallows one side of it.
    level(plan, b.x + math.cos(yaw) * 55, b.z + math.sin(yaw) * 55, 10);
    taken.push(b);
  }
  // The homestead: a farmhouse beside the first barn, a greenhouse in its garden, and the
  // entrance arch with the farm's name on its drive.
  plan.name = `${NAME_A[rng.int(0, NAME_A.size() - 1)]} ${NAME_B[rng.int(0, NAME_B.size() - 1)]}`;
  if (barns.size() > 0) {
    const b = barns[0];
    for (let t = 0; t < 16; t++) {
      const a = rng.range(0, math.pi * 2);
      const x = b.x + math.cos(a) * 85;
      const z = b.z + math.sin(a) * 85;
      if (math.abs(x) > inner * 0.8 || math.abs(z) > inner * 0.8) continue;
      if (featureGap(plan, x, z) < 40 || !far(taken, x, z, 70) || slopeAt(plan, x, z, 20) > 12) continue;
      // Facing the middle of the farm.
      const yaw = math.atan2(x, z);
      plan.props.push({ kind: 'farmhouse', x, z, yaw, scale: 1 });
      level(plan, x, z, 24);
      taken.push({ x, z });
      // Well clear of the house: the ready-made farmhouse's eaves and porch reach further than
      // its walls, and at 42 the greenhouse's roof poked into them (playtest #92).
      const gx = x + math.cos(yaw) * 54;
      const gz = z - math.sin(yaw) * 54;
      if (featureGap(plan, gx, gz) > 20 && far(taken, gx, gz, 30)) {
        plan.props.push({ kind: 'greenhouse', x: gx, z: gz, yaw, scale: 1 });
        level(plan, gx, gz, 18);
        taken.push({ x: gx, z: gz });
      }
      const ax = x - math.sin(yaw) * 55;
      const az = z - math.cos(yaw) * 55;
      // Clear of the barns too, or the arch can stand right against a barn wall (map objects 8).
      if (featureGap(plan, ax, az) > 14 && far(taken, ax, az, 48)) {
        plan.props.push({ kind: 'arch', x: ax, z: az, yaw, scale: 1 });
        // Level under the sign, so both posts stand on the ground rather than one sunk in it.
        level(plan, ax, az, 12);
        taken.push({ x: ax, z: az });
      }
      break;
    }
  }
  let best = { x: 0, z: 0 };
  let bestH = -math.huge;
  for (let i = 0; i < 30; i++) {
    const x = rng.range(-inner, inner);
    const z = rng.range(-inner, inner);
    const h = heightAt(plan, x, z);
    if (h > bestH && far(taken, x, z, 90) && featureGap(plan, x, z) > 30) {
      best = { x, z };
      bestH = h;
    }
  }
  plan.props.push({ kind: 'windmill', x: best.x, z: best.z, yaw: rng.range(0, math.pi * 2), scale: 1 });
  level(plan, best.x, best.z, 12);
  taken.push(best);

  // King of the Haystack sites: big haystacks spread across the farm.
  plan.hillSites = scatter(rng, taken, 5, inner * 0.85, 140, featureFree(30));
  for (const h of plan.hillSites) {
    plan.props.push({ kind: 'haystack', x: h.x, z: h.z, yaw: rng.range(0, math.pi * 2), scale: 2.2 });
    // A flat site, so the round tiers and their bale steps don't sink into the uphill side.
    level(plan, h.x, h.z, 20);
    taken.push(h);
  }

  // Dirt paths: a tree joining the coops, barns, windmill, haystacks and pond, each place to its
  // nearest already-joined neighbour.
  {
    const stops: Spot[] = [...plan.flagBases];
    for (const p of plan.props) if (p.kind === 'barn' || p.kind === 'windmill') stops.push({ x: p.x, z: p.z });
    for (const h of plan.hillSites) stops.push(h);
    if (plan.pond) stops.push({ x: plan.pond.x, z: plan.pond.z });
    const joined: Spot[] = [stops[0]];
    const left = stops.filter((_, i) => i > 0);
    while (left.size() > 0) {
      let bi = 0;
      let bj = 0;
      let bd = math.huge;
      for (let i = 0; i < left.size(); i++)
        for (let j = 0; j < joined.size(); j++) {
          const dx = left[i].x - joined[j].x;
          const dz = left[i].z - joined[j].z;
          const d = dx * dx + dz * dz;
          if (d < bd) {
            bd = d;
            bi = i;
            bj = j;
          }
        }
      const a = left[bi];
      const b = joined[bj];
      const len = math.sqrt(bd);
      plan.paths.push(wavy(rng, b, a, math.max(3, math.floor(len / 40)), math.min(30, len * 0.08)));
      joined.push(a);
      left.remove(bi);
    }
  }

  // Bridges where paths cross the creek.
  for (const pts of plan.paths)
    for (let i = 0; i < pts.size() - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      // Sample the segment for the closest approach to the creek.
      for (let k = 0; k <= 8; k++) {
        const x = a.x + ((b.x - a.x) * k) / 8;
        const z = a.z + ((b.z - a.z) * k) / 8;
        if (near(plan.creek, x, z, 8) < 3 && far(plan.bridges, x, z, 40)) {
          plan.bridges.push({ kind: 'fence', x, z, yaw: math.atan2(b.x - a.x, b.z - a.z), scale: 1 });
          break;
        }
      }
    }

  // Crop fields on gentle ground, clear of paths, features and buildings.
  const pathPoints: Spot[] = [];
  for (const pts of plan.paths) for (const s of along(pts, 12)) pathPoints.push(s);
  {
    const crops = CROPS[biome];
    const want = biome === 'winter' ? rng.int(2, 3) : rng.int(4, 6);
    for (let n = 0; n < want; n++) {
      for (let t = 0; t < 60; t++) {
        const crop = crops[(n + rng.int(0, 1)) % crops.size()];
        const big = crop === 'wheat' || crop === 'corn';
        const w = big ? rng.range(56, 84) : rng.range(36, 50);
        const d = big ? rng.range(44, 64) : rng.range(30, 40);
        const x = rng.range(-inner * 0.85, inner * 0.85);
        const z = rng.range(-inner * 0.85, inner * 0.85);
        const reach = math.sqrt(w * w + d * d) / 2;
        if (!far(taken, x, z, reach + 24) || featureGap(plan, x, z) < reach + 10) continue;
        if (pathGap(plan, x, z) < reach + 6) continue;
        let flat = true;
        for (const f of plan.fields) {
          const dx = f.x - x;
          const dz = f.z - z;
          if (dx * dx + dz * dz < (reach + 30) * (reach + 30)) flat = false;
        }
        if (!flat) continue;
        const field: Field = { x, z, yaw: rng.range(0, math.pi), w, d, crop };
        for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, 0]]) {
          const c = fieldPoint(field, (sx * w) / 2, (sz * d) / 2);
          if (slopeAt(plan, c.x, c.z, 6) > 17) flat = false;
        }
        if (!flat) continue;
        plan.fields.push(field);
        taken.push({ x, z });
        // Hedges or stone walls on two or three sides, the rest left open to run in.
        const sides: [number, number, number, number][] = [
          [-1, -1, 1, -1],
          [1, -1, 1, 1],
          [1, 1, -1, 1],
          [-1, 1, -1, -1],
        ];
        const skip = rng.int(0, 3);
        const skip2 = rng.next() < 0.5 ? (skip + 2) % 4 : -1;
        const kind: Border['kind'] = rng.next() < (biome === 'autumn' || biome === 'winter' ? 0.65 : 0.3) ? 'wall' : 'hedge';
        sides.forEach(([ax, az, bx, bz], i) => {
          if (i === skip || i === skip2) return;
          const a = fieldCorner(field, ax, az);
          const b = fieldCorner(field, bx, bz);
          // Pulled out a little from the crop.
          const ox = ((a.x + b.x) / 2 - x) * 0.06;
          const oz = ((a.z + b.z) / 2 - z) * 0.06;
          plan.borders.push({ x1: a.x + ox, z1: a.z + oz, x2: b.x + ox, z2: b.z + oz, kind });
        });
        break;
      }
    }
  }
  const clearOfFields = (x: number, z: number, m: number) => plan.fields.every((f) => !inField(f, x, z, m));

  // Scarecrows watch over a few of the fields.
  plan.fields.forEach((f, i) => {
    if (i < 3) plan.props.push({ kind: 'scarecrow', x: f.x, z: f.z, yaw: f.yaw + rng.range(-0.6, 0.6), scale: 1, variant: rng.int(0, 3) });
  });

  // Odds and ends round each barn: troughs, barrels, crates, milk cans, a wheelbarrow.
  for (const p of [...plan.props])
    if (p.kind === 'barn' || p.kind === 'farmhouse')
      for (let k = 0; k < 3; k++) {
        const a = p.yaw + (k - 1) * 0.9 + math.pi / 2 + (k % 2) * math.pi;
        const r = (p.kind === 'barn' ? 42 : 30) * p.scale + rng.range(0, 6);
        const x = p.x + math.cos(a) * r;
        const z = p.z + math.sin(a) * r;
        if (featureGap(plan, x, z) < 8 || pathGap(plan, x, z) < 5 || !clearOfFields(x, z, 4)) continue;
        plan.props.push({ kind: 'clutter', variant: rng.int(0, CLUTTER_KINDS - 1), x, z, yaw: rng.range(0, math.pi * 2), scale: 1 });
      }

  // Cover spread evenly over the open ground (plan 6.22): every piece keeps a fair gap from the
  // next, clear of water, lanes, paths, fields and the objectives.
  const objectives = [...plan.flagBases, ...plan.hillSites];
  for (const s of scatter(rng, taken, 34, inner, 36, (x, z) => featureGap(plan, x, z) > 12 && pathGap(plan, x, z) > 10 && clearOfFields(x, z, 10) && far(objectives, x, z, 40))) {
    const roll = rng.next();
    const kind: PropKind =
      roll < 0.3 ? 'haystack' : roll < 0.4 ? 'tractor' : roll < 0.46 ? 'combine' : roll < 0.54 ? 'truck' : roll < 0.74 ? 'fence' : 'clutter';
    const variant = kind === 'haystack' ? rng.int(0, 1) : kind === 'fence' ? rng.int(0, 2) : kind === 'clutter' ? rng.int(0, CLUTTER_KINDS - 1) : undefined;
    const scale = kind === 'clutter' ? 1 : rng.range(0.85, 1.15);
    plan.props.push({ kind, variant, x: s.x, z: s.z, yaw: rng.range(0, math.pi * 2), scale });
    // Stacked bales are flat-bottomed blocks: give them level ground instead of half-burying them.
    if (kind === 'haystack') level(plan, s.x, s.z, 7 * scale);
    taken.push(s);
  }
  // Apple orchards, lone oaks, willows by the water.
  for (const o of scatter(rng, taken, rng.int(2, 3), inner * 0.9, 110, (x, z) => featureGap(plan, x, z) > 40 && pathGap(plan, x, z) > 30 && clearOfFields(x, z, 30))) {
    for (let i = 0; i < 9; i++) {
      plan.props.push({
        kind: 'tree',
        variant: TREE.apple,
        x: o.x + (i % 3) * 22 - 22 + rng.range(-3, 3),
        z: o.z + math.floor(i / 3) * 22 - 22 + rng.range(-3, 3),
        yaw: rng.range(0, math.pi * 2),
        scale: rng.range(0.85, 1.25),
      });
    }
    // Beehives at the orchard's edge (stir them up and the bees go for whoever is near).
    for (let k = 0; k < 2; k++) {
      const a = rng.range(0, math.pi * 2);
      plan.props.push({ kind: 'beehive', x: o.x + math.cos(a) * 40, z: o.z + math.sin(a) * 40, yaw: rng.range(0, math.pi * 2), scale: 1 });
    }
    taken.push(o);
  }
  for (const o of scatter(rng, taken, rng.int(8, 12), inner * 0.95, 50, (x, z) => featureGap(plan, x, z) > 14 && pathGap(plan, x, z) > 10 && clearOfFields(x, z, 8))) {
    plan.props.push({ kind: 'tree', variant: TREE.oak, x: o.x, z: o.z, yaw: rng.range(0, math.pi * 2), scale: rng.range(0.9, 1.4) });
    taken.push(o);
  }
  {
    const water: Spot[] = along(plan.creek, 20);
    if (plan.pond) for (let k = 0; k < 8; k++) {
      const a = (k / 8) * math.pi * 2;
      water.push({ x: plan.pond.x + math.cos(a) * (plan.pond.r + 14), z: plan.pond.z + math.sin(a) * (plan.pond.r + 14) });
    }
    let willows = 0;
    for (let t = 0; t < 40 && willows < 6 && water.size() > 0; t++) {
      const w = water[rng.int(0, water.size() - 1)];
      const a = rng.range(0, math.pi * 2);
      const x = w.x + math.cos(a) * 16;
      const z = w.z + math.sin(a) * 16;
      if (math.abs(x) > inner || math.abs(z) > inner) continue;
      if (featureGap(plan, x, z) < 8 || !far(taken, x, z, 26) || pathGap(plan, x, z) < 8 || !clearOfFields(x, z, 6)) continue;
      plan.props.push({ kind: 'tree', variant: TREE.willow, x, z, yaw: rng.range(0, math.pi * 2), scale: rng.range(0.9, 1.2) });
      taken.push({ x, z });
      willows++;
    }
  }
  {
    // Groves of tall evergreens (spruce, with the odd Scots pine): a skyline in every season
    // and the only green left in winter, so winter maps get more of them. A separate random
    // stream, so the rest of the farm comes out the same as before they were added.
    const er = new Rng(seed * 7 + 13);
    const groves = biome === 'winter' ? er.int(4, 5) : er.int(2, 3);
    for (const g of scatter(er, taken, groves, inner * 0.92, 70, (x, z) => featureGap(plan, x, z) > 20 && pathGap(plan, x, z) > 14 && clearOfFields(x, z, 12))) {
      const count = er.int(3, 5);
      let placed = 0;
      for (let t = 0; t < 30 && placed < count; t++) {
        const a = er.range(0, math.pi * 2);
        const d = placed === 0 ? 0 : er.range(9, 17);
        const x = g.x + math.cos(a) * d;
        const z = g.z + math.sin(a) * d;
        if (math.abs(x) > inner || math.abs(z) > inner) continue;
        if (featureGap(plan, x, z) < 10 || pathGap(plan, x, z) < 9 || !clearOfFields(x, z, 8)) continue;
        if (placed > 0 && !far(taken, x, z, 9)) continue;
        const variant = er.next() < 0.3 ? TREE.pine : TREE.spruce;
        plan.props.push({ kind: 'tree', variant, x, z, yaw: er.range(0, math.pi * 2), scale: er.range(0.85, 1.2) });
        taken.push({ x, z });
        placed++;
      }
    }
  }

  // Pastures for the background animals: sheep and goats on open grass, ducks by the pond.
  if (plan.pond) plan.pastures.push({ x: plan.pond.x + plan.pond.r + 10, z: plan.pond.z, kind: 'duck' });
  for (const s of scatter(rng, taken, 4, inner * 0.9, 80, (x, z) => featureGap(plan, x, z) > 20 && pathGap(plan, x, z) > 12 && clearOfFields(x, z, 12) && slopeAt(plan, x, z, 10) < 15))
    plan.pastures.push({ x: s.x, z: s.z, kind: rng.next() < 0.6 ? 'sheep' : 'goat' });

  // Rocks: on slopes and along field edges, three sizes.
  for (let t = 0; t < 400 && plan.rocks.size() < 40; t++) {
    const x = rng.range(-half * 0.95, half * 0.95);
    const z = rng.range(-half * 0.95, half * 0.95);
    const slope = slopeAt(plan, x, z, 6);
    const edgeOfField = plan.fields.some((f) => inField(f, x, z, 8) && !inField(f, x, z, 2));
    if (slope < 14 && !edgeOfField) continue;
    if (!far(taken, x, z, 14) || featureGap(plan, x, z) < 6 || pathGap(plan, x, z) < 6 || !clearOfFields(x, z, 2)) continue;
    const roll = rng.next();
    plan.rocks.push({ x, z, size: roll < 0.5 ? 1 : roll < 0.85 ? 2 : 3, yaw: rng.range(0, math.pi * 2) });
  }

  // Mud patches in the low ground.
  {
    const cands: Spot[] = [];
    for (let i = 0; i < 70; i++) {
      const x = rng.range(-inner, inner);
      const z = rng.range(-inner, inner);
      if (featureGap(plan, x, z) > 20 && pathGap(plan, x, z) > 8 && far(taken, x, z, 40) && clearOfFields(x, z, 12)) cands.push({ x, z });
    }
    const want = rng.int(5, 8);
    for (let n = 0; n < want && cands.size() > 0; n++) {
      let bi = 0;
      for (let i = 1; i < cands.size(); i++) if (heightAt(plan, cands[i].x, cands[i].z) < heightAt(plan, cands[bi].x, cands[bi].z)) bi = i;
      const c = cands[bi];
      cands.remove(bi);
      if (!far(plan.mud, c.x, c.z, 60)) {
        n--;
        continue;
      }
      plan.mud.push({ x: c.x, z: c.z, r: rng.range(10, 22) });
    }
  }

  // Flower clusters where the noise says meadow.
  if (biome !== 'winter')
    for (let t = 0; t < 900 && plan.flowers.size() < 140; t++) {
      const x = rng.range(-inner, inner);
      const z = rng.range(-inner, inner);
      if (noise2(seed + 9, x, z, 70) < 0.55) continue;
      if (featureGap(plan, x, z) < 6 || pathGap(plan, x, z) < 5 || !far(taken, x, z, 10) || !clearOfFields(x, z, 3)) continue;
      // Keep the whole cluster (petals reach about 2 studs out) on dry ground, off pond and creek.
      if (waterLevel(plan, x, z) !== undefined || waterLevel(plan, x + 3, z) !== undefined || waterLevel(plan, x - 3, z) !== undefined || waterLevel(plan, x, z + 3) !== undefined || waterLevel(plan, x, z - 3) !== undefined) continue;
      plan.flowers.push({ x, z });
    }

  // The tree line on the hills round the edge.
  {
    const step = 34;
    for (let a = -half * 1.05; a <= half * 1.05; a += step)
      for (const side of [0, 1, 2, 3]) {
        const d = half * rng.range(0.9, 1.04);
        const off = a + rng.range(-10, 10);
        const x = side === 0 ? off : side === 1 ? d : side === 2 ? -off : -d;
        const z = side === 0 ? -d : side === 1 ? off : side === 2 ? d : -off;
        if (near(plan.creek, x, z, 30) < 24) continue;
        plan.rimTrees.push({ kind: 'tree', variant: TREE.oak, x, z, yaw: rng.range(0, math.pi * 2), scale: rng.range(0.8, 1.3) });
        // A second row behind, thinner.
        if (rng.next() < 0.6) {
          const back = 1.1 + rng.range(0, 0.06);
          plan.rimTrees.push({ kind: 'tree', variant: TREE.oak, x: x * back, z: z * back, yaw: rng.range(0, math.pi * 2), scale: rng.range(0.9, 1.4) });
        }
      }
  }

  // Beyond the hills: far hills all round, the neighbours' farm and the town.
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * math.pi * 2 + rng.range(-0.1, 0.1);
    const r = half * rng.range(1.6, 2.4);
    plan.backdrop.push({ kind: 'hill', x: math.cos(a) * r, z: math.sin(a) * r, yaw: rng.range(0, math.pi * 2), scale: rng.range(0.8, 1.6) });
  }
  {
    const a = rng.range(0, math.pi * 2);
    const r = half * 1.75;
    plan.backdrop.push({ kind: 'farm', x: math.cos(a) * r, z: math.sin(a) * r, yaw: a + math.pi, scale: 1 });
    const b = a + math.pi + rng.range(-0.8, 0.8);
    const rt = half * 2.6;
    plan.backdrop.push({ kind: 'town', x: math.cos(b) * rt, z: math.sin(b) * rt, yaw: b + math.pi, scale: 1 });
  }

  // Spawns: around each team's coop in team modes, spread over the farm otherwise.
  for (let t = 0; t < teams; t++) {
    const list: Spot[] = [];
    if (teams === 2 && opts.homeBarns) {
      // Inside the barn, behind and beside the egg stage.
      const base = plan.flagBases[t];
      const yaw = plan.props.find((p) => p.kind === 'homeBarn' && p.x === base.x && p.z === base.z)!.yaw;
      const floor = homeBarnFloor(plan, base, yaw);
      for (let i = 0; i < perTeam; i++) {
        // Four across, up to four rows deep: room for 16 a side, well spaced.
        const col = i % 4;
        const row = math.floor(i / 4) % 4;
        const at = homeBarnPoint(base, yaw, -18 + col * 12, 12 + row * 7);
        list.push({ x: at.x, z: at.z, y: floor + 3 });
      }
    } else if (teams === 2) {
      const base = plan.flagBases[t];
      for (let i = 0; i < perTeam; i++) {
        const a = (i / perTeam) * math.pi * 2;
        list.push(safeSpot(plan, { x: base.x + math.cos(a) * 40, z: base.z + math.sin(a) * 40 }, inner));
      }
    } else {
      for (const s of scatter(rng, [], perTeam, inner, 60, (x, z) => spawnOk(plan, x, z))) list.push(s);
      // Fall back to nudged spots if the farm is crowded.
      while (list.size() < perTeam) list.push(safeSpot(plan, { x: rng.range(-inner, inner), z: rng.range(-inner, inner) }, inner));
    }
    plan.spawns.push(list);
  }

  // Nothing else may stand inside a home barn.
  if (opts.homeBarns)
    plan.props = plan.props.filter(
      (p) => p.kind === 'homeBarn' || plan.flagBases.every((b) => (p.x - b.x) * (p.x - b.x) + (p.z - b.z) * (p.z - b.z) > 70 * 70),
    );

  // Every spawn sees a landmark: if one can't, a silo goes up where it can.
  for (const list of plan.spawns)
    for (const s of list) {
      if (s.y !== undefined) continue;
      if (plan.props.some((p) => canSee(plan, s.x, s.z, p))) continue;
      for (let t = 0; t < 20; t++) {
        const a = rng.range(0, math.pi * 2);
        const r = rng.range(70, 160);
        const x = s.x + math.cos(a) * r;
        const z = s.z + math.sin(a) * r;
        if (math.abs(x) > inner || math.abs(z) > inner) continue;
        if (!far(taken, x, z, 30) || featureGap(plan, x, z) < 16 || pathGap(plan, x, z) < 8 || !clearOfFields(x, z, 10)) continue;
        const silo: Prop = { kind: 'silo', x, z, yaw: 0, scale: 1.3 };
        if (!canSee(plan, s.x, s.z, silo)) continue;
        plan.props.push(silo);
        taken.push({ x, z });
        break;
      }
    }

  // Loot for the battle royale: near landmarks first, then anywhere.
  for (const p of plan.props)
    if (p.kind === 'barn' || p.kind === 'silo' || p.kind === 'windmill' || p.kind === 'coop' || p.kind === 'farmhouse' || p.kind === 'greenhouse')
      plan.loot.push({ x: p.x + rng.range(-20, 20), z: p.z + rng.range(-20, 20) });
  for (const s of scatter(rng, plan.loot, opts.loot ?? 40, inner, 30, (x, z) => waterLevel(plan, x, z) === undefined)) plan.loot.push(s);

  return plan;
}

/** Whether a spawn can see a landmark (exported for tests and the seed browser). */
export function seesLandmark(plan: FarmPlan, x: number, z: number): boolean {
  return plan.props.some((p) => canSee(plan, x, z, p));
}
