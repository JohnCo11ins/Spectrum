"""
Flint's blink (launch audit, last art): a thin copy of the skin round his eyes, a hair in front of it, wearing the closed lids
painted by art/roblox/blink.py. The game rides it on his Head bone, unseen but for the blink (client/eyes.ts).

  blender -b --python art/rival/face.py      -> work/flint_face.glb (as it is), work/flint_face_upload.glb (turned), and PLACE for characters.ts
"""
import bpy, bmesh, os, sys, math, numpy as np
from mathutils import Matrix, Vector
HERE = os.path.dirname(os.path.abspath(__file__)); W = HERE + '/work'; CX, CZ, SIZE = 0.0, 1.70, 0.30
bpy.ops.wm.read_factory_settings(use_empty=True); bpy.ops.import_scene.gltf(filepath=W + '/flint.glb')
body = max((o for o in bpy.data.objects if o.type == 'MESH'), key=lambda o: len(o.data.polygons)); body.data.calc_loop_triangles(); mw = body.matrix_world; r3 = mw.to_3x3()
co = np.array([mw @ v.co for v in body.data.vertices]); lo, hi = co.min(0), co.max(0); print('BODY', lo, hi)
from mathutils.bvhtree import BVHTree
tree = BVHTree.FromPolygons([Vector(c) for c in co], [tuple(p.vertices) for p in body.data.polygons])
def pix(p): return (p.x - CX + SIZE / 2) / SIZE * 1024, (1 - (p.z - CZ + SIZE / 2) / SIZE) * 1024
def near(p, m): x, y = pix(p); return any(((x - cx) / (92 + m)) ** 2 + ((y - 336) / (46 + m)) ** 2 < 1 for cx in (362, 654))
bm = bmesh.new(); vm = {}; uv = bm.loops.layers.uv.new('UVMap')
for p in body.data.polygons:
    ws = [Vector(co[i]) for i in p.vertices]; c = sum(ws, Vector()) / len(ws); n = (r3 @ p.normal).normalized()
    if n.y > -.12 or not (any(near(w, 6) for w in ws) or near(c, 12)): continue
    hit = tree.ray_cast(Vector((c.x, -2, c.z)), Vector((0, 1, 0)))
    if hit[0] is None or hit[0].y < c.y - .004: continue   # something is in front: his hair
    for i in p.vertices:
        if i not in vm: vm[i] = bm.verts.new(Vector(co[i]) + (r3 @ body.data.vertices[i].normal).normalized() * .0014)
    try: f = bm.faces.new([vm[i] for i in p.vertices]); f.smooth = True
    except ValueError: continue
bmesh.ops.subdivide_edges(bm, edges=bm.edges[:], cuts=1, use_grid_fill=True)
for f in bm.faces:
    for l in f.loops: x, y = pix(l.vert.co); l[uv].uv = (x / 1024, 1 - y / 1024)
q = bpy.data.meshes.new('Face_blink'); bm.to_mesh(q); f = bpy.data.objects.new('Face_blink', q); bpy.context.scene.collection.objects.link(f); print('FACE tris', sum(len(p.vertices) - 2 for p in q.polygons))
fc = np.array([v.co for v in q.vertices]); a, b = fc.min(0), fc.max(0); H = hi[2] - lo[2]; mid = (a + b) / 2 - (lo + hi) / 2; s = b - a
# Roblox: X his right (blender -x when he faces -y), Y up, Z back (blender +y); everything as a share of his height
print('PLACE size (%.5f, %.5f, %.5f) at (%.5f, %.5f, %.5f)' % (s[0] / H, s[2] / H, s[1] / H, -mid[0] / H, mid[2] / H, mid[1] / H), 'BODY share', (hi - lo) / H)
m = bpy.data.materials.new('blink'); m.use_nodes = True; t = m.node_tree; i = t.nodes.new('ShaderNodeTexImage'); i.image = bpy.data.images.load(HERE + '/face/face_blink.png'); bs = t.nodes['Principled BSDF']; bs.inputs['Roughness'].default_value = .6; t.links.new(i.outputs[0], bs.inputs['Base Color']); t.links.new(i.outputs[1], bs.inputs['Alpha']); q.materials.append(m)
for o in bpy.data.objects: o.select_set(o == f)
bpy.context.view_layer.objects.active = f
bpy.ops.export_scene.gltf(filepath=W + '/flint_face.glb', export_format='GLB', use_selection=True)
q.transform(Matrix.Rotation(math.pi, 4, 'Z')); q.update(); bpy.ops.export_scene.gltf(filepath=W + '/flint_face_upload.glb', export_format='GLB', use_selection=True)
