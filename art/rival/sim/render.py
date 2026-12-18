"""Contact sheet of work/poses.json on the built model, front three-quarter and back three-quarter."""
import bpy, json, math, os, sys
from mathutils import Matrix, Vector
W = (os.environ.get('WORK') or os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'work'))
poses = json.load(open(f'{W}/poses.json')); rest = json.load(open(f'{W}/bones.json'))
o = (bpy.data.objects.get('Mesh_0') or bpy.data.objects['Violet']); arm = bpy.data.objects['Armature']; sc = bpy.context.scene
P = [v.co for v in o.data.vertices]; lo = Vector(map(min, zip(*P))); hi = Vector(map(max, zip(*P))); c = (lo + hi) / 2; H = hi.z - lo.z
C = Matrix(((-1, 0, 0), (0, 0, 1), (0, 1, 0)))  # blender -> game
def rot(r): return (C.transposed() @ Matrix((r[0:3], r[3:6], r[6:9])) @ C).to_4x4()
def mat(m): return Matrix.Translation(C.transposed() @ Vector(m[9:12]) * H) @ rot(m)
for ob in list(sc.objects):
    if ob not in (o, arm): bpy.data.objects.remove(ob)
gun = bpy.data.meshes.new('gun'); import bmesh
bm = bmesh.new(); k = H / 6.5
for size, at in (((.16, .3, 2.6), (0, 0, .5)), ((.14, .5, .2), (0, -.25, -.45))):
    v = bmesh.ops.create_cube(bm, size=1)['verts']
    bmesh.ops.transform(bm, matrix=(C.transposed().to_4x4() @ Matrix.Translation(at) @ Matrix.Diagonal((*size, 1))), verts=v)
bmesh.ops.scale(bm, vec=(k, k, k), verts=bm.verts); bm.to_mesh(gun); gun = bpy.data.objects.new('gun', gun); sc.collection.objects.link(gun)
m = bpy.data.materials.new('gun'); m.diffuse_color = (.1, .25, .5, 1); m.use_nodes = True; m.node_tree.nodes['Principled BSDF'].inputs[0].default_value = (.1, .25, .5, 1); gun.data.materials.append(m)
fl = bpy.data.meshes.new('floor'); fl.from_pydata([(-3, -3, 0), (3, -3, 0), (3, 3, 0), (-3, 3, 0)], [], [(0, 1, 2, 3)]); floor = bpy.data.objects.new('floor', fl); sc.collection.objects.link(floor); floor.location.z = lo.z - .002
fm = bpy.data.materials.new('f'); fm.use_nodes = True; fm.node_tree.nodes['Principled BSDF'].inputs[0].default_value = (.35, .42, .3, 1); fl.materials.append(fm)
sun = bpy.data.lights.new('s', 'SUN'); sun.energy = 3.5; so = bpy.data.objects.new('s', sun); so.rotation_euler = (.8, .2, -.5); sc.collection.objects.link(so)
w = sc.world or bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; w.node_tree.nodes['Background'].inputs[0].default_value = (.75, .8, .9, 1); w.node_tree.nodes['Background'].inputs[1].default_value = .9
cam = bpy.data.objects.new('c', bpy.data.cameras.new('c')); sc.collection.objects.link(cam); sc.camera = cam; cam.data.type = 'ORTHO'; cam.data.ortho_scale = float(os.environ.get('ZOOM', 2.5))
eng = [e.identifier for e in bpy.types.RenderSettings.bl_rna.properties['engine'].enum_items]; sc.render.engine = 'BLENDER_EEVEE_NEXT' if 'BLENDER_EEVEE_NEXT' in eng else 'BLENDER_EEVEE'
S = 420; sc.render.resolution_x = S; sc.render.resolution_y = S; sc.render.image_settings.file_format = 'PNG'
if os.environ.get('WHO'):  # colour each face by the bone that moves it most
    nm = {g.index: g.name for g in o.vertex_groups}
    cols = {'UpLeg': (0, 1, 0, 1), 'CoatF': (0, 0, 1, 1), 'CoatB': (0, 1, 1, 1), 'Hips': (1, 0, 0, 1), '': (.6, .6, .6, 1)}; ks = list(cols); o.data.materials.clear()
    for q in ks:
        m = bpy.data.materials.new(q or 'x'); m.use_nodes = True; m.node_tree.nodes['Principled BSDF'].inputs[0].default_value = cols[q]; o.data.materials.append(m)
    for f in o.data.polygons:
        w = {}
        for i in f.vertices:
            for g in o.data.vertices[i].groups: w[nm[g.group]] = w.get(nm[g.group], 0) + g.weight
        b = max(w, key=w.get); f.material_index = next(k for k, q in enumerate(ks) if q in b)
Cen = Matrix.Translation(c); base = arm.matrix_world.copy()
for i, p in enumerate(poses):
    M = {}
    for b in arm.data.bones:  # parents come first
        d = rot(p['bones'][b.name]); R = b.matrix_local; q = b.parent
        if q: L = q.matrix_local.inverted() @ R; D = M[q.name] @ q.matrix_local.inverted()  # parent's deform
        else: D = Matrix.Identity(4)
        M[b.name] = D @ Matrix.Translation(R.translation) @ d @ Matrix.Translation(-R.translation) @ R
        arm.pose.bones[b.name].rotation_mode = 'QUATERNION'
        arm.pose.bones[b.name].matrix_basis = R.inverted() @ (D.inverted() @ M[b.name])
    B = Cen @ mat(p['body']) @ Cen.inverted(); arm.matrix_world = B @ base
    if p.get('weapon'): gun.matrix_world = B @ Cen @ mat(p['weapon'])
    for j, (ang, z) in enumerate(((-28, .25), (float(os.environ.get('ANG', 150)), .25))):
        a = math.radians(ang); t = Vector((c.x, 0, .93)) if not os.environ.get('ZOOM') else Vector((c.x, -.35, 1.45)); cam.location = t + Vector((math.sin(a) * 6, -math.cos(a) * 6, 1.1)); cam.rotation_euler = (t - cam.location).to_track_quat('-Z', 'Y').to_euler()
        sc.render.filepath = f'{W}/sim/{i:02d}_{j}.png'; bpy.ops.render.render(write_still=True)
import numpy as np
def load(f): im = bpy.data.images.load(f); a = np.array(im.pixels[:], dtype=np.float32).reshape(S, S, 4); bpy.data.images.remove(im); return a
for pg in range(0, len(poses), 12):
    n = poses[pg:pg + 12]; rows = (len(n) + 1) // 2; A = np.ones((S * rows, S * 4, 4), np.float32)
    for i in range(len(n)):
        for j in (0, 1):
            y = rows - 1 - i // 2; x = i % 2 * 2 + j; A[y * S:(y + 1) * S, x * S:(x + 1) * S] = load(f'{W}/sim/{pg + i:02d}_{j}.png')
    im = bpy.data.images.new('sheet', S * 4, S * rows); im.pixels = A.ravel(); im.filepath_raw = f'{W}/sim_{pg // 12}.png'; im.file_format = 'PNG'; im.save()
    print('SHEET', pg // 12, [p['name'] for p in n])
