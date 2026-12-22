"""
Celeste, step 3: the hands and sleeves seen in first person, as one skinned mesh on her own skeleton.

  blender -b work/celeste_touched.blend --python-exit-code 1 --python arms.py      (after build.py)

- only her hands and forearms, with every finger still on its bones, so they close on the weapon. They fill
  the screen, so they come from the full mesh, rounded off, with a layout and maps of their own
- the sleeves run on past the elbow (STRETCH), so their cut ends stay off the screen
- a speck at each corner of her body's box keeps the mesh the same size as the body it stands in for
"""
import bpy, bmesh, math, os, sys
import numpy as np
from mathutils import Vector
HERE = os.path.dirname(os.path.abspath(__file__)); W = f'{HERE}/work'; STRETCH, TRIS, N = 1.7, 12000, 2048; sys.path.insert(0, HERE)
from transfer import transfer, unfold, corners
from touchup import finery, images
arm, o = bpy.data.objects['Armature'], bpy.data.objects['Celeste']; sc = bpy.context.scene
with bpy.data.libraries.load(f'{W}/celeste_built.blend') as (a, b): b.objects = ['Mesh_0']
P = [v.co.copy() for v in b.objects[0].data.vertices]; lo, hi = Vector(map(min, zip(*P))), Vector(map(max, zip(*P)))
for q in [q for q in bpy.data.objects if q not in (arm, o)]: bpy.data.objects.remove(q)
def activate(q): bpy.ops.object.select_all(action='DESELECT'); q.select_set(True); bpy.context.view_layer.objects.active = q
name = {g.index: g.name for g in o.vertex_groups}; wrist = abs(arm.data.bones['RightHand'].head_local.x); hand = lambda n: 'Hand' in n; fore = {s: o.vertex_groups[s + 'ForeArm'].index for s in ('Left', 'Right')}
me = o.data; keep = {v.index for v in me.vertices if sum(g.weight for g in v.groups if hand(name[g.group]) or name[g.group].endswith('ForeArm')) > .5}
maps = {k: np.array(i.pixels[:], np.float32).reshape(i.size[1], i.size[0], 4) for k, i in images(me.materials[0]).items()}
bm = bmesh.new(); bm.from_mesh(me); dl = bm.verts.layers.deform.verify()
bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.index not in keep], context='VERTS')
for v in bm.verts:
    t = wrist - abs(v.co.x)
    if t > 0: v.co.x = (1 if v.co.x > 0 else -1) * (wrist - t * STRETCH)
    side = fore['Left' if any(name[g].startswith('Left') for g in v[dl].keys()) else 'Right']
    if t > .03: v[dl].clear(); v[dl][side] = 1
    else:
        for g in [g for g in v[dl].keys() if not hand(name[g]) and g != side]: del v[dl][g]
        s = sum(v[dl].values())
        for g in v[dl].keys(): v[dl][g] /= s
bm.to_mesh(me); bm.free()
if 'custom_normal' in me.attributes: me.attributes.remove(me.attributes['custom_normal'])
me.shade_smooth(); high = o.copy(); high.data = me.copy(); sc.collection.objects.link(high); high.modifiers.clear(); high.parent = None

# ---------------------------------------------------------------- rounder
o.modifiers.clear(); bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=2e-5); bm.to_mesh(me); bm.free(); n0 = len(me.polygons)
activate(o); d = o.modifiers.new('s', 'SUBSURF'); d.levels = 1; bpy.ops.object.modifier_apply(modifier='s')
d = o.modifiers.new('t', 'TRIANGULATE'); bpy.ops.object.modifier_apply(modifier='t'); d = o.modifiers.new('d', 'DECIMATE'); d.ratio = TRIS / len(o.data.polygons); d.use_collapse_triangulate = True; bpy.ops.object.modifier_apply(modifier='d')
me = o.data; me.shade_smooth(); print('ARMS', n0, '->', len(me.polygons))
bpy.ops.object.vertex_group_limit_total(group_select_mode='ALL', limit=4); bpy.ops.object.vertex_group_normalize_all(group_select_mode='ALL', lock_active=False)

# ---------------------------------------------------------------- a layout of their own, and the paint
while me.uv_layers: me.uv_layers.remove(me.uv_layers[0])
me.uv_layers.new(name='UVMap'); bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0); bpy.ops.object.mode_set(mode='OBJECT'); unfold(o.data); bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.uv.select_all(action='SELECT'); bpy.ops.uv.average_islands_scale(); bpy.ops.uv.pack_islands(rotate=True, margin_method='ADD', margin=.003); bpy.ops.object.mode_set(mode='OBJECT'); me = o.data
out = transfer(high.data, me, maps, N, N, lambda c: c[:, 0] > 9); bpy.data.objects.remove(high)
p, no, _, uv = corners(me); X, Y, PO, NO, I = [], [], [], [], []
for f in range(len(uv)):
    t = uv[f] * N - .5; a, b, c = t; det = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
    if abs(det) < 1e-6: continue
    x0, y0 = np.maximum(np.floor(t.min(0) - 3), 0).astype(int); x1, y1 = np.minimum(np.ceil(t.max(0) + 3), N - 1).astype(int); gx, gy = np.meshgrid(np.arange(x0, x1 + 1), np.arange(y0, y1 + 1)); gx, gy = gx.ravel(), gy.ravel()
    v = ((gx - a[0]) * (c[1] - a[1]) - (gy - a[1]) * (c[0] - a[0])) / det; w = ((b[0] - a[0]) * (gy - a[1]) - (b[1] - a[1]) * (gx - a[0])) / det
    e = 2.5 * max(np.linalg.norm(b - a), np.linalg.norm(c - a), np.linalg.norm(c - b)) / abs(det); m = np.minimum(np.minimum(v, w), 1 - v - w); ok = m > -e; B = np.stack([1 - v - w, v, w], 1)[ok]
    X.append(gx[ok]); Y.append(gy[ok]); PO.append(B @ p[f]); NO.append(B @ no[f]); I.append(m[ok])
s = np.argsort(np.concatenate(I), kind='stable'); X, Y, PO, NO = (np.concatenate(a)[s] for a in (X, Y, PO, NO)); PO[:, 0] = abs(PO[:, 0]); PO[:, 0] = np.where(PO[:, 0] < wrist, wrist - (wrist - PO[:, 0]) / STRETCH, PO[:, 0])
c, r, m, on = finery(PO, NO, out['color'][Y, X, :3]); y, x = Y[on], X[on]; out['color'][y, x, :3] = c[on]; out['normal'][y, x, :3] = (.5, .5, 1); out['mr'][y, x, 1] = r[on]; out['mr'][y, x, 2] = m[on]
# Her body in the game has them from its own maps, twice as wide as they need be; here each has one of its own.
nt = me.materials[0].node_tree; nodes, links = nt.nodes, nt.links; bs = next(n for n in nodes if n.type == 'BSDF_PRINCIPLED')
for n in [n for n in nodes if n.type not in ('BSDF_PRINCIPLED', 'OUTPUT_MATERIAL')]: nodes.remove(n)
one = lambda i: np.dstack([out['mr'][..., i]] * 3 + [np.ones((N, N), np.float32)])
for k, a, size, to in (('baseColor', out['color'], 2048, 'Base Color'), ('normal', out['normal'], 1024, 'Normal'), ('roughness', one(1), 1024, 'Roughness'), ('metallic', one(2), 1024, 'Metallic')):
    im = bpy.data.images.new('s', N, N); im.pixels = a.astype(np.float32).ravel(); im.scale(size, size); im.filepath_raw = f'{W}/arms_{k}.png'; im.file_format = 'PNG'; im.save(); bpy.data.images.remove(im)
    t = nodes.new('ShaderNodeTexImage'); t.image = bpy.data.images.load(f'{W}/arms_{k}.png'); t.image.colorspace_settings.name = 'sRGB' if k == 'baseColor' else 'Non-Color'
    if k == 'normal': nm = nodes.new('ShaderNodeNormalMap'); links.new(t.outputs[0], nm.inputs['Color']); links.new(nm.outputs[0], bs.inputs['Normal'])
    else: links.new(t.outputs[0], bs.inputs[to])

# ---------------------------------------------------------------- the body's box
bm = bmesh.new(); bm.from_mesh(me); dl = bm.verts.layers.deform.verify(); far = 0
for v in bm.verts:  # a fingertip can reach a hair past the slim body's
    q = Vector(min(max(v.co[i], lo[i]), hi[i]) for i in range(3)); far = max(far, (q - v.co).length); v.co = q
print('ARMS over the box by', round(far, 4)); assert far < .01
for c, d in ((lo, 1), (hi, -1)):
    vs = [bm.verts.new(c + Vector(k) * d) for k in ((0, 0, 0), (1e-4, 0, 0), (0, 1e-4, 1e-4))]
    for v in vs: v[dl][fore['Left']] = 1
    bm.faces.new(vs)
bm.to_mesh(me); bm.free()
Q = [v.co for v in me.vertices]; assert (Vector(map(min, zip(*Q))) - lo).length < 1e-5 and (Vector(map(max, zip(*Q))) - hi).length < 1e-5
assert len(me.polygons) < 20000; o.modifiers.new('Armature', 'ARMATURE').object = arm; o.parent = arm; o.name = me.name = 'Arms_Celeste'; print('ARMS triangles', len(me.polygons))
bpy.ops.wm.save_as_mainfile(filepath=f'{W}/celeste_arms.blend', copy=True)
bpy.ops.export_scene.gltf(filepath=f'{W}/celeste_arms.glb', export_format='GLB', export_animations=False, export_image_format='AUTO'); print('ARMS wrote', os.path.getsize(f'{W}/celeste_arms.glb'))
