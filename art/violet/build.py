"""
Violet, step 2: jetpack, team tint, rigid hard parts, game textures, GLB.

  blender -b work/violet_t.blend --python build.py -- <out.glb> [preview.blend]

- Texture atlas: Meshy's 2048 maps squeezed into the top 7/8, a strip of flat swatches at the
  bottom for the jetpack. The colour map's alpha is the team tint mask (AlphaMode TintMask):
  0 keeps the painted colour, 1 takes the player's colour (jetpack bands only, so her own look
  stays as drawn).
- Jetpack: backplate, twin steel tanks with tinted bands, dark nozzles, sitting on the X plate of
  her harness below the ponytail; bound to the Spine bone only, so it never bends.
- Rigid parts: every steel island (buckles, knee pads, boot plates, X plate) gets one shared set
  of bone weights, so hard metal moves as one piece instead of warping.
- Maps written at 1024 (Roblox's SurfaceAppearance limit).
"""
import bpy, bmesh, sys, math, os
import numpy as np
from mathutils import Vector, Matrix

args = sys.argv[sys.argv.index('--') + 1:]
OUT = args[0]
PREVIEW = args[1] if len(args) > 1 else None
SQ = 0.875  # share of the atlas height the Meshy texture keeps
FINAL = 1024

arm = bpy.data.objects['Armature']
body = bpy.data.objects['Violet']
mat = body.data.materials[0]
nodes = mat.node_tree.nodes
img = {n.image.name.split('_')[-1].split('.')[0]: n.image for n in nodes if n.type == 'TEX_IMAGE'}
# baseColor, normal, roughness, metallic

def px(im):
    a = np.array(im.pixels[:], dtype=np.float32).reshape(im.size[1], im.size[0], 4)
    return a

# ---------------------------------------------------------------- rigid steel islands
metal = px(img['metallic'])
H, W = metal.shape[:2]
me = body.data
uvl = me.uv_layers.active.data
def sample(a, uv):
    x = min(W - 1, max(0, int(uv[0] * W))); y = min(H - 1, max(0, int(uv[1] * H)))
    return a[y, x]
metal_face = []
for p in me.polygons:
    v = np.mean([sample(metal, uvl[li].uv)[0] for li in p.loop_indices])
    metal_face.append(v > 0.5)
# Islands of steel faces, by shared vertices.
parent = list(range(len(me.vertices)))
def find(i):
    while parent[i] != i:
        parent[i] = parent[parent[i]]; i = parent[i]
    return i
for p, m in zip(me.polygons, metal_face):
    if not m: continue
    vs = list(p.vertices)
    for v in vs[1:]:
        a, b = find(vs[0]), find(v)
        if a != b: parent[a] = b
metal_verts = {v for p, m in zip(me.polygons, metal_face) if m for v in p.vertices}
islands = {}
for v in metal_verts:
    islands.setdefault(find(v), []).append(v)
groups = {g.index: g for g in body.vertex_groups}
n_rigid = 0
for verts in islands.values():
    if len(verts) < 4: continue
    acc = {}
    for vi in verts:
        for ge in me.vertices[vi].groups:
            acc[ge.group] = acc.get(ge.group, 0) + ge.weight
    top = sorted(acc.items(), key=lambda kv: -kv[1])[:3]
    tot = sum(w for _, w in top) or 1
    for vi in verts:
        for g in groups.values():
            g.remove([vi])
        for gi, w in top:
            groups[gi].add([vi], w / tot, 'REPLACE')
    n_rigid += 1
print('BUILD rigid islands', n_rigid)

# ---------------------------------------------------------------- face masks
# Three copies of her face (laugh, surprised, smirk), a hair's breadth in front of it, with planar
# UVs in the framing of face_bake.py; the game shows one at a time over her own face.
FCX, FCZ, FSIZE = 0.0, 1.63, 0.26
basec = px(img['baseColor'])
mw = body.matrix_world
def in_face(p):
    u = (p.x - (FCX - FSIZE / 2)) / FSIZE; v = 1 - (p.z - (FCZ - FSIZE / 2)) / FSIZE
    x, y = u * 1024, v * 1024
    e1 = ((x - 510) / 400) ** 2 + ((y - 270) / 200) ** 2
    e2 = ((x - 507) / 260) ** 2 + ((y - 585) / 165) ** 2
    return min(e1, e2) < 1
face_polys = []
for p in me.polygons:
    wv = [mw @ me.vertices[i].co for i in p.vertices]
    nrm = (mw.to_3x3() @ p.normal).normalized()
    if nrm.y > -0.15 or not all(in_face(v) for v in wv):
        continue
    col = np.mean([sample(basec, uvl[li].uv)[:3] for li in p.loop_indices], 0)
    if col[2] > col[0] + 0.05 and col[2] > 0.35:  # purple hair
        continue
    face_polys.append(p.index)
print('BUILD face polys', len(face_polys))
# The masks ride the Head bone rigidly, so the face under them must too: her face was skinned
# across neck and head, and on a head turn it bent while the mask didn't, so the painted features
# slid off the face (John, Dec 18). Everything in front of the head from the chin up follows
# the Head bone alone, blending back to the original weights over the chin.
gidx = {g.name: g.index for g in body.vertex_groups}
HEAD = gidx['Head']
def sstep(a, b, x):
    t = min(1.0, max(0.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)
rigid = 0
for v in me.vertices:
    w = mw @ v.co
    if w.y > 0.03 or abs(w.x) > 0.115:
        continue
    k = sstep(1.50, 1.555, w.z)
    if k <= 0:
        continue
    rigid += 1
    old = {g.group: g.weight for g in v.groups}
    tot = sum(old.values()) or 1.0
    for gi_, wt in old.items():
        body.vertex_groups[gi_].add([v.index], wt / tot * (1 - k), 'REPLACE')
    body.vertex_groups[HEAD].add([v.index], old.get(HEAD, 0) / tot * (1 - k) + k, 'REPLACE')
print('BUILD rigid face verts', rigid)
FACE_DIR = os.path.join(os.path.dirname(OUT), '..', 'face')
masks = []
for name in ('laugh', 'surprised', 'smirk'):
    fbm = bmesh.new()
    vmap = {}
    for pi in face_polys:
        p = me.polygons[pi]
        vs = []
        for i in p.vertices:
            if i not in vmap:
                v = me.vertices[i]
                w = mw @ v.co
                n = (mw.to_3x3() @ v.normal).normalized()
                vmap[i] = fbm.verts.new(w + n * 0.0015)
            vs.append(vmap[i])
        try:
            fbm.faces.new(vs)
        except ValueError:
            pass
    fuv = fbm.loops.layers.uv.new('UVMap')
    for f in fbm.faces:
        f.smooth = True
        for l in f.loops:
            c = l.vert.co
            l[fuv].uv = ((c.x - (FCX - FSIZE / 2)) / FSIZE, (c.z - (FCZ - FSIZE / 2)) / FSIZE)
    fme = bpy.data.meshes.new(f'Face_{name}')
    fbm.to_mesh(fme)
    fo = bpy.data.objects.new(f'Face_{name}', fme)
    bpy.context.scene.collection.objects.link(fo)
    fm = bpy.data.materials.new(f'Face_{name}')
    fm.use_nodes = True
    t = fm.node_tree.nodes.new('ShaderNodeTexImage')
    t.image = bpy.data.images.load(os.path.abspath(os.path.join(FACE_DIR, f'face_{name}.png')))
    b = fm.node_tree.nodes['Principled BSDF']
    fm.node_tree.links.new(t.outputs['Color'], b.inputs['Base Color'])
    fm.node_tree.links.new(t.outputs['Alpha'], b.inputs['Alpha'])
    b.inputs['Roughness'].default_value = 0.6
    fm.blend_method = 'BLEND'
    fme.materials.append(fm)
    masks.append(fo)

# ---------------------------------------------------------------- atlas
for l in me.uv_layers.active.data:
    l.uv = (l.uv[0], l.uv[1] * SQ + (1 - SQ))

SW = [  # name: (rgb, metallic, roughness, tint)
    ('steel', (0.62, 0.63, 0.66), 1.0, 0.32, 0),
    ('gunmetal', (0.16, 0.16, 0.19), 0.85, 0.45, 0),
    ('plum', (0.27, 0.11, 0.42), 0.0, 0.62, 0),
    ('band', (0.92, 0.92, 0.92), 0.2, 0.5, 1),
    ('rubber', (0.05, 0.05, 0.06), 0.0, 0.85, 0),
    ('violet', (0.55, 0.25, 0.85), 0.0, 0.5, 0),
]
SWW = 1.0 / len(SW)
def swatch_uv(name):
    i = [s[0] for s in SW].index(name)
    return Vector(((i + 0.5) * SWW, (1 - SQ) * 0.5))

def compose(key, fill):
    """Meshy map squeezed into the top, swatch strip at the bottom."""
    src = img[key]
    a = px(src)
    s = src.copy(); s.scale(W, int(H * SQ))
    top = px(s)
    out = np.zeros((H, W, 4), np.float32)
    strip = H - top.shape[0]
    out[strip:] = top
    for i, sw in enumerate(SW):
        x0, x1 = int(i * SWW * W), int((i + 1) * SWW * W)
        out[:strip, x0:x1] = fill(sw)
    bpy.data.images.remove(s)
    return out

def to_image(name, arr, size=FINAL):
    im = bpy.data.images.new(name, arr.shape[1], arr.shape[0], alpha=True)
    im.pixels = arr.ravel()
    im.scale(size, size)
    return im

base = compose('baseColor', lambda sw: (*sw[1], sw[4]))
base[int(H * (1 - SQ)):, :, 3] = 0  # her own painting keeps its colour
normal = compose('normal', lambda sw: (0.5, 0.5, 1, 1))
rough = compose('roughness', lambda sw: (sw[3], sw[3], sw[3], 1))
metalc = compose('metallic', lambda sw: (sw[2], sw[2], sw[2], 1))

# ---------------------------------------------------------------- jetpack
bm = bmesh.new()
uv = bm.loops.layers.uv.new('UVMap')
SPINE = 'Spine'
def add(geom_fn, sw, **kw):
    ret = geom_fn(bm, **kw)
    verts = ret['verts']
    faces = {f for v in verts for f in v.link_faces}
    for f in faces:
        f.smooth = geom_fn is not bmesh.ops.create_cube
        for l in f.loops:
            l[uv].uv = swatch_uv(sw)
    return verts

def xf(verts, m):
    bmesh.ops.transform(bm, matrix=m, verts=verts)

def cyl(r, h, at, sw, seg=20, r2=None):
    v = add(bmesh.ops.create_cone, sw, cap_ends=True, segments=seg, radius1=r, radius2=r if r2 is None else r2, depth=h)
    xf(v, Matrix.Translation(at))
    return v

def cube(size, at, sw, bevel=0.0):
    v = add(bmesh.ops.create_cube, sw, size=1)
    xf(v, Matrix.Translation(at) @ Matrix.Diagonal((*size, 1)))
    return v

def sphere(r, at, sw, scale=(1, 1, 1)):
    v = add(bmesh.ops.create_uvsphere, sw, u_segments=20, v_segments=10, radius=r)
    xf(v, Matrix.Translation(at) @ Matrix.Diagonal((*scale, 1)))
    return v

Y0 = 0.035   # backplate centre, behind her harness plate
ZC = 1.265   # pack centre height
cube((0.19, 0.028, 0.25), Vector((0, Y0, ZC)), 'gunmetal')
cube((0.12, 0.012, 0.16), Vector((0, Y0 + 0.018, ZC + 0.01)), 'plum')
for s in (-1, 1):
    x = s * 0.068
    yc = Y0 + 0.06
    cyl(0.047, 0.24, Vector((x, yc, ZC)), 'steel')
    sphere(0.047, Vector((x, yc, ZC + 0.12)), 'steel', (1, 1, 0.55))
    for dz in (-0.06, 0.07):
        cyl(0.0505, 0.026, Vector((x, yc, ZC + dz)), 'band')
    cyl(0.03, 0.04, Vector((x, yc, ZC - 0.135)), 'gunmetal')
    cyl(0.026, 0.05, Vector((x, yc, ZC - 0.175)), 'rubber', r2=0.034)
    cyl(0.012, 0.03, Vector((x, yc, ZC + 0.18)), 'gunmetal')
# Cross pipe and valve.
v = cyl(0.011, 0.14, Vector((0, Y0 + 0.06, ZC + 0.09)), 'gunmetal')
xf(v, Matrix.Translation(Vector((0, Y0 + 0.06, ZC + 0.09))) @ Matrix.Rotation(math.pi / 2, 4, 'Y') @ Matrix.Translation(-Vector((0, Y0 + 0.06, ZC + 0.09))))
sphere(0.018, Vector((0, Y0 + 0.07, ZC + 0.09)), 'violet')
# Vent fins down each side of the backplate, and a pressure gauge on the left tank.
for s in (-1, 1):
    for k in range(4):
        cube((0.012, 0.02, 0.014), Vector((s * 0.1, Y0 + 0.004, ZC - 0.06 + k * 0.035)), 'gunmetal')
gv = cyl(0.02, 0.012, Vector((0, 0, 0)), 'gunmetal')
xf(gv, Matrix.Translation(Vector((-0.068 - 0.05, Y0 + 0.06, ZC + 0.02))) @ Matrix.Rotation(math.pi / 2, 4, 'Y'))
gf = cyl(0.015, 0.004, Vector((0, 0, 0)), 'band')
xf(gf, Matrix.Translation(Vector((-0.068 - 0.057, Y0 + 0.06, ZC + 0.02))) @ Matrix.Rotation(math.pi / 2, 4, 'Y'))
# Clamps onto the harness.
for s in (-1, 1):
    cube((0.035, 0.03, 0.02), Vector((s * 0.068, Y0 + 0.02, ZC + 0.105)), 'steel')
    cube((0.035, 0.03, 0.02), Vector((s * 0.068, Y0 + 0.02, ZC - 0.095)), 'steel')
bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
bmesh.ops.triangulate(bm, faces=bm.faces)
pack_me = bpy.data.meshes.new('Jetpack')
bm.to_mesh(pack_me)
pack = bpy.data.objects.new('Jetpack', pack_me)
bpy.context.scene.collection.objects.link(pack)
# Jetpack verts are in world space: bring into the body's space, bind to Spine, join.
pack.matrix_world = Matrix.Identity(4)
pack.data.transform(body.matrix_world.inverted())
pack.matrix_world = body.matrix_world
g = pack.vertex_groups.new(name=SPINE)
g.add(list(range(len(pack_me.vertices))), 1.0, 'REPLACE')
pack.data.materials.append(mat)
bpy.ops.object.select_all(action='DESELECT')
pack.select_set(True); body.select_set(True)
bpy.context.view_layer.objects.active = body
bpy.ops.object.join()
print('BUILD tris', sum(len(p.vertices) - 2 for p in body.data.polygons))

# ---------------------------------------------------------------- material
# The tint version (alpha = team mask) is a separate PNG for the SurfaceAppearance's ColorMap;
# the GLB carries an opaque copy, so importers don't read the mask as see-through.
tint = to_image('violet_tint', base.copy())
tint.filepath_raw = OUT.replace('.glb', '_tint.png'); tint.file_format = 'PNG'; tint.save()
opaque = base.copy(); opaque[:, :, 3] = 1
names = {'baseColor': opaque, 'normal': normal, 'roughness': rough, 'metallic': metalc}
for n in [n for n in nodes if n.type == 'TEX_IMAGE']:
    key = n.image.name.split('_')[-1].split('.')[0]
    tmp = to_image(f'violet_{key}', names[key])
    path = OUT.replace('.glb', f'_{key}.png')
    tmp.filepath_raw = path; tmp.file_format = 'PNG'; tmp.save()
    bpy.data.images.remove(tmp)
    new = bpy.data.images.load(path)
    if key != 'baseColor':
        new.colorspace_settings.name = 'Non-Color'
    n.image = new
bsdf = next(n for n in nodes if n.type == 'BSDF_PRINCIPLED')
# Keep the tint mask in the PNG without making the body see-through in the preview.
for l in list(bsdf.inputs['Alpha'].links):
    mat.node_tree.links.remove(l)
bsdf.inputs['Alpha'].default_value = 1.0
mat.name = 'Violet'

# Bake the body's detailed normals (its normal map included) onto the face mask's planar UVs, so
# the low-poly mask shades like the face under it instead of in flat patches.
sc = bpy.context.scene
sc.render.engine = 'CYCLES'; sc.cycles.samples = 4; sc.cycles.device = 'CPU'
fn_img = bpy.data.images.new('face_normal', 1024, 1024)
fn_img.colorspace_settings.name = 'Non-Color'
m0 = masks[0]
tn = m0.data.materials[0].node_tree.nodes.new('ShaderNodeTexImage')
tn.image = fn_img
m0.data.materials[0].node_tree.nodes.active = tn
bpy.ops.object.select_all(action='DESELECT')
body.select_set(True); m0.select_set(True)
bpy.context.view_layer.objects.active = m0
bpy.ops.object.bake(type='NORMAL', use_selected_to_active=True, cage_extrusion=0.004, max_ray_distance=0.02, margin=16)
fn_path = os.path.abspath(os.path.join(FACE_DIR, 'face_normal.png'))
fn_img.filepath_raw = fn_path; fn_img.file_format = 'PNG'; fn_img.save()
m0.data.materials[0].node_tree.nodes.remove(tn)
fn_img = bpy.data.images.load(fn_path); fn_img.colorspace_settings.name = 'Non-Color'
for fo in masks:
    nt_ = fo.data.materials[0].node_tree
    t = nt_.nodes.new('ShaderNodeTexImage'); t.image = fn_img
    nm = nt_.nodes.new('ShaderNodeNormalMap')
    nt_.links.new(t.outputs['Color'], nm.inputs['Color'])
    nt_.links.new(nm.outputs['Normal'], nt_.nodes['Principled BSDF'].inputs['Normal'])
print('BUILD face normal baked')
body.name = 'Mesh_0'; body.data.name = 'Mesh_0'
if PREVIEW:
    bpy.ops.wm.save_as_mainfile(filepath=PREVIEW)
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', export_animations=False,
                          export_image_format='AUTO', use_selection=False)
print('BUILD wrote', OUT)
