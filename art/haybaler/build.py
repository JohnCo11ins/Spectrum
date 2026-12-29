"""
Violet's Haybaler (launch audit, missing art): a hand-held baler. A red pressing chamber with a real
twine-tied bale showing through its windows, a pickup reel of tines on top, a flywheel and belt on the
side, and a flared brass-lipped chute that blasts the hay out.

  blender -b --python art/haybaler/build.py -- [out dir]
     -> haybaler.glb (one mesh, its paint inside, 1 long), haybaler_{color,normal,rough,metal}.png, look.png

Built in the game's own space (barrel to +Z, Y up, +X the holder's left), then baked to one picture.
"""
import bpy, bmesh, math, os, sys, random
import numpy as np
from mathutils import Vector, Matrix
OUT = sys.argv[sys.argv.index('--') + 1] if '--' in sys.argv else os.path.join(os.path.dirname(os.path.abspath(__file__)), 'work')
os.makedirs(OUT, exist_ok=True); random.seed(5)
bpy.ops.wm.read_factory_settings(use_empty=True); sc = bpy.context.scene
P = lambda x, y, z: Vector((x, -z, y))  # game space to Blender's
# name: colour, darker shade, roughness, metal, grain (along the barrel)
MATS = {
    'red': ((.62, .055, .035), (.36, .022, .018), .42, 0, 0), 'cream': ((.86, .74, .52), (.6, .46, .28), .5, 0, 0),
    'steel': ((.42, .44, .46), (.2, .21, .23), .36, 1, 0), 'dark': ((.055, .055, .062), (.02, .02, .024), .62, 0, 0),
    'brass': ((.78, .47, .14), (.42, .21, .05), .3, 1, 0), 'wood': ((.3, .135, .055), (.13, .05, .02), .55, 0, 1),
    'hay': ((.86, .58, .16), (.48, .27, .05), .92, 0, 2), 'twine': ((.52, .16, .08), (.3, .08, .04), .9, 0, 0),
    'leather': ((.23, .1, .05), (.1, .04, .02), .7, 0, 0),
}
def material(n):
    c, d, r, metal, grain = MATS[n]; m = bpy.data.materials.new(n); m.use_nodes = True; t = m.node_tree; b = t.nodes['Principled BSDF']; N = t.nodes.new; L = t.links.new
    geo = N('ShaderNodeTexCoord'); mp = N('ShaderNodeMapping'); L(geo.outputs['Object'], mp.inputs['Vector'])
    mp.inputs['Scale'].default_value = {0: (3, 3, 3), 1: (22, 1.6, 22), 2: (30, 30, 30)}[grain]
    no = N('ShaderNodeTexNoise'); no.inputs['Detail'].default_value = 5; no.inputs['Scale'].default_value = {0: 2.2, 1: 1.0, 2: 1.1}[grain]; L(mp.outputs['Vector'], no.inputs['Vector'])
    if grain == 2: no.inputs['Distortion'].default_value = 2.5
    ramp = N('ShaderNodeValToRGB'); e = ramp.color_ramp.elements; e[0].position, e[1].position = (.34, .62); e[0].color = (*[a * (.62 if grain else .84) + q * (.38 if grain else .16) for a, q in zip(c, d)], 1); e[1].color = (*c, 1); L(no.outputs['Fac'], ramp.inputs['Fac'])
    # Hand-painted look: dark in the creases, a light rub on the edges, and a soft light from above.
    ao = N('ShaderNodeAmbientOcclusion'); ao.inputs['Distance'].default_value = .055; ao.samples = 16
    dark = N('ShaderNodeMix'); dark.data_type = 'RGBA'; k = N('ShaderNodeMapRange'); k.inputs['From Min'].default_value = .25; k.inputs['From Max'].default_value = .95; L(ao.outputs['AO'], k.inputs['Value']); L(k.outputs['Result'], dark.inputs['Factor'])
    dark.inputs['A'].default_value = (*[q * .75 for q in d], 1); L(ramp.outputs['Color'], dark.inputs['B'])
    bev = N('ShaderNodeBevel'); bev.inputs['Radius'].default_value = .009; bev.samples = 8; gn = N('ShaderNodeNewGeometry'); dot = N('ShaderNodeVectorMath'); dot.operation = 'DOT_PRODUCT'; L(bev.outputs['Normal'], dot.inputs[0]); L(gn.outputs['True Normal'], dot.inputs[1])
    ed = N('ShaderNodeMapRange'); ed.inputs['From Min'].default_value = .995; ed.inputs['From Max'].default_value = .86; ed.inputs['To Max'].default_value = .0 if grain == 2 else .5; L(dot.outputs['Value'], ed.inputs['Value'])
    rub = N('ShaderNodeMix'); rub.data_type = 'RGBA'; L(ed.outputs['Result'], rub.inputs['Factor']); L(dark.outputs['Result'], rub.inputs['A']); rub.inputs['B'].default_value = (*[min(1, a * 1.25 + .2) for a in c], 1)
    sep = N('ShaderNodeSeparateXYZ'); L(gn.outputs['Normal'], sep.inputs['Vector']); up = N('ShaderNodeMapRange'); up.inputs['From Min'].default_value = -1; up.inputs['To Min'].default_value = .78; up.inputs['To Max'].default_value = 1.1; L(sep.outputs['Z'], up.inputs['Value'])
    lit = N('ShaderNodeVectorMath'); lit.operation = 'SCALE'; L(rub.outputs['Result'], lit.inputs[0]); L(up.outputs['Result'], lit.inputs['Scale']); L(lit.outputs['Vector'], b.inputs['Base Color'])
    b.inputs['Roughness'].default_value = r; b.inputs['Metallic'].default_value = 0; m['metal'] = metal
    bump = N('ShaderNodeBump'); bump.inputs['Strength'].default_value = {0: .06, 1: .3, 2: .8}[grain]; bump.inputs['Distance'].default_value = .006; L(no.outputs['Fac'], bump.inputs['Height']); L(bev.outputs['Normal'], bump.inputs['Normal']); L(bump.outputs['Normal'], b.inputs['Normal'])
    return m
M = {n: material(n) for n in MATS}; parts = []
def done(bm, mat, smooth=False):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces); me = bpy.data.meshes.new(mat); bm.to_mesh(me); bm.free(); o = bpy.data.objects.new(mat, me); me.materials.append(M[mat]); sc.collection.objects.link(o)
    for f in me.polygons: f.use_smooth = True
    if not smooth: me.set_sharp_from_angle(angle=.7)
    parts.append(o); return o
def box(size, at, mat, rot=(0, 0, 0), bevel=.008, segs=2):
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1); R = Matrix.Rotation(rot[1], 3, 'Z') @ Matrix.Rotation(rot[0], 3, 'X') @ Matrix.Rotation(-rot[2], 3, 'Y')
    for v in bm.verts: v.co = Vector((v.co.x * size[0], v.co.y * size[2], v.co.z * size[1]))
    if bevel: bmesh.ops.bevel(bm, geom=bm.edges[:], offset=min(bevel, min(size) * .35), segments=segs, affect='EDGES', profile=.6)
    for v in bm.verts: v.co = R @ v.co + P(*at)
    return done(bm, mat)
def lathe(prof, mat, n=24, at=(0, 0, 0), axis='Z', squash=1, square=2):
    put = {'Y': lambda a, h, b: (a, h, b), 'Z': lambda a, h, b: (a, b, h), 'X': lambda a, h, b: (h, a, b)}[axis]; bm = bmesh.new(); rows = []
    for r, h in prof:
        rows.append([])
        for i in range(n):
            t = 2 * math.pi * (i + .5) / n; c, s = math.cos(t), math.sin(t); c = math.copysign(abs(c) ** (2 / square), c); s = math.copysign(abs(s) ** (2 / square), s)
            q = put(r * c, h, r * s * squash); rows[-1].append(bm.verts.new(P(q[0] + at[0], q[1] + at[1], q[2] + at[2])))
    for a, b in zip(rows, rows[1:]):
        for i in range(n): bm.faces.new([a[i], a[(i + 1) % n], b[(i + 1) % n], b[i]])
    if prof[0] != prof[-1]:
        bm.faces.new(rows[0]); bm.faces.new(rows[-1])
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5); return done(bm, mat)
def pipe(pts, r, mat, n=8, loop=False):
    Q = [P(*p) for p in pts]; bm = bmesh.new(); rows = []; up = None; m = len(Q)
    for i in range(m):
        d = (Q[(i + 1) % m] - Q[i - 1]) if loop or 0 < i < m - 1 else (Q[1] - Q[0] if i == 0 else Q[-1] - Q[-2]); d.normalize()
        up = d.orthogonal().normalized() if up is None else (up - d * up.dot(d)).normalized(); s = d.cross(up); rr = r[i] if isinstance(r, list) else r
        rows.append([bm.verts.new(Q[i] + (up * math.cos(2 * math.pi * k / n) + s * math.sin(2 * math.pi * k / n)) * rr) for k in range(n)])
    for a, b in list(zip(rows, rows[1:])) + ([(rows[-1], rows[0])] if loop else []):
        for k in range(n): bm.faces.new([a[k], a[(k + 1) % n], b[(k + 1) % n], b[k]])
    if not loop: bm.faces.new(rows[0]); bm.faces.new(rows[-1])
    return done(bm, mat, True)
def plate(pts, x0, x1, mat, bevel=.007, segs=2):
    """An outline of (z, y) points, from x0 to x1."""
    bm = bmesh.new(); a = [bm.verts.new(P(x0, y, z)) for z, y in pts]; b = [bm.verts.new(P(x1, y, z)) for z, y in pts]; bm.faces.new(a); bm.faces.new(b)
    for i in range(len(pts)): j = (i + 1) % len(pts); bm.faces.new([a[i], a[j], b[j], b[i]])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if bevel: bmesh.ops.bevel(bm, geom=[e for e in bm.edges if e.calc_face_angle(0) > .6 and any(len(f.verts) > 4 for f in e.link_faces)], offset=bevel, segments=segs, affect='EDGES', profile=.6, clamp_overlap=True)
    return done(bm, mat)
def screw(x, y, z, r=.011, axis='X', mat='brass'):
    s = 1 if x >= 0 else -1; return lathe([(r, 0), (r, s * .006), (r * .6, s * .011)], mat, 8, (x, y, z), axis)

# ---- stock and grip: carved wood with a leather pad and a cream butt
plate([(-.5, .06), (-.5, -.12), (-.47, -.135), (-.36, -.1), (-.27, -.045), (-.2, -.02), (-.2, .065), (-.3, .062), (-.42, .072)], -.033, .033, 'wood', .016, 3)
plate([(-.525, .068), (-.525, -.13), (-.492, -.142), (-.49, .073)], -.037, .037, 'cream', .01, 3)
plate([(-.24, .0), (-.15, .0), (-.165, -.06), (-.2, -.155), (-.215, -.19), (-.275, -.175), (-.262, -.12), (-.245, -.05)], -.03, .03, 'wood', .015, 3)
box((.066, .012, .062), (0, -.183, -.246), 'brass', (.22, 0, 0), .005)
for y in (-.06, -.09, -.12): box((.064, .009, .06), (0, y, -.205 - (-.06 - y) * .55), 'leather', (.42, 0, 0), .004)
# Trigger and its guard.
pipe([(0, -.01, -.14), (0, -.06, -.145), (0, -.083, -.12), (0, -.083, -.08), (0, -.06, -.055), (0, -.01, -.05)], .009, 'steel', 8)
pipe([(0, -.005, -.105), (0, -.035, -.11), (0, -.058, -.095)], [.011, .009, .006], 'brass', 8)

# ---- the pressing chamber: a red frame round a bale you can see from both sides
Z0, Z1, Y0, Y1, W = -.2, .2, -.03, .2, .088
box((W * 2 - .035, Y1 - Y0 - .03, Z1 - Z0 - .03), (0, (Y0 + Y1) / 2, 0), 'hay', bevel=.02, segs=3)
for z in (-.075, .045): box((W * 2 - .028, Y1 - Y0 - .024, .011), (0, (Y0 + Y1) / 2, z), 'twine', bevel=.004)
for k in range(46):  # loose straws standing off the bale's sides
    s = random.choice((-1, 1)); y = random.uniform(Y0 + .045, Y1 - .05); z = random.uniform(-.14, .13); a = random.uniform(-.5, .5); l = random.uniform(.02, .045)
    pipe([(s * (W - .02), y, z), (s * (W - .012), y + l * math.sin(a), z + l * math.cos(a))], [.0035, .002], 'hay', 4)
box((W * 2, .04, Z1 - Z0), (0, Y1 - .012, 0), 'red', bevel=.013, segs=3); box((W * 2, .045, Z1 - Z0 + .01), (0, Y0 + .012, 0), 'red', bevel=.013, segs=3)
for z, w in ((Z0 + .018, .05), (Z1 - .018, .05), (-.015, .024)): box((W * 2 + .004, Y1 - Y0 + .004, w), (0, (Y0 + Y1) / 2, z), 'red', bevel=.011, segs=3)
for s in (-1, 1):
    for z in (Z0 + .018, Z1 - .018):
        for y in (Y0 + .02, (Y0 + Y1) / 2, Y1 - .02): screw(s * (W + .001), y, z)
    box((.008, .012, Z1 - Z0 - .1), (s * (W + .001), Y1 - .018, 0), 'cream', bevel=.003); box((.008, .012, Z1 - Z0 - .1), (s * (W + .001), Y0 + .018, 0), 'cream', bevel=.003)
box((.075, .1, .07), (0, .03, -.215), 'steel', bevel=.012, segs=3)  # the receiver, joining stock to chamber

# ---- the pickup reel on top: a drum of sprung tines between two cheeks
for s in (-1, 1):
    plate([(-.13, .19), (.13, .19), (.105, .262), (.05, .3), (-.05, .3), (-.105, .262)], s * .066, s * .08, 'red', .005)
    lathe([(.028, 0), (.028, s * .012), (.014, s * .02)], 'brass', 14, (s * .08, .262, 0), 'X')
lathe([(.034, -.066), (.034, .066)], 'steel', 16, (0, .262, 0), 'X')
for k in range(8):
    a = k * math.pi / 4 + .2
    for x in (-.045, -.015, .015, .045):
        q = a + (.12 if k % 2 else 0); pipe([(x, .262 + r * math.sin(q + c), r * math.cos(q + c)) for r, c in ((.03, 0), (.058, .08), (.078, .34))], [.0055, .0048, .003], 'steel', 5)
for k in range(22):
    a = random.uniform(.2, 2.9); x = random.uniform(-.055, .055); r = random.uniform(.036, .055); pipe([(x, .262 + r * math.sin(a), r * math.cos(a)), (x + random.uniform(-.02, .02), .262 + (r + .03) * math.sin(a + .5), (r + .03) * math.cos(a + .5))], [.0045, .002], 'hay', 4)

# ---- the flywheel and its belt, on the holder's right (away from the arm)
fx = -W - .006
def ringx(r0, r1, x0, x1, mat, at, n=28): return lathe([(r0, x0), (r1, x0), (r1, x1), (r0, x1), (r0, x0)], mat, n, at, 'X')
C = (0, .085, -.095); ringx(.054, .068, fx - .03, fx - .008, 'cream', C); lathe([(.018, fx + .004), (.018, fx - .036), (.01, fx - .042)], 'brass', 14, C, 'X')
for k in range(5): a = 2 * math.pi * k / 5 + .3; box((.01, .013, .042), (fx - .019, .085 + .037 * math.sin(a), -.095 + .037 * math.cos(a)), 'cream', (-a, 0, 0), .003)
D = (0, .085, .11); lathe([(.03, fx + .004), (.03, fx - .012), (.024, fx - .014), (.024, fx - .024), (.03, fx - .026), (.03, fx - .03), (.01, fx - .036)], 'steel', 16, D, 'X')
belt = [(.0685 * math.sin(t), -.095 - .0685 * math.cos(t)) for t in [math.pi * i / 12 for i in range(13)]]; belt = [(fx - .019, .085 + y, z) for y, z in belt] + [(fx - .019, .085 + .029 * math.sin(t), .11 - .029 * math.cos(t)) for t in [math.pi + 0 - math.pi * i / 8 - 0 for i in range(0)]]
top = [(fx - .019, .085 + .0685 * math.sin(t), -.095 + .0685 * math.cos(t)) for t in [math.pi * .56 + (math.pi * .88) * i / 14 for i in range(15)]]; frt = [(fx - .019, .085 + .03 * math.sin(t), .11 + .03 * math.cos(t)) for t in [-math.pi * .44 + (math.pi * .88) * i / 8 for i in range(9)]]
pipe(top + frt, .0065, 'dark', 6, loop=True)

# ---- the chute: a square neck opening out to a round flared mouth with a brass lip, hay inside
def morph(secs, mat, n=28):
    """(z, radius, squareness, y) sections: square at the chamber, round at the mouth."""
    bm = bmesh.new(); rows = []
    for z, r, e, y in secs:
        rows.append([])
        for i in range(n):
            t = 2 * math.pi * (i + .5) / n; c, s = math.cos(t), math.sin(t); rows[-1].append(bm.verts.new(P(r * math.copysign(abs(c) ** (2 / e), c), y + r * math.copysign(abs(s) ** (2 / e), s), z)))
    for a, b in zip(rows, rows[1:]):
        for i in range(n): bm.faces.new([a[i], a[(i + 1) % n], b[(i + 1) % n], b[i]])
    bm.faces.new(rows[0]); bm.faces.new(rows[-1]); return done(bm, mat)
morph([(.19, .078, 6, .085), (.225, .074, 5, .085), (.27, .066, 3.4, .085), (.32, .064, 2.4, .085), (.37, .07, 2, .085), (.42, .086, 2, .085), (.452, .104, 2, .085), (.455, .096, 2, .085), (.42, .076, 2, .085), (.36, .056, 2, .085)], 'red')
lathe([(.1, .444), (.112, .447), (.116, .459), (.11, .471), (.098, .472), (.092, .46), (.1, .444)], 'brass', 32, (0, .085, 0))
for z, r in ((.232, .079), (.335, .071)): lathe([(r - .012, z - .011), (r, z - .01), (r + .004, z), (r, z + .01), (r - .012, z + .011), (r - .012, z - .011)], 'steel' if z > .3 else 'brass', 28, (0, .085, 0), square=2.3 if z > .3 else 4.6)
lathe([(.06, .37), (.063, .4), (.045, .422), (.0, .43)], 'hay', 16, (0, .085, 0))
for k in range(44):
    a = random.uniform(0, 2 * math.pi); r = random.uniform(.0, .05); t = random.uniform(.0, .5); l = random.uniform(.04, .075)
    pipe([(r * math.cos(a), .085 + r * math.sin(a), .4), ((r + l * t * .8) * math.cos(a), .085 + (r + l * t * .8) * math.sin(a), .4 + l)], [.0055, .0025], 'hay', 4)

# ---- the forward grip, a twine spool feeding the knotter, a sight and a carrying strap ring
for z, w in ((.02, .02), (.17, .02)): box((.05, .05, w), (0, -.045, z), 'steel', bevel=.006)
lathe([(.02, .005), (.028, .02), (.024, .05), (.028, .08), (.024, .11), (.028, .14), (.028, .172), (.02, .186)], 'wood', 16, (0, -.072, 0))
sx = W + .004
for x in (.004, .036): lathe([(.036, sx + x - .004), (.038, sx + x), (.036, sx + x + .004)], 'wood', 18, (0, .1, -.1), 'X')
lathe([(.028, sx + .006), (.029, sx + .012), (.0275, sx + .018), (.029, sx + .024), (.0275, sx + .03), (.028, sx + .034)], 'twine', 18, (0, .1, -.1), 'X'); lathe([(.01, sx + .038), (.01, sx + .046), (.006, sx + .05)], 'brass', 10, (0, .1, -.1), 'X')
pipe([(sx + .02, .128, -.1), (sx + .014, .13, -.03), (sx + .01, .115, .03), (sx + .012, .1, .09), (sx + .002, .09, .12)], .0045, 'twine', 6); lathe([(.016, sx - .004), (.016, sx + .008), (.007, sx + .009)], 'brass', 12, (0, .09, .12), 'X')
box((.012, .03, .014), (0, .16, .335), 'brass', bevel=.004); lathe([(.008, .327), (.009, .335), (.008, .343)], 'brass', 10, (0, .178, 0))
pipe([(.02 * math.cos(t), -.135 + .0 + .02 * math.sin(t) - .012, -.43) for t in [2 * math.pi * i / 14 for i in range(14)]], .004, 'steel', 6, loop=True)

# ---- one mesh, one picture
bpy.ops.object.select_all(action='DESELECT')
for o in parts: o.select_set(True)
bpy.context.view_layer.objects.active = parts[0]; bpy.ops.object.join(); o = bpy.context.object; o.name = o.data.name = 'haybaler'
bm = bmesh.new(); bm.from_mesh(o.data); bmesh.ops.triangulate(bm, faces=bm.faces); bm.to_mesh(o.data); bm.free()
c = [v.co for v in o.data.vertices]; lo = [min(v[i] for v in c) for i in range(3)]; hi = [max(v[i] for v in c) for i in range(3)]; L = hi[1] - lo[1]
print('TRIS', len(o.data.polygons), 'size', [round((b - a) / L, 3) for a, b in zip(lo, hi)])
def game(x, y, z): m = [(a + b) / 2 for a, b in zip(lo, hi)]; q = (P(x, y, z) - Vector(m)) / L; return [round(q.x, 4), round(q.z, 4), round(-q.y, 4)]
for n, p in {'grip': (0, -.09, -.21), 'support': (0, -.075, .1), 'muzzle': (0, .085, .472)}.items(): print('HOLD', n, game(*p))
SIZE = int(os.environ.get('SIZE', 1024))
bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.smart_project(angle_limit=1.15, island_margin=.004, area_weight=0, correct_aspect=True); bpy.ops.uv.pack_islands(margin=.004); bpy.ops.object.mode_set(mode='OBJECT')
sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'; sc.cycles.samples = int(os.environ.get('SAMPLES', 12)); sc.render.bake.margin = 6; sc.render.bake.use_pass_direct = sc.render.bake.use_pass_indirect = False
maps = {}
def bake(k, kind, **kw):
    im = bpy.data.images.new(k, SIZE, SIZE); im.colorspace_settings.name = 'sRGB' if k == 'color' else 'Non-Color'
    for m in M.values(): t = m.node_tree.nodes.new('ShaderNodeTexImage'); t.image = im; m.node_tree.nodes.active = t
    bpy.ops.object.bake(type=kind, **kw); im.filepath_raw = f'{OUT}/haybaler_{k}.png'; im.file_format = 'PNG'; im.save(); maps[k] = im
bake('color', 'DIFFUSE', pass_filter={'COLOR'}); bake('normal', 'NORMAL'); bake('rough', 'ROUGHNESS')
for n, m in M.items():  # metal, baked as if it were roughness
    q = m.node_tree.nodes['Principled BSDF'].inputs['Roughness']; q.default_value = MATS[n][3]
bake('metal', 'ROUGHNESS')
m = bpy.data.materials.new('haybaler'); m.use_nodes = True; n, l = m.node_tree.nodes, m.node_tree.links; b = n['Principled BSDF']
for k, to in (('color', 'Base Color'), ('rough', 'Roughness'), ('metal', 'Metallic'), ('normal', None)):
    t = n.new('ShaderNodeTexImage'); t.image = maps[k]
    if to: l.new(t.outputs['Color'], b.inputs[to])
    else: q = n.new('ShaderNodeNormalMap'); l.new(t.outputs['Color'], q.inputs['Color']); l.new(q.outputs['Normal'], b.inputs['Normal'])
o.data.materials.clear(); o.data.materials.append(m)
for f in o.data.polygons: f.material_index = 0
o.data.transform(Matrix.Scale(1 / L, 4) @ Matrix.Translation(-Vector([(a + b) / 2 for a, b in zip(lo, hi)]))); o.select_set(True)
bpy.ops.export_scene.gltf(filepath=f'{OUT}/haybaler.glb', use_selection=True, export_format='GLB', export_animations=False)
bpy.ops.wm.save_as_mainfile(filepath=f'{OUT}/haybaler.blend')
w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; w.node_tree.nodes['Background'].inputs[0].default_value = (.6, .65, .75, 1)
s = bpy.data.objects.new('l', bpy.data.lights.new('l', 'SUN')); s.data.energy = 3; s.rotation_euler = (.7, .3, 1.2); sc.collection.objects.link(s)
cam = bpy.data.objects.new('c', bpy.data.cameras.new('c')); sc.collection.objects.link(cam); sc.camera = cam; cam.data.type = 'ORTHO'; cam.data.ortho_scale = 1.15
sc.render.engine = 'BLENDER_EEVEE'; sc.render.resolution_x = 1000; sc.render.resolution_y = 640
for i, d in enumerate(((1, -.35, .3), (-1, -.5, .35), (.35, -1, .25), (.5, .9, .5))):
    d = Vector(d).normalized(); cam.location = d * 5; cam.rotation_euler = (-d).to_track_quat('-Z', 'Y').to_euler(); sc.render.filepath = f'{OUT}/look{i}.png'; bpy.ops.render.render(write_still=True)
