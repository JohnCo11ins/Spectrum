"""
The crop-duster biplane (object overhaul 5.04): run `blender -b --python art/props/biplane.py`.
Matches buildPlane() in client/modes/royale.ts, around the root (4 x 4 x 20 at the origin):
cowling at z -10.5, cockpit at (0, 2.6, 1), wings 34 x 5 at y -1.6 and 3.4 (z -4), struts at
x +-5, +-12, tailplane 12 wide at (0, 0.6, 9.5), fin at z 9.8, wheels r 1.1 at (+-2.6, -3.4,
-6), propeller at z -12.3. Exports `biplane` and the propeller alone as `biplaneprop` (centred
on its hub, so the game can spin it). "body" and "wing" are tinted yellow in game, "hub" red.

Why: everyone starts a battle royale leaping out of it, so it's the first thing they see up
close. A tapered fuselage with a rounded turtle-deck, a ribbed fabric look on the wings with
rounded tips and red-striped ends, N-shaped struts and cross wires, a cowling with exhaust
stubs, a windscreen and a padded cockpit rim, spatted wheels on V legs, a shaped tail with a
rudder hinge, a hopper and spray bar for the dust, and a carved two-blade propeller.
"""
import sys, os, math, random
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy, bmesh
import kit
from kit import box, cylinder, plank, prism, deform

kit.reset()
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'out')

def last():
    return bpy.context.scene.objects[-1]

def smooth(o):
    for p in o.data.polygons: p.use_smooth = True

# ---- fuselage: a box lofted to a narrow tail, the top rounded into a turtle-deck
f = box((4, 4, 20), (0, 0, 0), 'body', bevel=1.0, segs=4)
def loft(x, y, z):
    t = max(0.0, min(1.0, (z + 2) / 12))           # 0 forward of the cockpit, 1 at the tail
    k = 1 - 0.68 * t
    yc = 0.55 * t                                  # the tail line rises a little
    return (x * k, yc + y * k, z)
deform([f], loft)
smooth(f)
for sx in (-1, 1):
    box((0.08, 0.7, 15), (sx * 1.82, 0.5, -1.0), 'hub', rot=(0, sx * 0.07, 0))   # side stripe
# ---- cowling: a red drum with a lip and exhaust stubs
smooth(cylinder(2.35, 3.0, (0, 0, -10.5), 'hub', axis='Z', verts=28, bevel=0.35))
cylinder(1.9, 0.3, (0, 0, -12.05), 'iron', axis='Z', verts=24, bevel=0.06)
for sx in (-1, 1):
    for k in range(3):
        cylinder(0.16, 0.9, (sx * 2.35, -0.8 + k * 0.6, -9.2), 'iron', axis='X', verts=8)
# ---- cockpit: padded rim, windscreen frame, headrest
smooth(cylinder(1.25, 0.3, (0, 1.95, 1), 'rubber', verts=20, bevel=0.12))
cylinder(1.05, 0.4, (0, 1.95, 1), 'iron', verts=20)
box((2.0, 1.1, 0.08), (0, 2.6, -0.6), 'sheet_steel', rot=(-0.4, 0, 0), bevel=0.03)
smooth(box((1.2, 0.8, 2.6), (0, 2.0, 3.0), 'body', bevel=0.35, segs=2))

# ---- wings: rounded tips, a ribbed fabric surface, red ends
def wing(y):
    pts = []
    half, c = 17, 5.0
    for k in range(9):
        a = math.radians(-90 + k * 22.5)
        pts.append((half - c / 2 + math.cos(a) * c / 2, -4 + math.sin(a) * c / 2))
    for k in range(9):
        a = math.radians(90 + k * 22.5)
        pts.append((-half + c / 2 + math.cos(a) * c / 2, -4 + math.sin(a) * c / 2))
    prism(pts, y - 0.28, y + 0.28, 'wing', bevel=0.12)
    w = last()
    deform([w], lambda px, py, pz: (px, pz, py))
    # Airfoil: thicker toward the leading edge.
    deform([w], lambda px, py, pz, y=y: (px, y + (py - y) * (1.2 - 0.6 * ((pz + 6.5) / 5)), pz))
    for k in range(-15, 16, 2):
        if abs(k) < 2:
            continue
        box((0.12, 0.62, 4.6), (k, y, -4), 'wing', bevel=0.04)          # rib tapes
    for sx in (-1, 1):
        box((1.6, 0.6, 4.8), (sx * 15.0, y, -4), 'hub', bevel=0.1)        # red wingtip bands
wing(-1.6)
wing(3.4)
# Struts: N-shaped pairs at x +-5 and +-12, and cross bracing wires between.
for x in (-12, -5, 5, 12):
    for z in (-5.6, -2.4):
        plank((x, -1.3, z), (x, 3.1, z), 0.22, 0.36, 'timber_dark', up=(0, 0, 1), bevel=0.05)
    plank((x, -1.3, -5.6), (x, 3.1, -2.4), 0.12, 0.2, 'timber_dark', up=(1, 0, 0))
for sx in (-1, 1):
    plank((sx * 5, -1.3, -4), (sx * 12, 3.1, -4), 0.05, 0.05, 'iron', up=(0, 0, 1))
    plank((sx * 5, 3.1, -4), (sx * 12, -1.3, -4), 0.05, 0.05, 'iron', up=(0, 0, 1))
    # Cabane struts from the fuselage to the top wing.
    plank((sx * 1.2, 1.6, -5.0), (sx * 2.0, 3.1, -5.0), 0.18, 0.18, 'iron', up=(0, 0, 1))
    plank((sx * 1.2, 1.6, -3.0), (sx * 2.0, 3.1, -3.0), 0.18, 0.18, 'iron', up=(0, 0, 1))

# ---- tail: a shaped tailplane, a fin with a rudder hinge line and a red rudder
pts = [(-6, 0.2), (-5.4, 1.4), (-1.4, 1.6), (1.4, 1.6), (5.4, 1.4), (6, 0.2), (5.4, -1.2), (1.2, -1.4), (-1.2, -1.4), (-5.4, -1.2)]
prism(pts, -0.22, 0.22, 'wing', bevel=0.08)
tp = last()
deform([tp], lambda px, py, pz: (px, 0.6 + pz, 9.5 + py))
prism([(0, 0), (0, 2.6), (-1.0, 4.6), (-2.2, 4.8), (-2.8, 3.2), (-2.6, 0)], -0.22, 0.22, 'body', bevel=0.08)
fin = last()
deform([fin], lambda px, py, pz: (pz, 0.9 + py, 11.2 + px * 0.8))
prism([(0, 0), (0, 2.6), (-0.6, 4.4), (0.6, 4.4), (1.1, 2.0), (1.0, 0)], -0.2, 0.2, 'hub', bevel=0.08)
rud = last()
deform([rud], lambda px, py, pz: (pz, 0.9 + py, 11.25 + px))
cylinder(0.08, 4.4, (0, 3.1, 11.2), 'iron', verts=6)

# ---- undercarriage: V legs, an axle, spatted wheels; a tail skid
for sx in (-1, 1):
    plank((sx * 1.4, -1.6, -7.5), (sx * 2.6, -3.4, -6), 0.22, 0.22, 'iron', up=(0, 0, 1))
    plank((sx * 1.4, -1.6, -4.5), (sx * 2.6, -3.4, -6), 0.22, 0.22, 'iron', up=(0, 0, 1))
    smooth(cylinder(1.1, 0.8, (sx * 2.6, -3.4, -6), 'rubber', axis='X', verts=20, bevel=0.25))
    cylinder(0.5, 0.95, (sx * 2.6, -3.4, -6), 'sheet_steel', axis='X', verts=16, bevel=0.1)
    sp = box((1.1, 1.3, 2.8), (sx * 2.6, -2.75, -6), 'body', bevel=0.5, segs=3)
    smooth(sp)
plank((-2.6, -3.4, -6), (2.6, -3.4, -6), 0.18, 0.18, 'iron', up=(0, 1, 0))
plank((0, -0.4, 9.6), (0, -1.1, 10.6), 0.15, 0.15, 'iron', up=(1, 0, 0))

# ---- the dust hopper in front of the cockpit and the spray bar under the lower wing
smooth(box((2.0, 0.8, 2.2), (0, 2.1, -2.6), 'sheet_steel', bevel=0.3, segs=2))
cylinder(0.45, 0.25, (0, 2.6, -2.6), 'iron', verts=12)
plank((-14, -2.2, -2.2), (14, -2.2, -2.2), 0.12, 0.12, 'iron', up=(0, 1, 0))
for k in range(-13, 14, 2):
    cylinder(0.08, 0.3, (k, -2.4, -2.2), 'brass', verts=6)

kit.export('biplane', OUT)

# ---- the propeller alone, centred on its hub (spins about Z)
kit.reset()
smooth(cylinder(0.55, 0.9, (0, 0, -0.3), 'hub', axis='Z', verts=16, bevel=0.3))
spin = cylinder(0.55, 0.9, (0, 0, -1.2), 'hub', axis='Z', verts=16)
deform([spin], lambda x, y, z: (x * max(0.08, (z + 1.65) / 0.9), y * max(0.08, (z + 1.65) / 0.9), z))
smooth(spin)
t = 0.35
for sgn in (1, -1):
    pts = [(0.3, -0.35), (5.2, -0.3), (5.5, 0.05), (5.25, 0.38), (0.3, 0.45)]
    prism(pts, -0.1, 0.1, 'timber_dark', bevel=0.05)
    bl = last()
    deform([bl], lambda px, py, pz, sgn=sgn: (sgn * (py * math.cos(t) - pz * math.sin(t)), sgn * px, py * math.sin(t) + pz * math.cos(t)))
    smooth(bl)
kit.export('biplaneprop', OUT)
