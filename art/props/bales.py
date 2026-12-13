"""
Hay bales (object overhaul 6.01): run `blender -b --python art/props/bales.py`.
Matches bales() in kits.ts. `balesquare`: a stack of square bales 5 x 3 x 3.2 (three at z 0,
three at z 3.4 turned a hair, two on top at z 1.7, one crowning it turned 0.2). `baleround`:
two round bales r 3.5, 6 wide on their sides (z 0 and 7.4) and one resting on them at z 3.7.

Why: the most common cover in the game. Real bales bulge softly, show flakes on the
cut faces and a rolled spiral on round ends, are tied with twine, and shed loose straw.
"""
import sys, os, math, random
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
import kit
from kit import box, cylinder, deform

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'out')

def last():
    return bpy.context.scene.objects[-1]

def smooth(o):
    for p in o.data.polygons: p.use_smooth = True

def square_bale(x, y, z, yaw):
    """A square bale (5 x 3 x 3.2) sitting with its foot at y, turned yaw about Y."""
    c, s = math.cos(yaw), math.sin(yaw)
    def place(px, py, pz):
        return (x + px * c + pz * s, y + py, z - px * s + pz * c)
    b = box((5, 3, 3.2), (0, 1.5, 0), 'straw', bevel=0.45, segs=3)
    ph = random.uniform(0, 6)
    def bulge(px, py, pz):
        # Soft sides that push out a little in the middle, and flake lines along the length.
        k = 1 + 0.05 * (1 - (px / 2.5) ** 2) * (1 if abs(pz) > 1.2 or abs(py - 1.5) > 1.2 else 0)
        flake = 0.04 * math.sin(px * 4.4 + ph)
        return place(px + (0 if abs(px) < 2.3 else flake), 1.5 + (py - 1.5) * k, pz * k)
    deform([b], bulge)
    smooth(b)
    for tx in (-1.3, 1.3):
        t = box((0.12, 3.12, 3.32), (0, 1.5, 0), 'boards_raw', bevel=0.04)
        deform([t], lambda px, py, pz, tx=tx: place(px + tx, 1.5 + (py - 1.5) * 1.03, pz * 1.03))
    # A few loose wisps on top.
    for k in range(2):
        w = box((random.uniform(0.8, 1.4), 0.12, 0.25), (0, 0, 0), 'straw', rot=(0, random.uniform(0, 3), 0))
        wx, wz = random.uniform(-2, 2), random.uniform(-1.2, 1.2)
        deform([w], lambda px, py, pz, wx=wx, wz=wz: place(px + wx, py + 3.08, pz + wz))

def round_bale(y, z):
    b = cylinder(3.5, 6, (0, y, z), 'straw', axis='X', verts=40, bevel=0.6)
    def bulge(px, py, pz):
        r = math.hypot(py - y, pz - z)
        k = 1 + 0.04 * (1 - (px / 3) ** 2)
        return (px, y + (py - y) * k, z + (pz - z) * k)
    deform([b], bulge)
    for p in b.data.polygons:
        p.use_smooth = abs(p.normal.x) < 0.7   # the flat ends stay flat-shaded
    # The rolled spiral on each end: a few raised rings, slightly off-centre.
    for sx in (-1, 1):
        for k, r0 in enumerate((2.2, 1.4)):
            cylinder(r0, 0.16 + k * 0.08, (sx * 3.0, y + 0.1, z + 0.08), 'straw', axis='X', verts=28, bevel=0.03)
    # Twine bands round the roll.
    for tx in (-1.5, 0, 1.5):
        cylinder(3.62, 0.1, (tx, y, z), 'boards_raw', axis='X', verts=40)

# ---- the square stack
random.seed(43)
kit.reset()
for i in range(3):
    square_bale(-5.1 + i * 5.1, 0, 0, 0)
for i in range(3):
    square_bale(-5.1 + i * 5.1, 0, 3.4, (i - 1) * 0.03)
for i in range(2):
    square_bale(-2.55 + i * 5.1, 3, 1.7, 0)
square_bale(0, 6, 1.7, 0.2)
# Loose straw on the ground round the foot.
for k in range(10):
    a = random.uniform(0, math.pi * 2)
    box((random.uniform(1.0, 1.8), 0.25, random.uniform(0.6, 1.0)), (math.cos(a) * 7.8 + 0, 0.1, 1.7 + math.sin(a) * 3.6), 'straw', rot=(0, random.uniform(0, 3), 0), bevel=0.1)
kit.export('balesquare', OUT)

# ---- the round stack
random.seed(47)
kit.reset()
round_bale(3.5, 0)
round_bale(3.5, 7.4)
round_bale(3.5 + math.sqrt(49 - 3.7 * 3.7), 3.7)
for k in range(8):
    a = random.uniform(0, math.pi * 2)
    box((random.uniform(1.0, 1.8), 0.25, random.uniform(0.6, 1.0)), (math.cos(a) * 4.0, 0.1, 3.7 + math.sin(a) * 8.0), 'straw', rot=(0, random.uniform(0, 3), 0), bevel=0.1)
kit.export('baleround', OUT)
