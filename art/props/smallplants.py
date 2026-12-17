"""
Crops and small plants (map objects plan phase 5, Dec 2026): run
`blender -b --python art/props/smallplants.py [-- names...]`.
Replaces the older versions of these models in crops.py, plants.py and landscape.py (same names,
same placing, so the game finds them where it did):
  wheatrow   1.8 x 3.4 x 7.6 centred: the painted wheat cards ("wheat") plus real 3D ears on
             their own stalks above them ("tassel", tinted the wheat colour) so a field has a
             lumpy top you see over and walk through, not a flat card edge.
  vine       1.4 x 1.2 x 8 centred: a pumpkin vine with big five-lobed cupped leaves with a raised
             midrib, curly corkscrew tendrils and a few yellow flowers ("vine", "petals").
  pumpkin, pumpkin2, pumpkin3   centred on the kit's ball (2.2 across): a round one with deep
             smooth ribs, a tall one, and a squat wide one; each has a dimpled top and a
             twisted, curled stem ("pumpkin", "vine").
  mushrooms  a cluster of toadstools with domed caps that curl under at the rim, gills, white
             spots, a ring on each stem, two tiny buttons ("cap", "canvas").
  lilypad    a round pad with its notch, raised veins and an edge turned up ("lily").
  lilyflower a water lily: three rings of pointed, cupped petals round a yellow heart
             ("petals", "cob").
  flowers    a clump of daisies: cupped heads of ray petals, a domed centre, closed buds and
             narrow leaves at the foot ("petals", "cob", "stem").
  tuft       grass tufts: curved tapering blades, some with seed heads ("stem").
  leaflitter fallen leaves round a tree, each a curled leaf shape, not a flat square ("leafcard").

Why: fields and pond edges are what players run through. The old wheat was flat painted cards
(36 triangles a row), mushrooms were cones on sticks, lily pads flat discs, leaf litter
squares on the ground.
"""
import sys, os, math, random
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy, bmesh
from mathutils import Vector
import kit
from kit import rb, deform
from flora import limb, clump, smooth, ribbon, V

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'out')


def surface(grid, mat, double=True, thick=0.012, shade=True):
    """A sheet through a grid of points [row][col] (Roblox coords); double-sided."""
    bm = bmesh.new()
    rows = len(grid); cols = len(grid[0])
    for flip in ((False, True) if double else (False,)):
        vs = []
        for r in range(rows):
            row = []
            for c in range(cols):
                p = grid[r][c]
                row.append(bm.verts.new(rb(p[0], p[1] - (thick if flip else 0), p[2])))
            vs.append(row)
        for r in range(rows - 1):
            for c in range(cols - 1):
                q = [vs[r][c], vs[r][c + 1], vs[r + 1][c + 1], vs[r + 1][c]]
                uniq = []
                for v in q:
                    if v not in uniq: uniq.append(v)
                if len(uniq) < 3: continue
                bm.faces.new(tuple(reversed(uniq)) if flip else uniq)
    o = kit._obj(bm, mat)
    if shade: smooth(o)
    return o


def leaf(base, ang, L, W, mat, droop=0.25, curl=0.3, tilt=0.35, n=5, pointed=True):
    """A single leaf from `base` along heading `ang`: a midrib that rises at `tilt` and droops at
    the tip, a blade that cups upward by `curl` across its width; three columns, so it folds."""
    out = V(math.cos(ang), 0, math.sin(ang)); side = V(-out.z, 0, out.x)
    grid = []
    for i in range(n + 1):
        t = i / n
        c = V(*base) + out * L * t + V(0, L * (tilt * t - droop * t * t), 0)
        w = W * math.sin(math.pi * min(1, (t * 0.92 + 0.08))) * (1 - 0.15 * t)
        if pointed and i == n: w = 0
        row = []
        for s in (-1, 0, 1):
            p = c + side * (s * w / 2) + V(0, (abs(s) * curl - 0.12) * w * 0.5 if s else 0.02 * W, 0)
            row.append((p.x, p.y, p.z))
        grid.append(row)
    return surface(grid, mat)


def jobs():
    return {'wheatrow': wheatrow, 'vine': vine, 'pumpkin': lambda: pumpkin('pumpkin', 1.1, 0.78, 10, 0.1),
            'pumpkin2': lambda: pumpkin('pumpkin2', 0.95, 1.0, 8, 0.08), 'pumpkin3': lambda: pumpkin('pumpkin3', 1.22, 0.62, 12, 0.13),
            'mushrooms': mushrooms, 'lilypad': lilypad, 'lilyflower': lilyflower, 'flowers': flowers, 'tuft': tuft,
            'leaflitter': leaflitter}


# ---------------------------------------------------------------- wheat row (centred box)
def vcard(p0, p1, y0, y1, mat):
    bm = bmesh.new()
    dx, dz = p1[0] - p0[0], p1[1] - p0[1]
    L = math.hypot(dx, dz)
    nx, nz = -dz / L * 0.01, dx / L * 0.01
    for flip, (ox, oz) in ((False, (0, 0)), (True, (nx, nz))):
        q = [(p0[0] + ox, y0, p0[1] + oz), (p1[0] + ox, y0, p1[1] + oz), (p1[0] + ox, y1, p1[1] + oz), (p0[0] + ox, y1, p0[1] + oz)]
        vs = [bm.verts.new(rb(*c)) for c in q]
        bm.faces.new(tuple(reversed(vs)) if flip else vs)
    return kit._obj(bm, mat)


def ear(top, d, L, r, mat, awns=False):
    """A wheat ear: a four-sided spindle along `d` from `top`, with two short awns off its tip."""
    d = V(*d).normalized()
    s1 = d.cross(V(0, 0, 1) if abs(d.z) < 0.9 else V(1, 0, 0)).normalized()
    s2 = d.cross(s1).normalized()
    bm = bmesh.new()
    T = V(*top)
    a = bm.verts.new(rb(*T))
    b = bm.verts.new(rb(*(T + d * L)))
    ring = []
    for k in range(4):
        ang = k / 4 * 6.283
        p = T + d * (L * 0.42) + (s1 * math.cos(ang) + s2 * math.sin(ang)) * r
        ring.append(bm.verts.new(rb(*p)))
    for k in range(4):
        bm.faces.new((a, ring[(k + 1) % 4], ring[k]))
        bm.faces.new((b, ring[k], ring[(k + 1) % 4]))
    kit._obj(bm, mat)
    if awns:
        for sgn in (-1, 1):
            e = T + d * L
            f = e + (d + s1 * sgn * 0.35) * L * 0.55
            ribbon([tuple(e), tuple(f)], [0.02, 0.004], mat, normal_hint=tuple(s2))


def wheatrow():
    random.seed(401)
    kit.reset()
    H = 3.4
    for x in (-0.6, 0.0, 0.6):
        j = random.uniform(-0.12, 0.12)
        vcard((x + j, -3.8), (x - j, 3.8), -H / 2, H / 2 * random.uniform(0.82, 0.9), 'wheat')
    for z in (-2.9, -1.0, 1.0, 2.9):
        vcard((-0.9, z - 0.3), (0.9, z + 0.3), -H / 2, H / 2 * 0.85, 'wheat')
    # Ears on their own stalks, poking up through the top of the cards at different heights,
    # nodding a little in all directions: from above and from the side the row has a real,
    # broken top line.
    for k in range(26):
        x = random.uniform(-0.8, 0.8); z = -3.6 + k * 0.286 + random.uniform(-0.1, 0.1)
        y0 = H / 2 * 0.55
        top_y = H / 2 - random.uniform(0.2, 0.85)
        lean = (random.uniform(-0.15, 0.15), 1.0, random.uniform(-0.15, 0.15))
        tx, tz = x + lean[0] * 0.5, z + lean[2] * 0.5
        ribbon([(x, y0, z), (tx, top_y, tz)], [0.05, 0.04], 'tassel', normal_hint=(1, 0, 0))
        nod = (lean[0] * 0.9 + random.uniform(-0.12, 0.12), 1.0, lean[2] * 0.9 + random.uniform(-0.12, 0.12))
        ear((tx, top_y, tz), nod, random.uniform(0.55, 0.7), random.uniform(0.04, 0.055), 'tassel', awns=True)
    def card_uv(p, n):
        return ((p[0] + p[2]) / 3.4, (H / 2 - p[1]) / H)
    kit.export('wheatrow', OUT, roof_uv={'wheat': card_uv})


# ---------------------------------------------------------------- pumpkin vine (centred box)
def lobed(c, ang, R, mat, cup=0.28):
    """A big five-lobed pumpkin leaf lying on its stalk: lobes and notches round the rim, cupped,
    the centre lifted on its midrib."""
    rings = []
    n = 15
    for ring_t in (0.0, 0.55, 1.0):
        row = []
        for k in range(n + 1):
            a = k / n * 6.283
            lob = 0.62 + 0.38 * abs(math.cos(a * 2.5))
            r = R * ring_t * lob
            x = math.cos(a + ang) * r; z = math.sin(a + ang) * r
            y = cup * R * ring_t ** 2 + 0.06 * R * math.cos(a * 5) * ring_t
            if ring_t == 0: x = z = 0; y = 0.08 * R
            row.append((c[0] + x, c[1] + y, c[2] + z))
        rings.append(row)
    return surface(rings, mat)


def vine():
    random.seed(421)
    kit.reset()
    pts = [(math.sin(k * 0.9) * 0.25, -0.5, -4 + k * 0.8) for k in range(11)]
    for k in range(10):
        limb(pts[k], pts[k + 1], 0.09, 0.08, mat='vine', verts=5, segs=1)
    for k in range(8):
        z = -3.5 + k * 1.0 + random.uniform(-0.2, 0.2)
        side = 1 if k % 2 else -1
        base = (side * 0.2, -0.5, z)
        tip = (side * random.uniform(0.15, 0.4), random.uniform(-0.15, 0.25), z + random.uniform(-0.25, 0.25))
        limb(base, tip, 0.045, 0.035, mat='vine', verts=4, segs=1)
        lobed(tip, random.uniform(0, 6.28), random.uniform(0.62, 0.8), 'vine')
        # A corkscrew tendril reaching out sideways.
        tp = []
        for t in range(8):
            a = t * 1.5
            tp.append((base[0] + side * (0.15 + t * 0.08), -0.45 + 0.1 * math.sin(a) + t * 0.015, z + 0.35 + 0.1 * math.cos(a)))
        for t in range(7):
            limb(tp[t], tp[t + 1], 0.016, 0.012, mat='vine', verts=3, segs=1)
        # A flower now and then: five pointed yellow petals in a trumpet.
        if k % 3 == 1:
            fc = (base[0] - side * 0.35, -0.3, z - 0.4)
            for p in range(5):
                a = p / 5 * 6.283
                ribbon([fc, (fc[0] + math.cos(a) * 0.14, fc[1] + 0.18, fc[2] + math.sin(a) * 0.14),
                        (fc[0] + math.cos(a) * 0.3, fc[1] + 0.26, fc[2] + math.sin(a) * 0.3)], [0.04, 0.16, 0.02], 'petals', normal_hint=(0, 1, 0))
    kit.export('vine', OUT)


# ---------------------------------------------------------------- pumpkins (centred, 2.2 across)
def pumpkin(name, wide, tall, ribs, depth):
    random.seed(441 + ribs)
    kit.reset()
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=ribs * 3, v_segments=11, radius=1.0)
    o = kit._obj(bm, 'pumpkin')
    ph = random.uniform(0, 6.28)
    def rib(x, y, z):
        a = math.atan2(z, x)
        g = 0.5 + 0.5 * math.cos(a * ribs)
        r = 1 - depth * (1 - g) ** 1.6 + 0.02 * math.sin(a * 3 + ph)
        yy = y * tall
        # A dimple at the top and a flatter bottom.
        if y > 0.6: yy -= (y - 0.6) * 0.45 * tall
        if y < -0.7: yy += (-0.7 - y) * 0.3 * tall
        return (x * wide * r, yy, z * wide * r)
    deform([o], rib)
    smooth(o)
    top = tall * 0.82
    s0 = (0, top - 0.2, 0); s1 = (0.06, top + 0.25, 0.03); s2 = (0.2, top + 0.42, 0.08); s3 = (0.38, top + 0.38, 0.12)
    limb(s0, s1, 0.15, 0.11, mat='vine', verts=6, segs=2, wobble=0.04)
    limb(s1, s2, 0.11, 0.08, mat='vine', verts=6, segs=1)
    limb(s2, s3, 0.08, 0.04, mat='vine', verts=5, segs=1)
    kit.export(name, OUT)


# ---------------------------------------------------------------- mushrooms (ground at 0)
def toadstool(x, z, h, R, rnd):
    limb((x, 0, z), (x + rnd.uniform(-0.04, 0.04), h, z), 0.08 * R / 0.4 + 0.02, 0.06 * R / 0.4 + 0.02, mat='canvas', verts=7, segs=2)
    # The ring (skirt) two-thirds up the stem.
    limb((x, h * 0.68, z), (x, h * 0.6, z), 0.08 * R / 0.4 + 0.03, 0.13 * R / 0.4 + 0.04, mat='canvas', verts=8, segs=1)
    # Domed cap with a rim that curls under, and gills beneath.
    rows = []
    for i in range(7):
        t = i / 6
        a_el = t * 1.75
        rr = R * math.sin(a_el)
        yy = h + R * 0.55 * math.cos(a_el) - (R * 0.12 * (t - 0.8) / 0.2 if t > 0.8 else 0)
        rr *= (1 - 0.05 * max(0, t - 0.85) / 0.15)
        row = []
        for k in range(17):
            a = k / 16 * 6.283
            row.append((x + math.cos(a) * rr, yy, z + math.sin(a) * rr))
        rows.append(row)
    surface(rows, 'cap', double=False)
    g = []
    for t in (0.0, 1.0):
        row = []
        for k in range(17):
            a = k / 16 * 6.283
            rr = R * (0.15 + 0.78 * t)
            row.append((x + math.cos(a) * rr, h - 0.02 - 0.03 * t, z + math.sin(a) * rr))
        g.append(row)
    surface(list(reversed(g)), 'canvas', double=False)
    # White spots on the dome.
    for s in range(int(6 + R * 16)):
        u = rnd.uniform(0.15, 0.75); a = rnd.uniform(0, 6.283)
        a_el = u * 1.75
        p = (x + math.cos(a) * R * math.sin(a_el), h + R * 0.55 * math.cos(a_el), z + math.sin(a) * R * math.sin(a_el))
        nrm = V(math.cos(a) * math.sin(a_el), math.cos(a_el) * 0.55 / 0.55, math.sin(a) * math.sin(a_el)).normalized()
        t1 = nrm.cross(V(0, 1, 0) if abs(nrm.y) < 0.95 else V(1, 0, 0)).normalized(); t2 = nrm.cross(t1)
        sz = (0.03 + R * 0.09) * rnd.uniform(0.6, 1.2)
        bm = bmesh.new()
        C = V(*p) + nrm * 0.012
        ring = [bm.verts.new(rb(*(C + (t1 * math.cos(j / 6 * 6.283) + t2 * math.sin(j / 6 * 6.283)) * sz * (1 + 0.2 * math.sin(j * 2.1 + s))))) for j in range(6)]
        mid = bm.verts.new(rb(*(C + nrm * 0.008)))
        for j in range(6): bm.faces.new((mid, ring[j], ring[(j + 1) % 6]))
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        kit._obj(bm, 'canvas')


def mushrooms():
    rnd = random.Random(571)
    kit.reset()
    spots = [(0.0, 0.0, 0.6, 0.42), (0.7, 0.3, 0.45, 0.32), (-0.55, 0.5, 0.5, 0.36), (0.25, -0.75, 0.38, 0.26),
             (-0.75, -0.45, 0.22, 0.16), (1.1, -0.35, 0.16, 0.12)]
    for x, z, h, R in spots:
        toadstool(x, z, h, R, rnd)
    kit.export('mushrooms', OUT)


# ---------------------------------------------------------------- lily pad and flower (water at 0)
def lilypad():
    kit.reset()
    n = 28
    rows = []
    for t in (0.0, 0.35, 0.7, 0.92, 1.0):
        row = []
        for k in range(n + 1):
            a = 0.18 + k / n * (6.283 - 0.36)
            r = 1.5 * t * (1 + 0.03 * math.sin(a * 5))
            vein = 0.06 * t * (0.5 + 0.5 * math.cos(a * 14)) ** 4
            y = 0.03 + vein + (0.09 * (t - 0.92) / 0.08 if t > 0.92 else 0) - 0.02 * t
            row.append((math.cos(a) * r, y, math.sin(a) * r))
        rows.append(row)
    surface(rows, 'lily', double=False)
    kit.export('lilypad', OUT)


def lilyflower():
    kit.reset()
    for ring, (n, L, rise, w) in enumerate(((10, 0.62, 0.18, 0.3), (8, 0.52, 0.38, 0.28), (6, 0.36, 0.5, 0.22))):
        for k in range(n):
            a = (k + ring * 0.37) / n * 6.283
            d = (math.cos(a), math.sin(a))
            pts = [(d[0] * 0.05, 0.06, d[1] * 0.05), (d[0] * L * 0.45, 0.06 + rise * 0.45, d[1] * L * 0.45),
                   (d[0] * L * 0.85, 0.06 + rise * 0.9, d[1] * L * 0.85), (d[0] * L, 0.06 + rise * 1.1, d[1] * L)]
            # Cupped: each petal's normal leans in toward the centre.
            ribbon(pts, [w * 0.35, w, w * 0.85, w * 0.25], 'petals', normal_hint=(-d[0] * 0.6, 1, -d[1] * 0.6))
    clump((0, 0.25, 0), 0.14, mat='cob', sub=2, squash=(1, 0.7, 1), flat=0)
    for k in range(12):
        a = k / 12 * 6.283
        limb((math.cos(a) * 0.1, 0.25, math.sin(a) * 0.1), (math.cos(a) * 0.17, 0.42, math.sin(a) * 0.17), 0.02, 0.015, mat='cob', verts=3, segs=1)
    kit.export('lilyflower', OUT)


# ---------------------------------------------------------------- flowers (ground at 0)
def flowers():
    rnd = random.Random(541)
    kit.reset()
    for k in range(7):
        a = rnd.random() * 6.28
        r = rnd.uniform(0.2, 1.6)
        x, z = math.cos(a) * r, math.sin(a) * r
        h = rnd.uniform(0.9, 1.6)
        tip = (x + rnd.uniform(-0.15, 0.15), h, z + rnd.uniform(-0.15, 0.15))
        mid = ((x + tip[0]) / 2 + rnd.uniform(-0.06, 0.06), h * 0.5, (z + tip[2]) / 2)
        limb((x, 0, z), mid, 0.04, 0.035, mat='stem', verts=4, segs=1)
        limb(mid, tip, 0.035, 0.03, mat='stem', verts=4, segs=1)
        for l in range(3):
            leaf((x, 0.04, z), rnd.uniform(0, 6.28), rnd.uniform(0.45, 0.7), 0.13, 'stem', droop=0.5, curl=0.4, tilt=0.9, n=3)
        if k % 3 == 2:
            # A closed bud.
            clump(tip, 1.0, mat='cob', sub=1, squash=(0.07, 0.11, 0.07), flat=0)
            for p in range(4):
                pa = p / 4 * 6.283
                ribbon([(tip[0], tip[1] - 0.08, tip[2]), (tip[0] + math.cos(pa) * 0.07, tip[1] + 0.02, tip[2] + math.sin(pa) * 0.07),
                        (tip[0] + math.cos(pa) * 0.03, tip[1] + 0.12, tip[2] + math.sin(pa) * 0.03)], [0.04, 0.07, 0.01], 'stem', normal_hint=(math.cos(pa), 0.3, math.sin(pa)))
            continue
        # The head: ray petals cupped up a little, in two staggered rings, round a domed centre.
        face = V(rnd.uniform(-0.3, 0.3), 1, rnd.uniform(-0.3, 0.3)).normalized()
        s1 = face.cross(V(1, 0, 0)).normalized(); s2 = face.cross(s1).normalized()
        T = V(*tip)
        for ring, (n, L, lift) in enumerate(((11, 0.34, 0.04), (9, 0.28, 0.08))):
            for p in range(n):
                pa = (p + ring * 0.5) / n * 6.283
                d = s1 * math.cos(pa) + s2 * math.sin(pa)
                p0 = T + d * 0.05 + face * 0.02; p1 = T + d * L * 0.55 + face * (lift + 0.03); p2 = T + d * L + face * lift
                ribbon([tuple(p0), tuple(p1), tuple(p2)], [0.04, 0.09, 0.02], 'petals', normal_hint=tuple(face))
        clump(tuple(T + face * 0.03), 1.0, mat='cob', sub=1, squash=(0.09, 0.06, 0.09), flat=0.6)
    kit.export('flowers', OUT)


# ---------------------------------------------------------------- grass tufts (ground at 0)
def tuft():
    rnd = random.Random(561)
    kit.reset()
    for t in range(3):
        a = t / 3 * 6.28 + 0.4
        cx, cz = math.cos(a) * 1.6, math.sin(a) * 1.6
        for k in range(12):
            d = rnd.random() * 6.28
            h = rnd.uniform(0.5, 1.3)
            bend = rnd.uniform(0.25, 0.6)
            ribbon([(cx + math.cos(d) * 0.05, 0, cz + math.sin(d) * 0.05),
                    (cx + math.cos(d) * bend * 0.3, h * 0.55, cz + math.sin(d) * bend * 0.3),
                    (cx + math.cos(d) * bend * 0.75, h * 0.9, cz + math.sin(d) * bend * 0.75),
                    (cx + math.cos(d) * bend * 1.1, h * 0.88, cz + math.sin(d) * bend * 1.1)], [0.11, 0.08, 0.05, 0.005], 'stem',
                   normal_hint=(math.cos(d + 1.57), 0, math.sin(d + 1.57)))
        # Two seed stalks per tuft.
        for k in range(2):
            d = rnd.random() * 6.28
            top = (cx + math.cos(d) * 0.25, rnd.uniform(1.4, 1.8), cz + math.sin(d) * 0.25)
            limb((cx, 0, cz), top, 0.02, 0.012, mat='stem', verts=3, segs=1)
            ear(top, (math.cos(d) * 0.4, 1, math.sin(d) * 0.4), 0.3, 0.04, 'stem')
    kit.export('tuft', OUT)


# ---------------------------------------------------------------- leaf litter (ground at 0)
def leaflitter():
    rnd = random.Random(631)
    kit.reset()
    for k in range(18):
        a = rnd.random() * 6.28; r = rnd.uniform(0.8, 6.5)
        x, z = math.cos(a) * r, math.sin(a) * r
        L = rnd.uniform(0.9, 1.5)
        # Curled at the edges and lifted at the tip, lying almost flat.
        leaf((x, 0.04, z), rnd.uniform(0, 6.28), L, L * 0.6, 'leafcard', droop=0.12, curl=0.45, tilt=0.12, n=4)
    kit.export('leaflitter', OUT)


if __name__ == '__main__':
    J = jobs()
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    for name in (argv or list(J)):
        J[name]()
