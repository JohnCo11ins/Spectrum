import type { MoveWorld } from '../movement/world.js';
import { segmentCapsule, type Target } from './projectiles.js';

export interface HitscanResult {
  /** Player hit, or -1. */
  hit: number;
  /** Distance to the hit (player, world or full range). */
  dist: number;
}

/**
 * Trace an instant shot. Players are tested against the given (possibly
 * rewound) target positions; the world blocks the shot. Terrain is marched in
 * 1 m steps on the bilinear surface, refined by bisection.
 */
export function traceHitscan(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  range: number,
  owner: number,
  world: MoveWorld,
  targets: readonly Target[],
): HitscanResult {
  const worldDist = traceWorld(ox, oy, oz, dx, dy, dz, range, world);
  const ex = ox + dx * worldDist;
  const ey = oy + dy * worldDist;
  const ez = oz + dz * worldDist;
  let hit = -1;
  let best = 2;
  for (const t of targets) {
    if (!t.alive || t.id === owner) continue;
    const s = segmentCapsule(ox, oy, oz, ex, ey, ez, t, 0);
    if (s >= 0 && s < best) {
      best = s;
      hit = t.id;
    }
  }
  return hit >= 0 ? { hit, dist: best * worldDist } : { hit: -1, dist: worldDist };
}

function traceWorld(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  range: number,
  world: MoveWorld,
): number {
  const tf = world.terrain;
  const below = (t: number) => oy + dy * t <= tf.sample(ox + dx * t, oz + dz * t);
  let prev = 0;
  for (let t = 1; t <= range; t += 1) {
    if (below(t)) {
      let lo = prev;
      let hi = t;
      for (let i = 0; i < 10; i++) {
        const m = (lo + hi) / 2;
        if (below(m)) hi = m;
        else lo = m;
      }
      return Math.min(hi, boxDist(ox, oy, oz, dx, dy, dz, range, world));
    }
    prev = t;
  }
  return boxDist(ox, oy, oz, dx, dy, dz, range, world);
}

/** Nearest box hit along the ray (slab test in each box's local frame), or `range`. */
function boxDist(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  range: number,
  world: MoveWorld,
): number {
  let best = range;
  for (const b of world.boxes) {
    const rx = ox - b.cx;
    const rz = oz - b.cz;
    const lo = [rx * b.c - rz * b.s, oy - b.cy, rx * b.s + rz * b.c];
    const ld = [dx * b.c - dz * b.s, dy, dx * b.s + dz * b.c];
    const he = [b.hx, b.hy, b.hz];
    let tmin = 0;
    let tmax = best;
    let ok = true;
    for (let i = 0; i < 3 && ok; i++) {
      const o = lo[i]!;
      const d = ld[i]!;
      const e = he[i]!;
      if (Math.abs(d) < 1e-9) {
        if (o < -e || o > e) ok = false;
      } else {
        let t1 = (-e - o) / d;
        let t2 = (e - o) / d;
        if (t1 > t2) [t1, t2] = [t2, t1];
        if (t1 > tmin) tmin = t1;
        if (t2 < tmax) tmax = t2;
        if (tmin > tmax) ok = false;
      }
    }
    if (ok && tmin < best) best = tmin;
  }
  return best;
}

/**
 * Lag compensation: the server records every player's hitbox each tick for
 * one second, so a hitscan shot can be checked against what the shooter saw
 * (their interpolated view, about 100 ms plus half their ping in the past).
 */
export class HitboxHistory {
  private frames: { tick: number; targets: Target[] }[] = [];

  constructor(private readonly maxTicks = 60) {}

  record(tick: number, targets: readonly Target[]): void {
    this.frames.push({ tick, targets: targets.map((t) => ({ ...t })) });
    while (this.frames.length > this.maxTicks) this.frames.shift();
  }

  /**
   * Targets as they were at `tick` (fractional ticks interpolate). Clamped to
   * the recorded window, so a shooter can never rewind more than one second.
   */
  at(tick: number): Target[] {
    const f = this.frames;
    if (f.length === 0) return [];
    if (tick <= f[0]!.tick) return f[0]!.targets;
    const last = f[f.length - 1]!;
    if (tick >= last.tick) return last.targets;
    const i = Math.min(f.length - 2, Math.max(0, Math.floor(tick - f[0]!.tick)));
    const a = f[i]!;
    const b = f[i + 1]!;
    const k = (tick - a.tick) / (b.tick - a.tick);
    return a.targets.map((ta) => {
      const tb = b.targets.find((t) => t.id === ta.id);
      if (!tb) return ta;
      return {
        ...ta,
        x: ta.x + (tb.x - ta.x) * k,
        y: ta.y + (tb.y - ta.y) * k,
        z: ta.z + (tb.z - ta.z) * k,
      };
    });
  }

  get oldestTick(): number {
    return this.frames[0]?.tick ?? 0;
  }
}
