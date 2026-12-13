"""
Wildlife (object overhaul 9): run `blender -b --python art/props/animals.py`.

The sheep, goats and ducks keep their skeleton and animation (client/propfx.ts); each joint
now carries a sculpted piece instead of blocks. Every piece is modelled in its joint's own frame,
over the blocks it replaces, so it moves exactly as they did:
  <kind>body, <kind>neck, <kind>head, <kind>earl / earr, <kind>leg (all four legs), <kind>tail,
  duckwingl / duckwingr
Materials: wool, hide, feather, horn (hooves, horns, bills, feet), rubber (eyes); the game tints
them per animal (black sheep, brown goats, mallards).

The wild birds and butterflies (client/worldfx.ts) get a body and a pair of wing cards each,
in the frames their wings were posed in: birdbody, birdwingl / birdwingr, flywingl / flywingr
(alpha materials birdwing, butterfly).

Why: these animals stand next to the premium player animals, so block puppets showed; and
small life is what makes a place feel alive.
"""
import sys, os, math, random
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy, bmesh
import kit
from kit import rb
from flora import limb, clump, smooth, V

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'out')

def ball(c, r, mat, squash=(1, 1, 1), seed=0, sub=None, flat=0.0, lumpy=True):
    """A smooth (or gently lumpy) ellipsoid; finer the bigger it is."""
    if sub is None: sub = 3 if r * max(squash) > 0.7 else 2 if r * max(squash) > 0.2 else 1
    if lumpy:
        return clump(c, r, mat=mat, sub=sub, squash=squash, seed=seed, flat=flat)
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=sub, radius=1.0)
    for v in bm.verts:
        x, y, z = v.co.x, v.co.z, -v.co.y
        if y < 0: y *= (1 - flat)
        v.co = rb(c[0] + x * r * squash[0], c[1] + y * r * squash[1], c[2] + z * r * squash[2])
    o = kit._obj(bm, mat)
    smooth(o)
    return o

def tube(a, b, r0, r1, mat, verts=10, segs=3):
    o = limb(a, b, r0, r1, mat, verts=verts, segs=segs)
    smooth(o)
    return o

def eyes(xs, y, z, r):
    for x in xs:
        ball((x, y, z), r, 'rubber', sub=2, lumpy=False)

BUILDS = {}
def piece(name, build):
    BUILDS[name] = build
    kit.reset()
    random.seed(sum(map(ord, name)))
    build()
    kit.export(name, OUT)

def preview(name, parts):
    """All of an animal's pieces at their joints in a rough rest pose, for a render only."""
    from kit import deform
    kit.reset()
    for pname, off in parts:
        before = set(bpy.context.scene.objects)
        random.seed(sum(map(ord, pname)))
        BUILDS[pname]()
        new = [o for o in bpy.context.scene.objects if o not in before]
        deform(new, lambda x, y, z, off=off: (x + off[0], y + off[1], z + off[2]))
    kit.export(name, OUT)

# ================================================================ sheep
def sheep_body():
    ball((0, 2.8, 0.1), 1.75, 'wool', squash=(0.95, 0.8, 1.25), seed=1, flat=0.15)
    for k in range(22):
        a = random.random() * 6.28; e = random.uniform(-0.5, 1.0)
        d = V(math.cos(a) * math.cos(e) * 0.95, math.sin(e) * 0.8, math.sin(a) * math.cos(e) * 1.25)
        p = V(0, 2.8, 0.1) + d * 1.62
        ball((p.x, p.y, p.z), random.uniform(0.45, 0.7), 'wool', seed=k + 10, sub=2)
piece('sheepbody', sheep_body)

piece('sheepneck', lambda: ball((0, 0.05, -0.6), 0.8, 'wool', squash=(0.85, 0.9, 1.25), seed=3, sub=2))

def sheep_head():
    tube((0, 0.3, -0.05), (0, -0.05, -1.15), 0.52, 0.33, 'hide', verts=12)
    ball((0, -0.08, -1.15), 0.34, 'hide', squash=(1, 0.85, 0.7), lumpy=False)
    ball((0, 0.7, -0.25), 0.62, 'wool', squash=(1.1, 0.7, 0.95), seed=4, sub=2)
    eyes((-0.42, 0.42), 0.3, -0.82, 0.13)
    for x in (-0.12, 0.12):                                  # nostrils
        ball((x, 0.02, -1.42), 0.05, 'rubber', sub=1, lumpy=False)
piece('sheephead', sheep_head)

for side, n in ((-1, 'l'), (1, 'r')):
    piece('sheepear' + n, lambda side=side: ball((side * 0.34, 0, 0), 0.38, 'hide', squash=(1, 0.28, 0.55), lumpy=False))

def sheep_leg():
    ball((0, -0.05, 0), 0.38, 'wool', seed=5, sub=2)
    tube((0, 0.0, 0), (0, -1.1, 0.04), 0.21, 0.16, 'hide')
    tube((0, -1.1, 0.04), (0, -1.88, 0), 0.16, 0.15, 'hide')
    tube((0, -1.86, 0), (0, -2.08, -0.03), 0.18, 0.2, 'horn', verts=8, segs=1)
piece('sheepleg', sheep_leg)

piece('sheeptail', lambda: ball((0, -0.1, 0.25), 0.4, 'wool', squash=(0.9, 1.1, 0.9), seed=6, sub=2))

# ================================================================ goat
def goat_body():
    ball((0, 3.0, 0), 1.9, 'hide', squash=(0.58, 0.55, 1.02), lumpy=False, flat=0.05)
    ball((0, 3.15, -1.15), 0.95, 'hide', squash=(1.1, 1.05, 0.9), lumpy=False)    # shoulders
    ball((0, 3.1, 1.2), 0.95, 'hide', squash=(1.1, 1.0, 0.9), lumpy=False)        # haunches
piece('goatbody', goat_body)

piece('goatneck', lambda: tube((0, -0.05, 0.2), (0, 0.0, -1.5), 0.42, 0.3, 'hide', verts=12))

def goat_head():
    ball((0, 0.12, -0.35), 0.55, 'hide', squash=(0.9, 1.0, 1.15), lumpy=False)
    tube((0, 0.05, -0.6), (0, -0.25, -1.5), 0.4, 0.27, 'hide', verts=12)
    ball((0, -0.27, -1.5), 0.28, 'hide', squash=(1, 0.85, 0.7), lumpy=False)
    for x in (-0.1, 0.1):
        ball((x, -0.22, -1.72), 0.045, 'rubber', sub=1, lumpy=False)
    tube((0, -0.5, -1.05), (0, -1.0, -1.0), 0.14, 0.03, 'hide', verts=8)            # beard
    for s in (-1, 1):                                                                # horns sweep back
        pts = [(s * 0.24, 0.55, -0.15), (s * 0.3, 0.95, 0.0), (s * 0.36, 1.2, 0.3), (s * 0.4, 1.25, 0.65), (s * 0.42, 1.1, 0.9)]
        rr = [0.15, 0.12, 0.09, 0.06, 0.03]
        for i in range(4):
            tube(pts[i], pts[i + 1], rr[i], rr[i + 1], 'horn', verts=8, segs=2)
    eyes((-0.46, 0.46), 0.22, -0.72, 0.12)
piece('goathead', goat_head)

for side, n in ((-1, 'l'), (1, 'r')):
    piece('goatear' + n, lambda side=side: ball((side * 0.32, 0, 0), 0.36, 'hide', squash=(1, 0.25, 0.48), lumpy=False))

def goat_leg():
    tube((0, 0.15, 0), (0, -1.15, 0.06), 0.22, 0.12, 'hide')
    ball((0, -1.15, 0.06), 0.13, 'hide', lumpy=False)
    tube((0, -1.15, 0.06), (0, -2.08, 0), 0.12, 0.1, 'hide')
    tube((0, -2.05, 0), (0, -2.3, -0.03), 0.12, 0.14, 'horn', verts=8, segs=1)
piece('goatleg', goat_leg)

piece('goattail', lambda: tube((0, -0.05, 0), (0, 0.55, 0.3), 0.13, 0.04, 'hide', verts=8))

# ================================================================ duck
def duck_body():
    ball((0, 0.85, 0.05), 0.78, 'feather', squash=(0.88, 0.7, 1.3), lumpy=False, flat=0.45)
    ball((0, 0.9, -0.55), 0.55, 'feather', squash=(0.95, 0.95, 0.9), lumpy=False)          # breast
piece('duckbody', duck_body)

piece('duckneck', lambda: tube((0, -0.05, 0.15), (0, 0.0, -0.6), 0.27, 0.21, 'feather', verts=10))

def duck_head():
    ball((0, 0.12, -0.1), 0.38, 'feather', squash=(0.82, 0.95, 1.15), lumpy=False)
    ball((0, 0.0, -0.62), 0.27, 'horn', squash=(0.75, 0.24, 1.05), lumpy=False)              # bill
    eyes((-0.29, 0.29), 0.22, -0.25, 0.07)
piece('duckhead', duck_head)

for side, n in ((-1, 'l'), (1, 'r')):
    def wing(side=side):
        ball((side * 0.05, -0.22, 0.45), 0.66, 'feather', squash=(0.22, 0.48, 1.0), lumpy=False)
        tube((side * 0.05, -0.15, 0.9), (side * 0.03, -0.05, 1.25), 0.14, 0.02, 'feather', verts=8)    # primaries tip
    piece('duckwing' + n, wing)

def duck_leg():
    tube((0, 0.05, 0), (0, -0.4, 0), 0.07, 0.055, 'horn', verts=8, segs=1)
    ball((0, -0.42, -0.15), 0.26, 'horn', squash=(1, 0.14, 1.2), lumpy=False)               # webbed foot
piece('duckleg', duck_leg)

piece('ducktail', lambda: tube((0, 0.0, -0.1), (0, 0.22, 0.4), 0.28, 0.04, 'feather', verts=10))

# ================================================================ wild birds (frame: the old body block, beak to -Z)
def bird_body():
    ball((0, 0, 0.05), 0.3, 'feather', squash=(0.85, 0.8, 1.45), lumpy=False)
    ball((0, 0.14, -0.4), 0.2, 'feather', lumpy=False)
    tube((0, 0.12, -0.56), (0, 0.09, -0.78), 0.065, 0.01, 'horn', verts=8, segs=1)
    eyes((-0.15, 0.15), 0.19, -0.48, 0.04)
    ball((0, 0.02, 0.6), 0.28, 'feather', squash=(0.65, 0.08, 1.0), lumpy=False)             # tail fan
piece('birdbody', bird_body)

def wing_card(name, mat, w, d, tip_side, extra_lift=0.0):
    """A double-sided flat card w across (X) and d deep (Z), centred; U runs hinge to tip."""
    kit.reset()
    bm = bmesh.new()
    pts = [(-w / 2, 0, -d / 2), (w / 2, 0, -d / 2), (w / 2, 0, d / 2), (-w / 2, 0, d / 2)]
    for flip, oy in ((False, 0.0), (True, 0.01)):
        vs = [bm.verts.new(rb(x, y + oy, z)) for x, y, z in pts]
        bm.faces.new(list(reversed(vs)) if not flip else vs)
    kit._obj(bm, mat)
    def uv(p, n, w=w, d=d, tip_side=tip_side):
        x, y, z = p
        u = (w / 2 + x) / w if tip_side > 0 else (w / 2 - x) / w
        return (u, (z + d / 2) / d)
    kit.export(name, OUT, roof_uv={mat: uv})

wing_card('birdwingl', 'birdwing', 0.9, 0.5, -1)
wing_card('birdwingr', 'birdwing', 0.9, 0.5, 1)
wing_card('flywingl', 'butterfly', 0.42, 0.36, -1)
wing_card('flywingr', 'butterfly', 0.42, 0.36, 1)

def rig_preview(kind, neck, neck_len, head_lift, ear, hips, tail, wing=None):
    hx, hy, hz = neck[0], neck[1] + head_lift, neck[2] - neck_len
    parts = [(kind + 'body', (0, 0, 0)), (kind + 'neck', neck), (kind + 'head', (hx, hy, hz)), (kind + 'tail', tail)]
    if ear:
        parts += [(kind + 'earl', (hx + ear[0], hy + ear[1], hz + ear[2])), (kind + 'earr', (hx - ear[0], hy + ear[1], hz + ear[2]))]
    parts += [(kind + 'leg', h) for h in hips]
    if wing:
        parts += [(kind + 'wingl', wing), (kind + 'wingr', (-wing[0], wing[1], wing[2]))]
    preview(kind + 'all', parts)

rig_preview('sheep', (0, 3, -1.9), 1.3, 0.9, (-0.5, 0.35, -0.3), [(-0.9, 2, -1.3), (0.9, 2, -1.3), (-0.9, 2, 1.3), (0.9, 2, 1.3)], (0, 3.1, 2.25))
rig_preview('goat', (0, 3.6, -1.95), 1.6, 1.0, (-0.45, 0.3, -0.15), [(-0.7, 2.2, -1.3), (0.7, 2.2, -1.3), (-0.7, 2.2, 1.3), (0.7, 2.2, 1.3)], (0, 3.85, 1.85))
rig_preview('duck', (0, 1.1, -0.7), 0.55, 0.5, None, [(-0.3, 0.45, 0.2), (0.3, 0.45, 0.2)], (0, 1.05, 0.95), wing=(-0.6, 1.15, -0.3))
