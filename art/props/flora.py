"""Shared plant pieces for trees.py, crops.py and plants.py: tapered limbs, leaf clumps,
leaf cards, hanging strips, roots, crowns and bare branches (Roblox coordinates)."""
import math, random
import bpy, bmesh
from mathutils import Vector
import kit
from kit import rb, deform

def smooth(o):
    for p in o.data.polygons: p.use_smooth = True

def V(x, y, z):
    return Vector((x, y, z))

# ------------------------------------------------------------------ pieces
def limb(a, b, r0, r1, mat='bark', verts=8, segs=3, wobble=0.0):
    """A tapered tube from a to b (Roblox coordinates), a little crooked."""
    a, b = V(*a), V(*b)
    d = (b - a)
    L = d.length
    d.normalize()
    side = V(0, 1, 0).cross(d)
    if side.length < 1e-3: side = V(1, 0, 0)
    side.normalize()
    up = d.cross(side).normalized()
    bm = bmesh.new()
    rings = []
    for s in range(segs + 1):
        t = s / segs
        c = a + (b - a) * t
        if 0 < s < segs and wobble:
            c = c + side * random.uniform(-wobble, wobble) * L + up * random.uniform(-wobble, wobble) * L
        r = r0 + (r1 - r0) * t
        ring = []
        for k in range(verts):
            ang = k / verts * math.pi * 2
            p = c + (side * math.cos(ang) + up * math.sin(ang)) * r
            ring.append(bm.verts.new(rb(p.x, p.y, p.z)))
        rings.append(ring)
    for s in range(segs):
        for k in range(verts):
            k2 = (k + 1) % verts
            bm.faces.new((rings[s][k], rings[s][k2], rings[s + 1][k2], rings[s + 1][k]))
    bm.faces.new(list(reversed(rings[0])))
    bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    o = kit._obj(bm, mat)
    smooth(o)
    return o

def clump(c, r, mat='leaves', sub=2, squash=(1, 1, 1), seed=0, flat=0.35):
    """A lumpy leaf clump: a rough ball with a flatter underside."""
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=sub, radius=1.0)
    rnd = random.Random(seed)
    ph = [rnd.random() * 6.28 for _ in range(6)]
    for v in bm.verts:
        x, y, z = v.co.x, v.co.z, -v.co.y          # Roblox axes on the unit ball
        n = 1 + 0.16 * math.sin(x * 3.1 + ph[0]) * math.sin(y * 2.7 + ph[1]) + 0.1 * math.sin(z * 4.3 + ph[2]) * math.cos(x * 3.7 + ph[3])
        if y < 0: y *= (1 - flat)
        p = (c[0] + x * r * squash[0] * n, c[1] + y * r * squash[1] * n, c[2] + z * r * squash[2] * n)
        v.co = rb(*p)
    o = kit._obj(bm, mat)
    smooth(o)
    return o

def card(c, out, w, h, mat='leafcard', twist=0.0):
    """A double-sided leaf spray: a quad leaning out from the crown along `out`."""
    out = V(*out).normalized()
    side = V(0, 1, 0).cross(out)
    if side.length < 1e-3: side = V(1, 0, 0)
    side.normalize()
    up = out.cross(side).normalized()
    # Tilt the card so it sticks outward at an angle rather than lying flat on the crown.
    a = 0.45 + twist
    planeU = side
    planeV = (up * math.cos(a) + out * math.sin(a)).normalized()
    C = V(*c)
    pts = [C - planeU * w / 2 - planeV * h * 0.3, C + planeU * w / 2 - planeV * h * 0.3,
           C + planeU * w / 2 + planeV * h * 0.7, C - planeU * w / 2 + planeV * h * 0.7]
    bm = bmesh.new()
    vs = [bm.verts.new(rb(p.x, p.y, p.z)) for p in pts]
    nrm = planeU.cross(planeV).normalized() * 0.01
    vb = [bm.verts.new(rb(p.x + nrm.x, p.y + nrm.y, p.z + nrm.z)) for p in pts]
    bm.faces.new(vs)
    bm.faces.new(list(reversed(vb)))
    return kit._obj(bm, mat)

def strip(top, length, width, out, mat='leafcard', segs=4, curl=0.25, cross=False, sway=0.0):
    """A hanging willow strand: a double-sided ribbon falling from `top`, curving out a little.
    It tapers to a point (a square-cut end read as a flat card, playtest #141); `cross` adds a
    second ribbon at right angles so the strand has body from the side, and `sway` bends it a
    little sideways along its length so neighbours don't hang ruler-straight."""
    out = V(out[0], 0, out[2]).normalized()
    side0 = V(0, 1, 0).cross(out).normalized()
    bm = bmesh.new()
    for k, side in enumerate((side0, out) if cross else (side0,)):
        nrm = out if k == 0 else side0
        left, right = [], []
        for s in range(segs + 1):
            t = s / segs
            c = V(*top) + V(0, -length * t, 0) + out * curl * length * t * t + side0 * sway * length * math.sin(t * 2.2)
            wv = width * (1 - 0.92 * t ** 1.3) * (1 if k == 0 else 0.7)
            left.append(c - side * wv / 2); right.append(c + side * wv / 2)
        for flip in (False, True):
            o = nrm * (0.01 if flip else 0)
            L = [bm.verts.new(rb(p.x + o.x, p.y + o.y, p.z + o.z)) for p in left]
            R = [bm.verts.new(rb(p.x + o.x, p.y + o.y, p.z + o.z)) for p in right]
            for s in range(segs):
                f = (L[s], R[s], R[s + 1], L[s + 1])
                bm.faces.new(tuple(reversed(f)) if flip else f)
    return kit._obj(bm, mat)

def roots(r, n=5, seed=0):
    rnd = random.Random(seed)
    for k in range(n):
        a = k / n * math.pi * 2 + rnd.uniform(-0.3, 0.3)
        L = r * rnd.uniform(2.0, 2.8)
        limb((math.cos(a) * r * 0.5, 1.6, math.sin(a) * r * 0.5),
             (math.cos(a) * L, -0.25, math.sin(a) * L), r * 0.55, r * 0.14, verts=7, segs=2)

def trunk(path, r0, r1):
    """Tube segments along a list of points, tapering from r0 to r1."""
    n = len(path) - 1
    for i in range(n):
        limb(path[i], path[i + 1], r0 + (r1 - r0) * i / n, r0 + (r1 - r0) * (i + 1) / n, verts=10, segs=2)

def crown(center, size, seed, n=8, cards=36, card_size=3.2):
    """Fill an ellipsoid (the kit's leaf ball) with clumps, and fringe it with leaf sprays."""
    rnd = random.Random(seed)
    cx, cy, cz = center
    sx, sy, sz = size[0] / 2, size[1] / 2, size[2] / 2
    clump((cx, cy, cz), 1.0, sub=3, squash=(sx * 0.78, sy * 0.78, sz * 0.78), seed=seed)
    for k in range(n):
        a = rnd.random() * math.pi * 2
        e = rnd.uniform(-0.35, 0.8)
        d = V(math.cos(a) * math.cos(e), math.sin(e), math.sin(a) * math.cos(e))
        r = min(sx, sy, sz) * rnd.uniform(0.38, 0.52)
        p = (cx + d.x * (sx - r * 0.75), cy + d.y * (sy - r * 0.75), cz + d.z * (sz - r * 0.75))
        clump(p, r, sub=3, seed=seed * 31 + k)
    for k in range(cards):
        a = rnd.random() * math.pi * 2
        e = rnd.uniform(-0.7, 0.75)
        d = V(math.cos(a) * math.cos(e), math.sin(e), math.sin(a) * math.cos(e))
        p = (cx + d.x * sx * 0.95, cy + d.y * sy * 0.95, cz + d.z * sz * 0.95)
        s = card_size * rnd.uniform(0.8, 1.2)
        card(p, (d.x / sx, d.y / sy, d.z / sz), s, s, twist=rnd.uniform(-0.4, 0.4))

def bare(start, target, size, r, depth, rnd, snowy):
    """A bare branch from start reaching into the crown volume, forking twice."""
    limb(start, target, r, r * 0.6, verts=7 if depth == 0 else 5, segs=2, wobble=0.05)
    if snowy:
        dv = V(*target) - V(*start)
        if dv.length > 0 and abs(dv.normalized().y) < 0.8:
            sh = r * 0.55
            limb((start[0], start[1] + sh, start[2]), (target[0], target[1] + sh * 0.6, target[2]), r * 0.62, r * 0.35, mat='snow', verts=6, segs=1)
    if depth >= 2: return
    for k in range(3 if depth == 0 else 2):
        d = V(rnd.uniform(-1, 1), rnd.uniform(0.2, 1.0), rnd.uniform(-1, 1)).normalized()
        L = size * (0.45 if depth == 0 else 0.3)
        t = (target[0] + d.x * L, target[1] + d.y * L * 0.7, target[2] + d.z * L)
        bare(target, t, size, r * 0.55, depth + 1, rnd, snowy)


def ribbon(points, widths, mat, normal_hint=(0, 0, 1)):
    """A double-sided leaf ribbon along `points` (Roblox coords), `widths` at each point."""
    bm = bmesh.new()
    hint = V(*normal_hint)
    L, R = [], []
    for i, p in enumerate(points):
        P = V(*p)
        d = (V(*points[min(i + 1, len(points) - 1)]) - V(*points[max(i - 1, 0)])).normalized()
        side = d.cross(hint)
        if side.length < 1e-3: side = d.cross(V(1, 0, 0))
        side.normalize()
        L.append(P - side * widths[i] / 2); R.append(P + side * widths[i] / 2)
    off = hint.normalized() * 0.01
    for flip in (False, True):
        o = off if flip else V(0, 0, 0)
        a = [bm.verts.new(rb(p.x + o.x, p.y + o.y, p.z + o.z)) for p in L]
        b = [bm.verts.new(rb(p.x + o.x, p.y + o.y, p.z + o.z)) for p in R]
        for i in range(len(points) - 1):
            f = (a[i], b[i], b[i + 1], a[i + 1])
            bm.faces.new(tuple(reversed(f)) if flip else f)
    o = kit._obj(bm, mat)
    return o

