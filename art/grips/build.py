"""
The closed hands the three animals see in first person (launch audit, last art): Eggbert's wing with curled feather fingers,
Hamhock's trotter, Big Moo's hoof hand, each with a sleeve of its own arm running out of view.

  blender -b --python art/grips/build.py -- <chicken|pig|cow>
    -> work/grip_<animal>_<Right|Left>.glb to look at, work/grip_<animal>.glb both, turned, to upload

Modelled round the weapon, not the skeleton: the origin is the point being held, +Z the barrel, +Y up, +X the holder's left,
1 unit = one hand. The game sets them straight on the weapon's grip and fore-end, so they always meet it.
Laid out on the hero's own body picture (each spot takes the matching spot of the body's arm), so they need no picture of
their own and follow every colourway.
"""
import bpy, bmesh, os, sys, math, numpy as np
from mathutils import Vector, Matrix
from mathutils.bvhtree import BVHTree
WHO = sys.argv[sys.argv.index('--') + 1]; HERE = os.path.dirname(os.path.abspath(__file__)); OUT = HERE + '/work'; os.makedirs(OUT, exist_ok=True)
V = Vector; TRIS = 6000 if WHO == 'chicken' else 4400

# ---- the body's arm, to take the paint from
bpy.ops.wm.read_factory_settings(use_empty=True); bpy.ops.import_scene.gltf(filepath=f'{HERE}/../roblox/fixed/hero_{WHO}.glb')
arm = next(o for o in bpy.data.objects if o.type == 'ARMATURE'); body = max((o for o in bpy.data.objects if o.type == 'MESH'), key=lambda o: len(o.data.polygons)); me = body.data
name = {g.index: g.name for g in body.vertex_groups}; W, EL = arm.data.bones['LeftHand'].head_local.copy(), arm.data.bones['LeftForeArm'].head_local.copy()
k = max(v.co.length for v in me.vertices) / max(1e-6, max((V(b.head_local)).length for b in arm.data.bones)); s = .01 if W.x > 5 and max(v.co.x for v in me.vertices) < 5 else 1; W *= s; EL *= s
part = {}
for v in me.vertices:
    h = sum(g.weight for g in v.groups if name[g.group] == 'LeftHand'); f = sum(g.weight for g in v.groups if name[g.group] == 'LeftForeArm')
    if h + f > .5: part[v.index] = 1
uvl = me.uv_layers.active.data; tris = []; me.calc_loop_triangles()
for t in me.loop_triangles:
    if all(i in part for i in t.vertices): tris.append(([V(me.vertices[i].co) for i in t.vertices], [V(uvl[l].uv) for l in t.loops]))
# pieces of the layout: triangles that share an edge of the picture
key = lambda p: (round(p.x, 5), round(p.y, 5)); edges = {}; up = list(range(len(tris)))
def root(i):
    while up[i] != i: up[i] = up[up[i]]; i = up[i]
    return i
for i, (_, u) in enumerate(tris):
    for a in range(3): edges.setdefault(tuple(sorted((key(u[a]), key(u[(a + 1) % 3])))), []).append(i)
for g in edges.values():
    for j in g[1:]: up[root(j)] = root(g[0])
isle = [root(i) for i in range(len(tris))]
def tree(ids): vs = [p for i in ids for p in tris[i][0]]; return BVHTree.FromPolygons(vs, [(3 * n, 3 * n + 1, 3 * n + 2) for n in range(len(ids))]), ids
ALL = tree(list(range(len(tris)))); size = {i: isle.count(i) for i in set(isle)}; 
im = next(n.image for m in me.materials for n in m.node_tree.nodes if n.type == 'TEX_IMAGE' and n.outputs['Color'].links and any(l.to_node.type == 'BSDF_PRINCIPLED' and l.to_socket.name == 'Base Color' for l in n.outputs['Color'].links)); IW, IH = im.size; IP = np.empty(IW * IH * 4, np.float32); im.pixels.foreach_get(IP); IP = IP.reshape(IH, IW, 4)
def paint(u): return IP[int(u.y * IH) % IH, int(u.x * IW) % IW, :3]
def right(u):
    r, g, b = paint(u); hi, lo = max(r, g, b), min(r, g, b)
    return {'chicken': lo > .62 and hi - lo < .16, 'pig': r > .55 and r - g > .12 and abs(g - b) < .16, 'cow': (hi - lo < .10 and (lo > .72 or hi < .3)) or (r > .6 and .12 < r - g and abs(g - b) < .15)}[WHO]
ISLE = {i: tree([j for j in range(len(tris)) if isle[j] == i]) for i in size}; print('ISLES', size)
def uv_at(i, p):
    (a, b, c), u = tris[i]; n = (b - a).cross(c - a); d = n.dot(n) or 1; w1 = (p - a).cross(c - a).dot(n) / d; w2 = (b - a).cross(p - a).dot(n) / d; w1, w2 = min(max(w1, 0), 1), min(max(w2, 0), 1); return u[0] * (1 - w1 - w2) + u[1] * w1 + u[2] * w2
Q = [p for t in tris for p in t[0]]; tip = max(p.x for p in Q); inn = min(p.x for p in Q)
def slab(x): r = [p for p in Q if abs(p.x - x) < .035 * (1 if s == .01 else 100)]; return r or Q
def spot(zone, a, b, over):
    """A point on the body's arm: hand (a 0 wrist..1 tip, b -1..1 across, over 1 back of the hand, -1 palm) or arm (a along, b the angle)."""
    if zone == 'hand':
        x = W.x + (tip - W.x) * (.10 + .84 * a); r = slab(x); y0, y1 = min(p.y for p in r), max(p.y for p in r); z = sum(p.z for p in r) / len(r); y = (y0 + y1) / 2 + b * (y1 - y0) * .36; return V((x, y, z + over * (tip - inn) * .5))
    q = a % 2; q = 2 - q if q > 1 else q; x = W.x + (inn - W.x) * (.24 + .56 * q); r = slab(x); c = sum(r, V()) / len(r); return c + V((0, math.sin(b), math.cos(b))) * (tip - inn) * .5
def pick(zone, a, b, over):
    p = spot(zone, a, b, over); r = slab(p.x); c = sum(r, V()) / len(r); d = V((0, 0, -over)) if zone == 'hand' else (V((p.x, c.y, c.z)) - p).normalized(); h = ALL[0].ray_cast(p, d)
    if h[0] is None: h = ALL[0].find_nearest(p)
    return h[0], h[2]

# ---- the hand, as rounded links: (from, to, radii, squash) with what each is
class Link:
    def __init__(o, a, b, ra, rb, flat=1.0, side=None, zone='hand', a0=0., a1=1., lane=0., out=None): o.a, o.b, o.ra, o.rb, o.flat, o.side, o.zone, o.a0, o.a1, o.lane, o.out = V(a), V(b), ra, rb, flat, side, zone, a0, a1, lane, out
    def near(o, p): d = o.b - o.a; t = min(max((p - o.a).dot(d) / max(d.dot(d), 1e-9), 0), 1); c = o.a + d * t; return (p - c).length / (o.ra + (o.rb - o.ra) * t), t, c
def finger(path, radii, lane, flat, side, a0=.25): L = len(path) - 1; return [Link(path[i], path[i + 1], radii[i], radii[i + 1], flat, side, 'hand', a0 + (1 - a0) * i / L, a0 + (1 - a0) * (i + 1) / L, lane, True) for i in range(L)]
STYLE = {
    # fingers: heights up the grip, how fat, how flat (1 round), reach round the grip, tip share; arm radii near and far
    'chicken': dict(ys=(.27, .02, -.23, -.42), r=.176, flat=.80, taper=.55, reach=1.0, arm=(.30, .52), palm=1.22, thumb=.155),
    'pig': dict(ys=(.19, -.20), r=.262, flat=.92, taper=.64, reach=.90, arm=(.36, .56), palm=1.25, thumb=.20),
    'cow': dict(ys=(.27, -.02, -.31), r=.198, flat=.96, taper=.84, reach=.96, arm=(.37, .60), palm=1.25, thumb=.185),
}[WHO]
def links(side):
    S = STYLE; L = []; g = .20 if side == 'Right' else .30; n = len(S['ys'])  # the bar held: a grip, or a fatter fore-end
    for i, y in enumerate(S['ys']):
        r = S['r'] * (1 - .10 * i / n) ; R = g + r * S['flat'] * .92; short = 1 - .07 * i; e = S['reach'] * short
        ang = [205, 160, 108, 108 - 62 * e, 108 - 112 * e] if side == 'Right' else [212, 170, 128, 128 - 42 * e, 128 - 74 * e]  # degrees round the bar: 180 the holder's right, 90 the front
        path = [(R * math.cos(math.radians(q)), y + .02 * j, R * math.sin(math.radians(q))) for j, q in enumerate(ang)]; f = [.98, 1.04, 1.0, .92, S['taper']]
        L += finger(path, [r * q for q in f], (i + .5) / n * 2 - 1, S['flat'], (0, 1, 0))
    p = S['palm']; R = g + .16
    L += [Link((-R * .72, .24, -R * .55), (-R * .72, -.30, -R * .55), .22 * p, .21 * p, zone='hand', a0=.12, a1=.12), Link((-R * .2, .20, -R * .98), (-R * .25, -.26, -R * .98), .20 * p, .22 * p, zone='hand', a0=.06, a1=.06)]
    t = S['thumb']; L += finger([(-.02, .30, -R * 1.02), (R * .80, .40, -R * .55), (R * .98, .42, -.02), (R * .92, .40, .22)], [t * 1.15, t * 1.08, t, t * S['taper'] * 1.1], -1, 1, None, .2)
    return L
def build(side):
    # fingers and palm in the hand's own frame, then set on the weapon; the sleeve is laid straight in the weapon's frame
    if side == 'Right': F = Matrix.Rotation(math.radians(-9), 4, 'X')
    else: F = Matrix(((0, 0, -1, 0), (1, 0, 0, 0), (0, 1, 0, 0), (0, 0, 0, 1))) # palm under, fingers up its right side, thumb up the left
    L = links(side)
    for l in L: l.a, l.b = (F @ l.a.to_4d()).to_3d(), (F @ l.b.to_4d()).to_3d(); l.side = (F.to_3x3() @ V(l.side)) if l.side else None
    S = STYLE; wr = (F @ V((-.10, -.05, -.46 if side == 'Right' else -.52)).to_4d()).to_3d(); d = V((-.30, -.50, -.82)).normalized() if side == 'Right' else V((.42, -.60, -.70)).normalized(); r0, r1 = S['arm']; far = wr + d * 3.6; N = 8
    heel = (F @ V((-.16, -.02, -.24 if side == 'Right' else -.30)).to_4d()).to_3d(); L.append(Link(heel, wr + d * .06, r0 * .96, r0, zone='hand', a0=.08, a1=.0))
    arm_ = [Link(wr + d * (.10 + 3.5 * i / N), wr + d * (.10 + 3.5 * (i + 1) / N), r0 + (r1 - r0) * (i / N) ** .8, r0 + (r1 - r0) * ((i + 1) / N) ** .8, zone='arm', a0=i / N * 2.4, a1=(i + 1) / N * 2.4) for i in range(N)]; L += arm_
    bm = bmesh.new()
    def ball(c, r, axes=None):
        m = Matrix.Translation(c) @ ((axes @ Matrix.Diagonal((r[0], r[1], r[2], 1))) if axes else Matrix.Diagonal((r, r, r, 1))); bmesh.ops.create_icosphere(bm, subdivisions=3, radius=1, matrix=m)
    for l in L:
        for t in np.linspace(0, 1, max(3, int((l.b - l.a).length / .05) + 1)):
            c = l.a.lerp(l.b, t); r = l.ra + (l.rb - l.ra) * t
            if l.side and l.flat < 1: y = l.side; x = (l.b - l.a).normalized(); z = x.cross(y).normalized(); ball(c, (r, r, r * l.flat), Matrix((x, y, z)).transposed().to_4x4())
            else: ball(c, r)
    ax, cr = d, None
    if WHO == 'chicken':  # rows of soft feathers down the wing, tips toward the hand's back
        u = d.orthogonal().normalized(); w = d.cross(u); rng = np.random.default_rng(4)
        for i in range(9):
            t = .30 + i * .36; r = r0 + (r1 - r0) * min(t / 3.5, 1) ** .8; m = 9 + (i // 3)
            for j in range(m):
                a = (j + .5 * (i % 2)) / m * math.tau; o = u * math.cos(a) + w * math.sin(a); q = (d - o * .20).normalized(); ln = .36 * (1 + .18 * rng.random())
                ball(wr + d * t + o * r * .97, (ln, .5 * math.tau * r / m * 1.12, .085), Matrix((q, d.cross(o).normalized(), q.cross(d.cross(o).normalized()))).transposed().to_4x4())
    if WHO != 'chicken':  # the rolled edge where the hoof begins
        u = d.orthogonal().normalized(); w = d.cross(u)
        for j in range(40): a = j / 40 * math.tau; ball(wr + d * .10 + (u * math.cos(a) + w * math.sin(a)) * r0 * .94, .075)
    m = bpy.data.meshes.new('g'); bm.to_mesh(m); bm.free(); o = bpy.data.objects.new(f'Grip_{WHO.capitalize()}_{side}', m); bpy.context.scene.collection.objects.link(o); bpy.context.view_layer.objects.active = o
    for q in bpy.data.objects: q.select_set(q == o)
    def do(kind, **k):
        z = o.modifiers.new('m', kind)
        for a, b in k.items(): setattr(z, a, b)
        bpy.ops.object.modifier_apply(modifier='m')
    do('REMESH', mode='VOXEL', voxel_size=.024); do('SMOOTH', factor=.5, iterations=3 if WHO == 'chicken' else 4); do('TRIANGULATE'); do('DECIMATE', ratio=TRIS / len(o.data.polygons), use_collapse_triangulate=True)
    m = o.data; m.shade_smooth()
    # paint: every corner finds its place on the hero's own arm
    u = d.orthogonal().normalized(); w = d.cross(u); mid = V((0, 0, 0)); uv = m.uv_layers.new(name='UVMap'); info = []; bad = []; good = {'hand': [], 'arm': []}
    for v in m.vertices:
        l = min(L, key=lambda q: q.near(v.co)[0]); _, t, c = l.near(v.co); a = l.a0 + (l.a1 - l.a0) * t
        if l.zone == 'arm': e = v.co - wr; info.append(('arm', a, math.atan2(e.dot(u), e.dot(w)), 1)); continue
        o_ = (c - mid) - F.to_3x3().col[1] * (c - mid).dot(F.to_3x3().col[1]); n = v.co - c; over = n.dot(o_.normalized()) if o_.length > 1e-4 else 1; lane = l.lane + (n.dot(l.side) / max(l.ra, .01) * .28 if l.side else 0); info.append(('hand', a, max(-1, min(1, lane)), over / max(l.ra, .01)))
    for p in m.polygons:
        z = [info[i] for i in p.vertices]; hands = sum(q[0] == 'hand' for q in z); zone = 'hand' if hands >= 2 else 'arm'; own = [q for q in z if q[0] == zone]; av = [sum(q[j] for q in own) / len(own) for j in (1, 2, 3)]
        if zone == 'arm': bs = [q[2] for q in own]; av[1] = math.atan2(sum(math.sin(b) for b in bs), sum(math.cos(b) for b in bs))
        ov = 1 if av[2] > (-.35 if WHO != 'cow' else -.62) else -1; hit, i = pick(zone, av[0], av[1], ov); tr, ids = ISLE[isle[ALL[1][i]]]; base = uv_at(ALL[1][i], hit)
        if not right(base): bad.append(p.index); continue
        good[zone].append((p.center.copy(), base.copy()))
        for l in p.loop_indices:
            q = info[m.loops[l].vertex_index]; h = pick(zone, q[1], q[2], ov)[0] if q[0] == zone else hit; c, _, j, _ = tr.find_nearest(h); t = uv_at(ids[j], c); uv.data[l].uv = t if (t - base).length < .06 and right(t) and right((t + base) / 2) or WHO == 'cow' and (t - base).length < .05 else base
    for i in bad:  # take the nearest spot that is right
        p = m.polygons[i]; z = 'hand' if sum(info[v][0] == 'hand' for v in p.vertices) >= 2 else 'arm'; b = min(good[z], key=lambda g: (g[0] - p.center).length)[1]
        for l in p.loop_indices: uv.data[l].uv = b
    print('GRIP', side, 'mended', len(bad), len(m.polygons), 'box', [round(x, 3) for x in o.dimensions], 'middle', [round(sum(b[i] for b in o.bound_box) / 8, 4) for i in range(3)]); return o
hands = [build(s_) for s_ in ('Right', 'Left')]
mat = me.materials[0]; nt = mat.node_tree; bs = next(q for q in nt.nodes if q.type == 'BSDF_PRINCIPLED')
for l in list(bs.inputs['Alpha'].links): nt.links.remove(l)
# weapon space (Y up) to Blender (Z up), as the glb writer turns it back
for o in hands: o.data.materials.append(mat); o.data.transform(Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1))))
def out(objs, path):
    for q in bpy.data.objects: q.select_set(q in objs)
    bpy.context.view_layer.objects.active = objs[0]; bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_animations=False)
for o, s_ in zip(hands, ('Right', 'Left')): out([o], f'{OUT}/grip_{WHO}_{s_}.glb')
plain = bpy.data.materials.new('grip')
for o in hands: o.data.materials.clear(); o.data.materials.append(plain); o.data.transform(Matrix.Rotation(math.pi, 4, 'Z'))
out(hands, f'{OUT}/grip_{WHO}.glb')
