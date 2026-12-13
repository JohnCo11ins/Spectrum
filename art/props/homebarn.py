"""
The capture-the-flag home barn (object overhaul, phase 4): run `blender -b --python art/props/homebarn.py`.
Same shell as homeBarn() in props.ts (HOME_BARN: inside 60 wide, front -30 to back 40, walls 28
high, a 30 x 22 doorway at the front, gambrel ridge at 52), origin at the egg on the floor.
The swinging doors, the team banner, the stone footing (its depth depends on the hill), the
floor, the ramp and everything inside the barn stay the kit's.

Why: this is where a team waits before every capture-the-flag round, the first thing players
see up close, so it gets the hero barn's treatment at a bigger scale: board walls with chunky
white trim, a sagging shingled gambrel with fascia and ridge cap, a louvred cupola with a brass
rooster, a round spoked loft window over the doors, a braced loft door and hoist beam at the
back, framed windows, grime up the walls, and a proper timber frame inside.
"""
import sys, os, math, random
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy, bmesh
import kit
from kit import box, prism, plank, cylinder, deform

random.seed(23)
kit.reset()

hw = 32.0            # outer face of the side walls
t = 2.0
D = 74.0             # outer front (-32) to outer back (+42); built centred, moved +5 at the end
ZC = 5.0
h = 28.0; y0 = 0.0
door = 30.0; doorH = 22.0
kx, ky = 20.0, h + 15
ridge = h + 24
profile = [(hw, h), (kx, ky), (0, ridge), (-kx, ky), (-hw, h)]
half = D / 2

# ---- walls
for side in (-1, 1):
    box((t, h, D - 2 * t), (side * (hw - t / 2), h / 2, 0), 'barn_red', bevel=0.06)
box((2 * hw, h, t), (0, h / 2, half - t / 2), 'barn_red', bevel=0.06)
jamb = (2 * hw - door) / 2
for side in (-1, 1):
    box((jamb, h, t), (side * (door / 2 + jamb / 2), h / 2, -half + t / 2), 'barn_red', bevel=0.06)
box((door, h - doorH, t), (0, doorH + (h - doorH) / 2, -half + t / 2), 'barn_red', bevel=0.06)
for face in (-1, 1):
    z = face * (half - t / 2)
    prism([(hw, h), (kx, ky), (0, ridge), (-kx, ky), (-hw, h)], z - t / 2, z + t / 2, 'barn_red', bevel=0.06)

# ---- chunky white trim: corners, gable band, eaves frieze, door frame, rakes
for x in (-hw, hw):
    for z in (-half, half):
        box((1.8, h + 0.6, 1.8), (x, h / 2, z), 'trim_white', bevel=0.25, segs=2)
for face in (-1, 1):
    zf = face * (half + 0.4)
    box((2 * hw + 2, 1.3, 1.0), (0, h + 0.4, zf), 'trim_white', bevel=0.22, segs=2)
    for i in range(len(profile) - 1):
        (ax, ay), (bx, by) = profile[i], profile[i + 1]
        dx, dy = bx - ax, by - ay
        plank((ax - dx * 0.03, ay - dy * 0.03, face * (half + 0.6)), (bx + dx * 0.03, by + dy * 0.03, face * (half + 0.6)), 1.5, 0.6, 'trim_white', up=(0, 0, face), bevel=0.15)
for side in (-1, 1):
    box((0.7, 1.5, D + 2), (side * (hw + 0.35), h - 1, 0), 'trim_white', bevel=0.15)
zf = -half - 0.4
box((door + 3, 1.5, 1.0), (0, doorH + 0.75, zf), 'trim_white', bevel=0.22, segs=2)
for side in (-1, 1):
    box((1.4, doorH, 1.0), (side * (door / 2 + 0.7), doorH / 2, zf), 'trim_white', bevel=0.22, segs=2)

# ---- roof: thick shingled slabs, overhanging, sagging a touch between the gables
th = 1.0; eave = 2.4; rake = 2.5
roof = []
for i in range(len(profile) - 1):
    (ax, ay), (bx, by) = profile[i], profile[i + 1]
    dx, dy = bx - ax, by - ay; L = math.hypot(dx, dy)
    ux, uy = dx / L, dy / L
    nx, ny = (-uy, ux) if ax > bx else (uy, -ux)
    if ny < 0: nx, ny = -nx, -ny
    a0 = (ax - ux * (eave if i == 0 else 0), ay - uy * (eave if i == 0 else 0))
    b0 = (bx + ux * (eave if i == len(profile) - 2 else 0), by + uy * (eave if i == len(profile) - 2 else 0))
    ext = 0.5
    if i != 0: a0 = (a0[0] - ux * ext, a0[1] - uy * ext)
    if i != len(profile) - 2: b0 = (b0[0] + ux * ext, b0[1] + uy * ext)
    quad = [a0, b0, (b0[0] + nx * th, b0[1] + ny * th), (a0[0] + nx * th, a0[1] + ny * th)]
    roof.append(prism(quad, -half - rake, half + rake, 'shingle_wood', bevel=0.09, zcuts=16))
for sx in (-1, 1):
    cap = [(0, ridge + th + 0.3), (sx * 2.0, ridge + th - 0.6), (sx * 2.0, ridge + th - 0.15), (0, ridge + th + 0.75)]
    roof.append(prism(cap, -half - rake + 0.1, half + rake - 0.1, 'shingle_wood', bevel=0.06, zcuts=16))
for side in (-1, 1):
    roof.append(box((0.55, 1.7, D + 2 * rake), (side * (hw + eave * 0.625 + 1.05), h - eave * 0.78 + 0.35, 0), 'trim_white', bevel=0.15))
sag = 0.7
deform(roof, lambda x, y, z: (x, y - sag * max(1 - (2 * z / (D + 2 * rake)) ** 2, 0) * (y - h + 3) / (ridge - h + 3), z))

# ---- grime splashed up the foot of the walls
def grime_strip(x0, z0, x1, z1, nx, nz, height=3.6):
    bm = bmesh.new()
    o = 0.06
    vs = [bm.verts.new(kit.rb(x0 + nx * o, y0, z0 + nz * o)), bm.verts.new(kit.rb(x1 + nx * o, y0, z1 + nz * o)),
          bm.verts.new(kit.rb(x1 + nx * o, y0 + height, z1 + nz * o)), bm.verts.new(kit.rb(x0 + nx * o, y0 + height, z0 + nz * o))]
    f = bm.faces.new(vs)
    f.normal_update()
    if (f.normal.x * nx - f.normal.y * nz) < 0: f.normal_flip()
    kit._obj(bm, 'grime')
for side in (-1, 1):
    grime_strip(side * (hw + 0.9), -half, side * (hw + 0.9), half, side, 0)
grime_strip(-hw, half + 0.9, hw, half + 0.9, 0, 1)
for side in (-1, 1):
    grime_strip(side * hw, -half - 0.9, side * door / 2, -half - 0.9, 0, -1)

# ---- front gable: a round loft window with spokes; an iron lamp bracket over the doors
fz = -half - 0.3
ring_y = h + 8
cylinder(4.6, 0.5, (0, ring_y, fz), 'trim_white', axis='Z', verts=28, bevel=0.1)
cylinder(3.7, 0.6, (0, ring_y, fz - 0.1), 'timber_dark', axis='Z', verts=28)
for a in (0, math.pi / 4, math.pi / 2, 3 * math.pi / 4):
    box((0.45, 7.4, 0.35), (0, ring_y, fz - 0.5), 'trim_white', rot=(0, 0, a), bevel=0.06)
box((0.35, 0.35, 1.6), (0, doorH + 3.6, -half - 0.8), 'iron', bevel=0.06)
cylinder(1.3, 0.4, (0, doorH + 3.6, -half - 1.6), 'iron', verts=16)

# ---- back gable: a braced loft door and the hoist beam with its pulley
bz = half + 0.25
box((8, 8, 0.5), (0, h + 6.5, bz), 'boards_raw', bevel=0.08)
for s2 in (-1, 1):
    plank((-s2 * 3.4, h + 3, bz + 0.35), (s2 * 3.4, h + 10, bz + 0.35), 0.8, 0.3, 'trim_white', up=(0, 0, 1), bevel=0.1)
for (bx2, by2, bw2, bh2) in ((0, h + 2.5, 8.8, 0.9), (0, h + 10.5, 8.8, 0.9), (-4.1, h + 6.5, 0.9, 8.6), (4.1, h + 6.5, 0.9, 8.6)):
    box((bw2, bh2, 0.45), (bx2, by2, bz + 0.4), 'trim_white', bevel=0.12)
box((1.2, 1.2, 6.0), (0, h + 12.4, half + 2.6), 'boards_raw', bevel=0.18)
cylinder(0.55, 0.5, (0, h + 11.4, half + 5.0), 'iron', axis='X', verts=12)

# ---- windows down both sides
for side in (-1, 1):
    for z in (-21, 4, 25):
        x = side * (hw + 0.1)
        wy = h * 0.62
        box((0.2, 5.4, 4.4), (x, wy, z), 'glass', bevel=0.02)
        for (yy, zz, hh, ww) in ((wy + 3.0, z, 0.7, 5.6), (wy - 3.0, z, 0.7, 5.6), (wy, z - 2.45, 6.6, 0.7), (wy, z + 2.45, 6.6, 0.7), (wy, z, 5.4, 0.28), (wy, z, 0.28, 4.4)):
            box((0.5, hh, ww), (x + side * 0.15, yy, zz), 'trim_white', bevel=0.1)
        box((1.0, 0.4, 5.8), (x + side * 0.4, wy - 3.5, z), 'trim_white', bevel=0.1)

# ---- the timber frame inside: posts, beams, knee braces, a ridge beam
for z in (-25, -10, 5, 20):
    for side in (-1, 1):
        box((1.5, h, 1.5), (side * (hw - t - 0.75), h / 2, z), 'timber_dark', bevel=0.15)
        plank((side * (hw - t - 1.0), h - 6.5, z), (side * (hw - t - 5.5), h - 1.6, z), 0.9, 0.9, 'timber_dark', up=(0, 0, 1), bevel=0.1)
    box((2 * (hw - t), 1.7, 1.5), (0, h - 0.85, z), 'timber_dark', bevel=0.15)
box((1.5, 1.7, D - 2 * t), (0, h - 0.85, 0), 'timber_dark', bevel=0.15)

# ---- cupola on the ridge, louvred, with a brass rooster on the vane
lean = random.uniform(-0.02, 0.02)
cw = 8; cy = ridge - 0.6
cup = [box((cw, 6, cw), (0, cy + 3, 0), 'barn_red', bevel=0.1)]
for sx in (-1, 1):
    for sz in (-1, 1):
        cup.append(box((0.9, 6.2, 0.9), (sx * cw / 2, cy + 3.1, sz * cw / 2), 'trim_white', bevel=0.14))
for k in range(4):
    a = k * math.pi / 2
    ox, oz = math.sin(a) * (cw / 2 + 0.05), math.cos(a) * (cw / 2 + 0.05)
    for j in range(6):
        yy = cy + 1.3 + j * 0.7
        ln = cw - 1.8
        if abs(ox) > abs(oz):
            cup.append(box((0.25, 0.4, ln), (ox, yy, 0), 'trim_white', rot=(0.5 * (1 if ox > 0 else -1), 0, 0), bevel=0.05))
        else:
            cup.append(box((ln, 0.4, 0.25), (0, yy, oz), 'trim_white', bevel=0.05))
cap = [(cw / 2 + 1.1, cy + 6), (0, cy + 9), (-cw / 2 - 1.1, cy + 6), (-cw / 2 - 1.1, cy + 6.6), (0, cy + 9.6), (cw / 2 + 1.1, cy + 6.6)]
cup.append(prism(cap, -cw / 2 - 1.1, cw / 2 + 1.1, 'shingle_wood', bevel=0.06))
cup.append(cylinder(0.12, 3.6, (0, cy + 11.2, 0), 'iron', verts=8))
for a in (0, math.pi / 2):
    cup.append(box((3.0 if a == 0 else 0.14, 0.14, 0.14 if a == 0 else 3.0), (0, cy + 10.8, 0), 'iron', bevel=0.03))
cup.append(box((0.14, 0.14, 3.6), (0, cy + 11.8, 0), 'iron', bevel=0.03))
cup.append(prism([(0, 0), (1.1, 0.6), (1.6, 1.7), (1.1, 2.3), (0.5, 1.8), (-0.7, 1.6), (-1.5, 2.3), (-1.2, 1.0), (-0.5, 0.25)], -0.1, 0.1, 'brass', bevel=0.02))
cup[-1].location = kit.rb(0, cy + 11.9, 0.7)
cup[-1].rotation_euler = (0, 0, math.pi / 2)
deform(cup, lambda x, y, z: (x + (y - cy) * lean, y, z))

# Move everything from centred to the barn's frame (front outer face at -32, back at +42).
deform([o for o in bpy.context.scene.objects if o.type == 'MESH'], lambda x, y, z: (x, y, z + ZC))

def grime_uv(p, n):
    x, y, z = p
    return ((x + z) / 12.0, 1 - (y - y0) / 3.6)

def roof_uv(p, n):
    x, y, z = p
    if abs(x) < kx + 0.5 and y > ky - 0.5:
        s = math.hypot(abs(x), ridge + th - y)
    else:
        s = math.hypot(kx, ridge - ky) + math.hypot(abs(x) - kx, ky + th - y)
    return (z / 12.0, s / 12.0)

kit.export('homebarn', os.path.join(os.path.dirname(os.path.abspath(__file__)), 'out'), roof_uv={'shingle_wood': roof_uv, 'grime': grime_uv})
