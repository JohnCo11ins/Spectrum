"""
The King of the Haystack hill (object overhaul 4.03): run `blender -b --python art/props/hill.py`.
Matches hillMound() in kits.ts: four stacked hay layers (radius 19, 15.5, 12, 8.5; 5, 5, 5, 4.5
high), a ramp of bales up the -Z side (columns 6 x 4 stepping 2.4 higher each), a flagpole at
(5, 5) on top. The pennant stays the kit's.

Map objects plan 2.04 makes it a loose heap rather than stepped rings, on the same steps (they are
what players stand on): each tier's rim bulges and droops over the one below, drifts of fallen hay
bank against the foot of each tier, hundreds of loose strands stick out, a heap of loose hay sits
on top, a ladder leans on the +Z side and a team-tinted cloth pennant ("teamcloth", gold in game)
flies from the pole in place of the kit's flat one.

Why: the whole mode is fought on it, so it should look like a real hay mountain rather than
four stacked discs: lumpy, slumped layers with soft shoulders in a fibrous straw texture,
real stacked bales with twine for the ramp, loose straw clumps round the foot, pitchforks
stuck in the hay, and an iron-banded pole with a brass ball.
"""
import sys, os, math, random
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
import kit
from kit import box, cylinder, plank, deform
from shapes import sheet, sphere

random.seed(19)
kit.reset()
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'out')

def last():
    return bpy.context.scene.objects[-1]

layers = [(19, 5), (15.5, 5), (12, 5), (8.5, 4.5)]
y = 0.0
for i, (r, h) in enumerate(layers):
    cylinder(r, h + 0.6, (0, y + h / 2 + 0.1, 0), 'straw', verts=56, bevel=1.4)
    ph = random.uniform(0, 6)
    yb, yt = y, y + h
    def lump(x, yy, z, ph=ph, yb=yb, yt=yt, r=r, i=i):
        a = math.atan2(z, x)
        k = 1 + 0.035 * math.sin(5 * a + ph) + 0.02 * math.sin(11 * a + 2 * ph) + 0.012 * math.sin(23 * a)
        # Slumped: a touch wider low down, the top dipping a little toward the edge.
        t = (yy - yb) / (yt - yb + 0.6)
        k *= 1.03 - 0.05 * t
        # The rim bulges out and droops a little over the tier below.
        if t > 0.7:
            k *= 1 + 0.06 * ((t - 0.7) / 0.3) ** 1.5 * (1 + 0.5 * math.sin(7 * a + ph))
        d = math.hypot(x, z) / r
        return (x * k, yy - (0.35 * d * d if yy > yt - 0.2 else 0), z * k)
    deform([last()], lump)
    for p in last().data.polygons: p.use_smooth = True
    # Fallen hay banked against the foot of this tier, on the tread of the one below.
    if i > 0:
        cylinder(r + 1.3, 1.1, (0, y + 0.45, 0), 'straw', verts=56, bevel=0.5)
        def drift(x, yy, z, r=r, y0=y, ph=ph):
            a = math.atan2(z, x)
            d = math.hypot(x, z)
            # Thick at the riser, thinning to nothing 1.3 out; lumpy round the ring.
            k = 1 + 0.03 * math.sin(6 * a + 3 * ph) + 0.02 * math.sin(13 * a)
            out = max(0.0, (d - r) / 1.3)
            top = y0 + 0.1 + (1.0 - out) * (0.85 + 0.3 * math.sin(9 * a + ph))
            return (x * k, min(yy, top) if yy > y0 + 0.2 else yy, z * k)
        deform([last()], drift)
        for p in last().data.polygons: p.use_smooth = True
    # Loose strands sticking out of the tier's face and drooping off its rim.
    for k in range(int(r * 12)):
        a = random.uniform(0, 2 * math.pi)
        if i == 0 and abs(math.sin(a) + 1) < 0.12: continue
        yy = random.uniform(y + 0.4, y + h + 0.2)
        rr = r * 1.02 + (0.5 if yy > y + h * 0.8 else 0)
        ln = random.uniform(0.9, 2.0)
        out = random.uniform(0.15, 0.5)
        dy = -random.uniform(0.5, 0.95) * ln
        tw = random.uniform(-0.6, 0.6)
        ax, az = math.cos(a + tw * 0.3), math.sin(a + tw * 0.3)
        p0 = (math.cos(a) * (rr - 0.25), yy, math.sin(a) * (rr - 0.25))
        p1 = (p0[0] + ax * ln * out, yy + dy, p0[2] + az * ln * out)
        plank(p0, p1, random.uniform(0.09, 0.16), 0.04, 'straw', up=(0, 1, 0), bevel=0)
    y += h

# A heap of loose hay on the top, off to the side of the pole and clear of the middle.
for (hx, hz, hr, hh) in ((-3.0, -2.2, 3.2, 1.1), (-4.6, 1.8, 2.0, 0.7)):
    sphere(1.0, (hx, y, hz), 'straw', segs=20, rings=10)
    o = last()
    deform([o], lambda x, yy, z, hx=hx, hz=hz, hr=hr, hh=hh: (hx + (x - hx) * hr * (1 + 0.08 * math.sin(5 * x)), y + max(-0.1, yy - y) * hh, hz + (z - hz) * hr * (1 + 0.08 * math.cos(4 * z))))

# A ladder leaning on the first tier, on the side away from the bale ramp.
for sx in (-0.85, 0.85):
    plank((sx, 0.0, 22.6), (sx, 6.6, 18.7), 0.22, 0.16, 'timber_dark', up=(0, 0.5, 1), bevel=0.04)
for k in range(7):
    t = (k + 0.6) / 7.6
    cylinder(0.08, 1.7, (0, t * 6.6, 22.6 - t * 3.9), 'boards_raw', axis='X', verts=8)

# Loose straw clumps round the foot.
for k in range(22):
    a = k / 22 * math.pi * 2 + random.uniform(-0.12, 0.12)
    if abs(math.sin(a) + 1) < 0.15: continue  # not across the bale ramp
    rr = 19.4 + random.uniform(-0.4, 1.4)
    sx, sy, sz = random.uniform(1.5, 2.3), random.uniform(0.7, 1.1), random.uniform(1.2, 1.7)
    sphere(1.0, (0, 0, 0), 'straw', segs=14, rings=8)
    o = last()
    cx, cz = math.cos(a) * rr, math.sin(a) * rr
    deform([o], lambda x, y, z, cx=cx, cz=cz, a=a, sx=sx, sy=sy, sz=sz: (cx + x * sz * math.cos(a) - z * sx * math.sin(a), max(-0.1, y * sy + 0.1 * math.sin(4 * x)), cz + x * sz * math.sin(a) + z * sx * math.cos(a)))

# The bale ramp: stacked bales (2.4 high) with twine, a little crooked.
for i in range(8):
    for j in range(i + 1):
        cy = 1.2 + j * 2.4
        jit = (random.uniform(-0.12, 0.12), random.uniform(-0.04, 0.04))
        box((5.9, 2.35, 3.9), (jit[0], cy, -35 + i * 4 + jit[1]), 'straw', rot=(0, random.uniform(-0.03, 0.03), 0), bevel=0.3)
        for tx in (-1.6, 1.6):
            box((0.12, 2.42, 3.98), (tx + jit[0], cy, -35 + i * 4 + jit[1]), 'boards_raw', bevel=0.04)

# The flagpole: dark timber, iron bands, a brass ball.
top = y
cylinder(0.3, 16.6, (5, top + 7.9, 5), 'timber_dark', verts=10, bevel=0.04)
for yy in (top + 0.6, top + 8, top + 15.2):
    cylinder(0.38, 0.3, (5, yy, 5), 'iron', verts=12, bevel=0.04)
import bmesh
bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=14, v_segments=8, radius=0.5)
o = kit._obj(bm, 'brass'); o.location = kit.rb(5, top + 16.25, 5)

# A cloth pennant on the pole, tinted in game, waving out to +Z (where the kit's flat one was).
def pennant(u, v):
    zz = 5.25 + u * 6.2
    half = 1.75 * (1 - u * 0.92)
    yy = top + 14 + (v * 2 - 1) * half - u * 0.4
    return (5 + 0.35 * math.sin(u * 5.5) * u, yy, zz)
sheet(pennant, 18, 4, 0.08, 'teamcloth')
for yy in (top + 12.6, top + 15.4):
    cylinder(0.36, 0.25, (5, yy, 5), 'iron', verts=10)

# Pitchforks stuck in the hay: a handle and an iron head with four tines.
for (px, pz, base_y, lean, turn) in ((-9, 7, 15.0, 0.35, 0.8), (11, -9, 10.0, -0.3, 2.2), (-6, -5, 19.3, 0.25, 4.0)):
    dx, dz = math.cos(turn) * math.sin(lean), math.sin(turn) * math.sin(lean)
    up = math.cos(lean)
    foot = (px, base_y - 0.8, pz)
    tip = (px + dx * 7, base_y - 0.8 + up * 7, pz + dz * 7)
    plank(foot, tip, 0.22, 0.22, 'timber_dark', up=(0, 0, 1) if abs(dz) < 0.9 else (1, 0, 0), bevel=0.06)
    for t in (-0.45, -0.15, 0.15, 0.45):
        a = (px + t * math.cos(turn + math.pi / 2), base_y - 0.8, pz + t * math.sin(turn + math.pi / 2))
        b = (a[0] - dx * 1.6, a[1] - up * 1.6, a[2] - dz * 1.6)
        plank(a, b, 0.08, 0.08, 'iron', up=(0, 0, 1), bevel=0.02)

kit.export('hill', OUT)
