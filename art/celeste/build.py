"""
Celeste, step 2: slim enough for Roblox, jetpack and quiver on, one set of maps, GLB.

  blender -b work/celeste_touched.blend --python-exit-code 1 --python build.py      (after prep.py, touchup.py and gear.py)

- under Roblox's 20,000 triangles a mesh; her face, hands and hair keep the most, and the slim mesh
  is shaded with the full one's normals. Her own texture layout is hundreds of scraps, whose edges would
  tear open: the slim mesh gets a new one, twice as big for the face, and the paint is carried across (transfer.py)
- the jetpack rides on Spine and the quiver on Hips, each on that bone alone, so they never bend
- the ponytail is eased back to fall over the jetpack
- maps: hers in the top three quarters, the gear's in the strip below. The colour map's alpha is the
  team tint mask (AlphaMode TintMask): only the jetpack's crystal takes it
"""
import bpy, math, os
import numpy as np
from mathutils import Vector, Matrix
HERE = os.path.dirname(os.path.abspath(__file__)); W = f'{HERE}/work'; K = 1.9 / 1.7
BODY, PACK, QUIV = 16400, 2500, 900; SQ = .75; N = 2048
arm, body = bpy.data.objects['Armature'], bpy.data.objects['Celeste']; me = body.data; mat = me.materials[0]; nodes, links = mat.node_tree.nodes, mat.node_tree.links; sc = bpy.context.scene
def activate(o, *others):
    bpy.ops.object.select_all(action='DESELECT')
    for x in (o, *others): x.select_set(True)
    bpy.context.view_layer.objects.active = o
def sstep(a, b, x): t = min(1., max(0., (x - a) / (b - a))); return t * t * (3 - 2 * t)
bone = lambda n: arm.data.bones[n].head_local

# ---------------------------------------------------------------- hair over the pack
gn = {g.index: g.name for g in body.vertex_groups}
for v in me.vertices:
    h = sum(g.weight for g in v.groups if gn[g.group].startswith('Hair')); x, y, z = (c / K for c in v.co)
    if h > .05: v.co.y = K * (y + h * (1 - sstep(1.33, 1.47, z)) * max(0, .150 + .34 * y - y))

# ---------------------------------------------------------------- slimmer
def slim(o, tris, keep=None):
    """Down to so many triangles, shaded like the mesh it came from."""
    full = o.copy(); full.data = o.data.copy(); sc.collection.objects.link(full); full.modifiers.clear(); full.parent = None
    if keep: g = o.vertex_groups.new(name='_trim'); [g.add([v.index], keep(v), 'REPLACE') for v in o.data.vertices]
    d = o.modifiers.new('trim', 'DECIMATE'); d.ratio = tris / len(o.data.polygons); d.use_collapse_triangulate = True
    if keep: d.vertex_group = '_trim'
    activate(o); bpy.ops.object.modifier_move_to_index(modifier='trim', index=0); bpy.ops.object.modifier_apply(modifier='trim')
    if keep: o.vertex_groups.remove(o.vertex_groups['_trim'])
    o.data.shade_smooth(); t = o.modifiers.new('n', 'DATA_TRANSFER'); t.object = full; t.use_loop_data = True; t.data_types_loops = {'CUSTOM_NORMAL'}; t.loop_mapping = 'POLYINTERP_NEAREST'
    bpy.ops.object.modifier_move_to_index(modifier='n', index=0); bpy.ops.object.modifier_apply(modifier='n'); m = full.data; bpy.data.objects.remove(full); bpy.data.meshes.remove(m)
hz = bone('Head').z
def keep(v):
    x, y, z = v.co
    if z > hz - .04 and y < .02 and abs(x) < .1: return .04
    if abs(x) > .60: return .6  # first person has hands of its own (arms.py)
    if any(gn[g.group].startswith('Coat') and g.weight > .05 for g in v.groups): return .2 if .55 * K < z < .85 * K and y > .08 * K and abs(x) < .10 * K else .35  # her skirt: thin cloth, white over blue
    if z > 1.27 * K and .10 * K < abs(x) < .21 * K and any(abs(sum(g.weight for g in v.groups if gn[g.group] == q) - .55) < .01 for q in ('LeftArm', 'RightArm')): return .12  # shoulder stars
    if .55 * K < z < .85 * K and y > .08 * K and abs(x) < .10 * K: return .2  # the star on her skirt
    if x > .1 * K and .84 * K < z < 1.06 * K: return .5  # bag and pouch
    if abs(x) < .1 * K and y < -.05 * K and 1.1 * K < z < 1.4 * K: return .5  # her front
    if z < .52 * K: return .6  # boots
    return .55 if z > hz else 1
high = body.copy(); high.data = me.copy(); high.name = 'high'; sc.collection.objects.link(high); high.modifiers.clear(); high.parent = None
import bmesh
bm = bmesh.new(); bm.from_mesh(me); tag = bm.verts.layers.int.new('fine')
seen = set()  # the small new pieces (the stethoscope's end) stand on their own; they keep every triangle
for v in bm.verts:
    if v in seen: continue
    st, isl = [v], []; seen.add(v)
    while st:
        a = st.pop(); isl.append(a)
        for e in a.link_edges:
            b = e.other_vert(a)
            if b not in seen: seen.add(b); st.append(b)
    if all(abs(a.co.x) < .08 and 1.05 * K < a.co.z < 1.17 * K and a.co.y < -.09 * K for a in isl) and len(isl) > 30:
        for a in isl: a[tag] = 1
bmesh.ops.remove_doubles(bm, verts=[v for v in bm.verts if not v[tag]], dist=2e-5); fine = {v.index for v in bm.verts}; bm.verts.index_update(); fine = {v.index for v in bm.verts if v[tag]}; bm.to_mesh(me); bm.free(); print('BUILD fine', len(fine))
tube = lambda v: v.co.y < -.13 * K and 1.08 * K < v.co.z < 1.36 * K and .02 < abs(v.co.x) < .07
n0 = len(me.polygons); slim(body, BODY, lambda v: 0 if v.index in fine else .3 if tube(v) else keep(v)); me = body.data
bpy.ops.object.vertex_group_limit_total(group_select_mode='ALL', limit=4); bpy.ops.object.vertex_group_normalize_all(group_select_mode='ALL', lock_active=False)
print('BUILD body', n0, '->', len(me.polygons))

# ---------------------------------------------------------------- a new layout, and the paint baked onto it
while me.uv_layers: me.uv_layers.remove(me.uv_layers[0])
name = me.uv_layers.new(name='UVMap').name
bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.smart_project(angle_limit=math.radians(62), island_margin=0); bpy.ops.object.mode_set(mode='OBJECT')
import sys; sys.path.insert(0, HERE); from transfer import transfer, unfold; unfold(me)
face = [p for p in me.polygons if p.center.z > hz + .01 and p.center.z < hz + .17 and abs(p.center.x) < .085 and p.center.y < -.055 and p.normal.y < -.25]
face = [p.index for p in face]; FZ = {i for i in face if me.polygons[i].center.z < 1.712}; uvd = me.uv_layers[0].data
for p in (me.polygons[i] for i in face):
    for l in p.loop_indices: c = me.vertices[me.loops[l].vertex_index].co; uvd[l].uv = (c.x - 5, c.z - 5)
bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.uv.select_all(action='SELECT'); bpy.ops.uv.average_islands_scale(); bpy.ops.object.mode_set(mode='OBJECT'); uvd = me.uv_layers[0].data
ls = [l for i in face for l in me.polygons[i].loop_indices]; mid = sum((uvd[l].uv for l in ls), Vector((0, 0))) / len(ls)
for l in ls: uvd[l].uv = mid + (uvd[l].uv - mid) * 2
bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.uv.select_all(action='SELECT'); bpy.ops.uv.pack_islands(rotate=True, margin_method='ADD', margin=.0015); bpy.ops.object.mode_set(mode='OBJECT')
src = {}
for n in nodes:
    if n.type == 'TEX_IMAGE': to = n.outputs[0].links[0].to_node.type; src['color' if to == 'BSDF_PRINCIPLED' else 'normal' if to == 'NORMAL_MAP' else 'mr'] = np.array(n.image.pixels[:], np.float32).reshape(n.image.size[1], n.image.size[0], 4)
baked = transfer(high.data, me, src, N, int(N * SQ), lambda c: c[:, 2] > hz, proud=lambda p, n: (p[:, 1] > .08 * K) & (n[:, 1] > .5) & (abs(p[:, 0]) < .115 * K) & (p[:, 2] > .52 * K) & (p[:, 2] < .88 * K));  # the star on her skirt
bpy.data.objects.remove(high)
# Her skin is smooth: the full mesh's creases between brow and nose only smudge the slim one.
uvd = me.uv_layers[0].data; fs = FZ; h = int(N * SQ); yy, xx = np.mgrid[0:h, 0:N]
for i in fs:
    t = np.array([uvd[l].uv[:] for l in me.polygons[i].loop_indices]) * (N, h) - .5; x0, y0 = np.floor(t.min(0) - 1).astype(int); x1, y1 = np.ceil(t.max(0) + 2).astype(int); X, Y = xx[y0:y1, x0:x1], yy[y0:y1, x0:x1]
    (ax, ay), (bx, by), (cx, cy) = t; d = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax); v = ((X - ax) * (cy - ay) - (Y - ay) * (cx - ax)) / d; w = ((bx - ax) * (Y - ay) - (by - ay) * (X - ax)) / d; e = -.75 * max(np.hypot(bx - ax, by - ay), np.hypot(cx - ax, cy - ay)) / abs(d)
    ok = (v > e) & (w > e) & (1 - v - w > e); baked['normal'][Y[ok], X[ok]] = (.5, .5, 1, 1); baked['mr'][Y[ok], X[ok], 1] = .58; baked['mr'][Y[ok], X[ok], 2] = 0
skin = {l for p in me.polygons if p.index in fs for l in p.loop_indices}; vs = {me.loops[l].vertex_index for l in skin}; acc = {v: Vector() for v in vs}
for p in me.polygons:
    if p.index in fs:
        for v in p.vertices: acc[v] += p.normal * p.area
edge = {v for p in me.polygons if p.index not in fs for v in p.vertices} & vs; cn = [Vector(n.vector) for n in me.corner_normals]
for l in skin:
    if me.loops[l].vertex_index not in edge: cn[l] = acc[me.loops[l].vertex_index].normalized()
me.normals_split_custom_set(cn)
# ---------------------------------------------------------------- expressions
# Three copies of her face a hair's breadth in front of it (face_expr.py), laid out as the front picture;
# the game shows one at a time, on the Head bone.
FCZ, FS = 1.655, .26; masks = []
def skinny(i):
    c = np.mean([baked['color'][min(h - 1, int(uvd[l].uv[1] * h)), min(N - 1, int(uvd[l].uv[0] * N)), :3] for l in me.polygons[i].loop_indices], 0); return c[1] - c[2] < .17
lid = lambda p: 1.655 < p.center.z < 1.705 and abs(p.center.x) < .058 and p.center.y < -.05 and p.normal.y < .2  # her eyelids, whichever way they turn
fm = sorted({i for i in face if me.polygons[i].center.z < 1.735 and skinny(i)} | {p.index for p in me.polygons if lid(p)}); print('BUILD face', len(fm))
for k in ('laugh', 'surprised', 'smirk'):
    if not os.path.exists(f'{HERE}/face/face_{k}.png'): continue
    vm = {v: j for j, v in enumerate(sorted({v for i in fm for v in me.polygons[i].vertices}))}; q = bpy.data.meshes.new('Face_' + k)
    q.from_pydata([me.vertices[v].co + me.vertices[v].normal * .002 for v in vm], [], [[vm[v] for v in me.polygons[i].vertices] for i in fm]); q.shade_smooth(); u = q.uv_layers.new(name='UVMap').data
    for l in q.loops: c = q.vertices[l.vertex_index].co; u[l.index].uv = (c.x / FS + .5, (c.z - FCZ) / FS + .5)
    m = bpy.data.materials.new('Face_' + k); m.use_nodes = True; t = m.node_tree.nodes.new('ShaderNodeTexImage'); t.image = bpy.data.images.load(f'{HERE}/face/face_{k}.png'); b = m.node_tree.nodes['Principled BSDF']; b.inputs['Roughness'].default_value = .58
    m.node_tree.links.new(t.outputs['Color'], b.inputs['Base Color']); m.node_tree.links.new(t.outputs['Alpha'], b.inputs['Alpha']); q.materials.append(m); o = bpy.data.objects.new('Face_' + k, q); sc.collection.objects.link(o); masks.append(o)

for l in me.uv_layers[0].data: l.uv = (l.uv[0], l.uv[1] * SQ + 1 - SQ)

# ---------------------------------------------------------------- gear
with bpy.data.libraries.load(f'{W}/gear/gear.blend') as (a, b): b.objects = ['jetpack', 'quiver']
pack, quiver = b.objects
def fit(o, tris, m, box, to):
    sc.collection.objects.link(o); o.parent = None; o.matrix_world = Matrix.Identity(4); slim(o, tris); o.data.transform(m); o.data.uv_layers.active.name = name
    for l in o.data.uv_layers.active.data: l.uv = (box[0] + (l.uv[0] % 1.0001) * box[2], box[1] + (l.uv[1] % 1.0001) * box[3])
    o.data.materials.clear(); o.data.materials.append(mat); o.vertex_groups.clear(); o.vertex_groups.new(name=to).add(list(range(len(o.data.vertices))), 1, 'REPLACE')
sp = bone('Spine'); ys = sorted(v.co.y for v in me.vertices if abs(v.co.x) < .10 and 1.16 * K < v.co.z < 1.32 * K and v.co.y < .05 * K)
Y0 = ys[int(len(ys) * .97)]; SP = .272 * K; at = Vector((0, Y0 + .192 * SP, 1.235 * K))
fit(pack, PACK, Matrix.Translation(at) @ Matrix.Scale(SP, 4), (.004, .004, .492, .242), 'Spine')
SQV = .205 * K; qa = Vector((-.186, .012, .925)) * K
fit(quiver, QUIV, Matrix.Translation(qa) @ Matrix.Rotation(math.radians(7), 4, 'X') @ Matrix.Rotation(math.radians(-6), 4, 'Y') @ Matrix.Rotation(math.radians(float(os.environ.get('TURN', 0))), 4, 'Z') @ Matrix.Scale(SQV, 4), (.504, .004, .242, .242), 'Hips')
print('BUILD back', round(Y0, 3), 'nozzles from Spine', [round(c, 3) for c in at + Vector((.36 * SP, 0, -.45 * SP)) - sp], 'quiver from Hips', [round(c, 3) for c in qa - bone('Hips')])
activate(body, pack, quiver); bpy.ops.object.join(); me = body.data
tris = len(me.polygons); print('BUILD triangles', tris); assert tris < 20000 and len(me.materials) == 1
bad = [v.index for v in me.vertices if not 0 < len([g for g in v.groups if g.weight > 1e-4]) <= 4]; assert not bad, len(bad)

# ---------------------------------------------------------------- maps
def px(im, w, h):
    c = bpy.data.images.new('t', *im.size, alpha=True, float_buffer=True); c.colorspace_settings.name = 'Non-Color'; c.pixels = np.array(im.pixels[:], np.float32); c.scale(w, h)
    a = np.array(c.pixels[:], np.float32).reshape(h, w, 4); bpy.data.images.remove(c); return a
def sheet(top, k):
    out = np.ones((N, N, 4), np.float32); s = int(N * (1 - SQ)); out[s:] = top
    for g, x, w in (('jetpack', 0, 1024), ('quiver', 1024, 512)):
        im = bpy.data.images.load(f'{W}/gear/{g}_{k}.png'); a = px(im, int(w * .984) if w == 1024 else 496, 496); y = 8
        x0 = 8 if x == 0 else int(.504 * N); out[y:y + a.shape[0], x0:x0 + a.shape[1]] = a
    return out
mr = baked['mr']; one = lambda c: np.dstack([mr[..., c]] * 3 + [np.ones_like(mr[..., 0])])
base = sheet(baked['color'], 'color'); maps = {'baseColor': base, 'normal': sheet(baked['normal'], 'normal'), 'roughness': sheet(one(1), 'rough'), 'metallic': sheet(one(2), 'metal')}
base[..., 3] = 0; p = base[8:504, 8:1015]; m = np.clip((p[..., 2] - p[..., 0] - .22) / .12, 0, 1) * (p[..., :3].max(-1) > .55); lum = p[..., :3].max(-1)
tint = base.copy(); tint[8:504, 8:1015, :3] = p[..., :3] * (1 - m[..., None]) + (lum * m)[..., None]; tint[8:504, 8:1015, 3] = m
print('BUILD tinted texels', int((m > .5).sum()))
base[..., 3] = 1
def save(a, k, size): im = bpy.data.images.new('s', N, N, alpha=True); im.alpha_mode = 'CHANNEL_PACKED'; im.pixels = a.ravel(); im.scale(size, size); im.filepath_raw = f'{W}/celeste_{k}.png'; im.file_format = 'PNG'; im.save(); bpy.data.images.remove(im); return f'{W}/celeste_{k}.png'
save(tint, 'tint', 2048); bs = next(n for n in nodes if n.type == 'BSDF_PRINCIPLED')
for n in [n for n in nodes if n.type not in ('BSDF_PRINCIPLED', 'OUTPUT_MATERIAL')]: nodes.remove(n)
for k, a in maps.items():
    t = nodes.new('ShaderNodeTexImage'); t.image = bpy.data.images.load(save(a, k, 2048 if k == 'baseColor' else 1024)); t.image.colorspace_settings.name = 'sRGB' if k == 'baseColor' else 'Non-Color'
    if k == 'normal': nm = nodes.new('ShaderNodeNormalMap'); links.new(t.outputs[0], nm.inputs['Color']); links.new(nm.outputs[0], bs.inputs['Normal'])
    else: links.new(t.outputs[0], bs.inputs[{'baseColor': 'Base Color', 'roughness': 'Roughness', 'metallic': 'Metallic'}[k]])
bs.inputs['Alpha'].default_value = 1; body.name = me.name = 'Mesh_0'
for o in [o for o in bpy.data.objects if o not in (arm, body, *masks)]: bpy.data.objects.remove(o)
bpy.ops.wm.save_as_mainfile(filepath=f'{W}/celeste_built.blend')
bpy.ops.export_scene.gltf(filepath=f'{W}/celeste.glb', export_format='GLB', export_animations=False, export_image_format='AUTO'); print('BUILD wrote', os.path.getsize(f'{W}/celeste.glb'))
