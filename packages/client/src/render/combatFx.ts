import {
  AdditiveBlending,
  Color,
  CylinderGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshToonMaterial,
  RingGeometry,
  SphereGeometry,
  TorusGeometry,
  Vector3,
  type Material,
} from 'three';
import {
  stepProjectile,
  spawnProjectile,
  WEAPONS,
  WeaponKind,
  type MoveWorld,
  type NetProjectile,
  type Projectile,
  type Shot,
  type Target,
} from '@spectrum/core';
import type { JetFx } from './jetFx.js';

const DISC_GEO = new CylinderGeometry(0.34, 0.34, 0.09, 20);
const DISC_RING = new TorusGeometry(0.36, 0.05, 6, 24);
const BLAST_GEO = new SphereGeometry(1, 20, 14);
const WAVE_GEO = new RingGeometry(0.85, 1, 40);
const TRACER_GEO = new CylinderGeometry(0.035, 0.035, 1, 5, 1, true);
TRACER_GEO.translate(0, 0.5, 0);
TRACER_GEO.rotateX(Math.PI / 2); // along +z, from 0 to 1

const HOT = new Color('#fff3a0');
const WARM = new Color('#ff7a1f');

/** Blend factor applied to the cross-track error of our own disc at each snapshot. */
const OWN_BLEND = 0.35;

interface DiscView {
  root: Group;
  /** Our own disc, simulated locally (null for other players' discs). */
  predicted: Projectile | null;
  /** Latest server copy and the tick it was sampled at. */
  server: NetProjectile | null;
  serverTick: number;
  lastSeen: number;
  /** Visual offset toward the server path (own discs), decays to zero. */
  offset: Vector3;
  /** Predicted impact already shown (own discs): skip the server's boom unless far off. */
  impactAt: Vector3 | null;
}

interface Blast {
  core: Mesh;
  wave: Mesh;
  age: number;
  life: number;
  size: number;
}

interface Tracer {
  mesh: Mesh;
  age: number;
}

/**
 * Projectiles and weapon effects. Our own discs are predicted: they appear the
 * moment we fire, fly with the same deterministic step as the server, and are
 * blended toward the server's copy when it arrives (only across the flight path:
 * along-track differences are just timing). Other players' discs are drawn from
 * snapshots at the same delayed render time as the players who fired them.
 * Explosions and tracers come from server events (splash and damage are only
 * ever decided by the server); our own predicted impacts show at once.
 */
export class CombatFx {
  readonly root = new Group();
  private discs = new Map<number, DiscView>();
  private blasts: Blast[] = [];
  private tracers: Tracer[] = [];
  private readonly discMat = new MeshToonMaterial({ color: new Color('#3ff2e0') });
  private readonly enemyDiscMat = new MeshToonMaterial({ color: new Color('#ff5fa8') });
  private readonly ringMat = new MeshBasicMaterial({
    color: new Color('#e9fffb'),
    transparent: true,
    opacity: 0.9,
    blending: AdditiveBlending,
    depthWrite: false,
  });
  private readonly tmp = new Vector3();
  private readonly tmp2 = new Vector3();

  constructor(
    private readonly fx: JetFx,
    private readonly world: MoveWorld,
  ) {}

  /** Predict shots our inputs just fired. */
  fire(shots: readonly Shot[]): void {
    for (const s of shots) {
      if (WEAPONS[s.weapon]!.kind !== WeaponKind.Projectile) continue;
      const p = spawnProjectile(s);
      const v = this.discView(p.id, true);
      v.predicted = p;
      v.root.position.set(p.x, p.y, p.z);
    }
  }

  /** One fixed tick of our predicted discs against the players as we see them. */
  stepPredicted(targets: readonly Target[], dt: number): void {
    for (const v of this.discs.values()) {
      const p = v.predicted;
      if (!p || !p.alive) continue;
      const hit = stepProjectile(p, this.world, targets, dt);
      if (hit && !hit.expired) {
        v.impactAt = new Vector3(hit.x, hit.y, hit.z);
        this.explosion(hit.x, hit.y, hit.z, WEAPONS[p.weapon]!.splashRadius);
      }
    }
  }

  /** Server projectiles from a snapshot. */
  applySnapshot(tick: number, list: readonly NetProjectile[], selfId: number): void {
    const now = performance.now();
    for (const sp of list) {
      const own = Math.floor(sp.id / 65536) === selfId;
      const v = this.discView(sp.id, own);
      v.server = sp;
      v.serverTick = tick;
      v.lastSeen = now;
      const p = v.predicted;
      if (p && p.alive) {
        // Cross-track error between the server's path and ours.
        const d = this.tmp.set(sp.x - p.x, sp.y - p.y, sp.z - p.z);
        const dir = this.tmp2.set(p.vx, p.vy, p.vz).normalize();
        d.addScaledVector(dir, -d.dot(dir));
        if (d.lengthSq() < 25) v.offset.addScaledVector(d.sub(v.offset), OWN_BLEND);
      }
    }
  }

  /** A projectile exploded on the server. */
  boom(id: number, x: number, y: number, z: number, weapon: number): void {
    const v = this.discs.get(id);
    if (v?.impactAt && v.impactAt.distanceTo(this.tmp.set(x, y, z)) < 3) {
      this.remove(id, v);
      return;
    }
    if (v) this.remove(id, v);
    this.explosion(x, y, z, WEAPONS[weapon]?.splashRadius ?? 4);
  }

  tracer(from: Vector3, to: Vector3): void {
    const len = from.distanceTo(to);
    if (len < 0.5) return;
    const mesh = new Mesh(TRACER_GEO, this.ringMat);
    mesh.position.copy(from);
    mesh.lookAt(to);
    mesh.scale.set(1, 1, len);
    this.root.add(mesh);
    this.tracers.push({ mesh, age: 0 });
  }

  /** Per frame. `renderTick`: the delayed time remote players are drawn at; `alpha`: tick blend. */
  update(dt: number, renderTick: number, alpha: number, tickRate: number): void {
    const now = performance.now();
    for (const [id, v] of this.discs) {
      const p = v.predicted;
      if (p) {
        if (!p.alive && (v.impactAt || now - v.lastSeen > 250)) {
          this.remove(id, v);
          continue;
        }
        // Draw between the last tick and the next, plus the fading offset to the server path.
        const k = p.alive ? alpha / tickRate : 0;
        v.root.position.set(p.x + p.vx * k, p.y + p.vy * k, p.z + p.vz * k).add(v.offset);
        v.offset.multiplyScalar(Math.pow(0.5, dt / 0.08));
      } else if (v.server) {
        if (now - v.lastSeen > 200) {
          this.remove(id, v);
          continue;
        }
        const s = v.server;
        const t = (renderTick - v.serverTick) / tickRate;
        v.root.position.set(s.x + s.vx * t, s.y + s.vy * t, s.z + s.vz * t);
      }
      v.root.rotation.y += dt * 18;
    }
    for (let i = this.blasts.length - 1; i >= 0; i--) {
      const b = this.blasts[i]!;
      b.age += dt;
      const t = b.age / b.life;
      if (t >= 1) {
        this.root.remove(b.core, b.wave);
        (b.core.material as Material).dispose();
        (b.wave.material as Material).dispose();
        this.blasts.splice(i, 1);
        continue;
      }
      const e = 1 - Math.pow(1 - t, 3);
      b.core.scale.setScalar(b.size * (0.25 + 0.75 * e));
      const cm = b.core.material as MeshBasicMaterial;
      cm.opacity = 0.9 * (1 - t * t);
      cm.color.lerpColors(HOT, WARM, Math.min(1, t * 2.5));
      b.wave.scale.setScalar(b.size * (0.3 + 1.2 * e));
      (b.wave.material as MeshBasicMaterial).opacity = 0.7 * (1 - t);
    }
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const tr = this.tracers[i]!;
      tr.age += dt;
      if (tr.age > 0.09) {
        this.root.remove(tr.mesh);
        this.tracers.splice(i, 1);
      }
    }
  }

  private explosion(x: number, y: number, z: number, radius: number): void {
    const core = new Mesh(
      BLAST_GEO,
      // Solid colour, not additive: additive washes out to white against bright snow and sky.
      new MeshBasicMaterial({
        color: new Color('#ff9f2e'),
        transparent: true,
        depthWrite: false,
      }),
    );
    const wave = new Mesh(
      WAVE_GEO,
      new MeshBasicMaterial({
        color: new Color('#ff4fa3'),
        transparent: true,
        depthWrite: false,
        side: 2,
      }),
    );
    core.position.set(x, y, z);
    wave.position.set(x, y + 0.2, z);
    wave.rotation.x = -Math.PI / 2;
    this.root.add(core, wave);
    this.blasts.push({ core, wave, age: 0, life: 0.45, size: radius * 0.55 });
    const at = this.tmp.set(x, y, z);
    for (let i = 0; i < 6; i++) this.fx.emit(at, this.tmp2.set(0, 6, 0), 6);
  }

  private discView(id: number, own: boolean): DiscView {
    let v = this.discs.get(id);
    if (!v) {
      const root = new Group();
      root.add(new Mesh(DISC_GEO, own ? this.discMat : this.enemyDiscMat));
      const ring = new Mesh(DISC_RING, this.ringMat);
      ring.rotation.x = Math.PI / 2;
      root.add(ring);
      this.root.add(root);
      v = {
        root,
        predicted: null,
        server: null,
        serverTick: 0,
        lastSeen: performance.now(),
        offset: new Vector3(),
        impactAt: null,
      };
      this.discs.set(id, v);
    }
    return v;
  }

  private remove(id: number, v: DiscView): void {
    this.root.remove(v.root);
    this.discs.delete(id);
  }

  get count(): number {
    return this.discs.size;
  }
}
