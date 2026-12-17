"""
The windmill (object overhaul, phase 3): a tower mill matching the kit's windmill in kits.ts at
scale 1 (five stepped tiers of 9 studs, radius 7 down to 3.4, cap on a curb at 45, axle at
46.8 pointing to -Z, deck at 36.5 round the back, ladder at x 3.5 z 11.6), so collisions stay
the kit's and the game scales the model with the prop. Two models: the tower, and the sails,
which the game puts in the kit's spinning "Blades" model so they turn as before.

Why each piece (see the plan): a fieldstone foot and lapped white weatherboards with paint worn
off the lips replace flat plastic cylinders; each tier leans in a touch (battered walls) and
the bands are chunky dark timber, so the stepped tower reads hand-built; a shingled ogee cap
with a brass finial gives a crown; sails become real lattice frames with sailcloth, one reefed
(furled) for variety, on a forged iron hub; the deck gets plank decking, crooked rails, braced
legs and a proper ladder; a strap-hinged door, shuttered windows and dirt at the foot finish it.

Run: blender -b --python art/props/windmill.py
"""
import sys, os, math, random
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bmesh
from mathutils import Vector
import kit
from kit import box, cylinder, plank, ring, tube, deform, rb

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'out')
TIER = 9.0
def radius(i): return 7 - i * 0.9
TOP = 5 * TIER
CAP_Y = TOP + 1.8
DECK_Y = 36.5
CIRC = 2 * math.pi

def wrap_uv(tile_u, tile_v, rref=5.0):
    def f(p, n):
        x, y, z = p
        if abs(n[1]) > 0.8:
            return (x / tile_u, z / tile_v)
        a = math.atan2(z, x) % CIRC
        return (a * rref / tile_u, -y / tile_v)
    f.u_period = CIRC * rref / tile_u
    return f

# ============================================================ the tower
random.seed(11)
kit.reset()
tiers = []
for i in range(5):
    r = radius(i)
    mat = 'fieldstone' if i == 0 else 'clapboard_white'
    t = tube(r, i * TIER, (i + 1) * TIER, mat, verts=40, ycuts=3)
    y0 = i * TIER
    # Battered walls: each tier leans in a little as it rises.
    deform([t], lambda x, y, z, y0=y0, r=r: (x * (1 - 0.035 * (y - y0) / TIER), y, z * (1 - 0.035 * (y - y0) / TIER)))
    if i > 0:
        rl = radius(i - 1) * (1 - 0.035)
        ring(r - 0.2, rl + 0.25, i * TIER - 0.45, i * TIER + 0.35, 'timber_dark', verts=40)
# Stone footing ring and dirt at the foot.
ring(radius(0) - 0.2, radius(0) + 0.45, -0.4, 0.9, 'fieldstone', verts=40)
tube(radius(0) + 0.05, 0.4, 3.6, 'grime', verts=40, ycuts=1, caps=False)

# Door at -Z in the stone tier: planks with strap hinges under a timber lintel, on a stone step.
r0 = radius(0) * (1 - 0.035 * 4.25 / TIER)
dz = -(r0 + 0.05)
box((4.0, 6.5, 0.45), (0, 4.25, dz), 'boards_raw', bevel=0.08)
for y in (2.2, 6.2):
    box((3.2, 0.35, 0.2), (-0.3, y, dz - 0.3), 'iron', bevel=0.05)
box((0.3, 0.9, 0.3), (1.5, 4.2, dz - 0.35), 'iron', bevel=0.06)
box((5.4, 0.9, 1.0), (0, 7.95, dz - 0.15), 'timber_dark', bevel=0.12)
for sx in (-1, 1):
    box((0.7, 6.6, 0.9), (sx * 2.35, 4.2, dz - 0.1), 'timber_dark', bevel=0.1)
box((5.2, 0.6, 2.0), (0, 0.7, -(radius(0) + 0.6)), 'fieldstone', bevel=0.15)

# Windows: framed with shutters at the front (tier 2), plain round the side (tier 1).
def shutter_window(ang, y, r, w, h, shutters=True):
    c, s = math.cos(ang), math.sin(ang)
    out = (c, 0, s); side = (-s, 0, c)
    def at(u, v, d):  # u along the wall, v up, d out from the wall
        return (c * (r + d) + side[0] * u, y + v, s * (r + d) + side[2] * u)
    rot = (0, -ang - math.pi / 2, 0)
    box((w, h, 0.2), at(0, 0, 0.0), 'glass', rot=rot, bevel=0.02)
    for (u, v, bw, bh) in ((0, h / 2 + 0.25, w + 1.0, 0.5), (0, -h / 2 - 0.25, w + 1.0, 0.5), (-w / 2 - 0.25, 0, 0.5, h), (w / 2 + 0.25, 0, 0.5, h), (0, 0, 0.18, h), (0, 0, w, 0.18)):
        box((bw, bh, 0.4), at(u, v, 0.15), 'trim_white', rot=rot, bevel=0.08)
    box((w + 1.4, 0.35, 0.8), at(0, -h / 2 - 0.6, 0.3), 'trim_white', rot=rot, bevel=0.08)
    if shutters:
        for sgn in (-1, 1):
            box((w * 0.55, h + 0.4, 0.2), at(sgn * (w / 2 + 0.6 + w * 0.275), 0, 0.2), 'timber_dark', rot=rot, bevel=0.05)
r2 = radius(2) * (1 - 0.035 * 4.5 / TIER)
shutter_window(-math.pi / 2, 2 * TIER + 4.5, r2, 2.4, 3.0)
r1 = radius(1) * (1 - 0.035 * 5 / TIER)
shutter_window(0, TIER + 5, r1, 2.0, 2.6, shutters=False)
shutter_window(math.pi * 0.8, 3 * TIER + 4, radius(3) * 0.985, 1.8, 2.4)

# Cap: a dark curb, an ogee dome of shingles, a brass finial.
r4 = radius(4)
ring(0, r4 + 0.6, TOP - 0.4, TOP + 0.4, 'timber_dark', verts=40)
bm = bmesh.new()
segs, rows = 40, 12
prof = []
for j in range(rows + 1):
    t = j / rows
    # Ogee: swells out over the curb, then draws in to a point.
    rr = 4.3 * (math.sin(math.pi * (0.35 + 0.65 * t)) ** 0.8) * (1 - t ** 3) + 0.15
    yy = TOP + 0.3 + t * 6.8
    prof.append((rr, yy))
verts = [[bm.verts.new(rb(rr * math.cos(CIRC * i / segs), yy, rr * math.sin(CIRC * i / segs))) for i in range(segs)] for rr, yy in prof]
for j in range(rows):
    for i in range(segs):
        i2 = (i + 1) % segs
        bm.faces.new([verts[j][i], verts[j][i2], verts[j + 1][i2], verts[j + 1][i]])
bm.faces.new(list(reversed(verts[0]))); bm.faces.new(verts[-1])
bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
kit._obj(bm, 'shingle_wood')
for k in range(8):  # ribs down the cap
    a = k * CIRC / 8
    for j in range(rows - 2):
        (ra, ya), (rb2, yb) = prof[j], prof[j + 1]
        plank((math.cos(a) * (ra + 0.1), ya, math.sin(a) * (ra + 0.1)), (math.cos(a) * (rb2 + 0.1), yb, math.sin(a) * (rb2 + 0.1)), 0.3, 0.2, 'timber_dark', up=(-math.sin(a), 0, math.cos(a)), bevel=0.05)
cylinder(0.12, 1.6, (0, TOP + 7.6, 0), 'iron', verts=8, bevel=0.03)
bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=12, v_segments=8, radius=0.38)
kit._obj(bm, 'brass').location = rb(0, TOP + 8.5, 0)
# Windshaft housing poking out of the cap towards the sails.
cylinder(1.0, 3.0, (0, CAP_Y, -3.6), 'timber_dark', axis='Z', verts=16, bevel=0.1)

# Deck round the back on braced legs, crooked rails, a ladder and a lantern hood.
for k in range(9):
    x = -6 + k * 1.5
    plank((x, DECK_Y, 1.5), (x, DECK_Y, 10.5), 1.4, 0.4, 'boards_raw', up=(1, 0, 0), wobble=0.03, bevel=0.06)
for x in (-6.4, 6.4):
    plank((x, DECK_Y - 0.5, 1.5), (x, DECK_Y - 0.5, 10.5), 0.7, 0.6, 'timber_dark', up=(0, 1, 0), bevel=0.08)
for z in (2.0, 10.0):
    plank((-6.6, DECK_Y - 0.55, z), (6.6, DECK_Y - 0.55, z), 0.7, 0.6, 'timber_dark', up=(0, 1, 0), bevel=0.08)
for x in (-5, 5):
    box((0.7, DECK_Y, 0.7), (x, DECK_Y / 2, 10), 'timber_dark', bevel=0.1)
for y in (12, 24):
    plank((-5.4, y, 10), (5.4, y, 10), 0.45, 0.45, 'timber_dark', up=(0, 1, 0), wobble=0.03, bevel=0.06)
for sgn in (-1, 1):
    plank((-5 * sgn, 24.2, 10.1), (5 * sgn, 35.8, 10.1), 0.4, 0.35, 'timber_dark', up=(0, 0, 1), bevel=0.06)
for (x0, z0, x1, z1) in ((-6.3, 1.65, -6.3, 10.35), (6.3, 1.65, 6.3, 10.35), (-6.3, 10.35, 1.6, 10.35)):
    plank((x0, DECK_Y + 3.05, z0), (x1, DECK_Y + 2.95, z1), 0.3, 0.3, 'boards_raw', up=(0, 1, 0), wobble=0.05, bevel=0.06)
    plank((x0, DECK_Y + 1.6, z0), (x1, DECK_Y + 1.5, z1), 0.25, 0.25, 'boards_raw', up=(0, 1, 0), wobble=0.05, bevel=0.05)
for (x, z) in ((-6.3, 1.65), (-6.3, 10.35), (6.3, 1.65), (6.3, 10.35), (1.5, 10.35)):
    box((0.35, 3.2, 0.35), (x, DECK_Y + 1.6, z), 'timber_dark', rot=(random.uniform(-0.04, 0.04), 0, random.uniform(-0.04, 0.04)), bevel=0.06)
LH = DECK_Y + 2
# A landing between the deck's edge and the ladder, so the ladder's top meets boards rather than
# a gap in the air (playtest #95).
for x in (2.6, 3.5, 4.4):
    plank((x, DECK_Y, 10.3), (x, DECK_Y, 11.5), 0.85, 0.4, 'boards_raw', up=(1, 0, 0), wobble=0.03, bevel=0.06)
plank((2.2, DECK_Y - 0.55, 11.3), (4.8, DECK_Y - 0.55, 11.3), 0.5, 0.5, 'timber_dark', up=(0, 1, 0), bevel=0.06)
for sx in (-1.1, 1.1):
    box((0.35, LH, 0.35), (3.5 + sx, LH / 2, 11.6), 'timber_dark', bevel=0.08)
y = 1.0
while y < LH:
    plank((2.3, y, 11.6), (4.7, y, 11.6), 0.3, 0.3, 'boards_raw', up=(0, 1, 0), wobble=0.04, bevel=0.05)
    y += 1.6
box((1.5, 0.25, 1.5), (0, DECK_Y + 3, r4 + 0.55), 'iron', bevel=0.05)

# ---- wear (map objects plan 8.03): moss at the foot, chipped paint up the clapboard tiers
import wear, random as _r
wear.moss_circle(radius(0) + 0.5, 26, 821, gap=(-math.pi / 2, 0.45))
_rnd = _r.Random(822)
pts = []
for i in range(1, 5):
    for k in range(7):
        a = _rnd.uniform(0, math.pi * 2)
        y = _rnd.uniform(i * TIER + 1.0, (i + 1) * TIER - 1.0)
        r = radius(i) * (1 - 0.035 * (y - i * TIER) / TIER) + 0.03
        pts.append((math.cos(a) * r, y, math.sin(a) * r, math.cos(a), math.sin(a), _rnd.uniform(0.3, 0.6)))
wear.chips(pts, 823)

kit.export('windmill', OUT, roof_uv={
    'fieldstone': wrap_uv(8.0, 8.0, 6.5), 'clapboard_white': wrap_uv(8.0, 8.0, 5.0),
    'timber_dark': wrap_uv(6.0, 6.0, 5.0) if False else None,
    'shingle_wood': (lambda f: (setattr(f, 'u_period', CIRC * 3.5 / 6.0), f)[1])(lambda p, n: ((math.atan2(p[2], p[0]) % CIRC) * 3.5 / 6.0, -(p[1] - TOP) / 6.0)),
    'grime': (lambda f: (setattr(f, 'u_period', CIRC * 7 / 10.0), f)[1])(lambda p, n: ((math.atan2(p[2], p[0]) % CIRC) * 7 / 10.0, 1 - (p[1] - 0.4) / 3.2)),
})

# ============================================================ the sails (turn about the axle)
random.seed(12)
kit.reset()
def arm_pt(a, x, y, z):
    c, s = math.cos(a), math.sin(a)
    return (x * c - y * s, CAP_Y + x * s + y * c, z)
def arm_dir(a, x, y):
    c, s = math.cos(a), math.sin(a)
    return (x * c - y * s, x * s + y * c, 0)
for i in range(4):
    a = i * math.pi / 2
    P = lambda x, y, z: arm_pt(a, x, y, z)
    across = arm_dir(a, 1, 0)
    # The stock (spar), tapering slightly, from the hub out.
    plank(P(0, 0.8, -6.4), P(0, 23, -6.4), 0.7, 0.6, 'timber_dark', up=across, bevel=0.1)
    # Lattice: whips (rails) down both edges and bars across.
    plank(P(0.55, 4.4, -6.8), P(0.55, 21.6, -6.8), 0.3, 0.3, 'boards_raw', up=across, bevel=0.06)
    plank(P(4.35, 4.4, -6.8), P(4.35, 21.6, -6.8), 0.3, 0.32, 'boards_raw', up=across, bevel=0.06)
    for k in range(9):
        yb = 4.6 + k * 2.1
        plank(P(-0.2, yb, -6.95), P(4.5, yb, -6.95), 0.22, 0.25, 'boards_raw', up=(0, 0, 1), bevel=0.05)
    # The cloth: spread on three sails, reefed (rolled up along the stock) on one.
    if i != 2:
        plank(P(2.45, 4.9, -6.62), P(2.45, 21.2, -6.62), 3.7, 0.1, 'canvas', up=across, bevel=0.02)
        for yb in (8.0, 14.0, 20.0):  # lashings
            plank(P(0.7, yb, -6.55), P(4.2, yb, -6.55), 0.12, 0.08, 'iron', up=(0, 0, 1), bevel=0.0)
    else:
        plank(P(0.95, 4.9, -6.55), P(0.95, 21.2, -6.55), 0.7, 0.7, 'canvas', up=across, bevel=0.3)
        for yb in (7.0, 12.0, 17.0):
            plank(P(0.95, yb - 0.15, -6.55), P(0.95, yb + 0.15, -6.55), 0.85, 0.85, 'iron', up=across, bevel=0.1)
# The hub: a forged iron boss with straps round the stocks, and a cap on the front.
cylinder(1.25, 2.4, (0, CAP_Y, -5.6), 'iron', axis='Z', verts=20, bevel=0.15)
cylinder(0.8, 0.6, (0, CAP_Y, -7.1), 'iron', axis='Z', verts=16, bevel=0.12)
for i in range(4):
    a = i * math.pi / 2 + math.pi / 4
    plank(arm_pt(a, 0, 0.9, -6.4), arm_pt(a, 0, 1.35, -6.4), 0.5, 0.8, 'iron', up=arm_dir(a, 1, 0), bevel=0.06)
kit.export('windmillsails', OUT)
