"""
The barn (object overhaul 3.01): run `blender -b --python art/props/barn.py -- [size]`.
Same footprint and doorways as kits.ts barn() so gameplay is unchanged; the look is new:
a gambrel roof that sags a touch between the gables, chunky bevelled trim, a crooked cupola,
stone footing with an uneven top, board doors on a rusty track.
"""
import sys, os, math, random
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import kit
from kit import box, prism, plank, cylinder, deform

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
size = int(argv[0]) if argv else 1
random.seed(11 + size)
kit.reset()

w = 40; hw = w / 2
d = 44 if size == 0 else 56 if size == 1 else 68
h = 24; t = 1.5; door = 16; doorH = 18; y0 = 1
ridge = h + 19
profile = [(hw, h), (12, h + 12), (0, ridge), (-12, h + 12), (-hw, h)]

# ---- stone footing, its top a little uneven
foot = box((w + 2.4, 2.6, d + 2.4), (0, -0.3, 0), 'fieldstone', bevel=0.5, segs=2)
deform([foot], lambda x, y, z: (x, y + (0.18 * math.sin(x * 0.7) * math.cos(z * 0.5) if y > 0.5 else 0), z))

# ---- plank floor inside, sills across the doorways
box((w - 2 * t, 0.4, d - 2 * t), (0, 1.2, 0), 'boards_raw', bevel=0.04)

# ---- walls (boards), openings front and back
wallH = h - y0
for side in (-1, 1):
    box((t, wallH, d - 2 * t), (side * (hw - t / 2), y0 + wallH / 2, 0), 'barn_red', bevel=0.05)
jamb = (w - door) / 2
for face in (-1, 1):
    z = face * (d / 2 - t / 2)
    for side in (-1, 1):
        box((jamb, wallH, t), (side * (door / 2 + jamb / 2), y0 + wallH / 2, z), 'barn_red', bevel=0.05)
    box((door, wallH - doorH, t), (0, y0 + doorH + (wallH - doorH) / 2, z), 'barn_red', bevel=0.05)
    # Gable: the wall closed up to the roof's underside.
    prism([(hw, h), (12, h + 12), (0, ridge), (-12, h + 12), (-hw, h)], z - t / 2, z + t / 2, 'barn_red', bevel=0.05)

# ---- chunky white trim: corners, eaves band, door frame, gable rakes
for x in (-hw, hw):
    for z in (-d / 2, d / 2):
        box((1.6, wallH + 0.6, 1.6), (x, y0 + wallH / 2, z), 'trim_white', bevel=0.22, segs=2)
for face in (-1, 1):
    zf = face * (d / 2 + 0.35)
    box((w + 1.6, 1.2, 0.9), (0, h - 0.2, zf), 'trim_white', bevel=0.2, segs=2)
    box((door + 2.4, 1.3, 0.9), (0, y0 + doorH + 0.65, zf), 'trim_white', bevel=0.2, segs=2)
    for side in (-1, 1):
        box((1.2, doorH, 0.9), (side * (door / 2 + 0.6), y0 + doorH / 2, zf), 'trim_white', bevel=0.2, segs=2)
    # Rake boards just under the roof edge.
    pts = profile
    for i in range(len(pts) - 1):
        (ax, ay), (bx, by) = pts[i], pts[i + 1]
        dx, dy = bx - ax, by - ay; L = math.hypot(dx, dy)
        nx, ny = -dy / L * (1 if ax > bx else -1), dx / L * (1 if ax > bx else -1)
        plank((ax + dx * -0.03, ay + dy * -0.03, face * (d / 2 + 0.55)), (bx + dx * 0.03, by + dy * 0.03, face * (d / 2 + 0.55)), 1.3, 0.6, 'trim_white', up=(0, 0, face), bevel=0.15)

# ---- the roof: thick shingled slabs over the profile, overhanging, sagging between gables
th = 0.9; eave = 2.2; rake = 2.0
roof = []
outer = []
for i in range(len(profile) - 1):
    (ax, ay), (bx, by) = profile[i], profile[i + 1]
    dx, dy = bx - ax, by - ay; L = math.hypot(dx, dy)
    ux, uy = dx / L, dy / L
    nx, ny = (-uy, ux) if ax > bx else (uy, -ux)       # outward normal (up and away)
    if ny < 0: nx, ny = -nx, -ny
    a0 = (ax - ux * (eave if i == 0 else 0), ay - uy * (eave if i == 0 else 0))
    b0 = (bx + ux * (eave if i == len(profile) - 2 else 0), by + uy * (eave if i == len(profile) - 2 else 0))
    # Overlap at the joints so the faces meet in a clean crease.
    ext = 0.45
    if i != 0: a0 = (a0[0] - ux * ext, a0[1] - uy * ext)
    if i != len(profile) - 2: b0 = (b0[0] + ux * ext, b0[1] + uy * ext)
    quad = [a0, b0, (b0[0] + nx * th, b0[1] + ny * th), (a0[0] + nx * th, a0[1] + ny * th)]
    roof.append(prism(quad, -d / 2 - rake, d / 2 + rake, 'shingle_wood', bevel=0.08, zcuts=12))
# Ridge roll along the top.
# Ridge cap: two boards meeting over the ridge in a shallow V, bending with the sag.
for sx in (-1, 1):
    cap = [(0, ridge + th + 0.25), (sx * 1.7, ridge + th - 0.55), (sx * 1.7, ridge + th - 0.15), (0, ridge + th + 0.65)]
    roof.append(prism(cap, -d / 2 - rake + 0.1, d / 2 + rake - 0.1, 'shingle_wood', bevel=0.06, zcuts=12))
# Fascia boards on both eaves.
for side in (-1, 1):
    ex = side * (hw + eave * 0.72)
    roof.append(box((0.5, 1.4, d + 2 * rake), (ex, h - eave * 0.68 + 0.2, 0), 'trim_white', bevel=0.15))
sag = 0.55
def sag_fn(x, y, z):
    k = 1 - (2 * z / (d + 2 * rake)) ** 2
    return (x, y - sag * max(k, 0) * (y - h + 3) / (ridge - h + 3), z)
deform(roof, sag_fn)

# ---- grime: dirt splashed up the foot of every wall (a see-through strip, dark at the bottom)
import bmesh as _bm
def grime_strip(x0, z0, x1, z1, nx, nz, height=3.2):
    bm = _bm.new()
    o = 0.06
    vs = [bm.verts.new(kit.rb(x0 + nx * o, y0, z0 + nz * o)), bm.verts.new(kit.rb(x1 + nx * o, y0, z1 + nz * o)),
          bm.verts.new(kit.rb(x1 + nx * o, y0 + height, z1 + nz * o)), bm.verts.new(kit.rb(x0 + nx * o, y0 + height, z0 + nz * o))]
    f = bm.faces.new(vs)
    f.normal_update()
    if (f.normal.x * nx - f.normal.y * nz) < 0: f.normal_flip()
    kit._obj(bm, 'grime')
for side in (-1, 1):
    grime_strip(side * (hw + 0.75), -d / 2, side * (hw + 0.75), d / 2, side, 0)
for face in (-1, 1):
    for side in (-1, 1):
        grime_strip(side * hw, face * (d / 2 + 0.75), side * door / 2, face * (d / 2 + 0.75), 0, face)

# ---- sliding doors on a rusty track, each with two X-braced panels
for face in (-1, 1):
    zf = face * (d / 2 + 1.0)
    box((w - 3, 0.6, 0.6), (0, y0 + doorH + 1.6, zf), 'iron', bevel=0.12)
    for side in (-1, 1):
        x = side * (door / 2 + door / 4 + 0.5)
        box((door / 2, doorH, 0.6), (x, y0 + doorH / 2, zf), 'barn_red', bevel=0.08)
        fz = zf + face * 0.42
        bw = door / 2
        for (yy, ww, hh) in ((y0 + 0.5, bw, 0.9), (y0 + doorH - 0.5, bw, 0.9), (y0 + doorH / 2, bw, 0.8)):
            box((ww, hh, 0.35), (x, yy, fz), 'trim_white', bevel=0.12)
        for sx in (-1, 1):
            box((0.9, doorH, 0.35), (x + sx * (bw / 2 - 0.45), y0 + doorH / 2, fz), 'trim_white', bevel=0.12)
        for (ya, yb) in ((y0 + 0.9, y0 + doorH / 2 - 0.4), (y0 + doorH / 2 + 0.4, y0 + doorH - 0.9)):
            for s2 in (-1, 1):
                plank((x - s2 * (bw / 2 - 0.9), ya, fz), (x + s2 * (bw / 2 - 0.9), yb, fz), 0.75, 0.3, 'trim_white', up=(0, 0, 1), bevel=0.1)
        for dx in (-door / 8, door / 8):
            cylinder(0.55, 0.5, (x + dx, y0 + doorH + 1.0, zf), 'iron', axis='Z', verts=10)
        box((0.3, 2.4, 0.3), (x - side * (door / 4 - 1.2), y0 + doorH / 2, zf + face * 0.6), 'iron', bevel=0.08)
    # Loft door in the gable, X-braced.
    lz = face * (d / 2 + 0.25)
    box((7, 7, 0.5), (0, h + 6, lz), 'boards_raw', bevel=0.08)
    for s2 in (-1, 1):
        plank((-s2 * 3, h + 3, lz + face * 0.35), (s2 * 3, h + 9, lz + face * 0.35), 0.7, 0.3, 'trim_white', up=(0, 0, 1), bevel=0.1)
    for (bx2, by2, bw2, bh2) in ((0, h + 2.6, 7.8, 0.8), (0, h + 9.4, 7.8, 0.8), (-3.6, h + 6, 0.8, 7.6), (3.6, h + 6, 0.8, 7.6)):
        box((bw2, bh2, 0.4), (bx2, by2, lz + face * 0.4), 'trim_white', bevel=0.12)
    # A lamp over each doorway under an iron shade.
    cylinder(1.1, 0.35, (0, y0 + doorH + 3.3, face * (d / 2 + 1.4)), 'iron', verts=14)
    box((0.3, 0.3, 1.4), (0, y0 + doorH + 3.3, face * (d / 2 + 0.8)), 'iron', bevel=0.06)

# ---- windows down both sides: glass, frame and glazing bars, a sill
for side in (-1, 1):
    for z in (-d / 4, 0, d / 4):
        x = side * (hw + 0.1)
        box((0.2, 4.4, 3.6), (x, y0 + 14, z), 'glass', bevel=0.02)
        for (yy, zz, hh, ww) in ((y0 + 16.4, z, 0.6, 4.6), (y0 + 11.6, z, 0.6, 4.6), (y0 + 14, z - 2.0, 5.4, 0.6), (y0 + 14, z + 2.0, 5.4, 0.6), (y0 + 14, z, 4.4, 0.25), (y0 + 14, z, 0.25, 3.6)):
            box((0.45, hh, ww), (x + side * 0.15, yy, zz), 'trim_white', bevel=0.1)
        box((0.9, 0.35, 4.8), (x + side * 0.35, y0 + 11.2, z), 'trim_white', bevel=0.1)

# ---- hay hoist beam with a pulley and rope
box((1.1, 1.1, 6.5), (0, h + 12.6, -d / 2 - 2.2), 'boards_raw', bevel=0.18)
cylinder(0.5, 0.5, (0, h + 11.6, -d / 2 - 4.6), 'iron', axis='X', verts=12)

# ---- cupola: a little barn on the ridge, leaning a hair, louvred, with a weathervane
lean = random.uniform(-0.03, 0.03)
cw = 6; cy = ridge - 0.5
cup = []
cup.append(box((cw, 5, cw), (0, cy + 2.5, 0), 'barn_red', bevel=0.1))
for sx in (-1, 1):
    for sz in (-1, 1):
        cup.append(box((0.7, 5.2, 0.7), (sx * cw / 2, cy + 2.6, sz * cw / 2), 'trim_white', bevel=0.12))
for k in range(4):
    a = k * math.pi / 2
    ox, oz = math.sin(a) * (cw / 2 + 0.05), math.cos(a) * (cw / 2 + 0.05)
    for j in range(5):
        yy = cy + 1.2 + j * 0.65
        ln = cw - 1.6
        if abs(ox) > abs(oz):
            cup.append(box((0.25, 0.35, ln), (ox, yy, 0), 'trim_white', rot=(0.5 * (1 if ox > 0 else -1), 0, 0), bevel=0.05))
        else:
            cup.append(box((ln, 0.35, 0.25), (0, yy, oz), 'trim_white', rot=(0, 0, 0), bevel=0.05))
cap = [(cw / 2 + 0.9, cy + 5), (0, cy + 7.4), (-cw / 2 - 0.9, cy + 5), (-cw / 2 - 0.9, cy + 5.5), (0, cy + 7.9), (cw / 2 + 0.9, cy + 5.5)]
cup.append(prism(cap, -cw / 2 - 0.9, cw / 2 + 0.9, 'shingle_wood', bevel=0.06))
cup.append(cylinder(0.1, 3.0, (0, cy + 9.2, 0), 'iron', verts=8))
for a in (0, math.pi / 2):
    cup.append(box((2.4 if a == 0 else 0.12, 0.12, 0.12 if a == 0 else 2.4), (0, cy + 8.8, 0), 'iron', bevel=0.03))
# The rooster: a stylised silhouette in brass on the arrow.
cup.append(box((0.12, 0.12, 3.0), (0, cy + 9.7, 0), 'iron', bevel=0.03))
cup.append(prism([(0, 0), (0.9, 0.5), (1.3, 1.4), (0.9, 1.9), (0.4, 1.5), (-0.6, 1.3), (-1.2, 1.9), (-1.0, 0.8), (-0.4, 0.2)], -0.08, 0.08, 'brass', bevel=0.02))
cup[-1].location = kit.rb(0, cy + 9.8, 0.6)
cup[-1].rotation_euler = (0, 0, math.pi / 2)
deform(cup, lambda x, y, z: (x + (y - cy) * lean, y, z))

def grime_uv(p, n):
    # U along the wall (tiles), V from the ground (0) up the strip (1).
    x, y, z = p
    return ((x + z) / 12.0, 1 - (y - y0) / 3.2)

def roof_uv(p, n):
    # Shingle rows run along the barn; V runs down each slope from the ridge.
    x, y, z = p
    if abs(n[1]) > 0.72 or abs(x) < 12.5 and abs(n[0]) < 0.75:
        s = math.hypot(abs(x), ridge + th - y)
    else:
        s = math.hypot(12, 12) + math.hypot(abs(x) - 12, h + 12 + th - y)
    return (z / 12.0, s / 12.0)

kit.export(f'barn{size}', os.path.join(os.path.dirname(os.path.abspath(__file__)), 'out'), roof_uv={'shingle_wood': roof_uv, 'grime': grime_uv})
