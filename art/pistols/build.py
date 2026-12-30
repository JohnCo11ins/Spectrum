"""
Hamhock's Pumpkin Pistol and Big Moo's Churn Pistol (launch audit, last art): small guns of their own, in place of
the old long guns drawn small.

  blender -b --python art/pistols/build.py -- <pumpkin|churn> [out dir]
     -> <name>.glb (one mesh, its paint inside, 1 long), its four pictures, <name>_look*.png, and
        <name>_upload.glb turned half round (Roblox turns every .glb that comes in; the game wants the barrel along +Z)

Uses the Haybaler's kit (art/haybaler/build.py): same shapes, same painted look. Game space: barrel +Z, Y up, +X the
holder's left. Prints the hold points for shared/weapons.ts.
"""
import os, sys, math, random, re
import numpy as np
HERE = os.path.dirname(os.path.abspath(__file__)); A = sys.argv[sys.argv.index('--') + 1:]; WHAT = A[0]
sys.argv = ['x', '--', A[1] if len(A) > 1 else f'{HERE}/work']
kit = open(f'{HERE}/../haybaler/build.py').read(); a = kit.index('# ---- stock and grip'); b = kit.index('# ---- one mesh, one picture')
head, tail = kit[:a], kit[b:]; m0 = kit.index('def morph('); morph = kit[m0:kit.index("morph([(.19", m0)]
fx = kit[kit.index('def ringx'):]; fx = fx[:fx.index('\n')]
NEW = """MATS.update({
    'skin': ((.93, .3, .035), (.6, .13, .012), .42, 0, 0), 'stem': ((.24, .4, .08), (.1, .2, .035), .7, 0, 1), 'leaf': ((.27, .5, .1), (.11, .26, .04), .65, 0, 0),
    'blue': ((.12, .5, .68), (.045, .27, .42), .3, 0, 0), 'milk': ((.95, .94, .9), (.75, .76, .78), .25, 0, 0), 'hide': ((.9, .88, .84), (.62, .59, .55), .6, 0, 0), 'inside': ((.09, .05, .03), (.03, .015, .01), .8, 0, 0),
})
"""
exec(head.replace('def material(n):', NEW + 'def material(n):')); exec(morph)

def ringx(r0, r1, x0, x1, mat, at, n=28): return lathe([(r0, x0), (r1, x0), (r1, x1), (r0, x1), (r0, x0)], mat, n, at, 'X')
def hoop(z, r, w, t, mat, y=0, n=32): return lathe([(r - .012, z - w), (r + t * .6, z - w), (r + t, z - w * .5), (r + t, z + w * .5), (r + t * .6, z + w), (r - .012, z + w), (r - .012, z - w)], mat, n, (0, y, 0))

def picture(mat, draw, colour, rim, side=.0, size=768, span=.5, centre=(0, 0)):
    """Paint a flat drawing (made by `draw(z, y)` -> distance inside, + is in) straight through the sides of `mat`."""
    g = (np.arange(size) + .5) / size * span - span / 2; Z, Y = np.meshgrid(g + centre[0], g + centre[1]); d = draw(Z, Y)
    k = np.clip(d / .0015 + .5, 0, 1); r = np.clip((d + .007) / .0015, 0, 1); im = bpy.data.images.new('pic', size, size, alpha=True, float_buffer=True); im.colorspace_settings.name = 'Non-Color'
    deep = np.clip(d / .03, 0, 1)[..., None]; c = np.array(colour[0]) * deep + np.array(colour[1]) * (1 - deep); c = c * k[..., None] + np.array(rim) * (1 - k[..., None])
    im.pixels = np.concatenate([c, r[..., None]], -1).astype(np.float32).ravel(); t = M[mat].node_tree; N, L = t.nodes.new, t.links.new
    tc = N('ShaderNodeTexCoord'); s = N('ShaderNodeSeparateXYZ'); L(tc.outputs['Object'], s.inputs[0]); cb = N('ShaderNodeCombineXYZ')
    for o, i, f in ((s.outputs['Y'], 'X', lambda n: (n, -1 / span, centre[0] * -1 / span + .5)), (s.outputs['Z'], 'Y', lambda n: (n, 1 / span, -centre[1] / span + .5))):
        q = N('ShaderNodeMath'); q.operation = 'MULTIPLY_ADD'; _, a1, a2 = f(q); q.inputs[1].default_value = a1; q.inputs[2].default_value = a2; L(o, q.inputs[0]); L(q.outputs[0], cb.inputs[i])
    ti = N('ShaderNodeTexImage'); ti.image = im; ti.extension = 'CLIP'; L(cb.outputs[0], ti.inputs[0]); bs = t.nodes['Principled BSDF']; old = bs.inputs['Base Color'].links[0].from_socket
    ge = N('ShaderNodeNewGeometry'); sn = N('ShaderNodeSeparateXYZ'); L(ge.outputs['Normal'], sn.inputs[0]); ab = N('ShaderNodeMath'); ab.operation = 'ABSOLUTE'; L(sn.outputs['X'], ab.inputs[0])
    mr = N('ShaderNodeMapRange'); mr.inputs['From Min'].default_value = side; mr.inputs['From Max'].default_value = side + .06; L(ab.outputs[0], mr.inputs['Value']); ml = N('ShaderNodeMath'); ml.operation = 'MULTIPLY'; L(ti.outputs['Alpha'], ml.inputs[0]); L(mr.outputs[0], ml.inputs[1])
    mx = N('ShaderNodeMix'); mx.data_type = 'RGBA'; L(ml.outputs[0], mx.inputs['Factor']); L(old, mx.inputs['A']); L(ti.outputs['Color'], mx.inputs['B']); L(mx.outputs['Result'], bs.inputs['Base Color'])
def poly(P):
    """Signed distance to a polygon, + inside."""
    P = np.array(P, float)
    def f(X, Y):
        d = np.full(X.shape, 1e9); ins = np.zeros(X.shape, bool)
        for (x0, y0), (x1, y1) in zip(P, np.roll(P, -1, 0)):
            ex, ey = x1 - x0, y1 - y0; t = np.clip(((X - x0) * ex + (Y - y0) * ey) / (ex * ex + ey * ey), 0, 1); d = np.minimum(d, np.hypot(X - x0 - t * ex, Y - y0 - t * ey)); c = (y0 > Y) != (y1 > Y); ins ^= c & (X < ex * (Y - y0) / (ey if abs(ey) > 1e-9 else 1e-9) + x0)
        return np.where(ins, d, -d)
    return f
def grip(mat, top=0.0, butt='cream', wide=.034):
    plate([(-.205, top + .03), (-.075, top + .03), (-.083, top - .02), (-.092, top - .05), (-.086, top - .075), (-.104, top - .1), (-.104, top - .128), (-.122, top - .165), (-.2, top - .155), (-.205, top - .1), (-.196, top - .04)], -wide, wide, mat, .024, 4)
    plate([(-.112, top - .155), (-.126, top - .188), (-.214, top - .178), (-.208, top - .145)], -wide - .005, wide + .005, butt, .013, 3)
def trigger(top=0.0, mat='steel', tmat='brass'):
    pipe([(0, top + .01, -.06), (0, top - .05, -.066), (0, top - .08, -.035), (0, top - .08, .015), (0, top - .055, .045), (0, top + .01, .05)], .0095, mat, 8)
    pipe([(0, top + .005, -.018), (0, top - .03, -.024), (0, top - .056, -.006)], [.013, .011, .007], tmat, 8)

if WHAT == 'pumpkin':
    CY, CZ, R, H = .115, .02, .148, .15
    # A plump pumpkin lying along the barrel, its ribs running from the stalk to the muzzle.
    bm = bmesh.new(); rows = []; n = 80; prof = [(.045, -.118), (.09, -.142), (.122, -.132), (.142, -.1), (.15, -.05), (.151, 0), (.147, .05), (.136, .095), (.116, .128), (.092, .14), (.066, .13)]
    for r, h in prof:
        rows.append([]); e = min(1, r / .11)
        for i in range(n):
            t = 2 * math.pi * i / n; rib = abs(math.sin(4 * t)) ** .55; q = r * (1 - .13 * e * (1 - rib)); rows[-1].append(bm.verts.new(P(q * math.cos(t), CY + q * math.sin(t) * .96, CZ + h * (1 + .02 * rib))))
    for a_, b_ in zip(rows, rows[1:]):
        for i in range(n): bm.faces.new([a_[i], a_[(i + 1) % n], b_[(i + 1) % n], b_[i]])
    bm.faces.new(rows[0]); bm.faces.new(rows[-1]); done(bm, 'skin', True)
    # Its carved face, lit from inside, on both sides.
    f = [poly([(-.066, .134), (-.016, .146), (-.03, .186)]), poly([(.03, .146), (.084, .134), (.05, .188)]), poly([(-.001, .12), (.018, .12), (.009, .138)]),
         poly([(-.088, .104), (-.06, .09), (-.045, .1), (-.03, .083), (-.006, .078), (.006, .092), (.02, .078), (.044, .083), (.06, .1), (.075, .09), (.104, .104), (.084, .068), (.05, .047), (.036, .06), (.022, .042), (-.004, .042), (-.018, .058), (-.032, .047), (-.066, .068)])]
    picture('skin', lambda z, y: np.max([g(z, y) for g in f], 0), ((1., .74, .16), (1., .42, .04)), (.2, .05, .012), centre=(.01, .115), span=.34)
    # The stalk curls up behind like a hammer; a vine and two leaves come off it.
    pipe([(0, CY + .0, -.095), (0, CY + .012, -.128), (.0, CY + .045, -.15), (.004, CY + .078, -.146), (.008, CY + .1, -.158)], [.04, .029, .02, .018, .022], 'stem', 10)
    pipe([(.012, CY + .02, -.135), (.05, CY + .05, -.125), (.085, CY + .082, -.09), (.088, CY + .108, -.04), (.07, CY + .13, .0), (.05, CY + .136, .045), (.052, CY + .15, .066), (.066, CY + .155, .06), (.064, CY + .146, .05)], [.009, .009, .0085, .008, .0075, .0065, .0055, .005, .004], 'stem', 7)
    def leaf(at, turn, tilt, s):
        o_ = [(0, 0), (.022, .018), (.05, .012), (.046, .034), (.066, .052), (.042, .056), (.03, .082), (.012, .066), (0, .1), (-.012, .066), (-.03, .082), (-.042, .056), (-.066, .052), (-.046, .034), (-.05, .012), (-.022, .018)]
        RM = Matrix.Rotation(turn, 3, 'Y') @ Matrix.Rotation(tilt, 3, 'X'); bm = bmesh.new(); mid = Vector((0, .045, .012))
        for sgn in (1, -1):
            v = [bm.verts.new(P(*(Vector(at) + RM @ (Vector((x, y - .0, (.012 - abs(x) * .28) * 1.0 + sgn * .0025)) * s)))) for x, y in o_]; c_ = bm.verts.new(P(*(Vector(at) + RM @ (Vector((mid.x, mid.y, mid.z + sgn * .0025)) * s))))
            for i in range(16): bm.faces.new([v[i], v[(i + 1) % 16], c_])
            if sgn == 1: v0 = v
        for i in range(16): bm.faces.new([v0[i], v0[(i + 1) % 16], v[(i + 1) % 16], v[i]])
        done(bm, 'leaf')
    leaf((.078, CY + .085, -.08), .9, -.7, 1.0); leaf((-.02, CY + .04, -.15), -2.5, -.9, .85)
    # A short brass-lipped blunderbuss mouth.
    lathe([(.07, .135), (.076, .15), (.066, .175), (.063, .21), (.072, .245), (.09, .268), (.082, .27), (.064, .245), (.052, .2), (.05, .16)], 'steel', 32, (0, CY, 0)); lathe([(.05, .165), (.0, .166)], 'inside', 24, (0, CY, 0))
    lathe([(.084, .255), (.098, .258), (.103, .27), (.097, .283), (.084, .284), (.078, .272), (.084, .255)], 'cream', 36, (0, CY, 0)); hoop(.158, .07, .013, .014, 'brass', CY)
    for k in range(8): t = math.pi * (k + .5) / 4; lathe([(.0065, .158 - .004), (.0065, .158 + .004)], 'steel', 8, (.085 * math.cos(t), CY + .085 * math.sin(t), 0))
    # A steel cradle under it, the wooden grip and the trigger.
    plate([(-.215, .03), (-.19, .05), (-.12, -.005), (.0, -.02), (.12, .0), (.165, .035), (.175, .018), (.13, -.03), (.0, -.045), (-.2, -.03)], -.03, .03, 'steel', .008, 2)
    for z, y in ((-.06, -.028), (.1, -.018)):
        for s in (-1, 1): screw(s * .031, y, z)
    grip('wood', -.03); trigger(-.035)
    for s in (-1, 1): lathe([(.017, s * .03), (.017, s * .038), (.01, s * .042)], 'brass', 14, (0, -.1, -.145), 'X')
    HOLD = {'grip': (0, -.115, -.145), 'support': (.02, -.135, -.12), 'muzzle': (0, CY, .284)}
else:
    CY = .115
    # A little enamel milk churn on its side: lid at the back, mouth at the front.
    lathe([(.0, -.19), (.085, -.19), (.108, -.182), (.122, -.16), (.128, -.12), (.13, -.03), (.128, .03), (.118, .062), (.095, .088), (.08, .105), (.077, .13), (.08, .16), (.092, .188), (.107, .205), (.099, .206), (.076, .18), (.066, .15), (.066, .12)], 'blue', 44, (0, CY, 0))
    lathe([(.066, .135), (.05, .138), (0, .139)], 'milk', 28, (0, CY, 0)); hoop(.203, .1, .012, .013, 'cream', CY, 40)
    for z in (-.13, .02): hoop(z, .1285, .015, .009, 'red', CY, 44)
    hoop(-.055, .1295, .007, .0055, 'brass', CY, 44); hoop(.112, .077, .011, .011, 'brass', CY, 36)
    for z, r in ((-.13, .1385), (.02, .137)):
        for k in range(8): t = math.pi * (k + .5) / 4; q = lathe([(.0085, 0), (.0085, .004), (.005, .0075)], 'brass', 8, (0, 0, 0), 'Y'); q.data.transform(Matrix.Translation(P(r * math.cos(t), CY + r * math.sin(t), z)) @ Matrix.Rotation(math.pi / 2 - t, 4, 'Y'))
    # The lid with its handle, held by a wire bail, faces whoever is holding it.
    lathe([(0, -.236), (.03, -.236), (.05, -.228), (.088, -.214), (.1, -.205), (.103, -.192), (.098, -.184), (0, -.184)], 'red', 40, (0, CY, 0)); hoop(-.205, .098, .005, .005, 'cream', CY, 40)
    pipe([(-.036, CY, -.226), (-.036, CY, -.252), (-.024, CY, -.264), (.024, CY, -.264), (.036, CY, -.252), (.036, CY, -.226)], .0095, 'cream', 10)
    # A carrying handle on top that doubles as the sight, and a bell hung from the front hoop.
    pipe([(0, CY + .125, -.085), (0, CY + .158, -.08), (0, CY + .172, -.06), (0, CY + .172, -.01), (0, CY + .158, .01), (0, CY + .125, .015)], .0105, 'red', 10); box((.012, .022, .014), (0, CY + .1, .185), 'brass', bevel=.004)
    pipe([(.0, .02, .112), (.0, .006, .116), (.0, -.004, .112)], .004, 'steel', 6); lathe([(.0, -.004), (.011, -.005), (.014, -.018), (.018, -.04), (.024, -.052), (.02, -.053), (.0, -.05)], 'brass', 16, (0, 0, .112), 'Y', squash=.75); lathe([(.0, -.062), (.007, -.058), (.007, -.05), (.0, -.046)], 'dark', 10, (0, 0, .112), 'Y')
    # Steel cradle, a cowhide grip and the trigger.
    plate([(-.21, .03), (-.17, -.002), (.05, -.012), (.085, .012), (.09, -.012), (.055, -.035), (-.2, -.03)], -.032, .032, 'steel', .008, 2)
    for z in (-.05, .06):
        for s in (-1, 1): screw(s * .033, -.018, z)
    grip('hide', -.03, 'red', .037); trigger(-.035, 'steel', 'red')
    spots = [((-.165, -.07), .032, .022, .4), ((-.11, -.112), .02, .028, -.3), ((-.185, -.14), .024, .018, .2), ((-.1, -.045), .016, .012, 0), ((-.15, -.19), .016, .014, .5)]
    def cow(z, y):
        w = .2 * np.sin(z * 190 + 1) * np.cos(y * 160) + .12 * np.sin(z * 90 - y * 130); q = []
        for (cz, cy), a_, b_, t in spots: u, v = (z - cz) * math.cos(t) + (y - cy) * math.sin(t), -(z - cz) * math.sin(t) + (y - cy) * math.cos(t); q.append((1 + w - np.hypot(u / a_, v / b_)) * min(a_, b_))
        return np.max(q, 0)
    picture('hide', cow, ((.035, .032, .035), (.05, .045, .05)), (.05, .045, .05), side=.45, centre=(-.145, -.11), span=.3)
    HOLD = {'grip': (0, -.115, -.145), 'support': (.02, -.135, -.12), 'muzzle': (0, CY, .216)}

s0 = tail.index("for n, p in {"); s1 = tail.index("}.items()", s0); tail = tail[:s0] + 'for n, p in HOLD' + tail[s1 + 1:]
exec(tail.replace('haybaler', WHAT).replace('/look{i}', '/' + WHAT + '_look{i}'))
bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o
o.data.transform(Matrix.Rotation(math.pi, 4, 'Z')); bpy.ops.export_scene.gltf(filepath=f'{OUT}/{WHAT}_upload.glb', use_selection=True, export_format='GLB', export_animations=False)
