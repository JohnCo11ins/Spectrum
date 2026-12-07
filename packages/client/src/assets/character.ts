import {
  Bone,
  BoxGeometry,
  BufferGeometry,
  CapsuleGeometry,
  ConeGeometry,
  CylinderGeometry,
  Float32BufferAttribute,
  Group,
  Matrix4,
  Mesh,
  Object3D,
  Skeleton,
  SkinnedMesh,
  SphereGeometry,
  Uint16BufferAttribute,
  type Material,
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Builder, type MaterialLibrary } from './kit.js';

/**
 * The pilot: a chunky cartoon jetpack trooper, one rig for all three armor
 * classes (proportions and armour plates differ). Parts are rigidly skinned
 * to a small skeleton and merged per material, so a pilot costs one draw call
 * per material (5) however many parts it has, and 32 players stay cheap.
 * Animation is procedural (`render/avatar.ts`): run, ski, jet, air, aim.
 */

export type ArmorShape = 'Light' | 'Medium' | 'Heavy';

export const BONES = [
  'root',
  'hips',
  'spine',
  'head',
  'armL',
  'foreL',
  'armR',
  'foreR',
  'legL',
  'shinL',
  'legR',
  'shinR',
  'pack',
] as const;
export type BoneName = (typeof BONES)[number];

/** Parent and rest offset (metres) of each bone. */
const BONE_REST: Record<BoneName, [BoneName | null, number, number, number]> = {
  root: [null, 0, 0, 0],
  hips: ['root', 0, 0.95, 0],
  spine: ['hips', 0, 0.2, 0],
  head: ['spine', 0, 0.72, 0],
  armL: ['spine', -0.5, 0.55, 0],
  foreL: ['armL', 0, -0.36, 0],
  armR: ['spine', 0.5, 0.55, 0],
  foreR: ['armR', 0, -0.36, 0],
  legL: ['hips', -0.2, -0.05, 0],
  shinL: ['legL', 0, -0.44, 0],
  legR: ['hips', 0.2, -0.05, 0],
  shinR: ['legR', 0, -0.44, 0],
  pack: ['spine', 0, 0.35, 0.34],
};

interface Proportions {
  scale: number;
  chest: number;
  shoulder: number;
  limb: number;
  plates: boolean;
  packW: number;
}

const SHAPES: Record<ArmorShape, Proportions> = {
  Light: { scale: 0.92, chest: 0.82, shoulder: 0.7, limb: 0.85, plates: false, packW: 0.5 },
  Medium: { scale: 1, chest: 1, shoulder: 1, limb: 1, plates: true, packW: 0.62 },
  Heavy: { scale: 1.16, chest: 1.25, shoulder: 1.4, limb: 1.2, plates: true, packW: 0.8 },
};

export interface PilotAsset {
  root: Group;
  bones: Record<BoneName, Bone>;
  /** Jet nozzle anchors (world position for jet particles). */
  nozzles: Object3D[];
  /** Ski meshes' parent: shown while skiing. */
  skis: Object3D;
}

/** Collect rigid parts per material, each bound to one bone. */
class RigBuilder {
  private parts = new Map<Material, BufferGeometry[]>();
  private readonly obj = new Object3D();
  private readonly boneWorld = new Map<BoneName, Matrix4>();

  constructor(bones: Record<BoneName, Bone>) {
    bones.root.updateMatrixWorld(true);
    for (const n of BONES) this.boneWorld.set(n, bones[n].matrixWorld.clone());
  }

  /** Add a part in the bone's local space. */
  add(
    bone: BoneName,
    geo: BufferGeometry,
    mat: Material,
    pos: [number, number, number] = [0, 0, 0],
    rot: [number, number, number] = [0, 0, 0],
    scale: number | [number, number, number] = 1,
  ): this {
    const g = geo.index ? geo.toNonIndexed() : geo;
    for (const name of Object.keys(g.attributes))
      if (name !== 'position' && name !== 'normal') g.deleteAttribute(name);
    this.obj.position.set(...pos);
    this.obj.rotation.set(...rot);
    if (typeof scale === 'number') this.obj.scale.setScalar(scale);
    else this.obj.scale.set(...scale);
    this.obj.updateMatrix();
    // Into bind (model) space: bone world × part local.
    g.applyMatrix4(this.boneWorld.get(bone)!.clone().multiply(this.obj.matrix));
    const n = g.attributes.position!.count;
    const idx = new Uint16Array(n * 4);
    const w = new Float32Array(n * 4);
    const b = BONES.indexOf(bone);
    for (let i = 0; i < n; i++) {
      idx[i * 4] = b;
      w[i * 4] = 1;
    }
    g.setAttribute('skinIndex', new Uint16BufferAttribute(idx, 4));
    g.setAttribute('skinWeight', new Float32BufferAttribute(w, 4));
    let list = this.parts.get(mat);
    if (!list) this.parts.set(mat, (list = []));
    list.push(g);
    return this;
  }

  /** Build the skinned meshes under `root` (identity transform; scale it afterwards). */
  build(root: Group, skeleton: Skeleton, shadows: boolean): void {
    root.updateMatrixWorld(true);
    for (const [mat, geos] of this.parts) {
      const merged = mergeGeometries(geos, false)!;
      merged.computeBoundingSphere();
      merged.boundingSphere!.radius += 1.5; // limbs swing past the bind pose
      const mesh = new SkinnedMesh(merged, mat);
      mesh.name = `char_pilot:${mat.name}`;
      root.add(mesh);
      mesh.updateMatrixWorld(true);
      mesh.bind(skeleton);
      mesh.castShadow = shadows;
    }
  }
}

export function pilot(
  mats: MaterialLibrary,
  team: 0 | 1,
  armor: ArmorShape,
  opts: { ghost?: Material | null; shadows?: boolean } = {},
): PilotAsset {
  const p = SHAPES[armor];
  const bones = {} as Record<BoneName, Bone>;
  for (const n of BONES) {
    const b = new Bone();
    b.name = n;
    bones[n] = b;
  }
  for (const n of BONES) {
    const [parent, x, y, z] = BONE_REST[n];
    bones[n].position.set(x * (n.startsWith('arm') ? p.shoulder ** 0.3 : 1), y, z);
    if (parent) bones[parent].add(bones[n]);
  }
  const skeleton = new Skeleton(BONES.map((n) => bones[n]));
  const pick = (m: Material) => opts.ghost ?? m;
  const suit = pick(mats.get('suit'));
  const dark = pick(mats.get('suitDark'));
  const paint = pick(mats.get('teamPaint', { team }));
  const glow = pick(mats.get('teamGlow', { team, emissive: 0.9 }));
  const visor = pick(mats.get('visor', { emissive: 0.3 }));
  const r = new RigBuilder(bones);
  const L = p.limb;

  // Torso: chest plate (team), belly, belt.
  r.add(
    'spine',
    new RoundedBoxGeometry(0.78 * p.chest, 0.62, 0.5 * p.chest, 3, 0.16),
    paint,
    [0, 0.42, 0],
  );
  r.add(
    'spine',
    new RoundedBoxGeometry(0.62 * p.chest, 0.3, 0.42 * p.chest, 2, 0.1),
    suit,
    [0, 0.06, 0],
  );
  r.add(
    'hips',
    new RoundedBoxGeometry(0.66 * p.chest, 0.26, 0.44 * p.chest, 2, 0.08),
    dark,
    [0, 0.02, 0],
  );
  r.add('hips', new BoxGeometry(0.16, 0.12, 0.05), glow, [0, 0.02, -0.23 * p.chest]);
  // Chest light (class badge): one stripe Light, two Medium, three Heavy.
  const stripes = armor === 'Light' ? 1 : armor === 'Medium' ? 2 : 3;
  for (let i = 0; i < stripes; i++)
    r.add('spine', new BoxGeometry(0.34, 0.05, 0.04), glow, [0, 0.55 - i * 0.09, -0.26 * p.chest]);
  // Head: big round helmet, visor, antenna.
  r.add('head', new SphereGeometry(0.33, 14, 10), suit, [0, 0.0, 0], [0, 0, 0], [1, 0.95, 1.02]);
  r.add(
    'head',
    new SphereGeometry(0.34, 14, 6, 0, Math.PI * 2, 0, Math.PI * 0.32),
    paint,
    [0, 0.02, 0],
  );
  r.add(
    'head',
    // A wide band on the front of the helmet's surface (-Z is forward).
    new SphereGeometry(
      0.345,
      14,
      6,
      -Math.PI * 0.86,
      Math.PI * 0.72,
      Math.PI * 0.36,
      Math.PI * 0.26,
    ),
    visor,
    [0, -0.01, 0],
    [0, 0, 0],
    [1, 0.95, 1.04],
  );
  r.add('head', new CylinderGeometry(0.02, 0.02, 0.32, 4), dark, [0.2, 0.32, 0.08], [0, 0, -0.3]);
  r.add('head', new SphereGeometry(0.05, 6, 4), glow, [0.25, 0.47, 0.08]);
  r.add('spine', new CylinderGeometry(0.14, 0.18, 0.18, 10), dark, [0, 0.76, 0]);
  // Arms: shoulder pads (team), upper arm, forearm, big gloves.
  for (const side of ['L', 'R'] as const) {
    const s = side === 'L' ? -1 : 1;
    const arm = `arm${side}` as BoneName;
    const fore = `fore${side}` as BoneName;
    r.add(
      arm,
      new SphereGeometry(0.2 * p.shoulder, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55),
      paint,
      [s * 0.04, 0.08, 0],
      [0, 0, -s * 0.35],
      [1.15, 1, 1.1],
    );
    r.add(arm, new CapsuleGeometry(0.1 * L, 0.2, 3, 8), suit, [0, -0.17, 0]);
    r.add(fore, new CapsuleGeometry(0.11 * L, 0.16, 3, 8), suit, [0, -0.13, 0]);
    r.add(fore, new RoundedBoxGeometry(0.2 * L, 0.18, 0.22 * L, 2, 0.06), dark, [0, -0.33, -0.02]);
    if (p.plates)
      r.add(fore, new RoundedBoxGeometry(0.16 * L, 0.14, 0.2 * L, 1, 0.04), paint, [
        s * 0.05,
        -0.12,
        0,
      ]);
  }
  // Legs: thighs, shins, chunky boots.
  for (const side of ['L', 'R'] as const) {
    const s = side === 'L' ? -1 : 1;
    const leg = `leg${side}` as BoneName;
    const shin = `shin${side}` as BoneName;
    r.add(leg, new CapsuleGeometry(0.13 * L, 0.24, 3, 8), suit, [0, -0.2, 0]);
    r.add(shin, new CapsuleGeometry(0.12 * L, 0.2, 3, 8), suit, [0, -0.16, 0]);
    r.add(shin, new RoundedBoxGeometry(0.26 * L, 0.2, 0.42 * L, 2, 0.07), dark, [0, -0.38, -0.07]);
    r.add(shin, new BoxGeometry(0.27 * L, 0.05, 0.1), glow, [0, -0.3, -0.24 * L]);
    if (p.plates)
      r.add(
        shin,
        new RoundedBoxGeometry(0.2 * L, 0.22, 0.08, 1, 0.03),
        paint,
        [0, -0.12, -0.12],
        [0.1, 0, 0],
      );
    if (armor === 'Heavy')
      r.add(leg, new RoundedBoxGeometry(0.26, 0.2, 0.28, 1, 0.05), paint, [s * 0.04, -0.1, 0]);
  }
  // Jetpack: body, two thrusters, fins, team stripe.
  const pw = p.packW;
  r.add('pack', new RoundedBoxGeometry(pw, 0.72, 0.32, 3, 0.12), dark, [0, 0, 0]);
  r.add('pack', new BoxGeometry(pw * 0.9, 0.08, 0.34), paint, [0, 0.2, 0]);
  for (const s of [-1, 1]) {
    r.add('pack', new CylinderGeometry(0.11, 0.14, 0.5, 10), suit, [s * pw * 0.33, -0.2, 0.18]);
    r.add('pack', new CylinderGeometry(0.15, 0.1, 0.1, 10), dark, [s * pw * 0.33, -0.48, 0.18]);
    r.add('pack', new BoxGeometry(0.04, 0.3, 0.2), paint, [s * (pw * 0.5 + 0.02), 0.05, 0.05]);
  }
  r.add('pack', new SphereGeometry(0.06, 6, 4), glow, [0, 0.33, 0.12]);

  const root = new Group();
  root.name = `char_pilot_${armor.toLowerCase()}`;
  root.add(bones.root);
  r.build(root, skeleton, opts.shadows ?? true);
  root.scale.setScalar(p.scale);

  // Skis: separate small mesh on the root (shown while skiing), not skinned.
  const sb = new Builder(mats);
  for (const sx of [-1, 1]) {
    sb.add(
      new RoundedBoxGeometry(0.16, 0.05, 1.9, 1, 0.02),
      pick(mats.get('teamPaint', { team })),
      [sx * 0.22, 0.03, -0.1],
    );
    sb.add(new ConeGeometry(0.08, 0.2, 4), dark, [sx * 0.22, 0.08, -1.05], [-Math.PI / 2.4, 0, 0]);
  }
  const skis = sb.build('skis', opts.shadows ?? true);
  skis.visible = false;
  root.add(skis);

  const nozzles: Object3D[] = [];
  for (const s of [-1, 1]) {
    const n = new Object3D();
    n.name = 'nozzle';
    n.position.set(s * pw * 0.33, -0.55, 0.18);
    bones.pack.add(n);
    nozzles.push(n);
  }
  return { root, bones, nozzles, skis };
}
