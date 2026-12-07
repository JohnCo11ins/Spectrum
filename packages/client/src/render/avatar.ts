import {
  AdditiveBlending,
  CanvasTexture,
  ConeGeometry,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Sprite,
  SpriteMaterial,
  type Bone,
  type Group,
  type Object3D,
} from 'three';
import { MoveMode, type ArmorClass } from '@spectrum/core';
import { pilot, type BoneName } from '../assets/character.js';
import { weaponModel, WEAPON_MODEL_IDS, type WeaponModelId } from '../assets/weapons.js';
import { gameMaterials } from '../assets/shared.js';

export function nameSprite(name: string): Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  ctx.font = 'bold 34px Trebuchet MS, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 8;
  ctx.strokeStyle = 'rgba(27,31,59,0.8)';
  ctx.strokeText(name, 128, 32);
  ctx.fillStyle = '#fff';
  ctx.fillText(name, 128, 32);
  const sprite = new Sprite(
    new SpriteMaterial({ map: new CanvasTexture(canvas), depthTest: false }),
  );
  sprite.scale.set(4, 1, 1);
  sprite.position.y = 2.75;
  return sprite;
}

/** Marker over a player your team's sensors spot: seen through walls. */
let spotTexture: CanvasTexture | null = null;
function spotSprite(): Sprite {
  if (!spotTexture) {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d')!;
    g.translate(32, 32);
    g.rotate(Math.PI / 4);
    g.lineWidth = 8;
    g.strokeStyle = 'rgba(27,31,59,0.85)';
    g.strokeRect(-14, -14, 28, 28);
    g.fillStyle = '#fff';
    g.fillRect(-12, -12, 24, 24);
    spotTexture = new CanvasTexture(c);
  }
  const s = new Sprite(new SpriteMaterial({ map: spotTexture, depthTest: false }));
  s.scale.set(0.9, 0.9, 1);
  s.position.y = 3.35;
  s.renderOrder = 6;
  s.visible = false;
  return s;
}

const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const FLAME = new ConeGeometry(0.12, 0.9, 10, 1, true);
FLAME.rotateX(Math.PI);
FLAME.translate(0, -0.5, 0);
let ghostMat: MeshStandardMaterial | null = null;

/** Pose targets per bone: rotation x, y, z (radians). */
type Pose = Partial<Record<BoneName, [number, number, number]>>;

/**
 * A player in the world: the skinned pilot (assets/character.ts) with a
 * weapon in hand, jet flames, skis, and procedural animation driven by the
 * movement state: idle, run cycle, ski crouch with lean into turns, jet pose
 * with trailing legs, air tuck. Blends between poses so mode changes never
 * pop.
 */
export class Avatar {
  readonly root: Group;
  readonly nozzles: Object3D[];
  private readonly bones: Record<BoneName, Bone>;
  private readonly skis: Object3D;
  private readonly flames: Mesh[] = [];
  private readonly flameMat: MeshBasicMaterial;
  private weapon: Group;
  private readonly rest = new Map<BoneName, [number, number, number]>();
  private phase = 0;
  private t = 0;
  private flame = 0;
  private lastYaw = 0;
  private lean = 0;
  private crouch = 0;

  constructor(
    readonly team: 0 | 1,
    armor: ArmorClass,
    name: string | null,
    ghost = false,
  ) {
    if (ghost && !ghostMat) {
      ghostMat = new MeshStandardMaterial({
        color: '#ffffff',
        transparent: true,
        opacity: 0.4,
        depthWrite: false,
        roughness: 0.5,
      });
    }
    const p = pilot(gameMaterials, team, armor, {
      ghost: ghost ? ghostMat : null,
      shadows: !ghost,
    });
    this.root = p.root;
    this.bones = p.bones;
    this.skis = p.skis;
    this.nozzles = p.nozzles;
    for (const [n, b] of Object.entries(this.bones))
      this.rest.set(n as BoneName, [b.rotation.x, b.rotation.y, b.rotation.z]);
    this.flameMat = new MeshBasicMaterial({
      color: team === 0 ? 0xffc06a : 0x8af0ff,
      transparent: true,
      opacity: 0.85,
      blending: AdditiveBlending,
      depthWrite: false,
    });
    for (const n of this.nozzles) {
      const f = new Mesh(FLAME, this.flameMat);
      f.visible = false;
      n.add(f);
      this.flames.push(f);
    }
    // Weapon in the right hand (setWeapon follows the snapshot's weapon).
    this.weapon = this.handModel('ringer');
    if (name) this.root.add(nameSprite(name));
    this.root.add(this.spot);
  }

  private readonly spot = spotSprite();
  private weaponId: WeaponModelId = 'ringer';

  private handModel(id: WeaponModelId): Group {
    const w = handTemplate(id, this.team).clone();
    w.position.set(0, -0.36, -0.12);
    w.rotation.x = Math.PI / 2;
    this.bones.foreR.add(w);
    return w;
  }

  /** Show the weapon this player holds. */
  setWeapon(id: WeaponModelId): void {
    if (id === this.weaponId) return;
    this.weaponId = id;
    this.bones.foreR.remove(this.weapon);
    this.weapon = this.handModel(id);
  }

  /** Marked as spotted by our sensors (enemies only). */
  setSpotted(on: boolean): void {
    this.spot.visible = on;
  }

  /**
   * Pose for this frame. `vel` is the world velocity (m/s); yaw faces -Z at 0.
   */
  pose(yaw: number, mode: MoveMode, vel: { x: number; y: number; z: number }, dt: number): void {
    this.t += dt;
    const jetting = mode === MoveMode.Jetting;
    const skiing = mode === MoveMode.Skiing;
    const walking = mode === MoveMode.Walking;
    this.root.rotation.y = yaw;
    // Speed along the facing and sideways.
    const fx = -Math.sin(yaw);
    const fz = -Math.cos(yaw);
    const fwd = vel.x * fx + vel.z * fz;
    const speed = Math.hypot(vel.x, vel.z);
    // Turn rate -> lean (skiing and jetting bank into turns).
    let dyaw = yaw - this.lastYaw;
    dyaw = Math.atan2(Math.sin(dyaw), Math.cos(dyaw));
    this.lastYaw = yaw;
    const turn = dt > 0 ? dyaw / dt : 0;
    const leanTarget = skiing || jetting ? Math.max(-0.5, Math.min(0.5, -turn * speed * 0.012)) : 0;
    const k = 1 - Math.pow(0.002, dt);
    this.lean = lerp(this.lean, leanTarget, k * 0.6);

    const pose: Pose = {};
    let hipsDrop = 0;
    if (skiing) {
      // Tuck: knees bent, chest forward, arms tucked; deeper with speed.
      const tuck = Math.min(1, speed / 60);
      hipsDrop = 0.12 + tuck * 0.1;
      pose.spine = [-0.35 - tuck * 0.2, 0, 0];
      pose.head = [0.3 + tuck * 0.15, 0, 0];
      pose.legL = [-0.55 - tuck * 0.2, 0, 0.08];
      pose.legR = [-0.35 - tuck * 0.2, 0, -0.08];
      pose.shinL = [0.9 + tuck * 0.3, 0, 0];
      pose.shinR = [0.75 + tuck * 0.3, 0, 0];
      pose.armL = [-0.5, 0, 0.35];
      pose.foreL = [-0.8, 0, 0];
      pose.armR = [-0.9, 0, -0.2];
      pose.foreR = [-0.5, 0, 0];
    } else if (jetting) {
      // Superhero: legs trail behind and apart, chest into the direction of travel.
      const fly = Math.min(1, Math.max(0, fwd) / 40);
      pose.spine = [-0.15 - fly * 0.35, 0, 0];
      pose.head = [0.15 + fly * 0.35, 0, 0];
      pose.legL = [0.25 + fly * 0.35, 0, 0.12];
      pose.legR = [0.15 + fly * 0.35, 0, -0.12];
      pose.shinL = [0.55 + Math.sin(this.t * 9) * 0.05, 0, 0];
      pose.shinR = [0.35 + Math.sin(this.t * 9 + 1) * 0.05, 0, 0];
      pose.armL = [0.2, 0, 0.45];
      pose.foreL = [-0.3, 0, 0];
      pose.armR = [-1.1, 0, -0.1];
      pose.foreR = [-0.4, 0, 0];
    } else if (walking && speed > 0.4) {
      // Run cycle: stride length follows speed.
      this.phase += dt * Math.min(14, 3 + speed * 1.1);
      const s = Math.sin(this.phase);
      const c = Math.cos(this.phase);
      const amp = Math.min(1, speed / 7);
      hipsDrop = -Math.abs(c) * 0.05 * amp;
      pose.spine = [-0.12 * amp, s * 0.12 * amp, 0];
      pose.legL = [s * 0.8 * amp, 0, 0];
      pose.legR = [-s * 0.8 * amp, 0, 0];
      pose.shinL = [Math.max(0, -c) * 1.1 * amp + 0.1, 0, 0];
      pose.shinR = [Math.max(0, c) * 1.1 * amp + 0.1, 0, 0];
      pose.armL = [-s * 0.6 * amp, 0, 0.12];
      pose.foreL = [-0.6, 0, 0];
      pose.armR = [-1.0, 0, -0.1];
      pose.foreR = [-0.45, 0, 0];
    } else if (!walking) {
      // Airborne without jets: knees up a little, arms out for balance.
      const fall = Math.max(-1, Math.min(1, vel.y / 15));
      pose.legL = [-0.4 + fall * 0.2, 0, 0.1];
      pose.legR = [-0.15 + fall * 0.2, 0, -0.1];
      pose.shinL = [0.8, 0, 0];
      pose.shinR = [0.5, 0, 0];
      pose.armL = [-0.2, 0, 0.7 - fall * 0.2];
      pose.foreL = [-0.3, 0, 0];
      pose.armR = [-1.0, 0, -0.25];
      pose.foreR = [-0.4, 0, 0];
    } else {
      // Idle: breathing, weapon held ready.
      const br = Math.sin(this.t * 1.8);
      pose.spine = [0.02 * br, 0, 0];
      pose.head = [-0.03 * br, Math.sin(this.t * 0.4) * 0.2, 0];
      pose.armL = [-0.15, 0, 0.12 + br * 0.02];
      pose.foreL = [-0.4, 0, 0];
      pose.armR = [-0.9, 0, -0.1];
      pose.foreR = [-0.5, 0, 0];
    }
    this.crouch = lerp(this.crouch, hipsDrop, k);
    const b = this.bones;
    b.hips.position.y = 0.95 - this.crouch;
    b.root.rotation.z = this.lean;
    for (const [n, bone] of Object.entries(b) as [BoneName, Bone][]) {
      if (n === 'root') continue;
      const target = pose[n] ?? this.rest.get(n)!;
      bone.rotation.x = lerp(bone.rotation.x, target[0], k);
      bone.rotation.y = lerp(bone.rotation.y, target[1], k);
      bone.rotation.z = lerp(bone.rotation.z, target[2], k);
    }
    this.flame += dt * 40;
    for (let i = 0; i < this.flames.length; i++) {
      const f = this.flames[i]!;
      f.visible = jetting;
      if (jetting) f.scale.set(1, 0.8 + 0.3 * Math.sin(this.flame + i * 2.1), 1);
    }
    this.skis.visible = skiing;
  }

  dispose(): void {
    this.root.traverse((o) => {
      if (o instanceof Mesh && o.geometry !== FLAME) o.geometry.dispose();
      if (o instanceof Sprite) {
        o.material.map?.dispose();
        o.material.dispose();
      }
    });
    this.flameMat.dispose();
  }
}

/**
 * Third-person weapon models, built once per weapon and team; avatars hold
 * clones that share geometry and materials. Building a recipe takes
 * milliseconds, and 30 players switching weapons used to rebuild one per switch.
 */
const handTemplates = new Map<string, Group>();
function handTemplate(id: WeaponModelId, team: 0 | 1): Group {
  const key = `${id}/${team}`;
  let t = handTemplates.get(key);
  if (!t) {
    t = weaponModel(gameMaterials, id, team);
    handTemplates.set(key, t);
  }
  return t;
}

/** Build every hand model up front (while loading), so no frame pays for one. */
export function prewarmHandModels(): void {
  for (const id of WEAPON_MODEL_IDS) for (const team of [0, 1] as const) handTemplate(id, team);
}
