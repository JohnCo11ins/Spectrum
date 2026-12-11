"""
The rowboat at the dock (object overhaul 5.05): run `blender -b --python art/props/rowboat.py`.
Matches the boat in buildPond() (scenery.ts), around its CFrame: floor 4.4 x 10 at y 0, sides at
x +-2.2 up to y 1.6, transom at z 5, the bow out to z -7.5, a thwart at y 1, an oar along
the right. "paint" is the hull's blue (tinted in game).

Why: a quiet detail people find at the pond; the old one is an open box. A real clinker hull:
overlapping painted strakes sweeping up to a pointed stem, a white gunwale, a transom, ribs
and floorboards inside, two thwarts, rowlocks with a pair of oars shipped, a painter rope to
the bow ring and a coil of it in the bottom.
"""
import sys, os, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
import kit
from kit import box, cylinder, plank, prism, deform

kit.reset()
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'out')

def last():
    return bpy.context.scene.objects[-1]

def smooth(o):
    for p in o.data.polygons: p.use_smooth = True

def half_width(z, y):
    """Hull half-beam at length z (bow at -7.5, transom at 5) and height y (0 keel .. 1.7)."""
    t = (z + 7.5) / 12.5                       # 0 at the stem, 1 at the transom
    plan = math.sin(min(1.0, t * 1.6) * math.pi / 2) * (1 - 0.15 * max(0, t - 0.75) / 0.25)
    flare = 0.75 + 0.25 * (y / 1.7)
    return 2.25 * plan * flare

def sheer(z):
    """Top of the side: rising toward the bow."""
    t = (z + 7.5) / 12.5
    return 1.6 + 0.6 * (1 - t) ** 2

# Strakes: four overlapping planks a side, each a lofted strip following the hull.
for side in (-1, 1):
    for k in range(4):
        y0, y1 = k * 0.42, k * 0.42 + 0.5
        f = box((0.12, 1, 12.5), (0, 0.5, -1.25), 'paint', segs=1)
        bpy.ops.object.select_all(action='DESELECT')
        # Subdivide along z so it can bend.
        o = last()
        import bmesh
        bm = bmesh.new(); bm.from_mesh(o.data)
        bmesh.ops.subdivide_edges(bm, edges=[e for e in bm.edges if abs((e.verts[0].co - e.verts[1].co).length) > 5], cuts=24)
        bm.to_mesh(o.data); bm.free()
        def strake(x, y, z, y0=y0, y1=y1, side=side, k=k):
            t = (y - 0) / 1.0
            hy = y0 + (y1 - y0) * t
            lift = (sheer(z) - 1.6) * (hy / 1.7)
            yy = hy + lift
            w = half_width(z, hy) + (0.06 if x > 0 else 0) - k * 0.0
            return (side * w, yy, z)
        deform([o], strake)
        smooth(o)
# Gunwale (white) along the sheer, as short planks.
for side in (-1, 1):
    zs = [-7.3 + i * 0.6 for i in range(21)] + [5.0]
    for a, b in zip(zs, zs[1:]):
        a, b = a - 0.06, min(5.0, b + 0.06)
        pa = (side * (half_width(a, 1.7) + 0.05), sheer(a) + 0.05, a)
        pb = (side * (half_width(b, 1.7) + 0.05), sheer(b) + 0.05, b)
        plank(pa, pb, 0.22, 0.16, 'trim_white', up=(0, 1, 0))
# Stem post and transom.
plank((0, 0.0, -7.2), (0, sheer(-7.5) + 0.25, -7.65), 0.3, 0.3, 'timber_dark', up=(1, 0, 0))
pts = [(-1.65, 0.1), (1.65, 0.1), (1.95, 1.65), (-1.95, 1.65)]
prism(pts, 4.9, 5.1, 'paint', bevel=0.05)
box((4.0, 0.16, 0.24), (0, 1.72, 5.02), 'trim_white', bevel=0.04)
# Keel and floorboards, ribs.
box((0.3, 0.25, 12.2), (0, 0.0, -1.2), 'timber_dark', bevel=0.05)
for k in range(5):
    box((0.7, 0.1, 7.5), (-1.4 + k * 0.7, 0.25, 0.4), 'boards_raw', bevel=0.02)
for z in (-4.5, -2.5, -0.5, 1.5, 3.5):
    for side in (-1, 1):
        w = half_width(z, 0.9)
        plank((side * half_width(z, 0.1) * 0.95, 0.2, z), (side * (w - 0.08), sheer(z) - 0.05, z), 0.14, 0.12, 'boards_raw', up=(0, 0, 1))
# Thwarts (the kit's seat at y 1, z 0, and one in the stern).
box((2 * half_width(0, 1.0) - 0.1, 0.2, 1.3), (0, 1.0, 0), 'boards_raw', bevel=0.04)
box((2 * half_width(3.6, 1.0) - 0.1, 0.2, 1.1), (0, 1.0, 3.6), 'boards_raw', bevel=0.04)
# Rowlocks and a pair of oars shipped along the sides.
for side in (-1, 1):
    x = side * (half_width(0.6, 1.7) + 0.1)
    cylinder(0.06, 0.4, (x, sheer(0.6) + 0.25, 0.6), 'brass', verts=6)
    plank((side * 1.3, 1.35, 4.2), (side * 1.45, 1.75, -1.8), 0.14, 0.14, 'timber_dark', up=(0, 1, 0))
    box((0.08, 0.45, 1.8), (side * 1.46, 1.8, -2.6), 'timber_dark', rot=(0.05, 0, 0), bevel=0.03)
# Bow ring and a coil of rope.
cylinder(0.14, 0.06, (0, sheer(-7.5) - 0.1, -7.62), 'iron', axis='Z', verts=10)
for k in range(3):
    cylinder(0.5 - k * 0.12, 0.12, (0.9, 0.38 + k * 0.1, -3.5), 'burlap', verts=14, bevel=0.05)

kit.export('rowboat', OUT)
