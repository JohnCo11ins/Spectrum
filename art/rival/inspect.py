"""Import the Tripo FBX, report what's in it, save a .blend and render previews."""
import bpy, sys, math, os
from mathutils import Vector
fbx, out = sys.argv[sys.argv.index('--') + 1:][:2]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.fbx(filepath=fbx)
sc = bpy.context.scene
lo, hi = Vector((1e9,) * 3), Vector((-1e9,) * 3)
for o in sc.objects:
    print('OBJ', o.name, o.type, 'parent', o.parent and o.parent.name, 'scale', tuple(round(s, 4) for s in o.scale), 'rot', tuple(round(r, 3) for r in o.rotation_euler))
    if o.type == 'MESH':
        m = o.data; m.calc_loop_triangles()
        print('  verts', len(m.vertices), 'polys', len(m.polygons), 'tris', len(m.loop_triangles), 'uv', [u.name for u in m.uv_layers], 'groups', len(o.vertex_groups), 'mods', [x.type for x in o.modifiers])
        none = sum(1 for v in m.vertices if not any(g.weight > 1e-4 for g in v.groups))
        print('  unweighted', none, 'max influences', max(sum(1 for g in v.groups if g.weight > 1e-4) for v in m.vertices))
        for c in o.bound_box:
            w = o.matrix_world @ Vector(c)
            lo = Vector(map(min, lo, w)); hi = Vector(map(max, hi, w))
        for mat in m.materials:
            print('  MAT', mat.name)
            for n in (mat.node_tree.nodes if mat.node_tree else []):
                if n.type == 'TEX_IMAGE' and n.image: print('    IMG', n.image.name, tuple(n.image.size), n.image.filepath, [l.to_socket.name for l in n.outputs[0].links])
    if o.type == 'ARMATURE':
        for b in o.data.bones:
            h = o.matrix_world @ b.head_local
            print('  BONE', b.name, '<', b.parent and b.parent.name, tuple(round(x, 3) for x in h))
print('BOUNDS', tuple(round(x, 3) for x in lo), tuple(round(x, 3) for x in hi))
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(out, 'rival_import.blend'))
size = hi - lo; mid = (lo + hi) / 2
w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True
w.node_tree.nodes['Background'].inputs[0].default_value = (.8, .85, .9, 1); w.node_tree.nodes['Background'].inputs[1].default_value = .9
sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN')); sun.data.energy = 2.5; sun.rotation_euler = (.8, .2, .5); sc.collection.objects.link(sun)
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); cam.data.type = 'ORTHO'; sc.collection.objects.link(cam); sc.camera = cam
sc.render.engine = 'CYCLES'; sc.cycles.samples = 16; sc.cycles.use_denoising = False
sc.render.resolution_x = sc.render.resolution_y = 800
H = size.z
for name, ang, at, scale in [('front', 0, mid, max(size) * 1.08), ('back', 180, mid, max(size) * 1.08), ('side', 90, mid, max(size) * 1.08), ('face', 20, Vector((mid.x, mid.y, lo.z + H * .9)), H * .3)]:
    a = math.radians(ang); d = Vector((math.sin(a), -math.cos(a), 0))
    cam.data.ortho_scale = scale; cam.location = at + d * H * 4; cam.data.clip_end = H * 20
    cam.rotation_euler = (math.pi / 2, 0, a)
    sc.render.filepath = os.path.join(out, f'prev_{name}.png'); bpy.ops.render.render(write_still=True)
