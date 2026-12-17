"""
The scarecrow (object overhaul 6.04): run `blender -b --python art/props/scarecrow.py`.
Matches scarecrow() in kits.ts for each of its four poses (0 arms out, 1 waving, 2 drooping,
3 leaning), exported as scarecrow0..3, plus `crow` (centred on its body) that the game perches
on the hat. "shirt" is tinted to the scarecrow's shirt colour, "pants" denim blue.

Why: the clearest character-like prop, and it looks unfinished. A stuffed burlap head with
a stitched grin and button eyes, a floppy straw hat with a band, a patched shirt with a
collar, rope belt and dungarees with straps, straw bursting from the cuffs and the waist,
on a weathered pole and crossbar. The crow has a beak, wings and tail.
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

def rotz(a, cx=0.0, cy=0.0):
    c, s = math.cos(a), math.sin(a)
    return lambda x, y, z: (cx + (x - cx) * c - (y - cy) * s, cy + (x - cx) * s + (y - cy) * c, z)

def group(fn):
    """Run fn() and return the objects it made."""
    before = set(bpy.context.scene.objects)
    fn()
    return [o for o in bpy.context.scene.objects if o not in before]

def ball(r, at, mat, sx=1.0, sy=1.0, sz=1.0, segs=16):
    import bmesh
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=segs, v_segments=segs // 2 + 2, radius=r)
    o = kit._obj(bm, mat)
    deform([o], lambda x, y, z: (at[0] + x * sx, at[1] + y * sy, at[2] + z * sz))
    smooth(o)
    return o

def tufts(x, y, z, dirx, n=5, down=False):
    """Straw bursting out of a cuff: thin stalks fanned out from the opening."""
    for k in range(n * 2):
        a = random.uniform(-0.7, 0.7)
        L = random.uniform(0.5, 1.0)
        if down:
            box((0.05, L, 0.05), (x + random.uniform(-0.35, 0.35), y - L * 0.4, z + random.uniform(-0.35, 0.35)), 'straw', rot=(random.uniform(-0.5, 0.5), 0, random.uniform(-0.5, 0.5)), bevel=0)
        else:
            box((L, 0.05, 0.06), (x + dirx * L * 0.4, y + random.uniform(-0.3, 0.3), z + random.uniform(-0.3, 0.3)), 'straw', rot=(random.uniform(-1, 1), random.uniform(-0.5, 0.5), a), bevel=0)

def tube(x0, x1, r0, r1, at, mat, lumps=0.08, axis='X', seed=0):
    """A stuffed sleeve or trouser leg: a round tube that bulges and creases like cloth."""
    rnd = random.Random(seed)
    ph = rnd.uniform(0, 6)
    L = abs(x1 - x0)
    o = cylinder(1.0, L, (0, 0, 0), mat, axis='X', verts=14, bevel=0.0)
    import bmesh
    bm = bmesh.new(); bm.from_mesh(o.data)
    long = [e for e in bm.edges if abs((e.verts[0].co - e.verts[1].co).normalized().x) > 0.99]
    bmesh.ops.subdivide_edges(bm, edges=long, cuts=6, use_grid_fill=False)
    bm.to_mesh(o.data); bm.free()
    def f(x, y, z):
        u = x / L + 0.5
        r = (r0 + (r1 - r0) * u) * (1 + 0.14 * math.sin(math.pi * u) + lumps * math.sin(u * 9 + ph) + 0.07 * math.sin(math.atan2(z, y) * 3 + u * 5))
        X, Y, Z = x0 + u * (x1 - x0), y * r, z * r
        if axis == 'Y':
            return (at[0] + Y, at[1] + X, at[2] + Z)
        return (at[0] + X, at[1] + Y, at[2] + Z)
    deform([o], f)
    smooth(o)
    return o

def patch(cx, cy, cz, w, h, mat, rot=0.0):
    """A sewn-on patch with big cross stitches round it."""
    box((w, h, 0.05), (cx, cy, cz), mat, rot=(0, 0, rot), bevel=0.015)
    for k in range(4):
        u = (k + 0.5) / 4 - 0.5
        for (px, py) in ((u * w, h / 2), (u * w, -h / 2), (w / 2, u * h), (-w / 2, u * h)):
            c, s_ = math.cos(rot), math.sin(rot)
            box((0.14, 0.03, 0.03), (cx + px * c - py * s_, cy + px * s_ + py * c, cz - 0.04), 'canvas', rot=(0, 0, rot + 0.8), bevel=0)

def build(pose):
    random.seed(101 + pose)
    kit.reset()
    lean = 0.25 if pose == 3 else 0.0
    head_tilt = 0.4 if pose == 2 else (-0.15 if pose == 1 else 0.1)
    def body():
        cylinder(0.25, 9, (0, 4.5, 0), 'timber_dark', verts=8, bevel=0.04)
        box((6.6, 0.4, 0.4), (0, 8.1, -0.15), 'timber_dark', bevel=0.06)            # crossbar
        # Shirt: a stuffed, slightly lumpy torso with a collar and two patches.
        t = ball(1.0, (0, 7.05, 0), 'shirt', sx=1.5, sy=1.65, sz=0.85, segs=20)
        deform([t], lambda x, y, z: (x * (1 + 0.05 * math.sin(y * 4 + z)), y, z))
        patch(0.75, 7.5, -0.84, 0.75, 0.7, 'burlap', 0.2)
        patch(-0.85, 6.5, -0.8, 0.55, 0.5, 'canvas_red', -0.3)
        patch(0.2, 7.2, 0.84, 0.9, 0.8, 'canvas', 0.1)
        for k in range(3):
            cylinder(0.1, 0.06, (0.0, 8.0 - k * 0.42, -0.86 - 0.02 * k), 'brass', axis='Z', verts=8)
        for sx in (-1, 1):
            box((0.9, 0.35, 1.5), (sx * 0.4, 8.45, 0), 'shirt', rot=(0, 0, sx * 0.4), bevel=0.1)
        # Dungarees: seat, bib, straps, legs stuffed full; a rope belt with straw at the waist.
        d = ball(1.0, (0, 5.25, 0), 'pants', sx=1.45, sy=1.15, sz=0.82, segs=18)
        box((1.4, 1.1, 0.1), (0, 6.2, -0.72), 'pants', bevel=0.04)
        for sx in (-1, 1):
            box((0.25, 2.2, 0.08), (sx * 0.55, 7.2, -0.74), 'pants', bevel=0.02)
            cylinder(0.08, 0.06, (sx * 0.55, 6.6, -0.78), 'brass', axis='Z', verts=8)
        cylinder(0.85, 0.2, (0, 5.75, 0), 'burlap', verts=14)
        tufts(0, 5.75, -0.6, 0, 6)
        for x in (-0.7, 0.7):
            tube(4.4, 1.9, 0.55, 0.48, (x, 0, 0), 'pants', axis='Y', seed=int(x * 10) + pose)
            cylinder(0.5, 0.15, (x, 1.95, 0), 'boards_raw', verts=10)        # twine tying the cuff
            tufts(x, 1.8, 0, 0, 6, down=True)
        patch(0.75, 3.4, -0.55, 0.5, 0.6, 'canvas_red', 0.15)
    objs = group(body)
    # Arms.
    for side in (-1, 1):
        tilt = 1.0 if (pose == 1 and side > 0) else (-0.6 if pose == 2 else 0.0)
        def arm(side=side):
            tube(side * 0.9, side * 4.5, 0.52, 0.42, (0, 8.1, 0), 'shirt', seed=side + 5 + pose)
            cylinder(0.45, 0.25, (side * 4.55, 8.1, 0), 'burlap', axis='X', verts=12)   # cuff
            tufts(side * 4.8, 8.1, 0, side, 7)
        parts = group(arm)
        deform(parts, rotz(side * tilt, side * 1.4, 8.1))
        objs += parts
    # Head: burlap sack with a gathered neck, button eyes, stitched grin, floppy hat.
    def head():
        ball(1.05, (0, 9.6, 0), 'burlap', sx=0.95, sy=1.05, sz=0.95)
        cylinder(0.55, 0.5, (0, 8.75, 0), 'burlap', verts=12, bevel=0.1)
        cylinder(0.6, 0.12, (0, 8.85, 0), 'boards_raw', verts=12)               # twine at the neck
        for x in (-0.42, 0.42):
            cylinder(0.2, 0.1, (x, 9.85, -0.93), 'rubber', axis='Z', verts=12)
            for d in (-0.06, 0.06):
                box((0.04, 0.04, 0.02), (x + d, 9.85, -0.99), 'canvas')
        # Stitched mouth: a curve of short stitches.
        for k in range(7):
            u = (k - 3) / 3
            x, y = u * 0.5, 9.25 - 0.12 * (1 - u * u)
            box((0.12, 0.03, 0.03), (x, y, -0.95 + 0.06 * u * u), 'rubber', rot=(0, 0, -u * 0.3))
            box((0.03, 0.16, 0.03), (x, y, -0.96 + 0.06 * u * u), 'rubber')
        # Hat: a floppy brim that dips, a crown with a dent and a band.
        br = cylinder(1.9, 0.14, (0, 10.6, 0), 'straw', verts=28, bevel=0.05)
        deform([br], lambda x, y, z: (x, y - 0.25 * ((x * x + z * z) / 3.6) * (1 + 0.5 * math.sin(math.atan2(z, x) * 2)), z))
        smooth(br)
        cr = cylinder(0.8, 1.2, (0, 11.2, 0), 'straw', verts=20, bevel=0.25)
        deform([cr], lambda x, y, z: (x * (1 - 0.12 * (y - 10.6)), y - (0.15 if y > 11.7 and abs(x) < 0.3 else 0), z * (1 - 0.12 * (y - 10.6))))
        smooth(cr)
        cylinder(0.82, 0.22, (0, 10.8, 0), 'canvas_red', verts=20)
    hparts = group(head)
    deform(hparts, rotz(head_tilt, 0, 9.6))
    objs += hparts
    # The whole figure leans from its foot.
    deform(objs, rotz(lean, 0, 0))
    kit.export('scarecrow%d' % pose, OUT)

for pose in range(4):
    build(pose)

# ---------------------------------------------------------------- crow (centred on its body)
# Map objects plan 7.01: a perched crow with layered feathers, a hooked beak, glossy eyes,
# a fanned tail and gripping toes, head turned a little to watch the field.
random.seed(131)
kit.reset()
ball(0.45, (0, 0.02, 0.12), 'rubber', sx=0.88, sy=0.85, sz=1.45, segs=18)
ball(0.17, (0, -0.12, -0.35), 'rubber', sx=1.6, sy=1.2, sz=1.3)                     # puffed chest
head = [ball(0.3, (0, 0.36, -0.55), 'rubber', sx=0.95, sy=1.0, sz=1.15, segs=16)]
# Beak: two tapering halves, the upper one hooking down over the lower.
for (y0, dy, hook) in ((0.36, 0.09, 0.07), (0.3, -0.06, 0.0)):
    prism([(-0.1, 0), (0.1, 0), (0.02, 0.48), (-0.02, 0.48)], -0.06, 0.06, 'iron', bevel=0.02)
    b_ = last()
    deform([b_], lambda x, y, z, y0=y0, dy=dy, hook=hook: (x * (1 - y * 1.2), y0 + z + dy * (1 - y * 2) - hook * (y / 0.48) ** 3, -0.8 - y))
    head.append(b_)
for sx in (-1, 1):
    head.append(ball(0.065, (sx * 0.17, 0.43, -0.7), 'glass', segs=10))
    head.append(ball(0.02, (sx * 0.2, 0.46, -0.73), 'canvas', segs=6))
deform(head, lambda x, y, z: (x * math.cos(0.35) - (z + 0.55) * math.sin(0.35), y, x * math.sin(0.35) + (z + 0.55) * math.cos(0.35) - 0.55))
# Wings: three overlapping rows of feathers each side, longest at the back.
for sx in (-1, 1):
    for row in range(3):
        for k in range(4 + row):
            L = 0.45 + row * 0.22 + k * 0.03
            z0 = -0.15 + row * 0.12 + k * 0.05
            y0 = 0.2 - row * 0.08 - k * 0.03
            box((0.05, 0.16 - row * 0.02, L), (sx * (0.37 - row * 0.02), y0, z0 + L / 2), 'rubber', rot=(0.25 + k * 0.03, -sx * 0.04, sx * 0.12), bevel=0.02)
# Tail fan.
for k in range(5):
    a = (k - 2) * 0.16
    box((0.12, 0.04, 0.75), (math.sin(a) * 0.35, -0.05 + abs(k - 2) * 0.01, 0.85 + math.cos(a) * 0.2), 'rubber', rot=(-0.35, a, 0), bevel=0.02)
# Legs and toes, gripping the hat brim.
for x in (-0.13, 0.13):
    box((0.05, 0.32, 0.05), (x, -0.42, 0.02), 'iron', bevel=0)
    for a in (-0.5, 0.0, 0.5):
        box((0.035, 0.035, 0.22), (x + math.sin(a) * 0.1, -0.58, 0.02 - math.cos(a) * 0.1), 'iron', rot=(0, a, 0), bevel=0)
    box((0.035, 0.035, 0.14), (x, -0.58, 0.1), 'iron', bevel=0)
kit.export('crow', OUT)
