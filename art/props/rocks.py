"""
Rocks and stone (map objects plan, phase 3): run `blender -b --python art/props/rocks.py -- [names]`.

Fitted to the game's boxes (artFit in dress.ts), centred on the box:
  boulder    13 x 8 x 10   a rounded granite boulder: soft facets, two weathered bands, a deep
                           crack with moss down it, moss on top ("rock", "moss")
  boulder2   13 x 8 x 10   a layered sandstone ledge: four stepped strata, each lip overhanging the
                           one below, moss along the ledges
  boulder3   13 x 8 x 10   a split boulder: one rock broken through, the halves leaning apart, a
                           wedge of stone fallen in the gap and moss in the split
  boulder4   13 x 8 x 10   a low flat-topped slab with a chipped corner and a fallen chunk beside it
  stonewall  2.8 x 3.1 x 5.4  dry-stone wall: fitted flat stones in coursed rows with small
                           pinning stones in the joints, a row of capstones set on edge along the
                           top, and a couple of fallen stones at the foot ("rock", "moss"; plain
                           stone, since the old "wallstone" texture paints stones on every stone)
Placed at their root (ground at y 0):
  pebbles, pebbles2, pebbles3        a scatter of small stones: mixed gravel, smooth river
                                     pebbles, flat slate chips ("rock")
  shorestones, shorestones2, shorestones3   stones half sunk at the water's edge with pebbles and
                                     moss: a low flat group, a tall pair, a long spit ("rock", "moss")

Why: the old boulders were one faceted ball cut by planes, so every rock in the world read as the
same crystal. Real stone shows how it formed and broke: layers, cracks, chips, moss where water
sits. Every shape is built from `stone()`, a ball shaped by soft cuts, bands, cracks and lumps.
"""
import sys, os, math, random
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bmesh
from mathutils import Vector
import kit
from kit import rb

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'out')
V = lambda x, y, z: Vector((x, y, z))
# Bigger texture repeat on these than the default, so cracks read at boulder scale.
kit.TILE['rock'] = (10.0, 10.0)


def smin(a, b, k):
    """Smooth minimum: like min(a, b) but rounded over a width k (soft facet edges)."""
    h = max(k - abs(a - b), 0.0) / k
    return min(a, b) - h * h * k * 0.25


def stone(c, size, seed, mat='rock', sub=3, planes=9, cut=(0.74, 0.92), soft=0.12, bands=(),
          cracks=(), lump=0.05, flat=0.5, tilt=(0.0, 0.0), squash_top=1.0, moss=0.0, moss_up=0.62,
          keep=None, terraces=0, ledge=0.1):
    """A stone centred at `c` filling `size` (Roblox axes). The unit ball is cut by `planes` random
    planes with a soft minimum (rounded facets), sliced flat underneath at -`flat`, given grooves
    at the heights in `bands` (-1..1), V-cut along each crack in `cracks` ((nx, ny, nz, d, width,
    depth)), and lumped by low noise. `keep(p)` may drop parts of the ball (for split rocks). Moss
    goes on faces facing up (normal y > moss_up) and down the cracks, with probability `moss`.
    Returns (rock object, list of moss objects)."""
    rnd = random.Random(seed)
    cuts = []
    for k in range(planes):
        n = V(rnd.uniform(-1, 1), rnd.uniform(-0.45, 1), rnd.uniform(-1, 1)).normalized()
        cuts.append((n, rnd.uniform(*cut)))
    ph = [rnd.uniform(0, 6.28) for _ in range(8)]
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=sub, radius=1.0)
    groove = {}
    for v in bm.verts:
        p = V(v.co.x, v.co.z, -v.co.y)
        r = 1.0
        for n, d in cuts:
            dot = p.dot(n)
            if dot > 1e-4: r = smin(r, d / dot, soft)
        p = p * r
        if p.y > squash_top: p.y = squash_top + (p.y - squash_top) * 0.35
        if p.y < -flat: p.y = -flat + (p.y + flat) * 0.08
        g = 0.0
        for b in bands:
            t = (p.y - b) / 0.06
            g = max(g, 0.45 * math.exp(-t * t))
        for nx, ny, nz, d, w, depth in cracks:
            q = (p.x * nx + p.y * ny + p.z * nz - d) / w
            # A crack wanders: its depth and line move with the surface position.
            q += 0.6 * math.sin(p.x * 5 + ph[4]) * math.sin(p.z * 4 + ph[5])
            if abs(q) < 1:
                g = max(g, (1 - abs(q)) * depth / 0.12)
        horiz = math.sqrt(p.x * p.x + p.z * p.z)
        if g > 0 and horiz > 1e-3:
            k = 1 - 0.12 * g
            p = V(p.x * k, p.y, p.z * k) if p.y > -flat + 0.02 else p
        if terraces and p.y > -flat + 0.02:
            # Bedded rock: each layer's top lip sticks out over the one below, and every layer
            # is nudged sideways a little, so the sides step like a sandstone outcrop.
            t = (p.y + flat) / (1 + flat) * terraces
            li = int(t); f = t - li
            k = 1 - ledge * (1 - f) ** 2
            sh = (math.sin(li * 2.3 + ph[6]) * 0.06, math.cos(li * 1.7 + ph[7]) * 0.06)
            p = V(p.x * k + sh[0], p.y, p.z * k + sh[1])
            if f > 0.9: g = max(g, 0.6)
        groove[v.index] = g
        n1 = 1 + lump * (math.sin(p.x * 3.3 + ph[0]) * math.sin(p.y * 2.9 + ph[1]) + 0.6 * math.sin(p.z * 4.1 + ph[2]) * math.cos(p.x * 2.3 + ph[3]))
        p = p * n1
        p.y += tilt[0] * p.x + tilt[1] * p.z
        v.co = rb(c[0] + p.x * size[0] / 2, c[1] + p.y * size[1] / 2, c[2] + p.z * size[2] / 2)
    if keep:
        drop = [f for f in bm.faces if not keep(f.calc_center_median())]
        bmesh.ops.delete(bm, geom=drop, context='FACES')
    ob = kit._obj(bm, mat)
    mosses = []
    if moss > 0:
        bm = bmesh.new(); bm.from_mesh(ob.data); bm.normal_update()
        bm.verts.ensure_lookup_table()
        drop = []
        sx, sy, sz = (2.0 / size[0], 2.0 / size[1], 2.0 / size[2])
        for f in bm.faces:
            up = f.normal.z
            m = f.calc_center_median()
            x, y, z = (m.x - c[0]) * sx, (m.z - c[1]) * sy, (-m.y - c[2]) * sz
            patch = 0.5 + 0.25 * math.sin(x * 3.1 + ph[6]) * math.sin(z * 2.7 + ph[7]) + 0.25 * math.sin(x * 6.3 + z * 5.1 + ph[1])
            g = sum(groove.get(v.index, 0) for v in f.verts) / len(f.verts) if not keep else 0
            top = up > moss_up and patch + (up - moss_up) * 0.8 > 1.05 - moss * 0.6
            seam = g > 0.5 and up > 0.1 and patch > 0.75 - moss * 0.3
            if not (top or seam):
                drop.append(f)
        bmesh.ops.delete(bm, geom=drop, context='FACES')
        if bm.faces:
            for v in bm.verts: v.co += v.normal * 0.035 * max(size) / 10
            mosses.append(kit._obj(bm, 'moss'))
        else:
            bm.free()
    return ob, mosses


def close_split(ob):
    """Fill the open faces left where `keep` cut a ball, so a split rock shows a broken face."""
    bm = bmesh.new(); bm.from_mesh(ob.data)
    edges = [e for e in bm.edges if e.is_boundary]
    if edges:
        bmesh.ops.holes_fill(bm, edges=edges, sides=0)
        bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 4])
    bm.to_mesh(ob.data); bm.free()


def skirt(cx, cz, rx, rz, n, seed, size=(0.25, 0.7), mat='rock', y=0.0):
    """A ring of small stones round a rock's foot, half sunk."""
    rnd = random.Random(seed)
    for k in range(n):
        a = rnd.uniform(0, 6.28); f = rnd.uniform(0.9, 1.15)
        s = rnd.uniform(*size)
        stone((cx + math.cos(a) * rx * f, y + s * 0.12, cz + math.sin(a) * rz * f), (s * 1.3, s * 0.65, s),
              seed * 7 + k, mat=mat, sub=1, planes=6, cut=(0.6, 0.85), soft=0.08, lump=0.08)


def lift(dy):
    """Raise everything built so far: the game sits every boulder's box a little into the ground
    (scenery.ts buildRock), so their feet should be near y -2.4 like the rounded ones."""
    kit.deform(list(kit.bpy.context.scene.objects), lambda x, y, z: (x, y + dy, z))


# ---------------------------------------------------------------- the boulders (centred box 13 x 8 x 10)
def boulder():
    kit.reset()
    stone((0, 0, 0), (13, 8, 10), 601, sub=4, planes=13, cut=(0.7, 0.9), soft=0.1,
          bands=(0.3,), cracks=((0.85, 0.1, 0.5, 0.15, 0.1, 0.14), (-0.3, 0.2, 0.95, -0.4, 0.07, 0.08)),
          lump=0.06, moss=0.6, moss_up=0.6)


def boulder2():
    kit.reset()
    # One bedded outcrop: four layers whose lips overhang, a flat-ish top, moss on the ledges.
    stone((0, 0, 0), (13, 8, 10), 640, sub=4, planes=11, cut=(0.74, 0.93), soft=0.06, squash_top=0.55,
          flat=0.6, terraces=4, ledge=0.13, tilt=(0.04, 0.02), lump=0.04,
          cracks=((0.9, 0, 0.42, 0.2, 0.06, 0.12),), moss=0.6, moss_up=0.7)


def boulder3():
    kit.reset()
    # One ball cut through by a tilted plane, each half moved off the cut and leaned out.
    n = V(0.92, 0.0, 0.38).normalized()
    for side, seed in ((1, 661), (-1, 662)):
        def keep(p, side=side):
            q = V(p.x, p.z, -p.y)      # Blender to Roblox axes (unscaled; the plane runs through 0)
            return (q.x * n.x + q.z * n.z) * side > 0.05
        rk, ms = stone((0, 0, 0), (12.2, 7.8, 9.6), 661, sub=4, planes=12, cut=(0.72, 0.9), soft=0.1,
                       lump=0.06, keep=keep, moss=0.55, moss_up=0.6)
        close_split(rk)
        lean = 0.1 * side
        kit.deform([rk] + ms, lambda x, y, z, s=side, l=lean: (x + s * 0.55 * n.x + l * (y + 4), y, z + s * 0.55 * n.z + l * 0.4 * (y + 4)))
    # A wedge of stone dropped into the split.
    stone((0, -2.4, 0), (2.2, 2.0, 3.0), 663, sub=2, planes=7, cut=(0.7, 0.9), soft=0.08, moss=0.6)
    skirt(0, 0, 5.8, 4.5, 7, 665, size=(0.5, 1.1), y=-3.9)
    lift(1.5)


def boulder4():
    kit.reset()
    # A low slab: top cut flat, one corner knocked off, and the chip lying beside it.
    stone((-0.6, 0.6, 0), (11.4, 6.8, 9.6), 681, sub=4, planes=14, cut=(0.68, 0.9), soft=0.06,
          squash_top=0.32, cracks=((0.2, 0.15, 0.97, 0.2, 0.07, 0.12),), lump=0.05, moss=0.6, moss_up=0.7)
    corner, _ = stone((4.7, -1.9, 3.2), (3.8, 3.4, 3.4), 682, sub=3, planes=16, cut=(0.55, 0.75), soft=0.03,
                      tilt=(0.15, -0.1), lump=0.06, moss=0.5)
    stone((-4.6, -2.7, -3.4), (2.6, 2.2, 2.4), 683, sub=3, planes=16, cut=(0.55, 0.75), soft=0.03, lump=0.06)
    skirt(-0.4, 0, 5.4, 4.4, 8, 684, size=(0.5, 1.1), y=-4.0)
    lift(1.6)


# ---------------------------------------------------------------- pebble scatters (ground at 0)
def pebbles():
    kit.reset()
    rnd = random.Random(611)
    for k in range(14):
        a = rnd.uniform(0, 6.28); r = rnd.uniform(0, 2.4) ** 0.9
        s = rnd.uniform(0.22, 0.7)
        stone((math.cos(a) * r, s * 0.14, math.sin(a) * r), (s * 1.3, s * 0.7, s), 611 + k, sub=1, planes=6,
              cut=(0.6, 0.86), soft=0.06, lump=0.08)


def pebbles2():
    kit.reset()
    rnd = random.Random(612)
    for k in range(12):
        a = rnd.uniform(0, 6.28); r = rnd.uniform(0.2, 2.2)
        s = rnd.uniform(0.3, 0.75)
        stone((math.cos(a) * r, s * 0.16, math.sin(a) * r * 0.8), (s * 1.5, s * 0.6, s * 1.05), 720 + k, sub=2,
              planes=3, cut=(0.92, 1.0), soft=0.4, lump=0.03, flat=0.7)


def pebbles3():
    kit.reset()
    rnd = random.Random(613)
    for k in range(10):
        a = rnd.uniform(0, 6.28); r = rnd.uniform(0.1, 2.3)
        s = rnd.uniform(0.45, 1.0)
        stone((math.cos(a) * r, 0.05, math.sin(a) * r), (s * 1.4, s * 0.22, s), 740 + k, sub=1, planes=6,
              cut=(0.55, 0.8), soft=0.04, lump=0.05, flat=0.9, tilt=(rnd.uniform(-0.15, 0.15), rnd.uniform(-0.15, 0.15)))


# ---------------------------------------------------------------- shore stones (ground at 0, facing +Z into the water)
def shore(seed, big, small):
    kit.reset()
    rnd = random.Random(seed)
    for k, (x, z, s, h) in enumerate(big):
        stone((x, h * s * 0.1, z), (s * 1.5, s * h, s), seed + k, sub=3, planes=8, cut=(0.75, 0.93), soft=0.15,
              bands=(0.05,), lump=0.06, moss=0.55, moss_up=0.6, tilt=(rnd.uniform(-0.08, 0.08), -0.06))
    for k in range(small):
        a = rnd.uniform(0, 6.28); r = rnd.uniform(0.6, 3.6)
        s = rnd.uniform(0.22, 0.55)
        stone((math.cos(a) * r, s * 0.1, math.sin(a) * r * 0.6), (s * 1.4, s * 0.55, s), seed + 40 + k, sub=1,
              planes=5, cut=(0.75, 0.95), soft=0.2, lump=0.05)


def shorestones():
    shore(621, ((-1.6, -0.2, 2.0, 0.55), (0.9, 0.3, 1.6, 0.5), (2.7, -0.4, 1.1, 0.6), (-0.2, 1.3, 1.0, 0.45)), 10)


def shorestones2():
    shore(651, ((-0.7, 0.0, 2.1, 1.0), (1.3, 0.5, 1.5, 0.9), (0.4, -1.2, 0.9, 0.6)), 8)


def shorestones3():
    shore(691, ((-3.0, -0.5, 1.4, 0.5), (-1.3, 0.1, 1.2, 0.45), (0.4, 0.6, 1.1, 0.5), (2.0, 1.1, 0.9, 0.45), (3.3, 1.5, 0.7, 0.4)), 12)


# ---------------------------------------------------------------- dry-stone wall (centred box 2.8 x 3.1 x 5.4)
def stonewall():
    kit.reset()
    rnd = random.Random(511)
    W, H, L = 2.8, 3.1, 5.4
    y0 = -H / 2
    made = []

    def slab(c, s, rot=(0.0, 0.0, 0.0)):
        """A flat fieldstone: a bevelled block with its corners knocked about, so no two match."""
        o = kit.box(s, c, 'rock', rot=rot, bevel=min(s) * 0.2, segs=1)
        sd = rnd.random() * 100
        kit.deform([o], lambda x, y, z, c=c, s=s, sd=sd: (
            x + 0.04 * s[0] * math.sin((y + z) * 7 + sd),
            y + 0.07 * s[1] * math.sin(x * 9 + z * 5 + sd),
            z + 0.03 * s[2] * math.sin((x + y) * 6 + sd)))
        made.append(o)
        return o

    # Courses: each a row of flat stones laid face out on both sides, a little narrower going up
    # (the batter), joints staggered from the course below, with a thin pinning stone in some joints.
    y = y0
    courses = ((0.62, 1.34), (0.55, 1.26), (0.5, 1.18), (0.44, 1.1))
    for ci, (h, half) in enumerate(courses):
        for side in (-1, 1):
            z = -L / 2 - 0.15 + (0.5 if ci % 2 else 0) * rnd.uniform(-1, 0)
            while z < L / 2 - 0.1:
                ln = min(rnd.uniform(0.85, 1.45), L / 2 + 0.15 - z)
                if ln < 0.35: break
                d = rnd.uniform(0.8, 1.0)
                hh = h * rnd.uniform(0.86, 1.0)
                slab((side * (half - d / 2), y + hh / 2 + 0.01, z + ln / 2), (d, hh, ln - 0.06),
                     rot=(rnd.uniform(-0.04, 0.04), rnd.uniform(-0.05, 0.05), side * rnd.uniform(0.0, 0.06)))
                if rnd.random() < 0.4:
                    slab((side * (half - 0.14), y + h * rnd.uniform(0.25, 0.75), z + ln), (0.3, 0.14, 0.24))
                z += ln
        y += h
    # The hearting between the faces, so the top and the ends never show a hollow.
    kit.box((1.3, y - y0 - 0.1, L), (0, (y + y0) / 2 - 0.05, 0), 'rock', bevel=0.1)
    # Coping: stones set on edge across the top, leaning a little, moss where the rain sits.
    z = -L / 2
    while z < L / 2:
        t = rnd.uniform(0.3, 0.46)
        hh = rnd.uniform(0.62, H / 2 - y + 0.02)
        lean = rnd.uniform(-0.12, 0.12)
        w = rnd.uniform(1.4, 1.65)
        slab((0, y + hh / 2 - 0.06, z + t / 2), (w, hh, t), rot=(lean, rnd.uniform(-0.06, 0.06), 0))
        if rnd.random() < 0.4:
            stone((rnd.uniform(-0.3, 0.3), y + hh - 0.04, z + t / 2), (w * 0.6, 0.12, t + 0.25), rnd.randint(0, 9999),
                  mat='moss', sub=2, planes=4, cut=(0.9, 1.0), soft=0.3, lump=0.12, flat=0.9)
        z += t + 0.03
    rk = random.Random(512)
    for side in (-1, 1):
        for k in range(2):
            stone((side * 1.32, y0 + 0.1, rk.uniform(-2.2, 2.2)), (0.5, 0.3, rk.uniform(0.9, 1.6)), 520 + k * 2 + side,
                  mat='moss', sub=2, planes=4, cut=(0.9, 1.0), soft=0.3, lump=0.12, flat=0.9)
    # Two fallen stones in the grass at the foot.
    for side, z in ((1, -1.1), (-1, 1.6)):
        slab((side * 1.75, y0 + 0.14, z), (0.85, 0.3, 0.95), rot=(0.1, rnd.uniform(0, 3), side * 0.2))


MODELS = {f.__name__: f for f in (boulder, boulder2, boulder3, boulder4, pebbles, pebbles2, pebbles3,
                                   shorestones, shorestones2, shorestones3, stonewall)}

if __name__ == '__main__':
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    for name in (argv or MODELS.keys()):
        random.seed(name)
        MODELS[name]()
        kit.export(name, OUT)
