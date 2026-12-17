"""
The farm's entrance arch (object overhaul 3.06): run `blender -b --python art/props/arch.py`.
Matches arch() in kits.ts: posts at x +-10 (16 high) on stone feet, a beam at y 16, the name
board (18 x 3.4) at y 13.2, a mailbox at (14, 0, -2) and a signpost with three arrows at
(-15, 0, -2). The painted words stay the kit's (they sit on the kit's board and arrows, which
are hidden but still carry the text); the lamps on the posts stay the kit's too.

Why: it's the first thing on the drive and sets the tone like a title card, so it gets carved
detail: chamfered posts on rough stone feet, a beam with shaped ends and knee braces, a framed
name board on iron chains, a dented rounded mailbox with its flag, and pointed arrow boards on
a leaning signpost.
"""
import sys, os, math, random
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
import kit
from kit import box, cylinder, plank, prism, deform

random.seed(7)
kit.reset()
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'out')

def last():
    return bpy.context.scene.objects[-1]

def yaw(obs, a, about):
    ax, az = about
    def f(x, y, z):
        lx, lz = x - ax, z - az
        return (ax + lx * math.cos(a) + lz * math.sin(a), y, az - lx * math.sin(a) + lz * math.cos(a))
    deform(obs, f)

span = 20
for x in (-span / 2, span / 2):
    box((1.7, 15.4, 1.7), (x, 8.7, 0), 'timber_dark', bevel=0.28, segs=2)
    box((2.7, 1.8, 2.7), (x, 0.7, 0), 'fieldstone', bevel=0.4, segs=2)
    box((2.0, 0.5, 2.0), (x, 1.75, 0), 'timber_dark', bevel=0.12)
    # A knee brace from the post inward up to the beam.
    plank((x, 12.2, 0), (x - math.copysign(3.4, x), 15.5, 0), 0.8, 0.8, 'timber_dark', up=(0, 0, 1), bevel=0.12)
# The beam with shaped (bevel-cut) ends.
prism([(-12.4, 15.4), (12.4, 15.4), (12.9, 16.0), (12.4, 16.6), (-12.4, 16.6), (-12.9, 16.0)], -0.65, 0.65, 'timber_dark', bevel=0.1)
# Iron chains (a few links each) down to the board.
for x in (-6, 6):
    for k in range(3):
        box((0.12, 0.55, 0.32) if k % 2 == 0 else (0.32, 0.55, 0.12), (x, 15.15 - k * 0.42, 0), 'iron', bevel=0.04)
    box((0.6, 0.18, 0.5), (x, 14.95 - 0.95, 0), 'iron', bevel=0.04)
# The name board: a slightly thinner board than the kit's (its painted words sit on the kit's
# hidden board face), with a dark chunky frame round it.
box((span - 2, 3.4, 0.36), (0, 13.2, 0), 'trim_white', bevel=0.06)
for (cx, cy, w, h) in ((0, 15.05, span - 1.0, 0.5), (0, 11.35, span - 1.0, 0.5), (-(span - 1.5) / 2, 13.2, 0.5, 4.2), ((span - 1.5) / 2, 13.2, 0.5, 4.2)):
    box((w, h, 0.62), (cx, cy, 0), 'timber_dark', bevel=0.12)

# ---- mailbox: post with a brace, a rounded red box, a door and the orange flag
mx, mz = span / 2 + 4, -2
box((0.55, 4.0, 0.55), (mx, 2.0, mz), 'timber_dark', bevel=0.08)
box((0.4, 0.4, 2.0), (mx, 3.6, mz), 'timber_dark', bevel=0.06)
box((1.6, 0.9, 2.8), (mx, 4.25, mz), 'barn_red', bevel=0.08)
cylinder(0.8, 2.8, (mx, 4.7, mz), 'barn_red', axis='Z', verts=18)
box((1.7, 1.75, 0.12), (mx, 4.55, mz - 1.43), 'barn_red', bevel=0.05)
box((0.12, 1.2, 0.3), (mx + 0.9, 5.4, mz + 0.6), 'brass', bevel=0.03)
box((0.12, 0.4, 0.7), (mx + 0.9, 5.85, mz + 0.85), 'brass', bevel=0.03)

# ---- signpost, leaning a touch, with pointed arrow boards (words are the kit's)
sx, sz = -span / 2 - 5, -2
post = [box((0.65, 9.2, 0.65), (sx, 4.5, sz), 'timber_dark', bevel=0.1)]
prism([(-0.33, 0), (0.33, 0), (0, 0.45)], sz - 0.33, sz + 0.33, 'timber_dark', bevel=0.03)
deform([last()], lambda x, y, z: (x + sx, y + 9.1, z))
post.append(last())
for i in range(3):
    y = 7.6 - i * 1.5
    a = (i - 1) * 0.9
    prism([(0.1, -0.55), (4.6, -0.55), (5.3, 0), (4.6, 0.55), (0.1, 0.55)], -0.13, 0.13, 'trim_white', bevel=0.04)
    arrow = last()
    deform([arrow], lambda x, y2, z, y=y: (x + sx, y2 + y, z + sz))
    yaw([arrow], a, (sx, sz))
    box((0.3, 0.3, 0.3), (sx, y, sz), 'iron', bevel=0.05)


# ---- map objects plan 6.03: carved and painted sign, lanterns, cart wheel
# A painted red border inset on both faces of the board, brass rosettes at its corners, and
# carved scroll brackets at each end of the frame.
for zf in (-0.19, 0.19):
    for (cx, cy, w, h) in ((0, 14.55, span - 3.2, 0.18), (0, 11.85, span - 3.2, 0.18), (-(span - 3.2) / 2, 13.2, 0.18, 2.88), ((span - 3.2) / 2, 13.2, 0.18, 2.88)):
        box((w, h, 0.04), (cx, cy, zf), 'barn_red', bevel=0)
    for (cx, cy) in ((-(span - 3.2) / 2, 14.55), ((span - 3.2) / 2, 14.55), (-(span - 3.2) / 2, 11.85), ((span - 3.2) / 2, 11.85)):
        cylinder(0.22, 0.08, (cx, cy, zf * 1.15), 'brass', axis='Z', verts=10)
for sx in (-1, 1):
    SCROLL = [(0, 0), (0.9, 0.25), (1.4, 0.9), (1.3, 1.6), (0.9, 1.9), (0.55, 1.6), (0.8, 1.2), (0.5, 0.8), (0, 0.9)]
    prism([(sx * (x + (span - 1.0) / 2), y + 11.6) for x, y in SCROLL], -0.25, 0.25, 'timber_dark', bevel=0.05)
# A carved crest on top of the beam: an arched board with a red border and a painted rooster.
CREST = [(-3.2, 16.6), (3.2, 16.6), (3.0, 17.6), (2.2, 18.5), (1.0, 19.0), (0, 19.15), (-1.0, 19.0), (-2.2, 18.5), (-3.0, 17.6)]
prism(CREST, -0.2, 0.2, 'trim_white', bevel=0.05)
prism([(x * 1.08, 16.6 + (y - 16.6) * 1.1 - 0.05) for x, y in CREST], -0.16, 0.16, 'barn_red', bevel=0.03)
ROOSTER = [(-0.9, 0.0), (0.5, 0.0), (0.8, 0.5), (1.0, 1.25), (1.25, 1.45), (1.05, 1.55), (1.15, 1.75), (0.95, 1.7),
           (0.8, 1.85), (0.7, 1.55), (0.55, 1.0), (0.1, 0.75), (-0.5, 0.9), (-0.8, 1.6), (-1.1, 1.3), (-1.0, 0.6)]
for zf in (-0.23, 0.23):
    prism([(x * 0.9, y * 0.9 + 17.0) for x, y in ROOSTER], zf - 0.03, zf + 0.03, 'barn_red', bevel=0)
# Lantern housings round the kit's glowing lamps on the post tops: a base, four corner bars,
# a peaked cap and a ring to hang it by.
for x in (-span / 2, span / 2):
    box((1.5, 0.25, 1.5), (x, 16.55, 0), 'iron', bevel=0.04)
    for (dx, dz) in ((-0.6, -0.6), (0.6, -0.6), (-0.6, 0.6), (0.6, 0.6)):
        box((0.12, 1.4, 0.12), (x + dx, 17.3, dz), 'iron', bevel=0)
    box((1.6, 0.2, 1.6), (x, 18.05, 0), 'iron', bevel=0.04)
    prism([(-0.85, 0), (0.85, 0), (0, 0.7)], -0.85, 0.85, 'iron', bevel=0.03)
    cap = last()
    deform([cap], lambda px, py, pz, x=x: (x + px * (1 - py / 0.75), 18.15 + py, pz * (1 - py / 0.75)))
    cylinder(0.25, 0.08, (x, 19.0, 0), 'iron', axis='Z', verts=10)
# A cart wheel leaning on the right-hand post's foot: hub, twelve spokes, felloes, iron tyre.
def wheel(cx, cy, cz, R, lean):
    before = set(bpy.context.scene.objects)
    from kit import ring
    for (r0, r1, d, m) in ((R - 0.15, R, 0.36, 'iron'), (R - 0.6, R - 0.12, 0.5, 'boards_raw')):
        ring(r0, r1, -d / 2, d / 2, m, verts=28)
        deform([last()], lambda x, y, z: (x, z, y))
    cylinder(0.55, 0.9, (0, 0, 0), 'timber_dark', axis='Z', verts=12, bevel=0.08)
    cylinder(0.62, 0.15, (0, 0, 0.42), 'iron', axis='Z', verts=12)
    for k in range(12):
        a = k / 12 * 6.283
        plank((math.cos(a) * 0.5, math.sin(a) * 0.5, 0), (math.cos(a) * (R - 0.5), math.sin(a) * (R - 0.5), 0), 0.22, 0.18, 'boards_raw', up=(0, 0, 1), bevel=0.03)
    new = [o for o in bpy.context.scene.objects if o not in before]
    deform(new, lambda x, y, z: (cx + x, cy + y * math.cos(lean) - z * math.sin(lean), cz + y * math.sin(lean) + z * math.cos(lean)))
wheel(span / 2 + 2.0, 2.2, 1.0, 2.3, 0.22)

kit.export('arch', OUT)
