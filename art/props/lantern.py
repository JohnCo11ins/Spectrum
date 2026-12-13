"""
Lantern cage (object overhaul 6.06): run `blender -b --python art/props/lantern.py`.
Centred on the kit's lamp glow block (1.2 x 1.6 x 1.2), which stays as the lit glass inside:
an iron frame with corner posts, a base plate, a pyramid cap with a vent and a ring to hang it.

Why: lights draw the eye at night, and a bare glowing cube is the plainest thing on a wall.
"""
import sys, os, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
import kit
from kit import box, cylinder, prism, deform

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'out')
kit.reset()
for sx in (-1, 1):
    for sz in (-1, 1):
        box((0.14, 1.7, 0.14), (sx * 0.64, 0, sz * 0.64), 'iron', bevel=0.03)
box((1.5, 0.2, 1.5), (0, -0.92, 0), 'iron', bevel=0.05)
box((1.45, 0.14, 1.45), (0, 0.88, 0), 'iron', bevel=0.04)
prism([(-0.78, 0), (0.78, 0), (0, 0.55)], -0.78, 0.78, 'iron', bevel=0.03)
o = bpy.context.scene.objects[-1]
deform([o], lambda x, y, z: (x, 0.95 + y, z * (1 - y / 0.55)))
cylinder(0.18, 0.2, (0, 1.55, 0), 'iron', verts=10)
cylinder(0.3, 0.06, (0, 1.85, 0), 'iron', axis='Z', verts=14)
for sx in (-1, 1):
    box((0.06, 1.4, 0.06), (sx * 0.64, 0, 0), 'iron')
    box((0.06, 1.4, 0.06), (0, 0, sx * 0.64), 'iron')
kit.export('lantern', OUT)
