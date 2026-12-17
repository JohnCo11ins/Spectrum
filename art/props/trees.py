"""
Trees (object overhaul 7.01): run `blender -b --python art/props/trees.py`.
Matches tree() in scenery.ts: apple, oak, willow and the far rim tree, each in a leafy version
(appletree, oaktree, willowtree, rimtree) and a bare winter one with snow on the branches
(appletreew, oaktreew, willowtreew; rimtree carries its own "snow" cap, removed out of winter).
Materials: bark; leaves (the crown's clumps, tinted to the season's leaf colour in the game);
leafcard (loose sprays round the crown's edge so its outline breaks up and light gets through,
tinted a second leaf colour); apple; snow.

Map objects plan phase 4 (Dec 2026): every tree now grows from one skeleton (scaffold limbs
forking into twigs that end at points spread through the crown's shape, in layers). Summer hangs
a leaf cluster on each twig end, so the crown is many separate clusters with sky between them
instead of one ball; winter uses the same skeleton bare, with finer twigs and snow along the
tops of the limbs, so a tree looks like the same tree in every season. Far trees come in three
silhouettes: rimtree (round), rimpine (layered conifer), rimpoplar (tall column).

Why: trees are the biggest natural shapes on the map, and ball crowns on cylinder sticks are
the strongest "Roblox" tell left. Real trunks flare into roots and fork into limbs that reach
into lumpy crowns built from many clumps, with leaf sprays round the edge; willows trail long
strands; in winter the trees stand bare with snow along the tops of the branches.
"""
import sys, os, math, random
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy, bmesh
from mathutils import Vector
import kit
from kit import rb, deform

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'out')

from flora import *

# ------------------------------------------------------------------ skeleton
def envelope(center, size, n, rnd, tiers=4, bottom=-0.35, shell=(0.55, 1.0)):
    """Twig-end points through an ellipsoid crown, in horizontal layers (so the clusters stack
    into shelves with light between them), more of them near the outside."""
    cx, cy, cz = center
    sx, sy, sz = size[0] / 2, size[1] / 2, size[2] / 2
    pts = []
    per = max(1, n // tiers)
    for t in range(tiers):
        e = bottom + (0.92 - bottom) * (t + 0.5) / tiers
        ring = math.sqrt(max(0.05, 1 - e * e))
        count = max(1, int(per * (0.55 + ring * 0.7)))
        off = rnd.uniform(0, 6.28)
        for k in range(count):
            a = off + k / count * math.pi * 2 + rnd.uniform(-0.25, 0.25)
            r = ring * rnd.uniform(*shell)
            pts.append((cx + math.cos(a) * r * sx, cy + (e + rnd.uniform(-0.06, 0.06)) * sy, cz + math.sin(a) * r * sz))
    return pts


def skeleton(base, scaffolds, targets, r_scaffold, r_twig, rnd):
    """Limbs from the trunk top `base` out to scaffold points, then a twig from the nearest
    scaffold to every target (bent up a little at its middle). Returns the twig segments so
    winter can add snow and finer twigs on the same shape."""
    segs = []
    for sp in scaffolds:
        mid = ((base[0] + sp[0]) / 2, (base[1] + sp[1]) / 2 + 0.6, (base[2] + sp[2]) / 2)
        limb(base, mid, r_scaffold, r_scaffold * 0.8, segs=2, wobble=0.03)
        limb(mid, sp, r_scaffold * 0.8, r_scaffold * 0.55, segs=2, wobble=0.03)
        segs += [(base, mid, r_scaffold), (mid, sp, r_scaffold * 0.8)]
    for t in targets:
        sp = min(scaffolds, key=lambda q: (q[0] - t[0]) ** 2 + (q[1] - t[1]) ** 2 + (q[2] - t[2]) ** 2)
        mid = ((sp[0] * 0.55 + t[0] * 0.45), (sp[1] * 0.55 + t[1] * 0.45) + rnd.uniform(0.2, 0.8), (sp[2] * 0.55 + t[2] * 0.45))
        limb(sp, mid, r_twig, r_twig * 0.75, verts=5, segs=1)
        limb(mid, t, r_twig * 0.75, r_twig * 0.4, verts=5, segs=1)
        segs += [(sp, mid, r_twig), (mid, t, r_twig * 0.75)]
    return segs


def clusters(targets, r, rnd, cards=3, card_size=2.6, squash=0.72, core=None):
    """A leaf cluster on every twig end: a lumpy flattened clump with a few leaf sprays sticking
    out of its top and sides. `core` (center, size) adds a smaller dark mass inside the crown so
    the gaps show depth, not the sky straight through."""
    for k, t in enumerate(targets):
        rr = r * rnd.uniform(0.8, 1.2)
        clump(t, rr, sub=2, squash=(1, squash, 1), seed=rnd.randint(0, 9999), flat=0.3)
        for j in range(cards):
            a = rnd.uniform(0, 6.28); e = rnd.uniform(-0.1, 0.9)
            d = (math.cos(a) * math.cos(e), math.sin(e), math.sin(a) * math.cos(e))
            card((t[0] + d[0] * rr * 0.85, t[1] + d[1] * rr * squash * 0.85, t[2] + d[2] * rr * 0.85), d,
                 card_size * rnd.uniform(0.8, 1.15), card_size * rnd.uniform(0.8, 1.15), twist=rnd.uniform(-0.4, 0.4))
    if core:
        (c, s) = core
        clump(c, 1.0, sub=2, squash=(s[0] / 2, s[1] / 2, s[2] / 2), seed=rnd.randint(0, 999), flat=0.2)


def winterize(segs, rnd, twigs=2, twig_len=1.6):
    """Snow along the tops of the near-level limbs, and a few fine twigs off each twig end."""
    for a, b, r in segs:
        d = V(*b) - V(*a)
        if d.length > 0.5 and abs(d.normalized().y) < 0.75:
            sh = r * 0.6
            limb((a[0], a[1] + sh, a[2]), (b[0], b[1] + sh * 0.5, b[2]), r * 0.62, r * 0.3, mat='snow', verts=5, segs=1)
    for a, b, r in segs:
        if r > 0.3: continue
        d = (V(*b) - V(*a)).normalized()
        for k in range(twigs):
            e = V(d.x + rnd.uniform(-0.7, 0.7), d.y + rnd.uniform(0.0, 0.8), d.z + rnd.uniform(-0.7, 0.7)).normalized()
            L = twig_len * rnd.uniform(0.7, 1.3)
            limb(b, (b[0] + e.x * L, b[1] + e.y * L, b[2] + e.z * L), r * 0.35, 0.03, verts=4, segs=1)


# ------------------------------------------------------------------ species
def oak(winter):
    """Big and spreading: a short thick trunk, four scaffold limbs reaching wide, a broad
    domed crown of layered clusters over the kit's three leaf balls (y 13.5 to 28.5)."""
    random.seed(301)
    rnd = random.Random(301)
    kit.reset()
    roots(1.7, 6, 1)
    trunk([(0, 0, 0), (0.2, 5, 0.1), (-0.2, 9, 0.2), (0, 11.5, 0)], 1.9, 1.35)
    base = (0, 11.5, 0)
    scaffolds = [(5.5, 16.5, 2.5), (-5, 17, -3.5), (1, 19.5, -5), (-2, 18.5, 5), (0.5, 21, 0.5)]
    targets = envelope((0.5, 20.5, 0), (22, 15, 21), 34, rnd, tiers=4, bottom=-0.45)
    segs = skeleton(base, scaffolds, targets, 1.0, 0.36, rnd)
    if winter:
        winterize(segs, rnd)
        kit.export('oaktreew', OUT)
        return
    clusters(targets, 3.3, rnd, cards=3, card_size=3.2, core=((0.5, 20, 0), (14, 9, 14)))
    kit.export('oaktree', OUT)


def apple(winter):
    """An orchard tree: low trunk, an open vase of five scaffolds, a rounder crown (y 9 to 22)
    with apples hanging under the clusters."""
    random.seed(311)
    rnd = random.Random(311)
    kit.reset()
    roots(1.1, 5, 2)
    trunk([(0, 0, 0), (0.25, 4, 0), (0.1, 7, 0.2), (0, 8.5, 0)], 1.25, 0.9)
    base = (0, 8.5, 0)
    scaffolds = [(math.cos(a) * 3.4, 12.2 + (k % 2) * 0.8, math.sin(a) * 3.4)
                 for k, a in enumerate(k2 / 5 * math.pi * 2 + 0.3 for k2 in range(5))]
    targets = envelope((0.6, 15.5, 0.4), (14, 11.5, 14), 24, rnd, tiers=3, bottom=-0.5)
    segs = skeleton(base, scaffolds, targets, 0.62, 0.26, rnd)
    if winter:
        winterize(segs, rnd, twigs=3, twig_len=1.2)
        kit.export('appletreew', OUT)
        return
    clusters(targets, 2.3, rnd, cards=3, card_size=2.4, core=((0.6, 15.5, 0.4), (9, 7, 9)))
    # Apples: hung under the lower and outer clusters, big enough to read across the field.
    for k, t in enumerate(targets):
        if k % 2: continue
        for j in range(2 if k % 4 == 0 else 1):
            a = rnd.uniform(0, 6.28)
            p = (t[0] + math.cos(a) * 1.4, t[1] - 1.5 - rnd.uniform(0, 0.5), t[2] + math.sin(a) * 1.4)
            clump(p, 0.62, mat='apple', sub=2, squash=(1, 0.92, 1), seed=k * 3 + j, flat=0)
            limb((p[0], p[1] + 0.5, p[2]), (p[0] + 0.05, p[1] + 0.95, p[2]), 0.07, 0.04, verts=4, segs=1)
    kit.export('appletree', OUT)


def willow(winter):
    """By the water: a leaning trunk, six arching arms, a low crown (y 9.5 to 18.5) of
    clusters along the arms, and long strands falling from its rim nearly to the ground."""
    random.seed(321)
    rnd = random.Random(321)
    kit.reset()
    roots(1.4, 6, 3)
    trunk([(0, 0, 0), (0.6, 4, 0.2), (1.0, 8, 0), (0.7, 11, -0.2)], 1.6, 1.1)
    base = (0.7, 11, -0.2)
    scaffolds = []
    for k in range(6):
        a = k / 6 * math.pi * 2 + rnd.uniform(-0.2, 0.2)
        scaffolds.append((math.cos(a) * 5.5, 15.8 + rnd.uniform(-0.4, 0.6), math.sin(a) * 5.5))
    targets = envelope((0.3, 14.5, -0.1), (19, 8, 19), 22, rnd, tiers=2, bottom=-0.2, shell=(0.6, 0.95))
    segs = skeleton(base, scaffolds, targets, 0.7, 0.28, rnd)
    rim = []
    for k in range(60):
        a = k / 60 * math.pi * 2 + rnd.uniform(-0.05, 0.05)
        r = rnd.uniform(6.2, 9.0)
        rim.append((a, r, (math.cos(a) * r, 14.6 - (r - 6) * 0.55 + rnd.uniform(-0.3, 0.3), math.sin(a) * r)))
    if winter:
        winterize(segs, rnd, twigs=1, twig_len=1.2)
        for a, r, top in rim[::2]:
            L = rnd.uniform(6, 11)
            limb(top, (top[0] * 1.08, top[1] - L, top[2] * 1.08), 0.1, 0.04, verts=4, segs=2, wobble=0.03)
        kit.export('willowtreew', OUT)
        return
    clusters(targets, 2.8, rnd, cards=2, card_size=3.0, squash=0.6, core=((0.3, 14.3, -0.1), (12, 5, 12)))
    for a, r, top in rim:
        strip(top, rnd.uniform(7, 12.5), rnd.uniform(1.1, 1.8), (math.cos(a), 0, math.sin(a)), segs=6, curl=0.08, cross=True, sway=rnd.uniform(-0.05, 0.05))
    kit.export('willowtree', OUT)


# ------------------------------------------------------------------ far trees (cheap: seen from 150+ studs)
def rim():
    """Round broadleaf: a crown of five lumpy clumps on a forked trunk."""
    random.seed(331)
    kit.reset()
    limb((0, -0.5, 0), (0, 12, 0), 1.7, 1.1, verts=6, segs=2)
    limb((0, 11, 0), (3.5, 16, 2), 0.9, 0.5, verts=5, segs=1)
    limb((0, 11, 0), (-3, 17, -2.5), 0.9, 0.5, verts=5, segs=1)
    clump((0, 20, 0), 1.0, sub=2, squash=(9, 7, 9), seed=1)
    clump((5, 16.5, 3), 1.0, sub=2, squash=(6, 5, 6), seed=2)
    clump((-4, 17.5, -3.5), 1.0, sub=2, squash=(5.5, 4.8, 5.5), seed=3)
    clump((-1, 15, 5), 1.0, sub=2, squash=(4.6, 4, 4.6), seed=4)
    clump((3, 23.5, -2), 1.0, sub=2, squash=(5, 4, 5), seed=5)
    clump((0, 21.3, 0), 1.0, mat='snow', sub=2, squash=(8.4, 6.4, 8.4), seed=1, flat=0.9)
    kit.export('rimtree', OUT)


def rimpine():
    """Conifer: six stacked drooping skirts of foliage narrowing to a spire, snow on each."""
    random.seed(341)
    kit.reset()
    limb((0, -0.5, 0), (0, 27, 0), 1.3, 0.3, verts=6, segs=2)
    for k in range(6):
        y = 5 + k * 3.6
        r = 8.5 - k * 1.25
        bm = bmesh.new()
        n = 12
        top = bm.verts.new(rb(0, y + 4.2, 0))
        ring = []
        for j in range(n):
            a = j / n * math.pi * 2 + k * 0.4
            rr = r * (1 + 0.12 * math.sin(j * 2.7 + k))
            ring.append(bm.verts.new(rb(math.cos(a) * rr, y - 0.6 * (j % 2), math.sin(a) * rr)))
        for j in range(n): bm.faces.new((top, ring[j], ring[(j + 1) % n]))
        bm.faces.new(list(reversed(ring)))
        o = kit._obj(bm, 'leaves')
        smooth(o)
        bm = bmesh.new()
        top = bm.verts.new(rb(0, y + 4.35, 0))
        ring = [bm.verts.new(rb(math.cos(j / n * math.pi * 2 + k * 0.4) * r * 0.55, y + 2.0, math.sin(j / n * math.pi * 2 + k * 0.4) * r * 0.55)) for j in range(n)]
        for j in range(n): bm.faces.new((top, ring[j], ring[(j + 1) % n]))
        kit._obj(bm, 'snow')
    kit.export('rimpine', OUT)


def rimpoplar():
    """Tall narrow column: a slim trunk inside a stack of upright clumps."""
    random.seed(351)
    kit.reset()
    limb((0, -0.5, 0), (0, 8, 0), 1.0, 0.7, verts=6, segs=1)
    for k, (y, r, h) in enumerate(((10.5, 3.4, 9), (14.5, 4.0, 10), (18.5, 4.0, 10), (22.5, 3.3, 9), (26.5, 2.4, 7.5), (29.5, 1.4, 4))):
        clump((math.sin(k * 2.1) * 0.45, y, math.cos(k * 1.7) * 0.45), 1.0, sub=2, squash=(r, h / 2, r * 0.9), seed=20 + k, flat=0.1)
    clump((0, 29.6, 0), 1.0, mat='snow', sub=2, squash=(1.3, 1.6, 1.2), seed=20, flat=0.9)
    clump((0.3, 25.9, 0.3), 1.0, mat='snow', sub=2, squash=(2.3, 2.2, 2.1), seed=21, flat=0.9)
    kit.export('rimpoplar', OUT)


if __name__ == '__main__':
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    jobs = {'oaktree': lambda: oak(False), 'oaktreew': lambda: oak(True), 'appletree': lambda: apple(False),
            'appletreew': lambda: apple(True), 'willowtree': lambda: willow(False), 'willowtreew': lambda: willow(True),
            'rimtree': rim, 'rimpine': rimpine, 'rimpoplar': rimpoplar}
    for name in (argv or jobs.keys()):
        jobs[name]()
