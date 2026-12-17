"""
Fences and gates (object overhaul 6.02): run `blender -b --python art/props/fences.py`.
Matches fence() in kits.ts (32 long, posts every 8 at x -16..16; the gate hangs open from the
post at x -8, swung -1.1 about Y). Exports:
  fencerail / fencepicket: the posts and the open gate of the rail and picket styles;
  raillog, picketrail, picketboard: one rail or board, centred, welded onto each breakable
    part of the kit so a broken rail takes its model with it;
  railstub, picketstub: the splintered stub a broken rail leaves on each post (origin at the
    post, splinters along +X; placed by breakables.ts when a rail breaks);
  fencewire: a whole wire fence (timber end posts, steel T-posts, sagging strands, barbs).

Why: fences run through every screen. Weathered split-timber posts with checked tops,
rails that are a little crooked and rounded like real split logs, pointed white pickets
with chipped paint, a braced gate with iron hinges and a latch, and a wire fence whose
strands sag between posts with barbs and wire ties.
"""
import sys, os, math, random
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
import kit
from kit import box, cylinder, plank, prism, deform

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'out')

def last():
    return bpy.context.scene.objects[-1]

def smooth(o):
    for p in o.data.polygons: p.use_smooth = True

def gate(paint, frame):
    """The open gate in hinge space (hinge post at the origin), turned -1.1 about Y."""
    objs_before = set(bpy.context.scene.objects)
    x0, x1 = 0.6, 7.4
    for y in (1.2, 3.4):
        box((x1 - x0, 0.5, 0.25), ((x0 + x1) / 2, y, 0), paint, bevel=0.06)
    for sx in (x0 + 0.15, x1 - 0.15):
        box((0.3, 3.2, 0.3), (sx, 2.3, 0), paint, bevel=0.06)
    run = x1 - x0 - 0.6
    ang = math.atan2(2.2, run)
    box((math.hypot(run, 2.2), 0.4, 0.22), ((x0 + x1) / 2, 2.3, 0), paint, rot=(0, 0, ang), bevel=0.05)
    # Iron strap hinges on the post side and a latch on the far stile.
    for y in (1.2, 3.4):
        box((1.4, 0.3, 0.3), (0.5, y, 0), 'iron', bevel=0.04)
        cylinder(0.12, 0.5, (0.0, y, 0), 'iron', verts=8)
    box((0.5, 0.15, 0.35), (x1 + 0.1, 2.6, 0), 'iron', bevel=0.03)
    new = [o for o in bpy.context.scene.objects if o not in objs_before]
    c, s = math.cos(-1.1), math.sin(-1.1)
    deform(new, lambda x, y, z: (-8 + x * c + z * s, y, -x * s + z * c))

def timber_post(x, h, w, y0=0.0):
    """A split timber post with a checked, slanted top."""
    p = box((w, h, w), (x, y0 + h / 2, 0), 'boards_raw', bevel=0.12, segs=2)
    lean = random.uniform(-0.02, 0.02)
    tw = random.uniform(-0.08, 0.08)
    deform([p], lambda px, py, pz, x=x: (px + (py - y0) * lean, py - (0.18 * ((px - x) / w) if py > y0 + h - 0.1 else 0), pz + (py - y0) * tw * 0.1))
    # A crack down the face and a cap of darker end grain.
    box((0.06, h * 0.45, 0.05), (x + w * 0.2, y0 + h * 0.65, w / 2 + 0.01), 'timber_dark')
    box((w * 0.9, 0.06, w * 0.9), (x, y0 + h + 0.02 - 0.09, 0), 'timber_dark', rot=(0, 0, -0.18))
    # A second check on the side, and the ground line darkened by rot where it meets the soil.
    box((0.05, h * 0.3, 0.05), (x - w / 2 - 0.01, y0 + h * 0.4, random.uniform(-0.2, 0.2)), 'timber_dark')
    box((w + 0.06, 0.5, w + 0.06), (x, y0 + 0.2, 0), 'timber_dark', bevel=0.1)

# ---------------------------------------------------------------- rail style: posts and gate
random.seed(53)
kit.reset()
for i in range(5):
    timber_post(-16 + i * 8, 5, 1.15)
gate('boards_raw', 'boards_raw')
kit.export('fencerail', OUT)

# ---------------------------------------------------------------- picket style: posts and gate
random.seed(59)
kit.reset()
for i in range(5):
    x = -16 + i * 8
    box((0.8, 4.0, 0.8), (x, 2.0, 0), 'trim_white', bevel=0.08)
    # A pyramid cap and a moulding ring under it.
    prism([(-0.5, 0), (0.5, 0), (0, 0.55)], -0.5, 0.5, 'trim_white', bevel=0.03)
    cap = last()
    deform([cap], lambda px, py, pz, x=x: (x + px * (1 - py / 0.55 * 0.0), 4.0 + py, pz * (1 - py / 0.55)))
    box((0.95, 0.15, 0.95), (x, 3.9, 0), 'trim_white', bevel=0.04)
gate('trim_white', 'trim_white')
kit.export('fencepicket', OUT)

# ---------------------------------------------------------------- single rail / boards (centred)
# A split rail (map objects plan 6.01): a log split in quarters, so its section is a rough wedge,
# thicker than the kit's rail, with a strip of bark down its rounded back and a wavy line.
SPLIT = [(-0.45, -0.42), (0.1, -0.5), (0.48, -0.15), (0.38, 0.3), (0.0, 0.5), (-0.4, 0.25)]

def split_rail(x0, x1, seed, mat='boards_raw'):
    rnd = random.Random(seed)
    o = prism([(y * 0.55 / 0.5, z) for (z, y) in [(a, b) for a, b in SPLIT]], x0, x1, mat, bevel=0.06, zcuts=6)
    ph = rnd.uniform(0, 6)
    # Built along Z; turn it to run along X, and give it a gentle wave.
    deform([o], lambda x, y, z: (z, x * 0.8 + 0.05 * math.sin(z * 0.6 + ph), y * 0.55 + 0.04 * math.sin(z * 0.4 + ph)))
    smooth(o)
    return o

random.seed(61)
kit.reset()
split_rail(-4.3, 4.3, 61)
# Bark down the rounded back, broken in places.
for (xa, xb) in ((-4.2, -1.6), (-1.1, 2.0), (2.6, 4.2)):
    box((xb - xa, 0.34, 0.06), ((xa + xb) / 2, 0.2, 0.22), 'timber_dark', rot=(0.75, 0, 0), bevel=0.02)
for x in (-4.0, 4.0):
    cylinder(0.08, 0.5, (x, 0, 0.05), 'iron', axis='Z', verts=6)       # nail heads at the posts
kit.export('raillog', OUT)

# ---------------------------------------------------------------- broken ends (origin at the post)
# What a shot rail leaves on its post: a short stub with long splinters reaching out along +X.
def splinters(sx, sy, sz, n, reach, mat, seed):
    rnd = random.Random(seed)
    for k in range(n):
        y = rnd.uniform(-sy, sy); z = rnd.uniform(-sz, sz)
        L = reach * rnd.uniform(0.35, 1.0)
        w = rnd.uniform(0.06, 0.16)
        prism([(0, -w), (L, rnd.uniform(-0.03, 0.03)), (0, w)], z - w * 0.5, z + w * 0.5, mat, bevel=0)
        o = last()
        deform([o], lambda px, py, pz, y=y: (sx + px, y + py, pz))

random.seed(63)
kit.reset()
split_rail(0, 0.9, 63)
splinters(0.85, 0.32, 0.2, 14, 1.0, 'boards_raw', 63)
cylinder(0.08, 0.5, (0.3, 0, 0.05), 'iron', axis='Z', verts=6)
kit.export('railstub', OUT)

random.seed(64)
kit.reset()
box((0.7, 0.4, 0.25), (0.35, 0, 0), 'trim_white', bevel=0.04)
splinters(0.68, 0.15, 0.08, 6, 0.6, 'trim_white', 64)
kit.export('picketstub', OUT)

kit.reset()
box((8.0, 0.4, 0.25), (0, 0, 0), 'trim_white', bevel=0.05)
kit.export('picketrail', OUT)

kit.reset()
prism([(-0.45, -1.9), (0.45, -1.9), (0.45, 1.55), (0, 1.9), (-0.45, 1.55)], -0.1, 0.1, 'trim_white', bevel=0.04)
kit.export('picketboard', OUT)

# ---------------------------------------------------------------- wire fence (whole section)
random.seed(67)
kit.reset()
for i in range(5):
    x = -16 + i * 8
    if i % 4 == 0:
        p = cylinder(0.32, 5.2, (x, 2.6, 0), 'boards_raw', verts=10, bevel=0.06)
        smooth(p)
        # Fencing staples holding each strand to the timber post.
        for y in (1.2, 2.4, 3.6, 4.6):
            for dx in (-0.08, 0.08):
                box((0.04, 0.04, 0.16), (x + dx, y, 0.3), 'galv')
            box((0.2, 0.04, 0.04), (x, y + 0.02, 0.38), 'galv')
    else:
        # A steel T-post: a flanged bar with a spade foot and studs for the clips.
        box((0.18, 5, 0.42), (x, 2.5, 0), 'galv', bevel=0.03)
        box((0.4, 5, 0.12), (x, 2.5, -0.15), 'galv', bevel=0.03)
        for y in (1.2, 2.4, 3.6, 4.6):
            box((0.12, 0.25, 0.12), (x, y, 0.25), 'iron', bevel=0.02)
# Strands, sagging between posts.
for y in (1.2, 2.4, 3.6, 4.6):
    for bay in range(4):
        xa = -16 + bay * 8
        pts = [(xa + k * 2, y - 0.18 * math.sin(math.pi * k / 4)) for k in range(5)]
        for (ax, ay), (bx, by) in zip(pts, pts[1:]):
            plank((ax, ay, 0.22), (bx, by, 0.22), 0.06, 0.06, 'iron', up=(0, 1, 0))
# Barbs on the top two strands, every two studs.
for k in range(16):
    x = -15 + k * 2
    sag = 0.18 * math.sin(math.pi * ((x + 16) % 8) / 8)
    for yy in (4.6, 3.6):
        for a in (0.8, -0.8):
            box((0.04, 0.35, 0.04), (x + (yy - 4.6) * 0.5, yy - sag, 0.22), 'iron', rot=(a, 0, a), bevel=0)
kit.export('fencewire', OUT)
