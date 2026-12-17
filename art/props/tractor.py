"""
The tractor (object overhaul 5.01): run `blender -b --python art/props/tractor.py`.
Matches tractor() in kits.ts: hood 5 x 4 x 9 at (0, 4.5, -2), cab posts at x +-2.6, z 1..5 from
y 6.5 to 11.95 under a roof at 12.2, rear wheels r 3.5 (x +-3.6, z 3.5), front wheels r 2
(x +-3.06, z -5), exhaust at (1.6, -4.5), lamps at (+-1.6, 5.5, -6.8). The cab glass (it
breaks) and the lamps stay the kit's. "body" is painted steel tinted to the tractor's colour
in game, "hub" the wheel centres' orange.

Why: a farm icon; the old one is boxes. A rounded hood that tapers to the nose, a slatted
grille, side vents, a roll-bar cab with a lipped roof, a sprung seat and steering wheel,
chunky lugged tyres on dished rims, arched mudguards, a muffler and capped exhaust, and
step plates and a tow hitch.
"""
import sys, os, math, random
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy, bmesh
import kit
from kit import box, cylinder, plank, prism, ring, deform

random.seed(29)
kit.reset()
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'out')

def last():
    return bpy.context.scene.objects[-1]

def smooth(o):
    for p in o.data.polygons: p.use_smooth = True

# ---- hood (map objects plan 8.02): a sculpted bonnet that rounds over the top, falls away
# towards the nose and pinches in at the front, with a seam down its middle, a painted stripe
# along each side, an air pre-cleaner and a filler cap.
hood = box((5, 4, 9), (0, 4.5, -2), 'body', bevel=1.0, segs=4)
def bonnet(x, y, z):
    f = max(0.0, (-z - 1.0) / 5.5)                 # 0 at the cab end, 1 at the nose
    top = y > 4.6
    x2 = x * (1 - 0.12 * f * f)
    y2 = y - (0.9 * f * f * (y - 4.6) / 1.9 if top else 0) + (0.3 * (1 - (x / 2.5) ** 2) if y > 6.0 else 0)
    return (x2, y2, z)
deform([hood], bonnet)
smooth(hood)
box((0.12, 0.08, 7.5), (0, 6.75, -2.3), 'iron', rot=(0.05, 0, 0), bevel=0)        # seam
for sx in (-1, 1):
    box((0.06, 0.35, 7.2), (sx * 2.5, 5.3, -1.8), 'trim_white', bevel=0.02)          # stripe
cylinder(0.45, 1.4, (-1.3, 7.3, -3.0), 'iron', verts=14, bevel=0.06)                # pre-cleaner
cylinder(0.55, 0.5, (-1.3, 8.1, -3.0), 'galv', verts=14, bevel=0.08)
cylinder(0.25, 0.25, (1.0, 6.95, 0.0), 'brass', verts=10, bevel=0.05)               # filler cap
box((5.3, 0.5, 9.3), (0, 2.6, -2), 'iron', bevel=0.15)  # frame rail under the hood
# Grille: an arched surround, vertical slats behind it, and a badge on the nose.
gz = -6.62
pts = [(-2.2, 2.9), (2.2, 2.9), (2.2, 5.2)] + [(math.cos(a) * 2.2, 5.2 + math.sin(a) * 0.9) for a in [k / 10 * math.pi for k in range(1, 10)]] + [(-2.2, 5.2)]
prism(pts, gz - 0.05, gz + 0.2, 'iron', bevel=0.03)
for k in range(9):
    box((0.18, 2.9, 0.3), (-1.8 + k * 0.45, 4.4, gz - 0.12), 'paint_metal', bevel=0.04)
ring(2.2, 2.45, gz - 0.3, gz + 0.1, 'galv', verts=4)                                # placeholder removed below
bpy.data.objects.remove(last(), do_unlink=True)
for (a0, a1) in zip(pts, pts[1:] + pts[:1]):
    plank((a0[0], a0[1], gz - 0.2), (a1[0], a1[1], gz - 0.2), 0.3, 0.25, 'galv', up=(0, 0, 1), bevel=0.04)
box((1.2, 0.5, 0.15), (0, 6.0, gz - 0.35), 'brass', bevel=0.05)
# Headlamps: deep steel housings with chrome rims round the game's glowing lamps.
for sx in (-1, 1):
    ring(0.5, 0.72, 0, 0.6, 'paint_metal', verts=18)
    o = last(); deform([o], lambda x, y, z, sx=sx: (sx * 1.6 + x, 5.5 + z, -6.5 - y))
    ring(0.48, 0.62, 0, 0.12, 'galv', verts=18)
    o = last(); deform([o], lambda x, y, z, sx=sx: (sx * 1.6 + x, 5.5 + z, -7.1 - y))
    box((0.3, 0.7, 0.3), (sx * 1.6, 4.75, -6.6), 'iron', bevel=0.04)
# A front weight frame and bumper below the grille.
box((5.6, 0.9, 1.1), (0, 2.4, -7.2), 'iron', bevel=0.12)
for k in range(5):
    box((0.95, 0.75, 0.6), (-2.1 + k * 1.05, 2.4, -7.9), 'body', bevel=0.12)
# Side vents: three louvres each side near the front.
for sx in (-1, 1):
    for k in range(3):
        box((0.15, 0.25, 2.0), (sx * 2.42, 5.6 - k * 0.5, -4.6), 'iron', bevel=0.04)

# ---- cab: base, roll-bar posts, lipped roof, seat, steering wheel, step plates
box((5.6, 3, 5), (0, 5, 3), 'body', bevel=0.4, segs=2)
smooth(last())
cabY0, cabY1 = 6.5, 11.95
for x in (-2.6, 2.6):
    for z in (1, 5):
        cylinder(0.24, cabY1 - cabY0 + 0.2, (x, (cabY0 + cabY1) / 2, z), 'iron', verts=10)
roof = box((6, 0.5, 5.4), (0, cabY1 + 0.25, 3), 'body', bevel=0.2)
box((6.3, 0.18, 5.7), (0, cabY1 + 0.02, 3), 'iron', bevel=0.06)
box((1.8, 0.35, 1.5), (0, cabY0 + 0.5, 3.9), 'rubber', bevel=0.15)          # seat pan
box((1.8, 1.6, 0.35), (0, cabY0 + 1.4, 4.75), 'rubber', rot=(0.15, 0, 0), bevel=0.15)
cylinder(0.12, 0.6, (0, cabY0 + 0.05, 3.9), 'iron', verts=8)                 # seat spring post
plank((0, cabY0 + 0.3, 1.1), (0, cabY0 + 1.9, 2.1), 0.18, 0.18, 'iron', up=(1, 0, 0), bevel=0.04)
for sx in (-1, 1):
    box((0.8, 0.12, 1.4), (sx * 3.0, 3.2, 1.6), 'plate', bevel=0.03)          # step plates
    box((0.15, 1.2, 0.15), (sx * 3.0, 3.8, 1.0), 'iron', bevel=0.03)
# Steering wheel: a thin rubber disc tipped back towards the seat.
cylinder(0.75, 0.14, (0, cabY0 + 2.05, 2.2), 'rubber', verts=20)
whl = last()
deform([whl], lambda x, y, z: (x, cabY0 + 2.05 + (y - cabY0 - 2.05) * math.cos(0.6) - (z - 2.2) * math.sin(0.6), 2.2 + (y - cabY0 - 2.05) * math.sin(0.6) + (z - 2.2) * math.cos(0.6)))

for sx in (-1, 1):
    plank((sx * 2.6, 10.5, 1.0), (sx * 3.6, 10.9, 0.6), 0.12, 0.12, 'iron', bevel=0)     # mirror arms
    box((0.12, 1.0, 0.7), (sx * 3.65, 10.9, 0.6), 'glass', bevel=0.04)
    box((0.6, 0.45, 0.4), (sx * 2.2, 12.7, 5.6), 'iron', bevel=0.06)                   # work lamps
    box((0.45, 0.3, 0.06), (sx * 2.2, 12.7, 5.82), 'glass', bevel=0.02)

# ---- exhaust: a muffler and a stack with a hinged rain cap
cylinder(0.32, 5, (1.6, 9, -4.5), 'iron', verts=12, bevel=0.03)
cylinder(0.5, 1.8, (1.6, 7.6, -4.5), 'iron', verts=14, bevel=0.08)
box((0.85, 0.08, 0.85), (1.6, 11.55, -4.5), 'iron', rot=(-0.35, 0, 0), bevel=0.02)

# ---- wheels: lugged tyres on dished rims with an orange hub (tinted), arched mudguards
def wheel(x, y, z, r, width, lugs):
    side = 1 if x > 0 else -1
    t = cylinder(r * 0.9, width, (x, y, z), 'rubber', axis='X', verts=28, bevel=0.25)
    smooth(t)
    for k in range(lugs):
        a = k / lugs * math.pi * 2
        for half in (-1, 1):
            # Chevron lugs: each half angled the other way.
            cy, cz = y + math.sin(a) * r * 0.93, z + math.cos(a) * r * 0.93
            box((width * 0.46, r * 0.14, r * 0.3), (x + half * width * 0.24, cy, cz), 'rubber',
                rot=(math.pi / 2 - a + half * 0.35, 0, 0), bevel=0.05)
    cylinder(r * 0.58, width + 0.08, (x, y, z), 'hub', axis='X', verts=24, bevel=0.06)
    cylinder(r * 0.22, width + 0.2, (x, y, z), 'iron', axis='X', verts=12, bevel=0.04)
    for k in range(6):
        a = k / 6 * math.pi * 2
        cylinder(0.07, 0.15, (x + side * (width * 0.5 + 0.06), y + math.sin(a) * r * 0.32, z + math.cos(a) * r * 0.32), 'iron', axis='X', verts=6)

for x in (-3.6, 3.6):
    wheel(x, 3.5, 3.5, 3.5, 1.8, 18)
    wheel(x * 0.85, 2, -5, 2, 1.2, 12)
    # Mudguard: an arc of painted steel over the big wheel, with a flat top as in the kit.
    pts = []
    for k in range(13):
        a = math.radians(15 + k * 12.5)
        pts.append((3.5 + math.cos(a) * 4.0, 3.5 + math.sin(a) * 4.0))
    for k in reversed(range(13)):
        a = math.radians(15 + k * 12.5)
        pts.append((3.5 + math.cos(a) * 3.75, 3.5 + math.sin(a) * 3.75))
    prism(pts, -1.1, 1.1, 'body', bevel=0.05)
    mg = last()
    deform([mg], lambda px, py, pz, x=x: (x + pz, py, px))
    smooth(mg)

# ---- tow hitch at the back
box((1.4, 0.4, 1.2), (0, 2.6, 6.0), 'iron', bevel=0.08)
cylinder(0.18, 0.8, (0, 2.6, 6.4), 'iron', verts=8)

kit.export('tractor', OUT)
