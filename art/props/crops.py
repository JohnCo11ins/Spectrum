"""
Crops (object overhaul 7.02): run `blender -b --python art/props/crops.py`.
Each piece replaces one of buildField()'s parts in scenery.ts and is fitted to that part's box
in the game (artFit in dress.ts), so the models are centred on their box:
  wheatrow  1.8 x 3.4 x 7.6   a strip of wheat stalks with bearded heads ("wheat", tinted)
  cornrow   1.3 x 9 x 5.6     two corn plants: stalks and arching leaves ("corn", tinted),
                              husked cobs ("cob") and tassels ("tassel", tinted)
  vine      1.4 x 1.2 x 8     a pumpkin vine with big lobed leaves and curly tendrils ("vine")
Placed at their root rather than fitted:
  sunflower  stalk 8 tall from the ground with leaves ("sunstalk"), and a head of petals
             ("petals") round a seed disc ("seedhead"), facing -Z, tipped forward
  pumpkin    a ribbed pumpkin centred on the kit's ball (2.2 across), with a curled stem

Why: fields cover large areas and players run through them. Rows of real stalks with heads,
corn plants with leaves and cobs, sunflowers with faces and pumpkins on leafy vines turn the
coloured slabs into crops.
"""
import sys, os, math, random
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy, bmesh
from mathutils import Vector
import kit
from kit import rb, deform
from flora import limb, clump, smooth, ribbon, V

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'out')

# ---------------------------------------------------------------- wheat row
# Crossed cards painted with wheat (wheatcard, transparent between the stalks): cheap enough for
# fields of them, and full from every side.
def vcard(p0, p1, y0, y1, mat):
    """A double-sided upright card from p0 to p1 (x, z) between heights y0 and y1."""
    bm = bmesh.new()
    dx, dz = p1[0] - p0[0], p1[1] - p0[1]
    L = math.hypot(dx, dz)
    nx, nz = -dz / L * 0.01, dx / L * 0.01
    for flip, (ox, oz) in ((False, (0, 0)), (True, (nx, nz))):
        q = [(p0[0] + ox, y0, p0[1] + oz), (p1[0] + ox, y0, p1[1] + oz), (p1[0] + ox, y1, p1[1] + oz), (p0[0] + ox, y1, p0[1] + oz)]
        vs = [bm.verts.new(rb(*c)) for c in q]
        bm.faces.new(tuple(reversed(vs)) if flip else vs)
    return kit._obj(bm, mat)

random.seed(401)
kit.reset()
H = 3.4
for x in (-0.6, 0.0, 0.6):
    j = random.uniform(-0.12, 0.12)
    vcard((x + j, -3.8), (x - j, 3.8), -H / 2, H / 2 * random.uniform(0.92, 1.0), 'wheat')
for z in (-2.9, -1.0, 1.0, 2.9):
    vcard((-0.9, z - 0.3), (0.9, z + 0.3), -H / 2, H / 2 * 0.95, 'wheat')
# Two leaning cards along the top, like a ridge tent, so the row still reads from above.
def tcard(x0, x1, y0, y1, mat):
    bm = bmesh.new()
    for flip, oy in ((False, 0), (True, 0.01)):
        q = [(x0, y0 + oy, -3.8), (x0, y0 + oy, 3.8), (x1, y1 + oy, 3.8), (x1, y1 + oy, -3.8)]
        vs = [bm.verts.new(rb(*c)) for c in q]
        bm.faces.new(tuple(reversed(vs)) if flip else vs)
    return kit._obj(bm, mat)
tcard(-0.9, 0.15, -H / 2 + 0.3, H / 2, 'wheat')
tcard(0.9, -0.15, -H / 2 + 0.3, H / 2, 'wheat')
CARD_U = 3.4
def card_uv(p, n):
    return ((p[0] + p[2]) / CARD_U, (H / 2 - p[1]) / H)
kit.export('wheatrow', OUT, roof_uv={'wheat': card_uv})

# ---------------------------------------------------------------- corn row
random.seed(411)
kit.reset()
H = 9.0
for zc in (-1.4, 1.4):
    x0 = random.uniform(-0.1, 0.1)
    limb((x0, -H / 2, zc), (x0 + 0.1, H / 2 - 1.2, zc + 0.1), 0.2, 0.09, mat='corn', verts=6, segs=3)
    for k in range(7):
        y = -H / 2 + 1.2 + k * 0.95
        a = k * 2.4 + random.uniform(-0.3, 0.3)
        d = (math.cos(a), math.sin(a))
        L = random.uniform(2.2, 3.0) * (1 - k * 0.06)
        pts = [(x0 + d[0] * L * t * 0.9, y + math.sin(t * 2.2) * 0.9 * L * 0.5 - t * t * 0.6, zc + d[1] * L * t * 0.9) for t in (0, 0.25, 0.5, 0.75, 1.0)]
        ribbon(pts, [0.3, 0.6, 0.55, 0.4, 0.05], 'corn', normal_hint=(0, 1, 0))
    # Two cobs in their husks, angled off the stalk.
    for k, y in enumerate((-0.5, 0.6)):
        a = k * 3.1 + 0.6
        c = (x0 + math.cos(a) * 0.35, y, zc + math.sin(a) * 0.35)
        cb = clump(c, 1.0, mat='cob', sub=2, squash=(0.22, 0.65, 0.22), seed=k, flat=0)
        for hk in range(3):
            ha = hk / 3 * 6.28
            ribbon([(c[0] + math.cos(ha) * 0.2, c[1] - 0.6, c[2] + math.sin(ha) * 0.2),
                    (c[0] + math.cos(ha) * 0.26, c[1], c[2] + math.sin(ha) * 0.26),
                    (c[0] + math.cos(ha) * 0.12, c[1] + 0.75, c[2] + math.sin(ha) * 0.12)], [0.2, 0.28, 0.05], 'corn', normal_hint=(math.cos(ha), 0, math.sin(ha)))
    # Tassel: a spray of thin drooping spikes.
    ty = H / 2 - 1.2
    for k in range(7):
        a = k / 7 * 6.28
        ribbon([(x0 + 0.1, ty, zc + 0.1), (x0 + 0.1 + math.cos(a) * 0.35, ty + 0.8, zc + 0.1 + math.sin(a) * 0.35),
                (x0 + 0.1 + math.cos(a) * 0.6, ty + 1.05, zc + 0.1 + math.sin(a) * 0.6)], [0.1, 0.08, 0.02], 'tassel', normal_hint=(0, 1, 0))
    limb((x0 + 0.1, ty - 0.1, zc + 0.1), (x0 + 0.1, H / 2, zc + 0.1), 0.05, 0.02, mat='tassel', verts=4, segs=1)
kit.export('cornrow', OUT)

# ---------------------------------------------------------------- pumpkin vine segment
random.seed(421)
kit.reset()
pts = [(math.sin(k * 0.9) * 0.25, -0.45, -4 + k * 0.8) for k in range(11)]
for k in range(10):
    limb(pts[k], pts[k + 1], 0.08, 0.08, mat='vine', verts=5, segs=1)
for k in range(9):
    z = -3.6 + k * 0.9 + random.uniform(-0.2, 0.2)
    side = 1 if k % 2 else -1
    base = (side * 0.2, -0.45, z)
    tip = (side * random.uniform(0.25, 0.45), random.uniform(0.0, 0.35), z + random.uniform(-0.2, 0.2))
    limb(base, tip, 0.04, 0.03, mat='vine', verts=4, segs=1)
    # A big lobed leaf: a ring of five overlapping ribbons cupped upward.
    r = random.uniform(0.75, 0.95)
    for l in range(5):
        a = l / 5 * 6.28 + k
        ribbon([tip, (tip[0] + math.cos(a) * r * 0.6, tip[1] + 0.08, tip[2] + math.sin(a) * r * 0.6),
                (tip[0] + math.cos(a) * r, tip[1] + 0.02, tip[2] + math.sin(a) * r)], [0.1, r * 0.75, 0.05], 'vine', normal_hint=(0, 1, 0))
    # A curly tendril.
    tp = []
    for t in range(7):
        a = t * 1.1
        tp.append((base[0] + side * (0.2 + 0.12 * math.cos(a)), -0.4 + t * 0.03, z + 0.3 + 0.12 * math.sin(a)))
    for t in range(6):
        limb(tp[t], tp[t + 1], 0.015, 0.012, mat='vine', verts=3, segs=1)
kit.export('vine', OUT)

# ---------------------------------------------------------------- sunflower (root at the origin)
random.seed(431)
kit.reset()
H = 8.0
limb((0, 0, 0), (0, H * 0.5, 0.05), 0.24, 0.2, mat='sunstalk', verts=6, segs=2, wobble=0.02)
limb((0, H * 0.5, 0.05), (0, H + 0.2, 0.25), 0.2, 0.15, mat='sunstalk', verts=6, segs=2, wobble=0.02)
for k in range(6):
    y = 1.6 + k * 1.05
    a = k * 2.4
    L = 1.6 - k * 0.12
    ribbon([(0, y, 0), (math.cos(a) * L * 0.5, y + 0.35, math.sin(a) * L * 0.5), (math.cos(a) * L, y - 0.05, math.sin(a) * L)],
           [0.2, L * 1.0, 0.05], 'sunstalk', normal_hint=(0, 1, 0))
head = []
cx, cy, cz = 0, H + 0.6, 0.35
disc = kit.cylinder(1.05, 0.35, (0, 0, 0), 'seedhead', axis='Z', verts=20, bevel=0.12)
head.append(disc)
smooth(disc)
for ring, (r0, n, L, w) in enumerate(((0.95, 16, 0.9, 0.42), (1.0, 16, 0.75, 0.36))):
    for k in range(n):
        a = (k + ring * 0.5) / n * 6.28
        p0 = (math.cos(a) * r0, math.sin(a) * r0, -0.1 - ring * 0.05)
        p1 = (math.cos(a) * (r0 + L * 0.55), math.sin(a) * (r0 + L * 0.55), -0.25 + ring * 0.05)
        p2 = (math.cos(a) * (r0 + L), math.sin(a) * (r0 + L), -0.1 + ring * 0.12)
        head.append(ribbon([p0, p1, p2], [w * 0.6, w, 0.03], 'petals', normal_hint=(0, 0, 1)))
# Tip the head forward and down (it looks over the field), then lift it onto the stalk.
tilt = 0.45
deform(head, lambda x, y, z: (x, cy + y * math.cos(tilt) + z * math.sin(tilt), cz - y * math.sin(tilt) + z * math.cos(tilt) - 0.15))
kit.export('sunflower', OUT)

# ---------------------------------------------------------------- pumpkin (centred, 2.2 across)
random.seed(441)
kit.reset()
bm = bmesh.new()
bmesh.ops.create_uvsphere(bm, u_segments=24, v_segments=14, radius=1.0)
o = kit._obj(bm, 'pumpkin')
def rib(x, y, z):
    a = math.atan2(z, x)
    r = 1 - 0.07 * (0.5 + 0.5 * math.cos(a * 10)) ** 2
    yy = y * 0.78
    if abs(y) > 0.85: yy *= 0.92
    return (x * 1.1 * r, yy - (0.12 if y > 0.9 else 0), z * 1.1 * r)
deform([o], rib)
smooth(o)
limb((0, 0.6, 0), (0.08, 1.05, 0.03), 0.13, 0.09, mat='vine', verts=6, segs=1)
limb((0.08, 1.05, 0.03), (0.3, 1.12, 0.1), 0.09, 0.05, mat='vine', verts=6, segs=1)
kit.export('pumpkin', OUT)
