"""
The team barn's interior (map objects plan, phase 1): run `blender -b --python art/props/barninterior.py`.
Matches barnInterior() in server/world/barnInterior.ts (HOME_BARN frame: origin at the egg on
the floor, doors at -Z, floor boards' top at y 0.4). Each model is placed by that file over the
kit's own parts, which stay as the invisible collisions.

  bale         one square bale, 4.6 long (X) x 2.5 x 2.9, centred: bulging sides, flaky cut
               ends, two twine bands, loose wisps.
  eggstage     the two-tier egg stage in barn coordinates: a plank drum with brass studs, a
               velvet skirt in the team's colour hung in swags with tassels, steps at the
               front, a brass inlay with a team medallion, the turned pedestal and its straw
               nest, and four iron lantern posts.
  hanglantern  a hanging barn lantern centred on its glass, with a 5.8 stud chain up to the
               beam: cage, pyramid cap, hanging ring.
  chandelier   the wagon-wheel chandelier, centred on its hub: spoked wheel with an iron tyre,
               eight candles in iron cups with drips, four chains to a crown ring and one
               chain up to the ridge beam.
  barnbanner   a team banner hung from its rod (origin at the rod, cloth facing -Z): soft
               folds, a swallowtail hem, a cream border, a crest with a rooster's head, and a
               gold fringe.
  tackwall     a peg rail for the back wall (origin at the rail's middle, facing -Z): coiled
               rope, horseshoes, a bucket, a bridle loop, with a pitchfork, rake and shovel
               leaning below.
  feedbin      a lidded feed bin with its lid propped open and three slumped grain sacks
               (origin on the floor at the bin's foot, front at -Z).

Why: Golden Egg Heist starts every round inside this barn, and it was the last place in the
game still built from plain blocks: square yellow bales, boxy lantern posts, a flat stage.

Materials: `teamcloth` is a new tinted copy of canvas (the team's colour is set in the game).
"""
import sys, os, math, random
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy, bmesh
from mathutils import Matrix
import kit
from kit import box, cylinder, prism, plank, deform, ring, tube, rb

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'out')
FLOOR = 0.4


def last():
    return bpy.context.scene.objects[-1]


def smooth(o):
    for p in o.data.polygons:
        p.use_smooth = True


def sphere(r, at, mat, segs=12, rings=8, squash=1.0):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=segs, v_segments=rings, radius=r)
    for v in bm.verts:
        v.co.z *= squash
    o = kit._obj(bm, mat)
    o.matrix_world = Matrix.Translation(rb(*at))
    smooth(o)
    return o


def lathe(profile, mat, verts=24, at=(0, 0, 0)):
    """Turn a (radius, y) profile round the Y axis: posts, columns, cups."""
    bm = bmesh.new()
    rows = []
    for r, y in profile:
        rows.append([bm.verts.new(rb(at[0] + r * math.cos(2 * math.pi * i / verts), at[1] + y, at[2] + r * math.sin(2 * math.pi * i / verts))) for i in range(verts)])
    for k in range(len(rows) - 1):
        for i in range(verts):
            j = (i + 1) % verts
            bm.faces.new([rows[k][i], rows[k][j], rows[k + 1][j], rows[k + 1][i]])
    if profile[0][0] > 0.01:
        bm.faces.new(rows[0])
    if profile[-1][0] > 0.01:
        bm.faces.new(list(reversed(rows[-1])))
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    o = kit._obj(bm, mat)
    smooth(o)
    return o


def sheet(fn, nu, nv, thick, mat, backfn=None):
    """A cloth sheet: fn(u, v) -> (x, y, z) for u, v in [0, 1], given thickness along its normal (Z)."""
    bm = bmesh.new()
    front = [[bm.verts.new(rb(*fn(i / nu, j / nv))) for i in range(nu + 1)] for j in range(nv + 1)]
    back = []
    for j in range(nv + 1):
        row = []
        for i in range(nu + 1):
            x, y, z = (backfn or fn)(i / nu, j / nv)
            row.append(bm.verts.new(rb(x, y, z + (0 if backfn else thick))))
        back.append(row)
    for j in range(nv):
        for i in range(nu):
            bm.faces.new([front[j][i], front[j][i + 1], front[j + 1][i + 1], front[j + 1][i]])
            bm.faces.new([back[j][i], back[j + 1][i], back[j + 1][i + 1], back[j][i + 1]])
    for j in range(nv):
        bm.faces.new([front[j][0], front[j + 1][0], back[j + 1][0], back[j][0]])
        bm.faces.new([front[j][nu], back[j][nu], back[j + 1][nu], front[j + 1][nu]])
    for i in range(nu):
        bm.faces.new([front[0][i], back[0][i], back[0][i + 1], front[0][i + 1]])
        bm.faces.new([front[nv][i], front[nv][i + 1], back[nv][i + 1], back[nv][i]])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    o = kit._obj(bm, mat)
    smooth(o)
    return o


def chain(top, bottom, mat='iron', link=0.42, w=0.2, t=0.05):
    """Chain links from `top` down to `bottom` (vertical), each a flat loop turned a quarter from the last."""
    n = max(1, int((top - bottom) / (link * 0.8)))
    for k in range(n):
        y = top - (k + 0.5) * (top - bottom) / n
        yaw = 0 if k % 2 == 0 else math.pi / 2
        for sx in (-1, 1):
            box((t, link, t), (0, y, 0), mat, rot=(0, yaw, 0), bevel=0)
            o = last()
            deform([o], lambda x, yy, z, sx=sx, yaw=yaw: (x + sx * w / 2 * math.cos(yaw), yy, z - sx * w / 2 * math.sin(yaw)))
        for sy in (-1, 1):
            box((w + t, t, t), (0, y + sy * (link / 2 - t / 2), 0), mat, rot=(0, yaw, 0), bevel=0)


def move(obs, dx, dy, dz):
    deform(obs, lambda x, y, z: (x + dx, y + dy, z + dz))


def objs_since(n):
    return list(bpy.context.scene.objects)[n:]


# ============================================================ bale
def bale_at(cx, cy, cz, yaw=0.0, L=4.6, H=2.5, D=2.9, seed=0):
    rnd = random.Random(seed)
    n0 = len(bpy.context.scene.objects)
    b = box((L, H, D), (0, 0, 0), 'straw', bevel=0.4, segs=3)
    ph = rnd.uniform(0, 6)
    hl = L / 2

    def bulge(px, py, pz):
        side = abs(pz) > D / 2 - 0.4 or abs(py) > H / 2 - 0.4
        k = 1 + 0.05 * (1 - (px / hl) ** 2) * (1 if side else 0)
        flake = 0.05 * math.sin(px * 4.4 + ph)
        return (px + (0 if abs(px) < hl - 0.2 else flake), py * k, pz * k)
    deform([b], bulge)
    smooth(b)
    # Cut ends: flakes, each a slab a little proud or sunk, in slightly different straw.
    for sx in (-1, 1):
        for f in range(4):
            fy = -H / 2 + 0.35 + f * (H - 0.7) / 3
            box((0.08, (H - 0.6) / 4 - 0.02, D - 0.7 - rnd.uniform(0, 0.3)), (sx * (hl - 0.02 + rnd.uniform(-0.02, 0.03)), fy, rnd.uniform(-0.08, 0.08)), 'straw', rot=(rnd.uniform(-0.04, 0.04), 0, 0), bevel=0.03)
    # Twine.
    for tx in (-L * 0.27, L * 0.27):
        box((0.1, H + 0.08, D + 0.08), (tx, 0, 0), 'burlap', bevel=0.03)
    # Wisps on top and one hanging off an edge.
    for k in range(3):
        box((rnd.uniform(0.7, 1.3), 0.06, 0.12), (rnd.uniform(-1.6, 1.6), H / 2 + 0.04, rnd.uniform(-1, 1)), 'straw', rot=(0, rnd.uniform(0, 3), rnd.uniform(-0.2, 0.2)), bevel=0)
    box((0.9, 0.06, 0.12), (rnd.uniform(-1, 1), H / 2 - 0.25, D / 2 + 0.06), 'straw', rot=(0.9, 0.3, 0), bevel=0)
    c, s = math.cos(yaw), math.sin(yaw)
    deform(objs_since(n0), lambda x, y, z: (cx + x * c + z * s, cy + y, cz - x * s + z * c))


random.seed(5)
kit.reset()
bale_at(0, 0, 0, seed=11)
kit.export('bale', OUT)


# ============================================================ egg stage
random.seed(7)
kit.reset()
MID = FLOOR + 1.2
TOP = FLOOR + 3 - 0.2
# Lower tier: a drum of upright planks round a dark deck, brass band and studs.
cylinder(10.9, MID - FLOOR - 0.04, (0, (MID + FLOOR) / 2, 0), 'timber_dark', verts=72, bevel=0.1)
N = 56
for i in range(N):
    a = 2 * math.pi * (i + 0.5) / N
    w = 2 * math.pi * 11 / N - 0.08
    box((w, MID - FLOOR - 0.12, 0.2), (math.cos(a) * 10.95, (MID + FLOOR) / 2 - 0.03, math.sin(a) * 10.95), 'boards_raw', rot=(0, -a - math.pi / 2, 0), bevel=0.05)
ring(10.9, 11.18, MID - 0.32, MID - 0.06, 'brass', verts=96)
for i in range(28):
    a = 2 * math.pi * i / 28
    cylinder(0.14, 0.1, (math.cos(a) * 11.2, MID - 0.19, math.sin(a) * 11.2), 'brass', axis='Z', rot=(0, -a + math.pi / 2, 0), verts=10, bevel=0.03)
ring(10.9, 11.1, FLOOR, FLOOR + 0.14, 'iron', verts=96)
# Deck boards on the lower ring (the walk round the upper tier).
for i in range(36):
    a = 2 * math.pi * (i + 0.5) / 36
    plank((math.cos(a) * 8.9, MID + 0.02, math.sin(a) * 8.9), (math.cos(a) * 10.85, MID + 0.02, math.sin(a) * 10.85), 1.55, 0.08, 'timber_dark', up=(math.cos(a + math.pi / 2), 0, math.sin(a + math.pi / 2)), wobble=0.03, bevel=0.03)
# Upper tier: warm oak boards across the top, its side hidden by the skirt.
cylinder(8.8, TOP - MID, (0, (TOP + MID) / 2, 0), 'timber_dark', verts=72, bevel=0.08)
for i in range(12):
    x = -8.25 + i * 1.5
    half = math.sqrt(max(0.0, 8.7 ** 2 - (abs(x) + 0.71) ** 2))
    if half < 0.5: continue
    plank((x, TOP + 0.01, -half + 0.2), (x, TOP + 0.01, half - 0.2), 1.42, 0.06, 'boards_raw', up=(1, 0, 0), wobble=0.02, bevel=0.03)
# The velvet skirt: soft vertical folds, scalloped into swags at the hem.
SWAGS = 20


def skirt(u, v):
    a = 2 * math.pi * u
    swag = abs(math.sin(a * SWAGS / 2))
    hem = MID + 0.15 + 0.45 * (1 - swag)
    y = TOP - 0.25 - v * (TOP - 0.25 - hem)
    r = 8.92 + 0.07 * math.sin(a * 60) + 0.12 * v * swag
    return (math.cos(a) * r, y, math.sin(a) * r)
sheet(skirt, 240, 4, 0.0, 'teamcloth', backfn=lambda u, v: (lambda p: (p[0] * 0.992, p[1], p[2] * 0.992))(skirt(u, v)))
ring(8.85, 9.12, TOP - 0.3, TOP - 0.06, 'brass', verts=96)
ring(8.8, 8.95, MID + 0.02, MID + 0.16, 'brass', verts=96)
# Tassels at the swag tops.
for i in range(SWAGS):
    a = 2 * math.pi * i / SWAGS
    x, z = math.cos(a) * 9.12, math.sin(a) * 9.12
    sphere(0.16, (x, TOP - 0.42, z), 'brass', segs=8, rings=6)
    lathe([(0.0, -0.55), (0.2, -0.5), (0.14, -0.2), (0.05, 0.0)], 'brass', verts=8, at=(x, TOP - 0.42, z))
# Inlay on the top: a brass ring, eight rays and the team medallion.
ring(5.8, 6.15, TOP + 0.05, TOP + 0.1, 'brass', verts=96)
ring(4.55, 4.75, TOP + 0.05, TOP + 0.1, 'brass', verts=72)
cylinder(4.55, 0.04, (0, TOP + 0.075, 0), 'teamcloth', verts=72, bevel=0)
for i in range(8):
    a = 2 * math.pi * (i + 0.5) / 8
    plank((math.cos(a) * 4.75, TOP + 0.08, math.sin(a) * 4.75), (math.cos(a) * 5.8, TOP + 0.08, math.sin(a) * 5.8), 0.22, 0.05, 'brass', up=(0, 0, 1), bevel=0)
# Steps at the front (doors at -Z): floor to the lower ring, the lower ring to the top.
for k, (r0, y, w) in enumerate(((11.0, FLOOR + 0.6, 7.0), (9.0, MID + 0.8, 5.2))):
    box((w, 0.24, 1.5), (0, y - 0.12, -r0 - 0.62), 'boards_raw', bevel=0.05)
    box((w - 0.2, y - (FLOOR if k == 0 else MID) - 0.24, 1.35), (0, ((FLOOR if k == 0 else MID) + y - 0.24) / 2, -r0 - 0.62), 'timber_dark', bevel=0.05)
    box((w + 0.04, 0.08, 0.12), (0, y - 0.02, -r0 - 1.33), 'brass', bevel=0.02)
# The pedestal: stepped brass foot, a turned oak column, a gold dish and a straw nest.
lathe([(2.1, TOP), (2.1, TOP + 0.22), (1.85, TOP + 0.3), (1.6, TOP + 0.36), (1.6, TOP + 0.52), (1.1, TOP + 0.6), (0.0, TOP + 0.6)], 'brass', verts=40)
lathe([(0.8, TOP + 0.58), (0.62, TOP + 0.7), (0.5, TOP + 0.85), (0.62, TOP + 0.95), (0.5, TOP + 1.0), (0.82, TOP + 1.06)], 'timber_dark', verts=24)
lathe([(0.0, TOP + 1.02), (0.9, TOP + 1.04), (1.6, TOP + 1.18), (1.85, TOP + 1.34), (1.78, TOP + 1.38), (1.5, TOP + 1.28), (0.0, TOP + 1.22)], 'brass', verts=40)
for i in range(26):
    a = 2 * math.pi * i / 26 + random.uniform(-0.1, 0.1)
    r = random.uniform(1.25, 1.7)
    box((random.uniform(1.0, 1.5), 0.14, 0.2), (math.cos(a) * r, TOP + 1.42 + random.uniform(-0.08, 0.12), math.sin(a) * r), 'straw', rot=(random.uniform(-0.3, 0.3), -a + math.pi / 2, random.uniform(-0.35, 0.35)), bevel=0.04)
# Four iron lantern posts on the lower ring, cages round the game's flames at y MID + 4.9.
for i in range(4):
    a = math.pi / 4 + i * math.pi / 2
    x, z = math.cos(a) * 10.1, math.sin(a) * 10.1
    ly = MID + 4.9
    lathe([(0.55, MID), (0.55, MID + 0.15), (0.38, MID + 0.25), (0.2, MID + 0.45), (0.14, MID + 1.0), (0.17, MID + 1.15), (0.12, MID + 1.3), (0.12, ly - 1.15), (0.2, ly - 1.05), (0.0, ly - 1.0)], 'iron', verts=12, at=(x, 0, z))
    for sx in (-1, 1):
        for sz in (-1, 1):
            box((0.1, 1.75, 0.1), (x + sx * 0.55, ly, z + sz * 0.55), 'iron', bevel=0.02)
    box((1.35, 0.14, 1.35), (x, ly - 0.92, z), 'iron', bevel=0.04)
    box((1.3, 0.12, 1.3), (x, ly + 0.9, z), 'iron', bevel=0.04)
    lathe([(0.75, ly + 0.95), (0.62, ly + 1.0), (0.12, ly + 1.45), (0.16, ly + 1.55), (0.0, ly + 1.75)], 'iron', verts=4, at=(x, 0, z))
kit.export('eggstage', OUT)


# ============================================================ hanging lantern
def lantern_cage(cx, cy, cz, s=1.0):
    for sx in (-1, 1):
        for sz in (-1, 1):
            box((0.12 * s, 1.7 * s, 0.12 * s), (cx + sx * 0.6 * s, cy, cz + sz * 0.6 * s), 'iron', bevel=0.02)
    lathe([(0.75 * s, -0.86 * s), (0.75 * s, -0.98 * s), (0.5 * s, -1.08 * s), (0.0, -1.1 * s)], 'iron', verts=4, at=(cx, cy, cz))
    lathe([(0.0, 0.85 * s), (0.78 * s, 0.86 * s), (0.78 * s, 0.98 * s), (0.18 * s, 1.45 * s), (0.22 * s, 1.55 * s), (0.0, 1.62 * s)], 'iron', verts=4, at=(cx, cy, cz))
    for k in (-1, 1):
        box((1.25 * s, 0.05 * s, 0.05 * s), (cx, cy + k * 0.3 * s, cz + 0.6 * s), 'iron', bevel=0)
        box((1.25 * s, 0.05 * s, 0.05 * s), (cx, cy + k * 0.3 * s, cz - 0.6 * s), 'iron', bevel=0)
    ring(0.12 * s, 0.2 * s, cy + 1.62 * s, cy + 1.7 * s, 'iron', verts=10, at=(cx, cz))


kit.reset()
lantern_cage(0, 0, 0)
chain(7.0, 1.65)
box((0.6, 0.14, 0.6), (0, 7.0, 0), 'iron', bevel=0.03)
kit.export('hanglantern', OUT)


# ============================================================ chandelier
random.seed(9)
kit.reset()
R = 4.0
ring(3.55, 4.1, -0.32, 0.32, 'timber_dark', verts=72)
ring(4.08, 4.22, -0.3, 0.3, 'iron', verts=72)
for i in range(12):
    a = 2 * math.pi * i / 12
    plank((math.cos(a) * 0.6, 0, math.sin(a) * 0.6), (math.cos(a) * 3.6, 0, math.sin(a) * 3.6), 0.36, 0.26, 'timber_dark', up=(0, 1, 0), wobble=0.02, bevel=0.06)
lathe([(0.0, -0.75), (0.55, -0.7), (0.75, -0.45), (0.8, 0.0), (0.75, 0.45), (0.55, 0.7), (0.0, 0.75)], 'timber_dark', verts=16)
ring(0.78, 0.86, -0.3, -0.18, 'iron', verts=16)
ring(0.78, 0.86, 0.18, 0.3, 'iron', verts=16)
for i in range(8):
    a = 2 * math.pi * i / 8
    x, z = math.cos(a) * R, math.sin(a) * R
    lathe([(0.0, 0.32), (0.34, 0.32), (0.34, 0.4), (0.24, 0.48), (0.27, 0.56), (0.0, 0.56)], 'iron', verts=12, at=(x, 0, z))
    lathe([(0.18, 0.5), (0.18, 1.2), (0.12, 1.26), (0.0, 1.27)], 'canvas', verts=10, at=(x, 0, z))
    for k in range(2):
        da = random.uniform(0, 6.28)
        lathe([(0.0, 0.0), (0.07, 0.04), (0.05, -0.28), (0.0, -0.34)], 'canvas', verts=6, at=(x + math.cos(da) * 0.17, 1.15 - k * 0.25, z + math.sin(da) * 0.17))
# Four chains up to a crown ring, and one chain on up to the ridge beam (9.4 above the hub).
n0 = len(bpy.context.scene.objects)
for i in range(4):
    a = 2 * math.pi * (i + 0.5) / 4
    k0 = len(bpy.context.scene.objects)
    chain(4.4, 0.3, link=0.4, w=0.18)
    parts = objs_since(k0)
    bx, bz = math.cos(a) * 3.8, math.sin(a) * 3.8
    # Lean each from the rim (y 0.3) to the crown ring (y 4.4, r 0.5).
    deform(parts, lambda x, y, z, bx=bx, bz=bz: (x + bx + (0.5 / 3.8 * bx - bx) * (y - 0.3) / 4.1, y, z + bz + (0.5 / 3.8 * bz - bz) * (y - 0.3) / 4.1))
ring(0.4, 0.62, 4.35, 4.55, 'iron', verts=16)
chain(9.4, 4.55, link=0.45, w=0.2)
box((0.9, 0.16, 0.9), (0, 9.4, 0), 'iron', bevel=0.04)
kit.export('chandelier', OUT)


# ============================================================ banner
random.seed(13)
kit.reset()
W, H = 5.4, 11.0
TAIL = 1.7


def fold(x, y):
    """How far the cloth stands off its rod plane at (x, y): soft folds that deepen downwards,
    flatter in the middle where the crest is sewn on."""
    depth = min(1.0, -y / 4.0)
    mid = min(1.0, abs(x) / 2.2) ** 2
    return -(0.16 * math.sin(x * 2 * math.pi / 1.35) * (0.35 + 0.65 * mid)) * (0.4 + 0.6 * depth)


def hem(x):
    return -H + TAIL * (1 - 2 * abs(x) / W)


def cloth(x0, x1, ya, yb, mat, off, nu=24, nv=30):
    """A piece of the banner between x0..x1, from ya (top) to yb(x) (a function of x), standing off by `off`."""
    def f(u, v):
        x = x0 + (x1 - x0) * u
        top = ya(x) if callable(ya) else ya
        bot = yb(x) if callable(yb) else yb
        y = top + (bot - top) * v
        return (x, y, fold(x, y) + off)
    return sheet(f, nu, nv, 0.1, mat)


cloth(-W / 2, W / 2, -0.25, hem, 'teamcloth', 0.0, nu=40, nv=40)
# Cream border and top band.
for e in (-1, 1):
    xa, xb = sorted((e * (W / 2 - 0.45), e * (W / 2 - 0.8)))
    cloth(xa, xb, -1.4, lambda x: hem(x) + 1.0, 'canvas', -0.04, nu=2, nv=30)
cloth(-W / 2 + 0.45, W / 2 - 0.45, -1.05, -1.4, 'canvas', -0.04, nu=24, nv=1)
# The sleeve round the rod.
cylinder(0.32, W + 0.05, (0, 0, 0), 'teamcloth', axis='X', verts=16)
# Rod and finials.
cylinder(0.16, W + 1.6, (0, 0, 0), 'brass', axis='X', verts=12)
for e in (-1, 1):
    sphere(0.32, (e * (W / 2 + 0.85), 0, 0), 'brass')
    lathe([(0.0, -0.35), (0.18, -0.2), (0.12, 0.0)], 'brass', verts=10, at=(e * (W / 2 + 0.85), 0.25, 0))
    # Wall brackets.
    box((0.14, 0.9, 0.14), (e * (W / 2 + 0.5), 0.0, 0.35), 'iron', rot=(0.8, 0, 0), bevel=0.02)
# The crest: a cream disc in a brass ring, the team's colour inside, a rooster's head on it.
cy = -H / 2 + 0.6
cz = fold(0, cy) - 0.08
cylinder(1.75, 0.08, (0, cy, cz), 'canvas', axis='Z', verts=48, bevel=0.02)
ring(1.3, 1.5, 0, 0.1, 'brass', verts=48)
o = last()
deform([o], lambda x, y, z: (x, cy + z, cz - 0.08 - y))
cylinder(1.3, 0.06, (0, cy, cz - 0.08), 'teamcloth', axis='Z', verts=48, bevel=0)
# Rooster head in profile (facing +X): comb, head, beak, wattle.
head = [(-0.55, -0.6), (-0.6, -0.1), (-0.45, 0.3), (-0.1, 0.5), (0.3, 0.42), (0.5, 0.15), (0.85, 0.05), (0.5, -0.08), (0.45, -0.35), (0.2, -0.45), (0.15, -0.85), (-0.15, -0.85), (-0.2, -0.6)]
prism([(x, y + cy) for x, y in head], cz - 0.2, cz - 0.12, 'canvas', bevel=0.02)
comb = [(-0.35, 0.38), (-0.4, 0.68), (-0.22, 0.6), (-0.12, 0.85), (0.02, 0.62), (0.15, 0.8), (0.22, 0.5), (0.3, 0.42)]
prism([(x, y + cy) for x, y in comb], cz - 0.2, cz - 0.12, 'brass', bevel=0.01)
prism([(0.5, 0.15 + cy), (0.95, 0.05 + cy), (0.5, -0.05 + cy)], cz - 0.24, cz - 0.12, 'brass', bevel=0.01)
cylinder(0.08, 0.04, (0.15, cy + 0.15, cz - 0.24), 'iron', axis='Z', verts=10, bevel=0)
# Gold fringe along the hem.
n = 44
for i in range(n):
    x = -W / 2 + 0.06 + (W - 0.12) * i / (n - 1)
    y = hem(x)
    box((0.07, 0.55, 0.07), (x, y - 0.25, fold(x, y) + 0.05), 'brass', rot=(0, 0, random.uniform(-0.12, 0.12)), bevel=0)
kit.export('barnbanner', OUT)


# ============================================================ tack wall
random.seed(17)
kit.reset()
L = 9.0
plank((-L / 2, 0, 0), (L / 2, 0, 0), 0.7, 0.3, 'timber_dark', up=(0, 1, 0), wobble=0.01, bevel=0.06)
pegs = [-3.6, -1.8, 0.0, 1.8, 3.6]
for x in pegs:
    cylinder(0.11, 0.7, (x, 0.05, -0.45), 'timber_dark', axis='Z', rot=(-0.25, 0, 0), verts=8, bevel=0.02)
    box((0.12, 0.12, 0.12), (x, 0.45, -0.26), 'iron', bevel=0.02)
# Coiled rope on the first peg.
for k in range(5):
    ring(0.72 - k * 0.025, 0.82 - k * 0.025, -0.06 + k * 0.012, 0.06 + k * 0.012, 'burlap', verts=24)
    o = last()
    deform([o], lambda x, y, z, k=k: (pegs[0] + x, -0.55 + z * 1.05 + k * 0.02, -0.55 + y + k * 0.06))
# Two horseshoes on the second peg.
for k, dz in enumerate((0, -0.14)):
    pts = []
    for i in range(13):
        a = math.pi * 1.15 * (i / 12) - math.pi * 0.075
        pts.append((math.cos(a + math.pi) * 0.5, -math.sin(a + math.pi) * 0.55))
    inner = [(x * 0.62, y * 0.62) for x, y in reversed(pts)]
    prism([(pegs[1] + x + k * 0.1, -0.55 + y - k * 0.05) for x, y in pts + inner], -0.5 + dz, -0.42 + dz, 'iron', bevel=0.02)
# A galvanised bucket hanging by its handle from the middle peg.
lathe([(0.48, -2.1), (0.5, -2.06), (0.62, -1.1), (0.66, -1.04), (0.6, -1.04), (0.46, -2.0), (0.0, -2.0)], 'galv', verts=24, at=(pegs[2], 0, -0.75))
for k in range(13):
    a = math.pi * k / 12
    box((0.05, 0.05, 0.14), (pegs[2] + math.cos(a) * 0.64, -1.04 + math.sin(a) * 0.95, -0.75), 'iron', rot=(0, 0, a), bevel=0)
# A leather bridle loop on the fourth peg, a sickle on the fifth.
for k in range(16):
    a = 2 * math.pi * k / 16
    box((0.2, 0.06, 0.06), (pegs[3] + math.sin(a) * 0.35, -0.9 + math.cos(a) * 0.75, -0.5), 'timber_dark', rot=(0, 0, -a), bevel=0)
box((0.5, 0.5, 0.06), (pegs[3], -1.45, -0.5), 'brass', bevel=0.02)
cylinder(0.12, 0.9, (pegs[4], -0.6, -0.55), 'boards_raw', verts=8)
pts = [(math.cos(a) * 0.8, math.sin(a) * 0.8) for a in [math.pi * (0.1 + 0.8 * i / 10) for i in range(11)]]
pts += [(x * 0.82, y * 0.75) for x, y in reversed(pts)]
prism([(pegs[4] + x - 0.1, -0.15 + y * 0.6) for x, y in pts], -0.6, -0.54, 'iron', bevel=0.01)
# Tools leaning on the wall below the rail: pitchfork, rake, shovel (their feet on the floor).
FOOT = -5.0
def lean(x, top_y, tilt):
    return (x, FOOT + 0.1, -1.4), (x + tilt, top_y, -0.35)
a, b = lean(-2.5, -0.6, 0.6)
plank(a, b, 0.16, 0.16, 'boards_raw', up=(0, 0, -1), bevel=0.04)
for k in range(4):
    plank((a[0] - 0.36 + k * 0.24, a[1] - 0.05, a[2] - 0.04), (a[0] - 0.36 + k * 0.24, a[1] + 1.3, a[2] + 0.25), 0.06, 0.06, 'iron', up=(0, 0, -1), bevel=0)
plank((a[0] - 0.42, a[1] + 1.3, a[2] + 0.25), (a[0] + 0.38, a[1] + 1.3, a[2] + 0.25), 0.1, 0.1, 'iron', up=(0, 1, 0), bevel=0.02)
a, b = lean(0.6, -0.4, -0.5)
plank(a, b, 0.15, 0.15, 'boards_raw', up=(0, 0, -1), bevel=0.04)
plank((a[0] - 0.8, a[1] + 0.2, a[2]), (a[0] + 0.8, a[1] + 0.2, a[2]), 0.16, 0.12, 'iron', up=(0, 1, 0), bevel=0.02)
for k in range(9):
    box((0.05, 0.35, 0.05), (a[0] - 0.75 + k * 0.19, a[1] + 0.02, a[2] - 0.05), 'iron', bevel=0)
a, b = lean(3.0, -0.3, 0.4)
plank(a, b, 0.16, 0.16, 'boards_raw', up=(0, 0, -1), bevel=0.04)
box((0.8, 1.1, 0.08), (a[0], a[1] + 0.45, a[2] - 0.02), 'iron', rot=(0.25, 0, 0), bevel=0.03)
box((0.5, 0.12, 0.14), (b[0], b[1] + 0.15, b[2]), 'timber_dark', bevel=0.03)
kit.export('tackwall', OUT)


# ============================================================ feed bin and sacks
random.seed(19)
kit.reset()
BW, BD, BH = 5.0, 2.6, 2.6
for z in (-BD / 2, BD / 2):
    for k in range(4):
        plank((-BW / 2, 0.35 + k * 0.62, z), (BW / 2, 0.35 + k * 0.62, z), 0.58, 0.16, 'boards_raw', up=(0, 1, 0), wobble=0.01, bevel=0.04)
for x in (-BW / 2, BW / 2):
    for k in range(4):
        plank((x, 0.35 + k * 0.62, -BD / 2 + 0.08), (x, 0.35 + k * 0.62, BD / 2 - 0.08), 0.58, 0.16, 'boards_raw', up=(0, 1, 0), wobble=0.01, bevel=0.04)
for x in (-BW / 2, BW / 2):
    for z in (-BD / 2, BD / 2):
        box((0.36, BH, 0.36), (x, BH / 2, z), 'timber_dark', bevel=0.06)
for x in (-BW / 2 + 0.6, 0, BW / 2 - 0.6):
    box((0.08, BH - 0.4, 0.06), (x, BH / 2, -BD / 2 - 0.1), 'iron', bevel=0)
# Grain inside, and the lid propped open against the wall behind.
box((BW - 0.4, 0.2, BD - 0.4), (0, BH - 0.55, 0), 'straw', bevel=0.08)
n0 = len(bpy.context.scene.objects)
for k in range(5):
    plank((-BW / 2 - 0.05, 0, -BD / 2 - 0.05 + k * (BD + 0.1) / 5 + 0.28), (BW / 2 + 0.05, 0, -BD / 2 - 0.05 + k * (BD + 0.1) / 5 + 0.28), (BD + 0.1) / 5 - 0.03, 0.12, 'boards_raw', up=(0, 0, 1), bevel=0.03)
for x in (-BW / 2 + 0.5, BW / 2 - 0.5):
    box((0.3, 0.1, BD), (x, -0.1, 0), 'timber_dark', bevel=0.03)
lid = objs_since(n0)
ang = 1.9  # opened past upright, resting back against the wall


def hinge(x, y, z):
    dz, dy = z - BD / 2, y
    return (x, BH + 0.1 - dz * math.sin(ang) + dy * math.cos(ang), BD / 2 + dz * math.cos(ang) + dy * math.sin(ang))
deform(lid, hinge)
# Sacks: soft, slumped, tied at the neck, a stencilled label on the front.


def sack(cx, cz, yaw, h=2.4):
    k0 = len(bpy.context.scene.objects)
    body = lathe([(0.0, 0.0), (0.85, 0.05), (1.0, 0.4), (1.02, 1.0), (0.9, 1.6), (0.55, h - 0.35), (0.22, h - 0.2), (0.0, h - 0.18)], 'burlap', verts=20)
    ph = random.uniform(0, 6)
    deform([body], lambda x, y, z: (x * (1 + 0.08 * math.sin(y * 3 + ph)) * 1.08, y * (1 - 0.06 * (x / 1.0) ** 2), z * 0.78))
    lathe([(0.24, h - 0.32), (0.3, h - 0.26), (0.3, h - 0.18), (0.24, h - 0.12)], 'burlap', verts=10)
    lathe([(0.24, h - 0.14), (0.4, h + 0.15), (0.3, h + 0.35), (0.0, h + 0.3)], 'burlap', verts=10)
    box((0.9, 0.5, 0.02), (0, 1.1, -0.8), 'canvas', bevel=0)
    parts = objs_since(k0)
    c, s = math.cos(yaw), math.sin(yaw)
    deform(parts, lambda x, y, z: (cx + x * c + z * s, y, cz - x * s + z * c))


sack(BW / 2 + 1.3, -0.4, 0.4)
sack(BW / 2 + 2.6, 0.6, -0.5, h=2.2)
sack(-BW / 2 - 1.4, -0.2, 2.6, h=2.3)
kit.export('feedbin', OUT)
