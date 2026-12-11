"""
The combine harvester (object overhaul 5.02): run `blender -b --python art/props/combine.py`.
Matches combine() in kits.ts: body 10 x 8 x 16 at (0, 7, 2), grain tank 9 x 4 x 10 at
(0, 13, 4), cab on a deck at (-1, 11.3, -6) under a roof at 16.8, feeder 5 x 3 x 3.6 at
(0, 4.2, -7.6), header 24 wide at z -11.5, reel r 1.8 at (0, 6, -12.5), auger tilted 0.15 out
to x 16.6 at y 14, drive wheels r 4 (x +-5.8, z -3), steer wheels r 2.4 (z 8). The cab glass
and the work lamp stay the kit's. "body" is the combine's paint (tinted in game).

Why: the biggest machine on the farm, seen from everywhere; the old one is a red brick with a
log in front. Rounded panels with louvred engine grilles and a ladder up to the cab, a
grain tank with a lipped rim, a proper header (a tapered pan with pointed crop dividers and
a row of guard teeth) and a bat reel of slats on spoked hubs, a tube auger with a spout,
big lugged drive tyres, rear lights, a ladder, handrails and a beacon on the cab.
"""
import sys, os, math, random
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
import kit
from kit import box, cylinder, plank, prism, deform

random.seed(31)
kit.reset()
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'out')

def last():
    return bpy.context.scene.objects[-1]

def smooth(o):
    for p in o.data.polygons: p.use_smooth = True

def rot_x(o, cy, cz, a):
    deform([o], lambda x, y, z: (x, cy + (y - cy) * math.cos(a) - (z - cz) * math.sin(a), cz + (y - cy) * math.sin(a) + (z - cz) * math.cos(a)))

# ---- body and grain tank
smooth(box((10, 8, 16), (0, 7, 2), 'body', bevel=0.8, segs=3))
box((10.3, 0.6, 16.3), (0, 3.2, 2), 'iron', bevel=0.15)                # chassis skirt
for sx in (-1, 1):
    # Louvred engine grille at the back of each side, and a cream stripe along it.
    box((0.2, 3.2, 4.4), (sx * 5.02, 8, 7.6), 'iron', bevel=0.08)
    for k in range(7):
        box((0.3, 0.18, 4.0), (sx * 5.1, 6.7 + k * 0.42, 7.6), 'body', bevel=0.04)
    box((0.12, 0.5, 15.2), (sx * 5.05, 9.9, 2), 'paint_metal', bevel=0.05)
smooth(box((9, 4, 10), (0, 13, 4), 'body', bevel=0.5, segs=2))
box((9.4, 0.35, 10.4), (0, 15.1, 4), 'iron', bevel=0.08)                # tank rim
for k in range(4):
    box((0.25, 0.6, 9.6), (-3.3 + k * 2.2, 15.3, 4), 'iron', bevel=0.05)   # grain-tank grille bars
# Rear: tail lights and a hitch.
for sx in (-1, 1):
    box((1.0, 0.6, 0.2), (sx * 3.8, 8.5, 10.05), 'brass', bevel=0.05)
box((2.0, 0.6, 1.4), (0, 3.6, 10.4), 'iron', bevel=0.1)

# ---- cab: deck, posts, roof with a beacon, ladder and handrail
box((6, 0.6, 6), (-1, 11.3, -6), 'body', bevel=0.15)
for x in (-3.9, 1.9):
    for z in (-8.8, -3.2):
        cylinder(0.2, 5.1, (x, 14, z), 'iron', verts=8)
box((6.4, 0.6, 6.4), (-1, 16.8, -6), 'body', bevel=0.25)
box((6.8, 0.18, 6.8), (-1, 16.45, -6), 'iron', bevel=0.05)
cylinder(0.35, 0.25, (0.8, 17.2, -4), 'iron', verts=12)
cylinder(0.28, 0.5, (0.8, 17.55, -4), 'brass', verts=12)                 # amber beacon
# Ladder from the ground to the cab deck on the left, and a rail round the deck.
for z in (-4.0, -5.2):
    plank((-5.4, 0.8, z), (-4.3, 11.0, z), 0.16, 0.16, 'iron', up=(0, 0, 1))
for k in range(9):
    yy = 1.6 + k * 1.1
    xx = -5.4 + (yy - 0.8) / 10.2 * 1.1
    box((0.25, 0.14, 1.3), (xx, yy, -4.6), 'plate', bevel=0.02)
for (a, b) in (((-4.2, 12.6, -9.1), (-4.2, 12.6, -2.9)), ((-4.2, 12.6, -2.9), (2.2, 12.6, -2.9))):
    plank(a, b, 0.12, 0.12, 'iron', up=(0, 1, 0))
for p in ((-4.2, -9.1), (-4.2, -2.9), (2.2, -2.9)):
    cylinder(0.08, 1.3, (p[0], 11.95, p[1]), 'iron', verts=6)

# ---- feeder, header pan with crop dividers and guard teeth
box((5, 3, 3.6), (0, 4.2, -7.6), 'body', bevel=0.3)
box((24, 0.4, 5), (0, 1.8, -11.5), 'sheet_steel', bevel=0.08)            # floor
box((24, 3.2, 0.4), (0, 3.3, -9.2), 'body', bevel=0.1)                   # back wall
for sx in (-1, 1):
    prism([(-9.0, 1.6), (-9.0, 4.9), (-12.2, 3.0), (-14.6, 1.6)], sx * 12 - 0.2, sx * 12 + 0.2, 'body', bevel=0.05)
    side = last()
    deform([side], lambda x, y, z: (z, y, x))
    # A pointed crop divider at each end.
    prism([(-12.0, 1.6), (-12.0, 2.6), (-15.6, 1.6)], -0.35, 0.35, 'body', bevel=0.05)
    d = last()
    deform([d], lambda x, y, z, sx=sx: (z + sx * 12, y, x))
for k in range(30):
    x = -11.6 + k * 0.8
    prism([(-13.8, 1.75), (-13.8, 2.0), (-14.6, 1.82)], -0.12, 0.12, 'iron')
    g = last()
    deform([g], lambda px, py, pz, x=x: (pz + x, py, px))
# Auger inside the header (a tube with a flight seen through the open front).
cylinder(0.7, 22.6, (0, 2.8, -10.4), 'sheet_steel', axis='X', verts=14)

# ---- the reel: two spoked hubs, six bat slats, a central shaft, and the arms
cylinder(0.25, 23.4, (0, 6, -12.5), 'iron', axis='X', verts=10)
for xh in (-11.2, -3.7, 3.7, 11.2):
    cylinder(0.45, 0.4, (xh, 6, -12.5), 'iron', axis='X', verts=12)
    for i in range(6):
        a = i / 6 * math.pi
        for sgn in (1, -1):
            plank((xh, 6, -12.5), (xh, 6 + sgn * math.sin(a) * 1.8, -12.5 + sgn * math.cos(a) * 1.8), 0.14, 0.14, 'iron', up=(1, 0, 0))
for i in range(6):
    a = i / 6 * math.pi * 2
    box((23.2, 0.18, 0.55), (0, 6 + math.sin(a) * 1.8, -12.5 + math.cos(a) * 1.8), 'body', rot=(-a, 0, 0), bevel=0.04)
for x in (-11.65, 11.65):
    plank((x, 4.6, -9.3), (x, 6, -12.5), 0.4, 0.4, 'body', up=(1, 0, 0), bevel=0.06)

# ---- unloading auger: a tilted tube with flanged joints and a spout
L = 14
ax = cylinder(0.7, L, (10, 14, 4), 'body', axis='X', verts=16, bevel=0.05)
smooth(ax)
for k in range(4):
    cylinder(0.85, 0.25, (4 + k * 4, 14, 4), 'iron', axis='X', verts=16)
    rings = last()
for o in list(bpy.context.scene.objects)[-5:]:
    deform([o], lambda x, y, z: (10 + (x - 10) * math.cos(0.15) - (y - 14) * math.sin(0.15), 14 + (x - 10) * math.sin(0.15) + (y - 14) * math.cos(0.15), z))
box((1.2, 1.8, 1.2), (16.6, 14.2, 4), 'body', bevel=0.12)
cylinder(0.45, 0.8, (16.6, 12.9, 4), 'iron', verts=12)
# A support strut from the body to the auger.
plank((5, 11, 4), (8.5, 13.6, 4), 0.25, 0.25, 'iron', up=(0, 0, 1))

# ---- wheels
def wheel(x, y, z, r, width, lugs):
    side = 1 if x > 0 else -1
    smooth(cylinder(r * 0.9, width, (x, y, z), 'rubber', axis='X', verts=30, bevel=0.3))
    for k in range(lugs):
        a = k / lugs * math.pi * 2
        for half in (-1, 1):
            box((width * 0.46, r * 0.13, r * 0.26), (x + half * width * 0.24, y + math.sin(a) * r * 0.93, z + math.cos(a) * r * 0.93), 'rubber', rot=(math.pi / 2 - a + half * 0.35, 0, 0), bevel=0.05)
    cylinder(r * 0.6, width + 0.08, (x, y, z), 'sheet_steel', axis='X', verts=24, bevel=0.06)
    cylinder(r * 0.22, width + 0.2, (x, y, z), 'iron', axis='X', verts=12, bevel=0.04)
    for k in range(8):
        a = k / 8 * math.pi * 2
        cylinder(0.08, 0.15, (x + side * (width * 0.5 + 0.06), y + math.sin(a) * r * 0.34, z + math.cos(a) * r * 0.34), 'iron', axis='X', verts=6)

for x in (-5.8, 5.8):
    wheel(x, 4, -3, 4, 2.4, 20)
    wheel(x * (5.7 / 5.8), 2.4, 8, 2.4, 1.6, 14)

kit.export('combine', OUT)
