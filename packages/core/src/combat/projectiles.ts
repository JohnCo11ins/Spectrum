import { cos, sin, DEG2RAD } from '../math/dmath.js';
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
  /** Homing shots ignore it (a vehicle hidden behind its flare). */
  noLock?: boolean;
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
/** Targets within a projectile's reach this tick (reused: stepProjectile is not re-entrant). */
const near: Target[] = [];
let broadPhase = true;
/** Tests only: compare results with and without the broad phase. */
export function setProjectileBroadPhase(on: boolean): void {
  broadPhase = on;
}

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
  if (def.fuseTicks > 0 && p.age >= def.fuseTicks) {
    // Timed fuse (grenades): explodes wherever it is.
    p.alive = false;
    return { projectile: p, x: p.x, y: p.y, z: p.z, direct: -1, expired: false };
  }
  if (p.age > def.lifetimeTicks) {
    p.alive = false;
    return { projectile: p, x: p.x, y: p.y, z: p.z, direct: -1, expired: true };
  }
  const resting = p.vx === 0 && p.vy === 0 && p.vz === 0;
  if (resting && def.bounce > 0) {
    // A grenade at rest only waits for its fuse, but still goes off if someone walks into it.
    // A mine, once armed, goes off for anyone within its proximity radius.
    const reach =
      def.proximityRadius > 0 && p.age >= def.armTicks
        ? Math.max(def.projectileRadius, def.proximityRadius)
        : def.projectileRadius;
    for (const t of targets) {
      if (!t.alive || t.id === p.owner) continue;
      if (segmentCapsule(p.x, p.y, p.z, p.x, p.y, p.z, t, reach) >= 0) {
        p.alive = false;
        return { projectile: p, x: p.x, y: p.y, z: p.z, direct: t.id, expired: false };
      }
    }
    return null;
  }
  if (def.homingDegPerSec > 0) home(p, def, targets, dt);
  const speed = Math.sqrt(p.vx * p.vx + p.vy * p.vy + p.vz * p.vz);
  const n = Math.min(64, Math.max(1, Math.ceil((speed * dt) / MAX_STEP)));
  const h = dt / n;
  // Broad phase: no projectile gets farther this tick than its speed plus gravity's pull, even
  // off a bounce (bounces only slow it), so only targets within that reach can be hit. The exact
  // test below is unchanged; this only skips targets it would reject (same results everywhere).
  const reach = speed * dt + gravity * Math.abs(def.gravityScale) * dt * dt + def.projectileRadius;
  near.length = 0;
  for (const t of targets) {
    if (!t.alive || t.id === p.owner) continue;
    const xz = reach + t.radius;
    if (!broadPhase) {
      near.push(t);
      continue;
    }
    if (Math.abs(t.x - p.x) > xz || Math.abs(t.z - p.z) > xz) continue;
    if (p.y + reach < t.y || p.y - reach > t.y + t.height) continue;
    near.push(t);
  }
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
    for (const t of near) {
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
      if (def.bounce > 0) {
        // Bounce: stay at the last free point, reflect off the surface, lose energy.
        p.x = ax + (bx - ax) * lo;
        p.y = ay + (by - ay) * lo;
        p.z = az + (bz - az) * lo;
        const [nx, ny, nz] = worldNormal(world, bx, by, bz, def.projectileRadius);
        const vn = p.vx * nx + p.vy * ny + p.vz * nz;
        if (vn < 0) {
          const tx = p.vx - vn * nx;
          const ty = p.vy - vn * ny;
          const tz = p.vz - vn * nz;
          p.vx = tx * BOUNCE_FRICTION - vn * def.bounce * nx;
          p.vy = ty * BOUNCE_FRICTION - vn * def.bounce * ny;
          p.vz = tz * BOUNCE_FRICTION - vn * def.bounce * nz;
        }
        if (ny > 0.5 && p.vx * p.vx + p.vy * p.vy + p.vz * p.vz < REST_SPEED * REST_SPEED) {
          p.vx = 0;
          p.vy = 0;
          p.vz = 0;
          return null;
        }
        continue;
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

/** Ticks after launch before a homing projectile starts to steer (it clears the shooter first). */
const HOMING_DELAY = 6;

/**
 * Steer a homing projectile toward the nearest target inside its lock cone and
 * range, turning at most homingDegPerSec. Keeps its speed. Deterministic
 * (sqrt and table trig only), so the shooter's prediction and the server's
 * copy steer alike when they see the same targets.
 */
function home(p: Projectile, def: WeaponDef, targets: readonly Target[], dt: number): void {
  if (p.age < HOMING_DELAY) return;
  const speed = Math.sqrt(p.vx * p.vx + p.vy * p.vy + p.vz * p.vz);
  if (speed < 1e-6) return;
  const hx = p.vx / speed;
  const hy = p.vy / speed;
  const hz = p.vz / speed;
  const cone = cos(def.lockConeDeg * DEG2RAD);
  let best: Target | null = null;
  let bestD = def.lockRange;
  let bx = 0;
  let by = 0;
  let bz = 0;
  for (const t of targets) {
    if (!t.alive || t.id === p.owner || t.noLock) continue;
    const dx = t.x - p.x;
    const dy = t.y + t.height * 0.5 - p.y;
    const dz = t.z - p.z;
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (d < 1e-6 || d >= bestD) continue;
    if ((dx * hx + dy * hy + dz * hz) / d < cone) continue;
    best = t;
    bestD = d;
    bx = dx / d;
    by = dy / d;
    bz = dz / d;
  }
  if (!best) return;
  const maxTurn = def.homingDegPerSec * DEG2RAD * dt;
  const c = bx * hx + by * hy + bz * hz;
  let nx = bx;
  let ny = by;
  let nz = bz;
  if (c < cos(maxTurn)) {
    // Rotate the heading toward the target by maxTurn, in the plane of the two.
    let wx = bx - hx * c;
    let wy = by - hy * c;
    let wz = bz - hz * c;
    const wl = Math.sqrt(wx * wx + wy * wy + wz * wz) || 1;
    wx /= wl;
    wy /= wl;
    wz /= wl;
    const cm = cos(maxTurn);
    const sm = sin(maxTurn);
    nx = hx * cm + wx * sm;
    ny = hy * cm + wy * sm;
    nz = hz * cm + wz * sm;
  }
  p.vx = nx * speed;
  p.vy = ny * speed;
  p.vz = nz * speed;
}

/** Tangential speed kept on a bounce. */
const BOUNCE_FRICTION = 0.8;
/** Below this speed on a floor, a bouncing projectile comes to rest (m/s). */
const REST_SPEED = 1.5;

/**
 * Unit surface normal at a point touching the world: the face of a block the
 * point is in, else the terrain slope (deterministic finite differences).
 */
export function worldNormal(
  world: MoveWorld,
  x: number,
  y: number,
  z: number,
  r: number,
): [number, number, number] {
  const half = world.terrain.half;
  if (x < -half) return [1, 0, 0];
  if (x > half) return [-1, 0, 0];
  if (z < -half) return [0, 0, 1];
  if (z > half) return [0, 0, -1];
  for (const b of world.boxes) {
    const dx = x - b.cx;
    const dz = z - b.cz;
    const lx = dx * b.c - dz * b.s;
    const lz = dx * b.s + dz * b.c;
    const ly = y - b.cy;
    const px = b.hx + r - Math.abs(lx);
    const py = b.hy + r - Math.abs(ly);
    const pz = b.hz + r - Math.abs(lz);
    if (px < 0 || py < 0 || pz < 0) continue;
    if (py <= px && py <= pz) return [0, Math.sign(ly) || 1, 0];
    // Local axis back to world: inverse of the rotation above.
    if (px <= pz) {
      const sx = Math.sign(lx) || 1;
      return [sx * b.c, 0, -sx * b.s];
    }
    const sz = Math.sign(lz) || 1;
    return [sz * b.s, 0, sz * b.c];
  }
  const e = 0.5;
  const hx = world.terrain.smoothHeight(x + e, z) - world.terrain.smoothHeight(x - e, z);
  const hz = world.terrain.smoothHeight(x, z + e) - world.terrain.smoothHeight(x, z - e);
  const nx = -hx;
  const ny = 2 * e;
  const nz = -hz;
  const l = Math.sqrt(nx * nx + ny * ny + nz * nz);
  return [nx / l, ny / l, nz / l];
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
  /** Energy drained (EMP splash). */
  drain: number;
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
    const drain = def.energyDrain * scale * (self ? def.selfDamageScale : 1);
    out.push({ id: t.id, damage, dvx: nx * kb, dvy: ny * kb, dvz: nz * kb, direct, drain });
  }
  return out;
}
