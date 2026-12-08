/**
 * Weapon and prop import (Cluckstorm, ADR-0003).
 *
 * Turns a textured Meshy GLB into a game-ready file in art/import:
 *   - node transforms baked into the geometry
 *   - turned so the longest horizontal axis is Z, the muzzle at -Z (the
 *     convention of the weapon recipes in client/src/assets/weapons.ts)
 *   - scaled to a target length; the grip end sits near the origin
 *   - textures resized and stored as WebP; vertex data quantised
 *
 *   npx tsx tools/prop-import.ts <weapon_name> <in.glb> --length 0.9 [--flip] [--roll 90]
 *     --flip   the muzzle came out at +Z: turn it around (check with a side render)
 *     --roll   degrees about the barrel axis, if the model lies on its side
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { NodeIO, type mat4 } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, prune, quantize, textureCompress, transformMesh } from '@gltf-transform/functions';
import sharp from 'sharp';

const ROOT = new URL('..', import.meta.url).pathname;
const args = process.argv.slice(2);
const [name, input] = args;
const opt = (k: string) => {
  const i = args.indexOf(`--${k}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const length = Number(opt('length') ?? '0.9');
const flip = args.includes('--flip');
const roll = (Number(opt('roll') ?? '0') * Math.PI) / 180;
const textureSize = Number(opt('texture') ?? '512');
if (!name || !input || !/^(weapon|prop)_[a-z0-9_]+$/.test(name) || !(length > 0)) {
  console.error('usage: prop-import <weapon_name> <in.glb> --length <m> [--flip] [--roll <deg>]');
  process.exit(1);
}

type Mat4 = mat4;
const mul = (a: Mat4, b: Mat4): Mat4 => {
  const o = new Array<number>(16).fill(0) as unknown as Mat4;
  for (let c = 0; c < 4; c++)
    for (let r = 0; r < 4; r++)
      for (let k = 0; k < 4; k++) o[c * 4 + r]! += a[k * 4 + r]! * b[c * 4 + k]!;
  return o;
};
const rotY = (t: number): Mat4 => [
  Math.cos(t),
  0,
  -Math.sin(t),
  0,
  0,
  1,
  0,
  0,
  Math.sin(t),
  0,
  Math.cos(t),
  0,
  0,
  0,
  0,
  1,
];
const rotZ = (t: number): Mat4 => [
  Math.cos(t),
  Math.sin(t),
  0,
  0,
  -Math.sin(t),
  Math.cos(t),
  0,
  0,
  0,
  0,
  1,
  0,
  0,
  0,
  0,
  1,
];
const scaleT = (s: number, tx: number, ty: number, tz: number): Mat4 => [
  s,
  0,
  0,
  0,
  0,
  s,
  0,
  0,
  0,
  0,
  s,
  0,
  tx,
  ty,
  tz,
  1,
];

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(input);
const root = doc.getRoot();
const scene = root.getDefaultScene() ?? root.listScenes()[0]!;

// Bake every mesh node's world transform, then hang the meshes off one node.
const meshNodes = root.listNodes().filter((n) => n.getMesh());
for (const n of meshNodes) transformMesh(n.getMesh()!, n.getWorldMatrix());
const holder = doc.createNode(name);
for (const child of scene.listChildren()) scene.removeChild(child);
const meshes = [...new Set(meshNodes.map((n) => n.getMesh()!))];
for (const [i, m] of meshes.entries()) {
  const node = i === 0 ? holder : doc.createNode(`${name}_${i}`);
  node.setMesh(m);
  if (i > 0) holder.addChild(node);
}
scene.addChild(holder);
for (const n of root.listNodes()) if (n !== holder && n.getParentNode() !== holder) n.dispose();

function bounds(): { min: number[]; max: number[] } {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (const m of meshes)
    for (const p of m.listPrimitives()) {
      const a = p.getAttribute('POSITION')!;
      const lo = a.getMin([]);
      const hi = a.getMax([]);
      for (let k = 0; k < 3; k++) {
        min[k] = Math.min(min[k]!, lo[k]!);
        max[k] = Math.max(max[k]!, hi[k]!);
      }
    }
  return { min, max };
}

// Long axis to Z; muzzle to -Z ("pointing right" in a Meshy prompt usually comes out at -X).
let b = bounds();
const longX = b.max[0]! - b.min[0]! > b.max[2]! - b.min[2]!;
let m: Mat4 = rotY(longX ? -Math.PI / 2 : 0); // -X -> -Z
if (flip) m = mul(rotY(Math.PI), m);
if (roll) m = mul(rotZ(roll), m);
for (const mesh of meshes) transformMesh(mesh, m);
b = bounds();
const len = b.max[2]! - b.min[2]!;
const s = length / len;
// Centre on X and Y; the back (+Z) end at 0.35 of the length behind the origin.
const tx = (-(b.min[0]! + b.max[0]!) / 2) * s;
const ty = (-(b.min[1]! + b.max[1]!) / 2) * s;
const tz = 0.35 * length - b.max[2]! * s;
for (const mesh of meshes) transformMesh(mesh, scaleT(s, tx, ty, tz));
const fb = bounds();
const size = [0, 1, 2].map((k) => (fb.max[k]! - fb.min[k]!).toFixed(2)).join(' x ');

await doc.transform(
  dedup(),
  prune(),
  textureCompress({
    encoder: sharp,
    targetFormat: 'webp',
    resize: [textureSize, textureSize],
    quality: 85,
  }),
  quantize({ quantizeNormal: 10, quantizePosition: 14, quantizeTexcoord: 12 }),
);
const bytes = await io.writeBinary(doc);
const out = join(ROOT, 'art', 'import', `${name}.glb`);
writeFileSync(out, bytes);
console.log(`wrote ${out} (${(bytes.byteLength / 1e6).toFixed(2)} MB), ${size} m`);
