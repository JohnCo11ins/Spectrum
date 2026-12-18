"""
Flint, step 2: trim, coat bones, silo jetpack, team tint, game textures, GLB.

  blender -b work/flint_t.blend --python build.py -- work/flint.glb work/flint_built.blend

- Coat: the skirt below the belt leaves the leg bones for eight of its own (CoatFL/FR/BL/BR and a
  lower half of each), which the game swings. Split down the back slit and open at the front.
- Face: rigid on the Head bone, so it never shears on a head turn.
- Jetpack: twin corrugated grain silos with cone roofs and hopper nozzles, rigid on Spine.
- Team tint (colour map alpha, AlphaMode TintMask): the scarf and the silo bands.
- Maps at 1024 (Roblox's SurfaceAppearance limit), leather kept matte.
"""
import bpy, bmesh, sys, math, os
import numpy as np
from mathutils import Vector, Matrix

OUT, PREVIEW = [os.path.abspath(a) for a in sys.argv[sys.argv.index('--') + 1:][:2]]
SQ, FINAL, BODY_TRIS = 0.875, 1024, 17600
arm, body = bpy.data.objects['Armature'], bpy.data.objects['Flint']
me = body.data
mat = me.materials[0]; nodes, links = mat.node_tree.nodes, mat.node_tree.links
bsdf = next(n for n in nodes if n.type == 'BSDF_PRINCIPLED')
img = {}
for n in nodes:
    if n.type != 'TEX_IMAGE': continue
    f = (n.image.name + n.image.filepath).lower()
    img['normal' if 'normal' in f else 'roughness' if 'roughness' in f else 'metallic' if 'metallic' in f else 'baseColor'] = n.image
assert len(img) == 4, img
sc = bpy.context.scene
sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'

def activate(o, *others):
    bpy.ops.object.select_all(action='DESELECT')
    for x in (o, *others): x.select_set(True)
    bpy.context.view_layer.objects.active = o
def sstep(a, b, x):
    t = min(1.0, max(0.0, (x - a) / (b - a))); return t * t * (3 - 2 * t)
bone = lambda n: arm.data.bones[n].head_local

# ---------------------------------------------------------------- find the coat's skirt
# Cut at the hips the mesh falls into legs, skirt and belt straps: the skirt is the piece that
# spans both sides without reaching the ground.
P = [v.co.copy() for v in me.vertices]
first = {}; par = list(range(len(P)))
def find(i):
    while par[i] != i: par[i] = par[par[i]]; i = par[i]
    return i
for i, p in enumerate(P): par[find(i)] = find(first.setdefault(tuple(round(c, 5) for c in p), i))
CUT = bone('Hips').z - 0.085
for e in me.edges:
    a, b = e.vertices
    if P[a].z < CUT and P[b].z < CUT: par[find(a)] = find(b)
isl = {}
for i, p in enumerate(P):
    if p.z < CUT: isl.setdefault(find(i), []).append(i)
skirt = set()
for vs in isl.values():
    z0 = min(P[i].z for i in vs)
    print('BUILD piece', len(vs), 'z', round(z0, 2), 'x', round(min(P[i].x for i in vs), 2), round(max(P[i].x for i in vs), 2))
    if z0 > 0.25: skirt.update(vs)  # skirt and hanging straps
assert 300 < len(skirt) < 900, len(skirt)
HEM = min(P[i].z for i in skirt)

# ---------------------------------------------------------------- coat bones
TOP = bone('Hips').z - 0.02; MID = (TOP + HEM) / 2 + 0.04
activate(arm); bpy.ops.object.mode_set(mode='EDIT')
eb = arm.data.edit_bones
COAT = {'CoatFL': (0.17, -0.12), 'CoatFR': (-0.17, -0.12), 'CoatBL': (0.12, 0.10), 'CoatBR': (-0.12, 0.10)}
for n, (x, y) in COAT.items():
    b = eb.new(n); b.head = (x * .8, y * .6, TOP); b.tail = (x, y, MID); b.parent = eb['Hips']
    l = eb.new(n + '2'); l.head = (x, y, MID); l.tail = (x * 1.2, y * 1.15, HEM); l.parent = b
bpy.ops.object.mode_set(mode='OBJECT')
vg = body.vertex_groups
for n in COAT: vg.new(name=n); vg.new(name=n + '2')
G = {g.name: g for g in vg}; byidx = {g.index: g for g in vg}
def setw(i, d):
    """Four strongest weights, summing to one."""
    top = sorted(((n, w) for n, w in d.items() if w > 1e-4), key=lambda t: -t[1])[:4]
    s = sum(w for _, w in top)
    for k in [g.group for g in me.vertices[i].groups]: byidx[k].remove([i])  # indices first: the list shifts as it empties
    for n, w in top: G[n].add([i], w / s, 'REPLACE')
SLIT = HEM + 0.30
for i in skirt:
    p = P[i]
    low = 1 - sstep(MID - 0.09, MID + 0.09, p.z)
    # Left/right is a hard split along the slit, easing together above it.
    half = 0.004 + 0.10 * sstep(SLIT - 0.04, TOP, p.z)
    left = sstep(-half, half, p.x); back = sstep(-0.10, 0.10, p.y)
    d = {'Hips': sstep(CUT - 0.10, CUT, p.z)}
    keep = 1 - d['Hips']
    for n, w in (('CoatFL', left * (1 - back)), ('CoatFR', (1 - left) * (1 - back)), ('CoatBL', left * back), ('CoatBR', (1 - left) * back)):
        d[n] = w * keep * (1 - low); d[n + '2'] = w * keep * low
    setw(i, d)
# The trousers' seat is never seen; drawn in, it doesn't come through the coat when he sits or kneels.
for i, p in enumerate(P):
    if i in skirt or not CUT - 0.22 < p.z < CUT + 0.02: continue
    k = 0.4 * sstep(CUT - 0.22, CUT - 0.1, p.z) * (1 - sstep(CUT - 0.02, CUT + 0.02, p.z)) * sstep(-0.05, 0.04, p.y)
    if k <= 0: continue
    ax = 0.09 if p.x > 0 else -0.09
    me.vertices[i].co.x += (ax - p.x) * k * 0.6; me.vertices[i].co.y += (0.0 - p.y) * k
print('BUILD skirt verts', len(skirt), 'hem', round(HEM, 2), 'mid', round(MID, 2), 'top', round(TOP, 2))
# Just above, the belt area was pulled about by the thighs: ease it onto the hips.
for i, p in enumerate(P):
    if i in skirt or not CUT <= p.z < CUT + 0.12: continue
    if math.hypot(p.x, p.y) < 0.15: continue
    old = {byidx[g.group].name: g.weight for g in me.vertices[i].groups}
    leg = sum(old.pop(k, 0) for k in ('LeftUpLeg', 'RightUpLeg'))
    old['Hips'] = old.get('Hips', 0) + leg; setw(i, old)

# ---------------------------------------------------------------- face rigid on Head
hz = bone('Head').z
for i, p in enumerate(P):
    if p.z < hz - 0.06 or abs(p.x) > 0.17 or p.y > 0.12: continue
    old = {byidx[g.group].name: g.weight for g in me.vertices[i].groups}
    if old.get('Head', 0) < 0.2: continue  # the collar stays with the shoulders
    k = sstep(hz - 0.06, hz, p.z); t = sum(old.values())
    d = {n: w / t * (1 - k) for n, w in old.items()}; d['Head'] = d.get('Head', 0) + k
    setw(i, d)

# ---------------------------------------------------------------- scarf mask
def px(im, size=None):
    if size and tuple(im.size) != (size, size):
        c = im.copy(); c.scale(size, size); a = np.array(c.pixels[:], np.float32).reshape(size, size, 4); bpy.data.images.remove(c); return a
    return np.array(im.pixels[:], np.float32).reshape(im.size[1], im.size[0], 4)
W = H = 2048
base0 = px(img['baseColor'], W)
def red(c): return (c[..., 0] > c[..., 1] * 1.9) & (c[..., 0] > c[..., 2] * 1.9) & (c[..., 0] > 0.2)
uvd = me.uv_layers.active.data
nk = bone('neck')
att = me.color_attributes.new('scarf', 'FLOAT_COLOR', 'CORNER')
ns = 0
for f in me.polygons:
    c = sum((P[i] for i in f.vertices), Vector()) / len(f.vertices)
    u = np.mean([uvd[l].uv[:] for l in f.loop_indices], 0)
    col = base0[min(W - 1, int(u[1] * H)), min(W - 1, int(u[0] * W))]
    ok = abs(c.x) < 0.14 and c.z < hz + 0.03 and c.z > nk.z - 0.19 and c.y < 0.14 and bool(red(col))
    ns += ok
    for l in f.loop_indices: att.data[l].color = (ok, ok, ok, 1)
print('BUILD scarf faces', ns)
mk = bpy.data.images.new('scarfmask', W, H); mk.colorspace_settings.name = 'Non-Color'
tn = nodes.new('ShaderNodeTexImage'); tn.image = mk
an = nodes.new('ShaderNodeVertexColor'); an.layer_name = 'scarf'
em = nodes.new('ShaderNodeEmission'); links.new(an.outputs['Color'], em.inputs['Color'])
mo = next(n for n in nodes if n.type == 'OUTPUT_MATERIAL'); back = mo.inputs['Surface'].links[0].from_socket
links.new(em.outputs[0], mo.inputs['Surface']); nodes.active = tn
activate(body); sc.cycles.samples = 1
bpy.ops.object.bake(type='EMIT', margin=3)
scarf = px(mk)[..., 0].copy()
links.new(back, mo.inputs['Surface'])
for n in (tn, an, em): nodes.remove(n)
me.color_attributes.remove(me.color_attributes['scarf'])

# ---------------------------------------------------------------- trim
bm = bmesh.new(); bm.from_mesh(me)
bmesh.ops.triangulate(bm, faces=bm.faces); bm.to_mesh(me); bm.free()
keepg = vg.new(name='_trim')
for v in me.vertices:  # weight = how freely it may be trimmed; the face and hands least
    p = v.co
    face = p.z > hz - 0.05 and p.y < 0.02 and abs(p.x) < 0.16
    keepg.add([v.index], 0.02 if face else 0.25 if abs(p.x) > 0.68 else 1.0, 'REPLACE')
n0 = len(me.polygons)
dm = body.modifiers.new('trim', 'DECIMATE'); dm.ratio = BODY_TRIS / n0; dm.vertex_group = '_trim'; dm.use_collapse_triangulate = True
activate(body); bpy.ops.object.modifier_move_to_index(modifier='trim', index=0); bpy.ops.object.modifier_apply(modifier='trim')
vg.remove(vg['_trim'])
bpy.ops.object.vertex_group_limit_total(group_select_mode='ALL', limit=4)  # merged vertices pool their weights
bpy.ops.object.vertex_group_normalize_all(group_select_mode='ALL', lock_active=False)
print('BUILD trimmed', n0, '->', len(me.polygons))

# ---------------------------------------------------------------- atlas
for l in me.uv_layers.active.data: l.uv = (l.uv[0], l.uv[1] * SQ + (1 - SQ))
SW = [('tin', (.60, .62, .62), .75, .42, 0), ('tindark', (.36, .38, .40), .7, .5, 0), ('roof', (.46, .20, .13), .25, .6, 0),
      ('copper', (.62, .32, .17), .85, .38, 0), ('band', (.92, .92, .92), .1, .5, 1), ('iron', (.10, .10, .11), .6, .6, 0), ('leather', (.17, .10, .07), 0, .75, 0)]
NS = len(SW)
def sw_uv(n): return Vector((([s[0] for s in SW].index(n) + .5) / NS, (1 - SQ) * .5))
STRIP = int(H * (1 - SQ))
def compose(a, fill):
    c = bpy.data.images.new('t', W, H, alpha=True, float_buffer=True); c.colorspace_settings.name = 'Non-Color'
    c.pixels = a.ravel(); c.scale(W, H - STRIP); top = np.array(c.pixels[:], np.float32).reshape(H - STRIP, W, 4); bpy.data.images.remove(c)
    out = np.ones((H, W, 4), np.float32); out[STRIP:] = top
    for i, s in enumerate(SW): out[:STRIP, int(i / NS * W):int((i + 1) / NS * W)] = fill(s)
    return out
b = base0.copy()
m = scarf * red(b)
for _ in range(2):  # close pinholes in the mask and soften its edge
    m = np.maximum(m, (np.roll(m, 1, 0) + np.roll(m, -1, 0) + np.roll(m, 1, 1) + np.roll(m, -1, 1)) / 4 * (scarf > .5))
lum = b[..., :3].max(-1); ref = np.percentile(lum[m > .5], 80)
grey = np.clip(lum / ref * .9, 0, 1)  # cloth folds kept, colour left to the team tint
b[..., :3] = b[..., :3] * (1 - m[..., None]) + grey[..., None] * m[..., None]
b[..., 3] = m
base = compose(b, lambda s: (*s[1], s[4]))
normal = compose(px(img['normal'], W), lambda s: (.5, .5, 1, 1))
r = px(img['roughness'], W); r[..., :3] = np.clip(r[..., :3], .5, 1)
rough = compose(r, lambda s: (s[3],) * 3 + (1,))
mt = px(img['metallic'], W); mt[..., :3] = np.where(mt[..., :3] > .5, mt[..., :3], mt[..., :3] * .3)
metal = compose(mt, lambda s: (s[2],) * 3 + (1,))

# ---------------------------------------------------------------- silo jetpack
bm = bmesh.new(); uv = bm.loops.layers.uv.new('UVMap')
def paint(verts, sw, smooth):
    for f in {f for v in verts for f in v.link_faces}:
        f.smooth = smooth
        for l in f.loops: l[uv].uv = sw_uv(sw)
def lathe(prof, at, sw, seg=14, smooth=False):
    """Revolve (radius, z) pairs; capped at both ends."""
    rings = [[bm.verts.new(Vector(at) + Vector((r * math.cos(a), r * math.sin(a), z))) for a in (math.tau * k / seg for k in range(seg))] for r, z in prof]
    for A, B in zip(rings, rings[1:]):
        for k in range(seg): bm.faces.new((A[k], A[(k + 1) % seg], B[(k + 1) % seg], B[k]))
    bm.faces.new(rings[0][::-1]); bm.faces.new(rings[-1])
    paint([v for q in rings for v in q], sw, smooth)
def cube(size, at, sw, rot=None):
    v = bmesh.ops.create_cube(bm, size=1)['verts']
    bmesh.ops.transform(bm, matrix=Matrix.Translation(at) @ (rot or Matrix.Identity(4)) @ Matrix.Diagonal((*size, 1)), verts=v); paint(v, sw, False)
sz = bone('Spine').z
ys = [v.co.y for v in me.vertices if abs(v.co.x) < .14 and sz - .30 < v.co.z < sz + .02]
Y0 = max(ys) + .006; ZC = sz - .135; R = .06; HH = .25; DX = .078
print('BUILD pack: back y', round(Y0, 3), 'spine', [round(x, 3) for x in bone('Spine')])
cube((.20, .03, .25), (0, Y0 + .012, ZC), 'leather'); cube((.06, .05, .20), (0, Y0 + .04, ZC), 'iron')
YC = Y0 + .03 + R
for s in (-1, 1):
    at = (s * DX, YC, ZC); ribs = []
    for k in range(7):  # corrugated rings
        z = -HH / 2 + HH * k / 6
        ribs += [(R, z)] if k == 6 else [(R, z), (R * .93, z + HH / 12)]
    lathe(ribs, at, 'tin')
    lathe([(R * 1.16, HH / 2), (R * 1.16, HH / 2 + .008), (R * .28, HH / 2 + .058)], at, 'roof')
    lathe([(R * .26, HH / 2 + .055), (R * .26, HH / 2 + .075), (R * .36, HH / 2 + .078), (.004, HH / 2 + .094)], at, 'copper', 10)
    for z in (-.07, .062): lathe([(R * 1.05, z - .016), (R * 1.05, z + .016)], at, 'band')
    lathe([(R * .52, -HH / 2 - .065), (R * .98, -HH / 2)], at, 'tindark')
    lathe([(R * .72, -HH / 2 - .105), (R * .5, -HH / 2 - .062)], at, 'copper')
    lathe([(R * .6, -HH / 2 - .1055), (R * .6, -HH / 2 - .104)], at, 'iron')
    # Ladder up the outside, like the real thing.
    a = math.radians(50); d = Vector((s * math.sin(a), math.cos(a), 0)); t = Vector((d.y, -d.x, 0)); rot = Matrix.Rotation(-s * a, 4, 'Z'); c = Vector(at) + d * (R + .012)
    for q in (-1, 1): cube((.005, .005, HH * .96), c + t * .015 * q, 'iron', rot)
    for k in range(6): cube((.03, .005, .005), c + Vector((0, 0, HH * (-.4 + .16 * k))), 'iron', rot)
for z in (-.07, .062): cube((DX * 2, .014, .02), (0, YC, ZC + z), 'copper')
bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bmesh.ops.triangulate(bm, faces=bm.faces)
pm = bpy.data.meshes.new('Jetpack'); bm.to_mesh(pm)
pm.uv_layers[0].name = me.uv_layers.active.name
pack = bpy.data.objects.new('Jetpack', pm); sc.collection.objects.link(pack)
pack.vertex_groups.new(name='Spine').add(list(range(len(pm.vertices))), 1, 'REPLACE'); pm.materials.append(mat)
print('BUILD nozzle from Spine (m)', [round(x, 3) for x in (Vector((DX, YC, ZC - HH / 2 - .105)) - bone('Spine'))], 'pack tris', len(pm.polygons))
activate(body, pack); bpy.ops.object.join()
tris = sum(len(f.vertices) - 2 for f in me.polygons); print('BUILD total tris', tris); assert tris < 20000
bad = [v.index for v in me.vertices if not 0 < len([g for g in v.groups if g.weight > 1e-4]) <= 4]; assert not bad, len(bad)

# ---------------------------------------------------------------- material and export
def save(arr, path, alpha=False):
    im = bpy.data.images.new('s', W, H, alpha=True); im.alpha_mode = 'CHANNEL_PACKED'; im.pixels = arr.ravel(); im.scale(FINAL, FINAL)
    im.filepath_raw = path; im.file_format = 'PNG'; im.save(); bpy.data.images.remove(im)
root = OUT[:-4]
save(base, root + '_tint.png'); op = base.copy(); op[..., 3] = 1
for key, a in (('baseColor', op), ('normal', normal), ('roughness', rough), ('metallic', metal)):
    save(a, f'{root}_{key}.png'); new = bpy.data.images.load(f'{root}_{key}.png')
    if key != 'baseColor': new.colorspace_settings.name = 'Non-Color'
    for n in nodes:
        if n.type == 'TEX_IMAGE' and n.image == img[key]: n.image = new
for l in list(bsdf.inputs['Alpha'].links): links.remove(l)
bsdf.inputs['Alpha'].default_value = 1
mat.name = 'Flint'; body.name = me.name = 'Mesh_0'
bpy.ops.wm.save_as_mainfile(filepath=PREVIEW)
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', export_animations=False, export_image_format='AUTO')
print('BUILD wrote', OUT, os.path.getsize(OUT))
