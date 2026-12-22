"""Films work/clip_<name>.json: front three-quarter beside back three-quarter, as an mp4."""
import bpy, bmesh, json, math, os, sys
from mathutils import Matrix, Vector
NAME = sys.argv[sys.argv.index('--') + 1]
W = (os.environ.get('WORK') or os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'work')); OUT = f'{W}/film_{NAME}'; os.makedirs(OUT, exist_ok=True)
for q in os.listdir(OUT): os.remove(f'{OUT}/{q}')
frames = json.load(open(f'{W}/clip_{NAME}.json'))
o = (bpy.data.objects.get('Mesh_0') or bpy.data.objects['Violet']); arm = bpy.data.objects['Armature']; sc = bpy.context.scene
P = [v.co for v in o.data.vertices]; lo = Vector(map(min, zip(*P))); hi = Vector(map(max, zip(*P))); c = (lo + hi) / 2; H = hi.z - lo.z
C = Matrix(((-1, 0, 0), (0, 0, 1), (0, 1, 0)))
def rot(r): return (C.transposed() @ Matrix((r[0:3], r[3:6], r[6:9])) @ C).to_4x4()
def mat(m): return Matrix.Translation(C.transposed() @ Vector(m[9:12]) * H) @ rot(m)
def mtl(name, col, rough=.6, metal=0):
    m = bpy.data.materials.new(name); m.use_nodes = True; b = m.node_tree.nodes['Principled BSDF']; b.inputs['Base Color'].default_value = (*col, 1); b.inputs['Roughness'].default_value = rough; b.inputs['Metallic'].default_value = metal; return m
for ob in list(sc.objects):
    if ob not in (o, arm) and ob.parent not in (o, arm) or ob.name.startswith('Face_'): bpy.data.objects.remove(ob)
bm = bmesh.new(); k = H / 6.5  # a stand-in rifle
for size, at, mi in (((.2, .34, 1.0), (0, 0, -.1), 0), ((.1, .1, 1.3), (0, .06, 1.0), 1), ((.16, .3, .6), (0, -.08, -.85), 2), ((.13, .42, .2), (0, -.3, -.45), 2), ((.14, .5, .24), (0, -.36, .1), 1), ((.08, .12, .5), (0, .24, -.1), 1)):
    v = bmesh.ops.create_cube(bm, size=1)['verts']; bmesh.ops.transform(bm, matrix=(C.transposed().to_4x4() @ Matrix.Translation(at) @ Matrix.Diagonal((*size, 1))), verts=v)
    for fc in {x for w in v for x in w.link_faces}: fc.material_index = mi
bmesh.ops.scale(bm, vec=(k, k, k), verts=bm.verts); gm = bpy.data.meshes.new('gun'); bm.to_mesh(gm); gun = bpy.data.objects.new('gun', gm); sc.collection.objects.link(gun)
for m in (mtl('g0', (.12, .3, .5)), mtl('g1', (.05, .05, .06), .4, .8), mtl('g2', (.3, .16, .08))): gm.materials.append(m)
bm = bmesh.new()  # a stand-in crossbow bolt, its tail at the origin
v = bmesh.ops.create_cube(bm, size=1)['verts']; bmesh.ops.transform(bm, matrix=(C.transposed().to_4x4() @ Matrix.Translation((0, 0, .5 * k)) @ Matrix.Diagonal((.11 * k, .11 * k, 1.0 * k, 1))), verts=v)
bom = bpy.data.meshes.new('bolt'); bm.to_mesh(bom); bolt = bpy.data.objects.new('bolt', bom); sc.collection.objects.link(bolt); bom.materials.append(mtl('b0', (.2, .8, 1)))
# Tiled ground that slides past, so the feet can be judged against it.
T = .6; N = 14; vs = []; fs = []; ms = []
for a in range(-N, N):
    for b in range(-N, N):
        i = len(vs); vs += [(a * T, b * T, 0), (a * T + T, b * T, 0), (a * T + T, b * T + T, 0), (a * T, b * T + T, 0)]; fs.append((i, i + 1, i + 2, i + 3)); ms.append((a + b) % 2)
fl = bpy.data.meshes.new('floor'); fl.from_pydata(vs, [], fs); floor = bpy.data.objects.new('floor', fl); sc.collection.objects.link(floor)
for m in (mtl('f0', (.22, .34, .16), .9), mtl('f1', (.29, .42, .2), .9)): fl.materials.append(m)
for p, m in zip(fl.polygons, ms): p.material_index = m
def sun(e, r):
    l = bpy.data.lights.new('s', 'SUN'); l.energy = e; q = bpy.data.objects.new('s', l); q.rotation_euler = r; sc.collection.objects.link(q)
sun(3.6, (.8, .2, -.5)); sun(1.8, (.9, 0, 2.6))
w = sc.world or bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; g = w.node_tree.nodes['Background']; g.inputs[0].default_value = (.62, .78, .95, 1); g.inputs[1].default_value = .9
cam = bpy.data.objects.new('c', bpy.data.cameras.new('c')); sc.collection.objects.link(cam); sc.camera = cam; cam.data.type = 'ORTHO'; cam.data.ortho_scale = 2.75
tc = bpy.data.curves.new('t', 'FONT'); tc.size = .13; tc.align_x = 'CENTER'; txt = bpy.data.objects.new('t', tc); sc.collection.objects.link(txt); txt.parent = cam; txt.location = (0, -1.3, -2); tm = bpy.data.materials.new('t'); tm.use_nodes = True; n = tm.node_tree; e = n.nodes.new('ShaderNodeEmission'); e.inputs[0].default_value = (1, 1, 1, 1); n.links.new(e.outputs[0], n.nodes['Material Output'].inputs['Surface']); tc.materials.append(tm)
eng = [x.identifier for x in bpy.types.RenderSettings.bl_rna.properties['engine'].enum_items]; sc.render.engine = 'BLENDER_EEVEE_NEXT' if 'BLENDER_EEVEE_NEXT' in eng else 'BLENDER_EEVEE'
sc.eevee.taa_render_samples = 8; sc.view_settings.view_transform = 'Standard'
S = 540; sc.render.resolution_x = S; sc.render.resolution_y = S; sc.render.image_settings.file_format = 'JPEG'; sc.render.image_settings.quality = 92
STEP = int(os.environ.get('STEP', 1)); FROM = int(os.environ.get('FROM', 0))
Cen = Matrix.Translation(c); base = arm.matrix_world.copy()
for i, p in enumerate(frames):
    if (i - FROM) % STEP: continue
    M = {}
    for b in arm.data.bones:
        d = rot(p['bones'][b.name]); R = b.matrix_local; q = b.parent; D = M[q.name] @ q.matrix_local.inverted() if q else Matrix.Identity(4)
        M[b.name] = D @ Matrix.Translation(R.translation) @ d @ Matrix.Translation(-R.translation) @ R
        arm.pose.bones[b.name].rotation_mode = 'QUATERNION'; arm.pose.bones[b.name].matrix_basis = R.inverted() @ (D.inverted() @ M[b.name])
    B = Matrix.Translation((0, 0, p['up'] * H)) @ Cen @ mat(p['body']) @ Cen.inverted(); arm.matrix_world = B @ base
    gun.hide_render = not p.get('weapon')
    if p.get('weapon'): gun.matrix_world = B @ Cen @ mat(p['weapon'])
    bolt.hide_render = not p.get('bolt')
    if p.get('bolt'): bolt.matrix_world = B @ Cen @ mat(p['bolt'])
    x, z = p['floor']; floor.location = ((x * H) % (2 * T), (-z * H) % (2 * T), lo.z - .002)
    if tc.body != p['label']: tc.body = p['label']
    for j, ang in enumerate((-32, 148)):
        a = math.radians(ang); t = Vector((c.x, 0, .98 + p['up'] * H * .6)); cam.location = t + Vector((math.sin(a) * 6, -math.cos(a) * 6, 1.3)); cam.rotation_euler = (t - cam.location).to_track_quat('-Z', 'Y').to_euler()
        sc.render.filepath = f'{OUT}/{j}_{i:04d}.jpg'; bpy.ops.render.render(write_still=True)
if STEP > 1: print('FILM stills', NAME); sys.exit(0)
# Side by side into one film.
v = bpy.data.scenes.new('cut'); bpy.context.window.scene = v; v.render.resolution_x = S * 2; v.render.resolution_y = S; v.render.fps = 24; v.frame_start = 1; v.frame_end = len(frames); v.view_settings.view_transform = 'Standard'
se = v.sequence_editor_create(); col = se.strips if hasattr(se, 'strips') else se.sequences
for j in (0, 1):
    s = col.new_image(f'v{j}', f'{OUT}/{j}_0000.jpg', j + 1, 1, fit_method='ORIGINAL')
    for i in range(1, len(frames)): s.elements.append(f'{j}_{i:04d}.jpg')
    s.transform.offset_x = (j - .5) * S; s.blend_type = 'ALPHA_OVER'
im = v.render.image_settings
if hasattr(im, 'media_type'): im.media_type = 'VIDEO'
im.file_format = 'FFMPEG'; ff = v.render.ffmpeg; ff.format = 'MPEG4'; ff.codec = 'H264'; ff.constant_rate_factor = 'HIGH'
v.render.filepath = f'{W}/{os.environ.get('HERO', 'Flint').lower()}_{NAME}.mp4'; v.render.use_sequencer = True; bpy.ops.render.render(animation=True, scene='cut'); print('FILM', NAME, len(frames), [q for q in os.listdir(W) if q.endswith('.mp4')])
