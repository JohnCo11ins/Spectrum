"""
Celeste's face, step 2: the expressions from her sheet, painted onto her own face
(face/face_default.png) with Violet's brushes (art/violet/face_expr.py).

  blender -b --python face_expr.py

Writes face/face_<name>.png, 1024, see-through away from the brows, eyes and mouth. The names are the
ones the game asks for: laugh (eyes shut, an open smile), surprised (worried, lips parted) and smirk,
which on her is determination: brows down, eyes narrowed, mouth set.
"""
import os
HERE = os.path.dirname(os.path.abspath(__file__)); me = HERE
code = open(f'{HERE}/../violet/face_expr.py').read(); a, b = code.index('# --- her face, measured'), code.index('def closed_eye'); c = code.index('def brows_move'); d = code.index('def laugh()')
exec(code[code.index('import bpy'):a]); HERE = me
EYES = [dict(c=(370, 380), l=(302, 352), r=(438, 405)), dict(c=(646, 380), l=(578, 405), r=(734, 340))]
BROWS = [((338, 276), (445, 324)), ((568, 322), (712, 272))]
MOUTH = dict(l=(412, 588), r=(606, 588), c=(510, 608))
LASH = (.07, .06, .09); LID_LINE = (.20, .10, .10); INSIDE = (.34, .08, .11); TONGUE = (.80, .40, .42); TEETH = (.97, .95, .93)
base = load(f'{HERE}/face/face_default.png'); SKIN = base[470, 420, :3].copy(); LIP = base[612, 510, :3].copy()
exec(code[b:d])

def soft(cy): return np.maximum(ellipse(512, 350, 218, 98, 26), ellipse(510, cy, 150, 74, 20))
def shut(img, e):
    """An eye squeezed shut: skin over it, one curved lash line, three lashes at the outer end."""
    (lx, ly), (rx, ry), (cx, cy) = e['l'], e['r'], e['c']; left = lx < 500; my = (ly + ry) / 2 + 10
    hole = np.clip(ellipse((lx + rx) / 2 + (-4 if left else 6), cy - 8, (rx - lx) / 2 + 30, 72, 5, rot=.12 if left else -.2) * 1.6, 0, 1); img[:] = inpaint(img, hole, axes=(1,), blur=5, hblur=60)
    pts = bezier((lx + 4, my + (2 if left else 12)), ((lx + rx) / 2, my - 40), (rx - 4, my + (12 if left else 2)))
    over(img, SKIN * .88, stroke(bezier((lx + 16, my - 14), ((lx + rx) / 2, my - 58), (rx - 16, my - 14)), 7, 2) * .35)
    over(img, LID_LINE, stroke(pts, 12, 4)); over(img, LASH, stroke(pts, 8, 3)); x, y = pts[0] if left else pts[-1]; s = -1 if left else 1
    for k, (dx, dy) in enumerate(((20, -12), (24, -2), (18, 9))): over(img, LASH, stroke(np.array([[x - s * k * 7, y - k * 3], [x - s * k * 7 + s * dx, y - k * 3 + dy]], np.float32), 4.5, 1.5))
def mouth(img, l, r, top, bot, teeth, tongue, lip):
    img[:] = inpaint(img, np.clip(ellipse(510, 606, 140, 52, 10) * 1.5, 0, 1)); up = bezier(l, top, r, 48); inside = poly_fill(np.vstack([up, bezier(r, bot, l, 48)])); over(img, INSIDE, inside)
    if tongue: over(img, TONGUE, inside * ellipse(bot[0], (r[1] + bot[1]) / 2 + 10, (r[0] - l[0]) * .28, 18, 8))
    if teeth: over(img, TEETH, poly_fill(np.vstack([up, bezier(r, (top[0], top[1] + 34), l, 48)])) * inside)
    over(img, LIP, stroke(bezier((l[0] + 8, l[1] + 4), (bot[0], bot[1] + 10), (r[0] - 8, r[1] + 4)), lip, 5)); over(img, LIP * .92, stroke(bezier((l[0] + 2, l[1] - 1), (top[0], top[1] - 6), (r[0] - 2, r[1] - 1)), lip * .6, 3)); over(img, LID_LINE, stroke(up, 2.5, 1.2) * .6)
def laugh():
    f = []; brows_move(f, 0, -12, -8); brows_move(f, 1, -12, -8); img = warp(base, f)
    for e in EYES: shut(img, e)
    mouth(img, (402, 572), (616, 572), (510, 600), (510, 700), True, True, 15)
    for cx in (330, 690): over(img, (.95, .55, .52), ellipse(cx, 470, 56, 36, 30) * .22)
    img[..., 3] = soft(622); return img
def surprised():
    f = []; brows_move(f, 0, -26, 2); brows_move(f, 1, -26, 2)
    for e in EYES: f.append((*e['c'], 95, 70, 'scale', 1.08, 1.2))
    img = warp(base, f); mouth(img, (468, 604), (552, 604), (510, 572), (510, 668), False, True, 13); img[..., 3] = soft(612); return img
def smirk():
    f = []; brows_move(f, 0, 26, 4, dx_in=8); brows_move(f, 1, 26, 4, dx_in=-8)
    for e in EYES: f.append((e['c'][0], e['c'][1] + 14, 100, 60, 'scale', 1., .74))
    for k, s in (('l', 1), ('r', -1)): f.append((*MOUTH[k], 40, 34, 'move', s * 12, 13))
    img = warp(base, f)
    img[..., 3] = soft(606); return img
for n, fn in (('laugh', laugh), ('surprised', surprised), ('smirk', smirk)): save(fn(), f'{HERE}/face/face_{n}.png'); print('EXPR', n)
if os.environ.get('LOOK'):
    q = []
    for n in ('laugh', 'surprised', 'smirk'): i = load(f'{HERE}/face/face_{n}.png'); k = i[..., 3:]; o = base.copy(); o[..., :3] = base[..., :3] * (1 - k) + i[..., :3] * k; o[..., 3] = 1; q.append(o[150:780, 200:830])
    s = np.concatenate(q, 1); im = bpy.data.images.new('l', s.shape[1], s.shape[0]); im.pixels = s[::-1].ravel(); im.filepath_raw = os.environ['LOOK']; im.file_format = 'PNG'; im.save()
