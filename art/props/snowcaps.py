"""
Winter snow for the farm's buildings and machines (launch audit, missing art): a drift draped over
each finished model, cut from the model's own shape, so it sits on the real roof.

  blender -b --python art/props/snowcaps.py -- <model> [...]   ->  out/<model>snow.json

Every spot of a fine grid is dropped onto the model from above; where it lands on something flat
enough to hold snow and high enough not to be walked on, snow lies there: thick in the middle, thin
and rounded at the edges, a little uneven. Same frame as the model, so the game places it the same way.
"""
import sys, os, json, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy, bmesh
from mathutils import Vector, noise
from mathutils.bvhtree import BVHTree
import kit

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'out')
# model: (grid step, thickness, lowest height snow lies at, triangles to end with)
SPEC = {
    'barn0': (0.6, 0.6, 5, 3000), 'barn1': (0.65, 0.65, 5, 3400), 'barn2': (0.7, 0.7, 5, 3800), 'homebarn': (0.75, 0.75, 5, 3800),
    'farmhouse': (0.6, 0.6, 5, 3400), 'silo': (0.4, 0.5, 20, 1600), 'windmill': (0.4, 0.5, 12, 1600), 'coop': (0.45, 0.5, 5, 2400),
    'greenhouse': (0.5, 0.4, 4, 2400), 'beehive': (0.12, 0.22, 1.2, 500), 'arch': (0.18, 0.3, 6, 900),
    'truck': (0.22, 0.28, 2, 1600), 'tractor': (0.22, 0.28, 2.5, 1500), 'combine': (0.3, 0.35, 3, 1900),
}
SKIP = {'grime', 'moss', 'rust', 'leaves', 'leafcard', 'flowers', 'petals'}
FLAT = 0.42  # how much of up a surface must face to hold snow


def bare(p):
    """The greenhouse stays mostly clear glass: snow along its ridge and its gutters, where the frame holds it."""
    k = noise.noise(Vector((p.y * 0.35, p.x * 0.1, 0)))
    return p.z < 9 or 2.3 + 1.6 * k < abs(p.x) < 7.6 - 1.3 * k


def drape(name):
    step, thick, low, tris = SPEC[name]
    data = json.load(open(os.path.join(OUT, f'{name}.json')))
    verts, faces = [], []
    for m, g in data.items():
        if m in SKIP: continue
        P = g['p']; b = len(verts)
        verts += [Vector((P[i], -P[i + 2], P[i + 1])) for i in range(0, len(P), 3)]
        faces += [(b + i, b + i + 1, b + i + 2) for i in range(0, len(P) // 3, 3)]
    if name == 'greenhouse':  # its panes are the game's own glass, which can break: stand-ins for the two roof slopes
        for s in (-1, 1):
            b = len(verts); verts += [Vector((0, -15.2, 14.9)), Vector((0, 15.2, 14.9)), Vector((s * 9.2, 15.2, 9.75)), Vector((s * 9.2, -15.2, 9.75))]
            faces += [(b, b + 1, b + 2), (b, b + 2, b + 3)]
    tree = BVHTree.FromPolygons(verts, faces)
    lo = [min(v[k] for v in verts) - step for k in range(3)]; hi = [max(v[k] for v in verts) + step for k in range(3)]
    nx = int((hi[0] - lo[0]) / step) + 2; ny = int((hi[1] - lo[1]) / step) + 2
    H = {}
    for i in range(nx):
        for j in range(ny):
            at, n, _, _ = tree.ray_cast(Vector((lo[0] + i * step, lo[1] + j * step, hi[2] + 5)), Vector((0, 0, -1)))
            if at and abs(n.z) > FLAT and at.z > low and not (name == 'greenhouse' and bare(at)): H[i, j] = at.z
    # Neighbours at much the same height carry one drift between them.
    jump = step * 1.9 + 0.1
    side = ((1, 0), (-1, 0), (0, 1), (0, -1))
    def next_to(c): return [(c[0] + a, c[1] + b) for a, b in side if (c[0] + a, c[1] + b) in H and abs(H[c[0] + a, c[1] + b] - H[c]) < jump]
    seen = set()
    for c in list(H):
        if c in seen: continue
        seen.add(c); group = [c]
        for q in group:
            for r in next_to(q):
                if r not in seen: seen.add(r); group.append(r)
        if len(group) < 14:
            for q in group: del H[q]
    # Shingle and seam steps are lost under snow.
    for _ in range(2):
        H = {c: (2 * h + sum(max(H[q], h - 0.2) for q in next_to(c))) / (2 + len(next_to(c))) for c, h in H.items()}
    # Steps in from the edge.
    edge = {c: 0 for c in H if len(next_to(c)) < 4}; ring = list(edge)
    for c in ring:
        for q in next_to(c):
            if q not in edge: edge[q] = edge[c] + 1; ring.append(q)
    bm = bmesh.new(); top, low_ = {}, {}
    def vert(c):
        if c not in top:
            x, y = lo[0] + c[0] * step, lo[1] + c[1] * step
            k = min(1, (edge.get(c, 9) * step) / (thick * 2.2))
            wave = 0.82 + 0.36 * noise.noise(Vector((x, y, 3.1)) * (0.16 / max(step, 0.2) * 0.6)) + 0.16 * noise.noise(Vector((x, y, 9.0)) * 0.9)
            t = thick * (0.38 + 0.62 * math.sin(k * math.pi / 2)) * wave
            top[c] = bm.verts.new((x, y, H[c] + t)); low_[c] = bm.verts.new((x, y, H[c] - 0.12))
        return top[c]
    sides = {}
    for (i, j) in H:
        q = [(i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1)]
        if all(c in H for c in q) and max(H[c] for c in q) - min(H[c] for c in q) < jump * 1.5:
            bm.faces.new([vert(c) for c in q])
            for a, b in zip(q, q[1:] + q[:1]): sides[a, b] = 1
    for a, b in sides:
        if (b, a) not in sides: bm.faces.new([top[b], top[a], low_[a], low_[b]])
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
    # Rounded, uneven edges instead of the grid's stair steps.
    rim = [v for v in bm.verts if any(len(e.link_faces) == 1 for e in v.link_edges) or any(abs(f.normal.z) < 0.3 for f in v.link_faces)]
    for _ in range(3): bmesh.ops.smooth_vert(bm, verts=rim, factor=0.5, use_axis_x=True, use_axis_y=True, use_axis_z=False)
    bmesh.ops.triangulate(bm, faces=bm.faces)
    kit.reset(); o = kit._obj(bm, 'snow'); n = len(o.data.polygons)
    if n > tris:
        d = o.modifiers.new('d', 'DECIMATE'); d.ratio = tris / n
        bpy.context.view_layer.objects.active = o; bpy.ops.object.modifier_apply(modifier='d')
    for p in o.data.polygons: p.use_smooth = True
    print('SNOW', name, 'spots', len(H), 'from', n)
    kit.export(f'{name}snow', OUT)
    # The two together, for a look (not uploaded).
    data['snow'] = json.load(open(os.path.join(OUT, f'{name}snow.json')))['snow']
    json.dump(data, open(os.path.join(OUT, f'{name}_look.json'), 'w'))


for n in sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else SPEC: drape(n)
