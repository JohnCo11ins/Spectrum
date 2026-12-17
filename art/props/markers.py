"""
Mode markers (map objects plan 2.05, 2.06): run `blender -b --python art/props/markers.py -- stake|plank`.

stake: one of the stakes round King of the Haystack's hill (round.ts plants 16 of them on the
       ground, 24 out from the middle, joined by a sagging rope): a split, weathered stake with
       a pointed foot (origin at ground level), a rope lashing, an iron hook out to +X holding
       a small lantern cage round the game's glowing glass (0.5 x 0.7 x 0.5 at (0.9, 2.35, 0)),
       and a cloth tag in the holder's colour ("teamcloth") tied on below the top.
plank: one painted segment of the mode rings and timers laid on the ground (client/modes/kit.ts),
       1 x 0.25 x 1 so the game stretches it to each segment's size: a board with rounded
       ends, worn edges and two nail heads. The game paints it (its colour shows the progress)
       instead of the bare neon bars.

Why: the hill's capture ring and the egg's return timer were glowing neon blocks; stakes, rope
and painted boards read as part of the farm and still show the team colours clearly.
"""
import sys, os, math, random
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
import kit
from kit import box, cylinder, plank, prism, deform, ring
from shapes import last, smooth, sphere, lathe, sheet, lantern_cage

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
which = argv[0] if argv else 'stake'
random.seed(41)
kit.reset()
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'out')

if which == 'stake':
    # The stake: eight-sided, a little crooked, split near the top, pointed into the ground.
    lathe([(0.0, -0.9), (0.2, -0.45), (0.24, 0.0), (0.22, 3.3), (0.17, 3.55), (0.0, 3.6)], 'timber_dark', verts=8)
    o = last()
    deform([o], lambda x, y, z: (x + 0.04 * math.sin(y * 1.3), y, z + 0.03 * math.sin(y * 2.1 + 1)))
    box((0.03, 0.7, 0.3), (0.0, 3.2, 0.0), 'iron', bevel=0)  # the split, a dark seam
    # A rope lashing where the ring's rope is tied on.
    for k in range(4):
        ring(0.23, 0.31, 2.72 + k * 0.08, 2.8 + k * 0.08, 'rope', verts=12)
    plank((0.0, 2.75, 0.28), (0.05, 2.25, 0.45), 0.07, 0.07, 'rope', up=(1, 0, 0), bevel=0)
    # An iron hook arm out to +X, and the lantern hanging from it.
    plank((0.18, 3.2, 0.0), (0.95, 3.2, 0.0), 0.08, 0.08, 'iron', up=(0, 1, 0), bevel=0.01)
    plank((0.2, 2.75, 0.0), (0.7, 3.18, 0.0), 0.06, 0.06, 'iron', up=(0, 0, 1), bevel=0.01)
    lantern_cage(0.9, 2.35, 0.0, s=0.42)
    plank((0.9, 3.08, 0.0), (0.9, 3.2, 0.0), 0.04, 0.04, 'iron', up=(1, 0, 0), bevel=0)
    # A cloth tag tied on below the top, hanging and twisting a little.
    def tag(u, v):
        half = 0.32 * (1 - v * 0.85)
        x = -0.24 - 0.04 * v
        return (x - 0.06 * math.sin(v * 2.5), 3.25 - v * 1.1, (u * 2 - 1) * half + 0.15 * v * v)
    sheet(tag, 4, 8, 0.04, 'teamcloth')
    cylinder(0.26, 0.1, (0, 3.27, 0), 'teamcloth', verts=10)
    kit.export('hillstake', OUT)
else:
    # A unit board (1 wide, 0.25 high, 1 long) the game stretches: rounded ends, worn top edges.
    box((1.0, 0.25, 1.0), (0, 0, 0), 'boards_white', bevel=0.06, segs=4)
    o = last()
    def wear(x, y, z):
        # Round the ends a touch and let the top edges sag where they're worn.
        k = 1 - 0.12 * (abs(x) * 2) ** 4
        if y > 0.1:
            y -= 0.02 * (1 + math.sin(z * 9)) * (abs(x) * 2) ** 2
        return (x, y, z * k)
    deform([o], wear)
    for z in (-0.38, 0.38):
        cylinder(0.05, 0.03, (0, 0.13, z), 'iron', verts=8)
    kit.export('ringplank', OUT)
