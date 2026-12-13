"""
Hedges, stone walls and small plants (object overhaul 7.03, 7.04): run
`blender -b --python art/props/plants.py`.
Fitted to the game's boxes (artFit in dress.ts), so centred on their box:
  hedge      3.6 x 5.4 x 7.6   a run of hedge: leaf clumps with an uneven top and leaf sprays
                               ("leaves", "leafcard", tinted to the season's hedge colour)
  stonewall  2.8 x 3.1 x 5.4   a dry-stone wall: rough stones in two courses with flat
                               coping stones on top ("wallstone"), moss in the joints ("moss")
Placed at their root (ground at y 0):
  reeds      blades and cattails round the pond ("reed", "cattail")
  lilypad    a notched pad on the water ("lily"); lilyflower a water lily ("petals")
  flowers    a clump of daisy-like flowers on stems with leaves ("petals", "stem")
  bush       a low leafy bush ("leaves", "leafcard")
  tuft       grass tufts for the foot of trees and posts ("stem")
  mushrooms  a little ring of toadstools ("cap", "canvas")

Why: hedges and walls frame every field; small plants hide the seams where things meet the
ground and make the edges of the pond believable.
"""
import sys, os, math, random
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy, bmesh
import kit
from kit import rb, deform, box
from flora import limb, clump, card, smooth, ribbon, V

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'out')

# ---------------------------------------------------------------- hedge (centred box)
random.seed(501)
kit.reset()
W, H, L = 3.6, 5.4, 7.6
for k in range(5):
    z = -L / 2 + 0.6 + k * (L - 1.2) / 4
    top = H / 2 - random.uniform(0.2, 0.9)
    clump((random.uniform(-0.2, 0.2), (top - H / 2) / 2, z), 1.0, sub=3, squash=(W / 2, (top + H / 2) / 2, 1.3), seed=k, flat=0.05)
    clump((random.uniform(-0.3, 0.3), top - 0.6, z + random.uniform(-0.4, 0.4)), random.uniform(1.0, 1.4), sub=2, seed=10 + k)
for k in range(18):
    z = random.uniform(-L / 2, L / 2)
    side = random.choice((-1, 1))
    y = random.uniform(-H / 2 + 0.8, H / 2 - 0.4)
    card((side * W / 2 * 0.9, y, z), (side, 0.2, 0), 1.2, 1.2, twist=random.uniform(-0.3, 0.3))
for k in range(8):
    z = random.uniform(-L / 2, L / 2)
    card((random.uniform(-1, 1), H / 2 - 0.3, z), (0, 1, 0), 1.6, 1.6)
kit.export('hedge', OUT)

# ---------------------------------------------------------------- stone wall (centred box)
random.seed(511)
kit.reset()
W, H, L = 2.8, 3.1, 5.4
def stone(c, s, tilt):
    o = clump(c, 1.0, mat='wallstone', sub=1, squash=s, seed=random.randint(0, 999), flat=0.2)
    deform([o], lambda x, y, z, c=c: (x, c[1] + (y - c[1]) + (x - c[0]) * tilt, z))
    return o
y0 = -H / 2
for course, (h, w) in enumerate(((1.1, 1.35), (1.0, 1.15))):
    yc = y0 + 0.5 + course * 1.05
    z = -L / 2
    while z < L / 2:
        ln = random.uniform(0.9, 1.5)
        for side in (-1, 1):
            stone((side * w * 0.45, yc, z + ln / 2), (w * 0.55, h * 0.55, ln * 0.55), random.uniform(-0.08, 0.08))
        z += ln
z = -L / 2
while z < L / 2:
    ln = random.uniform(0.5, 0.8)
    stone((0, H / 2 - 0.35, z + ln / 2), (1.15, 0.38, ln * 0.6), random.uniform(-0.1, 0.1))
    z += ln
kit.export('stonewall', OUT)

# ---------------------------------------------------------------- reeds (ground at 0)
random.seed(521)
kit.reset()
for k in range(14):
    a = random.random() * 6.28
    r = random.uniform(0, 0.9)
    x, z = math.cos(a) * r, math.sin(a) * r
    h = random.uniform(3.5, 5.5)
    bend = random.uniform(0.3, 1.0)
    d = random.random() * 6.28
    pts = [(x + math.cos(d) * bend * t * t, h * t, z + math.sin(d) * bend * t * t) for t in (0, 0.33, 0.66, 1)]
    ribbon(pts, [0.22, 0.2, 0.14, 0.02], 'reed', normal_hint=(math.cos(d + 1.57), 0, math.sin(d + 1.57)))
for k in range(4):
    a = random.random() * 6.28
    x, z = math.cos(a) * 0.5, math.sin(a) * 0.5
    h = random.uniform(4.2, 5.8)
    limb((x, 0, z), (x + 0.1, h, z), 0.05, 0.035, mat='reed', verts=4, segs=1)
    limb((x + 0.1, h - 1.1, z), (x + 0.1, h - 0.1, z), 0.16, 0.15, mat='cattail', verts=8, segs=1)
    limb((x + 0.1, h - 0.1, z), (x + 0.1, h + 0.4, z), 0.03, 0.01, mat='reed', verts=3, segs=1)
kit.export('reeds', OUT)

# ---------------------------------------------------------------- lily pad and flower
random.seed(531)
kit.reset()
bm = bmesh.new()
c = bm.verts.new(rb(0, 0.05, 0))
ring = []
for k in range(19):
    a = 0.35 + k / 18 * (6.28 - 0.7)
    r = 1.5 * (1 + 0.04 * math.sin(k * 3))
    ring.append(bm.verts.new(rb(math.cos(a) * r, 0.0 + 0.04 * math.sin(k), math.sin(a) * r)))
for k in range(18):
    bm.faces.new((c, ring[k + 1], ring[k]))
o = kit._obj(bm, 'lily')
kit.export('lilypad', OUT)
kit.reset()
for ring_i, (n, L, rise) in enumerate(((8, 0.55, 0.3), (8, 0.42, 0.55))):
    for k in range(n):
        a = (k + ring_i * 0.5) / n * 6.28
        ribbon([(0, 0.05, 0), (math.cos(a) * L * 0.6, rise * 0.6, math.sin(a) * L * 0.6), (math.cos(a) * L, rise, math.sin(a) * L)], [0.08, 0.22, 0.03], 'petals', normal_hint=(0, 1, 0))
clump((0, 0.25, 0), 0.12, mat='cob', sub=1, flat=0)
kit.export('lilyflower', OUT)

# ---------------------------------------------------------------- flowers (ground at 0)
random.seed(541)
kit.reset()
for k in range(7):
    a = random.random() * 6.28
    r = random.uniform(0.2, 1.8)
    x, z = math.cos(a) * r, math.sin(a) * r
    h = random.uniform(0.9, 1.6)
    limb((x, 0, z), (x + random.uniform(-0.1, 0.1), h, z + random.uniform(-0.1, 0.1)), 0.04, 0.03, mat='stem', verts=4, segs=1)
    for l in range(2):
        la = random.random() * 6.28
        ribbon([(x, 0.1, z), (x + math.cos(la) * 0.25, 0.35, z + math.sin(la) * 0.25), (x + math.cos(la) * 0.5, 0.3, z + math.sin(la) * 0.5)], [0.05, 0.16, 0.02], 'stem', normal_hint=(0, 1, 0))
    for p in range(8):
        pa = p / 8 * 6.28
        ribbon([(x, h, z), (x + math.cos(pa) * 0.18, h + 0.05, z + math.sin(pa) * 0.18), (x + math.cos(pa) * 0.3, h + 0.02, z + math.sin(pa) * 0.3)], [0.05, 0.12, 0.03], 'petals', normal_hint=(0, 1, 0))
    clump((x, h + 0.05, z), 0.09, mat='cob', sub=1, flat=0)
kit.export('flowers', OUT)

# ---------------------------------------------------------------- bush (ground at 0)
random.seed(551)
kit.reset()
for k in range(5):
    a = k / 5 * 6.28
    clump((math.cos(a) * 1.0, 1.2 + random.uniform(-0.2, 0.3), math.sin(a) * 1.0), random.uniform(1.1, 1.4), sub=2, seed=k, flat=0.4)
clump((0, 1.8, 0), 1.4, sub=2, seed=9, flat=0.4)
for k in range(14):
    a = random.random() * 6.28
    e = random.uniform(-0.2, 0.9)
    d = (math.cos(a) * math.cos(e), math.sin(e), math.sin(a) * math.cos(e))
    card((d[0] * 1.7, 1.4 + d[1] * 1.3, d[2] * 1.7), d, 0.9, 0.9)
kit.export('bush', OUT)

# ---------------------------------------------------------------- grass tufts (ground at 0)
random.seed(561)
kit.reset()
for t in range(3):
    a = t / 3 * 6.28 + 0.4
    cx, cz = math.cos(a) * 1.6, math.sin(a) * 1.6
    for k in range(9):
        d = random.random() * 6.28
        h = random.uniform(0.6, 1.3)
        ribbon([(cx, 0, cz), (cx + math.cos(d) * 0.15, h * 0.6, cz + math.sin(d) * 0.15), (cx + math.cos(d) * 0.4, h, cz + math.sin(d) * 0.4)], [0.12, 0.08, 0.01], 'stem', normal_hint=(math.cos(d + 1.57), 0, math.sin(d + 1.57)))
kit.export('tuft', OUT)

# ---------------------------------------------------------------- mushrooms (ground at 0)
random.seed(571)
kit.reset()
for k in range(5):
    a = k / 5 * 6.28 + random.uniform(-0.3, 0.3)
    x, z = math.cos(a) * 0.7, math.sin(a) * 0.7
    h = random.uniform(0.3, 0.6)
    limb((x, 0, z), (x, h, z), 0.07, 0.06, mat='canvas', verts=6, segs=1)
    cp = clump((x, h, z), 1.0, mat='cap', sub=2, squash=(0.28, 0.2, 0.28), seed=k, flat=0.9)
kit.export('mushrooms', OUT)
