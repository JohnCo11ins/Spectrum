"""
Paint from a full mesh onto a slim one with its own texture layout.

Every texel of the slim mesh looks for the nearest point of the full mesh among the surfaces that face
the same way, and that can be seen at all, so the lining of a thin cloth never shows on its outside (Blender's own bake can't tell).
Only where those are clearly too far off does an unseen one count.
"""
import math
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree


def corners(me):
    """Per triangle corner: position, normal, tangent (w = the bitangent's sign), uv."""
    me.calc_tangents(); n = len(me.loops); at = np.zeros(len(me.vertices) * 3, np.float32); me.vertices.foreach_get('co', at); vi = np.zeros(n, int); me.loops.foreach_get('vertex_index', vi)
    def get(k, w): a = np.zeros(n * w, np.float32); me.loops.foreach_get(k, a); return a.reshape(-1, w)
    uv = np.zeros(n * 2, np.float32); me.uv_layers.active.data.foreach_get('uv', uv)
    f = lambda a: a.reshape(-1, 3, a.shape[-1])
    return f(at.reshape(-1, 3)[vi]), f(get('normal', 3)), f(np.hstack([get('tangent', 3), get('bitangent_sign', 1)])), f(uv.reshape(-1, 2))


def sample(a, uv):
    h, w = a.shape[:2]; x = np.clip(uv[:, 0] * w - .5, 0, w - 1.001); y = np.clip(uv[:, 1] * h - .5, 0, h - 1.001); i, j = x.astype(int), y.astype(int); u, v = (x - i)[:, None], (y - j)[:, None]
    return (a[j, i] * (1 - u) + a[j, i + 1] * u) * (1 - v) + (a[j + 1, i] * (1 - u) + a[j + 1, i + 1] * u) * v


unit = lambda a: a / np.maximum(np.linalg.norm(a, axis=-1, keepdims=True), 1e-9)


def unfold(me, n=3000):
    """Layouts by projection lay a star over the cloth it is sewn to, both on the same texels: whatever would cover its own piece becomes a piece of its own."""
    uvd = me.uv_layers.active.data; T = [[l for l in p.loop_indices] for p in me.polygons]; uv = np.array([[uvd[l].uv[:] for l in t] for t in T]); lo = uv.min((0, 1)); size = (uv.max((0, 1)) - lo).max(); g = (uv - lo) / size * n; key = {}
    for f, p in enumerate(me.polygons):
        for i in range(3): a, b = sorted(((p.vertices[j], *np.round(uv[f, j], 5)) for j in (i, (i + 1) % 3))); key.setdefault((a, b), []).append(f)
    near = [[] for _ in T]
    for fs in key.values():
        for a in fs: near[a] += [b for b in fs if b != a]
    def cells(f):
        t = g[f]; a, b, c = t; d = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
        if abs(d) < 1e-9: return []
        x0, y0 = np.floor(t.min(0)).astype(int); x1, y1 = np.ceil(t.max(0)).astype(int); X, Y = np.meshgrid(np.arange(x0, x1 + 1), np.arange(y0, y1 + 1)); v = ((X - a[0]) * (c[1] - a[1]) - (Y - a[1]) * (c[0] - a[0])) / d; w = ((b[0] - a[0]) * (Y - a[1]) - (b[1] - a[1]) * (X - a[0])) / d
        ok = (v > .02) & (w > .02) & (1 - v - w > .02); return list(zip(X[ok].tolist(), Y[ok].tolist()))
    todo = set(range(len(T))); order = sorted(todo, key=lambda f: -me.polygons[f].area); layer = np.zeros(len(T), int); moved = 0
    C = [cells(f) for f in range(len(T))]; k = 0
    for f0 in order:
        if f0 not in todo: continue
        taken = set(); st = [f0]; todo.discard(f0)
        while st:
            f = st.pop(0)
            if sum(c in taken for c in C[f]) > .04 * len(C[f]) + .5: todo.add(f); continue
            taken.update(C[f]); layer[f] = k; near_ = [b for b in near[f] if b in todo]; todo.difference_update(near_); st += near_
        k += 1
    for f, t in enumerate(T):
        for l in t: uvd[l].uv = (uvd[l].uv[0] + 2 * (layer[f] % 90), uvd[l].uv[1] + 2 * (layer[f] // 90))
    print('BUILD layout', k, 'pieces')


def transfer(high, low, maps, W, H, whole, grow=8, near=.003, proud=None):
    """maps: color, mr, normal (arrays, linear or not as they come). Returns the same at W x H on low's layout."""
    P, NO, TA, UV = corners(high); p, no, ta, uv = corners(low)
    face = unit(np.cross(P[:, 1] - P[:, 0], P[:, 2] - P[:, 0]))
    shown = np.zeros(len(P), np.int32); high.attributes['seen'].data.foreach_get('value', shown)
    shy = np.where(whole(P.mean(1)), -1, 3)  # but all of it where the caller says (her head has no inner skin)
    D = unit(np.array([(x, y, z) for x in (-1, 0, 1) for y in (-1, 0, 1) for z in (-1, 0, 1) if x or y or z], float)); trees = []
    for d in D:
        both = []
        for seen in (shown > shy, shown > -1): ok = np.nonzero((face @ d > .25) & seen)[0]; both.append((ok, BVHTree.FromPolygons([Vector(q) for q in P[ok].reshape(-1, 3)], [(3 * i, 3 * i + 1, 3 * i + 2) for i in range(len(ok))])))
        trees.append(both)
    X, Y, F, B = [], [], [], []
    size = np.array([W, H])
    for f in range(len(uv)):
        t = uv[f] * size - .5; a, b, c = t; det = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
        if abs(det) < 1e-6: continue
        x0, y0 = np.maximum(np.floor(t.min(0) - 1), 0).astype(int); x1, y1 = np.minimum(np.ceil(t.max(0) + 1), size - 1).astype(int)
        gx, gy = np.meshgrid(np.arange(x0, x1 + 1), np.arange(y0, y1 + 1)); gx, gy = gx.ravel(), gy.ravel()
        v = ((gx - a[0]) * (c[1] - a[1]) - (gy - a[1]) * (c[0] - a[0])) / det; w = ((b[0] - a[0]) * (gy - a[1]) - (b[1] - a[1]) * (gx - a[0])) / det; u = 1 - v - w
        L = max(np.linalg.norm(b - a), np.linalg.norm(c - a), np.linalg.norm(c - b)); e = .75 * L / abs(det); ok = (u > -e) & (v > -e) & (w > -e)
        X.append(gx[ok]); Y.append(gy[ok]); F.append(np.full(ok.sum(), f)); B.append(np.stack([u, v, w], 1)[ok])
    X, Y, F, B = map(np.concatenate, (X, Y, F, B)); inside = B.min(1) >= -1e-4; o = np.argsort(inside, kind='stable'); X, Y, F, B = X[o], Y[o], F[o], B[o]  # a face's own texels win over a neighbour's edge
    mix = lambda a, f, b: (a[f] * b[:, :, None]).sum(1)
    B = np.clip(B, 0, 1); B /= B.sum(1, keepdims=True); at = mix(p, F, B); n = unit(mix(no, F, B)); pick = (unit(np.cross(p[:, 1] - p[:, 0], p[:, 2] - p[:, 0]))[F] @ D.T).argmax(1)
    up = proud(at, n) if proud else np.zeros(len(F), bool); G = np.zeros(len(F), int); Q = np.zeros((len(F), 3))
    for i in range(len(F)):
        (ok, tr), (ok2, tr2) = trees[pick[i]]; q, _, k, e = tr.find_nearest(at[i])
        if e > near:  # a sliver nobody counted as seen, but clearly the surface meant
            q2, _, k2, e2 = tr2.find_nearest(at[i])
            if e2 < e - near / 2: ok, q, k = ok2, q2, k2
        if up[i]:  # an ornament standing off the cloth: whatever lies outermost
            h = tr2.ray_cast(Vector(at[i] + n[i] * .025), Vector(-n[i]), .05)
            if h[0] is not None: ok, q, k = ok2, h[0], h[2]
        G[i] = ok[k]; Q[i] = q
    A = P[G]; e1, e2, d = A[:, 1] - A[:, 0], A[:, 2] - A[:, 0], Q - A[:, 0]; a11, a12, a22, b1, b2 = ((e1 * e1).sum(1), (e1 * e2).sum(1), (e2 * e2).sum(1), (d * e1).sum(1), (d * e2).sum(1)); de = np.maximum(a11 * a22 - a12 ** 2, 1e-20)
    v, w = (a22 * b1 - a12 * b2) / de, (a11 * b2 - a12 * b1) / de; B2 = np.clip(np.stack([1 - v - w, v, w], 1), 0, 1); B2 /= B2.sum(1, keepdims=True)
    huv = mix(UV, G, B2); got = {k: sample(maps[k], huv) for k in maps}
    hn = unit(mix(NO, G, B2)); ht = mix(TA, G, B2); s = np.sign(TA[G, 0, 3])[:, None]; t = unit(ht[:, :3] - hn * (ht[:, :3] * hn).sum(1, keepdims=True)); m = got['normal'][:, :3] * 2 - 1
    wn = unit(t * m[:, :1] + np.cross(hn, t) * s * m[:, 1:2] + hn * m[:, 2:3])
    lt = mix(ta, F, B); s = np.sign(ta[F, 0, 3])[:, None]; t = unit(lt[:, :3] - n * (lt[:, :3] * n).sum(1, keepdims=True)); b = np.cross(n, t) * s
    local = np.stack([(wn * t).sum(1), (wn * b).sum(1), np.maximum((wn * n).sum(1), .15)], 1); got['normal'][:, :3] = unit(local) * .5 + .5; out = {}
    print('BUILD transfer', len(F), 'texels, furthest', round(float(np.percentile(np.linalg.norm(Q - at, axis=1), 99.5)), 4))
    for k, g in got.items():
        im = np.ones((H, W, 4), np.float32); has = np.zeros((H, W), bool); im[Y, X] = g; has[Y, X] = True
        for _ in range(grow):  # spread each piece's edge into the gaps, so far-off copies don't pick up seams
            tot = np.zeros((H, W, 4), np.float32); c = np.zeros((H, W, 1), np.float32)
            for ax, sh in ((0, 1), (0, -1), (1, 1), (1, -1)): r = np.roll(has, sh, ax)[..., None]; tot += np.roll(im, sh, ax) * r; c += r
            new = ~has & (c[..., 0] > 0); im[new] = tot[new] / c[new]; has |= new
        im[..., 3] = 1; out[k] = im
    return out
