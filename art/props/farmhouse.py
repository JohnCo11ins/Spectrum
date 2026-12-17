"""
The farmhouse (object overhaul, phase 3), matching the kit's farmhouse in kits.ts (30 x 22,
eaves at 21, ridge along X at 30, porch at -Z, chimney at x 9 z 3), so collisions stay the
kit's. Two materials are tinted by the game per house: "walls" (weatherboard, the house's own
colour) and "paint" (door and shutters), both made from the white textures.

Why each piece (see the plan): lapped weatherboard walls with corner boards, a floor band and
a deep fascia give the flat block real build-up and shadow lines; shingled roof slabs with
rake boards, gutters and downspouts read as a lived-in house; a brick chimney with a corbelled
top and clay pots; four-pane sash windows with sills, heads and louvred shutters; a panelled
front door with a glass lite and transom; a porch of planks on turned posts with a railing,
two steps, a rocker and a bench; a fieldstone foundation and dirt at the foot.

Run: blender -b --python art/props/farmhouse.py
"""
import sys, os, math, random
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bmesh
import kit
from kit import box, cylinder, plank, prism, deform, rb

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'out')
random.seed(21)
kit.reset()
W, D, H1, H2 = 30.0, 22.0, 11.0, 21.0
RIDGE = H2 + 9
TH = 0.9
HW, HD = W / 2, D / 2

# ---- foundation and walls
box((W + 2, 2, D + 2), (0, 0, 0), 'fieldstone', bevel=0.2)
box((W, H2 - 1, D), (0, 1 + (H2 - 1) / 2, 0), 'walls', bevel=0.05)
for face in (-1, 1):  # gables
    g = prism([(-HD, H2), (HD, H2), (0, RIDGE)], -0.3, 0.3, 'walls', bevel=0.02)
    deform([g], lambda x, y, z, f=face: (z + f * (HW - 0.3), y, -x))
# Dirt up the foot of every wall.
for (cx, cz, lx, lz) in ((0, -HD - 0.06, W, 0.05), (0, HD + 0.06, W, 0.05), (-HW - 0.06, 0, 0.05, D), (HW + 0.06, 0, 0.05, D)):
    box((lx, 2.4, lz), (cx, 2.2, cz), 'grime', bevel=0.0)

# ---- trim: corner boards, floor band, eave fascia and frieze, rake boards
for x in (-HW, HW):
    for z in (-HD, HD):
        box((1.1, H2 - 1, 1.1), (x, 1 + (H2 - 1) / 2, z), 'trim_white', bevel=0.12)
box((W + 0.7, 0.8, D + 0.7), (0, H1, 0), 'trim_white', bevel=0.12)
for face in (-1, 1):
    box((W + 0.7, 1.3, 0.5), (0, H2 - 0.9, face * (HD + 0.3)), 'trim_white', bevel=0.1)
OVER, RAKE = 1.6, 1.4
slope = math.atan2(RIDGE - H2, HD)
for face in (-1, 1):
    for side in (-1, 1):
        a = (side * (HD + OVER), H2 - OVER * math.tan(slope) + TH)
        b = (0, RIDGE + TH + 0.05)
        plank((face * (HW + RAKE + 0.05), a[1] - 0.35, a[0]), (face * (HW + RAKE + 0.05), b[1] - 0.35, b[0]), 1.0, 0.45, 'trim_white', up=(0, 1, 0), bevel=0.1)

# ---- roof: two shingled slabs along X, cut along their length so they can sag a hair
slabs = []
for side in (-1, 1):
    eave = (side * (HD + OVER), H2 - OVER * math.tan(slope))
    ridge = (0, RIDGE)
    n = (side * math.sin(slope), math.cos(slope))
    pts = [eave, ridge, (ridge[0] + n[0] * TH, ridge[1] + n[1] * TH), (eave[0] + n[0] * TH, eave[1] + n[1] * TH)]
    sl = prism(pts, -HW - RAKE, HW + RAKE, 'shingle_wood', bevel=0.06, zcuts=10)
    deform([sl], lambda x, y, z: (z, y, -x))
    slabs.append(sl)
deform(slabs, lambda x, y, z: (x, y - 0.35 * max(0.0, 1 - (x / (HW + RAKE)) ** 2) * min(1.0, abs(z) / 3), z))
# Ridge cap.
for side in (-1, 1):
    plank((-HW - RAKE, RIDGE + TH + 0.1, side * 0.45), (HW + RAKE, RIDGE + TH + 0.1, side * 0.45), 1.1, 0.25, 'shingle_wood',
          up=(0, math.cos(0.6), -side * math.sin(0.6)), bevel=0.05)
# Gutters along both eaves and downspouts at the front corners and back corners.
for side in (-1, 1):
    gz = side * (HD + OVER + 0.2); gy = H2 - OVER * math.tan(slope) - 0.3
    box((W + 2 * RAKE - 0.4, 0.55, 0.55), (0, gy, gz), 'sheet_steel', bevel=0.12)
    for x in (-HW + 0.6, HW - 0.6):
        cylinder(0.22, gy - 1.2, (x, (gy + 1.2) / 2, side * (HD + 0.45)), 'sheet_steel', verts=8, bevel=0.02)
        plank((x, gy - 0.1, gz), (x, gy - 1.2, side * (HD + 0.45)), 0.45, 0.45, 'sheet_steel', bevel=0.1)
        box((0.6, 0.3, 1.0), (x, 1.3, side * (HD + 0.8)), 'sheet_steel', bevel=0.08)

# ---- chimney: brick stack with a corbelled top, a concrete cap and two clay pots
cx, cz = HW - 6, 3
box((3.5, 12, 3.5), (cx, H2 + 6, cz), 'brick', bevel=0.1)
box((4.1, 0.6, 4.1), (cx, H2 + 11.3, cz), 'brick', bevel=0.1)
box((4.4, 0.5, 4.4), (cx, H2 + 12.1, cz), 'concrete', bevel=0.12)
for dx in (-0.8, 0.8):
    cylinder(0.45, 1.1, (cx + dx, H2 + 12.9, cz), 'brick', verts=10, bevel=0.06)
box((3.9, 0.25, 3.9), (cx, RIDGE - 2.6, cz), 'sheet_steel', bevel=0.05)  # flashing collar

# ---- windows: four-pane sash with frame, sill, head and louvred shutters
def window(x, y, face, w=4.0, h=5.0, shutters=True):
    z = face * (HD + 0.12)
    out = face
    box((w, h, 0.2), (x, y, z), 'glass', bevel=0.02)
    for (u, v, bw, bh) in ((0, h / 2 + 0.25, w + 1.0, 0.5), (0, -h / 2 - 0.25, w + 1.0, 0.5), (-w / 2 - 0.25, 0, 0.5, h), (w / 2 + 0.25, 0, 0.5, h), (0, 0, 0.2, h), (0, 0, w, 0.3)):
        box((bw, bh, 0.4), (x + u, y + v, z + out * 0.12), 'trim_white', bevel=0.08)
    box((w + 1.6, 0.45, 0.9), (x, y - h / 2 - 0.65, z + out * 0.35), 'trim_white', bevel=0.1)
    box((w + 1.6, 0.6, 0.7), (x, y + h / 2 + 0.75, z + out * 0.25), 'trim_white', bevel=0.1)
    if shutters:
        for s in (-1, 1):
            sx = x + s * (w / 2 + 1.25)
            box((1.5, h + 0.2, 0.25), (sx, y, z + out * 0.12), 'paint', bevel=0.06)
            for k in range(7):
                box((1.2, 0.18, 0.12), (sx, y - h / 2 + 0.6 + k * (h - 1.0) / 6, z + out * 0.28), 'paint', rot=(face * 0.4, 0, 0), bevel=0.03)
for face in (-1, 1):
    for fl in (0, 1):
        xs = [-10, 10] + ([] if face < 0 and fl == 0 else [0])
        for x in xs:
            window(x, 6 if fl == 0 else 16, face)
# Attic windows in the gables.
for face in (-1, 1):
    x = face * (HW + 0.05)
    box((0.2, 2.4, 2.0), (x, H2 + 3.6, 0), 'glass', bevel=0.02)
    for (v, u, bh, bw) in ((1.45, 0, 0.5, 3.0), (-1.45, 0, 0.5, 3.0), (0, -1.25, 2.4, 0.5), (0, 1.25, 2.4, 0.5)):
        box((0.4, bh, bw), (x + face * 0.12, H2 + 3.6 + v, u), 'trim_white', bevel=0.08)

# ---- front door: panelled, a glass lite, a white frame with transom, brass knob
dz = -HD - 0.2
box((4.5, 8, 0.35), (0, 5, dz), 'paint', bevel=0.06)
for (u, v, pw, ph) in ((-1.05, 2.3, 1.5, 2.6), (1.05, 2.3, 1.5, 2.6)):
    box((pw, ph, 0.15), (u, v + 1, dz - 0.22), 'paint', bevel=0.08)
box((3.0, 2.2, 0.15), (0, 7.3, dz - 0.2), 'glass', bevel=0.02)
for (u, v, bw, bh) in ((-2.6, 5.35, 0.7, 8.7), (2.6, 5.35, 0.7, 8.7), (0, 9.95, 5.9, 0.7)):
    box((bw, bh, 0.45), (u, v, dz - 0.05), 'trim_white', bevel=0.1)
box((4.5, 1.0, 0.15), (0, 9.2, dz - 0.02), 'glass', bevel=0.02)
bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=10, v_segments=6, radius=0.22)
kit._obj(bm, 'brass').location = rb(1.6, 5, dz - 0.4)

# ---- porch: boards on joists, two steps, turned posts, a roof, side railings, furniture
PZ = -HD - 4
for k in range(int((W - 4) / 1.0)):
    x = -(W - 4) / 2 + 0.5 + k * 1.0
    plank((x, 1.8, -HD - 0.1), (x, 1.8, -HD - 7.9), 0.95, 0.4, 'boards_raw', up=(1, 0, 0), wobble=0.02, bevel=0.05)
box((W - 4, 1.1, 0.6), (0, 1.15, -HD - 7.8), 'timber_dark', bevel=0.1)
for (y, z, dpth) in ((1.0, -HD - 8.6, 1.4), (0.35, -HD - 9.6, 1.4)):
    box((8, 0.5, dpth), (0, y, z), 'boards_raw', bevel=0.08)
for x in (-(HW - 3), -6, 6, HW - 3):
    box((1.1, 0.8, 1.1), (x, 2.4, -HD - 7.6), 'trim_white', bevel=0.1)
    cylinder(0.38, 6.4, (x, 6.0, -HD - 7.6), 'trim_white', verts=12, bevel=0.06)
    for y in (3.3, 8.7):
        cylinder(0.5, 0.35, (x, y, -HD - 7.6), 'trim_white', verts=12, bevel=0.08)
    box((1.1, 0.8, 1.1), (x, 9.6, -HD - 7.6), 'trim_white', bevel=0.1)
box((W - 3, 0.9, 0.6), (0, 10.1, -HD - 7.6), 'trim_white', bevel=0.1)
pr = []
for side in (0,):
    t = 0.18
    pts = [(-HD - 0.2, 11.4), (-HD - 9.3, 11.4 - 9.1 * math.tan(t)), (-HD - 9.3, 11.4 - 9.1 * math.tan(t) + 0.8), (-HD - 0.2, 12.2)]
    p = prism(pts, -(W - 2) / 2, (W - 2) / 2, 'shingle_wood', bevel=0.05)
    deform([p], lambda x, y, z: (-z, y, x)); pr.append(p)
for x in (-(HW - 3), HW - 3):
    plank((x, 4.0, -HD - 0.4), (x, 4.0, -HD - 7.4), 0.35, 0.35, 'trim_white', bevel=0.08)
    plank((x, 2.3, -HD - 0.4), (x, 2.3, -HD - 7.4), 0.3, 0.3, 'trim_white', bevel=0.06)
    for k in range(9):
        box((0.22, 1.6, 0.22), (x, 3.15, -HD - 0.9 - k * 0.78), 'trim_white', bevel=0.05)
# Rocking chair (seat, back, rockers) and a bench.
rx, rz = -9, -HD - 3
box((2.4, 0.35, 2.4), (rx, 3.2, rz), 'timber_dark', bevel=0.08)
box((2.4, 3.0, 0.3), (rx, 4.6, rz + 1.1), 'timber_dark', rot=(-0.2, 0, 0), bevel=0.08)
for s in (-1, 1):
    box((0.25, 0.35, 3.0), (rx + s * 1.05, 2.2, rz), 'timber_dark', rot=(0, 0, 0), bevel=0.08)
    for dzz in (-0.9, 0.9):
        box((0.25, 1.0, 0.25), (rx + s * 1.05, 2.75, rz + dzz), 'timber_dark', bevel=0.05)
    box((0.3, 0.25, 2.2), (rx + s * 1.2, 4.0, rz + 0.1), 'timber_dark', bevel=0.06)
box((6, 0.4, 1.6), (8, 3.4, -HD - 1.4), 'boards_raw', bevel=0.08)
for s in (-1, 1):
    box((0.4, 1.2, 1.3), (8 + s * 2.5, 2.55, -HD - 1.4), 'timber_dark', bevel=0.06)

def roof_uv(p, n):
    x, y, z = p
    if y < 13.5 and z < -HD:  # porch roof: rows along X, V down to the eave
        return (x / 12.0, (-HD - z) / 12.0)
    return (x / 12.0, math.hypot(abs(z), RIDGE + TH - y) / 12.0)
# ---- wear (map objects plan 8.03): moss at the foot, chipped paint, rust under the gutters
import wear, random as _r
wear.moss_rect(0, 0, HW, HD, 34, 801, gaps=((-3.5, 3.5, -1), (-3.5, 3.5, 1)))
_rnd = _r.Random(802)
pts = []
for side in (-1, 1):
    pts += wear.scatter_face(_rnd, 9, -HW + 1.5, HW - 1.5, 2.0, H2 - 2.0, side * (HD + 0.02), 'x', side)
    pts += wear.scatter_face(_rnd, 6, -HD + 1.5, HD - 1.5, 2.0, H2 - 2.0, side * (HW + 0.02), 'z', side)
wear.chips(pts, 803)
wear.rust_runs([(x, H2 - 0.4, side * (HD + 0.02), 0, side) for side in (-1, 1) for x in (-HW + 2, -4, 6, HW - 3)], 804)

kit.export('farmhouse', OUT, roof_uv={'shingle_wood': roof_uv,
           'grime': lambda p, n: ((p[0] + p[2]) / 12.0, 1 - (p[1] - 1.0) / 2.4)})
