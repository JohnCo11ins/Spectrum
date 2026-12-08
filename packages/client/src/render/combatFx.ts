import {
  AdditiveBlending,
  Color,
  ConeGeometry,
  CylinderGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshToonMaterial,
  RingGeometry,
  type Object3D,
  SphereGeometry,
  TorusGeometry,
  Vector3,
  type Material,
} from 'three';
import {
  stepProjectile,
  spawnProjectile,
  WEAPONS,
  WEAPON_NAMES,
  WeaponKind,
  type MoveWorld,
  type NetProjectile,
  type Projectile,
  type Shot,
  type Target,
} from '@spectrum/core';
import type { Particles } from './particles.js';

const DISC_GEO = new CylinderGeometry(0.34, 0.34, 0.09, 20);
const DISC_RING = new TorusGeometry(0.36, 0.05, 6, 24);
const BALL_GEO = new SphereGeometry(1, 14, 10);
const BLAST_GEO = new SphereGeometry(1, 20, 14);
const WAVE_GEO = new RingGeometry(0.85, 1, 40);
const MARK_GEO = new RingGeometry(0.8, 1, 48);
const TRACER_GEO = new CylinderGeometry(0.035, 0.035, 1, 5, 1, true);
TRACER_GEO.translate(0, 0.5, 0);
TRACER_GEO.rotateX(Math.PI / 2); // along +z, from 0 to 1

/** An egg along +z (pointy end forward), length about 2.6 × r. */
function eggGeo(r: number): SphereGeometry {
  const g = new SphereGeometry(r, 12, 9);
  const pos = g.attributes.position!;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i) / r;
    const k = y > 0 ? 1 - 0.22 * y : 1 + 0.04 * y;
    pos.setXYZ(i, pos.getX(i) * k, pos.getY(i) * 1.3, pos.getZ(i) * k);
  }
  g.rotateX(Math.PI / 2);
  g.computeVertexNormals();
  return g;
}
// Cluckstorm ammo (ADR-0003): one farm silhouette per weapon, built once.
const EGG_GEO = eggGeo(0.17);
const EGG_BAND = new TorusGeometry(0.17, 0.035, 5, 16);
const SMALL_EGG_GEO = eggGeo(0.12);
const PUMPKIN_GEO = new SphereGeometry(1, 12, 8).scale(1, 0.78, 1);
const STEM_GEO = new CylinderGeometry(0.12, 0.16, 0.4, 5).translate(0, 0.9, 0);
const CHURN_GEO = new CylinderGeometry(0.28, 0.34, 0.75, 10).rotateX(Math.PI / 2);
const LID_GEO = new CylinderGeometry(0.18, 0.28, 0.2, 10)
  .rotateX(-Math.PI / 2)
  .translate(0, 0, -0.45);
const CHILI_GEO = new ConeGeometry(0.1, 0.55, 7).rotateX(-Math.PI / 2);
const CAP_GEO = new CylinderGeometry(0.1, 0.06, 0.1, 6).rotateX(Math.PI / 2).translate(0, 0, 0.3);
const TURNIP_GEO = new SphereGeometry(0.22, 10, 8);
const ROOT_GEO = new ConeGeometry(0.16, 0.38, 8).rotateX(-Math.PI / 2).translate(0, 0, -0.3);
const LEAF_GEO = new ConeGeometry(0.06, 0.4, 4).rotateX(Math.PI / 2).translate(0, 0, 0.36);
const SEED_GEO = new SphereGeometry(0.08, 8, 6).scale(0.8, 0.8, 1.5);
const FORWARD = new Vector3(0, 0, 1);

const HOT = new Color('#fff3a0');
const WARM = new Color('#ff7a1f');

/** Blend factor applied to the cross-track error of our own disc when the server copy arrives. */
const OWN_BLEND = 0.35;
/** Ticks a mortar is simulated ahead to find where it lands (8 s). */
const LANDING_LOOKAHEAD = 480;
const W = (name: string) => WEAPON_NAMES.indexOf(name);
const BIG_THUMP = W('BigThump');
const PATCH_BEAM = W('PatchBeam');

interface DiscView {
  root: Group;
  weapon: number;
  /** Our own shot, simulated locally from the moment we fired. */
  predicted: Projectile | null;
  /**
   * Someone else's shot: the server sends it once, then we fly it with the same
   * deterministic step (no targets: hits are the server's call) at the delayed
   * render time remote players are drawn at.
   */
  remote: Projectile | null;
  /** Tick `remote` is at, and its position one tick earlier (interpolation). */
  simTick: number;
  firstTick: number;
  prev: Vector3;
  lastSeen: number;
  /** Visual offset toward the server path (own shots), decays to zero. */
  offset: Vector3;
  /** Predicted impact already shown (own shots): skip the server's boom unless far off. */
  impactAt: Vector3 | null;
  /** Where a mortar will land (ring on the ground). */
  marker: Mesh | null;
  /** The ammo model inside `root`: `root` points along the flight path, `spin` turns. */
  spin: Group;
  /** 'tumble' end over end (eggs, pumpkins, churns), 'roll' about the flight line, 'flat' disc spin. */
  motion: 'tumble' | 'roll' | 'flat';
  last: Vector3;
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
  life: number;
}

/**
 * Projectiles and weapon effects. Our own shots are predicted: they appear the
 * moment we fire, fly with the same deterministic step as the server, and are
 * blended toward the server's copy when it arrives (only across the flight
 * path: along-track differences are just timing). Other shots arrive once, as
 * full-precision state (protocol v4), and are flown locally at the delayed
 * render time of the players who fired them; they disappear when the server
 * says they are gone or exploded. Explosions and tracers come from server
 * events (splash and damage are only ever decided by the server); our own
 * predicted impacts show at once. Big Thump mortars show where they will land.
 */
export class CombatFx {
  /** Hooks for audio: an explosion shown (own predicted or server), a remote projectile appearing. */
  onExplosion: (at: Vector3, radius: number, weapon: number) => void = () => {};
  onRemoteFire: (weapon: number, at: Vector3) => void = () => {};
  readonly root = new Group();
  private discs = new Map<number, DiscView>();
  private blasts: Blast[] = [];
  private tracers: Tracer[] = [];
  private readonly discMat = new MeshToonMaterial({ color: new Color('#3ff2e0') });
  private readonly enemyDiscMat = new MeshToonMaterial({ color: new Color('#ff5fa8') });
  private readonly grenadeMat = new MeshToonMaterial({ color: new Color('#ffd23a') });
  private readonly boltMat = new MeshBasicMaterial({ color: new Color('#ff3d2e') });
  private readonly toon = (c: string) => new MeshToonMaterial({ color: new Color(c) });
  private readonly eggMat = this.toon('#fff6e4');
  private readonly brownEggMat = this.toon('#e9b98a');
  private readonly pumpkinMat = this.toon('#ff8c1a');
  private readonly greenMat = this.toon('#3fae4f');
  private readonly churnMat = this.toon('#c9d0e6');
  private readonly redMat = this.toon('#e8384f');
  private readonly turnipMat = this.toon('#f4ecf6');
  private readonly purpleMat = this.toon('#9a4fd1');
  private readonly seedMat = this.toon('#c79a5a');
  private readonly beamMat = new MeshBasicMaterial({
    color: new Color('#7dffb0'),
    transparent: true,
    opacity: 0.85,
    blending: AdditiveBlending,
    depthWrite: false,
  });
  private readonly markMat = new MeshBasicMaterial({
    color: new Color('#ff3d6e'),
    transparent: true,
    opacity: 0.8,
    depthWrite: false,
    side: 2,
  });
  private readonly ownMarkMat = new MeshBasicMaterial({
    color: new Color('#3ff2e0'),
    transparent: true,
    opacity: 0.8,
    depthWrite: false,
    side: 2,
  });
  /** Aim helper: where a Big Thump would land if fired now. */
  readonly aimMarker = new Mesh(MARK_GEO, this.ownMarkMat);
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
    private readonly fx: Particles,
    private world: MoveWorld,
  ) {
    this.aimMarker.rotation.x = -Math.PI / 2;
    this.aimMarker.visible = false;
    this.aimMarker.scale.setScalar(WEAPONS[BIG_THUMP]?.splashRadius ?? 8);
    this.root.add(this.aimMarker);
  }

  /** Players someone's homing shot may steer toward (set by the game: everyone not on their team). */
  homingTargets: (owner: number) => Target[] = () => [];

  /** A new map: drop everything in flight. */
  setWorld(world: MoveWorld): void {
    this.world = world;
    for (const [id, v] of this.discs) this.remove(id, v);
  }

  /**
   * Show where a Big Thump fired with this shot would land (null hides it).
   * Simulated with the real projectile step, so the marker is exact for still air.
   */
  aim(shot: Shot | null): void {
    if (!shot || shot.weapon !== BIG_THUMP) {
      this.aimMarker.visible = false;
      return;
    }
    const at = this.landing(spawnProjectile(shot));
    this.aimMarker.visible = at !== null;
    if (at) this.aimMarker.position.set(at.x, at.y + 0.25, at.z);
  }

  private landing(src: Projectile): Vector3 | null {
    const p = { ...src };
    for (let i = 0; i < LANDING_LOOKAHEAD; i++) {
      const hit = stepProjectile(p, this.world, [], 1 / 60);
      if (hit) return hit.expired ? null : new Vector3(hit.x, hit.y, hit.z);
    }
    return null;
  }

  /** One of our predicted discs hit something (direct: the target id, or -1). */
  onPredictedImpact: (x: number, y: number, z: number, direct: number) => void = () => {};

  /** Predict shots our inputs just fired. */
  fire(shots: readonly Shot[]): void {
    for (const s of shots) {
      if (WEAPONS[s.weapon]!.kind !== WeaponKind.Projectile) continue;
      const p = spawnProjectile(s);
      const v = this.discView(p.id, true, s.weapon);
      v.predicted = p;
      v.root.position.set(p.x, p.y, p.z);
      if (s.weapon === BIG_THUMP) this.mark(v, p, true);
    }
  }

  /** One fixed tick of our predicted discs against the players as we see them. */
  stepPredicted(targets: readonly Target[], dt: number): void {
    for (const v of this.discs.values()) {
      const p = v.predicted;
      if (!p || !p.alive) continue;
      const hit = stepProjectile(p, this.world, targets, dt);
      if (hit && !hit.expired) {
        this.onPredictedImpact(hit.x, hit.y, hit.z, hit.direct);
        v.impactAt = new Vector3(hit.x, hit.y, hit.z);
        this.explosion(hit.x, hit.y, hit.z, WEAPONS[p.weapon]!.splashRadius, p.weapon);
        this.unmark(v);
      }
    }
  }

  /**
   * Server projectiles from a snapshot: `fresh` are first sent in it (full
   * state at `tick`), `live` is every projectile still in flight.
   */
  applySnapshot(
    tick: number,
    fresh: readonly NetProjectile[],
    live: readonly NetProjectile[],
    selfId: number,
  ): void {
    const now = performance.now();
    for (const sp of live) {
      const v = this.discs.get(sp.id);
      if (v) v.lastSeen = now;
    }
    for (const sp of fresh) {
      const own = Math.floor(sp.id / 65536) === selfId;
      const v = this.discView(sp.id, own, sp.weapon);
      v.lastSeen = now;
      const p = v.predicted;
      if (p) {
        if (!p.alive) continue;
        // Cross-track error between the server's path and ours.
        const d = this.tmp.set(sp.x - p.x, sp.y - p.y, sp.z - p.z);
        const dir = this.tmp2.set(p.vx, p.vy, p.vz).normalize();
        d.addScaledVector(dir, -d.dot(dir));
        if (d.lengthSq() < 25) v.offset.addScaledVector(d.sub(v.offset), OWN_BLEND);
        continue;
      }
      this.onRemoteFire(sp.weapon, this.tmp.set(sp.x, sp.y, sp.z));
      v.remote = {
        id: sp.id,
        owner: Math.floor(sp.id / 65536),
        weapon: sp.weapon,
        x: sp.x,
        y: sp.y,
        z: sp.z,
        vx: sp.vx,
        vy: sp.vy,
        vz: sp.vz,
        age: sp.age,
        alive: true,
      };
      v.simTick = tick;
      v.firstTick = tick;
      v.prev.set(sp.x, sp.y, sp.z);
      v.root.visible = false; // until the render time reaches it
      if (sp.weapon === BIG_THUMP) this.mark(v, v.remote, false);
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
    this.explosion(x, y, z, WEAPONS[weapon]?.splashRadius ?? 4, weapon);
  }

  /** A hitscan shot. The Patch Beam draws a thick green beam that lingers a little. */
  tracer(from: Vector3, to: Vector3, weapon = -1): void {
    const len = from.distanceTo(to);
    if (len < 0.5) return;
    const beam = weapon === PATCH_BEAM;
    const mesh = new Mesh(TRACER_GEO, beam ? this.beamMat : this.ringMat);
    mesh.position.copy(from);
    mesh.lookAt(to);
    mesh.scale.set(beam ? 3.5 : 1, beam ? 3.5 : 1, len);
    this.root.add(mesh);
    this.tracers.push({ mesh, age: 0, life: beam ? 0.12 : 0.09 });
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
      } else if (v.remote) {
        const r = v.remote;
        // Gone from the server for a while (or never confirmed): remove.
        if (now - v.lastSeen > 300) {
          this.remove(id, v);
          continue;
        }
        while (r.alive && v.simTick < renderTick) {
          v.prev.set(r.x, r.y, r.z);
          // Homing shots steer toward the same players the server's copy can see.
          const homing = WEAPONS[r.weapon]!.homingDegPerSec > 0;
          stepProjectile(r, this.world, homing ? this.homingTargets(r.owner) : [], 1 / tickRate);
          v.simTick++;
        }
        const f = Math.max(0, Math.min(1, 1 - (v.simTick - renderTick)));
        // Hidden until the render time reaches the moment the server first sent it.
        v.root.visible = r.alive && renderTick >= v.firstTick;
        v.root.position.set(
          v.prev.x + (r.x - v.prev.x) * f,
          v.prev.y + (r.y - v.prev.y) * f,
          v.prev.z + (r.z - v.prev.z) * f,
        );
      }
      // Point along the flight path, then tumble or roll the model inside.
      if (v.motion !== 'flat' && Number.isFinite(v.last.x)) {
        const d = this.tmp.copy(v.root.position).sub(v.last);
        if (d.lengthSq() > 1e-6) v.root.quaternion.setFromUnitVectors(FORWARD, d.normalize());
      }
      v.last.copy(v.root.position);
      if (v.motion === 'flat') v.spin.rotation.y += dt * 18;
      else if (v.motion === 'tumble') v.spin.rotation.x += dt * 9;
      else v.spin.rotation.z += dt * 12;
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
      if (tr.age > tr.life) {
        this.root.remove(tr.mesh);
        this.tracers.splice(i, 1);
      }
    }
  }

  private explosion(x: number, y: number, z: number, radius: number, weapon: number): void {
    this.onExplosion(this.tmp.set(x, y, z), radius, weapon);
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
    this.fx.explosion(at, radius);
  }

  private discView(id: number, own: boolean, weapon: number): DiscView {
    let v = this.discs.get(id);
    if (!v) {
      const root = new Group();
      const spin = new Group();
      const { meshes, motion } = this.projectileMeshes(weapon, own);
      spin.add(...meshes);
      root.add(spin);
      this.root.add(root);
      v = {
        root,
        weapon,
        predicted: null,
        remote: null,
        simTick: 0,
        firstTick: 0,
        prev: new Vector3(),
        lastSeen: performance.now(),
        offset: new Vector3(),
        impactAt: null,
        marker: null,
        spin,
        motion,
        last: new Vector3(NaN, 0, 0),
      };
      this.discs.set(id, v);
    }
    return v;
  }

  /**
   * A readable farm silhouette per weapon (Cluckstorm): eggs with a friend/foe
   * band, pumpkins, milk churns with the landing ring, chillies, turnips,
   * seeds; turret and vehicle bolts stay bolts.
   */
  private projectileMeshes(
    weapon: number,
    own: boolean,
  ): { meshes: Object3D[]; motion: DiscView['motion'] } {
    const m = (geo: import('three').BufferGeometry, mat: Material, scale = 1) => {
      const x = new Mesh(geo, mat);
      x.scale.setScalar(scale);
      return x;
    };
    const name = weapon >= 0 ? WEAPON_NAMES[weapon] : undefined;
    switch (name) {
      case 'Ringer': {
        const band = m(EGG_BAND, own ? this.discMat : this.enemyDiscMat, 1.8);
        return { meshes: [m(EGG_GEO, this.eggMat, 1.8), band], motion: 'tumble' };
      }
      case 'HandGrenade':
        return { meshes: [m(SMALL_EGG_GEO, this.brownEggMat)], motion: 'tumble' };
      case 'Bouncer':
        return {
          meshes: [m(PUMPKIN_GEO, this.pumpkinMat, 0.34), m(STEM_GEO, this.greenMat, 0.34)],
          motion: 'tumble',
        };
      case 'BigThump': {
        const ring = new Mesh(DISC_RING, this.ringMat);
        ring.scale.setScalar(1.6);
        return {
          meshes: [m(CHURN_GEO, this.churnMat), m(LID_GEO, this.redMat), ring],
          motion: 'tumble',
        };
      }
      case 'Sizzler':
        return { meshes: [m(CHILI_GEO, this.redMat), m(CAP_GEO, this.greenMat)], motion: 'roll' };
      case 'Seeker':
        return {
          meshes: [
            m(TURNIP_GEO, this.turnipMat),
            m(ROOT_GEO, this.purpleMat),
            m(LEAF_GEO, this.greenMat),
          ],
          motion: 'roll',
        };
      case 'Pip':
        return { meshes: [m(SEED_GEO, this.seedMat)], motion: 'roll' };
    }
    if (weapon >= 0 && (WEAPONS[weapon]?.category ?? 0) >= 2) {
      const bolt = m(BALL_GEO, this.boltMat, 0.18);
      bolt.scale.z = 0.6;
      return { meshes: [bolt], motion: 'roll' };
    }
    if (weapon >= 0 && WEAPONS[weapon]?.category === 1)
      return { meshes: [m(BALL_GEO, this.grenadeMat, 0.2)], motion: 'tumble' };
    const disc = new Mesh(DISC_GEO, own ? this.discMat : this.enemyDiscMat);
    const ring = new Mesh(DISC_RING, this.ringMat);
    ring.rotation.x = Math.PI / 2;
    return { meshes: [disc, ring], motion: 'flat' };
  }

  private mark(v: DiscView, p: Projectile, own: boolean): void {
    const at = this.landing(p);
    if (!at) return;
    const m = new Mesh(MARK_GEO, own ? this.ownMarkMat : this.markMat);
    m.rotation.x = -Math.PI / 2;
    m.position.set(at.x, at.y + 0.25, at.z);
    m.scale.setScalar(WEAPONS[p.weapon]!.splashRadius);
    this.root.add(m);
    v.marker = m;
  }

  private unmark(v: DiscView): void {
    if (v.marker) this.root.remove(v.marker);
    v.marker = null;
  }

  private remove(id: number, v: DiscView): void {
    this.unmark(v);
    this.root.remove(v.root);
    this.discs.delete(id);
  }

  get count(): number {
    return this.discs.size;
  }
}
