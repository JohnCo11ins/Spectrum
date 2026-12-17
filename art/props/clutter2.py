"""
Six more farm clutter kinds (map objects plan 7.05): run `blender -b --python art/props/clutter2.py`.
Matches clutter() in kits.ts for variants 6..11, each one whole model placed over the kit's
plain collision boxes (origin on the ground at the group's centre, front towards -Z):
  toolrack    a lean-to rack of hand tools with a coil of rope       (about 7 x 6 x 2)
  bucketstool a milking stool and pails, one tipped over             (about 5 x 3 x 4)
  cratestack  crates on a pallet under a roped tarp                  (about 6 x 6 x 5)
  farmsign    a roofed roadside sign on two posts (the words are the kit's)  (8 x 7 x 1)
  haycart     a two-wheeled cart heaped with hay, shafts on the ground (5 x 5 x 10)
  waterpump   a cast-iron hand pump on a stone plinth over a trough   (4 x 6 x 5)

Why: the farm repeated the same six bits of cover everywhere. These six add things a farm
really has lying about, each with the small details that make it read at a glance.
"""
import sys, os, math, random
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy, bmesh
import kit
from kit import box, cylinder, plank, prism, ring, deform

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'out')
names = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []

def want(n):
    return not names or n in names

def last():
    return bpy.context.scene.objects[-1]

def smooth(o):
    for p in o.data.polygons: p.use_smooth = True
    return o

def group(fn):
    before = set(bpy.context.scene.objects)
    fn()
    return [o for o in bpy.context.scene.objects if o not in before]

def turn(objs, yaw=0.0, pitch=0.0, roll=0.0, about=(0, 0, 0)):
    """Rotate objects (Roblox axes): roll about Z, then pitch about X, then yaw about Y."""
    ax, ay, az = about
    def f(x, y, z):
        x, y, z = x - ax, y - ay, z - az
        c, s = math.cos(roll), math.sin(roll); x, y = x * c - y * s, x * s + y * c
        c, s = math.cos(pitch), math.sin(pitch); y, z = y * c - z * s, y * s + z * c
        c, s = math.cos(yaw), math.sin(yaw); x, z = x * c + z * s, -x * s + z * c
        return (x + ax, y + ay, z + az)
    deform(objs, f)

def ball(r, at, mat, sx=1.0, sy=1.0, sz=1.0, segs=14):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=segs, v_segments=segs // 2 + 2, radius=r)
    o = kit._obj(bm, mat)
    deform([o], lambda x, y, z: (at[0] + x * sx, at[1] + y * sy, at[2] + z * sz))
    return smooth(o)

def wheel(R, width, spokes, mat_rim='boards_raw', mat_tyre='iron'):
    """A spoked cart wheel centred on the origin, axle along X."""
    def build():
        for (r0, r1, w, m) in ((R - 0.12, R, width, mat_tyre), (R - 0.45, R - 0.1, width * 0.85, mat_rim)):
            ring(r0, r1, -w / 2, w / 2, m, verts=24)
        cylinder(0.32, width * 1.6, (0, 0, 0), 'timber_dark', verts=10, bevel=0.05)
        ring(0.3, 0.36, width * 0.5, width * 0.62, 'iron', verts=10)
        for k in range(spokes):
            a = k / spokes * math.pi * 2
            plank((math.cos(a) * 0.3, 0, math.sin(a) * 0.3), (math.cos(a) * (R - 0.4), 0, math.sin(a) * (R - 0.4)), 0.16, 0.12, mat_rim, up=(0, 1, 0), bevel=0.02)
    objs = group(build)
    deform(objs, lambda x, y, z: (y, z, x))    # axle (Y) to X
    return objs

def place(objs, at):
    deform(objs, lambda x, y, z: (x + at[0], y + at[1], z + at[2]))

def straw_heap(cx, cy, cz, rx, ry, rz, n, seed):
    """A heap of straw: a lumpy mound with loose strands lying on it."""
    rnd = random.Random(seed)
    m = ball(1.0, (0, 0, 0), 'straw', segs=16)
    deform([m], lambda x, y, z: (cx + x * rx * (1 + 0.08 * math.sin(z * 5 + y * 3)), cy + max(-0.15, y) * ry, cz + z * rz * (1 + 0.08 * math.sin(x * 4))))
    for k in range(n):
        a = rnd.uniform(0, math.pi * 2); r = rnd.uniform(0, 0.9)
        x, z = cx + math.cos(a) * rx * r, cz + math.sin(a) * rz * r
        y = cy + ry * math.sqrt(max(0.0, 1 - r * r)) * 0.95
        box((rnd.uniform(0.6, 1.2), 0.05, 0.07), (x, y, z), 'straw', rot=(rnd.uniform(-0.3, 0.3), rnd.uniform(0, 3.1), rnd.uniform(-0.3, 0.3)), bevel=0)

# ---------------------------------------------------------------- tool rack
if want('toolrack'):
    random.seed(201)
    kit.reset()
    # Two posts and a lean-to frame with a little shingle-less plank roof.
    for x in (-3.2, 3.2):
        box((0.5, 5.6, 0.5), (x, 2.8, 0.6), 'timber_dark', bevel=0.08)
        plank((x, 0, -0.6), (x, 4.6, 0.5), 0.35, 0.35, 'timber_dark', up=(1, 0, 0), bevel=0.05)   # brace
    for y in (1.2, 4.2):
        box((7.0, 0.5, 0.3), (0, y, 0.45), 'boards_raw', bevel=0.06)
    for k in range(5):
        box((1.5, 0.2, 1.8), (-2.8 + k * 1.4, 5.75, 0.3), 'boards_raw', rot=(0.25, 0, random.uniform(-0.03, 0.03)), bevel=0.04)
    # Pegs on the top rail.
    pegs = (-2.4, -1.2, 0.0, 1.2, 2.4)
    for x in pegs:
        cylinder(0.08, 0.5, (x, 4.2, 0.1), 'iron', axis='Z', verts=6)
    # Pitchfork, hung tines up.
    def pitchfork(x):
        cylinder(0.09, 4.4, (x, 2.3, 0.05), 'boards_raw', verts=8)
        box((0.9, 0.12, 0.12), (x, 4.5, 0.05), 'iron', bevel=0.02)
        for dx in (-0.4, -0.13, 0.13, 0.4):
            plank((x + dx, 4.5, 0.05), (x + dx * 1.1, 5.4, 0.15), 0.06, 0.06, 'iron', bevel=0)
    # Shovel, blade down.
    def shovel(x):
        cylinder(0.09, 3.6, (x, 2.6, 0.05), 'boards_raw', verts=8)
        box((0.55, 0.1, 0.12), (x, 4.45, 0.05), 'iron', bevel=0.02)
        b_ = box((0.9, 1.1, 0.06), (x, 0.55, 0.05), 'iron', bevel=0.02)
        deform([b_], lambda px, py, pz, x=x: (px, py - 0.3 * max(0.0, 0.3 - py) * (1 - abs(px - x) / 0.45), pz + 0.12 * ((px - x) / 0.45) ** 2))
    # Rake, teeth down.
    def rake(x):
        cylinder(0.08, 4.4, (x, 2.6, 0.05), 'boards_raw', verts=8)
        box((1.3, 0.15, 0.15), (x, 0.4, 0.05), 'iron', bevel=0.02)
        for k in range(9):
            box((0.05, 0.3, 0.05), (x - 0.6 + k * 0.15, 0.2, -0.05), 'iron', bevel=0)
    # Hoe, blade down and turned.
    def hoe(x):
        cylinder(0.08, 4.4, (x, 2.6, 0.05), 'boards_raw', verts=8)
        box((0.7, 0.45, 0.05), (x, 0.4, -0.15), 'iron', rot=(0.5, 0, 0), bevel=0.02)
    pitchfork(-2.4); shovel(-1.2); rake(0.0); hoe(1.2)
    # A coil of rope on the last peg.
    for k in range(4):
        ring(0.55 - k * 0.02, 0.65 - k * 0.02, -0.06, 0.06, 'rope', verts=18)
        o = last()
        turn([o], pitch=math.pi / 2 + random.uniform(-0.15, 0.15), roll=random.uniform(-0.15, 0.15))
        place([o], (2.4 + k * 0.05, 3.6 - k * 0.03, 0.0 - k * 0.05))
    # A watering can and an upturned pot at the foot.
    cylinder(0.55, 0.9, (2.6, 0.45, -1.0), 'galv', verts=14, bevel=0.05)
    plank((2.6, 0.3, -1.55), (2.6, 1.0, -2.2), 0.16, 0.16, 'galv', up=(1, 0, 0), bevel=0)
    plank((2.6, 1.0, -0.6), (2.6, 1.25, -1.4), 0.08, 0.08, 'galv', up=(1, 0, 0), bevel=0)
    smooth(cylinder(0.45, 0.6, (-2.6, 0.3, -0.9), 'barn_red', verts=12, bevel=0.05))
    kit.export('toolrack', OUT)

# ---------------------------------------------------------------- bucket and stool
if want('bucketstool'):
    random.seed(203)
    kit.reset()
    # Three-legged milking stool.
    cylinder(0.85, 0.25, (-1.2, 1.55, 0.2), 'boards_raw', verts=18, bevel=0.06)
    for k in range(3):
        a = k / 3 * math.pi * 2 + 0.3
        plank((-1.2 + math.cos(a) * 0.45, 1.45, 0.2 + math.sin(a) * 0.45), (-1.2 + math.cos(a) * 0.8, 0, 0.2 + math.sin(a) * 0.8), 0.18, 0.18, 'timber_dark', up=(0, 0, 1), bevel=0.04)
    def pail(cx, cz, full):
        def b_():
            p = cylinder(0.7, 1.4, (0, 0.7, 0), 'galv', verts=18, bevel=0.03)
            deform([p], lambda x, y, z: (x * (0.85 + 0.15 * y / 1.4), y, z * (0.85 + 0.15 * y / 1.4)))
            for y in (0.15, 1.3):
                ring(0.6 + 0.15 * y / 1.4 * 0.7, 0.72 + 0.15 * y / 1.4 * 0.7, y - 0.05, y + 0.05, 'iron', verts=20)
            for sx in (-1, 1):
                box((0.1, 0.2, 0.15), (sx * 0.72, 1.2, 0), 'iron', bevel=0.02)
            pts = [(math.cos(t) * 0.75, 1.25 + math.sin(t) * 0.6, 0) for t in [i / 8 * math.pi for i in range(9)]]
            for a, b2 in zip(pts, pts[1:]):
                plank(a, b2, 0.05, 0.05, 'iron', up=(0, 0, 1), bevel=0)
            if full:
                cylinder(0.78, 0.04, (0, 1.25, 0), 'canvas', verts=18)    # milk
        return group(b_)
    p1 = pail(1.2, 0, True)
    place(p1, (1.0, 0, 0.6))
    p2 = pail(0, 0, False)
    turn(p2, roll=math.pi / 2 - 0.08)
    place(p2, (0.6, 0.75, -2.3))
    # A spill of milk from the tipped pail, and a cloth over the stool.
    m = cylinder(0.7, 0.02, (0, 0.02, 0), 'canvas', verts=16)
    deform([m], lambda x, y, z: (-1.4 + x * 1.2 + 0.1 * math.sin(z * 5), y, -2.4 + z * 0.8))
    c = box((1.0, 0.04, 0.8), (-1.1, 1.7, 0.1), 'canvas_red', rot=(0, 0.4, 0), bevel=0.01)
    kit.export('bucketstool', OUT)

# ---------------------------------------------------------------- stacked crates under a tarp
if want('cratestack'):
    random.seed(207)
    kit.reset()
    # Pallet.
    for z in (-2.4, 0, 2.4):
        box((5.6, 0.45, 0.6), (0, 0.22, z), 'timber_dark', bevel=0.05)
    for k in range(7):
        box((0.7, 0.15, 5.6), (-2.4 + k * 0.8, 0.52, 0), 'boards_raw', bevel=0.03)
    def crate(cx, cy, cz, s, yaw):
        def b_():
            box((s * 0.96, s * 0.96, s * 0.96), (0, s / 2, 0), 'boards_raw', bevel=0.05)
            e = s * 0.12
            for x in (-1, 1):
                for z in (-1, 1):
                    box((e, s, e), (x * (s - e) / 2, s / 2, z * (s - e) / 2), 'timber_dark', bevel=0.04)
            for y in (0, 1):
                for x in (-1, 1):
                    box((e, e, s), (x * (s - e) / 2, e / 2 + y * (s - e), 0), 'timber_dark', bevel=0.04)
                    box((s, e, e), (0, e / 2 + y * (s - e), x * (s - e) / 2), 'timber_dark', bevel=0.04)
        objs = group(b_)
        turn(objs, yaw=yaw)
        place(objs, (cx, cy, cz))
    crate(-1.35, 0.6, -1.2, 2.5, 0.05)
    crate(1.3, 0.6, -1.25, 2.5, -0.06)
    crate(-1.3, 0.6, 1.3, 2.5, 0.08)
    crate(1.2, 0.6, 1.25, 2.4, 0.0)
    crate(-0.3, 3.1, -0.2, 2.3, 0.2)
    # Tarp thrown over the back half: a draped sheet falling over the crate edges.
    bm = bmesh.new()
    bmesh.ops.create_grid(bm, x_segments=16, y_segments=16, size=1.0)
    tarp = kit._obj(bm, 'canvas')
    def drape(x, y, z):
        # Grid in Roblox x/z -1..1 (Blender's grid lies in its XY, which is Roblox's X/-Z).
        X, Z = x * 3.1, z * 2.4 + 0.6
        d = max(abs(X + 0.3), abs(Z + 0.2))
        top = 3.15 + 2.35 * min(1.0, max(0.0, 1 - (d - 1.15) / 1.4))
        edge = max(abs(X) - 2.55, Z - 2.55, -Z - 2.5, 0.0)
        Y = top - edge * 3.2 + 0.07 * math.sin(X * 3 + Z * 2)
        return (X, max(0.65, Y), Z)
    deform([tarp], drape)
    bmesh_obj = tarp
    smooth(tarp)
    sol = bpy.data.objects[tarp.name].modifiers.new('s', 'SOLIDIFY')
    sol.thickness = 0.06
    bpy.context.view_layer.objects.active = tarp
    bpy.ops.object.modifier_apply(modifier='s')
    # Ropes over the tarp to the pallet.
    for x in (-1.3, 1.3):
        pts = [(x, 0.6, -2.4), (x, 3.25, -2.45), (x, 3.25, 2.6), (x, 0.6, 2.75)]
        for a, b2 in zip(pts, pts[1:]):
            plank(a, b2, 0.12, 0.12, 'rope', up=(1, 0, 0), bevel=0)
    kit.export('cratestack', OUT)

# ---------------------------------------------------------------- roadside farm sign
if want('farmsign'):
    random.seed(211)
    kit.reset()
    for x in (-3.4, 3.4):
        box((0.55, 6.4, 0.55), (x, 3.2, 0), 'timber_dark', bevel=0.08)
        box((1.0, 0.5, 1.0), (x, 0.2, 0), 'fieldstone', bevel=0.12)
    # The board (the kit carries the painted words on its own hidden board at y 4, 7 x 2.4).
    box((7.0, 2.4, 0.25), (0, 4.0, 0), 'trim_white', bevel=0.05)
    for (cx, cy, w, h) in ((0, 5.3, 7.4, 0.3), (0, 2.7, 7.4, 0.3), (-3.55, 4.0, 0.3, 2.9), (3.55, 4.0, 0.3, 2.9)):
        box((w, h, 0.4), (cx, cy, 0), 'barn_red', bevel=0.06)
    # A little gabled roof over it and an egg basket hung below.
    for sd in (-1, 1):
        prism([(-4.1, 0), (4.1, 0), (4.1, 0.14), (-4.1, 0.14)], 0.0, 1.25, 'shingle_wood', bevel=0.03)
        o = last()
        deform([o], lambda x, y, z, sd=sd: (x, 6.55 + y - z * math.sin(0.55), sd * z * math.cos(0.55)))
    box((8.2, 0.2, 0.2), (0, 6.45, 0), 'timber_dark', bevel=0.04)
    for x in (-1.2, 1.2):
        box((0.06, 0.6, 0.06), (x, 2.3, 0), 'iron', bevel=0)
    box((3.2, 0.9, 0.2), (0, 1.75, 0), 'boards_raw', bevel=0.04)    # "eggs for sale" hanger board
    # Basket of eggs on a crate at the foot.
    box((1.6, 1.2, 1.2), (2.2, 0.6, -1.2), 'boards_raw', bevel=0.05)
    cylinder(0.6, 0.45, (2.2, 1.42, -1.2), 'straw', verts=14, bevel=0.06)
    for k in range(5):
        a = k / 5 * math.pi * 2
        ball(0.18, (2.2 + math.cos(a) * 0.3, 1.7, -1.2 + math.sin(a) * 0.3), 'canvas', sy=1.3, segs=8)
    kit.export('farmsign', OUT)

# ---------------------------------------------------------------- hay cart
if want('haycart'):
    random.seed(213)
    kit.reset()
    tilt = -0.14     # resting forward on its shafts
    def body():
        box((4.4, 0.3, 6.4), (0, 2.6, 0), 'boards_raw', bevel=0.05)          # bed
        for x in (-1.8, 1.8):
            box((0.35, 0.35, 6.8), (x, 2.3, 0), 'timber_dark', bevel=0.05)   # chassis rails
        # Slatted sides and ends.
        for sx in (-1, 1):
            for z in (-2.9, -1.45, 0, 1.45, 2.9):
                box((0.22, 1.7, 0.22), (sx * 2.15, 3.55, z), 'timber_dark', bevel=0.04)
            for y in (3.1, 4.25):
                box((0.18, 0.35, 6.4), (sx * 2.2, y, 0), 'boards_raw', bevel=0.04)
        for sz in (-1, 1):
            for y in (3.1, 4.25):
                box((4.4, 0.35, 0.18), (0, y, sz * 3.2), 'boards_raw', bevel=0.04)
        straw_heap(0, 4.2, 0, 2.3, 1.6, 3.3, 30, 213)
        # Shafts reaching forward to the ground.
        for x in (-1.5, 1.5):
            plank((x, 2.3, -3.0), (x * 0.8, 2.3, -7.6), 0.3, 0.3, 'timber_dark', up=(0, 1, 0), bevel=0.05)
        plank((-1.2, 2.3, -7.2), (1.2, 2.3, -7.2), 0.25, 0.25, 'timber_dark', up=(0, 1, 0), bevel=0.04)
        # A pitchfork stuck in the hay.
        cylinder(0.08, 4.0, (0, 0, 0), 'boards_raw', verts=8)
        f = last()
        deform([f], lambda x, y, z: (1.0 + x + y * 0.3, 5.0 + y * 0.95, 1.2 + z + y * 0.1))
    objs = group(body)
    w = []
    for sx in (-1, 1):
        ww = wheel(1.9, 0.35, 10)
        place(ww, (sx * 2.6, 1.9, 0.6))
        w += ww
    # Tip forward about the axle so the shafts reach the ground.
    turn(objs, pitch=tilt, about=(0, 1.9, 0.6))
    kit.export('haycart', OUT)

# ---------------------------------------------------------------- hand water pump
if want('waterpump'):
    random.seed(217)
    kit.reset()
    # Stone plinth and a planked trough under the spout.
    box((2.6, 1.2, 2.6), (0, 0.6, 0.8), 'fieldstone', bevel=0.2)
    box((2.9, 0.25, 2.9), (0, 1.25, 0.8), 'fieldstone', bevel=0.08)
    def trough():
        box((3.6, 1.2, 1.6), (0, 0.6, 0), 'boards_raw', bevel=0.06)
        for x in (-1.6, 1.6):
            box((0.3, 1.3, 1.8), (x, 0.65, 0), 'timber_dark', bevel=0.05)
        for y in (0.25, 1.05):
            box((3.7, 0.12, 1.7), (0, y, 0), 'iron', bevel=0.02)
        box((3.2, 0.05, 1.2), (0, 1.12, 0), 'glass', bevel=0)
    t = group(trough)
    place(t, (0, 0, -1.6))
    # The pump: a fluted cast-iron barrel with a cap, spout and long curved handle.
    barrel = cylinder(0.45, 2.6, (0, 2.65, 0.8), 'iron', verts=14, bevel=0.05)
    deform([barrel], lambda x, y, z: (x * (1 + 0.06 * math.cos(math.atan2(z - 0.8, x) * 7)), y, 0.8 + (z - 0.8) * (1 + 0.06 * math.cos(math.atan2(z - 0.8, x) * 7))))
    smooth(barrel)
    for y in (1.5, 3.85):
        cylinder(0.6, 0.25, (0, y, 0.8), 'iron', verts=14, bevel=0.06)
    cap = ball(0.5, (0, 4.05, 0.8), 'iron', sy=0.7, segs=14)
    ball(0.12, (0, 4.45, 0.8), 'brass', segs=8)
    plank((0, 3.3, 0.5), (0, 3.15, -0.55), 0.32, 0.32, 'iron', up=(1, 0, 0), bevel=0.06)
    plank((0, 3.15, -0.55), (0, 2.75, -0.8), 0.3, 0.3, 'iron', up=(1, 0, 0), bevel=0.06)
    # Handle: a pivot bracket at the back and a curved arm reaching out and up.
    box((0.25, 0.5, 0.35), (0, 4.0, 1.3), 'iron', bevel=0.04)
    pts = [(0, 4.1, 1.3), (0, 4.5, 2.0), (0, 4.6, 2.8), (0, 4.4, 3.6)]
    for a, b2 in zip(pts, pts[1:]):
        plank(a, b2, 0.16, 0.16, 'iron', up=(1, 0, 0), bevel=0.03)
    ball(0.16, (0, 4.4, 3.65), 'iron', segs=8)
    # A dented pail hung on the spout and a puddle where it drips.
    m = cylinder(1.1, 0.02, (0.8, 0.02, -2.9), 'glass', verts=16)
    deform([m], lambda x, y, z: (x + 0.2 * math.sin(z * 3), y, z * 0.7 - 0.6))
    kit.export('waterpump', OUT)
