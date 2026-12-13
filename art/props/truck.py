"""
The pickup truck (object overhaul 5.03): run `blender -b --python art/props/truck.py`.
Matches truck() in kits.ts: chassis 7 x 2.6 x 18 at y 3.2, cab body to y 5.6 (z -4..2), cabin
to the roof at 7.25 (z -2.8..2) with a raked windscreen from z -4, hood y 4.2..5.6 (z -9.1..
-4.1), bed sides at x +-3.3 (y 4.3..6.3, z 1..9) and tailgate at z 8.8, wheels r 1.9 at
x +-3.4, z +-6, lamps at (+-2.6, 4.4, -9.1). The glass and lamps stay the kit's. "body" is the
truck's paint (tinted in game).

Why: an old farm pickup reads by its curves; the old one is slabs. A crowned hood, flared
round fenders over each wheel, a chrome bar grille with round headlight bezels, chrome
bumpers, running boards, window pillars, door seams with handles, side mirrors, a planked
bed with stake pockets and a latched tailgate, chrome hubcaps, and two twine-tied bales.
"""
import sys, os, math, random
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
import kit
from kit import box, cylinder, plank, prism, deform

random.seed(37)
kit.reset()
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'out')

def last():
    return bpy.context.scene.objects[-1]

def smooth(o):
    for p in o.data.polygons: p.use_smooth = True

# ---- lower body, sills and running boards
smooth(box((6.8, 1.8, 18), (0, 3.55, 0), 'body', bevel=0.45, segs=2))
box((7.0, 0.4, 17.6), (0, 2.45, 0), 'iron', bevel=0.1)
for sx in (-1, 1):
    box((0.9, 0.18, 6.4), (sx * 3.7, 2.55, 0), 'plate', bevel=0.04)       # running board
    # Fenders: round arches of paint flaring over each wheel.
    for z in (-6, 6):
        pts = [(math.cos(math.radians(a)) * 2.45, math.sin(math.radians(a)) * 2.45) for a in range(-8, 189, 14)]
        pts += [(math.cos(math.radians(a)) * 2.15, math.sin(math.radians(a)) * 2.15) for a in range(188, -9, -14)]
        prism(pts, -0.75, 0.75, 'body', bevel=0.08)
        f = last()
        deform([f], lambda x, y, zz, sx=sx, z=z: (sx * 3.35 + zz, 1.9 + y, z + x))
        smooth(f)

# ---- cab: body to the beltline, pillars round the glass, roof, doors, mirrors
smooth(box((6.9, 1.6, 6), (0, 4.8, -1), 'body', bevel=0.3, segs=2))
for sx in (-1, 1):
    # A pillar (raked) and B pillar, plus the back post.
    plank((sx * 3.45, 5.6, -4.0), (sx * 3.45, 7.05, -2.75), 0.3, 0.3, 'body', up=(1, 0, 0))
    box((0.3, 1.45, 0.3), (sx * 3.45, 6.33, 1.9), 'body', bevel=0.06)
    box((0.3, 1.45, 0.25), (sx * 3.45, 6.33, -0.6 + 1.85), 'body', bevel=0.06)
    # Door seam, handle and mirror.
    box((0.04, 2.6, 0.06), (sx * 3.46, 4.7, 1.2), 'iron')
    box((0.04, 0.06, 4.9), (sx * 3.46, 3.45, -1.3), 'iron')
    box((0.12, 0.15, 0.6), (sx * 3.48, 5.2, 0.6), 'sheet_steel', bevel=0.04)
    plank((sx * 3.5, 5.8, -3.2), (sx * 4.1, 6.0, -3.2), 0.1, 0.1, 'iron', up=(0, 0, 1))
    box((0.2, 0.75, 0.5), (sx * 4.15, 6.2, -3.2), 'body', bevel=0.08)
box((6.9, 0.3, 0.3), (0, 5.62, -3.98), 'body', bevel=0.06)                 # cowl
box((6.9, 0.3, 0.25), (0, 7.0, 2.0), 'body', bevel=0.06)
roof = box((7.2, 0.5, 5.0), (0, 7.25, -0.4), 'body', bevel=0.22, segs=2)
smooth(roof)

# ---- hood with a crown and a centre ridge, grille, headlight bezels, bumpers
hood = box((6.9, 1.4, 5), (0, 4.9, -6.6), 'body', bevel=0.35, segs=2)
deform([hood], lambda x, y, z: (x, y + (0.18 * (1 - (x / 3.45) ** 2) if y > 5.3 else 0), z))
smooth(hood)
box((0.25, 0.12, 4.6), (0, 5.78, -6.6), 'sheet_steel', bevel=0.04)         # hood strip
box((5.2, 1.7, 0.25), (0, 3.9, -9.08), 'iron', bevel=0.05)
for k in range(7):
    box((0.18, 1.5, 0.2), (-1.8 + k * 0.6, 3.9, -9.2), 'sheet_steel', bevel=0.04)
box((5.4, 0.2, 0.2), (0, 4.75, -9.2), 'sheet_steel', bevel=0.05)
for x in (-2.6, 2.6):
    cylinder(0.62, 0.3, (x, 4.4, -9.05), 'sheet_steel', axis='Z', verts=18, bevel=0.06)
smooth(box((7.6, 0.75, 0.7), (0, 2.4, -9.25), 'sheet_steel', bevel=0.25, segs=2))
smooth(box((7.4, 0.6, 0.6), (0, 2.5, 9.2), 'sheet_steel', bevel=0.2, segs=2))
box((1.6, 0.3, 0.2), (0, 2.75, -9.65), 'plate', bevel=0.03)                # plate holder

# ---- bed: planked floor, sides with a capped rail and stake pockets, latched tailgate
for k in range(6):
    box((1.05, 0.15, 7.6), (-2.75 + k * 1.1, 4.52, 5), 'boards_raw', bevel=0.03)
for sx in (-1, 1):
    smooth(box((0.4, 2, 8), (sx * 3.3, 5.3, 5), 'body', bevel=0.12))
    box((0.6, 0.18, 8.1), (sx * 3.3, 6.35, 5), 'sheet_steel', bevel=0.05)
    for z in (1.8, 5.0, 8.2):
        box((0.62, 0.22, 0.4), (sx * 3.3, 6.38, z), 'iron', bevel=0.03)
    box((0.08, 0.5, 0.35), (sx * 3.52, 5.5, 8.4), 'brass', bevel=0.03)      # tail lamp
box((7, 2, 0.4), (0, 5.3, 8.8), 'body', bevel=0.1)
box((1.2, 0.25, 0.1), (0, 5.9, 9.02), 'sheet_steel', bevel=0.03)          # latch
box((7, 2, 0.4), (0, 5.3, 1.2), 'body', bevel=0.1)                       # bulkhead

# ---- bales in the bed (two, straw with twine)
for i in range(2):
    bx = -1.5 + i * 3
    box((2.9, 2.35, 3.9), (bx, 5.75, 5 + (i - 0.5) * 0.2), 'straw', rot=(0, (i - 0.5) * 0.06, 0), bevel=0.3)
    for tz in (-1.0, 1.0):
        box((2.98, 2.42, 0.12), (bx, 5.75, 5 + tz + (i - 0.5) * 0.2), 'boards_raw', rot=(0, (i - 0.5) * 0.06, 0), bevel=0.04)

# ---- wheels: tyres with sidewall bevel, chrome hubcaps
for x in (-3.4, 3.4):
    for z in (-6, 6):
        side = 1 if x > 0 else -1
        smooth(cylinder(1.9, 1.2, (x, 1.9, z), 'rubber', axis='X', verts=28, bevel=0.35))
        cylinder(1.15, 1.26, (x, 1.9, z), 'iron', axis='X', verts=24, bevel=0.04)
        smooth(cylinder(0.75, 1.34, (x, 1.9, z), 'sheet_steel', axis='X', verts=24, bevel=0.2))
        for k in range(5):
            a = k / 5 * math.pi * 2
            cylinder(0.07, 0.1, (x + side * 0.69, 1.9 + math.sin(a) * 0.45, z + math.cos(a) * 0.45), 'iron', axis='X', verts=6)

kit.export('truck', OUT)
