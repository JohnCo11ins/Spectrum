"""
Tall evergreens (Dec 2026, asked for after map objects phase 4): run
`blender -b --python art/props/evergreens.py [-- names...]`.
Matches tree() in scenery.ts for TREE.spruce and TREE.pine:
  spruce / sprucew      a tall narrow spruce, about 50 studs: a flared trunk with dead stubs low
                        down, then 18 whorls of drooping fronds that sag and flick up at the tip,
                        narrowing to a leader spire; a dark core inside so gaps show depth.
                        Winter keeps every needle and lays snow along the top of each frond.
  tallpine / tallpinew  a Scots pine, about 46 studs: a long bare trunk with a gentle lean and
                        broken stubs, then a few crooked limbs carrying flat-topped pads of
                        needles with tufts round their edges. Winter adds a snow pad on each.
Materials: bark; needles (conifer needle sprays, tinted in the game); snow.

Why: the far tree line already had a small pine, but nothing in the playable map was tall or
evergreen. Big conifers give the farm a skyline, cover that lasts all year, and in winter they
are the only green left on the map.
"""
import sys, os, math, random
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy, bmesh
from mathutils import Vector
import kit
from kit import rb

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'out')

from flora import *


def tube(stations, mat, tip=True):
    """A closed tube through `stations`: each (centre, side, up, half_width, half_thick).
    Its cross-section is a diamond with a raised ridge on top, so a frond has body from every
    side for 8 triangles a segment; `tip` pinches the last station to a point."""
    bm = bmesh.new()
    rings = []
    for k, (c, side, up, w, th) in enumerate(stations):
        if tip and k == len(stations) - 1:
            v = bm.verts.new(rb(c.x, c.y, c.z)); rings.append([v] * 4); continue
        pts = [c - side * w - up * th * 0.4, c + up * th, c + side * w - up * th * 0.4, c - up * th * 0.8]
        rings.append([bm.verts.new(rb(p.x, p.y, p.z)) for p in pts])
    for a, b in zip(rings, rings[1:]):
        for j in range(4):
            q = [a[j], a[(j + 1) % 4], b[(j + 1) % 4], b[j]]
            uniq = []
            for v in q:
                if v not in uniq: uniq.append(v)
            if len(uniq) >= 3: bm.faces.new(uniq)
    bm.faces.new(list(reversed(rings[0])))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    o = kit._obj(bm, mat)
    smooth(o)
    return o


def frond(base, ang, L, W, droop, rnd, snowy, segs=6, lift=0.0):
    """One spruce branch: out from the trunk, sagging, then the tip turning up; wide in the
    middle with a ragged edge (every other station narrower) and a little roll."""
    out = V(math.cos(ang), 0, math.sin(ang))
    roll = rnd.uniform(-0.25, 0.25)
    side0 = V(0, 1, 0).cross(out).normalized()
    up0 = V(0, 1, 0)
    side = (side0 * math.cos(roll) + up0 * math.sin(roll)).normalized()
    up = out.cross(side).normalized()
    if up.y < 0: up = -up
    st, sn = [], []
    for s in range(segs + 1):
        t = s / segs
        y = -droop * L * t * t + 0.45 * droop * L * t ** 4 + lift * L * t
        c = V(*base) + out * L * t * (1 - 0.08 * t) + V(0, y, 0)
        w = W * (0.25 + 0.85 * math.sin(math.pi * min(1, 0.15 + t * 0.95))) * (0.84 if s % 2 else 1.0)
        th = W * 0.16 * (1 - 0.6 * t) + 0.05
        st.append((c, side, up, w, th))
        if 0 < s < segs:
            sn.append((c + up * (th * 0.9), side, up, w * 0.62, th * 0.35))
    tube(st, 'needles')
    if snowy and len(sn) >= 3:
        tube(sn[:-1] + [sn[-1]], 'snow')


def spruce(winter):
    rnd = random.Random(401)
    kit.reset()
    H = 50.0
    roots(1.5, 6, 4)
    trunk([(0, 0, 0), (0.1, 12, 0.05), (0, 30, 0), (0, H - 1, 0)], 1.7, 0.18)
    # Dead stubs on the bare lower trunk.
    for k in range(5):
        a = rnd.uniform(0, 6.28); y = rnd.uniform(3.5, 7.5)
        L = rnd.uniform(1.2, 2.6)
        limb((0, y, 0), (math.cos(a) * L, y - 0.3, math.sin(a) * L), 0.2, 0.06, verts=5, segs=1)
    # A dark core so you don't see sky through the middle.
    bm = bmesh.new(); n = 10
    top = bm.verts.new(rb(0, H - 2, 0))
    ring = [bm.verts.new(rb(math.cos(j / n * 6.283) * 4.2, 8.5, math.sin(j / n * 6.283) * 4.2)) for j in range(n)]
    for j in range(n): bm.faces.new((top, ring[j], ring[(j + 1) % n]))
    bm.faces.new(list(reversed(ring)))
    smooth(kit._obj(bm, 'needles'))
    whorls = 20
    golden = 2.39996
    a0 = 0.0
    for k in range(whorls):
        f = k / (whorls - 1)
        y = 8.5 + f * (H - 12.5) + rnd.uniform(-0.3, 0.3)
        R = (11.0 * (1 - f) ** 0.95 + 1.3) * rnd.uniform(0.92, 1.08)
        n = 8 if f < 0.45 else (7 if f < 0.75 else 5)
        if f > 0.9: n = 4
        a0 += golden
        for j in range(n):
            ang = a0 + j / n * 6.283 + rnd.uniform(-0.2, 0.2)
            L = R * rnd.uniform(0.85, 1.1)
            frond((0, y, 0), ang, L, max(0.8, L * 0.4), 0.42 - 0.24 * f, rnd, winter, segs=5 if L > 4 else 3)
    # Leader spire with a last few short fronds pointing up.
    limb((0, H - 4, 0), (0, H + 2.5, 0), 0.4, 0.04, mat='needles', verts=6, segs=2)
    for j in range(4):
        frond((0, H - 2.5, 0), j * 1.57 + 0.4, 1.8, 0.5, -0.1, rnd, winter, segs=3, lift=0.9)
    kit.export('sprucew' if winter else 'spruce', OUT)


def pad(c, r, rnd, winter):
    """A flat-topped pad of pine needles with tufts sticking out round its rim."""
    clump(c, r, mat='needles', sub=2, squash=(1, 0.5, 1), seed=rnd.randint(0, 9999), flat=0.5)
    n = 6
    off = rnd.uniform(0, 6.28)
    for j in range(n):
        a = off + j / n * 6.283 + rnd.uniform(-0.2, 0.2)
        frond((c[0] + math.cos(a) * r * 0.55, c[1] - r * 0.05, c[2] + math.sin(a) * r * 0.55), a, r * 0.8, r * 0.28,
              0.12, rnd, False, segs=3, lift=0.2)
    if winter:
        clump((c[0], c[1] + r * 0.4, c[2]), r * 0.8, mat='snow', sub=2, squash=(1, 0.2, 1), seed=rnd.randint(0, 9999), flat=0.9)


def tallpine(winter):
    rnd = random.Random(431)
    kit.reset()
    roots(1.3, 5, 7)
    path = [(0, 0, 0), (0.3, 10, 0.2), (0.9, 22, 0.4), (1.6, 32, 0.5), (2.0, 38, 0.3)]
    trunk(path, 1.45, 0.45)
    for k in range(7):
        a = rnd.uniform(0, 6.28); y = rnd.uniform(9, 28)
        x = 0.3 + (y / 38) * 1.6
        L = rnd.uniform(1.0, 2.4)
        limb((x, y, 0.3), (x + math.cos(a) * L, y - 0.2, 0.3 + math.sin(a) * L), 0.18, 0.06, verts=5, segs=1)
    top = (2.0, 38, 0.3)
    arms = [((-8, 32, 2.5), 4.2), ((9, 34, -3.5), 4.4), ((-3.5, 36.5, -8), 3.9), ((5, 38, 7.5), 4.0), ((-7.5, 40, -1.5), 3.6), ((3, 43, -2), 3.8), ((10, 40, 2), 3.2), ((-1, 39, 4), 3.4)]
    for (p, r) in arms:
        fy = 22 + (p[1] - 33) * 1.6
        fx = 0.3 + (fy / 38) * 1.6
        start = (fx, min(fy, 38), 0.35)
        mid = ((start[0] + p[0]) / 2, (start[1] + p[1]) / 2 + 1.2 + rnd.uniform(-0.5, 0.5), (start[2] + p[2]) / 2)
        limb(start, mid, 0.42, 0.32, segs=2, wobble=0.04)
        limb(mid, p, 0.32, 0.18, segs=2, wobble=0.04)
        pad((p[0], p[1] + 0.4, p[2]), r, rnd, winter)
        # Smaller pads off the limb: one at its middle, one just past the tip, so each limb
        # carries a layered cloud of needles, not a single plate.
        pad((mid[0], mid[1] + 0.5, mid[2]), r * 0.7, rnd, winter)
        ex = V(p[0] - mid[0], 0, p[2] - mid[2]).normalized()
        pad((p[0] + ex.x * r * 0.7, p[1] + 1.2, p[2] + ex.z * r * 0.7), r * 0.6, rnd, winter)
    limb(path[-2], (2.4, 44, 0.0), 0.45, 0.2, segs=2)
    pad((2.4, 44.6, 0.0), 3.6, rnd, winter)
    kit.export('tallpinew' if winter else 'tallpine', OUT)


if __name__ == '__main__':
    jobs = {'spruce': lambda: spruce(False), 'sprucew': lambda: spruce(True),
            'tallpine': lambda: tallpine(False), 'tallpinew': lambda: tallpine(True)}
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    for name in (argv or list(jobs)):
        jobs[name]()
