"""
The team coop (object overhaul, phase 4), matching the kit's coop in kits.ts at scale 1 (house
22 x 11 x 16 on legs at z 10..26, gable roof to 20.5, pop-hole and ramp at the front, nest
boxes on +X, wire run on -X, flagpole at x -9 z 2, egg pad at the origin). The walls and nest
boxes are "team": white boards the game tints to the team's colour. The flag cloth, the
glowing pad, the straw and the lamp stay the kit's (they move, glow or are gameplay).

Why each piece (see the plan): a team base must read from across the map, so the team colour
is a big painted surface with white trim and a dark roof for contrast; real board walls with
worn paint, a shingled roof with fascia and ridge, chunky legs on stone pads, a cleated ramp
up to an arched pop-hole, lidded nest boxes, a framed window, a post-and-wire run, a proper
iron flagpole with a brass ball, and a stone-and-brass ring round the egg pad so the objective
looks important.

Run: blender -b --python art/props/coop.py
"""
import sys, os, math, random
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bmesh
import kit
from kit import box, cylinder, plank, prism, ring, deform, rb

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'out')
random.seed(41)
kit.reset()

# ---- the house on legs
box((22, 11, 16), (0, 8.5, 18), 'team', bevel=0.06)
for z in (10.3, 25.7):
    prism([(-11, 14), (11, 14), (0, 20.5)], z - 0.3, z + 0.3, 'team', bevel=0.03)
for x in (-11, 11):
    for z in (10, 26):
        box((1.0, 11.2, 1.0), (x, 8.5, z), 'trim_white', bevel=0.12)
for y in (3.5, 14):
    box((22.6, 0.9, 0.7), (0, y, 9.6), 'trim_white', bevel=0.1)
    box((22.6, 0.9, 0.7), (0, y, 26.4), 'trim_white', bevel=0.1)
for x in (-10, 10):
    for z in (11, 25):
        box((1.4, 4.0, 1.4), (x, 1.5, z), 'timber_dark', bevel=0.15)
        box((2.0, 0.6, 2.0), (x, -0.2, z), 'fieldstone', bevel=0.15)
box((20.5, 0.8, 15), (0, 2.9, 18), 'timber_dark', bevel=0.1)  # floor frame under the house

# ---- roof: two shingled slabs with fascia, rake boards and a ridge cap
TH, EAVE = 0.8, 1.3
slope = math.atan2(6.5, 11)
for side in (-1, 1):
    e = (side * (11 + EAVE * math.cos(slope)), 14 - EAVE * math.sin(slope))
    r = (0, 20.5)
    n = (side * math.sin(slope), math.cos(slope))
    pts = [e, r, (r[0] + n[0] * TH, r[1] + n[1] * TH), (e[0] + n[0] * TH, e[1] + n[1] * TH)]
    sl = prism(pts, 10 - 1.2, 26 + 1.2, 'shingle_wood', bevel=0.05, zcuts=6)
    deform([sl], lambda x, y, z: (x, y - 0.18 * max(0.0, 1 - ((z - 18) / 9.2) ** 2) * (1 - abs(x) / 12), z))
    plank((e[0] + side * 0.2, e[1] + 0.2, 8.6), (e[0] + side * 0.2, e[1] + 0.2, 27.4), 0.9, 0.35, 'trim_white', up=(0, 1, 0), bevel=0.08)
for z in (8.75, 27.25):
    for side in (-1, 1):
        a = (side * (11 + EAVE), 14 - EAVE * math.tan(slope) + TH - 0.2)
        plank((a[0], a[1], z), (0, 20.5 + TH - 0.15, z), 0.9, 0.4, 'trim_white', up=(0, 1, 0), bevel=0.08)
for side in (-1, 1):
    plank((0.45 * side, 21.3, 8.8), (0.45 * side, 21.3, 27.2), 1.0, 0.25, 'shingle_wood', up=(-side * math.sin(0.55), math.cos(0.55), 0), bevel=0.05)

# ---- pop-hole (arched, dark), a little hood over it, and the cleated ramp
bm = bmesh.new()
bmesh.ops.create_circle(bm, cap_ends=True, segments=18, radius=1.9)
hole = kit._obj(bm, 'iron')
hole.matrix_world = kit.Matrix.Translation(rb(0, 6.0, 9.72)) @ kit.Matrix.Rotation(-math.pi / 2, 4, 'X')
ring(1.9, 2.4, -0.25, 0.25, 'trim_white', verts=18, at=(0, 0))
deform([kit.bpy.context.scene.objects[-1]], lambda x, y, z: (x, 6.0 - z, 9.7 + y))
box((5.0, 0.3, 1.4), (0, 8.6, 9.0), 'shingle_wood', rot=(0.35, 0, 0), bevel=0.05)
t = -0.38
c, s = math.cos(t), math.sin(t)
def on_ramp(u, v, w):  # u across, v along (towards the coop is +), w up off the boards
    return (u, 2.4 + v * -s + w * c, 5 + v * c + w * s)
plank(on_ramp(0, -4.5, 0), on_ramp(0, 4.5, 0), 4.0, 0.6, 'boards_raw', up=(1, 0, 0), bevel=0.08)
for v in (-3.0, -1.0, 1.0, 3.0):
    plank(on_ramp(-1.8, v, 0.4), on_ramp(1.8, v, 0.4), 0.3, 0.3, 'timber_dark', up=(0, 0, 1), bevel=0.05)

# ---- nest boxes on +X under one lid, each with a dark opening and a perch
for i in range(3):
    z = 13 + i * 5
    box((4, 4, 5), (13, 7, z), 'team', bevel=0.08)
    box((0.12, 2.2, 3.0), (15.05, 6.7, z), 'iron', bevel=0.0)
    box((4.3, 0.4, 0.4), (13.2, 5.0, z - 2.5), 'trim_white', bevel=0.06)
for z in (10.4, 25.6):
    box((4.4, 4.4, 0.4), (13, 7, z), 'trim_white', bevel=0.08)
box((0.4, 0.4, 15.4), (15.4, 5.2, 18), 'boards_raw', bevel=0.08)  # perch rail
prism([(10.8, 9.0), (15.6, 9.0), (15.6, 9.4), (10.8, 10.9)], 10.2, 25.8, 'shingle_wood', bevel=0.05)

# ---- window and the lamp's bracket
wx, wy, wz = -6, 10, 9.78
box((4.4, 2.8, 0.2), (wx, wy, wz), 'glass', bevel=0.02)
for (u, v, bw, bh) in ((0, 1.65, 5.4, 0.5), (0, -1.65, 5.4, 0.5), (-2.45, 0, 0.5, 2.8), (2.45, 0, 0.5, 2.8), (0, 0, 0.2, 2.8)):
    box((bw, bh, 0.4), (wx + u, wy + v, wz - 0.12), 'trim_white', bevel=0.08)
box((5.8, 0.35, 0.8), (wx, wy - 2.1, wz - 0.3), 'trim_white', bevel=0.08)
box((0.3, 0.3, 1.0), (6, 13.2, 9.3), 'iron', bevel=0.05)
box((1.4, 0.25, 1.4), (6, 13.3, 9.2), 'iron', bevel=0.05)

# ---- wire run on -X: posts, top and bottom rails, wire as fine strands
for i in range(4):
    z = 10 + i * 5.3
    box((0.55, 5.2, 0.55), (-19, 2.5, z), 'timber_dark', bevel=0.08)
for y in (0.4, 4.9):
    box((0.3, 0.3, 15.9), (-19, y, 17.95), 'timber_dark', bevel=0.05)
    for z in (10, 25.9):
        box((8, 0.3, 0.3), (-15, y, z), 'timber_dark', bevel=0.05)
for k in range(14):
    yy = 0.7 + k * 0.32
    box((0.05, 0.05, 15.9), (-19.05, yy, 17.95), 'iron', bevel=0.0)
    for z in (10.05, 25.85):
        box((8, 0.05, 0.05), (-15, yy, z), 'iron', bevel=0.0)

# ---- flagpole: iron pole on a stone base with a brass ball (the cloth is the kit's, it swings)
box((1.8, 0.8, 1.8), (-9, 0.3, 2), 'fieldstone', bevel=0.15)
cylinder(0.3, 26, (-9, 13, 2), 'iron', verts=12, bevel=0.04)
bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=14, v_segments=8, radius=0.65)
kit._obj(bm, 'brass').location = rb(-9, 26.4, 2)
for y in (20.5, 25.5):
    cylinder(0.42, 0.3, (-9, y, 2), 'brass', verts=12, bevel=0.05)

# ---- the egg pad's surround: a fieldstone ring and a brass rim (the glowing pad is the kit's)
ring(6.6, 8.0, 0.0, 0.8, 'fieldstone', verts=40)
ring(6.5, 7.5, 0.8, 1.05, 'brass', verts=48)

kit.export('coop', OUT, roof_uv={'fieldstone': None})
