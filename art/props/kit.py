"""
Blender build kit for Cluckstorm's props (object overhaul, phase 1.03).

Pieces are made in studs with Roblox's axes (X right, Y up, -Z forward; Blender's Z-up is
only used inside this file). Every piece names a material from tex.py; at export the pieces of
one material are joined into one mesh with tiling UVs projected from world position, so a
texture is always the same size in studs on every object (1.02, texture density).

Style rules this kit enforces (1.01):
- every box is bevelled (BEVEL studs, scaled down for small pieces) so edges catch light,
- long lines get a little wobble and sag (crooked(), sag()),
- nothing is perfectly square to the world when it's hand-made.
"""
import bpy, bmesh, math, json, os, random
from mathutils import Vector, Matrix

BEVEL = 0.12
# Studs per texture tile for each material (one tile = a 1024 image).
TILE = {
    'barn_red': (10.0, 10.0), 'boards_raw': (10.0, 10.0), 'trim_white': (6.0, 6.0),
    'shingle_wood': (12.0, 12.0), 'grime': (1.0, 1.0), 'fieldstone': (8.0, 8.0), 'iron': (4.0, 4.0), 'glass': (8.0, 8.0),
    'straw': (6.0, 6.0), 'brass': (4.0, 4.0),
    'galv': (8.0, 8.0), 'sheet_steel': (8.0, 8.0), 'concrete': (10.0, 10.0), 'plate': (6.0, 6.0), 'rust': (12.0, 46.0),
    'clapboard_white': (8.0, 8.0), 'timber_dark': (6.0, 6.0), 'canvas': (8.0, 8.0), 'brick': (4.0, 4.0), 'walls': (8.0, 8.0), 'boards_white': (10.0, 10.0), 'team': (10.0, 10.0), 'teamtrim': (6.0, 6.0), 'burlap': (1.8, 1.8), 'velvet': (3.0, 3.0), 'straw': (5.0, 5.0), 'canvas_red': (8.0, 8.0), 'paint_metal': (6.0, 6.0), 'body': (6.0, 6.0), 'hub': (6.0, 6.0), 'wing': (8.0, 8.0), 'shirt': (3.0, 3.0), 'bark': (6.0, 12.0), 'leaves': (16.0, 16.0), 'leafcard': (6.0, 6.0), 'needles': (7.0, 7.0), 'snow': (10.0, 10.0), 'apple': (2.0, 2.0), 'pumpkin': (3.0, 3.0), 'wheat': (2.0, 4.0), 'corn': (6.0, 6.0), 'cob': (1.5, 1.5), 'tassel': (2.0, 2.0), 'vine': (4.0, 4.0), 'sunstalk': (4.0, 4.0), 'petals': (2.0, 2.0), 'seedhead': (1.5, 1.5), 'moss': (4.0, 4.0), 'reed': (3.0, 3.0), 'cattail': (1.0, 1.0), 'lily': (3.0, 3.0), 'stem': (2.0, 2.0), 'cap': (1.0, 1.0), 'wallstone': (3.0, 3.0), 'rock': (6.0, 6.0), 'hill': (60.0, 60.0), 'farleaves': (40.0, 40.0), 'rope': (1.0, 1.0), 'wool': (2.0, 2.0), 'hide': (2.5, 2.5), 'feather': (1.2, 1.2), 'horn': (0.8, 0.8), 'pants': (3.0, 3.0), 'rubber': (4.0, 4.0), 'paint': (6.0, 6.0),
}

def ring(r0, r1, y0, y1, mat, verts=48, at=(0, 0)):
    """A thick ring (annulus) round the Y axis from radius r0 to r1, y0 to y1: bands, decks."""
    bm = bmesh.new()
    cx, cz = at
    rings = []
    for (r, y) in ((r0, y0), (r1, y0), (r1, y1), (r0, y1)):
        rings.append([bm.verts.new(rb(cx + r * math.cos(2 * math.pi * i / verts), y, cz + r * math.sin(2 * math.pi * i / verts))) for i in range(verts)])
    for k in range(4):
        a, b2 = rings[k], rings[(k + 1) % 4]
        for i in range(verts):
            j = (i + 1) % verts
            bm.faces.new([a[i], a[j], b2[j], b2[i]])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return _obj(bm, mat)

def tube(r, y0, y1, mat, verts=48, ycuts=1, caps=True):
    """An upright cylinder round the Y axis, cut `ycuts` times along its height (for dents)."""
    bm = bmesh.new()
    rows = []
    for k in range(ycuts + 1):
        y = y0 + (y1 - y0) * k / ycuts
        rows.append([bm.verts.new(rb(r * math.cos(2 * math.pi * i / verts), y, r * math.sin(2 * math.pi * i / verts))) for i in range(verts)])
    for k in range(ycuts):
        for i in range(verts):
            j = (i + 1) % verts
            bm.faces.new([rows[k][i], rows[k][j], rows[k + 1][j], rows[k + 1][i]])
    if caps:
        bm.faces.new(rows[0]); bm.faces.new(list(reversed(rows[-1])))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return _obj(bm, mat)

def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)

def _obj(bm, mat, name='piece'):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me); bm.free()
    ob = bpy.data.objects.new(name, me)
    ob['mat'] = mat
    bpy.context.scene.collection.objects.link(ob)
    return ob

def rb(x, y, z):
    """Roblox (x, y, z) to Blender (x, -z, y)."""
    return Vector((x, -z, y))

def box(size, at, mat, rot=(0, 0, 0), bevel=None, segs=1):
    """A bevelled box `size` (Roblox x,y,z) centred at `at`, turned by `rot` (radians about
    Roblox X, Y, Z, applied Y then X then Z)."""
    sx, sy, sz = size
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        v.co = Vector((v.co.x * sx, -v.co.z * sz, v.co.y * sy))
    b = BEVEL if bevel is None else bevel
    b = min(b, min(size) * 0.3)
    if b > 0.005:
        bmesh.ops.bevel(bm, geom=list(bm.edges), offset=b, segments=segs, affect='EDGES', profile=0.5)
    ob = _obj(bm, mat)
    ob.matrix_world = Matrix.Translation(rb(*at)) @ roblox_rot(rot)
    return ob

def roblox_rot(rot):
    rx, ry, rz = rot
    # Roblox X -> Blender X, Roblox Y -> Blender Z, Roblox Z -> Blender -Y.
    return (Matrix.Rotation(ry, 4, 'Z') @ Matrix.Rotation(rx, 4, 'X') @ Matrix.Rotation(-rz, 4, 'Y'))

def prism(points, z0, z1, mat, bevel=None, zcuts=0):
    """Extrude a 2D outline (Roblox x, y pairs, counter-clockwise seen from -Z... any order)
    from z0 to z1 along Roblox Z. Good for gables, profiles and roof boards."""
    bm = bmesh.new()
    front = [bm.verts.new(rb(x, y, z0)) for x, y in points]
    back = [bm.verts.new(rb(x, y, z1)) for x, y in points]
    bm.faces.new(front)
    bm.faces.new(list(reversed(back)))
    n = len(points)
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new([front[i], front[j], back[j], back[i]])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    b = BEVEL if bevel is None else bevel
    if b > 0.005:
        bmesh.ops.bevel(bm, geom=list(bm.edges), offset=b, segments=1, affect='EDGES', profile=0.5, clamp_overlap=True)
    if zcuts:
        # Cut along its length so it can bend (sag, wobble) later.
        long = [e for e in bm.edges if abs((e.verts[0].co - e.verts[1].co).normalized().y) > 0.99]
        bmesh.ops.subdivide_edges(bm, edges=long, cuts=zcuts, use_grid_fill=False)
    return _obj(bm, mat)

def cylinder(radius, height, at, mat, axis='Y', verts=16, rot=(0, 0, 0), bevel=None):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=verts, radius1=radius, radius2=radius, depth=height)
    b = BEVEL * 0.6 if bevel is None else bevel
    if b > 0.005:
        rim = [e for e in bm.edges if abs(e.verts[0].co.z - e.verts[1].co.z) < 1e-4 and abs(abs(e.verts[0].co.z) - height / 2) < 1e-4]
        bmesh.ops.bevel(bm, geom=rim, offset=min(b, radius * 0.3), segments=2, affect='EDGES', profile=0.5)
    ob = _obj(bm, mat)
    pre = Matrix.Identity(4)
    if axis == 'X': pre = Matrix.Rotation(math.pi / 2, 4, 'Y')
    elif axis == 'Z': pre = Matrix.Rotation(math.pi / 2, 4, 'X')
    ob.matrix_world = Matrix.Translation(rb(*at)) @ roblox_rot(rot) @ pre
    return ob

def plank(a, b, width, thick, mat, up=(0, 1, 0), wobble=0.0, bevel=None):
    """A board from point a to point b (Roblox coords), `width` across, `thick` deep, its
    width axis as close to `up` as allowed. `wobble` turns it slightly off true."""
    a = Vector(a); b = Vector(b)
    d = b - a; L = d.length
    fwd = d.normalized()
    upv = Vector(up)
    side = fwd.cross(upv).normalized()
    up2 = side.cross(fwd).normalized()
    if wobble:
        ang = random.uniform(-wobble, wobble)
        up2 = (Matrix.Rotation(ang, 3, fwd) @ up2)
        side = fwd.cross(up2).normalized()
    m = Matrix((side, up2, -fwd)).transposed()  # columns: x=side, y=up, z=back (Roblox)
    c = (a + b) / 2
    ob = box((thick, width, L), (0, 0, 0), mat, bevel=bevel)
    R = Matrix.Identity(4)
    R3 = m
    # Convert the Roblox basis to Blender space.
    conv = Matrix(((1, 0, 0), (0, 0, -1), (0, 1, 0)))
    Rb = conv @ R3 @ conv.transposed()
    R = Rb.to_4x4()
    ob.matrix_world = Matrix.Translation(rb(c.x, c.y, c.z)) @ R
    return ob

def deform(obs, fn):
    """Move every vertex of `obs` by fn(x, y, z) -> (x, y, z), in Roblox coordinates."""
    bpy.context.view_layer.update()
    for ob in obs:
        me = ob.data
        mw = ob.matrix_world.copy(); inv = mw.inverted()
        for v in me.vertices:
            w = mw @ v.co
            x, y, z = w.x, w.z, -w.y
            nx, ny, nz = fn(x, y, z)
            v.co = inv @ rb(nx, ny, nz)

# ------------------------------------------------------------------ export

def _project_uv(p, n, mat):
    """World-space box projection: the face's dominant axis picks the plane; V runs up walls."""
    tu, tv = TILE.get(mat, (8.0, 8.0))
    ax = max(range(3), key=lambda i: abs(n[i]))
    x, y, z = p
    if ax == 1:   # floors and roofs seen from above: U along X, V along Z
        return (x / tu, z / tv)
    if ax == 0:   # walls facing +-X: U along Z
        return ((z if n[0] > 0 else -z) / tu, -y / tv)
    return ((-x if n[2] > 0 else x) / tu, -y / tv)

def export(name, out_dir, roof_uv=None):
    """Join pieces by material and write <name>.json: {mat: {p, n, uv, t}} in Roblox studs,
    plus an OBJ per material for upload. `roof_uv` maps material -> function(p, n) -> uv to
    override the box projection (roofs run their shingles down the slope)."""
    bpy.context.view_layer.update()
    groups = {}
    for ob in list(bpy.context.scene.objects):
        groups.setdefault(ob.get('mat', 'misc'), []).append(ob)
    data = {}
    for mat, obs in groups.items():
        P, Nn, UV, T = [], [], [], []
        uvf = (roof_uv or {}).get(mat)
        for ob in obs:
            me = ob.data
            me.calc_loop_triangles()
            mw = ob.matrix_world; nm = mw.to_3x3().inverted().transposed()
            for tri in me.loop_triangles:
                base = len(P)
                fn = (nm @ tri.normal).normalized()
                rn = (fn.x, fn.z, -fn.y)
                for li, vi in zip(tri.loops, tri.vertices):
                    w = mw @ me.vertices[vi].co
                    rp = (w.x, w.z, -w.y)
                    ln = (nm @ me.loops[li].normal).normalized() if tri.use_smooth else fn
                    P.append(rp)
                    Nn.append(rn)
                    uvf = (roof_uv or {}).get(mat)
                    UV.append(uvf(rp, rn) if uvf else _project_uv(rp, rn, mat))
                period = getattr(uvf, 'u_period', None) if uvf else None
                if period:
                    us = [UV[base + k][0] for k in range(3)]
                    if max(us) - min(us) > period / 2:
                        for k in range(3):
                            if UV[base + k][0] < max(us) - period / 2:
                                UV[base + k] = (UV[base + k][0] + period, UV[base + k][1])
                T.append((base, base + 1, base + 2))
        data[mat] = {'p': [round(c, 3) for v in P for c in v], 'n': [round(c, 3) for v in Nn for c in v],
                     'uv': [round(c, 4) for v in UV for c in v], 't': len(T)}
        print(f'{name}/{mat}: {len(T)} triangles')
    os.makedirs(out_dir, exist_ok=True)
    with open(os.path.join(out_dir, f'{name}.json'), 'w') as f:
        json.dump(data, f)
    return data
