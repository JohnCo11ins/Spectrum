"""
Flint's coat, step 2 (launch audit, last art): the leather was painted so near to black that its folds, seams and wear
were lost in the game. Same body, same layout; only the colour and roughness pictures change.

  blender -b --python art/roblox/posmaps.py -- art/rival/work/flint_built.blend <maps> 1024 ; coatprep.py ; then
  blender -b --python art/rival/coat.py -- <maps>   -> work/flint_coat_{tint,roughness}.png, work/flint_coat.glb (to look at)

The detail that is already in the picture is kept and stretched, not painted over: the coat goes to a worn dark brown
leather (the game's own light darkens it a good deal further), the trousers to a cooler charcoal so the two read apart, folds catch light from above, hems and seams are rubbed.
"""
import bpy, sys, os, numpy as np
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE + '/..'); from texkit import *
D = sys.argv[sys.argv.index('--') + 1]; W = HERE + '/work'; S = 1024
def png(f): im = bpy.data.images.load(f); im.alpha_mode = 'CHANNEL_PACKED'; a = np.empty(S * S * 4, np.float32); im.pixels.foreach_get(a); return a.reshape(S, S, 4)
tint = png(f'{W}/flint_tint.png'); ro = png(f'{W}/flint_roughness.png'); p4 = np.load(D + '/pos.npy'); on = p4[..., 3] > .5; P = p4[..., :3]; X, Y, Z = (P[..., i] for i in range(3)); N = np.load(D + '/nrm.npy')[..., :3]; ao = np.load(D + '/ao.npy')[..., 0]; part = np.load(D + '/part.npy')[..., :3]; part = part / np.maximum(part.sum(-1, keepdims=True), 1e-6)
nm = np.load(D + '/old_Normal.npy')[..., :3] * 2 - 1; c = tint[..., :3]; L = c.max(-1); mask = tint[..., 3]
body = on & (np.arange(S)[:, None] > S * .128); sat = (c.max(-1) - c.min(-1)) / np.maximum(L, .02)
dark = body * (1 - step(.24, .36, L)) * (1 - step(.45, .62, sat) * step(.14, .2, L)) * (1 - np.clip(mask * 2, 0, 1))
def soft(a, r):  # a blur that stays inside each piece of the layout
    w = blur(on.astype(np.float32), r); return blur(a * on, r) / np.maximum(w, 1e-3)
dark = np.clip(soft(dark, 1), 0, 1) * body
seat = step(.84, .90, Z); shaft = step(.475, .465, Z)  # the coat's skirt borrows a little of the legs' movement up there: still coat
coat = (part[..., 1] + part[..., 0] * seat) * dark; legs = part[..., 0] * dark * (1 - shaft) * (1 - seat); boots = part[..., 0] * dark * shaft; hands = part[..., 2] * dark * (Z < 1.45) * (np.abs(X) > .5)
# the painted detail, as light and dark round its own neighbourhood
g = np.log(L + .035); wide = g - soft(g, 14); fine = g - soft(g, 3); detail = np.clip(1.15 * wide + .9 * fine, -.7, .8)
# folds in the surface: how much each spot leans up, from the shape and from the dents in the normal map; worn on the ridges
ridge = np.gradient(nm[..., 0], axis=1) + np.gradient(nm[..., 1], axis=0); ridge = np.clip(soft(ridge, 1.4) * 7, -1, 1); up = .5 + .5 * N[..., 2]; lean = np.clip(soft(nm[..., 1], 1) * .5, -.35, .35)
n1, n2 = noise3(P, 5.5, 3), noise3(P * np.array([1, 1, .45]), 34, 4, 3); hem = step(.52, .40, Z) * part[..., 1]; cuff = step(.60, .68, np.abs(X)) * part[..., 1]
val = np.exp(detail) * (.80 + .34 * up) * (1 + .30 * ridge + lean * .5) * (.86 + .28 * n1) * (.95 + .10 * n2) * (.52 + .48 * step(.2, .92, ao))
wear = np.clip(step(.12, .75, ridge) * step(.38, .66, n2) + .35 * hem * step(.45, .7, n2) + .3 * cuff * step(.45, .7, n2) + .5 * step(.25, .6, fine), 0, 1)
out = c.copy(); rough = ro[..., 0].copy()
for m, base, rub, r in ((coat, (.272, .212, .186), (.56, .43, .335), .54), (legs, (.235, .242, .272), (.41, .42, .45), .74), (boots, (.235, .168, .13), (.48, .35, .26), .55), (hands, (.272, .205, .165), (.52, .39, .295), .56)):
    col = np.array(base) * val[..., None]; w = (wear * (.62 if m is not legs else .4))[..., None]; col = col * (1 - w) + np.array(rub) * np.clip(val, .7, 1.25)[..., None] * w
    out = out * (1 - m[..., None]) + np.clip(col, .02, .8) * m[..., None]; rough = rough * (1 - m) + np.clip(r + .16 * (n2 - .5) - .10 * wear + .12 * (1 - ao), .34, .95) * m
# the copper piping, buttons and belt leather, already coloured, come up a little so they sit with the new leather
trim = body * step(.45, .62, sat) * step(.14, .2, L) * (part[..., 2] < .5) * (1 - np.clip(mask * 2, 0, 1)) * (Z < 1.5) * (1 - dark); out = out * (1 + .28 * trim[..., None]); out = np.clip(out, 0, 1)
def save(name, rgb, a=None):
    q = grow(rgb, on | (np.arange(S)[:, None] < S * .128), 10); im = bpy.data.images.new(name, S, S, alpha=True); im.alpha_mode = 'CHANNEL_PACKED'; im.pixels = np.concatenate([q, (a if a is not None else np.ones((S, S)))[..., None]], -1).astype(np.float32).ravel(); im.filepath_raw = f'{W}/{name}.png'; im.file_format = 'PNG'; im.save(); return im
ear = on & (mask > .02) & (Z > 1.645) & (np.abs(X) > .055) & (np.arange(S)[:, None] > S * .128); skin = np.median(out[on & (part[..., 2] > .9) & (Z > 1.6) & (L > .75)], 0) if ear.any() else 0
print('EARS', int(ear.sum()), skin); k = np.clip(soft(ear.astype(np.float32), 2) * 1.5, 0, 1); out = out * (1 - k[..., None]) + np.asarray(skin) * (.62 + .38 * ao)[..., None] * k[..., None]; mask = mask * (1 - k)  # the team colour leaked onto his ears
save('flint_coat_tint', out, mask); save('flint_coat_roughness', np.repeat(rough[..., None], 3, -1))
flat = out * (1 - mask[..., None]) + out * np.array([.2, .45, .9]) * mask[..., None]; look = save('flint_coat_look', flat)
bpy.ops.wm.read_factory_settings(use_empty=True); bpy.ops.import_scene.gltf(filepath=f'{W}/flint.glb'); look = bpy.data.images.load(f'{W}/flint_coat_look.png'); rr = bpy.data.images.load(f'{W}/flint_coat_roughness.png'); rr.colorspace_settings.name = 'Non-Color'
for m in bpy.data.materials:
    if not m.use_nodes: continue
    t = m.node_tree; b = next((n for n in t.nodes if n.type == 'BSDF_PRINCIPLED'), None)
    if not b or not b.inputs['Base Color'].links: continue
    i = t.nodes.new('ShaderNodeTexImage'); i.image = look; t.links.new(i.outputs[0], b.inputs['Base Color']); i = t.nodes.new('ShaderNodeTexImage'); i.image = rr; t.links.new(i.outputs[0], b.inputs['Roughness'])
bpy.ops.export_scene.gltf(filepath=f'{W}/flint_coat.glb', export_format='GLB', export_animations=False)
