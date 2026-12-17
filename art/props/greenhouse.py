"""
The greenhouse (object overhaul, phase 3), matching the kit's greenhouse in kits.ts (18 x 30,
walls to 9, ridge along Z at 14.7, doorway at -Z), so collisions stay the kit's. The glass
panes stay the kit's own (they break when shot); this model is everything round them.

Why each piece (see the plan): a brick knee wall with a stone coping on a concrete plinth;
slim white glazing bars that split each pane into narrow lites, as real greenhouses are
glazed, so the big flat panes read as many small ones; a ridge with iron cresting and finials,
a propped-open roof vent, gutters; a proper door frame; slatted potting benches on trestles.

Run: blender -b --python art/props/greenhouse.py
"""
import sys, os, math, random
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bmesh
import kit
from kit import box, cylinder, plank, prism, deform, rb

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'out')
random.seed(31)
kit.reset()
W, D, H, KNEE, RISE = 18.0, 30.0, 9.0, 2.0, 5.2
HW, HD = W / 2, D / 2
RY = H + 0.5 + RISE

# ---- plinth, knee wall, coping (front left open for the door)
box((W + 1, 1, D + 1), (0, 0, 0), 'concrete', bevel=0.12)
for side in (-1, 1):
    box((0.7, KNEE - 0.5, D - 0.6), (side * HW, 0.5 + (KNEE - 0.5) / 2, 0), 'brick', bevel=0.05)
box((W + 0.7, KNEE - 0.5, 0.7), (0, 0.5 + (KNEE - 0.5) / 2, HD), 'brick', bevel=0.05)
for side in (-1, 1):
    box((6.3, KNEE - 0.5, 0.7), (side * 6.15, 0.5 + (KNEE - 0.5) / 2, -HD), 'brick', bevel=0.05)
for side in (-1, 1):
    box((1.1, 0.3, D + 0.4), (side * HW, KNEE + 0.15, 0), 'concrete', bevel=0.08)
box((W + 1.1, 0.3, 1.1), (0, KNEE + 0.15, HD), 'concrete', bevel=0.08)
for side in (-1, 1):
    box((6.5, 0.3, 1.1), (side * 6.15, KNEE + 0.15, -HD), 'concrete', bevel=0.08)

# ---- walls: posts every 6, sill and head rails, glazing bars every 1.4 between
GY0, GY1 = KNEE + 0.3, H
for side in (-1, 1):
    x = side * HW
    z = -HD
    while z <= HD + 0.01:
        box((0.5, H - 0.5, 0.5), (x, 0.5 + (H - 0.5) / 2, z), 'trim_white', bevel=0.08)
        z += 6
    for y in (GY0 + 0.15, (GY0 + GY1) / 2 + 0.6):
        box((0.35, 0.25, D), (x + side * 0.12, y, 0), 'trim_white', bevel=0.05)
    for k in range(30):
        zz = -HD + 0.2 + k * 1.0
        if abs(((zz + HD) % 6)) < 0.5 or abs(((zz + HD) % 6) - 6) < 0.5:
            continue
        box((0.25, GY1 - GY0, 0.14), (x + side * 0.14, (GY0 + GY1) / 2, zz), 'trim_white', bevel=0.03)
for face in (-1, 1):
    z = face * HD
    for x in (-3, 3):
        box((0.5, H - 0.5, 0.5), (x, 0.5 + (H - 0.5) / 2, z), 'trim_white', bevel=0.08)
    for k in range(18):
        xx = -HW + 0.5 + k * 1.0
        if face < 0 and -3.4 < xx < 3.4:
            continue
        if any(abs(xx - p) < 0.5 for p in (-3, 3)):
            continue
        box((0.14, GY1 - GY0, 0.25), (xx, (GY0 + GY1) / 2, z + face * 0.14), 'trim_white', bevel=0.03)
    box((W + 0.5, 0.5, 0.5), (0, H + 0.25, z), 'trim_white', bevel=0.08)
for side in (-1, 1):
    box((0.5, 0.5, D - 0.5), (side * HW, H + 0.25, 0), 'trim_white', bevel=0.08)

# ---- door frame at the front: posts, a head with a little pediment, a threshold
box((6.4, 0.6, 0.6), (0, 7.4, -HD - 0.05), 'trim_white', bevel=0.1)
prism([(-3.4, 7.7), (3.4, 7.7), (0, 9.0)], -HD - 0.35, -HD + 0.25, 'trim_white', bevel=0.06)
box((6.0, 0.2, 0.9), (0, 0.55, -HD), 'concrete', bevel=0.05)

# ---- roof: rafters every 2 over the glass, ridge with cresting and finials, a vent, gutters
slope = math.atan2(RISE, HW)
for side in (-1, 1):
    for k in range(16):
        z = -HD + k * 2.0
        e = (side * (HW + 0.5), H + 0.5 - 0.5 * math.tan(slope) + 0.35)
        plank((e[0], e[1], z), (0, RY + 0.35, z), 0.3 if k % 3 else 0.45, 0.25, 'trim_white', up=(0, 0, 1), bevel=0.05)
    gz = side * (HW + 0.6)
    box((0.5, 0.45, D + 1.0), (gz, H + 0.3, 0), 'sheet_steel', bevel=0.12)
for face in (-1, 1):  # rake trims and gable centre bar
    for side in (-1, 1):
        plank((side * (HW + 0.5), H + 0.5, face * (HD + 0.1)), (0, RY + 0.1, face * (HD + 0.1)), 0.45, 0.4, 'trim_white', up=(0, 0, 1), bevel=0.08)
    box((0.3, RISE, 0.35), (0, H + 0.5 + RISE / 2, face * HD), 'trim_white', bevel=0.05)
box((0.6, 0.6, D + 0.8), (0, RY + 0.3, 0), 'trim_white', bevel=0.12)
# Cresting: a row of little iron fleur shapes along the ridge.
z = -HD + 0.5
while z < HD:
    box((0.12, 0.7, 0.12), (0, RY + 0.95, z), 'iron', bevel=0.02)
    box((0.08, 0.32, 0.32), (0, RY + 1.4, z), 'iron', rot=(math.pi / 4, 0, 0), bevel=0.0)
    z += 0.75
box((0.1, 0.12, D), (0, RY + 1.25, 0), 'iron', bevel=0.02)
for face in (-1, 1):
    cylinder(0.12, 1.4, (0, RY + 1.0, face * (HD + 0.3)), 'iron', verts=8, bevel=0.02)
    bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=10, v_segments=6, radius=0.3)
    kit._obj(bm, 'iron').location = rb(0, RY + 1.8, face * (HD + 0.3))
# A vent panel on one slope, propped open on a stay.
vz = 4.0
a0 = (2.0, RY - 2.0 * math.tan(slope) + 0.3); a1 = (5.5, RY - 5.5 * math.tan(slope) + 0.3)
for z0 in (vz - 1.5, vz + 1.5):
    plank((a0[0], a0[1] + 0.15, z0), (a1[0] - 0.3, a1[1] + 1.4, z0), 0.25, 0.2, 'trim_white', up=(0, 0, 1), bevel=0.05)
plank((a1[0] - 0.3, a1[1] + 1.4, vz - 1.5), (a1[0] - 0.3, a1[1] + 1.4, vz + 1.5), 0.25, 0.2, 'trim_white', up=(0, 1, 0), bevel=0.05)
plank((a1[0], a1[1] + 0.1, vz), (a1[0] - 0.4, a1[1] + 1.35, vz), 0.1, 0.1, 'iron', bevel=0.0)

# ---- benches: slatted tops on trestles, both sides
for side in (-1, 1):
    bx = side * (HW - 3)
    for k in range(5):
        plank((bx - 1.6 + k * 0.8, 3.55, -HD + 3.2), (bx - 1.6 + k * 0.8, 3.55, HD - 3.2), 0.65, 0.25, 'boards_raw', up=(1, 0, 0), wobble=0.02, bevel=0.04)
    for zz in (-(HD - 5), 0, HD - 5):
        for dx in (-1.5, 1.5):
            box((0.35, 2.9, 0.35), (bx + dx, 0.5 + 1.45, zz), 'timber_dark', bevel=0.06)
        box((3.6, 0.35, 0.4), (bx, 3.25, zz), 'timber_dark', bevel=0.06)
        box((3.2, 0.25, 0.3), (bx, 1.4, zz), 'timber_dark', bevel=0.05)

# ---- wear (map objects plan 8.03): moss round the base and along the curbs, rust runs
import wear
wear.moss_rect(0, 0, HW + 0.5, HD + 0.5, 30, 831, gaps=((-3.5, 3.5, -1),))
for k, z in enumerate((-HD + 3, -6, 2, 9, HD - 3)):
    for side in (-1, 1):
        wear._blob(side * HW, KNEE + 0.35, z + k * 0.3, 0.45, 'moss', flat=0.4)
wear.rust_runs([(side * (HW + 0.4), KNEE - 0.1, z, side, 0) for side in (-1, 1) for z in (-HD + 4, 0, HD - 4)], 832, length=(0.8, 1.6))

kit.export('greenhouse', OUT)
