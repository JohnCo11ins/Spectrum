"""
Trees (object overhaul 7.01): run `blender -b --python art/props/trees.py`.
Matches tree() in scenery.ts: apple, oak, willow and the far rim tree, each in a leafy version
(appletree, oaktree, willowtree, rimtree) and a bare winter one with snow on the branches
(appletreew, oaktreew, willowtreew; rimtree carries its own "snow" cap, removed out of winter).
Materials: bark; leaves (the crown's clumps, tinted to the season's leaf colour in the game);
leafcard (loose sprays round the crown's edge so its outline breaks up and light gets through,
tinted a second leaf colour); apple; snow.

Why: trees are the biggest natural shapes on the map, and ball crowns on cylinder sticks are
the strongest "Roblox" tell left. Real trunks flare into roots and fork into limbs that reach
into lumpy crowns built from many clumps, with leaf sprays round the edge; willows trail long
strands; in winter the trees stand bare with snow along the tops of the branches.
"""
import sys, os, math, random
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy, bmesh
from mathutils import Vector
import kit
from kit import rb, deform

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'out')

from flora import *

# ------------------------------------------------------------------ species
def oak(winter):
    random.seed(301)
    kit.reset()
    roots(1.7, 6, 1)
    trunk([(0, 0, 0), (0.2, 6, 0.1), (-0.2, 11, 0.2), (0, 14, 0)], 1.9, 1.3)
    tops = [((0, 21, 0), (20, 15, 20)), ((6, 18, 3), (13, 11, 13)), ((-5, 19, -4), (12, 10, 12))]
    if winter:
        rnd = random.Random(5)
        for (c, s) in tops:
            bare((0, 13, 0), (c[0] * 0.8, c[1] - 2, c[2] * 0.8), s[0], 0.9, 0, rnd, True)
        limb((0, 11, 0), (2.5, 13, 0), 0.8, 0.5)
        kit.export('oaktreew', OUT)
        return
    limb((0, 13, 0), (5, 17, 2.5), 1.0, 0.5, segs=3, wobble=0.04)
    limb((0, 13, 0), (-4, 18, -3), 0.9, 0.45, segs=3, wobble=0.04)
    limb((0, 13, 0), (0.5, 20, 0.5), 1.1, 0.5, segs=3, wobble=0.04)
    limb((0.3, 10, 0), (4, 13.5, 0), 0.7, 0.3)
    for i, (c, s) in enumerate(tops):
        crown(c, s, 11 + i, n=7 if i == 0 else 4, cards=46 if i == 0 else 30, card_size=3.6)
    kit.export('oaktree', OUT)

def apple(winter):
    random.seed(311)
    kit.reset()
    roots(1.1, 5, 2)
    trunk([(0, 0, 0), (0.25, 5, 0), (0.1, 9, 0.2), (0, 10.5, 0)], 1.25, 0.85)
    tops = [((0, 15, 0), (13, 12, 13)), ((3, 18, 2), (9, 8, 9))]
    if winter:
        rnd = random.Random(7)
        for k in range(4):
            a = k / 4 * math.pi * 2 + 0.4
            bare((0, 9.5, 0), (math.cos(a) * 3.5, 13, math.sin(a) * 3.5), 9, 0.55, 0, rnd, True)
        bare((0, 10, 0), (2.5, 16.5, 1.5), 7, 0.5, 1, rnd, True)
        kit.export('appletreew', OUT)
        return
    for k in range(4):
        a = k / 4 * math.pi * 2 + 0.4
        limb((0, 9.5, 0), (math.cos(a) * 3.5, 13.5, math.sin(a) * 3.5), 0.6, 0.3, segs=2, wobble=0.04)
    limb((0, 10, 0), (2.5, 16.5, 1.5), 0.55, 0.3)
    crown(*tops[0], 21, n=6, cards=34, card_size=2.8)
    crown(*tops[1], 22, n=3, cards=20, card_size=2.6)
    rnd = random.Random(23)
    for k in range(10):
        a = rnd.random() * math.pi * 2
        e = rnd.uniform(-0.55, 0.3)
        p = (math.cos(a) * math.cos(e) * 6.4, 15 + math.sin(e) * 6, math.sin(a) * math.cos(e) * 6.4)
        clump(p, 0.5, mat='apple', sub=2, seed=k, flat=0)
        limb((p[0], p[1] + 0.45, p[2]), (p[0] + 0.05, p[1] + 0.8, p[2]), 0.06, 0.04, verts=4, segs=1)
    kit.export('appletree', OUT)

def willow(winter):
    random.seed(321)
    kit.reset()
    roots(1.4, 6, 3)
    trunk([(0, 0, 0), (0.6, 4, 0.2), (1.0, 8, 0), (0.7, 11, -0.2)], 1.6, 1.1)
    rnd = random.Random(9)
    arms = []
    for k in range(6):
        a = k / 6 * math.pi * 2 + rnd.uniform(-0.2, 0.2)
        tip = (math.cos(a) * 6.5, 15.5 + rnd.uniform(-0.5, 0.8), math.sin(a) * 6.5)
        limb((0.7, 10.5, -0.2), tip, 0.7, 0.3, segs=3, wobble=0.05)
        arms.append((a, tip))
    if winter:
        for (a, tip) in arms:
            limb((0.7, 11.0, -0.2), (tip[0], tip[1] + 0.35, tip[2]), 0.45, 0.18, mat='snow', verts=6, segs=1)
        for k in range(44):
            a = k / 44 * math.pi * 2 + rnd.uniform(-0.1, 0.1)
            r = rnd.uniform(5.5, 8.5)
            top = (math.cos(a) * r, 14.5 + rnd.uniform(-0.5, 0.5), math.sin(a) * r)
            L = rnd.uniform(6, 11)
            limb(top, (top[0] * 1.08, top[1] - L, top[2] * 1.08), 0.12, 0.05, verts=4, segs=2, wobble=0.03)
        kit.export('willowtreew', OUT)
        return
    crown((0, 14, 0), (18, 9, 18), 31, n=7, cards=30, card_size=3.2)
    for k in range(56):
        a = k / 56 * math.pi * 2 + rnd.uniform(-0.05, 0.05)
        r = rnd.uniform(6.2, 8.9)
        top = (math.cos(a) * r, 14.5 - (r - 6) * 0.5 + rnd.uniform(-0.3, 0.3), math.sin(a) * r)
        strip(top, rnd.uniform(7, 12.5), rnd.uniform(1.2, 1.9), (math.cos(a), 0, math.sin(a)), segs=6, curl=0.08, cross=True, sway=rnd.uniform(-0.04, 0.04))
    kit.export('willowtree', OUT)

def rim():
    random.seed(331)
    kit.reset()
    limb((0, -0.5, 0), (0, 14, 0), 1.7, 1.1, verts=6, segs=2)
    clump((0, 20, 0), 1.0, sub=2, squash=(10, 8, 10), seed=1)
    clump((5, 16, 3), 1.0, sub=2, squash=(6.5, 5.5, 6.5), seed=2)
    clump((-3, 18, -4), 1.0, sub=2, squash=(5.5, 5, 5.5), seed=3)
    clump((0, 21.3, 0), 1.0, mat='snow', sub=2, squash=(9.3, 7.4, 9.3), seed=1, flat=0.9)
    kit.export('rimtree', OUT)

for w in (False, True):
    oak(w); apple(w); willow(w)
rim()
