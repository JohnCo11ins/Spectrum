import { Rng } from './rng';

/**
 * Seeded farm layouts. One number decides the hills and valleys, where the barns, silos, coops,
 * haystacks, ponds and orchards go, the spawns, objective sites, loot, the time of day and the
 * weather. The server builds Terrain and props from this plan, and every client sees the same
 * farm because it is all derived from the seed. Pure data: no Roblox APIs.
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
  | 'pond';
export type Weather = 'clear' | 'hazy' | 'overcast' | 'drizzle' | 'storm';

export interface Prop {
  kind: PropKind;
  x: number;
  z: number;
  /** Yaw in radians. */
  yaw: number;
  scale: number;
}

export interface Spot {
  x: number;
  z: number;
  /** Height to stand at, where it isn't simply the ground (inside a home barn). */
  y?: number;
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
  props: Prop[];
  /** Spawn points per team; free-for-all modes use team 0's list... and every list. */
  spawns: Spot[][];
  hillSites: Spot[];
  /** Golden egg coop per team (two teams). */
  flagBases: Spot[];
  loot: Spot[];
  /** Height-field octaves, read by heightAt. */
  waves: Wave[];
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
}

/** Ground height at (x, z), in studs above the base plane. Rolling hills, gentle near the middle. */
export function heightAt(plan: FarmPlan, x: number, z: number): number {
  let h = 0;
  for (const w of plan.waves) h += math.sin(x * w.ax + z * w.az + w.phase) * w.amp;
  const edge = math.max(math.abs(x), math.abs(z)) / plan.half;
  // A raised rim keeps animals in and frames the farm.
  const rim = edge > 0.85 ? (edge - 0.85) * 400 : 0;
  return 24 + h + rim;
}

/** Steepest slope near (x, z), in degrees, sampled across `step` studs. */
export function slopeAt(plan: FarmPlan, x: number, z: number, step = 4): number {
  const dx = (heightAt(plan, x + step, z) - heightAt(plan, x - step, z)) / (2 * step);
  const dz = (heightAt(plan, x, z + step) - heightAt(plan, x, z - step)) / (2 * step);
  return math.deg(math.atan(math.sqrt(dx * dx + dz * dz)));
}

const WEATHERS: Weather[] = [
  'clear',
  'clear',
  'clear',
  'hazy',
  'hazy',
  'overcast',
  'drizzle',
  'storm',
];
const CLOCKS = [6.4, 7.5, 9, 11, 13, 15.5, 17.4, 18.2];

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
  tries = 40,
): Spot[] {
  const out: Spot[] = [];
  for (let i = 0; i < count; i++) {
    for (let t = 0; t < tries; t++) {
      const x = rng.range(-half, half);
      const z = rng.range(-half, half);
      if (far(taken, x, z, gap) && far(out, x, z, gap)) {
        out.push({ x, z });
        break;
      }
    }
  }
  return out;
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

  const plan: FarmPlan = {
    seed,
    half,
    clock: rng.pick(CLOCKS) + rng.range(-0.3, 0.3),
    weather: rng.pick(WEATHERS),
    props: [],
    spawns: [],
    hillSites: [],
    flagBases: [],
    loot: [],
    waves,
  };
  const inner = half * 0.78;
  const taken: Spot[] = [];

  // Two coops on opposite sides: golden egg bases, also each team's home.
  const axis = rng.range(0, math.pi * 2);
  for (let t = 0; t < 2; t++) {
    const a = axis + t * math.pi;
    const base = { x: math.cos(a) * inner * 0.85, z: math.sin(a) * inner * 0.85 };
    plan.flagBases.push(base);
    plan.props.push({ kind: opts.homeBarns ? 'homeBarn' : 'coop', x: base.x, z: base.z, yaw: a + math.pi, scale: 1 });
    taken.push(base);
  }

  // Landmarks: a barn or two, silos beside them, a windmill on high ground, a pond.
  const barns = scatter(rng, taken, rng.int(1, 2), inner * 0.6, 160);
  for (const b of barns) {
    const yaw = rng.range(0, math.pi * 2);
    plan.props.push({ kind: 'barn', x: b.x, z: b.z, yaw, scale: rng.range(0.9, 1.2) });
    plan.props.push({
      kind: 'silo',
      x: b.x + math.cos(yaw) * 55,
      z: b.z + math.sin(yaw) * 55,
      yaw: 0,
      scale: rng.range(0.9, 1.3),
    });
    taken.push(b);
  }
  let best = { x: 0, z: 0 };
  let bestH = -math.huge;
  for (let i = 0; i < 30; i++) {
    const x = rng.range(-inner, inner);
    const z = rng.range(-inner, inner);
    const h = heightAt(plan, x, z);
    if (h > bestH && far(taken, x, z, 90)) {
      best = { x, z };
      bestH = h;
    }
  }
  plan.props.push({
    kind: 'windmill',
    x: best.x,
    z: best.z,
    yaw: rng.range(0, math.pi * 2),
    scale: 1,
  });
  taken.push(best);
  for (const p of scatter(rng, taken, 1, inner * 0.8, 120)) {
    plan.props.push({ kind: 'pond', x: p.x, z: p.z, yaw: 0, scale: rng.range(0.8, 1.4) });
    taken.push(p);
  }

  // King of the Haystack sites: big haystacks spread across the farm.
  plan.hillSites = scatter(rng, taken, 5, inner * 0.85, 140);
  for (const h of plan.hillSites) {
    plan.props.push({
      kind: 'haystack',
      x: h.x,
      z: h.z,
      yaw: rng.range(0, math.pi * 2),
      scale: 2.2,
    });
    taken.push(h);
  }

  // Cover: small haystacks, tractors, fence runs, an orchard or two.
  for (const s of scatter(rng, taken, 26, inner, 38)) {
    const roll = rng.next();
    const kind: PropKind = roll < 0.45 ? 'haystack' : roll < 0.6 ? 'tractor' : 'fence';
    plan.props.push({
      kind,
      x: s.x,
      z: s.z,
      yaw: rng.range(0, math.pi * 2),
      scale: rng.range(0.8, 1.2),
    });
    taken.push(s);
  }
  for (const o of scatter(rng, taken, rng.int(2, 3), inner * 0.9, 110)) {
    for (let i = 0; i < 9; i++) {
      plan.props.push({
        kind: 'tree',
        x: o.x + (i % 3) * 22 - 22 + rng.range(-3, 3),
        z: o.z + math.floor(i / 3) * 22 - 22 + rng.range(-3, 3),
        yaw: rng.range(0, math.pi * 2),
        scale: rng.range(0.85, 1.25),
      });
    }
    taken.push(o);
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
        const col = i % 4;
        const row = math.floor(i / 4) % 3;
        const at = homeBarnPoint(base, yaw, -18 + col * 12, 14 + row * 9);
        list.push({ x: at.x, z: at.z, y: floor + 3 });
      }
    } else if (teams === 2) {
      const base = plan.flagBases[t];
      for (let i = 0; i < perTeam; i++) {
        const a = (i / perTeam) * math.pi * 2;
        list.push({ x: base.x + math.cos(a) * 40, z: base.z + math.sin(a) * 40 });
      }
    } else {
      for (const s of scatter(rng, [], perTeam, inner, 60)) list.push(s);
    }
    plan.spawns.push(list);
  }

  // Nothing else may stand inside a home barn.
  if (opts.homeBarns)
    plan.props = plan.props.filter(
      (p) => p.kind === 'homeBarn' || plan.flagBases.every((b) => (p.x - b.x) * (p.x - b.x) + (p.z - b.z) * (p.z - b.z) > 70 * 70),
    );

  // Loot for the battle royale: near landmarks first, then anywhere.
  for (const p of plan.props)
    if (p.kind === 'barn' || p.kind === 'silo' || p.kind === 'windmill' || p.kind === 'coop')
      plan.loot.push({ x: p.x + rng.range(-20, 20), z: p.z + rng.range(-20, 20) });
  for (const s of scatter(rng, plan.loot, 40, inner, 30)) plan.loot.push(s);

  return plan;
}
