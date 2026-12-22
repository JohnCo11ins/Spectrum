"""
Celeste, step 3: the hands and sleeves seen in first person, as one skinned mesh on her own skeleton.

  blender -b work/celeste_built.blend --python-exit-code 1 --python arms.py      (after build.py)

- only her hands and forearms, with every finger still on its bones, so they close on the weapon
- the sleeves run on past the elbow (STRETCH), so their cut ends stay off the screen
- a speck at each corner of her body's box keeps the mesh the same size as the body it stands in for
- it wears the body's own maps, so it is written without any
"""
import bpy, bmesh, os
from mathutils import Vector
W = f'{os.path.dirname(os.path.abspath(__file__))}/work'; STRETCH = 1.7
arm, o = bpy.data.objects['Armature'], bpy.data.objects['Mesh_0']; me = o.data
for q in [q for q in bpy.data.objects if q not in (arm, o)]: bpy.data.objects.remove(q)
P = [v.co.copy() for v in me.vertices]; lo, hi = Vector(map(min, zip(*P))), Vector(map(max, zip(*P)))
name = {g.index: g.name for g in o.vertex_groups}; wrist = abs(arm.data.bones['RightHand'].head_local.x); hand = lambda n: 'Hand' in n; fore = {s: o.vertex_groups[s + 'ForeArm'].index for s in ('Left', 'Right')}
keep = {v.index for v in me.vertices if sum(g.weight for g in v.groups if hand(name[g.group]) or name[g.group].endswith('ForeArm')) > .5}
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
for c, d in ((lo, 1), (hi, -1)):
    vs = [bm.verts.new(c + Vector(k) * d) for k in ((0, 0, 0), (1e-4, 0, 0), (0, 1e-4, 1e-4))]
    for v in vs: v[dl][fore['Left']] = 1
    bm.faces.new(vs)
bm.to_mesh(me); bm.free()
Q = [v.co for v in me.vertices]; assert (Vector(map(min, zip(*Q))) - lo).length < 1e-5 and (Vector(map(max, zip(*Q))) - hi).length < 1e-5
print('ARMS triangles', sum(len(p.vertices) - 2 for p in me.polygons))
bpy.ops.wm.save_as_mainfile(filepath=f'{W}/celeste_arms.blend', copy=True)
me.materials.clear(); o.name = me.name = 'Arms_Celeste'
bpy.ops.export_scene.gltf(filepath=f'{W}/celeste_arms.glb', export_format='GLB', export_animations=False); print('ARMS wrote', os.path.getsize(f'{W}/celeste_arms.glb'))
