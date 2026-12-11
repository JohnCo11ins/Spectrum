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

# ---- hood: rounded box tapering a little towards the nose, with a domed top
hood = box((5, 4, 9), (0, 4.5, -2), 'body', bevel=0.7, segs=3)
deform([hood], lambda x, y, z: (x * (1 - 0.06 * max(0, (-z - 2) / 4.5)), y + (0.25 * (1 - (x / 2.5) ** 2) if y > 6.0 else 0), z))
smooth(hood)
box((5.3, 0.5, 9.3), (0, 2.6, -2), 'iron', bevel=0.15)  # frame rail under the hood
# Grille: a frame and vertical slats; a badge on top.
gz = -6.62
box((4.6, 3.2, 0.25), (0, 4.5, gz + 0.05), 'iron', bevel=0.05)
for k in range(9):
    box((0.18, 2.8, 0.3), (-1.8 + k * 0.45, 4.5, gz - 0.06), 'paint_metal', bevel=0.04)
box((4.9, 0.35, 0.4), (0, 6.15, gz - 0.05), 'body', bevel=0.1)
box((1.2, 0.5, 0.15), (0, 6.15, gz - 0.27), 'brass', bevel=0.05)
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
