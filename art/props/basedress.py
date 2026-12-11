"""
Team-base dressing (object overhaul, phase 4): run `blender -b --python art/props/basedress.py -- pole|fence`.

pole:  a banner pole as bases.ts banner() places it (foot at the origin, arm along +X, 22 high):
       a dark timber pole with iron bands on a stone foot, a brass ball finial, a forged iron arm
       with a scroll brace, and an iron lantern cage round the kit's glowing lantern glass. The
       banner cloth (it swings) and the lantern glass (it lights at dusk) stay the kit's.
fence: one painted fence section (origin at the middle of the lower board): a team-coloured
       board ("teamtrim": the cream trim tinted in game) under a cream one, on two posts with caps that run down
       into the ground.

Why: these ring every team's home, so they set the team colour around the objective; chunky
forged iron and painted timber read as hand-made farm craft rather than plastic sticks.
"""
import sys, os, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bmesh
import kit
from kit import box, cylinder, plank, prism, deform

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
else:
    box((9, 1.2, 0.4), (0, 0, 0), 'teamtrim', bevel=0.08)
    box((9, 1.2, 0.4), (0, 1.6, 0), 'trim_white', bevel=0.08)
    for e in (-1, 1):
        box((0.6, 6.6, 0.5), (e * 4.2, -0.7, 0.45), 'timber_dark', bevel=0.1)
        prism([(-0.4, 0), (0.4, 0), (0, 0.4)], 0.15, 0.75, 'timber_dark', bevel=0.03)
        import bpy
        cp = bpy.context.scene.objects[-1]
        deform([cp], lambda x, y, z, e=e: (x + e * 4.2, y + 2.6, z))
        for y in (0, 1.6):
            cylinder(0.12, 0.12, (e * 3.9, y, -0.22), 'iron', axis='Z', verts=8)
    kit.export('basefence', OUT)
