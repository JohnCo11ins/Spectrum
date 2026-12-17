"""
The silo (object overhaul, phase 3): a galvanised grain bin on a concrete plinth, matching the
kit's silo in kits.ts at scale 1 (radius 9, wall top 48, catwalk at 46, ladder at +Z, foot
hatch at -Z), so collisions stay the kit's and the game scales the model with the prop.

Why each piece (see the plan): corrugated sheet with bolted laps and vertical stiffeners reads
as a real bin and breaks up the big plain cylinder; a ribbed, domed roof with a vent and a
roof hatch gives the silhouette a crown; rust run-off hanging from the top and from each ring,
and dirt at the foot, age it; tread-plate catwalk on brackets, round-pipe rails and a caged
steel ladder replace square sticks; a fill pipe up the side adds a line that says "working farm".

Run: blender -b --python art/props/silo.py
"""
import sys, os, math, random
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bmesh
from mathutils import Vector
import kit
from kit import box, cylinder, plank, ring, tube, deform, rb

random.seed(6)
kit.reset()
R = 9.0          # wall radius
H = 48.0         # wall top
Y0 = 1.5         # top of the plinth
DOME_H = 6.3
DECK_Y = 46.0
DR = R + 3.2     # deck radius

# ---- plinth: a concrete ring footing, a little wider at the bottom
ring(0, R + 1.5, -0.5, Y0 - 0.25, 'concrete', verts=40)
ring(0, R + 1.25, Y0 - 0.25, Y0, 'concrete', verts=40)

# ---- wall: corrugated sheet, cut along its height so it can carry a few soft dents
wall = tube(R, Y0, H, 'galv', verts=64, ycuts=24, caps=False)
dents = [(random.uniform(0, 2 * math.pi), random.uniform(6, 40), random.uniform(0.12, 0.25)) for _ in range(5)]
def dent(x, y, z):
    a = math.atan2(z, x); r = math.hypot(x, z)
    if r < R - 0.01: return (x, y, z)
    push = 0.0
    for (da, dy, depth) in dents:
        d = math.hypot((math.atan2(math.sin(a - da), math.cos(a - da))) * R / 3.0, (y - dy) / 4.0)
        push += depth * max(0.0, 1 - d) ** 2
    k = (r - push) / r
    return (x * k, y, z * k)
deform([wall], dent)
# A lid inside the top of the wall (the dome covers it) and a floor at the bottom.
tube(R - 0.05, H - 0.2, H - 0.1, 'sheet_steel', verts=32, ycuts=1)

# ---- stiffener rings (old kit: every 8 studs from 4) and vertical stiffeners with bolts
for i in range(6):
    y = 4 + i * 8
    ring(R - 0.02, R + 0.28, y - 0.28, y + 0.28, 'iron', verts=64)
for k in range(12):
    a = (k + 0.5) * 2 * math.pi / 12
    if abs(math.atan2(math.sin(a - math.pi / 2), math.cos(a - math.pi / 2))) < 0.3:
        continue  # leave the ladder's line clear
    x, z = math.cos(a) * (R + 0.12), math.sin(a) * (R + 0.12)
    box((0.7, H - Y0 - 0.4, 0.3), (x, (Y0 + H) / 2, z), 'sheet_steel', rot=(0, -a + math.pi / 2, 0), bevel=0.08)
# Eave band where the wall meets the roof.
ring(R - 0.05, R + 0.45, H - 0.7, H + 0.05, 'sheet_steel', verts=64)

# ---- domed roof: an ellipsoid cap with 16 raised ribs, a vent and a roof hatch
bm = bmesh.new()
segs, rows = 64, 14
verts = []
for j in range(rows + 1):
    t = j / rows * (math.pi / 2)
    rr = (R + 0.35) * math.cos(t); yy = H + DOME_H * math.sin(t)
    if j == rows:
        verts.append([bm.verts.new(rb(0, yy, 0))])
        break
    verts.append([bm.verts.new(rb(rr * math.cos(2 * math.pi * i / segs), yy, rr * math.sin(2 * math.pi * i / segs))) for i in range(segs)])
for j in range(rows):
    lo, hi = verts[j], verts[j + 1]
    for i in range(segs):
        i2 = (i + 1) % segs
        if len(hi) == 1: bm.faces.new([lo[i], lo[i2], hi[0]])
        else: bm.faces.new([lo[i], lo[i2], hi[i2], hi[i]])
bm.faces.new(list(reversed(verts[0])))
bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
kit._obj(bm, 'sheet_steel')

def dome_pt(t, a, lift=0.0):
    rr = (R + 0.35 + lift) * math.cos(t); yy = H + (DOME_H + lift) * math.sin(t)
    return (rr * math.cos(a), yy, rr * math.sin(a))
for k in range(16):
    a = k * 2 * math.pi / 16
    steps = 7
    for s in range(steps):
        t0 = s / steps * 1.32; t1 = (s + 1) / steps * 1.32
        p0 = dome_pt(t0, a, 0.08); p1 = dome_pt(t1, a, 0.08)
        out = (math.cos(a), 0, math.sin(a))
        plank(p0, p1, 0.35, 0.22, 'sheet_steel', up=(-math.sin(a), 0, math.cos(a)), bevel=0.06)
# Vent: a short drum with a conical rain cap on three legs.
vy = H + DOME_H
cylinder(1.4, 0.8, (0, vy + 0.2, 0), 'sheet_steel', verts=24, bevel=0.08)
cylinder(1.0, 1.4, (0, vy + 1.1, 0), 'galv', verts=24, bevel=0.05)
bm = bmesh.new()
bmesh.ops.create_cone(bm, cap_ends=True, segments=24, radius1=2.0, radius2=0.25, depth=1.0)
cone = kit._obj(bm, 'sheet_steel')
cone.location = rb(0, vy + 2.6, 0)
for k in range(3):
    a = k * 2 * math.pi / 3
    box((0.15, 0.9, 0.15), (math.cos(a) * 0.95, vy + 2.0, math.sin(a) * 0.95), 'iron', bevel=0.03)
# Roof hatch at the top of the ladder side: a lid lying on the slope, hinged uphill.
t = 0.55; a = math.pi / 2
hx, hy, hz = dome_pt(t, a, 0.2)
box((2.6, 0.25, 2.4), (hx, hy, hz), 'sheet_steel', rot=(-(math.pi / 2 - t) * 0.55, 0, 0), bevel=0.08)
box((0.3, 0.3, 1.2), (hx, hy + 0.35, hz - 1.0), 'iron', rot=(-(math.pi / 2 - t) * 0.55, 0, 0), bevel=0.06)

# ---- foot hatch at -Z: a steel door in a heavy frame, hinges and a latch
fz = -(R + 0.1)
for (sx, sy, x, y) in ((0.5, 5.3, -1.8, 3.9), (0.5, 5.3, 1.8, 3.9), (4.1, 0.5, 0, 6.5), (4.1, 0.5, 0, 1.4)):
    box((sx, sy, 0.6), (x, y, fz), 'iron', bevel=0.1)
box((3.0, 4.5, 0.25), (0, 3.95, fz - 0.2), 'sheet_steel', bevel=0.06)
for y in (2.4, 5.5):
    box((1.2, 0.35, 0.3), (-1.5, y, fz - 0.35), 'iron', bevel=0.05)
box((0.3, 1.0, 0.3), (1.05, 3.9, fz - 0.4), 'iron', bevel=0.06)

# ---- catwalk: tread-plate ring deck with a toe board, brackets under, round-pipe rails
ring(R - 0.05, DR, DECK_Y - 0.2, DECK_Y + 0.2, 'plate', verts=64)
ring(DR - 0.15, DR, DECK_Y + 0.2, DECK_Y + 0.7, 'iron', verts=64)
for k in range(12):
    a = (k + 0.5) * 2 * math.pi / 12
    c, s = math.cos(a), math.sin(a)
    plank((c * (R + 0.2), DECK_Y - 3.4, s * (R + 0.2)), (c * (DR - 0.4), DECK_Y - 0.25, s * (DR - 0.4)), 0.35, 0.35, 'iron', up=(-s, 0, c), bevel=0.06)
    plank((c * (R + 0.2), DECK_Y - 0.35, s * (R + 0.2)), (c * (DR - 0.2), DECK_Y - 0.35, s * (DR - 0.2)), 0.45, 0.3, 'iron', up=(0, 1, 0), bevel=0.06)
rr = DR - 0.2
step = 2 * math.pi / 12
for i in range(12):
    post = (i + 0.5) * step
    cylinder(0.14, 3.0, (math.cos(post) * rr, DECK_Y + 1.7, math.sin(post) * rr), 'iron', verts=8, bevel=0.03)
    if i == 3:
        continue  # the ladder's gap, at +Z (as in the kit)
    for (yy, rad) in ((DECK_Y + 3.15, 0.13), (DECK_Y + 1.8, 0.1)):
        a0, a1 = post, post + step
        n = 3
        for m in range(n):
            b0 = a0 + (a1 - a0) * m / n; b1 = a0 + (a1 - a0) * (m + 1) / n
            plank((math.cos(b0) * rr, yy, math.sin(b0) * rr), (math.cos(b1) * rr, yy, math.sin(b1) * rr), rad * 2, rad * 2, 'iron', bevel=rad * 0.8)

# ---- ladder: steel rails and round rungs standing off the wall, a cage from 10 up
LZ = DR + 1.1
top = DECK_Y + 3
for side in (-1, 1):
    box((0.3, top, 0.45), (side * 1.1, top / 2, LZ), 'iron', bevel=0.08)
y = 1.0
while y < top:
    cylinder(0.12, 2.2, (0, y, LZ), 'iron', axis='X', verts=8, bevel=0.02)
    y += 1.6
for yb in (8, 22, 36):
    for x in (-1.1, 1.1):
        box((0.25, 0.25, LZ - R + 0.2), (x, yb, (R + LZ) / 2), 'iron', bevel=0.05)
cage_top = DECK_Y - 1
yh = 10
while yh <= cage_top:
    pts = [(math.cos(math.pi * q / 8) * 1.75, LZ + math.sin(math.pi * q / 8) * 2.0) for q in range(9)]
    for q in range(8):
        (x0, z0), (x1, z1) = pts[q], pts[q + 1]
        plank((x0, yh, z0), (x1, yh, z1), 0.3, 0.12, 'iron', up=(0, 1, 0), bevel=0.04)
    yh += 5
for (x, z) in ((-1.7, LZ + 0.5), (0, LZ + 2.0), (1.7, LZ + 0.5)):
    box((0.18, cage_top - 10, 0.18), (x, (10 + cage_top) / 2, z), 'iron', bevel=0.04)

# ---- fill pipe up the side into the roof, on stand-off clamps
pa = math.radians(210)
px, pz = math.cos(pa) * (R + 1.0), math.sin(pa) * (R + 1.0)
cylinder(0.45, H - 2.5, (px, (H - 2.5) / 2 + 1.0, pz), 'sheet_steel', verts=12, bevel=0.05)
qx, qz = math.cos(pa) * (R - 1.5), math.sin(pa) * (R - 1.5)
plank((px, H - 1.6, pz), (qx, H + 3.6, qz), 0.9, 0.9, 'sheet_steel', bevel=0.3)
for yc in (6, 18, 30, 42):
    plank((math.cos(pa) * R, yc, math.sin(pa) * R), (px, yc, pz), 0.3, 0.3, 'iron', bevel=0.05)
cylinder(0.75, 0.6, (px, 1.3, pz), 'sheet_steel', verts=12, bevel=0.08)

# ---- weathering overlays: rust run-off over the whole wall, dirt at the foot
tube(R + 0.06, Y0, H - 0.6, 'rust', verts=64, ycuts=1, caps=False)
tube(R + 0.31, Y0, Y0 + 3.2, 'grime', verts=64, ycuts=1, caps=False)

# ---- UVs: wrap round the wall for the cylindrical pieces
CIRC = 2 * math.pi
def wrap_uv(tile_u, tile_v, v_of=None):
    def f(p, n):
        x, y, z = p
        a = math.atan2(z, x) % CIRC
        u = a * R / tile_u
        v = v_of(y) if v_of else -y / tile_v
        return (u, v)
    f.u_period = CIRC * R / tile_u
    return f

def galv_uv(p, n):
    x, y, z = p
    if abs(n[1]) > 0.7:
        return (x / 8.0, z / 8.0)
    return wrap_uv(8.0, 8.0)(p, n)
galv_uv.u_period = CIRC * R / 8.0

def steel_uv(p, n):
    # Dome: U round, V up the arc; everything else box-projected.
    x, y, z = p
    if y > H - 0.1 and math.hypot(x, z) < R + 0.6 and n[1] > 0.15:
        a = math.atan2(z, x) % CIRC
        return (a * R / 8.0, -(y - H) / 8.0 - (R - math.hypot(x, z)) / 8.0)
    return kit._project_uv(p, n, 'sheet_steel')
# The hatch, stiffeners and pipe would wrap badly: only the dome uses the wrapped U.
steel_uv.u_period = CIRC * R / 8.0

rust_uv = wrap_uv(12.0, 1.0, lambda y: (H - 0.6 - y) / (H - 0.6 - Y0))
grime_uv = wrap_uv(10.0, 1.0, lambda y: 1 - (y - Y0) / 3.2)

def plate_uv(p, n):
    x, y, z = p
    return (x / 6.0, z / 6.0) if abs(n[1]) > 0.5 else kit._project_uv(p, n, 'plate')

# ---- wear (map objects plan 8.03): moss round the plinth, rust bleeding from the seams
import wear, random as _r
wear.moss_circle(R + 1.4, 30, 811)
_rnd = _r.Random(812)
runs = []
for k in range(16):
    a = _rnd.uniform(0, math.pi * 2)
    y = _rnd.choice((H - 0.8, H * 0.66, H * 0.4))
    runs.append((math.cos(a) * (R + 0.02), y, math.sin(a) * (R + 0.02), math.cos(a), math.sin(a)))
wear.rust_runs(runs, 813, length=(2.0, 6.0))

kit.export('silo', os.path.join(os.path.dirname(os.path.abspath(__file__)), 'out'),
           roof_uv={'galv': galv_uv, 'sheet_steel': steel_uv, 'rust': rust_uv, 'grime': grime_uv, 'plate': plate_uv})
