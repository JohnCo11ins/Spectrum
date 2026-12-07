import {
  BufferGeometry,
  Color,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  Quaternion,
  Vector3,
  type Material,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Swatches, type Swatch, type SwatchName } from './swatches.js';

/**
 * Asset kit (Sprint 5 art pipeline). Every asset in the game is a recipe: a
 * function that builds a Three.js object from primitives and named swatches.
 * Recipes keep art reviewable as code, deterministic, and tiny to download
 * (the whole library is a few kilobytes of JavaScript instead of megabytes of
 * GLB). The validator (`npm run assets:check`) builds every recipe in Node and
 * enforces its budget: triangles, draw calls, materials, size, palette.
 *
 * Imported glTF assets (an outside artist's work) go through the same
 * manifest and validator later; see docs/ART_PIPELINE.md.
 */

/** Material cache: one material per swatch and variant, shared by every asset. */
export class MaterialLibrary {
  private cache = new Map<string, MeshStandardMaterial>();

  get(name: SwatchName, opts: { emissive?: number; team?: 0 | 1 } = {}): MeshStandardMaterial {
    const key = `${name}|${opts.emissive ?? 0}|${opts.team ?? ''}`;
    let m = this.cache.get(key);
    if (!m) {
      const s: Swatch = Swatches[name];
      const color = new Color(opts.team !== undefined && s.team ? s.team[opts.team] : s.color);
      m = new MeshStandardMaterial({
        name: opts.team !== undefined ? `${name}_${opts.team}` : name,
        color,
        roughness: s.roughness,
        metalness: s.metalness ?? 0,
        emissive: opts.emissive ? color : new Color(0),
        emissiveIntensity: opts.emissive ?? 0,
        flatShading: s.flat ?? false,
      });
      m.userData.swatch = name;
      this.cache.set(key, m);
    }
    return m;
  }

  /** Every material handed out (for disposal and the validator). */
  all(): MeshStandardMaterial[] {
    return [...this.cache.values()];
  }

  dispose(): void {
    for (const m of this.cache.values()) m.dispose();
    this.cache.clear();
  }
}

/**
 * Collects primitives per material and merges them into one mesh per
 * material when built: an asset with 40 parts in 4 swatches costs 4 draw
 * calls. Parts that must move (a turret head, a spinner) are built as their
 * own Builder and added as children.
 */
export class Builder {
  private parts = new Map<Material, BufferGeometry[]>();
  private readonly m = new Matrix4();
  private readonly q = new Quaternion();
  private readonly e = new Object3D();

  constructor(readonly mats: MaterialLibrary) {}

  /**
   * Add a geometry with a transform. `rot` is Euler XYZ in radians, `scale`
   * a number or per-axis. The geometry is consumed (transformed in place).
   */
  add(
    geo: BufferGeometry,
    mat: Material,
    pos: [number, number, number] = [0, 0, 0],
    rot: [number, number, number] = [0, 0, 0],
    scale: number | [number, number, number] = 1,
  ): this {
    this.e.position.set(...pos);
    this.e.rotation.set(...rot);
    if (typeof scale === 'number') this.e.scale.setScalar(scale);
    else this.e.scale.set(...scale);
    this.e.updateMatrix();
    const g = geo.index ? geo.toNonIndexed() : geo;
    // Keep only the attributes every part shares, so the merge never fails.
    for (const name of Object.keys(g.attributes))
      if (name !== 'position' && name !== 'normal') g.deleteAttribute(name);
    if (!g.attributes.normal) g.computeVertexNormals();
    g.applyMatrix4(this.e.matrix);
    let list = this.parts.get(mat);
    if (!list) this.parts.set(mat, (list = []));
    list.push(g);
    return this;
  }

  /** Build: one mesh per material, under a group. */
  build(name: string, shadows = true): Group {
    const g = new Group();
    g.name = name;
    for (const [mat, geos] of this.parts) {
      const merged = geos.length === 1 ? geos[0]! : mergeGeometries(geos, false)!;
      merged.computeBoundingSphere();
      const mesh = new Mesh(merged, mat);
      mesh.name = `${name}:${mat.name}`;
      mesh.castShadow = shadows;
      mesh.receiveShadow = true;
      g.add(mesh);
    }
    this.parts.clear();
    return g;
  }

  /** Reused scratch values for recipes. */
  get scratch() {
    return { m: this.m, q: this.q };
  }
}

/**
 * Scatter many copies of an asset as instanced meshes: one draw call per
 * material for the whole set. `transforms` are [x, y, z, yaw, scale].
 */
export function instance(
  asset: Group,
  transforms: readonly (readonly [number, number, number, number, number])[],
): Group {
  const out = new Group();
  out.name = `${asset.name}_x${transforms.length}`;
  const m = new Matrix4();
  const q = new Quaternion();
  const up = new Vector3(0, 1, 0);
  const p = new Vector3();
  const s = new Vector3();
  asset.updateMatrixWorld(true);
  asset.traverse((o) => {
    if (!(o instanceof Mesh)) return;
    const im = new InstancedMesh(o.geometry, o.material, transforms.length);
    im.name = `${o.name}_x${transforms.length}`;
    const local = o.matrixWorld.clone();
    transforms.forEach(([x, y, z, yaw, sc], i) => {
      q.setFromAxisAngle(up, yaw);
      m.compose(p.set(x, y, z), q, s.setScalar(sc)).multiply(local);
      im.setMatrixAt(i, m);
    });
    im.castShadow = o.castShadow;
    im.receiveShadow = true;
    im.computeBoundingSphere();
    out.add(im);
  });
  return out;
}

/** Deterministic small RNG for recipes (variation without Math.random). */
export function recipeRng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

/** Triangles, draw calls and materials of an object (validator, budgets HUD). */
export function measure(o: Object3D): {
  triangles: number;
  drawCalls: number;
  materials: Set<Material>;
  size: Vector3;
} {
  let triangles = 0;
  let drawCalls = 0;
  const materials = new Set<Material>();
  const min = new Vector3(Infinity, Infinity, Infinity);
  const max = new Vector3(-Infinity, -Infinity, -Infinity);
  const v = new Vector3();
  o.updateMatrixWorld(true);
  o.traverse((c) => {
    if (!(c instanceof Mesh)) return;
    const g = c.geometry as BufferGeometry;
    const count = g.index ? g.index.count : g.attributes.position!.count;
    const inst = c instanceof InstancedMesh ? c.count : 1;
    triangles += (count / 3) * inst;
    const mats = Array.isArray(c.material) ? c.material : [c.material];
    drawCalls += mats.length;
    for (const m of mats) materials.add(m);
    const pos = g.attributes.position!;
    const step = Math.max(1, Math.floor(pos.count / 400));
    for (let i = 0; i < pos.count; i += step) {
      v.fromBufferAttribute(pos, i).applyMatrix4(c.matrixWorld);
      min.min(v);
      max.max(v);
    }
  });
  return { triangles, drawCalls, materials, size: max.sub(min) };
}
