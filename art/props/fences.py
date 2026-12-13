"""
Fences and gates (object overhaul 6.02): run `blender -b --python art/props/fences.py`.
Matches fence() in kits.ts (32 long, posts every 8 at x -16..16; the gate hangs open from the
post at x -8, swung -1.1 about Y). Exports:
  fencerail / fencepicket: the posts and the open gate of the rail and picket styles;
  raillog, picketrail, picketboard: one rail or board, centred, welded onto each breakable
    part of the kit so a broken rail takes its model with it;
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

# ---------------------------------------------------------------- rail style: posts and gate
random.seed(53)
kit.reset()
for i in range(5):
    timber_post(-16 + i * 8, 5, 1.0)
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
random.seed(61)
kit.reset()
r = box((8.6, 0.7, 0.4), (0, 0, 0), 'boards_raw', bevel=0.16, segs=2)
ph = random.uniform(0, 6)
deform([r], lambda x, y, z: (x, y + 0.04 * math.sin(x * 0.5 + ph), z + 0.05 * math.sin(x * 0.3)))
smooth(r)
for x in (-4.0, 4.0):
    cylinder(0.07, 0.42, (x, 0, 0.02), 'iron', axis='Z', verts=6)       # nail heads at the posts
kit.export('raillog', OUT)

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
        p = cylinder(0.3, 5.2, (x, 2.6, 0), 'boards_raw', verts=10, bevel=0.06)
        smooth(p)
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
# Barbs on the top strand every two studs.
for k in range(16):
    x = -15 + k * 2
    sag = 0.18 * math.sin(math.pi * ((x + 16) % 8) / 8)
    for a in (0.8, -0.8):
        box((0.04, 0.35, 0.04), (x, 4.6 - sag, 0.22), 'iron', rot=(a, 0, a))
kit.export('fencewire', OUT)
