"""
Closed eyes for the three people, so they can blink (launch audit, last art). Painted on each hero's own front picture
(face/face_default.png from face_bake.py) with the brushes of art/violet/face_expr.py; see-through everywhere but the eyes.

  blender -b --python art/roblox/blink.py        -> art/{violet,celeste,rival}/face/face_blink.png
"""
import os
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
src = open(ROOT + '/violet/face_expr.py').read().split('# --- her face, measured')[0]
exec(compile(src.replace('os.path.dirname(os.path.abspath(__file__))', repr(ROOT)), 'brushes', 'exec'))
# per eye: outer corner, inner corner, how far the lid line hangs, the patch that hides the open eye (cx, cy, rx, ry, turn)
WHO = {
    'violet': dict(lash=(.08, .05, .10), w=13, lashes=3, eyes=[((244, 316), (426, 334), 34, (332, 300, 130, 78, 0)), ((786, 312), (602, 334), 34, (694, 298, 130, 78, 0))]),
    'celeste': dict(lash=(.16, .09, .08), w=10, lashes=3, eyes=[((312, 372), (432, 398), 28, (368, 370, 92, 68, .1)), ((728, 366), (584, 398), 28, (656, 368, 100, 68, -.1))]),
    'rival': dict(lash=(.07, .06, .07), w=9, lashes=0, eyes=[((300, 318), (424, 340), 18, (362, 334, 82, 34, .12)), ((716, 312), (592, 340), 18, (654, 332, 82, 34, -.12))]),
}
for who, d in WHO.items():
    d['skin'] = lambda im: im[330:350, 500:520, :3].mean((0, 1))
    img = load(f'{ROOT}/{who}/face/face_default.png'); a = np.zeros((N, N), np.float32)
    for (ox, oy), (ix, iy), sag, (cx, cy, rx, ry, rot) in d['eyes']:
        hole = ellipse(cx, cy, rx, ry, 8, rot)
        ref = img[int(cy + ry + 14), int(cx), :3] * .45 + d['skin'](img) * .55  # the cheek under the eye and the bridge between them
        img[:] = inpaint(img, hole, axes=(1,), blur=6, hblur=50)
        lid = ellipse(cx, cy, rx * .92, ry * .92, 14, rot)
        img[..., :3] = img[..., :3] * (1 - lid[..., None] * .75) + ref * np.array([.975, .955, .955], np.float32) * lid[..., None] * .75
        mid = ((ox + ix) / 2, max(oy, iy) + sag); pts = bezier((ox, oy), mid, (ix, iy))
        crease = bezier((ox, oy - sag * .9), (mid[0], mid[1] - sag * 2.1), (ix, iy - sag * .8))
        over(img, ref * .80, stroke(crease, 7, 2) * .45); over(img, ref * .72, stroke(pts, d['w'] * 2.4, 5) * .30)
        over(img, d['lash'], stroke(pts, d['w'], 3)); s = -1 if ox < ix else 1
        for k in range(d['lashes']):
            q = pts[4 + k * 7]; over(img, d['lash'], stroke(np.array([q, q + np.array([s * (20 - 4 * k), 9 + 4 * k])], np.float32), 5, 1.5))
        a = np.maximum(a, ellipse(cx, cy + 4, rx, ry + 4, 10, rot))
    img[..., 3] = a; save(img, f'{ROOT}/{who}/face/face_blink.png')
    b = load(f'{ROOT}/{who}/face/face_default.png'); b[..., :3] = b[..., :3] * (1 - a[..., None]) + img[..., :3] * a[..., None]; b[..., 3] = 1; save(b[130:680, 150:880], f'{os.environ.get("LOOK", "/tmp")}/blink_{who}.png'); print('BLINK', who)
