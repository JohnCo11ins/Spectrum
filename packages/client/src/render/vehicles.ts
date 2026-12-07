import {
  Color,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  Quaternion,
  Vector3,
  type Object3D,
} from 'three';
import {
  SEATS,
  VEHICLES,
  dequantizeVehicleAngle,
  type NetVehicle,
  type Target,
  type VehicleState,
} from '@spectrum/core';
import { Palette } from './palette.js';
import { gameMaterials } from '../assets/shared.js';
import { VEHICLE_RECIPES, type VehicleAsset } from '../assets/vehicles.js';
import type { Particles } from './particles.js';

const BAR_GEO = new PlaneGeometry(2, 0.18);
const BAR_FILL_GEO = new PlaneGeometry(2, 0.18).translate(1, 0, 0);
const INK = new Color('#1b1f3b');
const WRECK = new MeshStandardMaterial({ name: 'wreck', color: '#3a3448', roughness: 0.9 });
/** Samples kept per vehicle (about half a second at 20 Hz snapshots). */
const KEEP = 12;
/** Extrapolate at most this many ticks past the newest sample. */
const MAX_EXTRAPOLATE = 8;

interface Sample {
  tick: number;
  v: NetVehicle;
}

/** A vehicle as drawn this frame (interpolated or predicted). */
export interface VehiclePose {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  pitch: number;
  roll: number;
}

interface View {
  id: number;
  kind: number;
  team: 0 | 1;
  asset: VehicleAsset;
  glow: MeshStandardMaterial;
  bar: Mesh;
  barBack: Mesh;
  samples: Sample[];
  pose: VehiclePose;
  latest: NetVehicle;
  seen: number;
  wrecked: boolean;
  smoke: number;
  /** Seconds of boost glow left (fades). */
  boost: number;
}

const tmpQ = new Quaternion();

/**
 * Vehicles from snapshots, drawn at the same delayed render time as remote
 * players (lerp between the bracketing samples, short extrapolation past the
 * newest). The vehicle we drive is drawn from our own prediction instead, so
 * it answers the stick with no delay. Damage shows in stages: smoke under
 * half health, fire under a quarter, then a charred wreck that smokes until
 * the server removes it.
 */
export class VehicleViews {
  readonly root = new Group();
  private views = new Map<number, View>();
  private readonly tmp = new Vector3();
  private readonly tmp2 = new Vector3();
  private t = 0;
  /** The vehicle we drive (drawn from prediction). */
  ownId = -1;

  constructor(private readonly fx: Particles) {}

  clear(): void {
    for (const v of this.views.values()) this.drop(v);
    this.views.clear();
  }

  apply(tick: number, vehicles: readonly NetVehicle[]): void {
    const now = performance.now();
    for (const n of vehicles) {
      let v = this.views.get(n.id);
      if (!v || v.kind !== n.kind || v.team !== n.team) {
        if (v) this.drop(v);
        v = this.build(n);
        this.views.set(n.id, v);
        this.root.add(v.asset.root);
      }
      const last = v.samples[v.samples.length - 1];
      if (!last || tick > last.tick) v.samples.push({ tick, v: n });
      if (v.samples.length > KEEP) v.samples.shift();
      if (n.boosting && !v.latest.boosting) v.boost = 0.6;
      v.latest = n;
      v.seen = now;
    }
    for (const [id, v] of this.views) {
      if (now - v.seen > 1500) {
        this.drop(v);
        this.views.delete(id);
      }
    }
  }

  private drop(v: View): void {
    this.root.remove(v.asset.root);
    v.glow.dispose();
  }

  /**
   * Per frame at `renderTick`. `own` is our predicted vehicle (render
   * interpolated by the caller) when we drive one.
   */
  update(dt: number, renderTick: number, own: VehicleState | null): void {
    this.t += dt;
    for (const v of this.views.values()) {
      if (v.id === this.ownId && own) {
        const p = v.pose;
        p.x = own.px;
        p.y = own.py;
        p.z = own.pz;
        p.vx = own.vx;
        p.vy = own.vy;
        p.vz = own.vz;
        p.yaw = own.yaw;
        p.pitch = own.pitch;
        p.roll = own.roll;
      } else this.sample(v, renderTick);
      this.draw(v, dt);
    }
  }

  private sample(v: View, t: number): void {
    const s = v.samples;
    if (!s.length) return;
    let a = s[0]!;
    let b = a;
    for (let i = s.length - 1; i >= 0; i--) {
      if (s[i]!.tick <= t) {
        a = s[i]!;
        b = s[i + 1] ?? a;
        break;
      }
    }
    const p = v.pose;
    if (a === b) {
      // Past the newest sample (or before the oldest): extrapolate a little.
      const dtk = Math.max(0, Math.min(MAX_EXTRAPOLATE, t - a.tick)) / 60;
      const n = a.v;
      p.x = n.x + n.vx * dtk;
      p.y = n.y + n.vy * dtk;
      p.z = n.z + n.vz * dtk;
      p.vx = n.vx;
      p.vy = n.vy;
      p.vz = n.vz;
      p.yaw = dequantizeVehicleAngle(n.yaw);
      p.pitch = dequantizeVehicleAngle(n.pitch);
      p.roll = dequantizeVehicleAngle(n.roll);
      return;
    }
    const k = (t - a.tick) / (b.tick - a.tick);
    const A = a.v;
    const B = b.v;
    p.x = A.x + (B.x - A.x) * k;
    p.y = A.y + (B.y - A.y) * k;
    p.z = A.z + (B.z - A.z) * k;
    p.vx = A.vx + (B.vx - A.vx) * k;
    p.vy = A.vy + (B.vy - A.vy) * k;
    p.vz = A.vz + (B.vz - A.vz) * k;
    p.yaw = lerpAngle(dequantizeVehicleAngle(A.yaw), dequantizeVehicleAngle(B.yaw), k);
    p.pitch = lerpAngle(dequantizeVehicleAngle(A.pitch), dequantizeVehicleAngle(B.pitch), k);
    p.roll = lerpAngle(dequantizeVehicleAngle(A.roll), dequantizeVehicleAngle(B.roll), k);
  }

  private draw(v: View, dt: number): void {
    const n = v.latest;
    const p = v.pose;
    const root = v.asset.root;
    root.position.set(p.x, p.y, p.z);
    root.rotation.set(p.pitch, p.yaw, p.roll, 'YXZ');
    if (n.wreck && !v.wrecked) this.wreck(v);
    v.boost = Math.max(0, v.boost - dt);
    if (n.boosting) v.boost = Math.max(v.boost, 0.25);
    const team = Palette.team[v.team];
    if (!v.wrecked) {
      const hurt = n.health < 0.25 ? 0.4 : 1;
      v.glow.emissiveIntensity = (0.55 + v.boost * 1.5) * hurt;
      v.glow.color.copy(team);
    }
    for (const s of v.asset.spinners) s.rotation.y += dt * (v.wrecked ? 0 : 18);
    if (v.asset.head) {
      // The gunner's aim isn't networked: the belly gun faces along the hull, swaying.
      v.asset.head.rotation.y = Math.sin(this.t * 0.7 + v.id) * 0.4;
    }
    v.bar.visible = v.barBack.visible = v.id !== this.ownId && !v.wrecked;
    v.bar.scale.x = Math.max(0.001, n.health);
    (v.bar.material as MeshBasicMaterial).color.set(n.health < 0.3 ? '#ff5b3b' : '#7dff8a');
    const speed = Math.hypot(p.vx, p.vy, p.vz);
    // Exhaust: particles stream backwards out of each nozzle, more when boosting.
    if (!v.wrecked) {
      const fwd = this.tmp2.set(0, 0, -1).applyQuaternion(root.quaternion);
      const push = 18 + (n.boosting ? 30 : 0);
      for (const e of v.asset.exhausts) {
        e.getWorldPosition(this.tmp);
        const vel = this.tmp2.set(
          p.vx - fwd.x * push,
          p.vy - fwd.y * push + 9,
          p.vz - fwd.z * push,
        );
        this.fx.emit(this.tmp, vel, n.boosting ? 3 : 1, v.team);
        fwd.set(0, 0, -1).applyQuaternion(root.quaternion);
      }
      // Hover pads kick up snow when close to the ground.
      if (n.grounded && speed > 4)
        for (const pad of v.asset.pads) {
          pad.getWorldPosition(this.tmp);
          this.tmp2.set(p.vx, p.vy, p.vz);
          this.fx.spray(this.tmp, this.tmp2, speed);
        }
      if (n.flare && Math.random() < 0.5) {
        root.localToWorld(this.tmp.set(0, 0.5, VEHICLES[v.kind]!.length * 0.5));
        this.fx.sparks(this.tmp, 3);
      }
    }
    // Damage: smoke under half health, fire and black smoke under a quarter, wrecks smoulder.
    if (v.wrecked || n.health < 0.5) {
      v.smoke -= dt;
      if (v.smoke <= 0) {
        const own = v.id === this.ownId;
        v.smoke = (v.wrecked ? 0.2 : n.health < 0.25 ? 0.08 : 0.18) * (own ? 2.5 : 1);
        // Our own vehicle smokes from the tail, so the chase camera can still see ahead.
        const d = VEHICLES[v.kind]!;
        root.localToWorld(this.tmp.set(0, d.height * (own ? 0.5 : 1), own ? d.length * 0.5 : 0));
        this.fx.smoke(this.tmp, v.wrecked ? 2 : 1);
        if (!v.wrecked && n.health < 0.25) this.fx.sparks(this.tmp, 2);
      }
    }
  }

  private wreck(v: View): void {
    v.wrecked = true;
    v.asset.root.traverse((o: Object3D) => {
      if (o instanceof Mesh && o !== v.bar && o !== v.barBack) o.material = WRECK;
    });
    v.glow.emissiveIntensity = 0;
  }

  private build(n: NetVehicle): View {
    const glow = new MeshStandardMaterial({
      color: Palette.team[n.team].clone(),
      roughness: 0.3,
      emissive: Palette.team[n.team].clone(),
      emissiveIntensity: 0.55,
    });
    const recipe = VEHICLE_RECIPES[n.kind] ?? VEHICLE_RECIPES[0];
    const asset = recipe(gameMaterials, n.team, glow);
    const barBack = new Mesh(
      BAR_GEO,
      new MeshBasicMaterial({ color: INK, depthTest: false, transparent: true, opacity: 0.6 }),
    );
    const bar = new Mesh(
      BAR_FILL_GEO,
      new MeshBasicMaterial({ color: '#7dff8a', depthTest: false }),
    );
    bar.position.set(-1, asset.barY, 0.01);
    barBack.position.set(0, asset.barY, 0);
    bar.renderOrder = barBack.renderOrder = 5;
    asset.root.add(barBack, bar);
    return {
      id: n.id,
      kind: n.kind,
      team: n.team,
      asset,
      glow,
      bar,
      barBack,
      samples: [],
      pose: { x: n.x, y: n.y, z: n.z, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0, roll: 0 },
      latest: n,
      seen: 0,
      wrecked: false,
      smoke: 0,
      boost: 0,
    };
  }

  /** Billboard the health bars toward the camera. */
  face(camera: { quaternion: Quaternion }): void {
    for (const v of this.views.values()) {
      v.bar.quaternion.copy(
        tmpQ.copy(v.asset.root.quaternion).invert().multiply(camera.quaternion),
      );
      v.barBack.quaternion.copy(v.bar.quaternion);
    }
  }

  /** Where a seated player is drawn: the seat on the vehicle as drawn this frame. */
  seat(
    playerId: number,
    out: Vector3,
  ): { yaw: number; exposed: boolean; vehicle: number; slot: number } | null {
    for (const v of this.views.values()) {
      const slot = v.latest.seats.indexOf(playerId);
      if (slot < 0 || v.wrecked) continue;
      const sd = SEATS[v.kind]![slot];
      if (!sd) continue;
      v.asset.root.localToWorld(out.set(sd.x, sd.y, sd.z));
      return { yaw: v.pose.yaw, exposed: sd.exposed, vehicle: v.id, slot };
    }
    return null;
  }

  /** The latest networked row of a vehicle. */
  get(id: number): NetVehicle | null {
    return this.views.get(id)?.latest ?? null;
  }

  /** The vehicle a player sits in (from the latest rows), or null. */
  vehicleOf(playerId: number): NetVehicle | null {
    for (const v of this.views.values()) if (v.latest.seats.includes(playerId)) return v.latest;
    return null;
  }

  /** Drawn pose of a vehicle (camera, effects). */
  pose(id: number): VehiclePose | null {
    return this.views.get(id)?.pose ?? null;
  }

  /** Every vehicle as drawn (audio, the lock cone, the minimap). */
  list(): { net: NetVehicle; pose: VehiclePose }[] {
    return [...this.views.values()].map((v) => ({ net: v.latest, pose: v.pose }));
  }

  /** Enemy vehicles as hitboxes for our predicted projectiles. */
  targets(myTeam: number, idBase: number): Target[] {
    const out: Target[] = [];
    for (const v of this.views.values()) {
      if (v.team === myTeam || v.latest.wreck) continue;
      const d = VEHICLES[v.kind]!;
      out.push({
        id: idBase + v.id,
        x: v.pose.x,
        y: v.pose.y,
        z: v.pose.z,
        radius: Math.max(d.radius, d.length * 0.4),
        height: d.height,
        alive: true,
        mass: d.mass,
      });
    }
    return out;
  }

  get count(): number {
    return this.views.size;
  }
}

function lerpAngle(a: number, b: number, k: number): number {
  let d = b - a;
  d = Math.atan2(Math.sin(d), Math.cos(d));
  return a + d * k;
}
