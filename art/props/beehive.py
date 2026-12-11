"""
Beehive (object overhaul 6.05): run `blender -b --python art/props/beehive.py`.
Matches beehive() in kits.ts: a stand 4 x 1.4 x 4, three boxes 3.4 x 1.5 x 3.4 from y 1.4
(the middle one cream, tinted as "paint"), a lid 4 x 0.4 x 4 at y 6.1, a pitched roof to
y 7.2, the entrance slot and landing board at the front (-Z). The bees stay the kit's.

Why: hives are interactive (shoot one and the bees come out), so they should draw the eye.
Painted boxes with peeling paint and box-jointed corners, hand-hold slots, a telescoping
lid with a tin top under a little shingled roof held down by a brick, a landing board at the
entrance with honey dripping from it, and a timber stand on legs.
"""
import sys, os, math, random
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
import kit
from kit import box, cylinder, prism, deform

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'out')

def last():
    return bpy.context.scene.objects[-1]

random.seed(137)
kit.reset()
# Stand: a deck on four legs with a cross brace.
box((4, 0.4, 4), (0, 1.2, 0), 'timber_dark', bevel=0.06)
for x in (-1.7, 1.7):
    for z in (-1.7, 1.7):
        box((0.45, 1.0, 0.45), (x, 0.5, z), 'timber_dark', bevel=0.06)
for z in (-1.7, 1.7):
    box((3.4, 0.3, 0.25), (0, 0.45, z), 'timber_dark', bevel=0.04)
# Three boxes, each turned a hair, with hand-holds and box joints at the corners.
for i in range(3):
    mat = 'paint' if i == 1 else 'trim_white'
    y = 2.15 + i * 1.5
    yaw = (i - 1) * 0.04
    objs = []
    objs.append(box((3.4, 1.46, 3.4), (0, y, 0), mat, bevel=0.06))
    for sx in (-1, 1):
        objs.append(box((0.06, 0.25, 0.9), (sx * 1.71, y + 0.15, 0), 'timber_dark', bevel=0.02))
        objs.append(box((0.9, 0.25, 0.06), (0, y + 0.15, sx * 1.71), 'timber_dark', bevel=0.02))
        for sz in (-1, 1):
            for k in range(3):
                objs.append(box((0.08, 0.2, 0.08), (sx * 1.69, y - 0.5 + k * 0.5, sz * 1.69), 'boards_raw'))
    # Peeled patches showing bare wood.
    for k in range(2):
        objs.append(box((random.uniform(0.3, 0.7), random.uniform(0.2, 0.4), 0.04), (random.uniform(-1, 1), y + random.uniform(-0.4, 0.4), -1.71), 'boards_raw', bevel=0.01))
    c, s = math.cos(yaw), math.sin(yaw)
    deform(objs, lambda x, yy, z: (x * c + z * s, yy, -x * s + z * c))
# Telescoping lid with a tin top, the roof, and a brick.
box((4, 0.4, 4), (0, 6.1, 0), 'trim_white', bevel=0.06)
box((4.1, 0.08, 4.1), (0, 6.34, 0), 'galv', bevel=0.02)
for face in (-1, 1):
    prism([(0, 0), (2.15, 0), (0, 0.9)], -2.15, 2.15, 'shingle_wood', bevel=0.03)
    r = last()
    deform([r], lambda x, y, z, face=face: (z, 6.3 + y, face * x))
box((4.4, 0.15, 0.3), (0, 7.22, 0), 'timber_dark', bevel=0.04)               # ridge
box((1.0, 0.45, 0.5), (0.7, 7.45, 0.2), 'brick', rot=(0, 0.3, 0.05), bevel=0.05)
# Entrance slot, landing board and honey drips.
box((1.6, 0.3, 0.1), (0, 1.7, -1.72), 'rubber')
box((2, 0.15, 0.6), (0, 1.48, -1.95), 'boards_raw', bevel=0.03)
for x in (-0.5, 0.3, 0.7):
    box((0.12, random.uniform(0.2, 0.4), 0.06), (x, 1.3, -2.2), 'brass', bevel=0.03)
kit.export('beehive', OUT)
