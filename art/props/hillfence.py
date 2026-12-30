"""
Chopper Hill's edge (launch audit, last art): blender -b --python art/props/hillfence.py -- [names]

  fencewire3   one section of chain link, whole; centred on its panel, 32.54 long and 8 tall, the hill's middle to -Z
  fencewire2   the same, pushed in and sagging where the crowd leans on it
  fencewire1   the same, torn open there, the cut ends curling in
  fenceend     the post between two sections, foot at y 0, the hill's middle to -Z
  sandbags     the curved wall of server/game/hilltop.ts sandbags(), bag for bag; the hill's outside to -Z

server/game/horde.ts shows the version that suits the section's health. Looks only: the hidden panel still does the stopping.
"""
import sys, os, math, random
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy, bmesh
from mathutils import Vector
import kit
from kit import box, cylinder, ring, deform, rb
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'out')
src = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'hilltop.py')).read()
exec(compile(src[src.index('def smooth('):src.index('def loft(')], 'hilltop', 'exec'))  # lathe, pipe, bolt

HW, HH = 2 * 104 * math.sin(math.pi / 20) / 2, 4.0
DX, DY, HOLE = -2.6, -0.7, 2.1


def wires(lines, r, mat):
    """Many thin three-sided wires in one piece."""
    bm = bmesh.new()
    for pts in lines:
        P = [rb(*p) for p in pts]; rows = []
        for i, p in enumerate(P):
            d = (P[min(i + 1, len(P) - 1)] - P[max(i - 1, 0)]).normalized(); u = d.cross(rb(0, 0, 1)); u = u.normalized() if u.length > .1 else d.orthogonal().normalized(); s = d.cross(u)
            rows.append([bm.verts.new(p + (u * math.cos(2.0944 * k) + s * math.sin(2.0944 * k)) * r) for k in range(3)])
        for a, b in zip(rows, rows[1:]):
            for k in range(3): bm.faces.new([a[k], a[(k + 1) % 3], b[(k + 1) % 3], b[k]])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return smooth(kit._obj(bm, mat))


def section(hurt):
    rnd = random.Random(5)
    def push(x, y):  # how far in (toward -Z) the mesh is shoved
        d2 = ((x - DX) / 1.5) ** 2 + (y - DY) ** 2
        belly = .10 * math.sin((x + HW) * math.pi * 3 / (2 * HW)) ** 2 * math.cos(y / HH * 1.4)
        return belly + (0, 1.25, 2.3)[hurt] * math.exp(-d2 / 8.5)
    def sag(x, y): return (0, .30, .75)[hurt] * math.exp(-((x - DX) / 3.6) ** 2) * (y + HH) / (2 * HH)
    def at(x, y, z=0.0): return (x, y - sag(x, y), z - push(x, y))
    def edge(x, y): a = math.atan2(y - DY, x - DX); return HOLE * (1 + .22 * math.sin(3 * a + 1) + .14 * math.sin(7 * a)) * (1.25 if abs(math.cos(a)) > .7 else 1)
    lines = []; step = 1.12
    for dir_ in (1, -1):
        c = -HW - HH + step / 2
        while c < HW + HH:
            a, b = sorted(((-HH - c) / dir_, (HH - c) / dir_)); u0, u1 = max(-HW, a), min(HW, b); c0 = c; c += step
            if u1 - u0 < .2: continue
            n = max(2, int((u1 - u0) / (1.4 if hurt == 0 else .8))); run = []
            for i in range(n + 1):
                x = u0 + (u1 - u0) * i / n; y = dir_ * x + c0; gone = hurt == 2 and math.hypot(x - DX, y - DY) < edge(x, y)
                if not gone: run.append(at(x, y, .045 * dir_)); continue
                if len(run) > 1: lines.append(curl(run, rnd))
                run = []
            if len(run) > 1: lines.append(curl(run[::-1], rnd)[::-1] if hurt == 2 and len(run) < n + 1 and math.hypot(run[0][0] - DX, run[0][1] - DY) < HOLE * 1.9 else run)
    wires(lines, .036, 'galv')
    # The frame: a top rail, a middle and a bottom tension wire, and the two posts between the big ones.
    X = [-HW + 2 * HW * i / 24 for i in range(25)]
    pipe([at(x, HH) for x in X], .13, 'galv', 8); wires([[at(x, HH - .16, .1) for x in X], [at(x, -HH + .12, .06) for x in X]], .055, 'galv')
    if hurt < 2: wires([[at(x, .1, .09) for x in X]], .05, 'galv')
    for s in (-1, 1):
        x = s * HW / 3; pipe([at(x, y, .2) for y in (-4.6, -2, 0, 2, HH + .1)], .15, 'galv', 10); p = at(x, HH + .1, .2); lathe([(.2, -.05), (.2, .08), (.08, .2)], 'galv', 10, p)
        cylinder(.55, .35, (x, -HH - .42, .2), 'concrete', verts=12)
        arm(p, .95)
        for y in (-3, -1, 1, 3): q = at(x, y, .2); box((.4, .1, .42), (q[0], q[1], q[2] - .02), 'iron', bevel=.02)
    barb = []
    for k, (dy, dz) in enumerate(((.55, .48), (.98, .86))):
        line = [(x, at(x, HH)[1] + dy + .1 - (.10 + .12 * hurt) * abs(math.sin((x + HW) * math.pi * 3 / (2 * HW))), at(x, HH)[2] + dz + .15) for x in X]; barb.append(line)
        for i in range(48):
            t = (i + .5) / 2; j = min(int(t), 23); f = t - j; p = [line[j][q] * (1 - f) + line[j + 1][q] * f for q in range(3)]; a = i * 1.3 + k
            barb.append([(p[0] - .06, p[1] - .15 * math.cos(a), p[2] - .15 * math.sin(a)), (p[0] + .06, p[1] + .15 * math.cos(a), p[2] + .15 * math.sin(a))])
    wires(barb, .028, 'rust' if hurt else 'galv')


def curl(run, rnd):
    """The last stretch of a cut wire bends in and round."""
    end, prev = run[-1], run[-2]; d = [end[i] - prev[i] for i in range(3)]; L = max(1e-6, math.sqrt(sum(q * q for q in d))); d = [q / L for q in d]; out = list(run); p = end; k = rnd.uniform(.5, 1.1); t = rnd.uniform(-.5, .5)
    for i in range(3): d = [d[0] * .75 + t * .2, d[1] * .75 - .12, d[2] - .55]; L = math.sqrt(sum(q * q for q in d)); d = [q / L for q in d]; p = tuple(p[q] + d[q] * .30 * k for q in range(3)); out.append(p)
    return out


def arm(p, l): pipe([p, (p[0], p[1] + l * .5, p[2] + l * .42), (p[0], p[1] + l * 1.05, p[2] + l * .92)], .06, 'iron', 6)


def fencewire3(): section(0)
def fencewire2(): section(1)
def fencewire1(): section(2)


def fenceend():
    rnd = random.Random(3)
    o = lathe([(.44, 0), (.43, 2.2), (.40, 5), (.39, 9.1), (.33, 9.22)], 'boards_raw', 12); deform([o], lambda x, y, z: (x * (1 + .05 * math.sin(3 * math.atan2(z, x) + y * .4)), y, z * (1 + .05 * math.cos(2 * math.atan2(z, x) - y * .3))))
    lathe([(.47, 9.0), (.47, 9.28), (.30, 9.46), (.06, 9.52)], 'galv', 12); lathe([(.95, -.3), (.95, .22), (.75, .36), (.45, .40)], 'concrete', 14)
    for y in (1.1, 4.5, 8.1):
        lathe([(.42, y - .14), (.475, y - .13), (.475, y + .13), (.42, y + .14)], 'iron', 12)
        for s in (-1, 1): box((.32, .2, .12), (s * .52, y, 0), 'iron', bevel=.02); bolt(s * .56, y, .08, .07, 'Z')
    arm((0, 9.0, .3), .95)


def sandbags():
    rnd = random.Random(11); R = 11
    for row, n in enumerate((8, 7, 5)):
        for i in range(n):
            phi = (i - (n - 1) / 2) * .23; x0, z0, y0 = math.sin(phi) * R, R - math.cos(phi) * R, .75 + row * .88; yaw = -phi + rnd.uniform(-.09, .09); roll = rnd.uniform(-.05, .05); fat = rnd.uniform(.95, 1.06); a1, a2 = rnd.uniform(0, 6), rnd.uniform(0, 6); k0 = len(bpy.context.scene.objects)
            bm = bmesh.new(); A, B = 14, 11; rows = []
            for u in range(A + 1):
                t = -1 + 2 * u / A; w = max(0.0, 1 - abs(t) ** 3.4) ** .5; line = []
                for v in range(B):
                    q = 2 * math.pi * v / B; c, s = math.cos(q), math.sin(q); sq = lambda e, m: math.copysign(abs(e) ** m, e)
                    lump = 1 + .035 * math.sin(3 * t + q * 2 + a1) + .025 * math.sin(7 * t - q * 3 + a2)
                    x = t * 1.28; y = sq(s, .72) * .54 * w * fat * lump; z = sq(c, .66) * .76 * w * lump
                    if y < 0: y *= .92
                    line.append(bm.verts.new(rb(x, y + .04 * math.cos(t * 1.5), z)))
                rows.append(line)
            for a, b in zip(rows, rows[1:]):
                for v in range(B): bm.faces.new([a[v], a[(v + 1) % B], b[(v + 1) % B], b[v]])
            bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4); bmesh.ops.dissolve_degenerate(bm, edges=bm.edges, dist=1e-4); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); smooth(kit._obj(bm, 'burlap'))
            # The sewn end is a flat flap; the other is gathered and tied.
            e = 1 if rnd.random() < .5 else -1; box((.22, .1, 1.05), (e * 1.33, .02, 0), 'burlap', rot=(0, 0, rnd.uniform(-.3, .3)), bevel=.03)
            lathe([(.30, 0), (.15, .10), (.13, .16), (.22, .28), (.25, .36), (.05, .33)], 'burlap', 9, (1.12, 0, 0), 'X') if e < 0 else lathe([(.30, 0), (.15, -.10), (.13, -.16), (.22, -.28), (.25, -.36), (.05, -.33)], 'burlap', 9, (-1.12, 0, 0), 'X')
            lathe([(.13, -.05), (.19, -.03), (.19, .03), (.13, .05)], 'rope', 9, (-e * 1.255, 0, 0), 'X')
            for side in (-1, 1):  # the seam, lying on the cloth
                pipe([(t * 1.28, .54 * .52 * (1 - abs(t) ** 3.4) ** .5 * fat + .035, side * (.76 * .92 * (1 - abs(t) ** 3.4) ** .5)) for t in (-.93, -.8, -.5, 0, .5, .8, .93)], .024, 'rope', 4)
            c, s, cr, sr = math.cos(yaw), math.sin(yaw), math.cos(roll), math.sin(roll)
            def put(x, y, z): x, y = x * cr - y * sr, x * sr + y * cr; return (x0 + x * c + z * s, y0 + y, z0 - x * s + z * c)
            deform(list(bpy.context.scene.objects)[k0:], put)


NAMES = {f.__name__: f for f in (fencewire3, fencewire2, fencewire1, fenceend, sandbags)}
for n in (sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else NAMES):
    kit.reset(); NAMES[n](); kit.export(n, OUT)
