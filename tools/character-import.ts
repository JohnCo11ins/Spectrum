/**
 * Character import (Cluckstorm, ADR-0003).
 *
 * Turns Meshy output (a rigged GLB plus one GLB per animation clip, all on the
 * same skeleton) into one game-ready file in art/import:
 *   - every clip is copied onto the rigged model, renamed to our state names
 *   - vertices behind the body above the hips (the jetpack) are re-bound to the
 *     upper spine, because auto-rigging binds the tanks to the arms and they
 *     flap when the arms swing
 *   - textures are resized and stored as WebP; vertex data is quantised
 *     (KHR_mesh_quantization, read by three.js without a decoder)
 *
 *   npx tsx tools/character-import.ts <out-name> <rigged.glb> <clip>=<file.glb> ...
 *   e.g. npx tsx tools/character-import.ts char_chicken rig/rigged.glb idle=anims/idle.glb
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Document, NodeIO, type Accessor, type Node } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, prune, quantize, resample, textureCompress } from '@gltf-transform/functions';
import sharp from 'sharp';

const ROOT = new URL('..', import.meta.url).pathname;
const [name, rigged, ...clipArgs] = process.argv.slice(2);
if (!name || !rigged || !/^char_[a-z0-9_]+$/.test(name)) {
  console.error('usage: character-import <char_name> <rigged.glb> <clip>=<file.glb> ...');
  process.exit(1);
}

/** Bone the jetpack follows; arms, shoulders and hands lose it. */
const PACK_BONE = 'Spine';
const LIMB = /Shoulder|Arm|ForeArm|Hand/;
/**
 * Behind the body (the model faces +Z) and above the hips, as fractions of the
 * model's height (tuned on the 1.7 m Chicken: 0.2 m behind, 0.45 m up).
 */
const PACK_Z = -0.2 / 1.7;
const PACK_MIN_Y = 0.45 / 1.7;
const TEXTURE_SIZE = 1024;

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(rigged);
const root = doc.getRoot();
const nodesByName = new Map(root.listNodes().map((n) => [n.getName(), n] as const));

// Drop any clip the rigged file carries; we add the ones asked for.
for (const a of root.listAnimations()) a.dispose();

function copyAccessor(target: Document, src: Accessor): Accessor {
  return target
    .createAccessor()
    .setType(src.getType())
    .setArray(src.getArray()!.slice())
    .setNormalized(src.getNormalized());
}

for (const arg of clipArgs) {
  const [clip, file] = arg.split('=');
  if (!clip || !file) throw new Error(`bad clip argument ${arg}`);
  const src = await io.read(file);
  const anims = src.getRoot().listAnimations();
  if (anims.length === 0) throw new Error(`${file} has no animation`);
  const a = anims[0]!;
  const out = doc.createAnimation(clip);
  let channels = 0;
  for (const ch of a.listChannels()) {
    const node = ch.getTargetNode();
    const target = node && nodesByName.get(node.getName());
    if (!target) continue;
    const s = ch.getSampler()!;
    const sampler = doc
      .createAnimationSampler()
      .setInput(copyAccessor(doc, s.getInput()!))
      .setOutput(copyAccessor(doc, s.getOutput()!))
      .setInterpolation(s.getInterpolation());
    out.addSampler(sampler);
    out.addChannel(
      doc
        .createAnimationChannel()
        .setTargetNode(target)
        .setTargetPath(ch.getTargetPath()!)
        .setSampler(sampler),
    );
    channels++;
  }
  console.log(`clip ${clip}: ${channels} channels from ${file}`);
}

// Re-bind the jetpack.
const skin = root.listSkins()[0];
if (!skin) throw new Error('no skin');
const joints = skin.listJoints().map((j: Node) => j.getName());
const packJoint = joints.indexOf(PACK_BONE);
if (packJoint < 0) throw new Error(`no ${PACK_BONE} joint`);
let rebound = 0;
for (const mesh of root.listMeshes())
  for (const prim of mesh.listPrimitives()) {
    const pos = prim.getAttribute('POSITION')!;
    const height = pos.getMax([])[1]! - pos.getMin([])[1]!;
    const packZ = PACK_Z * height;
    const packMinY = PACK_MIN_Y * height;
    const J = prim.getAttribute('JOINTS_0')!;
    const W = prim.getAttribute('WEIGHTS_0')!;
    const p: number[] = [];
    const j: number[] = [];
    const w: number[] = [];
    for (let i = 0; i < pos.getCount(); i++) {
      pos.getElement(i, p);
      if (p[2]! > packZ || p[1]! < packMinY) continue;
      J.getElement(i, j);
      W.getElement(i, w);
      // Any weight on a limb bone moves to the pack bone; the head keeps its share.
      let limb = 0;
      for (let k = 0; k < 4; k++)
        if (w[k]! > 0 && LIMB.test(joints[j[k]!]!)) {
          limb += w[k]!;
          w[k] = 0;
        }
      if (limb === 0) continue;
      // Put the limb share on the pack bone (merge into its slot if present).
      let slot = j.findIndex((x, k) => x === packJoint && w[k]! > 0);
      if (slot < 0) slot = w.indexOf(Math.min(...w));
      if (j[slot] !== packJoint) w[slot] = 0;
      j[slot] = packJoint;
      w[slot] = w[slot]! + limb;
      const sum = w.reduce((s, x) => s + x, 0);
      J.setElement(
        i,
        j.map((x, k) => (w[k]! > 0 ? x : 0)),
      );
      W.setElement(
        i,
        w.map((x) => x / sum),
      );
      rebound++;
    }
  }
console.log(`re-bound ${rebound} jetpack vertices to ${PACK_BONE}`);

await doc.transform(
  resample(),
  dedup(),
  prune(),
  textureCompress({
    encoder: sharp,
    targetFormat: 'webp',
    resize: [TEXTURE_SIZE, TEXTURE_SIZE],
    quality: 85,
  }),
  quantize({ quantizeNormal: 10, quantizePosition: 14, quantizeTexcoord: 12 }),
);

const bytes = await io.writeBinary(doc);
const out = join(ROOT, 'art', 'import', `${name}.glb`);
writeFileSync(out, bytes);
console.log(`wrote ${out} (${(bytes.byteLength / 1e6).toFixed(2)} MB)`);
