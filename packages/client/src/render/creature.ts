import {
  AnimationMixer,
  BufferGeometry,
  Float32BufferAttribute,
  Matrix3,
  Matrix4,
  CanvasTexture,
  Group,
  LoopOnce,
  LoopRepeat,
  Mesh,
  Object3D,
  Frustum,
  Matrix4 as M4,
  Quaternion,
  Sphere,
  SRGBColorSpace,
  SkinnedMesh,
  Vector3,
  type AnimationAction,
  type AnimationClip,
  type Bone,
  type Material,
  type MeshStandardMaterial,
  type Texture,
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { MoveMode, type ArmorClass } from '@spectrum/core';
import { TEAM_COLORS } from '../assets/swatches.js';

/**
 * Cluckstorm animals (ADR-0003): rigged, textured glTF characters made with
 * Meshy and packed by tools/character-import.ts. Clips come with the file
 * (idle, run, runGun, fall, hit, death, victory, taunt); on top of them this
 * adds what a clip library can't know about: the weapon arm aimed forward, a
 * ski crouch, a jet lean, banking into turns, and squash and stretch.
 */

export interface CreatureSpec {
  url: string;
  /** Model metres to world metres. */
  scale: number;
  /** Jet nozzles in model space (metres; the model faces +Z). */
  nozzles: [number, number, number][];
}

/** Which animal plays which class. Classes without one keep the pilot. */
export const CREATURES: Partial<Record<ArmorClass, CreatureSpec>> = {
  // Heights in game: Chicken 1.6 m, Pig 1.85 m, Cow 2.2 m.
  Light: {
    url: new URL('../../../../art/import/char_chicken.glb', import.meta.url).href,
    scale: 0.95,
    nozzles: [
      [0.46, 0.5, -0.31],
      [-0.46, 0.5, -0.31],
    ],
  },
  Medium: {
    url: new URL('../../../../art/import/char_pig.glb', import.meta.url).href,
    scale: 1,
    nozzles: [
      [0.5, 0.65, -0.37],
      [-0.5, 0.65, -0.37],
    ],
  },
  Heavy: {
    url: new URL('../../../../art/import/char_cow.glb', import.meta.url).href,
    scale: 1.05,
    nozzles: [
      [0.51, 0.84, -0.42],
      [-0.51, 0.84, -0.42],
    ],
  },
};

interface Template {
  scene: Group;
  clips: AnimationClip[];
  /** Base colour map recoloured per team (the jetpack's teal becomes the team colour). */
  maps: [Texture | null, Texture | null];
}

const templates = new Map<ArmorClass, Template>();
const listeners = new Set<() => void>();

export function creatureTemplate(armor: ArmorClass): Template | null {
  return templates.get(armor) ?? null;
}

/** Called once each time an animal finishes loading (avatars swap bodies). */
export function onCreatureLoaded(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Load every animal in the background. Failures keep the pilot for that class. */
export function loadCreatures(): Promise<void> {
  const loader = new GLTFLoader();
  return Promise.all(
    (Object.entries(CREATURES) as [ArmorClass, CreatureSpec][]).map(async ([armor, spec]) => {
      try {
        const gltf = await loader.loadAsync(spec.url);
        let base: MeshStandardMaterial | null = null;
        gltf.scene.traverse((o) => {
          if (o instanceof Mesh) {
            o.castShadow = true;
            base ??= o.material as MeshStandardMaterial;
          }
        });
        const map = (base as MeshStandardMaterial | null)?.map ?? null;
        templates.set(armor, {
          scene: gltf.scene,
          clips: gltf.animations,
          maps: [teamMap(map, 0), teamMap(map, 1)],
        });
        for (const fn of listeners) fn();
      } catch (err) {
        console.warn(`creature ${armor} failed to load`, err);
      }
    }),
  ).then(() => undefined);
}

/** Recolour teal pixels (the jetpack) to a team colour, keeping their shading. */
function teamMap(src: Texture | null, team: 0 | 1): Texture | null {
  const img = src?.image as CanvasImageSource & { width: number; height: number };
  if (!src || !img?.width || typeof document === 'undefined') return src;
  const c = document.createElement('canvas');
  c.width = img.width;
  c.height = img.height;
  const g = c.getContext('2d', { willReadFrequently: true });
  if (!g) return src;
  g.drawImage(img, 0, 0);
  const data = g.getImageData(0, 0, c.width, c.height);
  const px = data.data;
  const hex = TEAM_COLORS[team];
  const tr = parseInt(hex.slice(1, 3), 16);
  const tg = parseInt(hex.slice(3, 5), 16);
  const tb = parseInt(hex.slice(5, 7), 16);
  for (let i = 0; i < px.length; i += 4) {
    const r = px[i]!;
    const gr = px[i + 1]!;
    const b = px[i + 2]!;
    const max = Math.max(r, gr, b);
    const min = Math.min(r, gr, b);
    if (max < 24 || max - min < 0.25 * max) continue; // greys, whites, near-black
    // Teal: green and blue both well above red.
    if (!(gr > r * 1.35 && b > r * 1.2 && Math.abs(gr - b) < 0.45 * max)) continue;
    const lum = (0.3 * r + 0.59 * gr + 0.11 * b) / 255;
    const k = Math.min(1.6, lum * 2.6);
    px[i] = Math.min(255, tr * k);
    px[i + 1] = Math.min(255, tg * k);
    px[i + 2] = Math.min(255, tb * k);
  }
  g.putImageData(data, 0, 0);
  const t = new CanvasTexture(c);
  t.flipY = src.flipY;
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = src.anisotropy;
  return t;
}

export interface ArmPiece {
  /** The right arm cut from the animal's own mesh, hand at the origin (model metres). */
  geometry: BufferGeometry;
  material: Material;
  /** Unit vector from the hand back toward the shoulder, in the same space. */
  toShoulder: Vector3;
}

/** Where the camera is and what it sees, for creature LOD (main.ts sets it each frame). */
const lodViewer = new Vector3(0, 1e6, 0);
const lodAt = new Vector3();
const LOD_DISTANCE = 30;
const viewFrustum = new Frustum();
let haveFrustum = false;
const frustumM = new M4();
const bodySphere = new Sphere(new Vector3(), 2.5);
export function setLodViewer(
  p: Vector3,
  camera?: { projectionMatrix: M4; matrixWorldInverse: M4 },
): void {
  lodViewer.copy(p);
  if (camera) {
    frustumM.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    viewFrustum.setFromProjectionMatrix(frustumM);
    haveFrustum = true;
  }
}
/**
 * How often a creature's animation runs, by distance: every frame up close,
 * every 2nd to 4th frame further out (frames are spread across creatures).
 */
function animEvery(d: number): number {
  return d < LOD_DISTANCE ? 1 : d < 80 ? 2 : d < 160 ? 3 : 4;
}
let creatureSeq = 0;

const arms = new Map<ArmorClass, ArmPiece | null>();
const ARM_BONES = new Set(['RightArm', 'RightForeArm', 'RightHand']);

/**
 * The animal's right arm, for the first-person view: every triangle of the
 * bind pose whose three vertices follow the arm bones most, so the wing,
 * trotter or hoof looks exactly like the body.
 */
export function armPiece(armor: ArmorClass): ArmPiece | null {
  if (arms.has(armor)) return arms.get(armor)!;
  const tpl = templates.get(armor);
  if (!tpl) return null;
  let skinned: SkinnedMesh | null = null;
  tpl.scene.traverse((o) => {
    if (!skinned && o instanceof SkinnedMesh && !o.name.endsWith('_LOD1')) skinned = o;
  });
  const mesh = skinned as SkinnedMesh | null;
  if (!mesh) {
    arms.set(armor, null);
    return null;
  }
  tpl.scene.updateMatrixWorld(true);
  const bones = mesh.skeleton.bones;
  const hand = bones.find((b) => b.name === 'RightHand');
  const shoulder = bones.find((b) => b.name === 'RightArm');
  const g = mesh.geometry;
  const pos = g.getAttribute('position');
  const nor = g.getAttribute('normal');
  const uv = g.getAttribute('uv');
  const si = g.getAttribute('skinIndex');
  const sw = g.getAttribute('skinWeight');
  if (!hand || !shoulder || !pos || !si || !sw) {
    arms.set(armor, null);
    return null;
  }
  const onArm = new Uint8Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    let best = 0;
    let bw = -1;
    for (let k = 0; k < 4; k++) {
      const w = sw.getComponent(i, k);
      if (w > bw) {
        bw = w;
        best = si.getComponent(i, k);
      }
    }
    onArm[i] = ARM_BONES.has(bones[best]?.name ?? '') ? 1 : 0;
  }
  const index = g.getIndex();
  const tri = (t: number, c: number) => (index ? index.getX(t * 3 + c) : t * 3 + c);
  const triangles = (index ? index.count : pos.count) / 3;
  const P: number[] = [];
  const N: number[] = [];
  const U: number[] = [];
  const handAt = hand.getWorldPosition(new Vector3());
  // Skin each vertex through its bones (bind pose): quantised skinned meshes keep
  // their scale in the inverse bind matrices, not on the node.
  const m = mesh.matrixWorld;
  const v = new Vector3();
  const bm = new Matrix4();
  const nm = new Matrix3();
  const best = (i: number) => {
    let b = 0;
    let bw = -1;
    for (let k = 0; k < 4; k++)
      if (sw.getComponent(i, k) > bw) {
        bw = sw.getComponent(i, k);
        b = si.getComponent(i, k);
      }
    return b;
  };
  // Hand-relative bind position of a vertex, and whether it lies in a capsule
  // round the upper arm, forearm and hand: straps, tanks and shoulder pads that
  // the rig gave to the arm bones stay behind.
  const shoulderAt = shoulder.getWorldPosition(new Vector3());
  const axis = shoulderAt.clone().sub(handAt);
  const len = axis.length();
  axis.divideScalar(len || 1);
  const sv = new Vector3();
  const skinnedAt = (i: number) => {
    sv.fromBufferAttribute(pos, i);
    mesh.applyBoneTransform(i, sv);
    return sv.applyMatrix4(m).sub(handAt);
  };
  const near = (i: number) => {
    const p = skinnedAt(i);
    const along = p.dot(axis);
    if (along < -0.45 * len || along > 0.92 * len) return false;
    const off = p.addScaledVector(axis, -along).length();
    return off < 0.42 * len;
  };
  for (let t = 0; t < triangles; t++) {
    const a = tri(t, 0);
    const b = tri(t, 1);
    const c = tri(t, 2);
    if (!onArm[a] || !onArm[b] || !onArm[c]) continue;
    if (!near(a) || !near(b) || !near(c)) continue;
    for (const i of [a, b, c]) {
      v.copy(skinnedAt(i));
      P.push(v.x, v.y, v.z);
      if (nor) {
        const bi = best(i);
        bm.multiplyMatrices(bones[bi]!.matrixWorld, mesh.skeleton.boneInverses[bi]!);
        nm.getNormalMatrix(bm.premultiply(m));
        v.fromBufferAttribute(nor, i).applyMatrix3(nm).normalize();
        N.push(v.x, v.y, v.z);
      }
      if (uv) U.push(uv.getX(i), uv.getY(i));
    }
  }
  if (P.length === 0) {
    arms.set(armor, null);
    return null;
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(P, 3));
  if (N.length) geometry.setAttribute('normal', new Float32BufferAttribute(N, 3));
  else geometry.computeVertexNormals();
  if (U.length) geometry.setAttribute('uv', new Float32BufferAttribute(U, 2));
  geometry.computeBoundingSphere();
  const toShoulder = shoulder.getWorldPosition(new Vector3()).sub(handAt).normalize();
  const piece = { geometry, material: mesh.material as Material, toShoulder };
  arms.set(armor, piece);
  return piece;
}

const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const X = new Vector3(1, 0, 0);
const Z = new Vector3(0, 0, 1);
/** Upper weapon arm: forward, a little down and in (the right hand is on -X). */
const ARM_DIR = new Vector3(0.25, -0.35, 1).normalize();
const tq = new Quaternion();
const pq = new Quaternion();
const iq = new Quaternion();
const va = new Vector3();
const vb = new Vector3();

type Clip = 'idle' | 'run' | 'runGun' | 'fall' | 'hit' | 'death' | 'victory' | 'taunt';

/** One animal in the world. The caller owns placement; this owns the pose. */
export class CreatureBody {
  readonly root = new Group();
  readonly nozzles: Object3D[] = [];
  /** Where the held weapon goes (follows the right hand, faces forward). */
  readonly hand = new Object3D();
  private readonly model: Object3D;
  private readonly inner = new Group();
  private readonly mixer: AnimationMixer;
  private readonly actions = new Map<string, AnimationAction>();
  private readonly bones = new Map<string, Bone>();
  private current: AnimationAction | null = null;
  private oneShot: AnimationAction | null = null;
  private lastYaw = 0;
  private lean = 0;
  private crouch = 0;
  private jet = 0;
  private squash = 0;
  private squashV = 0;
  private wasAir = false;
  private fallSpeed = 0;
  private readonly ownMaterials: Material[] = [];
  /** Full-detail meshes and their LOD1 stand-ins (tools/character-lod.ts). */
  private readonly full: Object3D[] = [];
  private readonly lod: Object3D[] = [];
  private lodOn: boolean | null = null;
  /** Bone -> its ancestors below the model root, outermost first (model-space maths without matrices). */
  private readonly chains = new Map<Object3D, Object3D[]>();
  /** Animation throttling: frame counter offset and time not yet given to the mixer. */
  private readonly seq = creatureSeq++;
  private frame = 0;
  private pendingDt = 0;

  constructor(
    tpl: Template,
    readonly spec: CreatureSpec,
    team: 0 | 1,
    opts: { ghost?: Material | null; shadows?: boolean } = {},
  ) {
    this.model = cloneSkinned(tpl.scene);
    this.model.traverse((o) => {
      if (o instanceof SkinnedMesh || o instanceof Mesh) {
        o.castShadow = opts.shadows !== false;
        o.frustumCulled = false; // bounds don't follow the skeleton
        if (opts.ghost) o.material = opts.ghost;
        else if (tpl.maps[team]) {
          const m = (o.material as MeshStandardMaterial).clone();
          m.map = tpl.maps[team];
          o.material = m;
          this.ownMaterials.push(m);
        }
      }
      if ((o as Bone).isBone) this.bones.set(o.name, o as Bone);
      if (o instanceof SkinnedMesh) (o.name.endsWith('_LOD1') ? this.lod : this.full).push(o);
    });
    // Nothing to swap to without a LOD: always full detail.
    if (this.lod.length === 0) this.full.length = 0;
    this.inner.add(this.model);
    this.inner.scale.setScalar(spec.scale);
    // The model faces +Z; game yaw 0 faces -Z.
    this.inner.rotation.y = Math.PI;
    this.root.add(this.inner);
    this.mixer = new AnimationMixer(this.model);
    for (const clip of tpl.clips) this.actions.set(clip.name, this.mixer.clipAction(clip));
    // Nozzles ride the upper spine (where the jetpack is bound).
    const spine = this.bones.get('Spine');
    this.model.updateMatrixWorld(true);
    for (const [x, y, z] of spec.nozzles) {
      const n = new Object3D();
      n.position.set(x, y, z);
      this.model.add(n);
      spine?.attach(n);
      this.nozzles.push(n);
    }
    (this.bones.get('RightHand') ?? this.model).add(this.hand);
    this.play('idle', 0);
  }

  private play(name: Clip, fade = 0.2, speed = 1): void {
    const a = this.actions.get(name);
    if (!a) return;
    a.timeScale = speed;
    if (a === this.current) return;
    a.reset().setLoop(LoopRepeat, Infinity).fadeIn(fade).play();
    this.current?.fadeOut(fade);
    this.current = a;
  }

  /** A one-off clip over the current state (hit, taunt, victory). */
  emote(name: 'hit' | 'taunt' | 'victory'): void {
    const a = this.actions.get(name);
    if (!a) return;
    this.oneShot?.fadeOut(0.1);
    a.reset().setLoop(LoopOnce, 1).fadeIn(0.08).play();
    a.clampWhenFinished = false;
    a.weight = name === 'hit' ? 0.7 : 1;
    this.oneShot = a;
  }

  /** The bone's ancestors below the model root, outermost first (cached). */
  private chain(o: Object3D): Object3D[] {
    let c = this.chains.get(o);
    if (!c) {
      c = [];
      for (let p = o.parent; p && p !== this.model; p = p.parent) c.unshift(p);
      this.chains.set(o, c);
    }
    return c;
  }

  /**
   * Rotation of a node relative to the model root, from local quaternions only
   * (no matrix updates: the renderer does those once per frame). `self` includes
   * the node's own rotation.
   */
  private modelQuat(o: Object3D, out: Quaternion, self: boolean): Quaternion {
    out.identity();
    for (const p of this.chain(o)) out.multiply(p.quaternion);
    if (self) out.multiply(o.quaternion);
    return out;
  }

  /** Rotate a bone about a model-space axis (rig axes differ per bone; this doesn't care). */
  private bend(name: string, axis: Vector3, angle: number): void {
    const b = this.bones.get(name);
    if (!b || angle === 0) return;
    this.modelQuat(b, pq, false);
    tq.setFromAxisAngle(axis, angle);
    // local' = P^-1 * R * P * local
    iq.copy(pq).invert();
    b.quaternion.premultiply(pq).premultiply(tq).premultiply(iq);
  }

  /** Turn a bone so it points along `dir` (model space), keeping its twist. */
  private aim(name: string, child: string, dir: Vector3, k: number): void {
    const b = this.bones.get(name);
    const c = this.bones.get(child);
    if (!b || !c || k <= 0) return;
    // The child's offset, rotated into model space (uniform scales don't change the direction).
    vb.copy(c.position)
      .applyQuaternion(this.modelQuat(b, pq, true))
      .normalize();
    const axis = va.crossVectors(vb, dir);
    const s = axis.length();
    if (s < 1e-4) return;
    this.bend(name, axis.divideScalar(s), Math.asin(Math.min(1, s)) * k);
  }

  pose(yaw: number, mode: MoveMode, vel: { x: number; y: number; z: number }, dt: number): void {
    this.root.rotation.y = yaw;
    this.root.getWorldPosition(lodAt);
    const dist = lodAt.distanceTo(lodViewer);
    if (this.full.length > 0) {
      // Low detail beyond LOD_DISTANCE (a little hysteresis so it doesn't flicker).
      const far = this.lodOn ? dist > LOD_DISTANCE - 4 : dist > LOD_DISTANCE;
      if (far !== this.lodOn) {
        this.lodOn = far;
        for (const o of this.full) o.visible = !far;
        for (const o of this.lod) o.visible = far;
      }
    }
    // Off screen, or far away on a frame that isn't ours: bank the time and stop here.
    this.pendingDt += dt;
    const every = animEvery(dist);
    const visible = !haveFrustum || viewFrustum.intersectsSphere(bodySphere.set(lodAt, 2.5));
    if (!visible || (this.frame++ + this.seq) % every !== 0) return;
    dt = Math.min(this.pendingDt, 0.25);
    this.pendingDt = 0;
    const near = every === 1;
    const jetting = mode === MoveMode.Jetting;
    const skiing = mode === MoveMode.Skiing;
    const walking = mode === MoveMode.Walking;
    const speed = Math.hypot(vel.x, vel.z);
    const fwd = vel.x * -Math.sin(yaw) + vel.z * -Math.cos(yaw);
    let dyaw = yaw - this.lastYaw;
    dyaw = Math.atan2(Math.sin(dyaw), Math.cos(dyaw));
    this.lastYaw = yaw;
    const turn = dt > 0 ? dyaw / dt : 0;
    const k = 1 - Math.pow(0.002, dt);

    // Base clip from the movement state.
    if (walking && speed > 0.6) this.play('runGun', 0.15, Math.max(0.6, Math.min(1.8, speed / 7)));
    else if (walking) this.play('idle', 0.25);
    else if (skiing) this.play('idle', 0.25, 0.5);
    else this.play('fall', 0.2);
    if (this.oneShot && !this.oneShot.isRunning()) this.oneShot = null;
    this.mixer.update(dt);

    // Squash on landing, stretch on take-off.
    const air = !walking && !skiing;
    if (air) this.fallSpeed = Math.max(0, -vel.y);
    if (this.wasAir && !air) this.squashV -= Math.min(6, this.fallSpeed * 0.25);
    if (!this.wasAir && jetting) this.squashV += 2;
    this.wasAir = air;
    this.squashV += (-this.squash * 180 - this.squashV * 14) * dt;
    this.squash += this.squashV * dt;
    const sq = Math.max(-0.3, Math.min(0.3, this.squash));
    this.inner.scale.set(
      this.spec.scale * (1 - sq * 0.5),
      this.spec.scale * (1 + sq),
      this.spec.scale * (1 - sq * 0.5),
    );

    // Procedural layers over the clip.
    const leanTarget = skiing || jetting ? Math.max(-0.5, Math.min(0.5, -turn * speed * 0.012)) : 0;
    this.lean = lerp(this.lean, leanTarget, k * 0.6);
    const tuck = skiing ? 0.6 + Math.min(1, speed / 60) * 0.4 : 0;
    this.crouch = lerp(this.crouch, tuck, k);
    this.jet = lerp(this.jet, jetting ? Math.min(1, Math.max(0.3, fwd / 40)) : 0, k);
    this.inner.rotation.z = this.lean;
    this.inner.position.y = -0.22 * this.crouch * this.spec.scale;
    const c = this.crouch;
    // Far away (low detail, animated every few frames) the clip alone is enough.
    if (near && c > 0.01) {
      this.bend('Spine01', X, 0.35 * c);
      this.bend('LeftUpLeg', X, -0.9 * c);
      this.bend('RightUpLeg', X, -0.9 * c);
      this.bend('LeftLeg', X, 1.4 * c);
      this.bend('RightLeg', X, 1.4 * c);
      this.bend('LeftFoot', X, -0.5 * c);
      this.bend('RightFoot', X, -0.5 * c);
    }
    if (near && this.jet > 0.01) {
      this.bend('Spine01', X, 0.4 * this.jet);
      this.bend('LeftUpLeg', X, 0.5 * this.jet);
      this.bend('RightUpLeg', X, 0.35 * this.jet);
    }
    // Weapon arm: upper arm forward and a little in, forearm straight ahead.
    const aimK = !near ? 0 : this.oneShot ? 0.3 : 1;
    this.aim('RightArm', 'RightForeArm', ARM_DIR, aimK);
    this.aim('RightForeArm', 'RightHand', Z, aimK);
    // The weapon faces the body's forward whatever the hand's roll, at world scale
    // (the armature is in centimetres).
    // Rotation root -> hand bone: inner, model, then the bone chain (local quaternions only).
    const parent = this.hand.parent!;
    pq.copy(this.inner.quaternion).multiply(this.model.quaternion);
    pq.multiply(this.modelQuat(parent, tq, true));
    this.hand.quaternion.copy(pq.invert());
    // Undo the scales on the way down (the armature is in centimetres; squash is on inner).
    va.copy(this.inner.scale).multiply(this.model.scale);
    for (const o of this.chain(parent)) va.multiply(o.scale);
    va.multiply(parent.scale);
    this.hand.scale.set(1 / va.x, 1 / va.y, 1 / va.z);
  }

  dispose(): void {
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.model);
    for (const m of this.ownMaterials) m.dispose();
  }
}
