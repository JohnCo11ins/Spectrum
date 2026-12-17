"""
Hedges and bushes (map objects plan, phase 4): run `blender -b --python art/props/hedges.py -- [names]`.

Fitted to the game's box (artFit in dress.ts), centred on it:
  hedge      3.6 x 5.4 x 7.6  a clipped box hedge: a flat-topped, slightly rounded leafy body
                              with leaf sprays lying on its faces, a narrower bottom where the
                              woody stems show, and a thin snow cap ("snow", removed out of winter)
Placed at their root (ground at y 0):
  hedgeend   a rounded end for a hedge run, 3.6 wide and 5.4 tall, centred on the run's end
  bush       a round bush of overlapping clumps
  bush2      a low, wide spreading bush
  bush3      an upright bush with a few stems showing at the foot
             All three carry flowers ("petals", tinted to the season's flower colour) and
             berries ("apple"); the game keeps whichever fits the season.
Materials: leaves, leafcard (both tinted to the hedge colour), bark, petals, apple, snow.

Why: the old hedge was a row of round clumps and the bush a single puff; a farm hedge is
clipped flat with a woody base, and bushes differ in shape and change with the seasons.
"""
import sys, os, math, random
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bmesh
import kit
from kit import rb, deform, box
from flora import clump, card, limb, V

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'out')
W, H, L = 3.6, 5.4, 7.6


def body(w, h, l, y, z, seed, bevel):
    """A clipped leafy block: a bevelled box, its faces pushed about a little so it isn't ruled."""
    o = box((w, h, l), (0, y, z), 'leaves', bevel=bevel, segs=3)
    ph = random.Random(seed).uniform(0, 6)
    deform([o], lambda x, yy, zz: (
        x * (1 + 0.04 * math.sin(yy * 2.1 + zz * 1.7 + ph)),
        yy + (0.08 * math.sin(x * 3 + zz * 2.3 + ph) if yy > y + h / 2 - 0.3 else 0),
        zz))
    return o


def sprays(rnd, n, w, y0, y1, z0, z1, top_y=None):
    """Leaf sprays lying almost flat on the sides (and top) so the surface reads as leaves."""
    for k in range(n):
        side = rnd.choice((-1, 1))
        z = rnd.uniform(z0, z1)
        y = rnd.uniform(y0, y1)
        card((side * (w / 2 + 0.02), y, z), (side, rnd.uniform(-0.2, 0.3), rnd.uniform(-0.3, 0.3)), 1.1, 1.1, twist=-0.35 + rnd.uniform(-0.15, 0.15))
    if top_y is not None:
        for k in range(n // 3):
            card((rnd.uniform(-w / 2 + 0.3, w / 2 - 0.3), top_y + 0.02, rnd.uniform(z0, z1)), (rnd.uniform(-0.2, 0.2), 1, rnd.uniform(-0.2, 0.2)), 1.2, 1.2, twist=-0.35)


def stems(rnd, w, y0, y1, z0, z1, n):
    for k in range(n):
        x = rnd.uniform(-w / 2 + 0.4, w / 2 - 0.4); z = rnd.uniform(z0, z1)
        x = math.copysign(w / 2 - 0.45 - rnd.uniform(0, 0.15), x)
        limb((x, y0 - 0.1, z), (x * 0.8, y1, z + rnd.uniform(-0.3, 0.3)), 0.13, 0.08, verts=5, segs=1)


def hedge():
    kit.reset()
    rnd = random.Random(501)
    foot = 0.9
    body(W, H - foot, L + 0.1, foot / 2, 0, 501, 0.55)
    # The woody bottom: a narrower, darker core with stems, under the clipped body.
    body(W - 0.9, foot + 0.3, L + 0.1, -H / 2 + foot / 2 + 0.1, 0, 502, 0.3)
    stems(rnd, W - 0.2, -H / 2, -H / 2 + foot + 0.2, -L / 2, L / 2, 16)
    sprays(rnd, 46, W, -H / 2 + foot + 0.3, H / 2 - 0.4, -L / 2, L / 2, top_y=H / 2)
    box((W - 0.5, 0.18, L + 0.1), (0, H / 2 + 0.03, 0), 'snow', bevel=0.08)


def hedgeend():
    kit.reset()
    rnd = random.Random(511)
    foot = 0.9
    body(W, H - foot, 2.2, foot / 2 + H / 2, 0, 511, 1.0)
    body(W - 0.9, foot + 0.3, 1.6, foot / 2 + 0.1, 0, 512, 0.3)
    stems(rnd, W - 0.2, 0, foot + 0.2, -0.8, 0.8, 6)
    sprays(rnd, 14, W, foot + 0.3, H - 0.5, -0.9, 0.9, top_y=H)
    box((W - 1.0, 0.18, 1.6), (0, H + 0.03, 0), 'snow', bevel=0.08)


def bloom(rnd, centres, n, petal=True, berry=True):
    """Flowers (five-petal stars) and berry clusters dotted over the outer clumps."""
    for k in range(n):
        c, r = rnd.choice(centres)
        a = rnd.uniform(0, 6.28); e = rnd.uniform(0.0, 0.9)
        d = V(math.cos(a) * math.cos(e), math.sin(e), math.sin(a) * math.cos(e))
        p = (c[0] + d.x * r * 0.98, c[1] + d.y * r * 0.98, c[2] + d.z * r * 0.98)
        if petal and k % 2 == 0:
            card(p, (d.x, d.y, d.z), 0.55, 0.55, mat='petals', twist=-0.4)
            card(p, (d.x + 0.3, d.y, d.z - 0.3), 0.5, 0.5, mat='petals', twist=-0.3)
        if berry and k % 2 == 1:
            for j in range(3):
                clump((p[0] + rnd.uniform(-0.15, 0.15), p[1] - j * 0.12, p[2] + rnd.uniform(-0.15, 0.15)), 0.13, mat='apple', sub=1, flat=0)


def bushes(seed, spec, n_cards, n_bloom, stem_n=0):
    kit.reset()
    rnd = random.Random(seed)
    centres = []
    for (x, y, z, r, sq) in spec:
        clump((x, y, z), r, sub=2, squash=(1, sq, 1), seed=rnd.randint(0, 999), flat=0.4)
        centres.append(((x, y, z), r))
    for k in range(n_cards):
        c, r = rnd.choice(centres)
        a = rnd.uniform(0, 6.28); e = rnd.uniform(-0.2, 0.9)
        d = (math.cos(a) * math.cos(e), math.sin(e), math.sin(a) * math.cos(e))
        card((c[0] + d[0] * r * 0.9, c[1] + d[1] * r * 0.8, c[2] + d[2] * r * 0.9), d, 0.9, 0.9, twist=rnd.uniform(-0.3, 0.3))
    if stem_n:
        for k in range(stem_n):
            a = k / stem_n * 6.28
            limb((math.cos(a) * 0.3, -0.1, math.sin(a) * 0.3), (math.cos(a) * 0.7, 1.0, math.sin(a) * 0.7), 0.14, 0.09, verts=5, segs=1)
    bloom(rnd, centres[1:], n_bloom)


def bush():
    bushes(521, [(0, 1.8, 0, 1.4, 0.9)] + [(math.cos(k / 5 * 6.28) * 1.0, 1.2 + (k % 2) * 0.3, math.sin(k / 5 * 6.28) * 1.0, 1.15 + (k % 3) * 0.1, 0.85) for k in range(5)], 14, 12)


def bush2():
    bushes(531, [(0, 0.9, 0, 1.3, 0.6)] + [(math.cos(k / 7 * 6.28) * 1.9, 0.7 + (k % 2) * 0.15, math.sin(k / 7 * 6.28) * 1.6, 1.0 + (k % 3) * 0.12, 0.6) for k in range(7)], 16, 14)


def bush3():
    bushes(541, [(0, 2.7, 0, 1.2, 1.1), (0.3, 1.9, 0.4, 1.1, 1.0), (-0.4, 2.1, -0.3, 1.05, 1.0), (0.5, 3.3, -0.3, 0.8, 1.0), (-0.3, 1.4, 0.6, 0.9, 0.9), (0.6, 1.3, -0.5, 0.85, 0.9)], 12, 10, stem_n=5)


MODELS = {f.__name__: f for f in (hedge, hedgeend, bush, bush2, bush3)}

if __name__ == '__main__':
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    for name in (argv or MODELS.keys()):
        random.seed(name)
        MODELS[name]()
        kit.export(name, OUT)
