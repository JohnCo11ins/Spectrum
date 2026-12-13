"""
Laid stone for the farm tracks: run `blender -b --python art/props/paths.py`.

  flags1 .. flags6   a cluster of flagstones about 4.6 studs across, fitted together like crazy
                     paving: irregular stones with small dirt joints, bevelled edges, each a little
                     tilted and at its own height. Ground at y 0 (the stones sink 0.4 below it so a
                     slope never shows a gap). The stones are split over three materials, "rock",
                     "stonea" and "stoneb", all the painted rock texture, so the game can give
                     them three tints and no two neighbours look the same.

The game packs these along every dirt track (scenery.ts buildFlagstones): turned at random, sized
0.85 to 1.2, so the track reads as a path someone laid, with dirt showing between the stones.
"""
import sys, os, math, random
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bmesh
import kit
from kit import rb

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'out')
kit.TILE.update({'stonea': (6.0, 6.0), 'stoneb': (6.0, 6.0)})
MATS = ('rock', 'stonea', 'stoneb')


def clip(poly, nx, nz, d):
    """Keep the part of a polygon where x*nx + z*nz <= d."""
    out = []
    n = len(poly)
    for i in range(n):
        a, b = poly[i], poly[(i + 1) % n]
        da = a[0] * nx + a[1] * nz - d
        db = b[0] * nx + b[1] * nz - d
        if da <= 0: out.append(a)
        if (da < 0) != (db < 0):
            t = da / (da - db)
            out.append((a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t))
    return out


def inset(poly, by):
    """Pull every corner towards the middle, so neighbouring stones leave a joint."""
    cx = sum(p[0] for p in poly) / len(poly)
    cz = sum(p[1] for p in poly) / len(poly)
    out = []
    for x, z in poly:
        dx, dz = x - cx, z - cz
        r = math.hypot(dx, dz)
        k = max(0.0, (r - by) / r) if r > 1e-6 else 0
        out.append((cx + dx * k, cz + dz * k))
    return out, (cx, cz)


def area(poly):
    s = 0.0
    for i in range(len(poly)):
        a, b = poly[i], poly[(i + 1) % len(poly)]
        s += a[0] * b[1] - b[0] * a[1]
    return abs(s) / 2


def slab(poly, top, tilt, mat, rnd):
    """One flagstone: the outline extruded from 0.4 below ground to `top`, its top tilted a
    touch, a soft bevel round every edge and a slight dome so light rolls over it."""
    bm = bmesh.new()
    (tx, tz) = tilt
    cx = sum(p[0] for p in poly) / len(poly)
    cz = sum(p[1] for p in poly) / len(poly)
    lo = [bm.verts.new(rb(x, -0.4, z)) for x, z in poly]
    hi = [bm.verts.new(rb(x, top + (x - cx) * tx + (z - cz) * tz, z)) for x, z in poly]
    bm.faces.new(list(reversed(lo)))
    cap = bm.faces.new(hi)
    n = len(poly)
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new([lo[i], lo[j], hi[j], hi[i]])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bmesh.ops.bevel(bm, geom=list(bm.edges), offset=0.1, segments=1, affect='EDGES', profile=0.5, clamp_overlap=True)
    # A low dome on the top face: poke its middle up a little.
    tops = [f for f in bm.faces if f.normal.z > 0.9]
    if tops:
        big = max(tops, key=lambda f: f.calc_area())
        r = bmesh.ops.poke(bm, faces=[big])
        for v in r['verts']: v.co.z += 0.05 + rnd.uniform(0, 0.04)
    return kit._obj(bm, mat)


def cluster(seed):
    rnd = random.Random(seed)
    R = 2.3
    # A ragged round outline.
    ring = []
    for k in range(18):
        a = k / 18 * math.tau
        r = R * (0.88 + 0.16 * rnd.random())
        ring.append((math.cos(a) * r, math.sin(a) * r))
    # Stone middles scattered with a minimum gap (no rosette): big and small stones mixed.
    seeds = []
    for _ in range(400):
        a = rnd.random() * math.tau
        r = math.sqrt(rnd.random()) * (R - 0.3)
        p = (math.cos(a) * r, math.sin(a) * r)
        gap = rnd.uniform(1.05, 1.5)
        if all(math.hypot(p[0] - q[0], p[1] - q[1]) > gap for q in seeds):
            seeds.append(p)
        if len(seeds) >= 9: break
    made = 0
    for i, (sx, sz) in enumerate(seeds):
        poly = list(ring)
        for j, (ox, oz) in enumerate(seeds):
            if i == j: continue
            nx, nz = ox - sx, oz - sz
            mx, mz = (ox + sx) / 2, (oz + sz) / 2
            poly = clip(poly, nx, nz, mx * nx + mz * nz)
            if len(poly) < 3: break
        if len(poly) < 3 or area(poly) < 0.35: continue
        poly, _ = inset(poly, rnd.uniform(0.08, 0.14))
        top = rnd.uniform(0.16, 0.3)
        tilt = (rnd.uniform(-0.04, 0.04), rnd.uniform(-0.04, 0.04))
        slab(poly, top, tilt, MATS[(i + seed) % 3] if rnd.random() > 0.2 else rnd.choice(MATS), rnd)
        made += 1
    return made


for n in range(1, 7):
    random.seed(700 + n)
    kit.reset()
    print('flags%d: %d stones' % (n, cluster(700 + n)))
    kit.export('flags%d' % n, OUT)
