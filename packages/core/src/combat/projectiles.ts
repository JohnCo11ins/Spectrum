import type { MoveWorld } from '../movement/world.js';
import { WEAPONS, type WeaponDef } from './weapons.js';
import type { Shot } from './combat.js';

/** A player as something that can be hit: a vertical capsule standing on its feet position. */
export interface Target {
  id: number;
  x: number;
  y: number;
  z: number;
  radius: number;
  height: number;
  alive: boolean;
  mass: number;
}

export interface Projectile {
  /** owner * 65536 + shot counter: the same id on client (prediction) and server. */
  id: number;
  owner: number;
  weapon: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** Ticks lived. */
  age: number;
  alive: boolean;
}

export interface Impact {
  projectile: Projectile;
  x: number;
  y: number;
  z: number;
  /** Player hit directly, or -1 for terrain/geometry/timeout. */
  direct: number;
  /** True when the projectile simply ran out of lifetime (no explosion). */
  expired: boolean;
}

export const projectileId = (owner: number, counter: number): number => owner * 65536 + counter;

export function spawnProjectile(shot: Shot): Projectile {
  return {
    id: projectileId(shot.owner, shot.counter),
    owner: shot.owner,
    weapon: shot.weapon,
    x: shot.ox,
    y: shot.oy,
    z: shot.oz,
    vx: shot.vx,
    vy: shot.vy,
    vz: shot.vz,
    age: 0,
    alive: true,
  };
}

/** Max distance per substep (m): keeps fast projectiles from tunnelling through players. */
const MAX_STEP = 0.75;

/**
 * Advance one projectile by one tick. Deterministic: the client's prediction
 * and the server's copy follow the same path. Returns the impact, if any.
 * The owner can't be hit directly by their own projectile (only by splash).
 */
export function stepProjectile(
  p: Projectile,
  world: MoveWorld,
  targets: readonly Target[],
  dt: number,
  gravity = 20,
): Impact | null {
  if (!p.alive) return null;
  const def = WEAPONS[p.weapon]!;
  p.age++;
  if (p.age > def.lifetimeTicks) {
    p.alive = false;
    return { projectile: p, x: p.x, y: p.y, z: p.z, direct: -1, expired: true };
  }
  const speed = Math.sqrt(p.vx * p.vx + p.vy * p.vy + p.vz * p.vz);
  const n = Math.min(64, Math.max(1, Math.ceil((speed * dt) / MAX_STEP)));
  const h = dt / n;
  for (let i = 0; i < n; i++) {
    p.vy -= gravity * def.gravityScale * h;
    const ax = p.x;
    const ay = p.y;
    const az = p.z;
    const bx = ax + p.vx * h;
    const by = ay + p.vy * h;
    const bz = az + p.vz * h;
    // Players first: a direct hit wins over the ground just behind them.
    let best = -1;
    let bestT = 2;
    for (const t of targets) {
      if (!t.alive || t.id === p.owner) continue;
      const hitT = segmentCapsule(ax, ay, az, bx, by, bz, t, def.projectileRadius);
      if (hitT >= 0 && hitT < bestT) {
        bestT = hitT;
        best = t.id;
      }
    }
    if (best >= 0) {
      p.x = ax + (bx - ax) * bestT;
      p.y = ay + (by - ay) * bestT;
      p.z = az + (bz - az) * bestT;
      p.alive = false;
      return { projectile: p, x: p.x, y: p.y, z: p.z, direct: best, expired: false };
    }
    p.x = bx;
    p.y = by;
    p.z = bz;
    if (hitsWorld(world, bx, by, bz, def.projectileRadius)) {
      // Back up to the surface with a few bisection steps.
      let lo = 0;
      let hi = 1;
      for (let k = 0; k < 6; k++) {
        const mid = (lo + hi) / 2;
        if (
          hitsWorld(
            world,
            ax + (bx - ax) * mid,
            ay + (by - ay) * mid,
            az + (bz - az) * mid,
            def.projectileRadius,
          )
        )
          hi = mid;
        else lo = mid;
      }
      p.x = ax + (bx - ax) * hi;
      p.y = ay + (by - ay) * hi;
      p.z = az + (bz - az) * hi;
      p.alive = false;
      return { projectile: p, x: p.x, y: p.y, z: p.z, direct: -1, expired: false };
    }
  }
  return null;
}

function hitsWorld(world: MoveWorld, x: number, y: number, z: number, r: number): boolean {
  const half = world.terrain.half;
  if (x < -half || x > half || z < -half || z > half) return true;
  if (y - r <= world.terrain.smoothHeight(x, z)) return true;
  for (const b of world.boxes) {
    const dx = x - b.cx;
    const dz = z - b.cz;
    const lx = dx * b.c - dz * b.s;
    const lz = dx * b.s + dz * b.c;
    if (Math.abs(lx) <= b.hx + r && Math.abs(y - b.cy) <= b.hy + r && Math.abs(lz) <= b.hz + r)
      return true;
  }
  return false;
}

/**
 * First parameter t in [0, 1] where segment A→B comes within (capsule radius + r)
 * of the target's capsule axis, or -1. Sampled finely enough for player-sized targets.
 */
export function segmentCapsule(
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  t: Target,
  r: number,
): number {
  const R = t.radius + r;
  const y0 = t.y + t.radius;
  const y1 = t.y + t.height - t.radius;
  // Closest approach between the segment and the axis, then walk back to the entry point.
  const dist2 = (s: number) => {
    const px = ax + (bx - ax) * s;
    const py = ay + (by - ay) * s;
    const pz = az + (bz - az) * s;
    const cy = py < y0 ? y0 : py > y1 ? y1 : py;
    const dx = px - t.x;
    const dy = py - cy;
    const dz = pz - t.z;
    return dx * dx + dy * dy + dz * dz;
  };
  // dist2 is convex along the segment for a vertical capsule: ternary search for the minimum.
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 24; i++) {
    const m1 = lo + (hi - lo) / 3;
    const m2 = hi - (hi - lo) / 3;
    if (dist2(m1) < dist2(m2)) hi = m2;
    else lo = m1;
  }
  const sMin = (lo + hi) / 2;
  if (dist2(sMin) > R * R) return -1;
  if (dist2(0) <= R * R) return 0;
  // Entry: bisection on [0, sMin] for the first point inside.
  let a = 0;
  let b = sMin;
  for (let i = 0; i < 20; i++) {
    const m = (a + b) / 2;
    if (dist2(m) <= R * R) b = m;
    else a = m;
  }
  return b;
}

export interface DamageResult {
  id: number;
  damage: number;
  /** Velocity change from knockback (m/s). */
  dvx: number;
  dvy: number;
  dvz: number;
  direct: boolean;
}

/**
 * Splash damage and knockback from an impact (server only). Damage and
 * impulse fall off linearly from full at the centre to splashMinScale at the
 * edge; a direct hit counts as distance 0. The owner takes selfDamageScale
 * damage and selfKnockbackScale knockback (splash jumping).
 */
export function splash(impact: Impact, targets: readonly Target[]): DamageResult[] {
  const def: WeaponDef = WEAPONS[impact.projectile.weapon]!;
  const out: DamageResult[] = [];
  if (impact.expired) return out;
  for (const t of targets) {
    if (!t.alive) continue;
    const direct = t.id === impact.direct;
    const y0 = t.y + t.radius;
    const y1 = t.y + t.height - t.radius;
    const cy = impact.y < y0 ? y0 : impact.y > y1 ? y1 : impact.y;
    const dx = t.x - impact.x;
    const dy = cy - impact.y;
    const dz = t.z - impact.z;
    const centreDist = Math.sqrt(dx * dx + dy * dy + dz * dz);
    const d = direct ? 0 : Math.max(0, centreDist - t.radius);
    if (!direct && d >= def.splashRadius) continue;
    const scale = def.splashRadius > 0 ? 1 - (1 - def.splashMinScale) * (d / def.splashRadius) : 1;
    const self = t.id === impact.projectile.owner;
    const damage = def.damage * scale * (self ? def.selfDamageScale : 1);
    const kb = (def.knockback * scale * (self ? def.selfKnockbackScale : 1)) / t.mass;
    // Push away from the blast, biased upward so splash jumps lift.
    let nx = dx;
    let ny = dy + Math.max(0.6, centreDist) * 0.6;
    let nz = dz;
    const l = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
    nx /= l;
    ny /= l;
    nz /= l;
    out.push({ id: t.id, damage, dvx: nx * kb, dvy: ny * kb, dvz: nz * kb, direct });
  }
  return out;
}
