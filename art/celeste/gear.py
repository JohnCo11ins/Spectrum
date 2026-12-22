"""
Celeste's gear, from Meshy's models to game parts: bolt, quiver, jetpack, and the flare pistol cut
into a frame and a barrel that swings on its hinge.

  blender -b --python gear.py            ->  work/gear/<part>.glb, <part>_{color,normal,rough,metal}.png, gear.blend, look.png

Barrels and bolts point along -Y here, which is +Z in the game. The pistol's hinge is printed in
game space, from the frame's centre, as a share of the whole pistol's length.
"""
import bpy, bmesh, math, os
import numpy as np
from mathutils.bvhtree import BVHTree
from mathutils.interpolate import poly_3d_calc
from mathutils import Matrix, Vector
HERE = os.path.dirname(os.path.abspath(__file__)); OUT = f'{HERE}/work/gear'; os.makedirs(OUT, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
TURN = Matrix.Rotation(math.pi / 2, 4, 'Z')
# The crossbow's rail slopes down to the front: levelled, so a bolt lies along the aim.
LEVEL = Matrix.Rotation(-0.081, 4, 'X') @ TURN
PARTS = {'crossbow': (LEVEL, 20000, 1024), 'bolt': (TURN, 1200, 512), 'quiver': (Matrix.Identity(4), 8000, 512), 'jetpack': (Matrix.Identity(4), 12000, 1024), 'flare_pistol': (Matrix.Identity(4), 15000, 1024)}

def dome(o, S):
    """The texture under the rounded tops of the tanks, caps left out."""
    me = o.data; uv = me.uv_layers.active.data; m = np.zeros((S, S), bool)
    for p in me.polygons:
        c = p.center; r = math.hypot(abs(c.x) - .615, c.y - .005)
        if not (.6 < c.z < .85 and r > .145 and abs(c.x) > .3): continue
        (ax, ay), (bx, by), (cx, cy) = [(uv[l].uv[0] * S, uv[l].uv[1] * S) for l in p.loop_indices][:3]
        x0, x1 = int(min(ax, bx, cx)), int(max(ax, bx, cx)) + 1; y0, y1 = int(min(ay, by, cy)), int(max(ay, by, cy)) + 1
        d = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy)
        if abs(d) < 1e-9: continue
        Y, X = np.mgrid[y0:y1 + 1, x0:x1 + 1]; X = X + .5; Y = Y + .5
        u = ((by - cy) * (X - cx) + (cx - bx) * (Y - cy)) / d; v = ((cy - ay) * (X - cx) + (ax - cx) * (Y - cy)) / d
        q = (u > -.1) & (v > -.1) & (u + v < 1.1); m[np.clip(Y[q].astype(int), 0, S - 1), np.clip(X[q].astype(int), 0, S - 1)] = True
    return m

def load(n, turn, tris, size):
    old = set(bpy.data.objects); im0 = set(bpy.data.images)
    bpy.ops.import_scene.gltf(filepath=f'{HERE}/meshy/celeste_{n}.glb')
    new = [o for o in bpy.data.objects if o not in old]; o = next(x for x in new if x.type == 'MESH')
    o.data.transform(turn @ o.matrix_world); o.parent = None; o.matrix_world = Matrix.Identity(4); o.name = n
    for x in new:
        if x != o: bpy.data.objects.remove(x)
    bpy.context.view_layer.objects.active = o; o.select_set(True)
    if tris < sum(len(p.vertices) - 2 for p in o.data.polygons):  # only the tiny bolt
        d = o.modifiers.new('d', 'DECIMATE'); d.ratio = tris / len(o.data.polygons); d.use_collapse_triangulate = True
        bpy.ops.object.modifier_apply(modifier='d')
    m = o.data.materials[0]; m.name = n
    imgs = {}
    for t in [x for x in m.node_tree.nodes if x.type == 'TEX_IMAGE']:
        to = [l.to_node.type + l.to_socket.name for l in t.outputs['Color'].links]
        imgs['normal' if any('NORMAL_MAP' in x for x in to) else 'color' if any('Base Color' in x for x in to) else 'mr'] = t.image
    print('MAPS', n, {k: v.name for k, v in imgs.items()})
    def arr(im):
        c = im.copy(); c.scale(size, size); a = np.array(c.pixels[:], np.float32).reshape(size, size, 4); bpy.data.images.remove(c); return a
    def save(k, a):
        im = bpy.data.images.new(f'{n}_{k}', size, size); im.pixels = np.dstack([a, np.ones((size, size))]).astype(np.float32).ravel() if a.shape[2] == 3 else a.ravel()
        im.filepath_raw = f'{OUT}/{n}_{k}.png'; im.file_format = 'PNG'; im.save()
    col = arr(imgs['color']); nor = arr(imgs['normal'])
    if n == 'jetpack':  # stray cracks painted round the tank caps
        fix = dome(o, size) & ((col[:, :, 2] < .72) | (np.abs(nor[:, :, :2] - .5).max(2) > .12)); white = np.median(col[dome(o, size)], 0); print('CRACKS', int(fix.sum()), white)
        for _ in range(3): fix = fix | np.roll(fix, 1, 0) | np.roll(fix, -1, 0) | np.roll(fix, 1, 1) | np.roll(fix, -1, 1)
        fix &= dome(o, size); col[fix] = white; nor[fix] = (.5, .5, 1, 1)
    save('color', col[:, :, :3]); save('normal', nor[:, :, :3])
    if 'mr' in imgs:
        a = arr(imgs['mr']); save('rough', np.repeat(a[:, :, 1:2], 3, 2)); save('metal', np.repeat(a[:, :, 2:3], 3, 2))
    for k, t in [(k, t) for t in m.node_tree.nodes if t.type == 'TEX_IMAGE' for k, v in imgs.items() if v == t.image and k in ('color', 'normal')]:
        t.image = bpy.data.images.load(f'{OUT}/{n}_{k}.png'); t.image.colorspace_settings.name = 'sRGB' if k == 'color' else 'Non-Color'
    o.select_set(False)
    return o, col

objs = {}; cols = {}
for n, (turn, tris, size) in PARTS.items(): objs[n], cols[n] = load(n, turn, tris, size)

# ---------------------------------------------------------------- the crossbow, without its painted-on string
# The game draws the string itself, so it can snap forward and be drawn back.
XL = 1.854; x = objs['crossbow']; bm = bmesh.new(); bm.from_mesh(x.data); inv = LEVEL.inverted(); gone = []
for v in bm.verts:
    p = inv @ v.co; a = Vector((-.53, .637, -.032)); b = Vector((-.015, .15, .022)); q = Vector((p.x, abs(p.y), p.z)); k = (q - a).dot(b - a) / (b - a).length_squared
    if .045 < k < .97 and (q - a.lerp(b, k) + Vector((0, 0, .06 * k * (1 - k)))).length < .024: gone.append(v)
print('STRING gone', len(gone)); bmesh.ops.delete(bm, geom=gone, context='VERTS'); bm.to_mesh(x.data); bm.free()
for n, p in {'tip': (-.525, .637, -.03), 'rest': (-.45, 0, .114), 'latch': (.155, 0, .16), 'grip': (.385, 0, -.035), 'support': (-.3, 0, -.03), 'muzzle': (-.9, 0, .09)}.items():
    g = LEVEL @ Vector(p) / XL; print('CROSSBOW game', n, [round(q, 4) for q in (g.x, g.z, -g.y)])

# ---------------------------------------------------------------- the pistol, cut at its hinge
HINGE = Vector((0.028, 0, 0.042)); R = 0.093; BREECH = 0.056
p = objs['flare_pistol']; col = cols['flare_pistol']; me = p.data; uvl = me.uv_layers.active.data
def texel(test):
    """A spot in the middle of a patch of paint, for the faces the cut opens up."""
    S = col.shape[0]; ok = test(col[:, :, 0], col[:, :, 1], col[:, :, 2]); best = (0, (.5, .5))
    for _ in range(6): ok = ok & np.roll(ok, 1, 0) & np.roll(ok, -1, 0) & np.roll(ok, 1, 1) & np.roll(ok, -1, 1)
    ys, xs = np.nonzero(ok); print('TEXEL', len(ys)); i = len(ys) // 2
    return ((xs[i] + .5) / S, (ys[i] + .5) / S)
GOLD = texel(lambda r, g, b: (r > .5) & (g > .28) & (g < .6) & (b < .3))
DARK = texel(lambda r, g, b: (r < .28) & (g < .24) & (b < .26))
BLUE = texel(lambda r, g, b: (b > .5) & (r < .3))
def solid(build, uv, name):
    bm = bmesh.new(); build(bm); l = bm.loops.layers.uv.new(me.uv_layers.active.name)
    for f in bm.faces:
        for q in f.loops: q[l].uv = uv
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    d = bpy.data.meshes.new(name); bm.to_mesh(d); d.materials.append(me.materials[0]); o = bpy.data.objects.new(name, d); sc.collection.objects.link(o); return o
def cyl(bm, r, h, at, axis, seg=40, r2=None):
    v = bmesh.ops.create_cone(bm, cap_ends=True, segments=seg, radius1=r, radius2=r if r2 is None else r2, depth=h)['verts']
    bmesh.ops.transform(bm, matrix=Matrix.Translation(at) @ Matrix.Rotation(math.pi / 2, 4, axis), verts=v)
def box(bm, a, b):
    v = bmesh.ops.create_cube(bm, size=1)['verts']; a = Vector(a); b = Vector(b)
    bmesh.ops.transform(bm, matrix=Matrix.Translation((a + b) / 2) @ Matrix.Diagonal((*(b - a), 1)), verts=v)
def cut(o, tool, op):
    m = o.modifiers.new('b', 'BOOLEAN'); m.object = tool; m.operation = op; m.solver = 'EXACT'
    bpy.context.view_layer.objects.active = o; bpy.ops.object.modifier_apply(modifier='b')
knuckle = solid(lambda b: cyl(b, R, 2, HINGE, 'X', 64), GOLD, 'k')
rear = solid(lambda b: box(b, (BREECH, -1, -1), (2, 1, 1)), GOLD, 'r')
under = solid(lambda b: box(b, (-0.05, -1, -0.2), (0.3, 1, -0.012)), GOLD, 'u')
for t in (knuckle, under): cut(rear, t, 'UNION')
whole = p.copy(); whole.data = p.data.copy(); whole.name = 'flare_pistol'; sc.collection.objects.link(whole); whole.data.transform(TURN)
weld = bmesh.new(); weld.from_mesh(p.data); bmesh.ops.remove_doubles(weld, verts=weld.verts, dist=1e-5); weld.to_mesh(p.data); weld.free()  # closed, so it can be cut
barrel = p; barrel.name = 'flare_barrel'; frame = p.copy(); frame.data = p.data.copy(); frame.name = 'flare_frame'; sc.collection.objects.link(frame)
cut(frame, rear, 'INTERSECT'); cut(barrel, rear, 'DIFFERENCE')
# The chamber the flare drops into, and the flare itself.
rim = [v.co for v in barrel.data.vertices if -0.09 < v.co.x < BREECH]; top = max(v.z for v in rim); mid = (top + 0.06) / 2; rad = (top - 0.06) / 2; print('BORE', round(mid, 3), round(rad, 3))
bore = solid(lambda b: cyl(b, rad * .68, .5, (BREECH - .2, 0, mid + .01), 'Y', 32), DARK, 'c'); cut(barrel, bore, 'DIFFERENCE')
shell = solid(lambda b: cyl(b, rad * .62, .26, (0, 0, 0), 'Y', 28), BLUE, 'flare_shell')
cap = solid(lambda b: cyl(b, rad * .67, .07, (.15, 0, 0), 'Y', 28), GOLD, 'cap')
for t in (knuckle, rear, under, bore): bpy.data.objects.remove(t)
bpy.ops.object.select_all(action='DESELECT'); cap.select_set(True); shell.select_set(True); bpy.context.view_layer.objects.active = shell; bpy.ops.object.join()
# Every piece at one scale: the pistol is 1 long, and so are the others along their longest side.
for o in (frame, barrel, shell):
    o.data.transform(TURN)
    bm = bmesh.new(); bm.from_mesh(o.data); bmesh.ops.triangulate(bm, faces=bm.faces); bm.to_mesh(o.data); o.data.shade_smooth() if o is shell else None; print('CUT', o.name, len(bm.faces), 'open edges', sum(len(e.link_faces) != 2 for e in bm.edges)); bm.free()
def shade(o):
    """The model's own shading back on a cut piece; the faces the cut opened are flat, or round for the bore."""
    src = whole.data; tree = BVHTree.FromPolygons([v.co for v in src.vertices], [tuple(q.vertices) for q in src.polygons]); sn = [Vector(n.vector) for n in src.corner_normals]
    me = o.data; uv = me.uv_layers.active.data; out = [None] * len(me.loops)
    for f in me.polygons:
        f.use_smooth = True
        opened = all((Vector(uv[l].uv) - Vector(t)).length < 1e-4 for l in f.loop_indices for t in [min((GOLD, DARK, BLUE), key=lambda t: (Vector(uv[f.loop_start].uv) - Vector(t)).length)])
        for l in f.loop_indices:
            if opened: out[l] = f.normal.copy(); continue
            at = me.vertices[me.loops[l].vertex_index].co.lerp(f.center, .02); q, _, i, _ = tree.find_nearest(at); g = src.polygons[i]
            tri = [src.vertices[v].co for v in g.vertices][:3]; k = poly_3d_calc(tri, q)
            out[l] = sum((sn[a] * b for a, b in zip(g.loop_indices, k)), Vector()).normalized()
    me.normals_split_custom_set(out)
shade(frame); shade(barrel)
shell.select_set(True); bpy.context.view_layer.objects.active = shell; bpy.ops.object.shade_smooth_by_angle(angle=.7); shell.select_set(False)
h = TURN @ HINGE; print('HINGE game', [round(x / 1.904, 4) for x in (h.x * -1, h.z, -h.y)])
objs.update(flare_pistol=whole, flare_frame=frame, flare_barrel=barrel, flare_shell=shell)
for n, o in objs.items():
    bpy.ops.object.select_all(action='DESELECT'); o.select_set(True)
    c = [v.co for v in o.data.vertices]; print('PART', n, len(o.data.polygons), [round(min(v[i] for v in c), 3) for i in range(3)], [round(max(v[i] for v in c), 3) for i in range(3)])
    o.data.transform(Matrix.Scale(1 / (XL if n == 'crossbow' else 1.904), 4)); c = [v.co for v in o.data.vertices]; m = [(min(v[i] for v in c) + max(v[i] for v in c)) / 2 for i in range(3)]; print('CENTRE game', n, [round(x, 4) for x in (m[0], m[2], -m[1])])
    bpy.ops.export_scene.gltf(filepath=f'{OUT}/{n}.glb', use_selection=True, export_materials='NONE')
bpy.ops.wm.save_as_mainfile(filepath=f'{OUT}/gear.blend')

# ---------------------------------------------------------------- a look at the pistol shut and open, and the slimmed parts
w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; w.node_tree.nodes['Background'].inputs[0].default_value = (.6, .65, .75, 1)
l = bpy.data.objects.new('l', bpy.data.lights.new('l', 'SUN')); l.data.energy = 3; l.rotation_euler = (.7, .3, 1.2); sc.collection.objects.link(l)
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); sc.collection.objects.link(cam); sc.camera = cam; cam.data.type = 'ORTHO'; cam.data.ortho_scale = 8
sc.render.engine = 'BLENDER_EEVEE'; sc.render.resolution_x = 1800; sc.render.resolution_y = 1300
H = Matrix.Translation(h / 1.904); BIG = Matrix.Scale(1.904, 4)
def show(o, m): c = o.copy(); sc.collection.objects.link(c); c.matrix_world = m
for o in objs.values(): o.hide_render = True
def place(o, y, z, m=Matrix.Identity(4)):
    o2 = o.copy(); o2.hide_render = False; sc.collection.objects.link(o2); o2.matrix_world = Matrix.Translation((0, y, z)) @ BIG @ m
for k, (y, z, a) in enumerate(((-2, 1.3, 0), (0.1, 1.3, .35), (2.1, 1.3, .8))):
    place(frame, y, z); place(barrel, y, z, H @ Matrix.Rotation(a, 4, 'X') @ H.inverted())
place(shell, 2.9, 1.9); place(objs['crossbow'], 3.6, -.2, Matrix.Rotation(.5, 4, 'Z'))
back = Matrix.Rotation(math.pi / 2, 4, 'Z')
place(objs['jetpack'], -2, -1.1, back); place(objs['quiver'], .1, -1.1, back); place(objs['bolt'], 2, -1.1)
d = Vector((1, -.25, .3)).normalized(); cam.location = d * 10 + Vector((0, .7, 0)); cam.rotation_euler = (-d).to_track_quat('-Z', 'Y').to_euler(); sc.render.filepath = f'{OUT}/look.png'; bpy.ops.render.render(write_still=True)
