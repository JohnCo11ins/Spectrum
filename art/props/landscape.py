"""
Ground, water and landscape (object overhaul 8): run `blender -b --python art/props/landscape.py`.
Fitted to the game's boxes (artFit in dress.ts), centred on the box:
  boulder, boulder2  13 x 8 x 10   chiselled boulders ("rock") with moss on their tops ("moss")
  farhill            420 x 160 x 420  a far hill (its lower half is under the plain) with a
                     wooded crest: "hill" and "farleaves", tinted to the season
Placed at their root (ground at y 0):
  pebbles      a scatter of small stones along paths and round rocks ("rock")
  shorestones  flat stones half sunk at the water's edge, with pebbles ("rock")
  leaflitter   fallen leaves round a tree's foot in autumn ("leafcard", tinted)
  dock         planked jetty from the bank out along -Z (as buildPond lays it): planks with gaps,
               stringers, piles with rope lashings, a cleat and a ladder at the end
  bridge       plank footbridge in buildBridge's frame: deck planks across, beams, stone
               abutments, posts with caps and rails
  farfarm      a neighbouring farm's barn, silo and house as low, painted shapes, in
               buildBackdrop's frame (its fields stay as they are)
  fartown      the town's houses, church and water tower, the same way

Why: rocks ground the landscape; water's edge is where realism usually breaks; you walk on the
dock and bridges up close; scatter breaks up big flat areas; and the backdrop gives the world
depth instead of an edge.
"""
import sys, os, math, random
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy, bmesh
from mathutils import Vector
import kit
from kit import rb, deform, box, cylinder, plank, prism
from flora import limb, clump, card, smooth, V

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'out')

def chiselled(c, size, seed, mat='rock', planes=11, sub=3, moss=0.0):
    """A faceted stone: a ball cut by random planes, squashed to `size`; moss on the top facets."""
    rnd = random.Random(seed)
    cuts = []
    for k in range(planes):
        n = V(rnd.uniform(-1, 1), rnd.uniform(-0.6, 1), rnd.uniform(-1, 1)).normalized()
        cuts.append((n, rnd.uniform(0.72, 0.9)))
    cuts.append((V(0, -1, 0), 0.55))           # a flat underside to sit on
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=sub, radius=1.0)
    for v in bm.verts:
        p = V(v.co.x, v.co.z, -v.co.y)
        s = 1.0
        for n, d in cuts:
            dot = p.dot(n)
            if dot > d: s = min(s, d / dot)
        p = p * s
        p = p * (1 + 0.03 * math.sin(p.x * 9 + seed) * math.sin(p.z * 7))
        v.co = rb(c[0] + p.x * size[0] / 2, c[1] + p.y * size[1] / 2, c[2] + p.z * size[2] / 2)
    o = kit._obj(bm, mat)
    if moss > 0:
        bm = bmesh.new(); bm.from_mesh(o.data)
        bm.normal_update()
        drop = [f for f in bm.faces if f.normal.z < 0.75 or rnd.random() > moss]   # Blender Z is up
        bmesh.ops.delete(bm, geom=drop, context='FACES')
        for v in bm.verts: v.co += v.normal * 0.03 * max(size) / 10
        m = kit._obj(bm, 'moss')
    return o

# ---------------------------------------------------------------- boulders (centred box 13 x 8 x 10)
for name, seed in (('boulder', 601), ('boulder2', 602)):
    random.seed(seed)
    kit.reset()
    chiselled((0, 0, 0), (13, 8, 10), seed, moss=0.8)
    kit.export(name, OUT)

# ---------------------------------------------------------------- pebbles (ground at 0)
random.seed(611)
kit.reset()
for k in range(11):
    a = random.random() * 6.28; r = random.uniform(0, 2.4)
    s = random.uniform(0.25, 0.7)
    chiselled((math.cos(a) * r, s * 0.15, math.sin(a) * r), (s * 1.3, s * 0.7, s), 611 + k, planes=7, sub=1)
kit.export('pebbles', OUT)

# ---------------------------------------------------------------- shore stones (ground at 0)
random.seed(621)
kit.reset()
for k in range(5):
    a = random.uniform(-0.6, 0.6); r = random.uniform(0, 3)
    s = random.uniform(1.0, 2.2)
    chiselled((math.sin(a) * r * 1.6, 0.0, math.cos(a) * r * 0.5), (s * 1.5, s * 0.6, s), 621 + k, planes=9, sub=2, moss=0.5)
for k in range(9):
    a = random.random() * 6.28; r = random.uniform(0.5, 3.5)
    s = random.uniform(0.25, 0.55)
    chiselled((math.cos(a) * r, s * 0.1, math.sin(a) * r * 0.6), (s * 1.3, s * 0.6, s), 640 + k, planes=7, sub=1)
kit.export('shorestones', OUT)

# ---------------------------------------------------------------- leaf litter (ground at 0)
random.seed(631)
kit.reset()
for k in range(16):
    a = random.random() * 6.28; r = random.uniform(1.0, 6.5)
    x, z = math.cos(a) * r, math.sin(a) * r
    s = random.uniform(1.4, 2.4)
    bm = bmesh.new()
    t = random.random() * 6.28
    pts = []
    for (u, w) in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
        px = x + (u * math.cos(t) - w * math.sin(t)) * s / 2
        pz = z + (u * math.sin(t) + w * math.cos(t)) * s / 2
        pts.append(bm.verts.new(rb(px, 0.05 + random.uniform(0, 0.04), pz)))
    bm.faces.new(pts)
    kit._obj(bm, 'leafcard')
kit.export('leaflitter', OUT)

# ---------------------------------------------------------------- dock (from the bank along -Z)
random.seed(641)
kit.reset()
L = 22
for i in range(L // 2):
    z = -(i * 2 + 1)
    for k in range(2):
        zz = z - 0.5 + k * 1.0
        plank((-3.5, 0.0, zz + random.uniform(-0.04, 0.04)), (3.5 + random.uniform(-0.15, 0.15), random.uniform(-0.03, 0.03), zz),
              0.92, 0.22, 'boards_raw', up=(0, 0, 1), bevel=0.05)
for side in (-1, 1):
    box((0.5, 0.55, L), (side * 3.1, -0.45, -L / 2), 'timber_dark', bevel=0.08)
    for i in range(3):
        z = -(4 + i * 8)
        c = cylinder(0.45, 8.4, (side * 3.9, -2.9, z), 'timber_dark', verts=10, bevel=0.1)
        smooth(c)
        cylinder(0.5, 0.35, (side * 3.9, 0.7, z), 'rope', verts=8, bevel=0)
        cylinder(0.5, 0.25, (side * 3.9, 0.25, z), 'rope', verts=8, bevel=0)
        cylinder(0.47, 0.6, (side * 3.9, -4.5, z), 'moss', verts=8, bevel=0)       # green wet line
# Cross braces under the deck and a ladder down the end.
for i in range(3):
    plank((-3.9, -3.5, -(4 + i * 8)), (3.9, -0.8, -(4 + i * 8)), 0.35, 0.2, 'timber_dark', up=(0, 0, 1))
for side in (-0.6, 0.6):
    plank((side, 0.0, -L + 0.2), (side, -4.0, -L - 0.4), 0.18, 0.18, 'iron', up=(0, 0, 1))
for k in range(5):
    y = -0.6 - k * 0.8
    plank((-0.6, y, -L + 0.1 - k * 0.12), (0.6, y, -L + 0.1 - k * 0.12), 0.1, 0.1, 'iron', up=(0, 1, 0))
box((0.9, 0.2, 0.3), (2.6, 0.22, -L + 1.5), 'iron', bevel=0.06)               # cleat
cylinder(0.3, 0.15, (2.6, 0.3, -L + 1.5), 'rope', verts=8, bevel=0)
kit.export('dock', OUT)

# ---------------------------------------------------------------- bridge (buildBridge's frame)
random.seed(651)
kit.reset()
for i in range(18):
    z = -10.8 + i * 1.27
    plank((-4 + random.uniform(-0.1, 0.1), 0.1, z), (4 + random.uniform(-0.1, 0.1), 0.1 + random.uniform(-0.03, 0.03), z + random.uniform(-0.05, 0.05)),
          1.18, 0.3, 'boards_raw', up=(0, 0, 1), bevel=0.05)
for x in (-2.8, 2.8):
    box((0.8, 1, 22), (x, -0.8, 0), 'timber_dark', bevel=0.1)
for z in (-10.4, 10.4):
    for row in range(3):
        for col in range(4):
            sx = -4.5 + col * 2.25 + (row % 2) * 1.1
            box((2.1, 1.55, 2.0), (min(sx + 1.0, 3.9), -1.2 - row * 1.6, z), 'fieldstone', rot=(random.uniform(-0.04, 0.04), 0, random.uniform(-0.04, 0.04)), bevel=0.25)
for side in (-1, 1):
    plank((side * 3.8, 2.6, -11), (side * 3.8, 2.6 + random.uniform(-0.05, 0.05), 11), 0.45, 0.4, 'timber_dark', up=(0, 1, 0), bevel=0.08)
    plank((side * 3.8, 1.4, -11), (side * 3.8, 1.4, 11), 0.25, 0.25, 'timber_dark', up=(0, 1, 0), bevel=0.05)
    for z in (-10, -3.3, 3.3, 10):
        box((0.6, 3.2, 0.6), (side * 3.8, 1.3, z), 'timber_dark', bevel=0.08)
        cp = prism([(-0.4, 0), (0.4, 0), (0, 0.35)], z - 0.4, z + 0.4, 'timber_dark', bevel=0.03)
        deform([cp], lambda x, y, zz, side=side: (x + side * 3.8, y + 2.9, zz))
kit.export('bridge', OUT)

# ---------------------------------------------------------------- far hill (centred box 420 x 160 x 420)
random.seed(661)
kit.reset()
bm = bmesh.new()
bmesh.ops.create_icosphere(bm, subdivisions=3, radius=1.0)
o = kit._obj(bm, 'hill')
def hilly(x, y, z):
    # Blender's ball in Roblox axes: soften the top into a broad crown with gullies.
    n = 1 + 0.08 * math.sin(x * 5 + 1) * math.sin(z * 4 + 2) + 0.05 * math.sin(x * 11) * math.cos(z * 9)
    yy = y * (0.8 + 0.2 * (1 - y * y)) if y > 0 else y
    return (x * 210 * n, yy * 80 * n, z * 210 * n)
deform([o], hilly)
smooth(o)
for k in range(40):
    a = random.random() * 6.28; r = random.uniform(0.15, 0.75)
    x, z = math.cos(a) * r, math.sin(a) * r
    y = math.sqrt(max(0, 1 - r * r)) * 0.92
    s = random.uniform(16, 28)
    clump((x * 210, y * 80 + s * 0.3, z * 210), s, mat='farleaves', sub=2, seed=k, flat=0.5)
kit.export('farhill', OUT)

# ---------------------------------------------------------------- far farm (buildBackdrop's frame)
random.seed(671)
kit.reset()
# Barn: gambrel profile along Z, 40 wide, walls to 22, roof to 36.
prof = [(-20, 0), (20, 0), (20, 20), (14, 30), (0, 36), (-14, 30), (-20, 20)]
b = prism(prof, -28, 28, 'barn_red', bevel=0.4)
deform([b], lambda x, y, z: (x, y, z))
for side in (-1, 1):
    pts = [(side * 21, 19.6), (side * 14.6, 30.6), (side * 13.4, 31.4), (side * 19.8, 20.4)]
    prism([(p[0], p[1]) for p in pts], -29, 29, 'shingle_wood')
    pts = [(side * 14.6, 30.4), (0, 36.8), (0, 37.6), (side * 13.4, 31.4)]
    prism([(p[0], p[1]) for p in pts], -29, 29, 'shingle_wood')
box((14, 18, 0.6), (0, 9, 28.2), 'trim_white', bevel=0.2)
box((12, 16, 0.4), (0, 8.5, 28.5), 'barn_red')
for d in (-1, 1):
    plank((-6 * d, 0.5, 28.6), (6 * d, 16.5, 28.6), 0.8, 0.3, 'trim_white', up=(0, 0, 1))
# Silo with a dome at (50, 24, 10): 18 across, 48 tall from the ground.
c = cylinder(9, 46, (50, 21, 10), 'galv', verts=20)
smooth(c)
d = clump((50, 44, 10), 9.2, mat='sheet_steel', sub=2, flat=1.0)
for y in (8, 18, 28, 38):
    cylinder(9.3, 0.8, (50, y, 10), 'iron', verts=20, bevel=0)
# Farmhouse behind: white walls, dark roof, chimney.
box((26, 14, 18), (-44, 7, -20), 'clapboard_white', bevel=0.3)
r = prism([(-14, 14), (14, 14), (0, 23)], -30, -10, 'shingle_wood', bevel=0.2)
deform([r], lambda x, y, z: (x - 44, y, z))
box((3, 10, 3), (-50, 22, -16), 'brick', bevel=0.2)
for k in range(3):
    box((3, 4, 0.3), (-52 + k * 8, 8, -10.9), 'glass', bevel=0)
kit.export('farfarm', OUT)

# ---------------------------------------------------------------- far town (buildBackdrop's frame)
random.seed(681)
kit.reset()
walls = ['clapboard_white', 'brick', 'clapboard_white', 'barn_red']
for i in range(14):
    w = 18 + (i % 3) * 6
    h = 14 + (i % 4) * 5
    x, z = -140 + i * 22, (i % 3) * 26
    box((w, h, w), (x, h / 2, z), walls[i % 4], bevel=0.4)
    rf = prism([(-w / 2 - 1, h), (w / 2 + 1, h), (0, h + w * 0.45)], z - w / 2 - 1, z + w / 2 + 1, 'shingle_wood', bevel=0.3)
    deform([rf], lambda px, py, pz, x=x: (px + x, py, pz))
    for k in range(2):
        box((3, 4, 0.3), (x - w / 4 + k * w / 2, h * 0.55, z - w / 2 - 0.2), 'glass', bevel=0)
# Church: nave, tower, spire.
box((24, 40, 40), (30, 20, -40), 'clapboard_white', bevel=0.4)
rf = prism([(-13, 40), (13, 40), (0, 52)], -61, -19, 'shingle_wood', bevel=0.3)
deform([rf], lambda px, py, pz: (px + 30, py, pz))
box((12, 60, 12), (30, 60, -58), 'clapboard_white', bevel=0.3)
sp = cylinder(5.6, 32, (30, 106, -58), 'shingle_wood', verts=4)
deform([sp], lambda px, py, pz: (30 + (px - 30) * (1 - (py - 90) / 32), py, -58 + (pz + 58) * (1 - (py - 90) / 32)))
for side in (-1, 1):
    box((0.3, 8, 4), (30 + side * 6.1, 72, -58), 'iron')
# Water tower: tank on legs with a conical cap.
t = cylinder(15, 18, (-90, 70, -30), 'sheet_steel', verts=20)
smooth(t)
cap = cylinder(15.5, 7, (-90, 82, -30), 'sheet_steel', verts=20)
deform([cap], lambda px, py, pz: (-90 + (px + 90) * (1 - (py - 78.5) / 8), py, -30 + (pz + 30) * (1 - (py - 78.5) / 8)))
for lx, lz in ((-1, -1), (1, -1), (-1, 1), (1, 1)):
    plank((-90 + lx * 10, 0, -30 + lz * 10), (-90 + lx * 9, 61, -30 + lz * 9), 1.5, 1.5, 'iron', up=(0, 0, 1))
plank((-100, 30, -40), (-80, 30, -20), 0.6, 0.6, 'iron', up=(0, 1, 0))
kit.export('fartown', OUT)
