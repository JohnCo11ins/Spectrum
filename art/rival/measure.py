"""Numbers the game's per-hero tables need, from the built model (fractions of height, game axes: X right, Y up, Z back)."""
import bpy, random
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
o = (bpy.data.objects.get('Mesh_0') or bpy.data.objects['Violet']); me = o.data; arm = bpy.data.objects['Armature']
P = np.array([v.co for v in me.vertices]); lo, hi = P.min(0), P.max(0); c = (lo + hi) / 2; h = hi[2] - lo[2]
g = lambda p: tuple(round(float(x), 4) for x in (-(p[0] - c[0]) / h, (p[2] - c[2]) / h, (p[1] - c[1]) / h))
B = {b.name: b.head_local for b in arm.data.bones}
print('M size', (hi - lo).round(3), 'centre', c.round(3))
for n in ('Spine', 'neck', 'Head'): print('M bone', n, g(B[n]))
hd = B['Head']; top = max((p for p in P if abs(p[0]) < .05), key=lambda p: p[2]); print('M crown', g(top))
nf = [p for p in P if abs(p[0]) < .13 and hd.z + .02 < p[2] < hd.z + .16]; print('M head width', (max(p[0] for p in nf) - min(p[0] for p in nf)) / h, 'face front', g(min((p for p in P if abs(p[0]) < .02 and hd.z + .04 < p[2] < hd.z + .12), key=lambda p: p[1])))
names = {v.index: v.name for v in o.vertex_groups}
random.seed(4); want = ['Spine', 'Spine01', 'Spine02', 'LeftArm', 'RightArm', 'LeftForeArm', 'RightForeArm', 'LeftUpLeg', 'RightUpLeg', 'LeftLeg', 'RightLeg', 'Head', 'Hips', 'CoatFL', 'CoatFR', 'CoatBL', 'CoatBR']
seen = {}; polys = list(me.polygons); random.shuffle(polys)
tree = BVHTree.FromPolygons([v.co for v in me.vertices], [f.vertices[:] for f in me.polygons])
for f in polys:
    w = {}
    for i in f.vertices:
        for q in me.vertices[i].groups: w[names[q.group]] = w.get(names[q.group], 0) + q.weight
    b = max(w, key=w.get)
    if b not in want or w[b] < 1.7 or seen.get(b, 0) >= 2 or f.area < 2e-5: continue
    if b == 'Head' and f.center.y < -.02: continue  # keep the face clean
    if tree.ray_cast(f.center + f.normal * .004, f.normal, .06)[0]: continue  # outside surfaces only
    if b.startswith('Spine') and f.center.y > .09: continue  # not the jetpack
    seen[b] = seen.get(b, 0) + 1; n = f.normal
    print('S', "    ['%s', %.3f, %.3f, %.3f, %.2f, %.2f, %.2f]," % (b, *g(f.center), -n.x, n.z, n.y))

import json
bones = {b.name: {'p': b.parent.name if b.parent else None, 'at': g(b.head_local)} for b in arm.data.bones}
json.dump(bones, open(__import__('os').environ.get('BONES') or __file__.replace('measure.py', 'work/bones.json'), 'w'))
