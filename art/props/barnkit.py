"""
Inside the farm's barns (launch audit, missing art; server/world/kits.ts, barn()):

  stallwall   a stall's side, 10 long (X, the wall at -X, the aisle at +X), 5 high, standing at y 0
  manger      a slatted manger heaped with hay, 5 long (Z), 2.5 deep, back to -X, standing at y 0
  loftfront   the hayloft's front: a beam 37 long on two braced posts at x -10 and 10, its top at
              y 12.4 (floor at y 0), with a kerb, joist ends and a gap for the ladder at x 4

  blender -b --python art/props/barnkit.py [-- names]
"""
import sys, os, math, random
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
import kit
from kit import box, cylinder, plank, ring, deform
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'out')
def since(n): return list(bpy.context.scene.objects)[n:]


def stallwall():
    random.seed(3)
    for x, h in ((4.7, 6.4), (0, 5.0), (-4.75, 5.4)):
        box((0.75, h, 0.75), (x, h / 2, 0), 'timber_dark', bevel=0.1)
    box((1.1, 0.3, 1.1), (4.7, 6.5, 0), 'timber_dark', bevel=0.1); box((0.95, 0.5, 0.95), (4.7, 0.25, 0), 'iron', bevel=0.04)
    for s, z in ((1, -0.2), (-1, 0.2)):
        for i in range(5):
            y = 0.55 + i * 0.93
            if (i % 2 == 0) != (s > 0): continue
            box((9.4, 0.86, 0.24), (-0.05 + random.uniform(-0.05, 0.05), y, z * 0.3), 'boards_raw', rot=(0, 0, random.uniform(-0.007, 0.007)), bevel=0.06)
    box((9.6, 0.3, 0.7), (0, 4.95, 0), 'timber_dark', bevel=0.08)
    for x in (0, 4.7, -4.75):
        for i in range(5):
            for z in (-0.4, 0.4): cylinder(0.09, 0.08, (x, 0.55 + i * 0.93, z), 'iron', axis='Z', verts=6, bevel=0)
    # A coil of rope and a halter ring on the aisle post.
    cylinder(0.07, 0.5, (4.7, 5.4, -0.6), 'iron', axis='Z', verts=6, bevel=0)
    for k in range(3):
        n = len(bpy.context.scene.objects); ring(0.52 + k * 0.03, 0.66 + k * 0.03, -0.07, 0.07, 'burlap', 18); deform(since(n), lambda x, y, z: (4.7 + x, 4.75 + z * 1.15, -0.5 - k * 0.13 + y))


def manger():
    random.seed(4)
    for z in (-2.3, 2.3):
        box((0.35, 3.2, 0.35), (-1.0, 1.6, z), 'timber_dark', bevel=0.06); box((0.35, 2.3, 0.35), (0.95, 1.15, z), 'timber_dark', bevel=0.06); box((2.3, 0.3, 0.3), (0, 1.0, z), 'timber_dark', bevel=0.05)
    for s in (-1, 1): plank((s * 1.15, 2.95 if s < 0 else 2.35, -2.5), (s * 1.15, 2.95 if s < 0 else 2.35, 2.5), 0.4, 0.22, 'boards_raw', up=(0, 1, 0))
    for k in range(9):
        z = -2.1 + k * 0.525
        plank((-1.1, 2.9, z), (-0.25, 1.1, z), 0.3, 0.14, 'boards_raw', up=(0, 0, 1)); plank((1.1, 2.3, z), (0.25, 1.1, z), 0.3, 0.14, 'boards_raw', up=(0, 0, 1))
    box((0.7, 0.2, 4.7), (0, 1.1, 0), 'boards_raw', bevel=0.05)
    b = box((1.75, 1.5, 4.3), (0, 2.1, 0), 'straw', bevel=0.4, segs=3)
    bpy.context.view_layer.update()
    deform([b], lambda x, y, z: (x * (0.55 + 0.45 * min(1, (y - 1.3) / 1.0)), y + (0.28 * math.sin(z * 1.7) + 0.14 * math.cos(z * 3.1 + x * 2)) * (1 if y > 2 else 0), z))
    for k in range(34):
        x, z, a = random.uniform(-0.8, 0.9), random.uniform(-2, 2), random.uniform(0, 6.28); y = 2.75 + 0.25 * math.sin(z * 1.7)
        plank((x, y - 0.15, z), (x + 0.55 * math.cos(a), y + random.uniform(-0.1, 0.45), z + 0.55 * math.sin(a)), 0.05, 0.05, 'straw', bevel=0)


def loftfront():
    random.seed(6); T = 12.4
    box((37, 1.1, 0.9), (0, T - 1.35, 0.35), 'timber_dark', bevel=0.1)
    for x0, x1 in ((-18.4, 2.6), (5.4, 18.4)): box((x1 - x0, 0.55, 0.3), ((x0 + x1) / 2, T + 0.22, 0.05), 'boards_raw', bevel=0.06)
    box((37, 0.85, 0.16), (0, T - 0.4, -0.08), 'boards_raw', bevel=0.04)
    for i in range(12): box((0.45, 0.7, 0.35), (-16.5 + i * 3, T - 1.15, -0.2), 'boards_raw', bevel=0.05)
    for x in (-10, 10):
        box((1.2, T - 1.9, 1.2), (x, (T - 1.9) / 2, 0.35), 'timber_dark', bevel=0.12); box((1.8, 0.6, 1.8), (x, 0.3, 0.35), 'concrete', bevel=0.12); box((1.32, 0.5, 1.32), (x, 1.3, 0.35), 'iron', bevel=0.03)
        for s in (-1, 1):
            plank((x + s * 0.4, T - 5.2, 0.35), (x + s * 3.3, T - 1.9, 0.35), 0.7, 0.55, 'timber_dark')
            for y in (T - 4.9, T - 2.3): cylinder(0.13, 0.12, (x + s * (0.55 if y < T - 3 else 2.9), y, -0.02), 'iron', axis='Z', verts=6, bevel=0)
        box((0.16, 0.5, 0.5), (x, 7, -0.4), 'iron', bevel=0.03)


NAMES = {f.__name__: f for f in (stallwall, manger, loftfront)}
for n in (sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else NAMES): kit.reset(); NAMES[n](); kit.export(n, OUT)
