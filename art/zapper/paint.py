"""
The Bee Zapper's new paint (launch audit, last art). Same shape and layout; only its pictures change.

  blender -b --python art/roblox/posmaps.py -- art/import/weapon_zapper.glb <maps> 1024     (where every texel sits on the gun)
  blender -b --python art/zapper/paint.py -- <maps>   -> work/zapper_{color,rough,metal,normal}.png, work/zapper.glb, work/zapper_upload.glb

Painted by place rather than from the old picture: crisp slanted stripes, a honeycomb window in the battery, copper coils
on cream insulators, honey glowing in the vents, and a real bee's face on the back, the end the player looks at.
y runs along the barrel, z is up, x is across.
"""
import bpy, sys, os, math, numpy as np
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE + '/..'); from texkit import *
D = sys.argv[sys.argv.index('--') + 1]; W = HERE + '/work'; os.makedirs(W, exist_ok=True); S = 1024
p4 = np.load(D + '/pos.npy'); on = p4[..., 3] > .5; X, Y, Z = (p4[..., i] for i in range(3)); N = np.load(D + '/nrm.npy')[..., :3]; ao = np.load(D + '/ao.npy')[..., 0]; old = big(np.load(D + '/old_Base.npy'), S)
px = lambda a: .1125 + (a - 500) * .000765
pz = lambda b: (500 - b) * .000765
E = .0011
col = np.zeros((S, S, 3)); rough = np.full((S, S), .45); metal = np.zeros((S, S)); lift = np.zeros((S, S))
def put(mask, c, r=None, m=None):
    global col, rough, metal
    k = np.clip(mask, 0, 1); col = col * (1 - k[..., None]) + np.asarray(c, float) * k[..., None]
    if r is not None: rough = rough * (1 - k) + r * k
    if m is not None: metal = metal * (1 - k) + m * k
band = lambda v, a, b: step(a - E, a + E, v) * (1 - step(b - E, b + E, v))
def disc(cy, cz, r, sides=True): return (1 - step(r - E, r + E, np.hypot(Y - cy, Z - cz))) * (np.abs(N[..., 0]) > .45)
HONEY, DEEP, BLACK, CREAM, STEEL, GUN = (.99, .70, .07), (.93, .47, .03), (.085, .075, .085), (.95, .90, .78), (.72, .75, .79), (.23, .235, .26)
COPPER, BRASS, AMBER, GLOW = (.90, .50, .25), (.93, .72, .32), (1., .62, .08), (1., .90, .45)

# ---- barrel body: honey with even slanted stripes, the same both sides
put(np.ones((S, S)), HONEY, .38, 0)
t = (Y - px(248) + (Z - .1) * .85) / .066; w = np.abs((t % 1) - .5) * .066
body = band(Y, px(249), px(566)) * (Z > pz(440)) * (Z < .2)
put(body * step(.0165 - E, .0165 + E, w), BLACK, .42)
# ---- the pale front plate becomes cream enamel, with a brass bolt and a small charge light
plate = np.clip(band(Y, px(249), px(625)) * (1 - step(pz(440) - E, pz(440) + E, Z)) + step(px(552) - E, px(552) + E, Y - .16 * np.maximum(0, Z - .1) * 0 + (Z - .08) * -.22) * (Y < px(625)) * (Z < pz(306)), 0, 1) * (Z > .0)
put(plate, CREAM, .3, 0); put(plate * disc(px(560), pz(436), .0125), GUN, .4, .6); put(plate * disc(px(560), pz(436), .0085), (.35, .92, 1.), .2)
# ---- rear band and its bolts, the vents with honey glowing in them, the black collar
put(band(Y, px(182), px(249)) * (Z > pz(470)) * (Z < pz(262)), HONEY, .36); put(disc(px(217), pz(305), .0125), BLACK, .4); put(disc(px(217), pz(305), .0095), BRASS, .3, 1)
vent = band(Y, px(118), px(182)) * (Z > pz(470)) * (Z < pz(262)); put(vent, GUN, .42, .7)
for q in (313, 338, 365, 396): put(vent * band(Z, pz(q) - .0056, pz(q) + .0056) * band(Y, px(126), px(175)) * (np.abs(N[..., 0]) > .3), AMBER, .25, 0); put(vent * band(Z, pz(q) - .0024, pz(q) + .0024) * band(Y, px(130), px(171)) * (np.abs(N[..., 0]) > .3), GLOW, .25, 0)
put(band(Y, px(75), px(118)) * (Z < pz(255)), BLACK, .34, 0); put(band(Y, px(94), px(99)) * (Z < pz(255)), HONEY, .34, 0)
# ---- the battery: black case, amber honeycomb behind glass on both sides, a stripe on top
slant = px(345) + (Z - pz(305)) * (px(392) - px(345)) / (pz(182) - pz(305)); box = (Z > pz(305)) * step(-E, E, Y - slant + .012) * (Y < px(572)); put(box, BLACK, .3, 0)
win = box * band(Z, pz(288), pz(200)) * step(-E, E, Y - slant - .021) * (1 - step(px(543) - E, px(543) + E, Y)) * (np.abs(N[..., 0]) > .5)
r3 = 3 ** .5; h = .0145; u, v = Y / h, Z / h
def hexd(u, v): a, b = (u % 1) - .5, (v % r3) - r3 / 2; return a, b
a0, b0 = hexd(u, v); a1, b1 = hexd(u + .5, v + r3 / 2); q0 = a0 * a0 + b0 * b0 < a1 * a1 + b1 * b1; ha, hb = np.where(q0, a0, a1), np.where(q0, b0, b1); edge = .5 - np.maximum(np.abs(ha), np.abs(ha) * .5 + np.abs(hb) * r3 / 2)
cell = np.floor(np.where(q0, u, u + .5)) * 7.13 + np.floor(np.where(q0, v / r3, (v + r3 / 2) / r3)) * 3.77; full = (np.sin(cell * 12.99) * 43758.5) % 1
put(win, (.42, .20, .03), .22); put(win * step(.05, .11, edge), np.stack([.93 + .07 * full, .47 + .3 * full, .03 + .16 * full], -1), .16); put(win * step(.05, .11, edge) * step(.34, .1, np.hypot(ha + .13, hb - .16)) * .55, (1., .95, .7), .12)
put(box * (np.abs(N[..., 0]) < .4) * band(np.abs(X), .0, .009) * (Z > .2), HONEY, .3)
# ---- hoses: honey and black rings along the arc, a black clamp
hose = (Z > .186) * (Y < slant + .012) * (np.abs(X) < .027) * (1 - (Y > slant - .012) * (Z < .2)); ang = np.arctan2(Z - .175, Y + .055); put(hose, HONEY, .4); put(hose * step(.5 - .06, .5 + .06, np.abs(((ang * 3.6) % 1) - .5) * 2), BLACK, .42); put((Z > .166) * band(Y, px(170), px(236)) * (Z > pz(285)) * (Y < slant), GUN, .4, .5)
# ---- two prongs: copper coils on cream insulators, black collars, honey cups, bright steel tips
fr = Y > px(566); far = fr * (1 - plate) * (Y > px(577)); mid = np.abs(Z - .122) < .5
put(far, COPPER, .3, 1); put(far * band(Y, px(722), px(770)), CREAM, .3, 0); put(far * band(Y, px(768), px(804)), BLACK, .35, 0); put(far * band(Y, px(804), px(850)), HONEY, .35, 0); put(far * step(px(846) - E, px(846) + E, Y), STEEL, .22, 1); put(far * step(px(945), px(962), Y), (1., .93, .6), .2, .3)
put(fr * (1 - far) * (1 - plate), GUN, .4, .6)
# ---- grip: its rubber rings, taken from the clean right side and used on both
low = Z < pz(470); G = 420; gy = np.clip(((Y + .27) / .3 * G).astype(int), 0, G - 1); gz = np.clip(((Z + .27) / .3 * G).astype(int), 0, G - 1); src = on & low & (X < -.012) & (N[..., 0] < -.25); a = np.zeros((G, G)); c = np.zeros((G, G)); np.add.at(a, (gz[src], gy[src]), old[..., 0][src]); np.add.at(c, (gz[src], gy[src]), 1)
a, c = blur(a, 4), blur(c, 4); far_a, far_c = blur(a, 9), blur(c, 9); g = np.where(c > .02, a / np.maximum(c, 1e-6), far_a / np.maximum(far_c, 1e-6)); ring = 1 - step(.38, .43, (lambda u, v: (lambda i, j, f, h: g[j, i] * (1 - f) * (1 - h) + g[j, i + 1] * f * (1 - h) + g[j + 1, i] * (1 - f) * h + g[j + 1, i + 1] * f * h)(np.clip(u, 0, G - 2).astype(int), np.clip(v, 0, G - 2).astype(int), u % 1, v % 1))((Y + .27) / .3 * G - .5, (Z + .27) / .3 * G - .5))
lx = np.interp(Z, [pz(610), pz(600), pz(525), pz(478), pz(455)], [px(300), px(290), px(281), px(222), px(200)]); frame = low * step(-E, E, Y - lx); hold = low * (1 - frame); butt = hold * step(-E, E, -(Z - np.interp(Y, [px(30), px(110), px(145), px(250)], [pz(742), pz(742), pz(776), pz(812)])))
spine = np.interp(Z, [pz(760), pz(700), pz(600), pz(540), pz(478)], [px(40), px(48), px(72), px(104), px(160)]); back = hold * (1 - step(.030 - E, .030 + E, np.abs(X))) * (Y < spine + .062) * (1 - butt); put(hold, HONEY, .45); put(hold * ring * (1 - butt), BLACK, .62); put(back, BLACK, .6); put(butt, HONEY, .36); put(disc(px(84), pz(787), .0125) * butt, BLACK, .4); put(disc(px(84), pz(787), .009) * butt, BRASS, .3, 1)
put(frame, GUN, .42, .65); put(frame * disc(px(275), pz(481), .012), BRASS, .3, 1); trig = frame * band(Y, px(318), px(384)) * band(Z, pz(572), pz(470)) * (np.abs(X) < .03); put(trig, HONEY, .35, 0)

# ---- the bee's face on the back
dome = Y < px(74); put(dome, HONEY, .33, 0); x, z = X, Z - .094
el = lambda cx, cz, a, b, t=0: 1 - np.hypot(((x - cx) * math.cos(t) + (z - cz) * math.sin(t)) / a, (-(x - cx) * math.sin(t) + (z - cz) * math.cos(t)) / b)
sm = lambda d, k=.045: step(-k, k, d); step_ = 0; ax = np.abs(x)
put(dome * sm(1 - np.hypot(x / .064, (z + .012) / .062)), (1., .80, .25), .33)               # a lighter face
put(dome * band(z, .046, .058) * (ax < .09), BLACK, .33); put(dome * step(.066 - E, .066 + E, z), BLACK, .33)      # stripes over the brow
for s in (-1, 1):
    put(dome * sm(el(s * .031, .012, .0215, .029, -s * .12)), BLACK, .12); put(dome * sm(el(s * .031, -.001, .013, .011), .2) * .6, (.45, .24, .10), .12); put(dome * sm(el(s * .031 - .007, .023, .0075, .0095)), (1., 1., 1.), .1); put(dome * sm(el(s * .031 + .007, .004, .0035, .0042), .1), (1., 1., 1.), .1)
    put(dome * sm(el(s * .047, -.026, .013, .0085), .35) * .75, (1., .46, .30), .35)
smile = np.abs(z - (-.043 + 26 * x * x)); put(dome * step(.0032 + E, .0032 - E, smile) * step(.02 + E, .02 - E, ax), BLACK, .3)

# ---- light and wear: creases dark and warm, a soft light from above, a little brushwork, edges rubbed
P = np.stack([X, Y, Z], -1); n1, n2 = noise3(P, 14, 1), noise3(P, 60, 2, 3); k = step(.25, .95, ao); warm = np.array([.50, .33, .28])
glowing = np.clip(win + vent * (col[..., 0] > .9) + plate * (col[..., 2] > .95) * (col[..., 0] < .5), 0, 1); face = dome * 1.
shade = (.93 + .14 * (n1 - .5) * 2 * .6 + .10 * (n2 - .5)) * (.90 + .13 * step(-1, 1, N[..., 2])); shade = shade * (1 - glowing) + glowing
col = col * (1 - (1 - k)[..., None] * (1 - warm) * (1 - .8 * glowing[..., None])) * shade[..., None]
nm = big(np.load(D + '/old_Normal.npy'), S)[..., :3]; nm = nm * 2 - 1; flat = np.clip(face + win, 0, 1)[..., None]; nm = nm * (1 - flat) + np.array([0, 0, 1.]) * flat; nm /= np.linalg.norm(nm, axis=-1, keepdims=True)
rough = np.clip(rough + (n2 - .5) * .12 + (1 - k) * .15, .08, 1)
def save(name, a, data=True):
    a = grow(a if a.ndim == 3 else np.repeat(a[..., None], 3, -1), on); im = bpy.data.images.new(name, S, S); im.colorspace_settings.name = 'Non-Color' if data else 'sRGB'; im.pixels = np.concatenate([np.clip(a, 0, 1), np.ones((S, S, 1))], -1).astype(np.float32).ravel(); im.filepath_raw = f'{W}/zapper_{name}.png'; im.file_format = 'PNG'; im.save(); return im
bpy.ops.wm.read_factory_settings(use_empty=True); bpy.ops.import_scene.gltf(filepath=HERE + '/../import/weapon_zapper.glb'); o = next(q for q in bpy.data.objects if q.type == 'MESH'); o.name = o.data.name = 'zapper'
maps = {'color': save('color', col, False), 'rough': save('rough', rough), 'metal': save('metal', metal), 'normal': save('normal', nm * .5 + .5)}
m = bpy.data.materials.new('zapper'); m.use_nodes = True; n, l = m.node_tree.nodes, m.node_tree.links; b = n['Principled BSDF']
for q, to in (('color', 'Base Color'), ('rough', 'Roughness'), ('metal', 'Metallic'), ('normal', None)):
    t = n.new('ShaderNodeTexImage'); t.image = maps[q]
    if to: l.new(t.outputs['Color'], b.inputs[to])
    else: v = n.new('ShaderNodeNormalMap'); l.new(t.outputs['Color'], v.inputs['Color']); l.new(v.outputs['Normal'], b.inputs['Normal'])
o.data.materials.clear(); o.data.materials.append(m)
for name in ('zapper', 'zapper_upload'): bpy.ops.export_scene.gltf(filepath=f'{W}/{name}.glb', export_format='GLB', export_animations=False)
