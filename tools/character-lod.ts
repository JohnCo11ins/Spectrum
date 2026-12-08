/**
 * Add a low-detail level (LOD1) to an imported character: a simplified copy of
 * its skinned mesh, bound to the same skeleton, as a sibling node named
 * `<mesh>_LOD1`. The client draws it for players further than a few dozen
 * metres away (render/creature.ts), which keeps a full 64-player match inside
 * the triangle budget.
 *
 *   npx tsx tools/character-lod.ts art/import/char_chicken.glb [--ratio 0.2]
 *
 * Idempotent: an existing LOD1 is replaced.
 */
import { NodeIO, type Primitive } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dequantize, prune, quantize, simplifyPrimitive } from '@gltf-transform/functions';
import { MeshoptSimplifier } from 'meshoptimizer';

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith('--'));
const ri = args.indexOf('--ratio');
const ratio = ri >= 0 ? Number(args[ri + 1]) : 0.2;
if (!file || !(ratio > 0 && ratio < 1)) {
  console.error('usage: tools/character-lod.ts <char.glb> [--ratio 0.2]');
  process.exit(1);
}

await MeshoptSimplifier.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(file);
const root = doc.getRoot();

for (const n of root.listNodes()) if (n.getName().endsWith('_LOD1')) n.dispose();
await doc.transform(dequantize(), prune());

const skinned = root.listNodes().filter((n) => n.getMesh() && n.getSkin());
if (skinned.length === 0) throw new Error(`${file}: no skinned mesh`);
let before = 0;
let after = 0;
const tris = (p: Primitive) =>
  (p.getIndices()?.getCount() ?? p.getAttribute('POSITION')!.getCount()) / 3;
for (const node of skinned) {
  const src = node.getMesh()!;
  const lod = doc.createMesh(`${src.getName()}_LOD1`);
  for (const p of src.listPrimitives()) {
    // Deep copy: simplification rewrites the copy's accessors, never the full mesh's.
    const q = doc.createPrimitive().setMaterial(p.getMaterial()).setMode(p.getMode());
    for (const s of p.listSemantics()) q.setAttribute(s, p.getAttribute(s)!.clone());
    const idx = p.getIndices();
    if (idx) q.setIndices(idx.clone());
    before += tris(p);
    simplifyPrimitive(q, { simplifier: MeshoptSimplifier, ratio, error: 0.02 });
    after += tris(q);
    lod.addPrimitive(q);
  }
  const lodNode = doc
    .createNode(`${node.getName()}_LOD1`)
    .setMesh(lod)
    .setSkin(node.getSkin())
    .setTranslation(node.getTranslation())
    .setRotation(node.getRotation())
    .setScale(node.getScale());
  const parent = node.getParentNode();
  if (parent) parent.addChild(lodNode);
  else
    for (const sc of root.listScenes()) if (sc.listChildren().includes(node)) sc.addChild(lodNode);
}
await doc.transform(
  prune(),
  quantize({ quantizeNormal: 10, quantizePosition: 14, quantizeTexcoord: 12 }),
);
await io.write(file, doc);
console.log(`${file}: LOD1 ${Math.round(after)} triangles (full ${Math.round(before)})`);
