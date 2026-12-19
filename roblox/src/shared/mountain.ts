import type { FarmPlan, Prop, Spot } from './mapgen';
import { Rng } from './rng';

/**
 * Chopper Hill: the zombie survival map (Last Chopper Out, phase 1). A round mountain with a
 * flat top, rings outward from the helipad, each with one job:
 *   the pad and plateau (players, supplies), the fence ring, a cleared kill zone where every Rotter
 *   has to step into view, the forested slopes with worn trails winding up them, and the foot
 *   where waves gather out of sight.
 * Pure data and maths (no Roblox APIs), so the tests can check it. heightAt in mapgen.ts hands
 * over to mountainHeight when a plan has `mountain` set, so the terrain builder, spawns and the
 * AI all see the same hill.
 */
export interface Mountain {
  /** One point every TRAIL_STEP studs from the foot up to just outside the fence, per trail. */
  trails: Spot[][];
  /** Phase of the slope's ridges, from the seed. */
  ridge: number;
}

/** The ground out on the plain around the hill. */
export const BASE_Y = 24;
/** The plateau's height. */
export const TOP_Y = 224;
/** Flat ground out to here from the middle. */
export const PLATEAU_R = 128;
/** The helipad. */
export const PAD_R = 20;
/** The fence ring. */
export const FENCE_R = 104;
/** How many fence sections make the ring. */
export const FENCE_SECTIONS = 20;
/** The cleared, lit strip outside the fence: no trees from the fence out to here. */
export const KILL_ZONE_R = 170;
/** The slope reaches the plain here. */
export const FOOT_R = 540;
/** Waves gather out here, beyond the trees. */
export const GATHER_R = 600;
/** The map's half width (studs). */
export const MOUNTAIN_HALF = 640;
/** Studs between trail points. */
export const TRAIL_STEP = 10;
/** Trees keep this far from a trail's middle. */
const TRAIL_CLEAR = 15;
const TREE_GAP = 17;
const MAX_TREES = 420;

function fract(x: number): number {
  return x - math.floor(x);
}

function smoothstep(a: number, b: number, x: number): number {
  const t = math.clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}

/** Smooth value noise in [0, 1], one cell per `scale` studs (the same idea as mapgen's). */
function noise(seed: number, x: number, z: number, scale: number): number {
  const fx = x / scale;
  const fz = z / scale;
  const i = math.floor(fx);
  const j = math.floor(fz);
  const tx = fx - i;
  const tz = fz - j;
  const h = (a: number, b: number) => fract(math.sin(a * 127.1 + b * 311.7 + seed * 0.0137) * 43758.5453);
  const sx = tx * tx * (3 - 2 * tx);
  const sz = tz * tz * (3 - 2 * tz);
  const top = h(i, j) + (h(i + 1, j) - h(i, j)) * sx;
  const bottom = h(i, j + 1) + (h(i + 1, j + 1) - h(i, j + 1)) * sx;
  return top + (bottom - top) * sz;
}

/** Ground height at (x, z) on Chopper Hill. */
export function mountainHeight(seed: number, ridge: number, x: number, z: number): number {
  const r = math.sqrt(x * x + z * z);
  if (r <= PLATEAU_R) return TOP_Y;
  // Down from the plateau's edge to the foot: steepest in the middle of the slope (about 35
  // degrees), easing out at both ends so the rim and the plain meet the slope softly.
  const t = smoothstep(PLATEAU_R, FOOT_R, r);
  let h = TOP_Y + (BASE_Y - TOP_Y) * t;
  // Ridges and gullies run down the slope, strongest halfway, none at the rim or the foot.
  const a = math.atan2(z, x);
  const mid = math.sin(t * math.pi);
  h += mid * (math.sin(a * 7 + ridge) * 7 + (noise(seed + 11, x, z, 70) - 0.5) * 22);
  // Low rolling ground out on the plain.
  if (r > FOOT_R) h += (noise(seed + 12, x, z, 120) - 0.5) * 14 * smoothstep(FOOT_R, FOOT_R + 60, r);
  return h;
}

/** Distance from (x, z) to the nearest trail's middle, looking at every point (fine for planning). */
function trailDistance(trails: Spot[][], x: number, z: number): number {
  let best = math.huge;
  for (const t of trails)
    for (let i = 0; i < t.size() - 1; i++) {
      const a = t[i];
      const b = t[i + 1];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const len2 = dx * dx + dz * dz;
      const k = len2 > 0 ? math.clamp(((x - a.x) * dx + (z - a.z) * dz) / len2, 0, 1) : 0;
      const px = a.x + dx * k - x;
      const pz = a.z + dz * k - z;
      best = math.min(best, px * px + pz * pz);
    }
  return math.sqrt(best);
}

/** The middle of fence section `i`, and the angle it faces out along. */
export function fenceSection(i: number): { x: number; z: number; angle: number } {
  const angle = ((i + 0.5) / FENCE_SECTIONS) * math.pi * 2;
  return { x: math.cos(angle) * FENCE_R, z: math.sin(angle) * FENCE_R, angle };
}

/** Which fence section an angle (radians) falls in. */
export function sectionAt(angle: number): number {
  const turn = math.pi * 2;
  const a = ((angle % turn) + turn) % turn;
  return math.floor((a / turn) * FENCE_SECTIONS) % FENCE_SECTIONS;
}

/**
 * A trail from the gathering ground up to the fence: it winds from side to side as it climbs,
 * like a path worn into a hillside, and ends just outside the fence.
 */
function windingTrail(rng: Rng, start: number): Spot[] {
  const pts: Spot[] = [];
  const sway = rng.range(0.16, 0.26);
  const waves = rng.range(2.2, 3.4);
  const phase = rng.range(0, math.pi * 2);
  const stop = FENCE_R + 4;
  // Walk inward in small radius steps, then resample so points are TRAIL_STEP apart.
  const raw: Spot[] = [];
  for (let r = GATHER_R; r >= stop; r -= 2) {
    const k = (GATHER_R - r) / (GATHER_R - stop);
    // Less winding near the top, so the last stretch runs straight at the fence.
    const a = start + math.sin(k * waves * math.pi + phase) * sway * (1 - k * 0.7);
    raw.push({ x: math.cos(a) * r, z: math.sin(a) * r });
  }
  pts.push(raw[0]);
  let carried = 0;
  for (let i = 1; i < raw.size(); i++) {
    const a = raw[i - 1];
    const b = raw[i];
    carried += math.sqrt((b.x - a.x) ** 2 + (b.z - a.z) ** 2);
    if (carried >= TRAIL_STEP) {
      pts.push(b);
      carried = 0;
    }
  }
  const last = raw[raw.size() - 1];
  if (pts[pts.size() - 1] !== last) pts.push(last);
  return pts;
}

/**
 * Chopper Hill as a plan the farm builders understand: night, the trails, pines on the slopes
 * (clear of the trails and the kill zone), and spawns spread over the plateau. Everything farm
 * (fields, creek, barns) is left empty.
 */
export function planMountain(seed: number, trailCount = 4): FarmPlan {
  const rng = new Rng(seed);
  const ridge = rng.range(0, math.pi * 2);
  const trails: Spot[][] = [];
  const turn = rng.range(0, math.pi * 2);
  for (let i = 0; i < trailCount; i++) trails.push(windingTrail(rng, turn + (i / trailCount) * math.pi * 2 + rng.range(-0.25, 0.25)));
  const plan: FarmPlan = {
    seed,
    half: MOUNTAIN_HALF,
    // Deep night: the moon is the main light (sky.ts), the floodlights the rest.
    clock: rng.range(21.6, 22.4),
    weather: rng.range(0, 1) < 0.6 ? 'clear' : 'hazy',
    biome: rng.range(0, 1) < 0.5 ? 'autumn' : 'summer',
    props: [],
    spawns: [],
    hillSites: [],
    flagBases: [],
    loot: [],
    waves: [],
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
    name: 'Chopper Hill',
    pastures: [],
    pads: [],
    mountain: { trails, ridge },
  };
  // Pines on the slopes, thickest low down: tried at random, kept clear of trails and each other.
  const trees: Prop[] = [];
  for (let tries = 0; tries < MAX_TREES * 12 && trees.size() < MAX_TREES; tries++) {
    const a = rng.range(0, math.pi * 2);
    const r = math.sqrt(rng.range(KILL_ZONE_R * KILL_ZONE_R, (FOOT_R + 30) ** 2));
    const x = math.cos(a) * r;
    const z = math.sin(a) * r;
    if (trailDistance(trails, x, z) < TRAIL_CLEAR + rng.range(0, 6)) continue;
    let crowded = false;
    for (const t of trees)
      if ((t.x - x) ** 2 + (t.z - z) ** 2 < TREE_GAP * TREE_GAP) {
        crowded = true;
        break;
      }
    if (crowded) continue;
    // Spruce (variant 3) and tall pine (4), a little bigger further down.
    const variant = rng.range(0, 1) < 0.55 ? 3 : 4;
    trees.push({ kind: 'tree', variant, x, z, yaw: rng.range(0, math.pi * 2), scale: rng.range(0.85, 1.25) * (0.9 + (r / FOOT_R) * 0.25) });
  }
  for (const t of trees) plan.props.push(t);
  // Rocks scattered in the kill zone (a little cover for nothing: they're low) and on the slope.
  for (let i = 0; i < 40; i++) {
    const a = rng.range(0, math.pi * 2);
    const r = rng.range(PLATEAU_R + 10, FOOT_R);
    const x = math.cos(a) * r;
    const z = math.sin(a) * r;
    if (trailDistance(trails, x, z) < TRAIL_CLEAR) continue;
    plan.rocks.push({ x, z, size: rng.range(0, 1) < 0.7 ? 1 : 2, yaw: rng.range(0, math.pi * 2) });
  }
  // Spawns: two rings on the plateau, inside the fence and off the pad.
  const spots: Spot[] = [];
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * math.pi * 2 + rng.range(-0.08, 0.08);
    const r = i % 2 === 0 ? 40 : 66;
    spots.push({ x: math.cos(a) * r, z: math.sin(a) * r });
  }
  plan.spawns.push(spots);
  // Far hills, so the plain doesn't end at nothing.
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * math.pi * 2 + rng.range(-0.1, 0.1);
    const r = MOUNTAIN_HALF * rng.range(1.6, 2.3);
    plan.backdrop.push({ kind: 'hill', x: math.cos(a) * r, z: math.sin(a) * r, yaw: rng.range(0, math.pi * 2), scale: rng.range(0.9, 1.6) });
  }
  return plan;
}

/** Trail distances on a GRID-stud grid, filled near the trails only (math.huge elsewhere). */
const GRID = 4;
const grids = new Map<Mountain, { n: number; d: number[] }>();

/** Distance to the nearest trail, read from a grid made once per hill (the terrain asks per column). */
function trailDistanceFast(m: Mountain, x: number, z: number): number {
  let g = grids.get(m);
  const ext = MOUNTAIN_HALF * 1.3;
  if (!g) {
    const n = math.ceil((ext * 2) / GRID);
    const d: number[] = [];
    for (let i = 0; i < n * n; i++) d.push(math.huge);
    const reach = 20;
    for (const t of m.trails)
      for (let k = 0; k < t.size() - 1; k++) {
        const a = t[k];
        const b = t[k + 1];
        const i0 = math.max(0, math.floor((math.min(a.x, b.x) - reach + ext) / GRID));
        const i1 = math.min(n - 1, math.floor((math.max(a.x, b.x) + reach + ext) / GRID));
        const j0 = math.max(0, math.floor((math.min(a.z, b.z) - reach + ext) / GRID));
        const j1 = math.min(n - 1, math.floor((math.max(a.z, b.z) + reach + ext) / GRID));
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const len2 = dx * dx + dz * dz;
        for (let i = i0; i <= i1; i++)
          for (let j = j0; j <= j1; j++) {
            const x = (i + 0.5) * GRID - ext;
            const z = (j + 0.5) * GRID - ext;
            const s = len2 > 0 ? math.clamp(((x - a.x) * dx + (z - a.z) * dz) / len2, 0, 1) : 0;
            const px = a.x + dx * s - x;
            const pz = a.z + dz * s - z;
            const dist = math.sqrt(px * px + pz * pz);
            const at = i * n + j;
            if (dist < d[at]) d[at] = dist;
          }
      }
    g = { n, d };
    grids.set(m, g);
  }
  const i = math.floor((x + ext) / GRID);
  const j = math.floor((z + ext) / GRID);
  if (i < 0 || j < 0 || i >= g.n || j >= g.n) return math.huge;
  return g.d[i * g.n + j];
}

/** What the ground on Chopper Hill is made of. */
export function mountainSurface(plan: FarmPlan, x: number, z: number, slope: number): 'grass' | 'lush' | 'worn' | 'path' | 'gravel' | 'rock' | 'soil' {
  const m = plan.mountain!;
  const r = math.sqrt(x * x + z * z);
  if (r <= PAD_R + 3) return 'gravel';
  if (r <= PLATEAU_R) return r > FENCE_R - 6 && r < FENCE_R + 6 ? 'worn' : 'grass';
  const trail = trailDistanceFast(m, x, z);
  if (trail < 4 + noise(plan.seed + 13, x, z, 7) * 2) return 'path';
  if (trail < 8) return 'worn';
  if (slope > 40) return 'rock';
  // The kill zone: trampled, stumpy ground under the floodlights.
  if (r < KILL_ZONE_R) return noise(plan.seed + 14, x, z, 12) > 0.6 ? 'soil' : 'worn';
  return noise(plan.seed + 15, x, z, 40) > 0.55 ? 'lush' : 'grass';
}
