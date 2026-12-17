"""
Team-base dressing (object overhaul, phase 4): run `blender -b --python art/props/basedress.py -- pole|fence|banner|bunting`.

pole:  a banner pole as bases.ts banner() places it (foot at the origin, arm along +X, 22 high):
       a dark timber pole with iron bands on a stone foot, a brass ball finial, a forged iron arm
       with a scroll brace, and an iron lantern cage round the kit's glowing lantern glass. The
       banner cloth (it swings) and the lantern glass (it lights at dusk) stay the kit's.
fence: one painted fence section (origin at the middle of the lower board): a team-coloured
       board ("teamtrim": the cream trim tinted in game) under a cream one, worn edges and paint
       chipped to bare wood, a diagonal brace behind, chamfered posts with iron cap plates,
       pyramid caps and knobs, running down into the ground.
banner: the cloth on each pole (map objects plan 2.01), welded to bases.ts's swinging cloth
       part: soft folds, a swallowtail with a gold fringe, cream borders, iron rings over the
       arm, and the rooster crest on both faces ("teamcloth" tinted in game).
bunting: one 18.7-long run between two pole tops (2.02): a rope sagging 3, nine pennants in
       team colour and cream with their hems folded over it, each curling a little.

Why: these ring every team's home, so they set the team colour around the objective; chunky
forged iron and painted timber read as hand-made farm craft rather than plastic sticks.
"""
import sys, os, math, random
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bmesh
import kit
from kit import box, cylinder, plank, prism, deform, ring
from shapes import last, sphere, lathe, sheet

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
which = argv[0] if argv else 'pole'
kit.reset()
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'out')

if which == 'pole':
    H = 22
    box((1.6, 0.9, 1.6), (0, 0.15, 0), 'fieldstone', bevel=0.2)
    cylinder(0.42, H, (0, H / 2, 0), 'timber_dark', verts=10, bevel=0.05)
    for y in (1.0, 6.0, 12.0, H - 2.2):
        cylinder(0.5, 0.35, (0, y, 0), 'iron', verts=12, bevel=0.05)
    bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=14, v_segments=8, radius=0.7)
    kit._obj(bm, 'brass').location = kit.rb(0, H + 0.45, 0)
    cylinder(0.55, 0.3, (0, H - 0.1, 0), 'brass', verts=12, bevel=0.05)
    # The arm: a square iron bar out to +X with a curled tip and a diagonal brace under it.
    ay = H - 1.2
    box((4.4, 0.32, 0.32), (2.3, ay, 0), 'iron', bevel=0.06)
    plank((0.3, ay - 2.4, 0), (3.0, ay - 0.1, 0), 0.24, 0.24, 'iron', up=(0, 0, 1), bevel=0.05)
    for k in range(8):  # scroll at the tip
        a = k / 8 * math.pi * 1.5
        box((0.22, 0.22, 0.22), (4.5 + 0.35 * math.sin(a), ay - 0.35 + 0.35 * math.cos(a), 0), 'iron', bevel=0.04)
    # The lantern cage round the kit's lamp (1 x 1.4 x 1 at x 0.84, y 7).
    lx, ly = 0.84, 7.0
    for sx in (-1, 1):
        for sz in (-1, 1):
            box((0.12, 1.5, 0.12), (lx + sx * 0.56, ly, sz * 0.56), 'iron', bevel=0.02)
    box((1.35, 0.15, 1.35), (lx, ly - 0.78, 0), 'iron', bevel=0.04)
    prism([(-0.75, 0), (0.75, 0), (0.18, 0.55), (-0.18, 0.55)], -0.75, 0.75, 'iron', bevel=0.03)
    import bpy
    cap = bpy.context.scene.objects[-1]
    deform([cap], lambda x, y, z: (x + lx, y + ly + 0.75, z))
    cylinder(0.14, 0.4, (lx, ly + 1.5, 0), 'iron', verts=8)
    box((0.9, 0.18, 0.18), (0.42, ly + 1.65, 0), 'iron', bevel=0.04)
    kit.export('basepole', OUT)
elif which == 'fence':
    random.seed(23)
    # Painted boards (team colour under cream), each with chipped paint showing bare wood.
    for y, mat in ((0, 'teamtrim'), (1.6, 'trim_white')):
        box((9, 1.2, 0.4), (0, y, 0), mat, bevel=0.08, segs=6)
        o = last()
        def chip(x, yy, z, y0=y):
            # A ragged, slightly worn top and bottom edge, the ends a touch rounded off.
            k = 0.05 * math.sin(x * 3.1 + y0) + 0.035 * math.sin(x * 7.3 + 2 * y0)
            if yy > y0 + 0.5: yy -= abs(k)
            if yy < y0 - 0.5: yy += abs(k) * 0.6
            return (x, yy, z * (1 - 0.04 * abs(math.sin(x * 1.7))))
        deform([o], chip)
        for k in range(5):
            # Ragged flakes of bare, weathered wood where the paint has chipped off an edge.
            w, h = random.uniform(0.18, 0.45), random.uniform(0.08, 0.2)
            x = random.uniform(-3.7, 3.7)
            yy = y + random.choice((-1, 1)) * (0.6 - h * 0.6)
            side = random.choice((-1, 1))
            pts = []
            for j in range(9):
                a = j / 9 * 2 * math.pi
                r = random.uniform(0.6, 1.0)
                pts.append((x + math.cos(a) * w * r, yy + math.sin(a) * h * r))
            prism(pts, side * 0.2, side * 0.212, 'timber_dark', bevel=0)
        # Nail heads where each board meets a post.
        for e in (-1, 1):
            for dy in (-0.3, 0.3):
                cylinder(0.08, 0.06, (e * 4.15, y + dy, -0.21), 'iron', axis='Z', verts=8)
    # A diagonal brace behind the boards, post to post.
    plank((-3.95, -0.45, 0.31), (3.95, 2.05, 0.31), 0.5, 0.2, 'boards_raw', up=(0, 0, 1), bevel=0.04)
    for e in (-1, 1):
        # Chamfered posts running into the ground, an iron cap plate and a pyramid cap with a knob.
        box((0.6, 6.6, 0.5), (e * 4.2, -0.7, 0.45), 'timber_dark', bevel=0.1)
        box((0.74, 0.12, 0.64), (e * 4.2, 2.66, 0.45), 'iron', bevel=0.03)
        lathe([(0.54, 0.0), (0.0, 0.42)], 'timber_dark', verts=4, at=(e * 4.2, 2.72, 0.45))
        o = last()
        c45 = math.sqrt(0.5)  # the four-sided lathe is a diamond: turn it square to the post
        deform([o], lambda x, y, z, cx=e * 4.2: (cx + ((x - cx) - (z - 0.45)) * c45, y, 0.45 + ((x - cx) + (z - 0.45)) * c45))
        sphere(0.13, (e * 4.2, 3.2, 0.45), 'iron', segs=8, rings=6)
        for y in (0, 1.6):
            cylinder(0.12, 0.12, (e * 3.9, y, -0.22), 'iron', axis='Z', verts=8)
    kit.export('basefence', OUT)
elif which == 'banner':
    # The swinging cloth on each base pole, in the frame of bases.ts's cloth part (3.6 x 9,
    # centred on the origin, the pole's arm along X at y 4.4). Welded to that part in game.
    random.seed(29)
    W, TOPY, LOW, NOTCH = 3.6, 4.15, -4.6, 1.5
    def fold(x, y):
        depth = min(1.0, (TOPY - y) / 5.0)
        # Flat where the crest is sewn on, so it lies on the cloth.
        mid = min(1.0, max(0.0, (math.hypot(x, y + 0.2) - 1.25) / 0.6)) ** 2
        return -0.11 * math.sin(x * 2 * math.pi / 1.2 + 0.6) * (0.35 + 0.65 * mid) * (0.35 + 0.65 * depth)
    def hem(x):
        return LOW + NOTCH * (1 - 2 * abs(x) / W)
    def cloth(x0, x1, ya, yb, mat, off, nu=24, nv=30, thick=0.1):
        def f(u, v):
            x = x0 + (x1 - x0) * u
            top = ya(x) if callable(ya) else ya
            bot = yb(x) if callable(yb) else yb
            y = top + (bot - top) * v
            return (x, y, fold(x, y) - thick / 2 + off)
        return sheet(f, nu, nv, thick, mat)
    cloth(-W / 2, W / 2, TOPY, hem, 'teamcloth', 0.0, nu=32, nv=36)
    # Cream borders down both sides and a band under the top, on both faces.
    for off in (-0.035, 0.035):
        for e in (-1, 1):
            xa, xb = sorted((e * (W / 2 - 0.25), e * (W / 2 - 0.5)))
            cloth(xa, xb, TOPY - 0.9, lambda x: hem(x) + 0.7, 'canvas', off, nu=2, nv=30)
        cloth(-W / 2 + 0.25, W / 2 - 0.25, TOPY - 0.65, TOPY - 0.9, 'canvas', off, nu=20, nv=1)
    # A sewn sleeve along the top and iron rings over the arm.
    cylinder(0.24, W, (0, 4.4, 0), 'teamcloth', axis='X', verts=14)
    for x in (-1.5, -0.5, 0.5, 1.5):
        ring(0.26, 0.36, -0.05, 0.05, 'iron', verts=14)
        o = last()
        deform([o], lambda xx, y, z, x=x: (x + y, 4.4 + xx, z))
    # The crest on both faces: cream disc, brass ring, team centre, rooster's head.
    cy = -0.2
    head = [(-0.55, -0.6), (-0.6, -0.1), (-0.45, 0.3), (-0.1, 0.5), (0.3, 0.42), (0.5, 0.15), (0.85, 0.05), (0.5, -0.08), (0.45, -0.35), (0.2, -0.45), (0.15, -0.85), (-0.15, -0.85), (-0.2, -0.6)]
    comb = [(-0.35, 0.38), (-0.4, 0.68), (-0.22, 0.6), (-0.12, 0.85), (0.02, 0.62), (0.15, 0.8), (0.22, 0.5), (0.3, 0.42)]
    S = 0.62
    for side in (-1, 1):
        base = fold(0, cy) + side * 0.05
        def at(d):
            return base + side * d
        cylinder(1.15, 0.04, (0, cy, at(0.02)), 'canvas', axis='Z', verts=40, bevel=0)
        ring(0.86, 1.0, 0, 0.06, 'brass', verts=40)
        o = last()
        deform([o], lambda x, y, z, z0=at(0.04): (x, cy + z, z0 + side * y))
        cylinder(0.86, 0.03, (0, cy, at(0.05)), 'teamcloth', axis='Z', verts=40, bevel=0)
        m = -side  # mirrored on the back, so the bird faces the arm's tip from both sides
        prism([(m * -x * S, y * S + cy) for x, y in head][::(1 if m > 0 else -1)], 0, 0.05, 'canvas', bevel=0.01)
        o = last()
        deform([o], lambda x, y, z, z0=at(0.07): (x, y, z0 + side * z))
        prism([(m * -x * S, y * S + cy) for x, y in comb][::(1 if m > 0 else -1)], 0, 0.05, 'brass', bevel=0.005)
        o = last()
        deform([o], lambda x, y, z, z0=at(0.08): (x, y, z0 + side * z))
    # Gold fringe along the swallowtail hem.
    n = 30
    for i in range(n):
        x = -W / 2 + 0.05 + (W - 0.1) * i / (n - 1)
        y = hem(x)
        box((0.06, 0.45, 0.06), (x, y - 0.2, fold(x, y)), 'brass', rot=(0, 0, random.uniform(-0.15, 0.15)), bevel=0)
    kit.export('basebanner', OUT)
elif which == 'bunting':
    # One run of bunting between two pole tops 18.7 apart (bases.ts: poles 32 degrees apart on a
    # radius of 34), origin at the first pole's top, along +X, dipping 3 in the middle.
    random.seed(31)
    L, SAG = 18.7, 3.0
    def rope_y(x):
        return -SAG * math.sin(math.pi * x / L)
    N = 30
    for k in range(N):
        x0, x1 = L * k / N, L * (k + 1) / N
        plank((x0, rope_y(x0), 0), (x1, rope_y(x1), 0), 0.1, 0.1, 'rope', up=(0, 0, 1), bevel=0)
    # A knot and a short wrap at each pole end.
    for x in (0.15, L - 0.15):
        sphere(0.13, (x, rope_y(x), 0), 'rope', segs=8, rings=6)
    n = 9
    for i in range(n):
        x = L * (i + 0.5) / n
        y = rope_y(x)
        slope = math.atan2(rope_y(x + 0.1) - rope_y(x - 0.1), 0.2)
        mat = 'teamcloth' if i % 2 == 0 else 'canvas'
        w, h = 1.25, 1.55
        twist = random.uniform(-0.25, 0.25)
        bend = random.uniform(0.08, 0.18)
        def f(u, v, x=x, y=y, slope=slope, twist=twist, bend=bend):
            # A triangle: full width at the top (v = 0), narrowing to a point (v = 1).
            half = w / 2 * (1 - v)
            lx = (u * 2 - 1) * half
            ly = -0.08 - v * h
            # Lie along the rope's slope, sway out a little and curl near the tip.
            px = x + lx * math.cos(slope) - ly * math.sin(slope) * 0.3
            py = y + lx * math.sin(slope) + ly
            pz = math.sin(v * math.pi * 0.9) * bend + twist * v * 0.6 + 0.08 * math.sin(lx * 4)
            return (px, py, pz - 0.025)
        sheet(f, 6, 8, 0.05, mat)
        # The hem folded over the rope.
        plank((x - w / 2 * math.cos(slope), y - w / 2 * math.sin(slope), 0), (x + w / 2 * math.cos(slope), y + w / 2 * math.sin(slope), 0), 0.22, 0.16, mat, up=(0, 0, 1), bevel=0.03)
    kit.export('bunting', OUT)
else:
    pass
