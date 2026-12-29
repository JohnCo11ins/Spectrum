"""
Chopper Hill (launch audit, missing art): blender -b --python art/props/hilltop.py -- [names]

  chopper        the rescue helicopter, nose to -Z, skids standing at y 0 (client/modes/rotters.ts)
  chopperrotor   its four blades, centred on the hub at (0, 8.6, 0), turning about Y
  choppertail    its tail blades, centred on (0.45, 7.4, 20), turning about X
  lookout        the watchtower (server/game/hilltop.ts, tower()): legs, braces, planked deck,
                 rails, tin roof, searchlight, ladder up the back (+Z)
  generator      the diesel set on its skid, panel to -Z, with fuel cans and an exhaust
  helipad        the landing pad, radius 20, top at y 0.4 (server/game/horde.ts, buildPad())
  floodpole      a floodlight pole, 18 tall, its big lamp to -Z and the small one to +Z

Tinted in the game: `body` (the chopper white, the generator olive), `hub` (red), `paint` (yellow).
"""
import sys, os, math, random
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy, bmesh
from mathutils import Vector, Matrix
import kit
from kit import box, cylinder, plank, prism, ring, deform, rb
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'out')


def smooth(o):
    for p in o.data.polygons: p.use_smooth = True
    return o


def lathe(profile, mat, verts=20, at=(0, 0, 0), axis='Y'):
    """A (radius, height) profile turned round an axis through `at`."""
    put = {'Y': lambda a, h, b: (a, h, b), 'Z': lambda a, h, b: (a, b, h), 'X': lambda a, h, b: (h, a, b)}[axis]
    bm = bmesh.new(); rows = []
    for r, h in profile:
        row = []
        for i in range(verts):
            t = 2 * math.pi * i / verts; p = put(r * math.cos(t), h, r * math.sin(t))
            row.append(bm.verts.new(rb(at[0] + p[0], at[1] + p[1], at[2] + p[2])))
        rows.append(row)
    for a, b in zip(rows, rows[1:]):
        for i in range(verts): bm.faces.new([a[i], a[(i + 1) % verts], b[(i + 1) % verts], b[i]])
    bm.faces.new(rows[0]); bm.faces.new(rows[-1])
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4); bmesh.ops.dissolve_degenerate(bm, edges=bm.edges, dist=1e-4)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return smooth(kit._obj(bm, mat))


def pipe(points, r, mat, verts=8, caps=True):
    """A round tube through `points` (Roblox coordinates)."""
    P = [rb(*p) for p in points]; bm = bmesh.new(); rows = []; up = None
    for i, p in enumerate(P):
        d = ((P[i] - P[i - 1]).normalized() if i else Vector()) + ((P[i + 1] - P[i]).normalized() if i < len(P) - 1 else Vector()); d.normalize()
        if up is None: up = d.orthogonal().normalized()
        up = (up - d * up.dot(d)).normalized(); s = d.cross(up)
        rows.append([bm.verts.new(p + (up * math.cos(2 * math.pi * k / verts) + s * math.sin(2 * math.pi * k / verts)) * r) for k in range(verts)])
    for a, b in zip(rows, rows[1:]):
        for k in range(verts): bm.faces.new([a[k], a[(k + 1) % verts], b[(k + 1) % verts], b[k]])
    if caps: bm.faces.new(rows[0]); bm.faces.new(rows[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return smooth(kit._obj(bm, mat))


def bolt(x, y, z, r=0.09, axis='Y', mat='iron'):
    return cylinder(r, 0.1, (x, y, z), mat, axis=axis, verts=6, bevel=0)


def loft(sections, mat, n=28, pick=None):
    """
    A hull through sections (z, middle y, half width, up, down, squareness). `pick(k, i)` names the
    material of face i (0 at +X, a quarter of n at the top) between sections k and k + 1; a face called glass is sunk a little into a frame of the hull.
    """
    bm = bmesh.new(); rows = []
    for z, cy, w, u, d, e in sections:
        row = []
        for i in range(n):
            t = 2 * math.pi * (i + 0.5) / n; c, s = math.cos(t), math.sin(t)
            row.append(bm.verts.new(rb(w * math.copysign(abs(c) ** (2 / e), c), cy + (u if s > 0 else d) * math.copysign(abs(s) ** (2 / e), s), z)))
        rows.append(row)
    names = {}
    for k, (a, b) in enumerate(zip(rows, rows[1:])):
        for i in range(n):
            f = bm.faces.new([a[i], a[(i + 1) % n], b[(i + 1) % n], b[i]]); c = f.calc_center_median()
            names[f] = pick(k, i) if pick else mat
    names[bm.faces.new(rows[0])] = mat; names[bm.faces.new(rows[-1])] = mat
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    used = sorted(set(names.values())); slot = {m: i for i, m in enumerate(used)}
    for f, m in names.items(): f.material_index = slot[m]
    if 'glass' in slot:
        g = slot['glass']; todo = {f for f in bm.faces if f.material_index == g}
        while todo:  # one pane at a time: connected faces of about the same facing side
            f = todo.pop(); pane = [f]
            for q in pane:
                for e in q.edges:
                    for r in e.link_faces:
                        if r in todo: todo.discard(r); pane.append(r)
            res = bmesh.ops.inset_region(bm, faces=pane, thickness=0.16, depth=-0.07, use_even_offset=True)
            for r in res['faces']: r.material_index = slot[mat]
    out = []
    for m, i in slot.items():
        part = bm.copy(); bmesh.ops.delete(part, geom=[f for f in part.faces if f.material_index != i], context='FACES')
        out.append(smooth(kit._obj(part, m)))
    bm.free()
    return out


def chopper():
    def pick(k, i):
        up = i if i <= 13 else -1  # over the waist: 0 right side ... 6 the very top ... 12 left side
        if 1 <= k <= 4 and 0 <= up <= 12 and up != 6: return 'glass'      # windscreen, split down the middle
        if k in (6, 7) and up in (0, 1, 2, 3, 9, 10, 11, 12): return 'glass'  # the pilots' side windows
        if k == 11 and up in (0, 1, 2, 10, 11, 12): return 'glass'
        if 16 <= i <= 24 and k < 15 or k == 17: return 'hub'
        return 'body'
    loft([
        (-10.1, 3.75, 0.5, 0.35, 0.4, 2), (-9.8, 3.8, 1.35, 0.85, 0.95, 2.1), (-9.1, 3.95, 2.1, 1.5, 1.5, 2.3), (-8.2, 4.2, 2.65, 2.2, 1.95, 2.5),
        (-7.1, 4.4, 2.95, 2.8, 2.25, 2.7), (-6.0, 4.5, 3.12, 3.05, 2.4, 2.9), (-5.0, 4.5, 3.2, 3.15, 2.45, 3.1), (-3.6, 4.5, 3.24, 3.2, 2.5, 3.2), (-2.4, 4.5, 3.25, 3.2, 2.5, 3.2),
        (0.2, 4.5, 3.25, 3.2, 2.5, 3.2), (2.6, 4.5, 3.24, 3.2, 2.5, 3.2), (4.6, 4.6, 3.05, 3.08, 2.37, 3.0), (4.9, 4.6, 3.0, 3.05, 2.35, 2.9), (6.3, 4.95, 2.4, 2.6, 2.1, 2.6), (7.7, 5.4, 1.65, 1.95, 1.55, 2.3),
        (9.0, 5.7, 1.15, 1.35, 1.1, 2.1), (10.6, 5.85, 0.92, 1.0, 0.85, 2), (12.2, 5.95, 0.84, 0.9, 0.78, 2), (13.8, 6.05, 0.76, 0.82, 0.7, 2), (16.5, 6.2, 0.64, 0.7, 0.6, 2), (19.2, 6.4, 0.52, 0.58, 0.5, 2), (20.5, 6.5, 0.3, 0.35, 0.3, 2),
    ], 'body', pick=pick)
    # Engine cowl, its intakes and exhausts, and the mast.
    loft([(-3.6, 7.6, 0.7, 0.35, 0.3, 2.4), (-3.0, 7.6, 1.3, 0.75, 0.4, 2.8), (-1.6, 7.6, 1.65, 1.1, 0.5, 3), (1.5, 7.6, 1.7, 1.15, 0.6, 3), (4.2, 7.4, 1.5, 0.95, 0.8, 2.8), (6.4, 6.9, 0.9, 0.6, 0.7, 2.4), (7.6, 6.6, 0.4, 0.3, 0.4, 2)], 'hub', n=20)
    for s in (-1, 1):
        lathe([(0.52, 0), (0.6, -0.5), (0.46, -0.55), (0.4, -0.1)], 'iron', 14, (s * 1.15, 7.95, -2.7), 'Z')
        pipe([(s * 1.2, 7.9, 3.4), (s * 1.75, 8.1, 4.2), (s * 2.0, 8.2, 5.2)], 0.36, 'galv', 12)
        lathe([(0.27, 0), (0.27, 0.06)], 'rubber', 12, (s * 2.02, 8.21, 5.2), 'Z')
        for k in range(4): box((0.06, 0.12, 1.1), (s * 1.72, 7.5 + k * 0.24, 0.6), 'iron', bevel=0)
        # The sliding door: its seams, rail, handle and the rescue egg.
        for z in (-2.1, 2.35): box((0.07, 3.9, 0.07), (s * 3.25, 4.75, z), 'iron', bevel=0)
        for y in (2.85, 6.65): box((0.07, 0.07, 4.5), (s * 3.24, y, 0.12), 'iron', bevel=0)
        box((0.16, 0.14, 6.4), (s * 3.2, 6.95, 1.2), 'galv', bevel=0.03)
        box((0.16, 0.16, 0.6), (s * 3.33, 4.5, -1.6), 'iron', bevel=0.04)
        egg = [(1.02 * math.sin(t) * (1 - 0.16 * math.cos(t)), 1.3 * math.cos(t)) for t in [2 * math.pi * i / 28 for i in range(28)]]
        o = prism(egg, -0.05, 0.05, 'paint', bevel=0.02); o.matrix_world = Matrix.Translation(rb(s * 3.28, 4.95, 0.2)) @ Matrix.Rotation(math.pi / 2, 4, 'Z')
        # A hen's footprint on it: three toes, a heel and a spur.
        for turn, l in ((0, 0.95), (0.75, 0.8), (-0.75, 0.8), (math.pi, 0.42)):
            box((0.09, l, 0.2), (s * 3.33, 4.7 + math.cos(turn) * l / 2, 0.2 + math.sin(turn) * l / 2), 'hub', rot=(turn, 0, 0), bevel=0.03)
        # Skids: a rail curling up at the front, and two bowed cross tubes.
        pipe([(s * 3.7, 1.05, -8.1), (s * 3.7, 0.6, -7.6), (s * 3.7, 0.28, -6.8), (s * 3.7, 0.2, -5.8), (s * 3.7, 0.2, 6)], 0.2, 'iron', 10)
        box((0.5, 0.1, 5), (s * 3.7, 0.44, -1), 'plate', bevel=0.02)
        for z in (-3.6, 3): pipe([(s * 3.7, 0.25, z), (s * 3.5, 1.1, z), (s * 2.9, 1.85, z), (s * 1.6, 2.25, z), (0, 2.3, z)], 0.17, 'iron', 10)
        # Tailplane, with a little end plate.
        prism([(s * 0.5, 6.2), (s * 4.1, 6.35), (s * 4.1, 6.5), (s * 0.5, 6.55)], 15.2, 17.0, 'body', bevel=0.05)
        prism([(s * 4.05, 5.5), (s * 4.25, 5.5), (s * 4.25, 7.5), (s * 4.05, 7.5)], 15.1, 17.4, 'hub', bevel=0.05)
    pipe([(0, 8.2, 0), (0, 8.75, 0)], 0.42, 'galv', 14)
    # The fin, swept back, and the skid that guards the tail rotor.
    def fin(pts, w, mat):
        o = prism(pts, -w, w, mat, bevel=0.06); o.matrix_world = Matrix.Rotation(-math.pi / 2, 4, 'Z'); return o
    fin([(17.4, 6.7), (20.6, 6.6), (22.0, 10.6), (20.3, 10.6)], 0.17, 'hub')
    fin([(18.6, 6.2), (20.4, 6.2), (20.9, 3.9), (19.9, 3.9)], 0.13, 'hub')
    pipe([(0, 4.1, 20.0), (0, 3.6, 20.9), (0, 3.55, 21.8)], 0.09, 'iron')
    lathe([(0.3, 0), (0.3, 0.42)], 'galv', 12, (0.05, 7.4, 20), 'X')
    # Landing lamp housing, pitot, wipers, aerial.
    lathe([(0.95, 1.35), (0.95, 1.95), (0.6, 2.2)], 'iron', 16, (0, 0, -5)); pipe([(0.9, 3.4, -9.3), (0.9, 3.3, -11)], 0.05, 'galv', 6)
    pipe([(0, 8.5, 5), (0, 9.5, 5.6)], 0.04, 'iron', 6)


def chopperrotor():
    lathe([(0.55, -0.35), (0.75, -0.1), (0.75, 0.15), (0.4, 0.4), (0.15, 0.5)], 'galv', 16)
    for k in range(4):
        a = k * math.pi / 2
        n = len(bpy.context.scene.objects)
        box((0.5, 0.3, 2.2), (0, 0.05, -1.7), 'iron', bevel=0.06)
        prism([(-0.62, 0.0), (-0.4, 0.13), (0.1, 0.1), (0.62, 0.0), (0.1, -0.06), (-0.4, -0.09)], -16.0, -2.4, 'iron', bevel=0.0, zcuts=6)
        prism([(-0.63, 0.0), (-0.4, 0.14), (0.1, 0.11), (0.63, 0.0), (0.1, -0.07), (-0.4, -0.1)], -17.0, -15.9, 'paint', bevel=0.0)
        for o in list(bpy.context.scene.objects)[n:]:
            c, s = math.cos(a), math.sin(a)
            deform([o], lambda x, y, z: (x * c - z * s, y - 0.0022 * z * z * 0.6, x * s + z * c))


def choppertail():
    lathe([(0.28, -0.22), (0.28, 0.15), (0.12, 0.28)], 'galv', 12, axis='X')
    for k in range(4):
        n = len(bpy.context.scene.objects); a = k * math.pi / 2
        box((0.12, 1.75, 0.5), (0, 1.15, 0), 'iron', bevel=0.03); box((0.13, 0.5, 0.52), (0, 2.25, 0), 'paint', bevel=0.03)
        c, s = math.cos(a), math.sin(a)
        deform(list(bpy.context.scene.objects)[n:], lambda x, y, z: (x + z * 0.15, y * c - z * s, y * s + z * c))


def lookout():
    H = 20; random.seed(7)
    for x in (-4, 4):
        for z in (-4, 4):
            box((1, H + 8, 1), (x, (H + 8) / 2, z), 'timber_dark', bevel=0.12); box((2, 0.9, 2), (x, 0.25, z), 'concrete', bevel=0.15)
            box((1.12, 0.9, 1.12), (x, 1.2, z), 'iron', bevel=0.04)
    for y in (5, 14.5):
        for k in range(4):
            n = len(bpy.context.scene.objects)
            plank((-4, y - 4.4, 4.62), (4, y + 4.4, 4.62), 0.55, 0.25, 'boards_raw'); plank((4, y - 4.4, 4.88), (-4, y + 4.4, 4.88), 0.55, 0.25, 'boards_raw')
            for sx in (-1, 1):
                for sy in (-1, 1): bolt(sx * 3.9, y + sy * 4.3, 5.06, 0.13, 'Z')
            bolt(0, y, 5.06, 0.13, 'Z')
            a = k * math.pi / 2; c, s = math.cos(a), math.sin(a)
            deform(list(bpy.context.scene.objects)[n:], lambda x, yy, z: (x * c + z * s, yy, -x * s + z * c))
    for k in range(4):  # girts tying the legs together
        a = k * math.pi / 2; c, s = math.cos(a), math.sin(a); n = len(bpy.context.scene.objects)
        box((9.6, 0.7, 0.4), (0, 9.75, 4.7), 'timber_dark', bevel=0.08); box((10.6, 0.9, 0.5), (0, H - 0.85, 4.75), 'timber_dark', bevel=0.08)
        deform(list(bpy.context.scene.objects)[n:], lambda x, yy, z: (x * c + z * s, yy, -x * s + z * c))
    for x in (-2, 0, 2): box((0.45, 0.8, 9.6), (x, H - 0.8, 0), 'timber_dark', bevel=0.06)
    for i in range(10):
        box((0.96, 0.4, 10.4 + random.uniform(-0.25, 0.25)), (-4.5 + i, H + 0.2 + random.uniform(-0.03, 0.03), 0), 'boards_raw', rot=(0, random.uniform(-0.006, 0.006), 0), bevel=0.06)
    # Rails and boarded sides up to the lower rail; open at the back for the ladder.
    for k, spans in ((0, [(-4.6, 4.6)]), (1, [(-4.6, 4.6)]), (2, [(-4.6, -1.5), (1.5, 4.6)]), (3, [(-4.6, 4.6)])):
        a = k * math.pi / 2; c, s = math.cos(a), math.sin(a); n = len(bpy.context.scene.objects)
        for x0, x1 in spans:
            box((x1 - x0, 0.3, 0.7), ((x0 + x1) / 2, H + 3.55, -4.3), 'boards_raw', bevel=0.06)
            w = 0.92; m = int((x1 - x0) / w)
            for i in range(m): box((w - 0.08, 2.5 + random.uniform(-0.1, 0.1), 0.2), (x0 + (i + 0.5) * (x1 - x0) / m, H + 1.7, -4.55), 'boards_raw', rot=(0, 0, random.uniform(-0.02, 0.02)), bevel=0.04)
            box((x1 - x0, 0.4, 0.25), ((x0 + x1) / 2, H + 2.4, -4.3), 'timber_dark', bevel=0.05)
        deform(list(bpy.context.scene.objects)[n:], lambda x, yy, z: (x * c + z * s, yy, -x * s + z * c))
    # Tin roof on rafters, sloping to the back.
    n = len(bpy.context.scene.objects)
    for x in (-4, 0, 4): box((0.4, 0.6, 11.6), (x, -0.5, 0.4), 'timber_dark', bevel=0.06)
    for z in (-4.4, 0, 4.4): box((11.6, 0.35, 0.4), (0, -0.08, z + 0.4), 'timber_dark', bevel=0.05)
    for i in range(4):
        w = 3.1; pts = []
        for j in range(17): pts.append((-w / 2 + w * j / 16, 0.12 + 0.1 * math.sin(j * math.pi / 2)))
        o = prism(pts + [(x, y - 0.06) for x, y in reversed(pts)], -5.9 + 0.12 * (i % 2), 6.7 + 0.15 * (i % 2), 'sheet_steel', bevel=0); deform([o], lambda x, y, z: (x - 4.35 + i * 2.9, y + 0.05 * (i % 2) + 0.05, z))
    t = math.radians(6); deform(list(bpy.context.scene.objects)[n:], lambda x, y, z: (x, H + 8.2 + y * math.cos(t) - (z - 0.4) * math.sin(t), 0.4 + (z - 0.4) * math.cos(t) + y * math.sin(t)))
    # The searchlight on its yoke, aimed out and down (the lamp's glass is the game's glowing part).
    n = len(bpy.context.scene.objects)
    lathe([(0.55, 1.5), (0.9, 1.1), (1.05, 0.5), (1.12, -0.55), (1.2, -0.6), (1.2, -0.75), (1.02, -0.75), (0.98, -0.2)], 'iron', 20, axis='Z')
    for k in range(5): box((0.07, 2.0, 0.1), (-0.7 + k * 0.35, 0, -0.72), 'iron', bevel=0)
    t = math.radians(-22); deform(list(bpy.context.scene.objects)[n:], lambda x, y, z: (x, H + 4.4 + y * math.cos(t) - z * math.sin(t), -4.2 + y * math.sin(t) + z * math.cos(t)))
    for s in (-1, 1): box((0.14, 1.1, 0.4), (s * 1.3, H + 4.2, -4.2), 'galv', bevel=0.04); bolt(s * 1.38, H + 4.4, -4.2, 0.2, 'X')
    box((2.8, 0.18, 0.7), (0, H + 3.75, -4.2), 'galv', bevel=0.04)
    # The ladder, two deep, up the back to the gap.
    for x in (-0.95, 0.95): plank((x, 0, 5.6), (x, H + 3.2, 5.6), 0.5, 0.22, 'timber_dark', up=(0, 0, 1))
    for i in range(16): cylinder(0.14, 1.9, (0, 1.1 + i * 1.25, 5.6), 'boards_raw', axis='X', verts=8, bevel=0)
    # Someone's coat of duty: a flag of canvas over the front rail and a coil of rope on a leg.
    ring(0.45, 0.75, -0.12, 0.12, 'burlap', 20); o = list(bpy.context.scene.objects)[-1]; deform([o], lambda x, y, z: (4.62 + y, 7.4 + x, 4 + z))


def generator():
    box((6.4, 0.25, 3.6), (0, 0.62, 0), 'plate', bevel=0.05)
    for z in (-1.6, 1.6): box((6.8, 0.5, 0.35), (0, 0.27, z), 'iron', bevel=0.08)
    # The enclosure, a shade over its own collision box, with rounded corners and a lid.
    box((5.4, 2.7, 3.0), (0, 2.05, 0), 'body', bevel=0.22, segs=3); box((5.6, 0.35, 3.2), (0, 3.55, 0), 'body', bevel=0.15, segs=2)
    for x in (-2.0, 1.2): box((0.12, 0.35, 0.5), (x, 3.45, -1.62), 'iron', bevel=0.03)
    # Radiator louvres at the end, vents along the back, lifting eye, filler cap.
    box((0.12, 2.0, 2.4), (2.72, 2.05, 0), 'iron', bevel=0.04)
    for k in range(8): box((0.16, 0.12, 2.2), (2.8, 1.25 + k * 0.23, 0), 'galv', rot=(0, 0, 0.5), bevel=0.02)
    for s in (-1, 1):
        for k in range(6): box((1.5, 0.1, 0.1), (1.2, 1.2 + k * 0.26, s * 1.52), 'iron', bevel=0.02)
    pipe([(-0.35, 3.7, 0), (-0.35, 4.05, 0), (0, 4.2, 0), (0.35, 4.05, 0), (0.35, 3.7, 0)], 0.09, 'galv')
    lathe([(0.28, 0), (0.28, 0.2), (0.2, 0.25)], 'paint', 12, (-2, 3.7, 0.7))
    # The panel: gauges, a key switch, breakers and a red stop button.
    box((1.9, 1.5, 0.22), (-1.4, 2.4, -1.55), 'iron', bevel=0.05)
    for x in (-1.35, -0.8): lathe([(0.23, 0), (0.23, -0.06), (0.19, -0.07)], 'trim_white', 14, (x, 2.8, -1.66), 'Z'); box((0.03, 0.17, 0.03), (x + 0.03, 2.85, -1.75), 'hub', rot=(0, 0, 0.5), bevel=0)
    for k in range(4): box((0.18, 0.34, 0.1), (-1.95 + k * 0.28, 2.1, -1.7), 'rubber', bevel=0.02)
    lathe([(0.17, 0), (0.17, -0.14)], 'hub', 12, (-0.75, 2.1, -1.66), 'Z')
    box((0.5, 0.5, 0.12), (-1.8, 2.8, -1.68), 'galv', bevel=0.03)
    box((5.42, 0.32, 3.02), (0, 1.0, 0), 'paint', bevel=0.02)
    # Exhaust with a silencer and a rain flap; the smoke comes out at its top.
    pipe([(2.3, 3.6, 1.1), (2.3, 7.4, 1.1)], 0.2, 'iron', 12); lathe([(0.2, 4.3), (0.42, 4.45), (0.42, 5.9), (0.2, 6.05)], 'galv', 14, (2.3, 0, 1.1)); box((0.5, 0.06, 0.5), (2.12, 7.55, 1.1), 'iron', rot=(0, 0, -0.7), bevel=0.01)
    # Two jerry cans, pressed sides, three-bar handles.
    for x, z, yaw in ((3.9, -0.8, 0.2), (4.1, 0.9, -0.15)):
        n = len(bpy.context.scene.objects)
        box((0.8, 1.5, 1.5), (0, 0.75, 0), 'hub', bevel=0.14, segs=2)
        for s in (-1, 1):
            for r in (0.6, -0.6): box((0.05, 0.12, 1.5), (s * 0.41, 0.75, 0), 'hub', rot=(r, 0, 0), bevel=0.01)
        for dx in (-0.22, 0, 0.22): pipe([(dx, 1.45, -0.45), (dx, 1.75, -0.35), (dx, 1.75, 0.2), (dx, 1.45, 0.3)], 0.05, 'hub', 6)
        lathe([(0.17, 0), (0.17, 0.25)], 'galv', 10, (0, 1.45, 0.55))
        c, s = math.cos(yaw), math.sin(yaw); deform(list(bpy.context.scene.objects)[n:], lambda px, y, pz: (px * c + pz * s + x, y, -px * s + pz * c + z))
    pipe([(-2.6, 1.0, 1.2), (-3.1, 0.35, 1.7), (-3.4, 0.12, 2.6), (-3.2, 0.1, 4.2), (-3.9, 0.1, 6), (-4.0, 0.1, 8), (-4.8, 0.1, 10)], 0.11, 'rubber', 8)


def helipad():
    R = 20
    # Eight cast wedges with tar joints, in a steel kerb.
    for k in range(8):
        a0, a1 = k * math.pi / 4 + 0.006, (k + 1) * math.pi / 4 - 0.006; bm = bmesh.new(); rows = []
        for r in (0.1, 5, 10, 15, R - 0.5): rows.append([(r * math.cos(a0 + (a1 - a0) * i / 8), r * math.sin(a0 + (a1 - a0) * i / 8)) for i in range(9)])
        top = [[bm.verts.new(rb(x, 0.4, z)) for x, z in row] for row in rows]
        for a, b in zip(top, top[1:]):
            for i in range(8): bm.faces.new([a[i], a[i + 1], b[i + 1], b[i]])
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        if sum(f.normal.z for f in bm.faces) < 0: bmesh.ops.reverse_faces(bm, faces=bm.faces)
        kit._obj(bm, 'concrete')
    ring(0.05, R - 0.3, 0.2, 0.36, 'rubber', 64)
    ring(R - 0.55, R + 0.1, -1.2, 0.52, 'galv', 64)
    for k in range(32): a = (k + 0.5) * math.pi / 16; bolt((R - 0.22) * math.cos(a), 0.56, (R - 0.22) * math.sin(a), 0.12)
    # Paint: a ring in dashes, a thin inner ring, the H with a bar on each foot.
    def arc(r0, r1, a0, a1, mat, y=0.425, n=6):
        bm = bmesh.new(); v = [[bm.verts.new(rb(r * math.cos(a0 + (a1 - a0) * i / n), y, r * math.sin(a0 + (a1 - a0) * i / n))) for r in (r0, r1)] for i in range(n + 1)]
        for a, b in zip(v, v[1:]): bm.faces.new([a[0], a[1], b[1], b[0]])
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        if bm.faces[:][0].normal.z < 0: bmesh.ops.reverse_faces(bm, faces=bm.faces)
        kit._obj(bm, mat)
    for k in range(16): arc(16.7, 18, k * math.pi / 8 + 0.03, (k + 1) * math.pi / 8 - 0.03, 'paint')
    for k in range(4): arc(10.6, 11, k * math.pi / 2 + 0.1, (k + 1) * math.pi / 2 - 0.1, 'trim_white', n=12)
    for x in (-4, 4): box((1.8, 0.05, 12), (x, 0.42, 0), 'paint', bevel=0)
    box((6.2, 0.05, 1.8), (0, 0.42, 0), 'paint', bevel=0)
    # Lamp cups round the kerb (the red glow is the game's), and tie-down rings.
    for k in range(8):
        a = k * math.pi / 4; x, z = (R + 0.5) * math.cos(a), (R + 0.5) * math.sin(a)
        lathe([(0.85, -0.3), (0.85, 0.3), (0.62, 0.42)], 'iron', 12, (x, 0, z))
        for t in (0, math.pi / 2):
            pipe([(x + 0.55 * math.cos(q) * math.cos(t), 0.42 + 0.62 * math.sin(q), z + 0.55 * math.cos(q) * math.sin(t)) for q in [math.pi * i / 6 for i in range(7)]], 0.05, 'iron', 6)
    for k in range(4):
        a = k * math.pi / 2 + math.pi / 4; x, z = 13.6 * math.cos(a), 13.6 * math.sin(a); box((1, 0.06, 1), (x, 0.43, z), 'plate', bevel=0.01)
        o = ring(0.22, 0.34, -0.05, 0.05, 'iron', 12); deform([o], lambda px, y, pz: (px + x, y + 0.52, pz + z))


def floodpole():
    lathe([(0.42, 0.5), (0.36, 6), (0.28, 17.6)], 'galv', 12); box((2.2, 0.5, 2.2), (0, 0.15, 0), 'concrete', bevel=0.12); box((1.3, 0.15, 1.3), (0, 0.48, 0), 'iron', bevel=0.03)
    for x in (-0.5, 0.5):
        for z in (-0.5, 0.5): bolt(x, 0.6, z, 0.1)
    box((0.7, 1.4, 0.45), (0, 4.6, 0.45), 'iron', bevel=0.06); pipe([(0.2, 3.9, 0.5), (0.25, 0.7, 0.5), (0.5, 0.2, 1.4)], 0.07, 'rubber', 6)
    for k in range(10): cylinder(0.07, 1.1, (0, 5.8 + k * 1.05, 0), 'iron', axis='X' if k % 2 else 'Z', verts=6, bevel=0)
    def head(w, h, d, y, pitch, turn):
        n = len(bpy.context.scene.objects)
        # A shell round the glowing part (w x h x d): back, four lips, fins and a yoke.
        box((w + 0.3, h + 0.3, 0.3), (0, 0, d / 2 + 0.1), 'iron', bevel=0.08)
        for s in (-1, 1): box((0.16, h + 0.34, d + 0.35), (s * (w / 2 + 0.1), 0, 0.02), 'iron', bevel=0.04); box((w + 0.34, 0.16, d + 0.35 + (0.4 if s > 0 else 0)), (0, s * (h / 2 + 0.1), 0.02 - (0.2 if s > 0 else 0)), 'iron', bevel=0.04)
        for k in range(7): box((0.08, h * 0.9, 0.5), (-w * 0.4 + k * w * 0.8 / 6, 0, d / 2 + 0.4), 'galv', bevel=0.01)
        for s in (-1, 1): box((0.1, 0.32, d + 1.0), (s * (w / 2 + 0.25), 0, 0.5), 'galv', bevel=0.02)
        box((w + 0.6, 0.32, 0.12), (0, 0, d / 2 + 1.0), 'galv', bevel=0.02)
        c, s_ = math.cos(pitch), math.sin(pitch)
        deform(list(bpy.context.scene.objects)[n:], lambda x, yy, z: (x * turn, y + yy * c + z * s_, (z * c - yy * s_) * turn))
    head(3, 1.6, 1.2, 18, math.atan2(24, 60), 1); head(2, 1.2, 1, 16.6, math.atan2(16.6, 99), -1)


NAMES = {f.__name__: f for f in (chopper, chopperrotor, choppertail, lookout, generator, helipad, floodpole)}
for n in (sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else NAMES):
    kit.reset(); NAMES[n](); kit.export(n, OUT)
