"""
Celeste, step 1b: repairs to the full mesh and its paint, before build.py and arms.py.

  blender -b work/celeste_t.blend --python-exit-code 1 --python touchup.py      (after prep.py)

- the skirt's white outside and blue lining lie a millimetre apart, so any slimming pushed one through
  the other: they are eased apart. Her left leg, full of holes, becomes the right one mirrored
- specks of one cloth's colour on the other take the colour round them
- the gold on her gloves and the crystals at her wrists and elbows, which came out as scribbles, are painted afresh
"""
import numpy as np, bmesh
from collections import defaultdict
from mathutils import Vector
from mathutils.bvhtree import BVHTree
K = 1.9 / 1.7
unit = lambda a: a / np.maximum(np.linalg.norm(a, axis=-1, keepdims=True), 1e-9)


def kind(c):
    """0 white, 1 blue, 2 gold (and skin), 3 dark."""
    r, g, b = c[..., 0], c[..., 1], c[..., 2]
    return np.where(np.maximum(np.maximum(r, g), b) < .34, 3, np.where(b > r + .13, 1, np.where(r - b > .13, 2, 0)))


class Mesh:
    def __init__(s, o):
        me = s.me = o.data; n = len(me.vertices); s.co = np.zeros(n * 3); me.vertices.foreach_get('co', s.co); s.co = s.co.reshape(-1, 3)
        s.tri = np.array([p.vertices[:] for p in me.polygons]); s.uv = np.array([[me.uv_layers.active.data[l].uv[:] for l in p.loop_indices] for p in me.polygons])
        s.fn = unit(np.cross(s.co[s.tri[:, 1]] - s.co[s.tri[:, 0]], s.co[s.tri[:, 2]] - s.co[s.tri[:, 0]])); s.c = s.co[s.tri].mean(1)
        gn = {g.index: g.name for g in o.vertex_groups}; s.w = defaultdict(lambda: np.zeros(n))
        for v in me.vertices:
            for g in v.groups: s.w[gn[g.group]][v.index] = g.weight
        s.coat = sum(s.w[k] for k in list(s.w) if k.startswith('Coat'))
        _, s.weld = np.unique(np.round(s.co / 2e-5).astype(np.int64), axis=0, return_inverse=True); s.weld = s.weld.ravel()

    def raster(s, faces, size, grow=1.2):
        """Every texel of these faces: row, column, place, face."""
        Y, X, P, F, I = [], [], [], [], []
        for f in faces:
            t = s.uv[f] * size - .5; a, b, c = t; d = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
            if abs(d) < 1e-6: continue
            x0, y0 = np.maximum(np.floor(t.min(0) - 1), 0).astype(int); x1, y1 = np.minimum(np.ceil(t.max(0) + 1), size - 1).astype(int); gx, gy = np.meshgrid(np.arange(x0, x1 + 1), np.arange(y0, y1 + 1)); gx, gy = gx.ravel(), gy.ravel()
            v = ((gx - a[0]) * (c[1] - a[1]) - (gy - a[1]) * (c[0] - a[0])) / d; w = ((b[0] - a[0]) * (gy - a[1]) - (b[1] - a[1]) * (gx - a[0])) / d
            e = grow * max(np.linalg.norm(b - a), np.linalg.norm(c - a), np.linalg.norm(c - b)) / abs(d); ok = (v > -e) & (w > -e) & (1 - v - w > -e); B = np.clip(np.stack([1 - v - w, v, w], 1)[ok], 0, 1); B /= B.sum(1, keepdims=True)
            Y.append(gy[ok]); X.append(gx[ok]); P.append(B @ s.co[s.tri[f]]); F.append(np.full(ok.sum(), f)); I.append((np.minimum(np.minimum(v, w), 1 - v - w) >= -1e-4)[ok])
        o = np.argsort(np.concatenate(I), kind='stable'); return tuple(np.concatenate(a)[o] for a in (Y, X, P, F))  # a face's own texels win over a neighbour's edge


def images(mat):
    out = {}
    for n in mat.node_tree.nodes:
        if n.type == 'TEX_IMAGE': to = n.outputs[0].links[0].to_node.type; out['color' if to == 'BSDF_PRINCIPLED' else 'normal' if to == 'NORMAL_MAP' else 'mr'] = n.image
    return out


sstep = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))


def finery(p, n, c):
    """Paints her gloves and crystals: places (x along the arm, always positive), normals, colours. Gives colour, roughness, metal, and where it painted."""
    k = kind(c); x, y = p[:, 0], p[:, 1]; top = n[:, 2] > .12; c = c.copy(); on = np.zeros(len(x), bool); rough = np.full(len(x), .62); metal = np.zeros(len(x))
    edge = .670 - .36 * np.minimum(abs(y + .0415), .035); glove = (x > edge) | (x > .655) & (k == 3); gold = np.array([.93, .76, .50]); leather = np.array([.215, .150, .145]); lum = np.clip(c.mean(1) / .17, .8, 1.2)
    c[glove] = np.where((k == 3)[:, None], leather * lum[:, None], leather)[glove]; on |= glove
    cuff = (x > .620) & ~glove & ((k == 1) | (k == 3) | (abs(y + .0415) < .024) & top & (k == 0) & (x > .632)) | (x > .435) & (x < .503) & top & ((k == 1) | (k == 3)) & (abs(x - .469) / .0285 + abs(y + .037) / .0235 < 1.9); c[cuff] = gold; on |= cuff
    def lay(col, a, r=.34, m=.6):
        a = a * (top & glove); c[:] = c * (1 - a[:, None]) + np.clip(col, 0, 1) * a[:, None]; hit = a > .5; rough[hit] = r; metal[hit] = m
    def plate(u, v):
        """Gold with a rounded rim and a dark line round it."""
        d = np.hypot(u, v); shine = np.clip(.5 * u + .5 * v, -1, 1); g = gold * (1.02 + .10 * shine - .16 * sstep(.74, .95, d))[:, None] + .07 * (sstep(.64, .72, d) * (1 - sstep(.76, .84, d)))[:, None]
        lay(np.array([[.12, .075, .06]]), 1 - sstep(1.02, 1.09, d), .6, 0); lay(g, 1 - sstep(.93, .98, d))
    u, v = (x - .7065) / .0265, (y + .0415) / .0330; plate(u, v)
    a, b = abs(u) / .80, abs(v) / .80; d = np.sqrt(a) + np.sqrt(b); lit = np.where((u * v > 0) ^ (abs(u) > abs(v)), 1.13, .80)[:, None]; lay(np.array([[.40, .25, .11]]), 1 - sstep(1.03, 1.08, d)); lay(np.array([.95, .74, .42]) * lit, 1 - sstep(.95, .99, d), .28, .7)
    for cx, cy, rx, ry in ((.7465, -.0165, .0105, .0098), (.7505, -.0400, .0108, .0098), (.7500, -.0625, .0108, .0092)): plate((x - cx) / rx, (y - cy) / ry)
    for ax, ay, rx, ry in ((.6445, -.0415, .0180, .0150), (.4690, -.0370, .0285, .0235)):
        # A cut blue crystal with a light star in it.
        u, v = (x - ax) / rx, (y - ay) / ry; d = abs(u) + abs(v); f = np.where(u > 0, np.where(v > 0, .95, .72), np.where(v > 0, 1.18, .84)); col = np.array([.09, .30, .82]) * f[:, None] + .10 * (1 - np.clip(d, 0, 1))[:, None]
        st = sstep(.02, .20, 1 - (np.sqrt(abs(u)) + np.sqrt(abs(v))) / .84)[:, None]; col = col * (1 - st) + np.array([.90, .96, 1.]) * st; r = sstep(.92, .98, d)[:, None]; col = col * (1 - r) + np.array([.42, .27, .12]) * r
        o = sstep(1.03, 1.10, d)[:, None]; col = col * (1 - o) + gold * o; a = (1 - sstep(1.22, 1.42, d)) * top * ~glove * ((d < 1.1) | (kind(c) != 0)); c[:] = c * (1 - a[:, None]) + np.clip(col, 0, 1) * a[:, None]; h = a > .5; on |= h; rough[h] = .3; metal[h] = np.where(d[h] < .95, .1, .6)
    sleeve = (x > .515) & (x < .604) & ((kind(c) != 0) | (np.ptp(c, 1) > .11)); c[sleeve] = np.array([.93, .90, .95]) if not (kind(c) == 0).any() else np.median(c[(kind(c) == 0) & (x > .515) & (x < .604)], 0); on |= sleeve
    return c, rough, metal, on


def newleg(o, bpy):
    """Her left leg had holes where it was cut from the cloth: the right one takes its place, mirrored."""
    me = o.data; gn = {g.index: g.name for g in o.vertex_groups}; leg = ('UpLeg', 'Leg', 'Foot', 'ToeBase'); w = lambda v, s: sum(g.weight for g in v.groups if gn[g.group] in [s + k for k in leg])
    coat = lambda v: any(gn[g.group].startswith('Coat') for g in v.groups); R = {v.index for v in me.vertices if v.co.x < .02 and w(v, 'Right') > .02 and not coat(v)}; L = {v.index for v in me.vertices if w(v, 'Left') > .02 and not coat(v)}
    strap = {v.index for v in me.vertices if w(v, 'Right') > .999 and .66 * K < v.co.z < .86 * K and v.co.x < 0}; seen = set()
    # The strap is a piece of its own; she wears one, on the right.
    link = defaultdict(set); _, weld = np.unique(np.round(np.array([v.co[:] for v in me.vertices]) / 2e-5).astype(np.int64), axis=0, return_inverse=True); weld = weld.ravel(); at = defaultdict(list)
    for i, k in enumerate(weld): at[int(k)].append(i)
    for e in me.edges: a, b = (int(weld[i]) for i in e.vertices); link[a].add(b); link[b].add(a)
    off = set()
    for s in {int(weld[i]) for i in strap}:
        if s in seen: continue
        st, isl = [s], []; seen.add(s)
        while st:
            a = st.pop(); isl.append(a)
            for b in link[a]:
                if b not in seen: seen.add(b); st.append(b)
        vs = [i for a in isl for i in at[a]]; zs = [me.vertices[i].co.z for i in vs]
        if min(zs) > .68 * K and max(zs) < .86 * K: off |= set(vs)
    R -= off; new = o.copy(); new.data = me.copy(); new.modifiers.clear(); new.parent = None; bpy.context.scene.collection.objects.link(new)
    def cut(mesh, drop): bm = bmesh.new(); bm.from_mesh(mesh); bm.verts.ensure_lookup_table(); bmesh.ops.delete(bm, geom=[v for v in bm.verts if drop(v.index)], context='VERTS'); bm.to_mesh(mesh); bm.free()
    cut(me, lambda i: i in L and i not in R); cut(new.data, lambda i: i not in R)
    bm = bmesh.new(); bm.from_mesh(new.data)
    for v in bm.verts: v.co.x = -v.co.x
    bmesh.ops.reverse_faces(bm, faces=bm.faces[:]); bm.to_mesh(new.data); bm.free()
    for g in new.vertex_groups:
        if g.name.startswith('Right'): g.name = 'tmp' + g.name[5:]
    for g in new.vertex_groups:
        if g.name.startswith('Left'): g.name = 'Right' + g.name[4:]
    for g in new.vertex_groups:
        if g.name.startswith('tmp'): g.name = 'Left' + g.name[3:]
    if 'custom_normal' in new.data.attributes: new.data.attributes.remove(new.data.attributes['custom_normal'])
    new.data.shade_smooth(); print('TOUCH leg', len(R), 'for', len(L), 'strap', len(off))
    bpy.ops.object.select_all(action='DESELECT'); new.select_set(True); o.select_set(True); bpy.context.view_layer.objects.active = o; bpy.ops.object.join()


def touch(o, bpy):
    newleg(o, bpy)
    s = Mesh(o); im = images(o.data.materials[0]); A = {k: np.array(i.pixels[:], np.float32).reshape(i.size[1], i.size[0], 4) for k, i in im.items()}; C = A['color']; N = C.shape[0]; Q = A['normal'].shape[0]; M = A['mr'].shape[0]
    # -------- gloves, crystals, sleeves
    y, x, p, f = s.raster(np.nonzero((abs(s.c[:, 0]) > .42) & (s.c[:, 2] > 1.3))[0], N); p[:, 0] = abs(p[:, 0]); c, r, m, on = finery(p, s.fn[f], C[y, x, :3]); y, x = y[on], x[on]
    C[y, x, :3] = c[on]; A['normal'][y * Q // N, x * Q // N, :3] = (.5, .5, 1); A['mr'][y * M // N, x * M // N, 1] = r[on]; A['mr'][y * M // N, x * M // N, 2] = m[on]; print('TOUCH arms', int(on.sum()))
    # -------- skirt: specks and smears
    v3 = lambda m: m[s.tri].all(1); X, Y, Z = s.co.T
    cloth = np.nonzero(v3((s.coat > .02) | (Y > -.03) & (Z > .98) & (Z < 1.16) & (abs(X) < .22) & (X < .11) & (s.w['Hips'] > .6)))[0]; y, x, p, f = s.raster(cloth, N, .6); c = C[y, x, :3]; k = kind(c); lo = p.min(0); H = .012; g = ((p - lo) / H).astype(int); dim = g.max(0) + 1
    dirs = np.array([(1, 0, 0), (-1, 0, 0), (0, 1, 0), (0, -1, 0), (0, 0, 1), (0, 0, -1)]); d = (s.fn[f] @ dirs.T).argmax(1); cell = np.ravel_multi_index((d, *g.T), (6, *dim)); size = 6 * int(np.prod(dim))
    def around(v):
        a = np.bincount(cell, v, size).reshape(6, *dim)
        for ax in (1, 2, 3): b = a.copy(); q = np.moveaxis(b, ax, 0); r = np.moveaxis(a, ax, 0); q[1:] += r[:-1]; q[:-1] += r[1:]; a = b
        return a.ravel()[cell]
    n = around(np.ones(len(cell))); W, B, G = around(k == 0), around(k == 1), around(k == 2); mean = lambda i, t: np.stack([around(c[:, j] * (k == i)) for j in range(3)], 1) / np.maximum(t, 1)[:, None]; mw, mb = mean(0, W), mean(1, B)
    toW = (k != 0) & (W > .72 * n) & ((k != 2) | (G < .09 * n)); toB = (k != 1) & (B > .72 * n) & ((k != 2) | (G < .09 * n)); C[y[toW], x[toW], :3] = mw[toW]; C[y[toB], x[toB], :3] = mb[toB]
    calm = (k == 0) & (W > .6 * n); C[y[calm], x[calm], :3] = c[calm] * .35 + mw[calm] * .65; print('TOUCH skirt specks', int(toW.sum()), int(toB.sum()))
    white = np.median(c[k == 0], 0); c = C[y, x, :3]; k = kind(c); fn = s.fn[f]; blot = (k == 1) & (p[:, 0] < -.05) & (p[:, 0] > -.15) & (p[:, 1] > -.03) & (p[:, 2] > 1.07) & (p[:, 2] < 1.145 - .25 * np.maximum(0, -p[:, 0] - .08)) & (fn[:, 1] > 0)
    side = (k != 2) & (p[:, 0] > .13) & (fn[:, 0] > .3) & (p[:, 2] > .74) & (p[:, 2] < 1.02); C[y[blot | side], x[blot | side], :3] = white; inner = (k != 1) & (abs(p[:, 0]) < .10) & (p[:, 1] > .02) & (fn[:, 1] < -.2) & (p[:, 2] > .66) & (p[:, 2] < 1.02); C[y[inner], x[inner], :3] = np.median(c[k == 1], 0); print('TOUCH blotches', int(blot.sum()), int(side.sum()), int(inner.sum()))
    # -------- cloth colours left on her thighs
    fs = np.nonzero(v3((s.w['LeftUpLeg'] + s.w['LeftLeg'] + s.w['RightUpLeg'] + s.w['RightLeg'] > .5) & (s.coat < .02)) & (s.c[:, 2] > .66) & (s.c[:, 2] < 1.02))[0]; y, x, p, f = s.raster(fs, N); c = C[y, x, :3]; k = kind(c); b = ((p[:, 2] - .66) / .03).astype(int).clip(0, 12); skin = (k == 2) & (c[:, 0] > .75) & (c[:, 2] > .42)
    tone = np.array([np.median(c[skin & (b == i)], 0) if (skin & (b == i)).sum() > 200 else [np.nan] * 3 for i in range(13)]); ok = np.nonzero(~np.isnan(tone[:, 0]))[0]; z = (p[:, 2] - .66) / .03 - .5; bad = (k < 2) & ((p[:, 2] < .825) | (p[:, 2] > .915)); C[y[bad], x[bad], :3] = np.stack([np.interp(z[bad], ok, tone[ok, j]) for j in range(3)], 1); print('TOUCH thighs', int(bad.sum()))
    area = np.linalg.norm(np.cross(s.co[s.tri[:, 1]] - s.co[s.tri[:, 0]], s.co[s.tri[:, 2]] - s.co[s.tri[:, 0]]), axis=1) / 2
    for k_, i in im.items(): i.pixels.foreach_set(A[k_].ravel()); i.update(); i.pack()
    # -------- the layers eased apart
    vn = np.zeros((s.weld.max() + 1, 3)); np.add.at(vn, s.weld[s.tri].ravel(), np.repeat(s.fn * area[:, None], 3, 0)); vn = unit(vn)[s.weld]; tree = BVHTree.FromPolygons([Vector(q) for q in s.co], [t.tolist() for t in s.tri]); GAP = .0085; push = np.zeros(s.weld.max() + 1)
    for i in np.nonzero(s.coat > .02)[0]:
        h = tree.ray_cast(Vector(s.co[i] - vn[i] * 2e-4), Vector(-vn[i]), GAP)
        if h[0] and h[1].dot(Vector(vn[i])) < -.3: push[s.weld[i]] = max(push[s.weld[i]], (GAP - h[3]) / 2)
    ease = push[s.weld] * np.clip(s.coat * 2, 0, 1); new = s.co + vn * ease[:, None]; o.data.vertices.foreach_set('co', new.ravel().astype(np.float32)); print('TOUCH eased', int((ease > 1e-4).sum()))
    o.data.update()
    # -------- cloth right under other cloth goes: slimmed down, it would poke through
    s = Mesh(o); tree = BVHTree.FromPolygons([Vector(q) for q in s.co], [t.tolist() for t in s.tri]); X, Y, Z = s.co.T
    zone = (Z > .50 * K) & (Z < 1.40 * K) & (abs(X) < .36)
    star = lambda p: p[1] > .08 * K and abs(p[0]) < .115 * K and .52 * K < p[2] < .88 * K
    def covered(at, n):
        for e in (n, unit(n + (0, 0, .5)), unit(n - (0, 0, .5))):
            h = tree.ray_cast(Vector(at + n * 3e-4), Vector(e), .055 if star(at) else .016)
            if h[0] is None or h[1].dot(Vector(n)) < .3: return False
        return True
    fs = np.nonzero(zone[s.tri].all(1))[0]; hid = [i for i in fs if covered(s.c[i], s.fn[i]) and all(covered(s.co[j] * .8 + s.c[i] * .2, s.fn[i]) for j in s.tri[i])]
    bm = bmesh.new(); bm.from_mesh(o.data); bm.faces.ensure_lookup_table(); bmesh.ops.delete(bm, geom=[bm.faces[i] for i in hid], context='FACES'); bm.to_mesh(o.data); bm.free(); o.data.update(); print('TOUCH hidden cloth', len(hid), 'of', len(fs))


if __name__ == '__main__':
    import bpy, os
    W = f'{os.path.dirname(os.path.abspath(__file__))}/work'; touch(bpy.data.objects['Celeste'], bpy); bpy.ops.file.pack_all(); bpy.ops.wm.save_as_mainfile(filepath=f'{W}/celeste_touched.blend'); print('TOUCH ok')
