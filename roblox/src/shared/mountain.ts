import type { FarmPlan, Prop, Spot } from './mapgen';
import { farHills } from './faroff';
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
  /** Rocky outcrops between the trails, where the slope breaks into ledges and cliffs (plan 3.01). */
  crags: Crag[];
  /** Tree stumps and felled logs in the kill zone (plan 3.03). */
  stumps: Stump[];
  /** The hilltop camp: tower, generator, crates, barrels and sandbag walls (plan 3.05). */
  camp: CampPiece[];
}

/** An outcrop: the slope between radius r0 and r1, within w radians either side of angle a. */
export interface Crag {
  a: number;
  r0: number;
  r1: number;
  w: number;
}

export interface Stump {
  x: number;
  z: number;
  yaw: number;
  scale: number;
  /** A felled trunk lying beside its stump, rather than the stump alone. */
  log: boolean;
}

export type CampKind = 'tower' | 'generator' | 'crates' | 'barrels' | 'sandbags';

export interface CampPiece {
  kind: CampKind;
  x: number;
  z: number;
  /** Faces this way (radians about Y, Roblox's: 0 looks along -Z). */
  yaw: number;
}

/** How much room each camp piece needs (radius, studs), for keeping them apart and off spawns. */
export const CAMP_ROOM: Record<CampKind, number> = { tower: 8, generator: 5, crates: 5, barrels: 3, sandbags: 7 };

/** The ground out on the plain around the hill. */
export const BASE_Y = 24;
/** The plateau's height. */
export const TOP_Y = 224;
/** Flat ground out to here from the middle. */
export const PLATEAU_R = 128;
/** The helipad. */
export const PAD_R = 20;
/** How far over the pad still counts as being on it: a jetpack hop clear of the Rotters does. */
export const PAD_UP = 40;
/** Whether someone at (x, y, z) goes with the chopper. */
export function onHelipad(x: number, y: number, z: number): boolean {
  return x * x + z * z < (PAD_R + 4) ** 2 && y > TOP_Y - 14 && y < TOP_Y + PAD_UP;
}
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
const TREE_GAP = 14;
const MAX_TREES = 600;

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

/** Angle from a to b, -pi to pi. */
function angleTo(a: number, b: number): number {
  const turn = math.pi * 2;
  let d = (b - a) % turn;
  if (d > math.pi) d -= turn;
  if (d < -math.pi) d += turn;
  return d;
}

/** How much of an outcrop is at (x, z): 1 in its middle, 0 outside it. */
export function cragWeight(crags: Crag[] | undefined, x: number, z: number): number {
  if (!crags) return 0;
  const r = math.sqrt(x * x + z * z);
  const a = math.atan2(z, x);
  let best = 0;
  for (const c of crags) {
    if (r < c.r0 || r > c.r1) continue;
    const across = 1 - smoothstep(c.w * 0.55, c.w, math.abs(angleTo(c.a, a)));
    const along = smoothstep(c.r0, c.r0 + 30, r) * (1 - smoothstep(c.r1 - 30, c.r1, r));
    best = math.max(best, across * along);
  }
  return best;
}

/** Studs from one ledge of an outcrop to the next. */
const LEDGE = 15;

/** Ground height at (x, z) on Chopper Hill. */
export function mountainHeight(seed: number, ridge: number, x: number, z: number, crags?: Crag[]): number {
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
  // Outcrops: the slope breaks into flat ledges with sheer rock faces between them.
  const w = cragWeight(crags, x, z);
  if (w > 0) {
    const q = (h + (noise(seed + 16, x, z, 26) - 0.5) * 6) / LEDGE;
    const base = math.floor(q);
    const stepped = (base + smoothstep(0.72, 0.96, q - base)) * LEDGE;
    h += (stepped - h) * w;
  }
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
    mountain: { trails, ridge, crags: [], stumps: [], camp: [] },
  };
  // Outcrops in the gaps between trails (their own random stream, so the rest of the hill stays put).
  const extra = new Rng(seed + 7);
  const crags = plan.mountain!.crags;
  const starts: number[] = [];
  for (const t of trails) {
    // Kept in order (insertion; a boolean sort doesn't run under the tests' Node shim).
    const a = math.atan2(t[0].z, t[0].x);
    let i = starts.size();
    while (i > 0 && starts[i - 1] > a) i--;
    starts.insert(i, a);
  }
  for (let i = 0; i < starts.size(); i++) {
    const a = starts[i];
    const b = i + 1 < starts.size() ? starts[i + 1] : starts[0] + math.pi * 2;
    const gap = b - a;
    const w = math.min(0.32, gap / 2 - 0.42);
    if (w < 0.12) continue;
    const r0 = extra.range(220, 280);
    crags.push({ a: a + gap / 2 + extra.range(-0.05, 0.05), r0, r1: r0 + extra.range(140, 200), w });
  }
  // Pines on the slopes, thickest low down: tried at random, kept clear of trails and each other.
  const trees: Prop[] = [];
  for (let tries = 0; tries < MAX_TREES * 12 && trees.size() < MAX_TREES; tries++) {
    const a = rng.range(0, math.pi * 2);
    const r = math.sqrt(rng.range(KILL_ZONE_R * KILL_ZONE_R, (FOOT_R + 30) ** 2));
    const x = math.cos(a) * r;
    const z = math.sin(a) * r;
    if (trailDistance(trails, x, z) < TRAIL_CLEAR + rng.range(0, 6)) continue;
    // Not on the rock faces of an outcrop.
    if (cragWeight(crags, x, z) > 0.45) continue;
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
  // Boulders tumbled below the outcrops and lying on their ledges.
  for (const c of crags)
    for (let i = 0; i < 14; i++) {
      const a = c.a + extra.range(-c.w, c.w);
      const r = extra.range(c.r0, c.r1 + 30);
      const x = math.cos(a) * r;
      const z = math.sin(a) * r;
      if (trailDistance(trails, x, z) < TRAIL_CLEAR) continue;
      const roll = extra.range(0, 1);
      const size = roll < 0.35 ? 1 : roll < 0.7 ? 2 : 3;
      const yaw = extra.range(0, math.pi * 2);
      // Nudged up or down the hill onto a ledge; left out if there's only rock face here.
      for (const step of [0, -3, 3, -6, 6]) {
        const bx = math.cos(a) * (r + step);
        const bz = math.sin(a) * (r + step);
        if (trailDistance(trails, bx, bz) < TRAIL_CLEAR) continue;
        if (groundSpread(seed, ridge, crags, bx, bz, size * 2) > BOULDER_SPREAD[size - 1]) continue;
        plan.rocks.push({ x: bx, z: bz, size, yaw });
        break;
      }
    }
  // Stumps and felled logs in the kill zone: the trees cut down to give the floodlights a clear view.
  const stumps = plan.mountain!.stumps;
  for (let tries = 0; tries < 600 && stumps.size() < STUMPS; tries++) {
    const a = extra.range(0, math.pi * 2);
    const r = extra.range(FENCE_R + 10, KILL_ZONE_R - 2);
    const x = math.cos(a) * r;
    const z = math.sin(a) * r;
    if (trailDistance(trails, x, z) < TRAIL_CLEAR - 3) continue;
    if (stumps.some((s) => (s.x - x) ** 2 + (s.z - z) ** 2 < STUMP_GAP * STUMP_GAP)) continue;
    stumps.push({ x, z, yaw: extra.range(0, math.pi * 2), scale: extra.range(0.8, 1.35), log: extra.range(0, 1) < 0.28 });
  }
  // Spawns: two rings on the plateau, inside the fence and off the pad.
  const spots: Spot[] = [];
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * math.pi * 2 + rng.range(-0.08, 0.08);
    const r = i % 2 === 0 ? 40 : 66;
    spots.push({ x: math.cos(a) * r, z: math.sin(a) * r });
  }
  plan.spawns.push(spots);
  plan.mountain!.camp = planCamp(extra, spots);
  // Far hills, so the plain doesn't end at nothing.
  for (const h of farHills(rng, MOUNTAIN_HALF, 14, 0.9, 1.6, [])) plan.backdrop.push(h);
  return plan;
}

/** Most the ground may rise or fall under an outcrop's boulder, by size (1 to 3). */
export const BOULDER_SPREAD = [2, 3.5, 5];

/** Highest less lowest ground within `reach` studs of (x, z): small on a ledge, big on a rock face. */
export function groundSpread(seed: number, ridge: number, crags: Crag[], x: number, z: number, reach: number): number {
  let lo = mountainHeight(seed, ridge, x, z, crags);
  let hi = lo;
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * math.pi * 2;
    const h = mountainHeight(seed, ridge, x + math.cos(a) * reach, z + math.sin(a) * reach, crags);
    lo = math.min(lo, h);
    hi = math.max(hi, h);
  }
  return hi - lo;
}

/** How many stumps and logs in the kill zone, and how far apart. */
const STUMPS = 46;
const STUMP_GAP = 9;

/**
 * The hilltop camp (plan 3.05), laid out round the pad between the spawn rings: one lookout
 * tower, the generator by the pad, crates and barrels of supplies, and sandbag walls facing out
 * at the fence. Each piece keeps its CAMP_ROOM clear of the pad, the spawns and the others.
 */
function planCamp(rng: Rng, spawns: Spot[]): CampPiece[] {
  const out: CampPiece[] = [];
  const turn = rng.range(0, math.pi * 2);
  const want: [CampKind, number, number][] = [
    ['tower', 0, 80],
    ['generator', math.pi * 0.5, PAD_R + 9],
    ['crates', math.pi * 0.9, 52],
    ['barrels', math.pi * 1.05, 54],
    ['crates', math.pi * 1.55, 53],
    ['sandbags', math.pi * 0.25, 86],
    ['sandbags', math.pi * 0.75, 86],
    ['sandbags', math.pi * 1.25, 86],
    ['sandbags', math.pi * 1.75, 86],
    ['barrels', math.pi * 0.15, 30],
  ];
  for (const [kind, a0, r0] of want) {
    // Nudge round the ring until it fits.
    for (let k = 0; k < 24; k++) {
      const a = turn + a0 + (k % 2 === 0 ? 1 : -1) * math.ceil(k / 2) * 0.05;
      const x = math.cos(a) * r0;
      const z = math.sin(a) * r0;
      const room = CAMP_ROOM[kind];
      if (math.sqrt(x * x + z * z) < PAD_R + room + 1) continue;
      if (spawns.some((s) => (s.x - x) ** 2 + (s.z - z) ** 2 < (room + 3) ** 2)) continue;
      if (out.some((p) => (p.x - x) ** 2 + (p.z - z) ** 2 < (room + CAMP_ROOM[p.kind] + 1) ** 2)) continue;
      // Sandbags and the tower face out at the fence; the rest face the pad.
      const outward = math.atan2(-x, -z);
      out.push({ kind, x, z, yaw: kind === 'sandbags' || kind === 'tower' ? outward : outward + math.pi + rng.range(-0.3, 0.3) });
      break;
    }
  }
  return out;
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
  // Outcrop ledges: bare rock and loose stone where they're widest.
  const crag = cragWeight(m.crags, x, z);
  if (crag > 0.5) return noise(plan.seed + 17, x, z, 9) > 0.45 ? 'rock' : 'gravel';
  // The kill zone: trampled, stumpy ground under the floodlights.
  if (r < KILL_ZONE_R) return noise(plan.seed + 14, x, z, 12) > 0.6 ? 'soil' : 'worn';
  return noise(plan.seed + 15, x, z, 40) > 0.55 ? 'lush' : 'grass';
}
