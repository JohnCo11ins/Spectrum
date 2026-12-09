// Makes the Meshy characters (art/import/char_*.glb) importable by Roblox Studio's 3D importer:
// WebP textures become PNG, quantized vertex data is expanded, and the LOD1 mesh is dropped
// (Roblox makes its own levels of detail). Run from a folder with @gltf-transform/core,
// /extensions and /functions installed (npm i @gltf-transform/cli@4):
//   node convert.mjs ../import/char_chicken.glb char_chicken.glb
// Uses macOS `sips` for the image conversion.
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dequantize, prune } from '@gltf-transform/functions';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
const [inp, out] = process.argv.slice(2);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(inp);
await doc.transform(dequantize());
let i = 0;
for (const t of doc.getRoot().listTextures()) {
  const w = `${os.tmpdir()}/cluckstorm-tex${i}.webp`, p = w.replace('.webp', '.png'); i++;
  fs.writeFileSync(w, t.getImage());
  execFileSync('sips', ['-s', 'format', 'png', w, '--out', p], { stdio: 'ignore' });
  t.setImage(fs.readFileSync(p)).setMimeType('image/png');
}
// Drop the LOD1 mesh: Roblox makes its own LODs.
for (const n of doc.getRoot().listNodes()) if (/LOD1/.test(n.getName())) n.dispose();
for (const e of doc.getRoot().listExtensionsUsed()) if (['EXT_texture_webp','KHR_mesh_quantization'].includes(e.extensionName)) e.dispose();
await doc.transform(prune());
await io.write(out, doc);
console.log('ok', out);
