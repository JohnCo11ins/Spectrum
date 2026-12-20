"""Builds the Rotter (zombie pig) as 12 low-poly parts, 1 Blender unit = 1 Roblox stud.
Faces +Y in Blender (glTF/Roblox -Z). Feet centre at the origin. Exports rotter.glb + rotter.json."""
import bpy, bmesh, math, json, sys, os
from mathutils import Vector, Matrix

OUT = sys.argv[sys.argv.index('--') + 1] if '--' in sys.argv else '/tmp/rot'
os.makedirs(OUT, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)

def noise(v, a=0.05, f=3.1):
    return a * (math.sin(v.x * f + 1.3) * math.sin(v.y * f * 1.21 + 0.4) * math.sin(v.z * f * 0.87 + 2.2))

def obj_from_bm(name, bm):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me); bm.free()
    ob = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(ob)
    return ob

def ellipsoid(name, c, r, seg=12, rings=8, warp=None, lump=0.0):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=rings, radius=1.0)
    for v in bm.verts:
        p = Vector((v.co.x * r[0], v.co.y * r[1], v.co.z * r[2]))
        if warp: p = warp(p)
        n = p.normalized() if p.length > 0 else p
        p = p + n * noise(p + Vector(c), lump) if lump else p
        v.co = p + Vector(c)
    return obj_from_bm(name, bm)

def tube(name, pts, radii, seg=7, cap=True, flat=None):
    """A tube through pts with a radius at each; flat=(sx, sy) squashes the ring."""
    bm = bmesh.new()
    rings = []
    for i, p in enumerate(pts):
        p = Vector(p)
        d = (Vector(pts[min(i + 1, len(pts) - 1)]) - Vector(pts[max(i - 1, 0)])).normalized()
        up = Vector((0, 0, 1)) if abs(d.z) < 0.9 else Vector((1, 0, 0))
        a = d.cross(up).normalized(); b = d.cross(a).normalized()
        ring = []
        for k in range(seg):
            t = 2 * math.pi * k / seg
            sx, sy = flat if flat else (1, 1)
            q = p + a * math.cos(t) * radii[i] * sx + b * math.sin(t) * radii[i] * sy
            q = q + (q - p).normalized() * noise(q, 0.03)
            ring.append(bm.verts.new(q))
        rings.append(ring)
    for i in range(len(rings) - 1):
        for k in range(seg):
            bm.faces.new((rings[i][k], rings[i][(k + 1) % seg], rings[i + 1][(k + 1) % seg], rings[i + 1][k]))
    if cap:
        for ring, rev in ((rings[0], True), (rings[-1], False)):
            c = bm.verts.new(sum((v.co for v in ring), Vector()) / seg + (Vector(pts[0]) - Vector(pts[1])).normalized() * 0.12 * (1 if rev else -1) * radii[0 if rev else -1] / max(radii))
            for k in range(seg):
                f = (ring[k], ring[(k + 1) % seg], c)
                bm.faces.new(f[::-1] if rev else f)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return obj_from_bm(name, bm)

def join(name, obs):
    bpy.ops.object.select_all(action='DESELECT')
    for o in obs: o.select_set(True)
    bpy.context.view_layer.objects.active = obs[0]
    bpy.ops.object.join()
    obs[0].name = name; obs[0].data.name = name
    return obs[0]

def cone(name, base, tip, r, seg=5, flat=0.35):
    return tube(name, [base, tip], [r, 0.02], seg=seg, flat=(1, flat))

parts = {}

# ---- legs: ragged trouser legs ending in hooves
for s, nm in ((-1, 'LegL'), (1, 'LegR')):
    x = 0.72 * s
    k = 0.25 if s < 0 else 0.1
    leg = tube(nm + '_a', [(x, 0.15, 0.0), (x, 0.2, 0.3), (x * 1.05, 0.05 + k, 0.55), (x * 1.1, 0.25 + k, 1.15), (x, 0.0, 1.75), (x * 0.95, -0.05, 2.15)],
               [0.36, 0.42, 0.58, 0.46, 0.5, 0.55], seg=8)
    parts[nm] = leg
    leg.name = nm

# ---- torso: hunched, pot-bellied pig body
def hunch(p):
    t = (p.z + 1.4) / 2.8
    p = p.copy()
    p.y += 0.85 * t * t              # shoulders roll forward
    if p.y > 0 and p.z < 0.2: p.y *= 1.18   # belly hangs
    if p.y < 0 and p.z > 0.3: p.y *= 1.12   # hump on the back
    return p
parts['Torso'] = ellipsoid('Torso', (0, -0.1, 3.25), (1.32, 0.98, 1.42), seg=14, rings=10, warp=hunch, lump=0.07)

# ---- overalls: waist shell, bib and straps
def cut(p): return p
ov = ellipsoid('Ov_a', (0, -0.1, 3.25), (1.39, 1.05, 1.49), seg=14, rings=10, warp=hunch)
bm = bmesh.new(); bm.from_mesh(ov.data)
bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.z > 2.95], context='VERTS')
# ragged hem
for v in bm.verts:
    if v.co.z > 2.6: v.co.z += 0.12 * math.sin(v.co.x * 7 + v.co.y * 5)
bm.to_mesh(ov.data); bm.free()
bib = bpy.data.objects.new('Ov_b', bpy.data.meshes.new('Ov_b')); bpy.context.collection.objects.link(bib)
bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1.0)
bmesh.ops.scale(bm, vec=(1.05, 0.12, 1.0), verts=bm.verts)
bmesh.ops.rotate(bm, verts=bm.verts, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(-24), 3, 'X'))
bmesh.ops.translate(bm, verts=bm.verts, vec=(0.05, 1.32, 3.25))
bm.to_mesh(bib.data); bm.free()
straps = []
for s in (-1, 1):
    straps.append(tube('Ov_s%d' % s, [(0.45 * s, 1.45, 3.7), (0.6 * s, 1.3, 4.3), (0.66 * s, 0.75, 4.75), (0.62 * s, 0.35, 4.8)],
                       [0.14] * 4, seg=4, cap=True, flat=(1.0, 0.45)))
parts['Overalls'] = join('Overalls', [ov, bib] + straps)

# ---- moss: rot growing over a shoulder and down the back
moss = ellipsoid('Moss', (0.62, -0.2, 4.45), (0.62, 0.5, 0.45), seg=8, rings=5, lump=0.14,
                 warp=lambda p: Vector((p.x, p.y, p.z * (0.55 if p.z > 0 else 0.2))))
parts['Moss'] = moss

# ---- head: big pig head pushed forward, heavy brow, floppy ears (one torn)
HC = Vector((0, 1.3, 4.85))
def jowl(p):
    p = p.copy()
    if p.z < 0: p.x *= 1.0 + 0.25 * min(1, -p.z / 0.9)   # jowls
    if p.y > 0.4 and p.z > 0.15: p.z += 0.12 * (p.y - 0.4)      # brow
    return p
head = ellipsoid('Head_a', HC, (1.02, 0.98, 0.92), seg=12, rings=9, warp=jowl, lump=0.05)
earL = tube('EarL', [HC + Vector((-0.6, -0.05, 0.62)), HC + Vector((-0.95, 0.35, 0.72)), HC + Vector((-1.15, 0.8, 0.45)), HC + Vector((-1.12, 1.0, 0.18))], [0.36, 0.42, 0.3, 0.04], seg=6, flat=(1, 0.22))
earR = tube('EarR', [HC + Vector((0.6, -0.05, 0.62)), HC + Vector((0.95, 0.25, 0.8)), HC + Vector((1.1, 0.45, 0.72))], [0.36, 0.36, 0.12], seg=6, flat=(1, 0.22))  # torn short
brow = tube('Brow', [HC + Vector((-0.62, 0.72, 0.42)), HC + Vector((-0.2, 0.86, 0.36)), HC + Vector((0.2, 0.86, 0.36)), HC + Vector((0.62, 0.72, 0.42))], [0.16, 0.2, 0.2, 0.16], seg=6, flat=(1, 0.7))
parts['Head'] = join('Head', [head, earL, earR, brow])

# ---- snout: a squashed barrel with a lumpy front
sn = tube('Snout', [HC + Vector((0, 0.7, -0.2)), HC + Vector((0, 1.08, -0.25)), HC + Vector((0, 1.3, -0.28))], [0.42, 0.46, 0.4], seg=10, flat=(1.0, 0.78))
gash = ellipsoid('Gash', (0.85, 0.75, 2.85), (0.32, 0.22, 0.62), seg=8, rings=6, lump=0.06,
                warp=lambda p: Vector((p.x, p.y, p.z + 0.18 * p.x)))
ribs = [tube('Rib%d' % i, [(0.55, 0.8 - 0.02 * i, 2.45 + 0.2 * i), (0.82, 0.86, 2.5 + 0.2 * i), (1.05, 0.7, 2.55 + 0.2 * i)], [0.05, 0.06, 0.05], seg=4) for i in range(3)]
for r in ribs: bpy.data.objects.remove(r)
parts['Snout'] = sn
parts['Gash'] = gash

# ---- jaw: hanging open under the snout
jaw = ellipsoid('Jaw', HC + Vector((0, 0.75, -0.78)), (0.58, 0.55, 0.2), seg=10, rings=5,
                warp=lambda p: Vector((p.x, p.y, p.z - 0.25 * max(0, p.y))))
parts['Jaw'] = jaw

# ---- eyes (glow): mismatched
eyes = []
for nm, s, r in (('EyeL', -1, 0.2), ('EyeR', 1, 0.16)):
    bm = bmesh.new(); bmesh.ops.create_icosphere(bm, subdivisions=1, radius=r)
    bmesh.ops.translate(bm, verts=bm.verts, vec=HC + Vector((0.4 * s, 0.82, 0.18)))
    eyes.append(obj_from_bm(nm, bm))
parts['Eyes'] = join('Eyes', eyes)

# ---- arms: reaching forward, elbows bent, hoof-hands
ARM = {}
for s, nm in ((-1, 'ArmL'), (1, 'ArmR')):
    up = 0.35 if s > 0 else -0.15
    sh = Vector((1.25 * s, 0.75, 4.25))
    el = Vector((1.6 * s, 1.75, 3.75 + up * 0.4))
    wr = Vector((1.35 * s, 3.0, 3.9 + up))
    hd = Vector((1.3 * s, 3.35, 3.85 + up))
    arm = tube(nm + '_a', [sh, (sh + el) / 2 + Vector((0.1 * s, 0, 0.1)), el, (el + wr) / 2, wr], [0.34, 0.27, 0.24, 0.2, 0.24], seg=7)
    toes = [cone(nm + '_t%d' % k, wr + Vector((0.09 * k, 0.15, 0)), hd + Vector((0.16 * k, 0.15, -0.12)), 0.16, seg=5, flat=0.8) for k in (-1, 1)]
    arm = join(nm, [arm] + toes)
    parts[nm] = arm
    ARM[nm] = sh

# materials (Import 3D reads base colour; the game recolours anyway)
COL = {'Torso': (0.61, 0.54, 0.49), 'Head': (0.61, 0.54, 0.49), 'Jaw': (0.55, 0.47, 0.43), 'ArmL': (0.61, 0.54, 0.49), 'ArmR': (0.5, 0.56, 0.42),
       'Snout': (0.5, 0.27, 0.27), 'Overalls': (0.24, 0.3, 0.42), 'LegL': (0.24, 0.3, 0.42), 'LegR': (0.24, 0.3, 0.42),
       'Moss': (0.36, 0.47, 0.25), 'Eyes': (0.71, 0.94, 0.31), 'Gash': (0.5, 0.27, 0.27)}
for nm, ob in parts.items():
    m = bpy.data.materials.new(nm + 'Mat'); m.use_nodes = True
    bsdf = m.node_tree.nodes['Principled BSDF']
    bsdf.inputs['Base Color'].default_value = (*COL[nm], 1); bsdf.inputs['Roughness'].default_value = 0.85
    if nm.startswith('Eye'):
        bsdf.inputs['Emission Color'].default_value = (*COL[nm], 1); bsdf.inputs['Emission Strength'].default_value = 4
    ob.data.materials.clear(); ob.data.materials.append(m)
    # triangulate + smooth by angle
    bm = bmesh.new(); bm.from_mesh(ob.data)
    bmesh.ops.triangulate(bm, faces=bm.faces)
    bm.to_mesh(ob.data); bm.free()
    for p in ob.data.polygons: p.use_smooth = not nm.startswith('Eye') or True
    ob.data.update()

# origin at each part's bounding-box centre (what Roblox uses as a MeshPart's CFrame)
info = {}
tris = 0
for nm, ob in parts.items():
    vs = [v.co for v in ob.data.vertices]
    lo = Vector((min(v.x for v in vs), min(v.y for v in vs), min(v.z for v in vs)))
    hi = Vector((max(v.x for v in vs), max(v.y for v in vs), max(v.z for v in vs)))
    c = (lo + hi) / 2
    ob.data.transform(Matrix.Translation(-c)); ob.location = c
    n = len(ob.data.polygons); tris += n
    # Roblox space: (x, z, -y)
    info[nm] = {'centre': [round(c.x, 3), round(c.z, 3), round(-c.y, 3)], 'size': [round(hi.x - lo.x, 3), round(hi.z - lo.z, 3), round(hi.y - lo.y, 3)], 'tris': n}
info['_tris'] = tris
info['_joints'] = {
    'shoulderL': [-1.25, 4.25, -0.75], 'shoulderR': [1.25, 4.25, -0.75],
    'hipL': [-0.72, 2.0, 0.0], 'hipR': [0.72, 2.0, 0.0],
    'neck': [0, 4.4, -0.85], 'jaw': [0, 4.25, -1.6], 'waist': [0, 2.2, 0.0],
}
json.dump(info, open(os.path.join(OUT, 'rotter.json'), 'w'), indent=1)
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, 'rotter.blend'))
bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, 'rotter.glb'), export_format='GLB', use_selection=True, export_apply=True, export_yup=True)
print('TRIS', tris)
