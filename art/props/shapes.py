"""
Shared shape helpers for the prop scripts (spheres, lathed profiles, cloth sheets, chains),
on top of kit.py. Same coordinates as kit: Roblox axes (Y up), converted by kit.rb.
"""
import math
import bpy, bmesh
from mathutils import Matrix
import kit
from kit import box, deform, rb, ring


def last():
    return bpy.context.scene.objects[-1]


def smooth(o):
    for p in o.data.polygons:
        p.use_smooth = True


def sphere(r, at, mat, segs=12, rings=8, squash=1.0):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=segs, v_segments=rings, radius=r)
    for v in bm.verts:
        v.co.z *= squash
    o = kit._obj(bm, mat)
    o.matrix_world = Matrix.Translation(rb(*at))
    smooth(o)
    return o


def lathe(profile, mat, verts=24, at=(0, 0, 0)):
    """Turn a (radius, y) profile round the Y axis: posts, columns, cups."""
    bm = bmesh.new()
    rows = []
    for r, y in profile:
        rows.append([bm.verts.new(rb(at[0] + r * math.cos(2 * math.pi * i / verts), at[1] + y, at[2] + r * math.sin(2 * math.pi * i / verts))) for i in range(verts)])
    for k in range(len(rows) - 1):
        for i in range(verts):
            j = (i + 1) % verts
            bm.faces.new([rows[k][i], rows[k][j], rows[k + 1][j], rows[k + 1][i]])
    if profile[0][0] > 0.01:
        bm.faces.new(rows[0])
    if profile[-1][0] > 0.01:
        bm.faces.new(list(reversed(rows[-1])))
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    o = kit._obj(bm, mat)
    smooth(o)
    return o


def sheet(fn, nu, nv, thick, mat, backfn=None):
    """A cloth sheet: fn(u, v) -> (x, y, z) for u, v in [0, 1], given thickness along its normal (Z)."""
    bm = bmesh.new()
    front = [[bm.verts.new(rb(*fn(i / nu, j / nv))) for i in range(nu + 1)] for j in range(nv + 1)]
    back = []
    for j in range(nv + 1):
        row = []
        for i in range(nu + 1):
            x, y, z = (backfn or fn)(i / nu, j / nv)
            row.append(bm.verts.new(rb(x, y, z + (0 if backfn else thick))))
        back.append(row)
    for j in range(nv):
        for i in range(nu):
            bm.faces.new([front[j][i], front[j][i + 1], front[j + 1][i + 1], front[j + 1][i]])
            bm.faces.new([back[j][i], back[j + 1][i], back[j + 1][i + 1], back[j][i + 1]])
    for j in range(nv):
        bm.faces.new([front[j][0], front[j + 1][0], back[j + 1][0], back[j][0]])
        bm.faces.new([front[j][nu], back[j][nu], back[j + 1][nu], front[j + 1][nu]])
    for i in range(nu):
        bm.faces.new([front[0][i], back[0][i], back[0][i + 1], front[0][i + 1]])
        bm.faces.new([front[nv][i], front[nv][i + 1], back[nv][i + 1], back[nv][i]])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    o = kit._obj(bm, mat)
    smooth(o)
    return o


def chain(top, bottom, mat='iron', link=0.42, w=0.2, t=0.05):
    """Chain links from `top` down to `bottom` (vertical), each a flat loop turned a quarter from the last."""
    n = max(1, int((top - bottom) / (link * 0.8)))
    for k in range(n):
        y = top - (k + 0.5) * (top - bottom) / n
        yaw = 0 if k % 2 == 0 else math.pi / 2
        for sx in (-1, 1):
            box((t, link, t), (0, y, 0), mat, rot=(0, yaw, 0), bevel=0)
            o = last()
            deform([o], lambda x, yy, z, sx=sx, yaw=yaw: (x + sx * w / 2 * math.cos(yaw), yy, z - sx * w / 2 * math.sin(yaw)))
        for sy in (-1, 1):
            box((w + t, t, t), (0, y + sy * (link / 2 - t / 2), 0), mat, rot=(0, yaw, 0), bevel=0)


def move(obs, dx, dy, dz):
    deform(obs, lambda x, y, z: (x + dx, y + dy, z + dz))


def objs_since(n):
    return list(bpy.context.scene.objects)[n:]



def lantern_cage(cx, cy, cz, s=1.0):
    for sx in (-1, 1):
        for sz in (-1, 1):
            box((0.12 * s, 1.7 * s, 0.12 * s), (cx + sx * 0.6 * s, cy, cz + sz * 0.6 * s), 'iron', bevel=0.02)
    lathe([(0.75 * s, -0.86 * s), (0.75 * s, -0.98 * s), (0.5 * s, -1.08 * s), (0.0, -1.1 * s)], 'iron', verts=4, at=(cx, cy, cz))
    lathe([(0.0, 0.85 * s), (0.78 * s, 0.86 * s), (0.78 * s, 0.98 * s), (0.18 * s, 1.45 * s), (0.22 * s, 1.55 * s), (0.0, 1.62 * s)], 'iron', verts=4, at=(cx, cy, cz))
    for k in (-1, 1):
        box((1.25 * s, 0.05 * s, 0.05 * s), (cx, cy + k * 0.3 * s, cz + 0.6 * s), 'iron', bevel=0)
        box((1.25 * s, 0.05 * s, 0.05 * s), (cx, cy + k * 0.3 * s, cz - 0.6 * s), 'iron', bevel=0)
    ring(0.12 * s, 0.2 * s, cy + 1.62 * s, cy + 1.7 * s, 'iron', verts=10, at=(cx, cz))
