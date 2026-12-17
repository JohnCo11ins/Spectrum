"""
Wear (map objects plan 8.03): weathering laid over a finished building before export, so the
farm looks lived in. Moss and weeds creeping round the foot, rust bleeding down from iron and
seams, and chipped paint showing bare boards. Each takes the building's own measurements.
"""
import math, random
import bmesh
import kit
from kit import box, plank, deform

def _blob(x, y, z, r, mat, flat=0.5):
    bm = bmesh.new(); bmesh.ops.create_icosphere(bm, subdivisions=1, radius=1.0)
    o = kit._obj(bm, mat)
    deform([o], lambda px, py, pz: (x + px * r * 1.4, y + max(-0.1, py) * r * flat, z + pz * r * 1.4))
    for p in o.data.polygons: p.use_smooth = True
    return o

def moss_rect(cx, cz, hx, hz, n, seed, y=0.0, gaps=()):
    """Moss clumps along the foot of a rectangle; `gaps` are (x0, x1, side) stretches to skip
    (doorways) on the -Z (side -1) or +Z (side 1) face."""
    rnd = random.Random(seed)
    k = 0
    while k < n:
        k += 1
        if rnd.random() < hx / (hx + hz):
            side = rnd.choice((-1, 1)); x = cx + rnd.uniform(-hx, hx); z = cz + side * (hz + 0.3)
            if any(a <= x - cx <= b and s == side for a, b, s in gaps): continue
        else:
            x = cx + rnd.choice((-1, 1)) * (hx + 0.3); z = cz + rnd.uniform(-hz, hz)
        _blob(x, y + 0.05, z, rnd.uniform(0.35, 0.8), 'moss')

def moss_circle(r, n, seed, y=0.0, gap=None):
    """Moss round a round foot; `gap` (angle, width) leaves the doorway clear."""
    rnd = random.Random(seed)
    for k in range(n):
        a = rnd.uniform(0, math.pi * 2)
        if gap and abs((a - gap[0] + math.pi) % (2 * math.pi) - math.pi) < gap[1]: continue
        rr = r + rnd.uniform(0.1, 0.5)
        _blob(math.cos(a) * rr, y + 0.05, math.sin(a) * rr, rnd.uniform(0.35, 0.8), 'moss')

def rust_runs(points, seed, length=(1.5, 4.0), mat='rust'):
    """Rust streaks running down a wall from each (x, y, z, nx, nz): a thin strip on the face,
    widest where it starts."""
    rnd = random.Random(seed)
    for (x, y, z, nx, nz) in points:
        L = rnd.uniform(*length)
        w = rnd.uniform(0.25, 0.55)
        o = box((w, L, 0.03), (0, -L / 2, 0), mat, bevel=0)
        a = math.atan2(nx, nz)
        deform([o], lambda px, py, pz, a=a: (x + (px * (1 - 0.6 * (-py / L))) * math.cos(a) + pz * math.sin(a) + nx * 0.06,
                                              y + py,
                                              z - (px * (1 - 0.6 * (-py / L))) * math.sin(a) + pz * math.cos(a) + nz * 0.06))

def chips(face_points, seed, mat='boards_raw'):
    """Chipped paint: little ragged patches of bare wood on painted faces, each at
    (x, y, z, nx, nz, size)."""
    rnd = random.Random(seed)
    for (x, y, z, nx, nz, s) in face_points:
        n = rnd.randint(5, 7)
        pts = []
        for k in range(n):
            a = k / n * math.pi * 2
            r = s * rnd.uniform(0.5, 1.0)
            pts.append((math.cos(a) * r, math.sin(a) * r * 0.7))
        o = kit.prism(pts, -0.015, 0.015, mat, bevel=0)
        a = math.atan2(nx, nz)
        deform([o], lambda px, py, pz, a=a: (x + px * math.cos(a) + pz * math.sin(a) + nx * 0.04, y + py, z - px * math.sin(a) + pz * math.cos(a) + nz * 0.04))

def scatter_face(rnd, n, x0, x1, y0, y1, fixed, axis, normal, smin=0.25, smax=0.6):
    """n random (x, y, z, nx, nz, size) points on a vertical face: along X (axis 'x', z fixed)
    or along Z (axis 'z', x fixed), facing `normal` (+1/-1)."""
    out = []
    for k in range(n):
        u = rnd.uniform(x0, x1); v = rnd.uniform(y0, y1)
        if axis == 'x': out.append((u, v, fixed, 0, normal, rnd.uniform(smin, smax)))
        else: out.append((fixed, v, u, normal, 0, rnd.uniform(smin, smax)))
    return out
