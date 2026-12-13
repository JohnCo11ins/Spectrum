"""
Objective pieces (object overhaul 4.02, 4.05, 4.07): run
`blender -b --python art/props/objectives.py -- egg|crown|sack|crate`.

egg:   the golden egg (3 wide, 3.9 tall, centred on the origin like round.ts's egg): polished
       gold with raised engraved bands, a lattice of studs between them and glass gems set
       round the middle. Why: it's the prize of the mode and should look precious.
crown: the brawl leader's crown (band radius 1.05 round the origin, like brawl.ts): a gold band
       with tall and short points topped by pearls, gems under the tall ones, a velvet cap, a
       fur roll round the bottom and an orb and cross. Why: it's the badge everyone hunts.
sack:  a feed sack (foot at the origin, like loot.ts): slumped burlap that bulges at the base
       and gathers to a tied neck with a red cord and a frayed top, and a corn cob painted on.
crate: a loot crate 3 studs a side (foot at the origin): planks with dark frame edges and iron
       corner brackets; the glowing tier band stays the game's. Supply drops scale it up.
Why for loot: it's what players hunt for, so it should be tempting to look at.
"""
import sys, os, math, random
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy, bmesh
import kit
from kit import box, cylinder, plank, prism, ring, deform

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
which = argv[0] if argv else 'egg'
random.seed(5)
kit.reset()
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'out')

def last():
    return bpy.context.scene.objects[-1]

def sphere(r, at, mat, u=20, v=12):
    bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=u, v_segments=v, radius=r)
    o = kit._obj(bm, mat); o.location = kit.rb(*at)
    for p in o.data.polygons: p.use_smooth = True
    return o

def yaw(obs, a):
    deform(obs, lambda x, y, z: (x * math.cos(a) + z * math.sin(a), y, -x * math.sin(a) + z * math.cos(a)))

if which == 'egg':
    R, H = 1.5, 1.95
    # The polished egg itself stays the game's (it shines); this is what's set on it.
    def rad(y):
        t = y / H
        return R * math.sqrt(max(0.0, 1 - t * t))
    for y in (-0.95, 0.0, 0.95):
        r = rad(y)
        ring(r - 0.1, r + 0.05, y - 0.06, y + 0.06, 'brass', verts=40)
        for o in [last()]:
            for p in o.data.polygons: p.use_smooth = True
    # Studs in a lattice between the bands, and gems round the middle band.
    for row, y in enumerate((-0.48, 0.48, 1.4, -1.4)):
        n = 12 if abs(y) < 1 else 8
        for k in range(n):
            a = (k + 0.5 * (row % 2)) / n * math.pi * 2
            r = rad(y) - 0.02
            sphere(0.08, (math.cos(a) * r, y, math.sin(a) * r), 'brass', 8, 6)
    for k in range(6):
        a = k / 6 * math.pi * 2
        sphere(0.17, (math.cos(a) * (R + 0.03), 0, math.sin(a) * (R + 0.03)), 'glass', 10, 8)
    kit.export('goldenegg', OUT)

elif which == 'crown':
    Rb = 1.05
    ring(Rb - 0.07, Rb + 0.07, -0.31, 0.31, 'brass', verts=32)
    ring(Rb + 0.02, Rb + 0.12, 0.24, 0.32, 'brass', verts=32)
    for k in range(18):
        a = k / 18 * math.pi * 2
        sphere(0.25, (math.cos(a) * (Rb + 0.08), -0.36, math.sin(a) * (Rb + 0.08)), 'canvas', 10, 8)
    for i in range(8):
        a = i / 8 * math.pi * 2
        tall = i % 2 == 0
        d = 0.85 if tall else 0.6
        prism([(-d / 2, 0), (d / 2, 0), (0.06, d), (-0.06, d)], -0.05, 0.05, 'brass', bevel=0.02)
        pt = last()
        deform([pt], lambda x, y, z: (z + Rb, y + 0.25, x))
        yaw([pt], -a)
        tip = sphere(0.11, (Rb, 0.25 + d + 0.06, 0), 'trim_white', 10, 8)
        yaw([tip], -a)
        if tall:
            g = sphere(0.13, (Rb + 0.09, 0.0, 0), 'glass', 10, 8)
            yaw([g], -a)
    cap = sphere(1.0, (0, 0, 0), 'velvet', 24, 14)
    deform([cap], lambda x, y, z: (x * 0.96, 0.2 + y * 0.6, z * 0.96))
    sphere(0.19, (0, 0.88, 0), 'brass', 12, 8)
    box((0.08, 0.36, 0.08), (0, 1.17, 0), 'brass', bevel=0.02)
    box((0.26, 0.08, 0.08), (0, 1.2, 0), 'brass', bevel=0.02)
    kit.export('crown', OUT)

elif which == 'sack':
    body = sphere(1.0, (0, 0, 0), 'burlap', 24, 16)
    def slump(x, y, z):
        # y in -1..1 on the sphere: wide, flat-bottomed base, gathered up to a neck at the top.
        w = 1.0 + 0.18 * (1 - y)
        if y > 0.35: w *= 1 - (y - 0.35) * 1.05
        wob = 1 + 0.05 * math.sin(math.atan2(z, x) * 3 + y * 2)
        yy = max(0.12, 1.45 + 1.45 * y)
        return (x * 1.25 * w * wob, yy, z * 1.05 * w * wob)
    deform([body], slump)
    cylinder(0.4, 0.6, (0, 2.95, 0), 'burlap', verts=14)
    # The gathered top flares out above the cord into a frill.
    deform([last()], lambda x, y, z: (x * (1 + 1.6 * max(0, y - 2.95)), y, z * (1 + 1.6 * max(0, y - 2.95))))
    ring(0.38, 0.52, 2.72, 2.92, 'barn_red', verts=16)
    kit.export('feedsack', OUT)

elif which == 'chute':
    # The supply drop's parachute (s = 4.5, origin at the crate's top like loot.ts buildChute):
    # a domed canopy of alternating cream and red gores with a scalloped skirt, a vent at the
    # crown, and four rigging lines down to the crate's top corners.
    s = 4.5
    R, Hd, cy = 1.7 * s, 0.75 * s, 2.45 * s
    U = 32
    for mat, keep in (('canvas', 0), ('canvas_red', 1)):
        bm = bmesh.new()
        bmesh.ops.create_uvsphere(bm, u_segments=U, v_segments=12, radius=1.0)
        bm.faces.ensure_lookup_table()
        dead = []
        for f in bm.faces:
            c = f.calc_center_median()
            gore = int(((math.atan2(c.y, c.x) + math.pi) / (2 * math.pi)) * 8) % 8
            if c.z < -0.05 or gore % 2 != keep or c.z > 0.97:
                dead.append(f)
        bmesh.ops.delete(bm, geom=dead, context='FACES')
        o = kit._obj(bm, mat)
        for p in o.data.polygons: p.use_smooth = True
        def dome(x, y, z):
            a = math.atan2(z, x)
            # Scalloped skirt: the hem dips between the lines.
            hem = 0.12 * abs(math.sin(a * 4)) if y < 0.15 else 0.0
            return (x * R, cy + y * Hd - hem * s, z * R)
        deform([o], dome)
    for x, z in ((1, 1), (1, -1), (-1, 1), (-1, -1)):
        plank((x * s / 2, 0, z * s / 2), (x * R * 0.64, cy - 0.15, z * R * 0.64), 0.12, 0.12, 'canvas', up=(0, 1, 0), bevel=0.0)
    kit.export('chute', OUT)

else:  # crate, 3 studs, foot at the origin
    s = 3.0; e = s * 0.12; c = s / 2
    for k in range(5):  # planks on each face (as one box each, with grooves from the boards texture)
        pass
    box((s * 0.94, s * 0.94, s * 0.94), (0, c, 0), 'boards_raw', bevel=0.04)
    for x in (-1, 1):
        for z in (-1, 1):
            box((e, s, e), (x * (s - e) / 2, c, z * (s - e) / 2), 'timber_dark', bevel=0.06)
    for y in (-1, 1):
        for z in (-1, 1):
            box((s, e, e), (0, c + y * (s - e) / 2, z * (s - e) / 2), 'timber_dark', bevel=0.06)
            box((e, e, s), (z * (s - e) / 2, c + y * (s - e) / 2, 0), 'timber_dark', bevel=0.06)
    # A diagonal brace on each side face.
    for z in (-1, 1):
        plank((-c + e, e, z * (c + 0.02)), (c - e, s - e, z * (c + 0.02)), 0.3, 0.08, 'timber_dark', up=(0, 0, 1), bevel=0.03)
    for x in (-1, 1):
        plank((x * (c + 0.02), e, -c + e), (x * (c + 0.02), s - e, c - e), 0.3, 0.08, 'timber_dark', up=(1, 0, 0), bevel=0.03)
    # Iron corner brackets.
    for x in (-1, 1):
        for y in (0, 1):
            for z in (-1, 1):
                box((0.55, 0.55, 0.55), (x * (c - 0.22), y * s + (0.22 if y == 0 else -0.22), z * (c - 0.22)), 'iron', bevel=0.06)
    kit.export('lootcrate', OUT)
