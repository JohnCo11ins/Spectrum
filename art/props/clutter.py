"""
Farm clutter (object overhaul 6.03): run `blender -b --python art/props/clutter.py`.
Matches clutter() in kits.ts. Whole-group models (placed over the kit, which turns into the
invisible collision): trough, watertank, wheelbarrow, milkcans. Single pieces, centred on the
kit part they're welded to so they break with it: barrel (axis along X, 4 long, r 1.5, as the
kit's cylinder before it's stood up) and cratebox (3.8 cube).

Why: cover is looked at constantly while fighting. Each one gets the details that make it
read as a real object: staves and hoops on barrels, braced planks and iron corners on crates,
planked troughs with iron bands and a wet stain, a riveted tank with a hatch and tap on timber
cradles, a wheelbarrow with a spoked wheel and a heap of straw, and proper dairy churns.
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

# ---------------------------------------------------------------- trough
random.seed(71)
kit.reset()
for side in (-1, 1):
    for k in range(3):
        y = 0.75 + k * 0.72
        box((10, 0.7, 0.3), (0, y, side * 1.55), 'boards_raw', rot=(side * 0.04, 0, 0), bevel=0.08)
box((9.4, 0.3, 3.0), (0, 0.6, 0), 'boards_raw', bevel=0.05)              # floor
for x in (-4.85, 4.85):
    box((0.3, 2.3, 3.4), (x, 1.65, 0), 'timber_dark', bevel=0.06)       # end boards
for z in (-1.5, 1.5):
    box((10.1, 0.5, 0.4), (0, 2.95, z), 'timber_dark', bevel=0.1)       # rim
for x in (-4.8, 4.8):
    box((0.4, 0.5, 2.6), (x, 2.95, 0), 'timber_dark', bevel=0.1)
for x in (-3.0, 0.0, 3.0):
    for z in (-1.73, 1.73):
        box((0.3, 2.2, 0.06), (x, 1.75, z), 'iron', bevel=0.02)          # iron bands
for x in (-4, 4):
    box((0.8, 1, 3.8), (x, 0.5, 0), 'timber_dark', bevel=0.12)           # feet
# A dark wet stain on the ground at one end, and moss along the bottom board.
box((2.4, 0.04, 2.0), (4.6, 0.02, 1.6), 'grime')
kit.export('trough', OUT)

# ---------------------------------------------------------------- water tank
random.seed(73)
kit.reset()
t = cylinder(3.5, 11.2, (0, 5.5, 0), 'sheet_steel', axis='X', verts=40, bevel=0.3)
smooth(t)
for sx in (-1, 1):
    # Domed ends.
    d = cylinder(3.3, 0.8, (sx * 5.95, 5.5, 0), 'sheet_steel', axis='X', verts=40, bevel=0.35)
    deform([d], lambda x, y, z, sx=sx: (x + sx * 0.25 * (1 - ((y - 5.5) ** 2 + z ** 2) / 11), y, z))
    smooth(d)
for x in (-5.5, -2.75, 0, 2.75, 5.5):
    cylinder(3.6, 0.3, (x, 5.5, 0), 'iron', axis='X', verts=40, bevel=0.05)
    for k in range(12):
        a = k / 12 * math.pi * 2
        cylinder(0.08, 0.36, (x, 5.5 + math.sin(a) * 3.6, math.cos(a) * 3.6), 'iron', axis='X', verts=6)
# Hatch on top with a hinged lid and a handle.
cylinder(0.9, 0.5, (2, 9.1, 0), 'sheet_steel', verts=20, bevel=0.06)
cylinder(1.0, 0.15, (2, 9.4, 0), 'iron', verts=20, bevel=0.04)
plank((1.6, 9.55, 0), (2.4, 9.55, 0), 0.1, 0.1, 'iron', up=(0, 1, 0))
# A tap at the low end.
cylinder(0.25, 0.8, (-6.5, 3.2, 1.2), 'iron', axis='X', verts=10)
cylinder(0.18, 0.6, (-6.9, 2.9, 1.2), 'brass', verts=10)
box((0.5, 0.12, 0.12), (-6.9, 3.5, 1.2), 'brass', bevel=0.03)
# Timber cradles shaped to the tank.
for x in (-4, 4):
    pts = [(-3, 0), (3, 0), (3, 2.6)] + [(3.6 * math.cos(math.radians(a)), 5.5 + 3.6 * math.sin(math.radians(a))) for a in range(-35, -146, -10)] + [(-3, 2.6)]
    prism(pts, x - 0.5, x + 0.5, 'timber_dark', bevel=0.06)
    c = last()
    deform([c], lambda px, py, pz: (pz, py, px))
# Rust streaks down from the bands.
for x in (-2.75, 2.75):
    box((0.5, 2.2, 0.05), (x + 0.4, 4.4, 3.48), 'rust')
kit.export('watertank', OUT)

# ---------------------------------------------------------------- barrel (axis X, centred)
random.seed(79)
kit.reset()
staves = 16
for k in range(staves):
    a = k / staves * math.pi * 2
    w = 2 * math.pi * 1.5 / staves + 0.02
    s = box((4.0, 0.16, w), (0, 0, 0), 'boards_raw', bevel=0.03, segs=1)
    import bmesh
    bm = bmesh.new(); bm.from_mesh(s.data)
    bmesh.ops.subdivide_edges(bm, edges=[e for e in bm.edges if abs(e.verts[0].co.x - e.verts[1].co.x) > 3 or abs(e.verts[0].co.y - e.verts[1].co.y) > 3 or abs(e.verts[0].co.z - e.verts[1].co.z) > 3], cuts=8)
    bm.to_mesh(s.data); bm.free()
    tone = random.uniform(-0.02, 0.02)
    def stave(x, y, z, a=a):
        bulge = 1.5 * (1 + 0.1 * (1 - (x / 2.0) ** 2))
        r = bulge + y - 0.08
        aa = a + z / 1.5
        return (x, math.sin(aa) * r, math.cos(aa) * r)
    deform([s], stave)
for x in (-1.75, -0.7, 0.7, 1.75):
    r = 1.5 * (1 + 0.1 * (1 - (x / 2.0) ** 2)) + 0.03
    cylinder(r, 0.18, (x, 0, 0), 'iron', axis='X', verts=24)
for sx in (-1, 1):
    cylinder(1.38, 0.1, (sx * 1.92, 0, 0), 'timber_dark', axis='X', verts=24)   # heads
cylinder(0.15, 0.12, (1.98, 0.6, 0.4), 'timber_dark', axis='X', verts=8)       # bung
kit.export('barrel', OUT)

# ---------------------------------------------------------------- crate (3.8 cube, centred)
random.seed(83)
kit.reset()
h = 1.9
box((3.6, 3.6, 3.6), (0, 0, 0), 'boards_raw', bevel=0.05)
for axis in range(3):
    for s1 in (-1, 1):
        for s2 in (-1, 1):
            # Frame battens along each edge.
            p = [0, 0, 0]; size = [0.45, 0.45, 0.45]
            p[(axis + 1) % 3] = s1 * (h - 0.2); p[(axis + 2) % 3] = s2 * (h - 0.2); size[axis] = 3.4
            box(tuple(size), tuple(p), 'timber_dark', bevel=0.06)
# Diagonal braces on four sides.
for side, (nx, nz) in enumerate(((0, 1), (0, -1), (1, 0), (-1, 0))):
    ang = 0.78 if side % 2 == 0 else -0.78
    if nx == 0:
        box((4.2, 0.45, 0.12), (0, 0, nz * 1.86), 'timber_dark', rot=(0, 0, ang), bevel=0.04)
    else:
        box((0.12, 0.45, 4.2), (nx * 1.86, 0, 0), 'timber_dark', rot=(ang, 0, 0), bevel=0.04)
# Iron corner caps.
for sx in (-1, 1):
    for sy in (-1, 1):
        for sz in (-1, 1):
            box((0.7, 0.7, 0.7), (sx * 1.72, sy * 1.72, sz * 1.72), 'iron', bevel=0.08)
# Plank seams on the panels.
for k in (-0.9, 0, 0.9):
    for sz in (-1, 1):
        box((0.04, 3.0, 0.04), (k, 0, sz * 1.81), 'timber_dark')
kit.export('cratebox', OUT)

# ---------------------------------------------------------------- wheelbarrow
random.seed(89)
kit.reset()
tilt = 0.1
tray = box((3, 1.8, 4.4), (0, 2.6, 0), 'body', bevel=0.35, segs=2)
deform([tray], lambda x, y, z: (x * (1 + 0.12 * (y - 1.7)), y, z * (1 + 0.1 * (y - 1.7))))
deform([tray], lambda x, y, z: (x, 2.6 + (y - 2.6) * math.cos(tilt) - z * math.sin(tilt), (y - 2.6) * math.sin(tilt) + z * math.cos(tilt)))
smooth(tray)
rim = []
for sx in (-1, 1):
    rim.append(box((0.18, 0.18, 4.9), (sx * 1.68, 3.55, 0), 'iron', bevel=0.05))
for sz in (-1, 1):
    rim.append(box((3.5, 0.18, 0.18), (0, 3.55, sz * 2.42), 'iron', bevel=0.05))
deform(rim, lambda x, y, z: (x, 2.6 + (y - 2.6) * math.cos(tilt) - z * math.sin(tilt), (y - 2.6) * math.sin(tilt) + z * math.cos(tilt)))
# A heap of straw in the tray.
hp = cylinder(1.5, 0.9, (0, 3.75, 0), 'straw', verts=16, bevel=0.4)
deform([hp], lambda x, y, z: (x * 0.9, y + 0.25 * (1 - (x * x + z * z) / 2.2), z * 1.35))
smooth(hp)
# Wheel: tyre, rim, spokes, axle fork.
smooth(cylinder(1.0, 0.5, (0, 1, -2.8), 'rubber', axis='X', verts=20, bevel=0.15))
cylinder(0.65, 0.55, (0, 1, -2.8), 'iron', axis='X', verts=16)
for k in range(6):
    a = k / 6 * math.pi
    plank((0.3, 1 + math.sin(a) * 0.62, -2.8 + math.cos(a) * 0.62), (0.3, 1 - math.sin(a) * 0.62, -2.8 - math.cos(a) * 0.62), 0.06, 0.06, 'iron', up=(1, 0, 0))
for x in (-1.2, 1.2):
    plank((x * 0.3, 1, -2.8), (x, 2.2, 1.6), 0.25, 0.25, 'timber_dark', up=(0, 1, 0), bevel=0.05)
    plank((x, 2.2, 1.6), (x, 2.9, 5.4), 0.25, 0.25, 'timber_dark', up=(0, 1, 0), bevel=0.05)
    cylinder(0.16, 0.8, (x, 3.0, 5.6), 'rubber', axis='Z', verts=10)    # grips
    plank((x, 0, 1.4), (x, 1.9, 1.4), 0.2, 0.2, 'iron', up=(0, 0, 1))      # legs
kit.export('wheelbarrow', OUT)

# ---------------------------------------------------------------- milk cans
random.seed(97)
kit.reset()
for (x, z) in ((0, 0), (1.6, 0.4), (0.7, 1.6), (-1, 1.2)):
    body = cylinder(0.7, 2.0, (x, 1.0, z), 'galv', verts=20, bevel=0.06)
    smooth(body)
    sh = cylinder(0.7, 0.6, (x, 2.3, z), 'galv', verts=20)
    deform([sh], lambda px, py, pz, x=x, z=z: (x + (px - x) * (1 - 0.45 * (py - 2.0) / 0.6), py, z + (pz - z) * (1 - 0.45 * (py - 2.0) / 0.6)))
    smooth(sh)
    cylinder(0.42, 0.5, (x, 2.85, z), 'galv', verts=16)
    cylinder(0.5, 0.18, (x, 3.12, z), 'sheet_steel', verts=16, bevel=0.05)  # lid
    box((0.5, 0.12, 0.1), (x, 3.3, z), 'iron', bevel=0.03)
    for r in (0.06, 1.9):
        cylinder(0.74, 0.12, (x, r + 0.06, z), 'iron', verts=20)          # bands
    for s in (-1, 1):
        plank((x + s * 0.72, 2.2, z), (x + s * 0.9, 2.45, z), 0.08, 0.3, 'iron', up=(0, 0, 1))
kit.export('milkcans', OUT)
