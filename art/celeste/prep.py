"""
Celeste, step 1: Meshy's rigged body -> a clean mesh on a game-ready skeleton, in a T-pose at 1.9 m.

  blender -b --python-exit-code 1 --python prep.py      (meshy/celeste_rigged.glb -> work/celeste_t.blend)

- throws away surface nobody can see: Meshy leaves a second skin inside the first
- repaints stray specks of one cloth's colour on another
- a proper leather pouch in place of the square stand-in behind her medic bag
- the stethoscope's missing end: a yoke and two ear tubes
- joints put in the middle of her limbs, both sides alike; bones for her fingers, ponytail and skirt
"""
import bpy, bmesh, math, os, sys
import numpy as np
from collections import Counter, defaultdict
from mathutils import Vector, Matrix, kdtree
from mathutils.bvhtree import BVHTree
HERE = os.path.dirname(os.path.abspath(__file__)); K = 1.9 / 1.7
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=f'{HERE}/meshy/celeste_rigged.glb')
body = bpy.data.objects['char1']; old = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
old.animation_data_clear()
for p in old.pose.bones: p.matrix_basis.identity()
bpy.context.view_layer.update()
mw = body.matrix_world.copy(); body.parent = None; body.modifiers.clear(); body.matrix_world = Matrix.Identity(4); body.data.transform(mw)
for o in [o for o in bpy.data.objects if o is not body]: bpy.data.objects.remove(o)
for a in list(bpy.data.actions): bpy.data.actions.remove(a)
me = body.data; mat = me.materials[0]
def sstep(a, b, x): t = min(1., max(0., (x - a) / (b - a))); return t * t * (3 - 2 * t)
def activate(o):
    bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o

# ---------------------------------------------------------------- the skin inside the skin
def welded():
    """Vertex positions with the texture seams closed: each vertex's welded number, the positions, the edges."""
    key = {}; w = [key.setdefault(tuple(round(c, 5) for c in v.co), len(key)) for v in me.vertices]
    W = np.zeros((len(key), 3)); W[w] = [v.co[:] for v in me.vertices]
    return np.array(w), W, {tuple(sorted((w[a], w[b]))) for a, b in (e.vertices for e in me.edges) if w[a] != w[b]}
def comps(ok, E):
    par = {int(i): int(i) for i in np.nonzero(ok)[0]}
    def f(i):
        while par[i] != i: par[i] = par[par[i]]; i = par[i]
        return i
    for a, b in E:
        if a in par and b in par: par[f(a)] = f(b)
    g = defaultdict(list)
    for i in par: g[f(i)].append(i)
    return sorted(g.values(), key=len, reverse=True)
tree = BVHTree.FromPolygons([v.co for v in me.vertices], [p.vertices[:] for p in me.polygons])
rng = np.random.default_rng(1); D = rng.normal(size=(72, 3)); D /= np.linalg.norm(D, axis=1)[:, None]; D = [Vector(d) for d in D]
seen = np.zeros(len(me.polygons), int)
for p in me.polygons:
    n = p.normal; c = p.center + n * 5e-4
    for d in D:
        k = d.dot(n)
        if k < 0: d, k = -d, -k
        if k > .08 and tree.ray_cast(c, d)[0] is None: seen[p.index] += 1
w, W, E = welded(); vis = np.zeros(len(W), bool)
for p in me.polygons:
    if seen[p.index]: vis[[w[i] for i in p.vertices]] = True
drop = [p.index for p in me.polygons if not any(vis[w[i]] for i in p.vertices)]
print('PREP', len(me.polygons), 'triangles,', len(drop), 'of them hidden')
me.attributes.new('seen', 'INT', 'FACE').data.foreach_set('value', seen.astype(np.int32))
bm = bmesh.new(); bm.from_mesh(me); bm.faces.ensure_lookup_table()
bmesh.ops.delete(bm, geom=[bm.faces[i] for i in drop], context='FACES')
bm.to_mesh(me); bm.free()
# The square pouch, and crumbs left floating.
w, W, E = welded(); kill = set()
for c in comps(np.ones(len(W), bool), E):
    lo, hi = W[c].min(0), W[c].max(0)
    if len(c) < 12 or len(c) < 110 and lo[0] > .1 and hi[2] < 1.06 and lo[2] > .9: kill |= set(c)
bm = bmesh.new(); bm.from_mesh(me); bm.verts.ensure_lookup_table()
bmesh.ops.delete(bm, geom=[v for v in bm.verts if w[v.index] in kill], context='VERTS'); bm.to_mesh(me); bm.free()
w, W, E = welded(); print('PREP kept', len(me.polygons), 'pieces', [len(c) for c in comps(np.ones(len(W), bool), E)][:14])

# ---------------------------------------------------------------- which part is what
nt = mat.node_tree; tex = {}
for n in nt.nodes:
    if n.type == 'TEX_IMAGE':
        to = n.outputs[0].links[0].to_node.type; tex['color' if to == 'BSDF_PRINCIPLED' else 'normal' if to == 'NORMAL_MAP' else 'mr'] = n.image
def px(im): return np.array(im.pixels[:], np.float32).reshape(im.size[1], im.size[0], 4)
C = px(tex['color']); N = C.shape[0]; MR = px(tex['mr']); M = MR.shape[0]
uvl = me.uv_layers.active.data
def texel(u, n): return min(n - 1, max(0, int(u[1] * n))), min(n - 1, max(0, int(u[0] * n)))
def kind(c):
    """0 white, 1 blue, 2 gold (and skin), 3 dark."""
    r, g, b = c[..., 0], c[..., 1], c[..., 2]
    return np.where(np.maximum(np.maximum(r, g), b) < .34, 3, np.where(b > r + .13, 1, np.where(r - b > .13, 2, 0)))
BAR = [(1/3, 1/3, 1/3), (.7, .15, .15), (.15, .7, .15), (.15, .15, .7), (.45, .45, .1), (.45, .1, .45), (.1, .45, .45)]
fk = np.zeros(len(me.polygons), int); fc = np.zeros((len(me.polygons), 3)); vcol = np.zeros((len(W), 3)); vn = np.zeros(len(W))
for p in me.polygons:
    q = [uvl[l].uv for l in p.loop_indices]; s = np.array([C[texel(q[0] * a + q[1] * b + q[2] * c, N)][:3] for a, b, c in BAR])
    fk[p.index] = Counter(kind(s).tolist()).most_common(1)[0][0]; fc[p.index] = s.mean(0)
    for i in p.vertices: vcol[w[i]] += s.mean(0); vn[w[i]] += 1
vcol /= np.maximum(vn, 1)[:, None]
X, Y, Z = W.T
# Her right leg hangs clear of the skirt; mirrored, it tells her left leg from the cloth touching it.
rl = next(c for c in comps((Z < .9) & (abs(X) < .33), E) if W[c][:, 0].max() < 0 and W[c][:, 2].min() < .02)
kd = kdtree.KDTree(len(rl)); [kd.insert(Vector((-W[i][0], W[i][1], W[i][2])), i) for i in rl]; kd.balance()
part = np.full(len(W), 'body', object)
part[rl] = 'legR'; mirror = {}
hand = (abs(X) > .33) & (Z < .975)
for c in comps((Z < .9) & (abs(X) < .33), E):
    if len(c) > 50: print('PREP below the hips', len(c), W[c].min(0).round(2), W[c].max(0).round(2))
    if W[c][:, 2].min() > .7 and W[c][:, 0].max() < 0 and W[c][:, 2].max() < .83: part[c] = 'strap'
for i in np.nonzero((Z < .93) & ~hand & (part == 'body'))[0]:
    _, j, d = kd.find(Vector(W[i])) if Z[i] < .9 else (0, 0, 9)
    if X[i] > 0 and d < (.018 if Z[i] > .5 else .035): part[i] = 'legL'; mirror[int(i)] = j
    else: part[i] = 'skirt'
bag = (X > .1) & (X < .24) & (Z > .84) & (Z < 1.03) & (Y < -.0) & ~hand & (kind(vcol) >= 2) & (abs(vcol[:, 0] - .8) < .9)
part[bag & (Y < -.035)] = 'bag'
print('PREP parts', Counter(part.tolist()))

# ---------------------------------------------------------------- specks in the cloth
P2 = [[w[i] for i in p.vertices] for p in me.polygons]
vf = defaultdict(list)
for f, q in enumerate(P2):
    for i in q: vf[i].append(f)
cloth = np.array([all(part[i] == 'skirt' for i in q) for q in P2]); area = np.array([p.area for p in me.polygons])
cent = np.array([p.center[:] for p in me.polygons]); fixes = 0
def raster(f, n, grow=1.3):
    """Texels of a face in an n-wide map, a touch over its edges."""
    t = np.array([uvl[l].uv[:] for l in me.polygons[f].loop_indices]) * n - .5
    x0, y0 = np.floor(t.min(0) - 2).astype(int); x1, y1 = np.ceil(t.max(0) + 2).astype(int)
    x0, y0, x1, y1 = max(x0, 0), max(y0, 0), min(x1, n - 1), min(y1, n - 1); gx, gy = np.meshgrid(np.arange(x0, x1 + 1), np.arange(y0, y1 + 1)); ok = np.ones(gx.shape, bool)
    s = np.sign((t[1][0] - t[0][0]) * (t[2][1] - t[0][1]) - (t[1][1] - t[0][1]) * (t[2][0] - t[0][0])) or 1
    for a, b in ((0, 1), (1, 2), (2, 0)):
        e = t[b] - t[a]; ok &= s * (e[0] * (gy - t[a][1]) - e[1] * (gx - t[a][0])) / (np.hypot(*e) + 1e-9) > -grow
    return gy[ok], gx[ok]
def repaint(faces, into, colour):
    for f in faces:
        y, x = raster(f, N); m = kind(C[y, x]) != into; C[y[m], x[m], :3] = colour
        if into != 2: y, x = raster(f, M); MR[y, x, 2] = np.minimum(MR[y, x, 2], .05); MR[y, x, 1] = np.maximum(MR[y, x, 1], .55)
for limit in (.00012, .0005):
    mark = np.zeros(len(P2), bool)
    for f0 in np.nonzero(cloth)[0]:
        if mark[f0]: continue
        k = fk[f0]; stack = [f0]; mark[f0] = True; isl = []; rim = Counter(); rc = defaultdict(list)
        while stack:
            f = stack.pop(); isl.append(f)
            for i in P2[f]:
                for g in vf[i]:
                    if fk[g] == k and cloth[g]:
                        if not mark[g]: mark[g] = True; stack.append(g)
                    elif g != f: rim[fk[g]] += 1; rc[fk[g]].append(fc[g])
        if area[isl].sum() > limit * (5 if k < 2 else 1) or not rim: continue
        into, n = rim.most_common(1)[0]
        if into == 3 or n < .5 * sum(rim.values()): continue
        ring = {g for f in isl for i in P2[f] for g in vf[i] if cloth[g] and fk[g] in (k, into)}
        repaint(ring, into, np.median(rc[into], 0)); fk[isl] = into; fc[isl] = np.median(rc[into], 0); fixes += 1
# Dark smears where a cut-off piece sat, behind the bag; and its shadow on the other hip.
white = np.median(fc[cloth & (fk == 0)], 0)
for f in range(len(P2)):
    x, y, z = cent[f]
    if x > .09 and y > -.04 and .8 < z < .985 and fk[f] != 0 and not (fk[f] == 2 and fc[f][0] > .6 and y > .03) and not (fk[f] == 1 and z > .94): repaint([f], 0, white); fixes += 1
# Stains on plain cloth: a face keeps only the colours of the faces round it, and of white and blue only the folds.
base = [np.median(fc[cloth & (fk == k)], 0) for k in range(3)]
def plain(f, k, ok=()):
    y, x = raster(f, N, .3); q = C[y, x, :3]; kk = kind(q); m = np.isin(kk, [k, *ok]) & (kk != k)
    C[y[~m], x[~m], :3] = (base[k] * np.where(kk == k, np.clip(q.mean(1) / base[k].mean(), .82 if k == 0 else .7, 1.06), 1)[:, None])[~m]
for f in np.nonzero(cloth & (fk < 2))[0]: plain(f, fk[f], {fk[g] for i in P2[f] for g in vf[i]})
# Two bigger stains: under the bag, and on her right hip.
for f in range(len(P2)):
    x, y, z = cent[f]; a = -.447 * (x - .17) + .894 * y; b = -.78 * x - .62 * y
    if x > .08 and -.104 < a < -.048 and .77 < z < .93 or x < 0 and .13 < b < .23 and .885 < z < (.975 if fk[f] != 1 else .93) and y > -.05: plain(f, 0)
# The two stray trim lines on her midriff.
for f in range(len(P2)):
    x, y, z = cent[f]
    if -.004 < x < .05 and y < -.08 and 1.085 < z < 1.138 and fk[f] == 2: repaint([f], 0, white)
print('PREP repainted', fixes)
for key, a in (('color', C), ('mr', MR)):
    im = tex[key]; im.pixels = a.ravel(); im.update()
    path = f'{HERE}/work/prep_{key}.png'; im.filepath_raw = path; im.file_format = 'PNG'; im.save(); im.source = 'FILE'; im.reload()

# ---------------------------------------------------------------- new pieces, painted from her own textures
def patch(cond):
    """The middle of a plain stretch of her own texture, to colour new pieces with."""
    best = max((f for f in range(len(P2)) if cond(f)), key=lambda f: area[f]); return Vector(sum((uvl[l].uv for l in me.polygons[best].loop_indices), Vector((0, 0))) / 3)
GOLD = patch(lambda f: fk[f] == 2 and MR[texel(sum((uvl[l].uv for l in me.polygons[f].loop_indices), Vector((0, 0))) / 3, M)][2] > .6 and abs(fc[f] - (.85, .67, .36)).max() < .09)
LEATHER = patch(lambda f: fk[f] == 3 and part[P2[f][0]] == 'bag'); BLUE = patch(lambda f: fk[f] == 1 and cent[f][2] > 1.1)
bm = bmesh.new(); uv = bm.loops.layers.uv.new(me.uv_layers.active.name); tag = bm.verts.layers.int.new('piece'); pieces = ['steth', 'pouch']
def finish(name, verts, c, smooth=True):
    for f in {f for v in verts for f in v.link_faces}:
        f.smooth = smooth
        for l in f.loops: l[uv].uv = c
    for v in verts: v[tag] = pieces.index(name)
def tube(name, pts, r, c, seg=7):
    pts = [Vector(p) for p in pts]; S = []
    for a, b, d, e in zip([pts[0]] + pts[:-2], pts[:-1], pts[1:], pts[2:] + [pts[-1]]):
        for k in range(4): t = k / 4; S.append(.5 * (2 * b + (d - a) * t + (2 * a - 5 * b + 4 * d - e) * t * t + (3 * b - a - 3 * d + e) * t ** 3))
    S.append(pts[-1]); rings = []
    for i, p in enumerate(S):
        t = (S[min(i + 1, len(S) - 1)] - S[max(i - 1, 0)]).normalized(); u = t.cross(Vector((0, 1, .01))).normalized(); v = t.cross(u)
        rings.append([bm.verts.new(p + (u * math.cos(a) + v * math.sin(a)) * r) for a in (math.tau * j / seg for j in range(seg))])
    for A, B in zip(rings, rings[1:]):
        for j in range(seg): bm.faces.new((A[j], A[(j + 1) % seg], B[(j + 1) % seg], B[j]))
    bm.faces.new(rings[0][::-1]); bm.faces.new(rings[-1]); finish(name, [v for q in rings for v in q], c)
def ball(name, at, r, c):
    v = bmesh.ops.create_icosphere(bm, subdivisions=2, radius=1)['verts']; bmesh.ops.transform(bm, verts=v, matrix=Matrix.Translation(at) @ Matrix.Diagonal((*r, 1))); finish(name, v, c)
def box(name, at, size, c, bevel, rot=0):
    v = bmesh.ops.create_cube(bm, size=1)['verts']; bmesh.ops.transform(bm, verts=v, matrix=Matrix.Diagonal((*size, 1)))
    e = {e for q in v for e in q.link_edges}; r = bmesh.ops.bevel(bm, geom=list(e), offset=bevel, segments=3, profile=.5, affect='EDGES')
    v = list({q for f in r['faces'] for q in f.verts} | {q for q in v if q.is_valid}); v = list({q for a in v for f in a.link_faces for q in f.verts})
    bmesh.ops.transform(bm, verts=v, matrix=Matrix.Translation(at) @ Matrix.Rotation(rot, 4, 'Z')); finish(name, v, c)
# The tube on her left stops at the ribs: hang the ear tubes from its end, lying on her front.
def front(x, z, off): return Vector((x, tree.ray_cast(Vector((x, -1, z)), Vector((0, 1, 0)))[0].y - off, z))
e = front(.029, 1.148, .001); print('PREP tube end', e)
ball('steth', e, (.0075, .0075, .010), GOLD)
for s in (-1, 1):
    pts = [front(.029 + s * a, 1.148 - b, c) for a, b, c in ((0, 0, 0), (.009, .013, .003), (.0165, .032, .003), (.015, .050, .003), (.006, .062, .004))]
    tube('steth', pts, .0032, GOLD); ball('steth', pts[-1] + Vector((-s * .001, -.001, -.002)), (.0052, .0052, .0052), BLUE)
# The pouch.
box('pouch', Vector((.152, -.002, .967)), (.062, .078, .104), LEATHER, .014, -.12); box('pouch', Vector((.155, -.002, 1.008)), (.066, .083, .036), LEATHER, .011, -.12); ball('pouch', Vector((.1885, -.006, .996)), (.004, .008, .008), GOLD)
bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bmesh.ops.triangulate(bm, faces=bm.faces); bm.verts.index_update()
names = [pieces[v[tag]] for v in bm.verts]
nm = bpy.data.meshes.new('new'); bm.to_mesh(nm); bm.free(); nm.materials.append(mat); nm.attributes.new('seen', 'INT', 'FACE').data.foreach_set('value', np.full(len(nm.polygons), 99, np.int32)); no = bpy.data.objects.new('new', nm); bpy.context.scene.collection.objects.link(no)
n0 = len(me.vertices); activate(body); no.select_set(True); bpy.ops.object.join(); me = body.data
part = np.concatenate([part[w], [names[i] for i in range(len(me.vertices) - n0)]]); vcol = np.concatenate([vcol[w], np.zeros((len(me.vertices) - n0, 3))])
wmap = np.concatenate([w, np.arange(len(me.vertices) - n0) + len(W)]); mir = {i: mirror[int(w[i])] for i in range(n0) if int(w[i]) in mirror}
rev = {int(w[i]): i for i in range(n0)}

# ---------------------------------------------------------------- joints
J = {'Hips': (0, -.045, .985), 'Spine02': (0, -.05, 1.06), 'Spine01': (0, -.055, 1.14), 'Spine': (0, -.048, 1.225), 'neck': (0, -.03, 1.36), 'Head': (0, -.022, 1.435), 'head_end': (0, -.02, 1.55)}
PARENT = {'Spine02': 'Hips', 'Spine01': 'Spine02', 'Spine': 'Spine01', 'neck': 'Spine', 'Head': 'neck', 'head_end': 'Head'}
def limb(n, p, x, y, z):
    for s, k in (('Left', 1), ('Right', -1)): J[s + n] = (k * x, y, z); PARENT[s + n] = p if p in PARENT or p == 'Hips' else s + p
limb('Shoulder', 'Spine', .045, -.035, 1.345); limb('Arm', 'Shoulder', .142, -.038, 1.338); limb('ForeArm', 'Arm', .231, -.027, 1.142); limb('Hand', 'ForeArm', .364, -.036, .962)
limb('UpLeg', 'Hips', .07, -.045, .925); limb('Leg', 'UpLeg', .081, -.043, .53); limb('Foot', 'Leg', .081, -.042, .16); limb('ToeBase', 'Foot', .084, -.115, .04)
# Fingers: past the knuckles each is an island of its own.
w2, W2, E2 = welded(); fing = {}
for s, k in (('Left', 1), ('Right', -1)):
    wr = np.array(J[s + 'Hand']); d = np.array([k * .3, -.08, -.95]); d /= np.linalg.norm(d); t = (W2 - wr) @ d; h = (k * W2[:, 0] > .33) & (W2[:, 2] < .975)
    
    for cut in np.arange(.112, .15, .003):  # the fingers part from each other at different depths
        got = [c for c in comps(h & (t > cut), E2) if len(c) >= 5 and t[c].max() > .145]
        if len(got) == 4: break
    thumb = min((c for c in comps(h & (t > .09), E2) if len(c) >= 5), key=lambda c: W2[c][:, 1].mean())
    lng = sorted((c for c in got), key=lambda c: W2[c][:, 1].mean()); print('PREP fingers', s, [(len(c), np.round(W2[c].mean(0), 3).tolist()) for c in lng], len(thumb))
    sets = {'Thumb': thumb, 'Index': lng[0], 'Middle': lng[1], 'Ring': lng[2], 'Pinky': lng[3]}
    for n, c in sets.items():
        q = W2[c]; tip = q[t[c] > t[c].max() - .008].mean(0); b = q[t[c] < t[c].min() + .012].mean(0); ax = (tip - b) / np.linalg.norm(tip - b)
        root = b - ax * (.028 if n == 'Thumb' else .030 if n != 'Pinky' else .024); L = np.linalg.norm(tip - root)
        for j, u in enumerate((0, .45, .74)): J[f'{s}Hand{n}{j + 1}'] = tuple(root + ax * L * u); PARENT[f'{s}Hand{n}{j + 1}'] = f'{s}Hand' if j == 0 else f'{s}Hand{n}{j}'
        fing[s + n] = (root, ax, L)
for n in list(J):  # both hands alike
    if n.startswith('LeftHand') and n != 'LeftHand': a, b = np.array(J[n]), np.array(J['Right' + n[4:]]) * (-1, 1, 1); m = (a + b) / 2; J[n] = tuple(m); J['Right' + n[4:]] = tuple(m * (-1, 1, 1))
TOP, MID, HEM = .94, .62, .26
J |= {'Hair1': (0, .075, 1.585), 'Hair2': (0, .135, 1.475), 'Hair3': (0, .145, 1.32)}; PARENT |= {'Hair1': 'Head', 'Hair2': 'Hair1', 'Hair3': 'Hair2'}
for n, x, y in (('CoatFL', .13, -.10), ('CoatFR', -.13, -.10), ('CoatBL', .11, .07), ('CoatBR', -.11, .07)): J[n] = (x * .8, y * .7 - .01, TOP); J[n + '2'] = (x * 1.3, y, MID); PARENT[n] = 'Hips'; PARENT[n + '2'] = n
ends = {'head_end': (0, -.02, 1.6), 'Hair3': (0, .16, 1.15)} | {n + '2': (J[n + '2'][0] * 1.3, J[n + '2'][1] * 1.2, HEM) for n in ('CoatFL', 'CoatFR', 'CoatBL', 'CoatBR')}
ad = bpy.data.armatures.new('Armature'); arm = bpy.data.objects.new('Armature', ad); bpy.context.scene.collection.objects.link(arm); activate(arm); bpy.ops.object.mode_set(mode='EDIT')
MAIN = {'Hips': 'Spine02', 'Spine': 'neck', 'Head': 'head_end', 'LeftHand': 'LeftHandMiddle1', 'RightHand': 'RightHandMiddle1'}
for n, p in J.items(): ad.edit_bones.new(n).head = p
for n, p in J.items():
    b = ad.edit_bones[n]; kid = MAIN.get(n) or next((c for c, q in PARENT.items() if q == n), None)
    if n in PARENT: b.parent = ad.edit_bones[PARENT[n]]
    if n in ends: b.tail = ends[n]
    elif kid: b.tail = J[kid]
    else:
        f = next((v for q, v in fing.items() if n.startswith(q.replace('Left', 'LeftHand').replace('Right', 'RightHand'))), None)
        b.tail = tuple(np.array(p) + (f[1] * f[2] * .26 if f else np.array([0, -.05, -.01])))
bpy.ops.object.mode_set(mode='OBJECT')

# ---------------------------------------------------------------- weights
G0 = {g.index: g.name for g in body.vertex_groups}; was = []
for v in me.vertices:
    d = defaultdict(float)
    for g in v.groups: d[{'headfront': 'Head', 'head_end': 'Head'}.get(G0[g.group], G0[g.group])] += g.weight
    was.append(d)
body.vertex_groups.clear(); VG = {n: body.vertex_groups.new(name=n) for n in J}; co = np.array([v.co[:] for v in me.vertices]); out = [None] * len(co)
def chain(p, n):
    root, ax, L = fing[n]; u = float((p - root) @ ax) / L; s, f = (n[:4], n[4:]) if n[0] == 'L' else (n[:5], n[5:]); a, b, c = sstep(-.08, .14, u), sstep(.38, .52, u), sstep(.68, .80, u); q = f'{s}Hand{f}'
    return {s + 'Hand': 1 - a, q + '1': a * (1 - b), q + '2': b * (1 - c), q + '3': c}
def trunk(y, z):
    o = {}; left = 1
    for n, m, k in (('Head', 1.43, .02), ('neck', 1.36, .035), ('Spine', 1.215, .045), ('Spine01', 1.135, .04), ('Spine02', 1.055, .04)): t = sstep(m - k, m + k, z); o[n] = left * t; left *= 1 - t
    o['Hips'] = left; return o
def upper(x, y, z):
    """Torso and arms. Meshy let her arms pull on her ribs; here the arm's hold ends at the armpit."""
    s = 'Left' if x > 0 else 'Right'; p = np.array([abs(x), y, z]); a, b, c = (np.array(J['Left' + n]) for n in ('Arm', 'ForeArm', 'Hand'))
    d = (b - a) / np.linalg.norm(b - a); u = (p - a) @ d; o = trunk(y, z)
    off = min(np.linalg.norm(p - m - (n - m) * min(max((p - m) @ (n - m) / ((n - m) @ (n - m)), 0), 1)) for m, n in ((a, b), (b, c)))
    lim = .05 + .035 * sstep(.10, .17, u); k = sstep(-.03, .055, u) * (1 - sstep(lim, lim + .016, off))
    clav = .75 * sstep(.045, .125, abs(x)) * sstep(1.27, 1.33, z) * (1 - k)
    o = {n: v * (1 - k - clav) for n, v in o.items()}; o[s + 'Shoulder'] = clav; e = sstep(-.03, .03, (p - b) @ ((c - b) / np.linalg.norm(c - b) + d) / 2)
    o[s + 'Arm'] = k * (1 - e); o[s + 'ForeArm'] = k * e; return o
def noleg(d):
    d = dict(d); leg = sum(d.pop(k, 0) for k in list(d) if 'Leg' in k or 'Foot' in k or 'Toe' in k or 'Hand' in k or 'ForeArm' in k); d['Hips'] = d.get('Hips', 0) + leg; return d
ishair = (vcol[:, 0] > .5) & (vcol[:, 0] - vcol[:, 2] > .15) & (vcol[:, 1] > vcol[:, 2] + .08)
for i, p in enumerate(co):
    x, y, z = p; q = part[i]; d = was[i]; side = 'Left' if x > 0 else 'Right'
    if abs(x) > .33 and z < .975 and q not in ('skirt', 'legL', 'legR') or abs(x) > .37 and z < .97:
        wr = np.array(J[side + 'Hand']); dd = np.array([(1 if x > 0 else -1) * .3, -.08, -.95]); t = float((p - wr) @ dd); best = None
        for n, (root, ax, L) in fing.items():
            if not n.startswith(side): continue
            a = float((p - root) @ ax); off = np.linalg.norm(p - root - ax * min(max(a, 0), L)); r = off / (.016 if 'Thumb' in n else .012)
            if best is None or r < best[0]: best = (r, n)
        o = chain(p, best[1]) if best[0] < 1.35 else {side + 'Hand': 1}
        k = sstep(-.012, .012, t); o = {n: v * k for n, v in o.items()}; o[side + 'ForeArm'] = o.get(side + 'ForeArm', 0) + 1 - k
    elif q in ('bag', 'pouch'): o = {'Hips': 1}
    elif q == 'strap': o = {'RightUpLeg': 1}
    elif q == 'steth': o = trunk(y, z)
    elif q == 'legR': o = {k: v for k, v in d.items() if k.startswith('Right') or k == 'Hips'}
    elif q == 'legL': o = {k.replace('Right', 'Left'): v for k, v in was[rev[mir[i]]].items() if k.startswith('Right') or k == 'Hips'}
    elif q == 'skirt':
        low = 1 - sstep(MID - .13, MID + .13, z); back = sstep(-.10, .03, y); hip = sstep(.80, .93, z)
        lf = sstep(-.05, .01, x); lb = sstep(-.12, .12, x); o = {'Hips': hip}
        for n, k in (('CoatFL', lf * (1 - back)), ('CoatFR', (1 - lf) * (1 - back)), ('CoatBL', lb * back), ('CoatBR', (1 - lb) * back)): o[n] = k * (1 - hip) * (1 - low); o[n + '2'] = k * (1 - hip) * low
    elif z > 1.39 and (ishair[i] or z > 1.47) or ishair[i] and z > 1.12 and y > .055 or ishair[i] and z > 1.3 and abs(x) > .06 and abs(x) < .125 and d.get('Head', 0) > .3:
        tail = sstep(.035, .10, y) if z < 1.64 else sstep(.06, .13, y) * .8
        a, b = 1 - sstep(1.42, 1.56, z), 1 - sstep(1.24, 1.38, z); o = {'Head': 1 - tail, 'Hair1': tail * (1 - a), 'Hair2': tail * a * (1 - b), 'Hair3': tail * a * b}
    elif .1 < x < .235 and .84 < z < 1.05: o = {'Hips': 1}
    else: o = upper(x, y, z)
    if z > 1.41 and not ishair[i] and y < .07 and abs(x) < .09: k = sstep(1.41, 1.45, z); s = sum(o.values()) or 1; o = {n: v / s * (1 - k) for n, v in o.items()}; o['Head'] = o.get('Head', 0) + k
    out[i] = o
# Loose hard pieces (the shoulder stars, the star on the back of her skirt) keep one set of weights each.
w2, W2, E2 = welded(); at = defaultdict(list); [at[int(k)].append(i) for i, k in enumerate(w2)]
for c in comps(np.ones(len(W2), bool), E2)[1:]:
    vs = [i for k in c for i in at[k]]; lo, hi = W2[c].min(0), W2[c].max(0)
    if part[vs[0]] in ('steth', 'pouch', 'strap') or abs(lo[0]) > .33 or lo[2] > 1.4: continue
    if lo[2] > 1.25: s = 'Left' if lo[0] > 0 else 'Right'; o = {s + 'Shoulder': .45, s + 'Arm': .55}
    else:
        o = defaultdict(float)
        for i in vs:
            for n, v in out[i].items(): o[n] += v
    print('PREP rigid', len(c), np.round(lo, 2), np.round(hi, 2), dict(sorted(o.items(), key=lambda q: -q[1])[:3]))
    for i in vs: out[i] = o
for i, o in enumerate(out):
    top = sorted(((n, v) for n, v in o.items() if v > 1e-3), key=lambda q: -q[1])[:4] or [('Hips', 1)]; s = sum(v for _, v in top)
    for n, v in top: VG[n].add([i], v / s, 'REPLACE')
# Cloth that was melted onto her leg: let go of it, or it stretches between the two.
bm = bmesh.new(); bm.from_mesh(me); bm.verts.ensure_lookup_table()
cut = [f for f in bm.faces if len({part[v.index] in ('legL', 'legR') for v in f.verts}) > 1 and any(part[v.index] == 'skirt' for v in f.verts) and max(v.co.z for v in f.verts) < .86]
print('PREP cut between leg and skirt', len(cut)); bmesh.ops.delete(bm, geom=cut, context='FACES'); bm.to_mesh(me); bm.free()

# ---------------------------------------------------------------- T-pose at 1.9 m
S = Matrix.Scale(K, 4); me.transform(S); ad.transform(S)
body.parent = arm; md = body.modifiers.new('Armature', 'ARMATURE'); md.object = arm
activate(arm); bpy.ops.object.mode_set(mode='POSE'); pb = arm.pose.bones
def aim(bone, child, d):
    bpy.context.view_layer.update(); h, c = pb[bone].head.copy(), pb[child].head.copy(); r = (c - h).normalized().rotation_difference(d.normalized())
    pb[bone].matrix = Matrix.Translation(h) @ r.to_matrix().to_4x4() @ Matrix.Translation(-h) @ pb[bone].matrix; bpy.context.view_layer.update()
def twist(bone, axis, ang):
    bpy.context.view_layer.update(); h = pb[bone].head.copy(); pb[bone].matrix = Matrix.Translation(h) @ Matrix.Rotation(ang, 4, axis) @ Matrix.Translation(-h) @ pb[bone].matrix; bpy.context.view_layer.update()
for s, k in (('Left', 1), ('Right', -1)):
    for a, b in (('Arm', 'ForeArm'), ('ForeArm', 'Hand'), ('Hand', 'HandMiddle1')): aim(s + a, s + b, Vector((k, 0, 0)))
    # Palm down, index finger forward, as the game's hands rest.
    v = pb[s + 'HandRing1'].head - pb[s + 'HandIndex1'].head; ang = math.atan2(v.z, v.y); print('PREP palm', s, round(math.degrees(ang), 1)); twist(s + 'Hand', 'X', -ang)
bpy.ops.object.mode_set(mode='OBJECT'); activate(body); bpy.ops.object.modifier_apply(modifier='Armature')
activate(arm); bpy.ops.object.mode_set(mode='POSE'); bpy.ops.pose.armature_apply(selected=False); bpy.ops.object.mode_set(mode='OBJECT')
body.modifiers.new('Armature', 'ARMATURE').object = arm; body.name = me.name = 'Celeste'; mat.name = 'Celeste'; mat.use_backface_culling = True
bpy.ops.file.pack_all(); bpy.ops.wm.save_as_mainfile(filepath=f'{HERE}/work/celeste_t.blend')
print('PREP ok', len(ad.bones), 'bones', len(me.polygons), 'triangles')
