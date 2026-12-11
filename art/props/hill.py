"""
The King of the Haystack hill (object overhaul 4.03): run `blender -b --python art/props/hill.py`.
Matches hillMound() in kits.ts: four stacked hay layers (radius 19, 15.5, 12, 8.5; 5, 5, 5, 4.5
high), a ramp of bales up the -Z side (columns 6 x 4 stepping 2.4 higher each), a flagpole at
(5, 5) on top. The pennant stays the kit's.

Why: the whole mode is fought on it, so it should look like a real hay mountain rather than
four stacked discs: lumpy, slumped layers with soft shoulders in a fibrous straw texture,
real stacked bales with twine for the ramp, loose straw clumps round the foot, pitchforks
stuck in the hay, and an iron-banded pole with a brass ball.
"""
import sys, os, math, random
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
import kit
from kit import box, cylinder, plank, deform

random.seed(19)
kit.reset()
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'out')

def last():
    return bpy.context.scene.objects[-1]

layers = [(19, 5), (15.5, 5), (12, 5), (8.5, 4.5)]
y = 0.0
for i, (r, h) in enumerate(layers):
    cylinder(r, h + 0.6, (0, y + h / 2 + 0.1, 0), 'straw', verts=56, bevel=1.4)
    ph = random.uniform(0, 6)
    yb, yt = y, y + h
    def lump(x, yy, z, ph=ph, yb=yb, yt=yt, r=r, i=i):
        a = math.atan2(z, x)
        k = 1 + 0.035 * math.sin(5 * a + ph) + 0.02 * math.sin(11 * a + 2 * ph) + 0.012 * math.sin(23 * a)
        # Slumped: a touch wider low down, the top dipping a little toward the edge.
        t = (yy - yb) / (yt - yb + 0.6)
        k *= 1.03 - 0.05 * t
        d = math.hypot(x, z) / r
        return (x * k, yy - (0.35 * d * d if yy > yt - 0.2 else 0), z * k)
    deform([last()], lump)
    for p in last().data.polygons: p.use_smooth = True
    y += h

# Loose straw clumps round the foot.
for k in range(22):
    a = k / 22 * math.pi * 2 + random.uniform(-0.12, 0.12)
    if abs(math.sin(a) + 1) < 0.15: continue  # not across the bale ramp
    rr = 19.4 + random.uniform(-0.4, 1.4)
    box((random.uniform(3.0, 4.6), random.uniform(1.2, 1.9), random.uniform(2.4, 3.4)),
        (math.cos(a) * rr, 0.2, math.sin(a) * rr), 'straw', rot=(random.uniform(-0.2, 0.2), -a, random.uniform(-0.25, 0.25)), bevel=0.55)

# The bale ramp: stacked bales (2.4 high) with twine, a little crooked.
for i in range(8):
    for j in range(i + 1):
        cy = 1.2 + j * 2.4
        jit = (random.uniform(-0.12, 0.12), random.uniform(-0.04, 0.04))
        box((5.9, 2.35, 3.9), (jit[0], cy, -35 + i * 4 + jit[1]), 'straw', rot=(0, random.uniform(-0.03, 0.03), 0), bevel=0.3)
        for tx in (-1.6, 1.6):
            box((0.12, 2.42, 3.98), (tx + jit[0], cy, -35 + i * 4 + jit[1]), 'boards_raw', bevel=0.04)

# The flagpole: dark timber, iron bands, a brass ball.
top = y
cylinder(0.3, 16.6, (5, top + 7.9, 5), 'timber_dark', verts=10, bevel=0.04)
for yy in (top + 0.6, top + 8, top + 15.2):
    cylinder(0.38, 0.3, (5, yy, 5), 'iron', verts=12, bevel=0.04)
import bmesh
bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=14, v_segments=8, radius=0.5)
o = kit._obj(bm, 'brass'); o.location = kit.rb(5, top + 16.25, 5)

# Pitchforks stuck in the hay: a handle and an iron head with four tines.
for (px, pz, base_y, lean, turn) in ((-9, 7, 15.0, 0.35, 0.8), (11, -9, 10.0, -0.3, 2.2), (-6, -5, 19.3, 0.25, 4.0)):
    dx, dz = math.cos(turn) * math.sin(lean), math.sin(turn) * math.sin(lean)
    up = math.cos(lean)
    foot = (px, base_y - 0.8, pz)
    tip = (px + dx * 7, base_y - 0.8 + up * 7, pz + dz * 7)
    plank(foot, tip, 0.22, 0.22, 'timber_dark', up=(0, 0, 1) if abs(dz) < 0.9 else (1, 0, 0), bevel=0.06)
    for t in (-0.45, -0.15, 0.15, 0.45):
        a = (px + t * math.cos(turn + math.pi / 2), base_y - 0.8, pz + t * math.sin(turn + math.pi / 2))
        b = (a[0] - dx * 1.6, a[1] - up * 1.6, a[2] - dz * 1.6)
        plank(a, b, 0.08, 0.08, 'iron', up=(0, 0, 1), bevel=0.02)

kit.export('hill', OUT)
