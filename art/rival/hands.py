"""
The hands and sleeves Violet and Flint see in first person, as one skinned mesh on their own skeleton.

  blender -b <hero>_built.blend --python-exit-code 1 --python hands.py -- <Violet|Flint> <out.blend> <out.glb>

- cut from the finished body with its texture layout, so the game paints them with the body's own picture and
  they follow every colourway; no pictures of their own to load
- rounded off, because they fill the screen, and the sleeves run on past the elbow so the cut ends stay out of view
- a speck at two corners of the body's box keeps the mesh the size of the body it stands in for
"""
import bpy, bmesh, sys
from mathutils import Vector
HERO, BLEND, GLB = sys.argv[sys.argv.index('--') + 1:]; STRETCH, TRIS = 1.7, 12000
arm = bpy.data.objects['Armature']; o = max((q for q in bpy.data.objects if q.type == 'MESH' and q.vertex_groups), key=lambda q: len(q.data.vertices))
for q in [q for q in bpy.data.objects if q not in (arm, o)]: bpy.data.objects.remove(q)
me = o.data; P = [v.co.copy() for v in me.vertices]; lo, hi = Vector(map(min, zip(*P))), Vector(map(max, zip(*P)))
name = {g.index: g.name for g in o.vertex_groups}; wrist = {s: abs(arm.data.bones[s + 'Hand'].head_local.x) for s in ('Left', 'Right')}; elbow = {s: abs(arm.data.bones[s + 'ForeArm'].head_local.x) for s in ('Left', 'Right')}
fore = {s: o.vertex_groups[s + 'ForeArm'].index for s in ('Left', 'Right')}; hand = lambda n: 'Hand' in n
keep = {v.index for v in me.vertices if sum(g.weight for g in v.groups if hand(name[g.group]) or name[g.group].endswith('ForeArm')) > .5}
bm = bmesh.new(); bm.from_mesh(me); dl = bm.verts.layers.deform.verify(); bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.index not in keep], context='VERTS')
for v in bm.verts:
    side = 'Left' if v.co.x > 0 else 'Right'; t = wrist[side] - abs(v.co.x); f = fore[side]
    if t > 0: v.co.x = (1 if v.co.x > 0 else -1) * (wrist[side] - t * STRETCH)
    if t > .03: v[dl].clear(); v[dl][f] = 1
    else:
        for g in [g for g in v[dl].keys() if not hand(name[g]) and g != f]: del v[dl][g]
        s = sum(v[dl].values())
        for g in v[dl].keys(): v[dl][g] /= s
bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=2e-5); bm.to_mesh(me); bm.free()
if 'custom_normal' in me.attributes: me.attributes.remove(me.attributes['custom_normal'])
me.shade_smooth(); n0 = len(me.polygons); o.modifiers.clear(); bpy.context.view_layer.objects.active = o; o.select_set(True)
def do(kind, **k):
    d = o.modifiers.new('m', kind)
    for a, b in k.items(): setattr(d, a, b)
    bpy.ops.object.modifier_apply(modifier='m')
do('SUBSURF', levels=2 if n0 * 16 < 90000 else 1); do('TRIANGULATE')
if len(o.data.polygons) > TRIS: do('DECIMATE', ratio=TRIS / len(o.data.polygons), use_collapse_triangulate=True)
bpy.ops.object.vertex_group_limit_total(group_select_mode='ALL', limit=4); bpy.ops.object.vertex_group_normalize_all(group_select_mode='ALL', lock_active=False)
me = o.data; me.shade_smooth(); bm = bmesh.new(); bm.from_mesh(me); dl = bm.verts.layers.deform.verify(); far = 0
for v in bm.verts:
    q = Vector(min(max(v.co[i], lo[i]), hi[i]) for i in range(3)); far = max(far, (q - v.co).length); v.co = q
assert far < .01, far
for c, d in ((lo, 1), (hi, -1)):
    vs = [bm.verts.new(c + Vector(k) * d) for k in ((0, 0, 0), (1e-4, 0, 0), (0, 1e-4, 1e-4))]
    for v in vs: v[dl][fore['Left']] = 1
    bm.faces.new(vs)
bm.to_mesh(me); bm.free(); Q = [v.co for v in me.vertices]; assert (Vector(map(min, zip(*Q))) - lo).length < 1e-5 and (Vector(map(max, zip(*Q))) - hi).length < 1e-5
o.modifiers.new('Armature', 'ARMATURE').object = arm; o.name = me.name = 'Arms_' + HERO
print('HANDS', HERO, n0, '->', len(me.polygons), 'over the box', round(far, 4), 'box', [round(x, 4) for x in hi - lo], 'elbow', elbow)
bpy.ops.wm.save_as_mainfile(filepath=BLEND, copy=True)
# the game paints them with the body's picture, so the file carries none
m = bpy.data.materials.new(HERO + 'Hands'); me.materials.clear(); me.materials.append(m)
bpy.ops.export_scene.gltf(filepath=GLB, export_format='GLB', export_animations=False)
