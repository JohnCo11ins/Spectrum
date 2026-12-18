"""
Violet's face, step 2: the three expressions from John's sheet, painted onto her own face
(face/face_default.png, from face_bake.py) so they match the model exactly.

  blender -b --python face_expr.py

Writes face/face_<name>.png (1024, RGBA). Alpha is 1 over the brows, eyes and mouth and fades
out around them, so the face mask blends into the body's own face.

  laugh      eyes squeezed shut in happy arcs, brows up, big open smile with the top teeth
  surprised  eyes wide, brows high, a small open "o" mouth
  smirk      eyes narrowed, her left brow down and in, the other up, her left mouth corner up

Coordinates are pixels in the 1024 front picture, x right, y down.
"""
import bpy, os
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
N = 1024


def load(path):
    im = bpy.data.images.load(path)
    a = np.array(im.pixels[:], np.float32).reshape(im.size[1], im.size[0], 4)[::-1].copy()
    bpy.data.images.remove(im)
    return a


def save(a, path):
    im = bpy.data.images.new('o', a.shape[1], a.shape[0], alpha=True)
    im.pixels = np.clip(a[::-1], 0, 1).ravel()
    im.filepath_raw = path; im.file_format = 'PNG'; im.save()
    bpy.data.images.remove(im)


Y, X = np.mgrid[0:N, 0:N].astype(np.float32)


def smooth(e0, e1, d):
    t = np.clip((d - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


def ellipse(cx, cy, rx, ry, feather=2.0, rot=0.0):
    c, s = np.cos(rot), np.sin(rot)
    dx, dy = X - cx, Y - cy
    u, v = (dx * c + dy * s) / rx, (-dx * s + dy * c) / ry
    r = np.sqrt(u * u + v * v)
    return 1 - smooth(1 - feather / min(rx, ry), 1 + feather / min(rx, ry), r)


def bezier(p0, p1, p2, n=64):
    t = np.linspace(0, 1, n)[:, None]
    return (1 - t) ** 2 * np.array(p0) + 2 * (1 - t) * t * np.array(p1) + t * t * np.array(p2)


def seg_dist(pts, margin=40):
    """Distance from pixels near a polyline to it, and the position t (0..1) along it."""
    pts = np.asarray(pts, np.float32)
    best = np.full((N, N), 1e9, np.float32); tt = np.zeros((N, N), np.float32)
    x0, y0 = int(max(0, pts[:, 0].min() - margin)), int(max(0, pts[:, 1].min() - margin))
    x1, y1 = int(min(N, pts[:, 0].max() + margin)), int(min(N, pts[:, 1].max() + margin))
    Xs, Ys = X[y0:y1, x0:x1], Y[y0:y1, x0:x1]
    b, T = best[y0:y1, x0:x1], tt[y0:y1, x0:x1]
    L = len(pts) - 1
    for i in range(L):
        a, c = pts[i], pts[i + 1]
        ab = c - a; l2 = float(ab @ ab) or 1e-6
        t = np.clip(((Xs - a[0]) * ab[0] + (Ys - a[1]) * ab[1]) / l2, 0, 1)
        d = np.hypot(Xs - (a[0] + t * ab[0]), Ys - (a[1] + t * ab[1]))
        m = d < b
        b[m] = d[m]; T[m] = (i + t[m]) / L
    return best, tt


def stroke(pts, w0, w1=None, taper=True):
    """Coverage of a stroke along pts, width w0 in the middle tapering to w1 at the ends."""
    d, t = seg_dist(pts)
    w1 = w0 * 0.25 if w1 is None else w1
    w = w1 + (w0 - w1) * (np.sin(np.pi * t) if taper else 1)
    return 1 - smooth(w * 0.5 - 0.8, w * 0.5 + 0.8, d)


def poly_fill(pts):
    """Antialiased fill of a closed polygon (even-odd), 4x4 supersampled, inside its box only."""
    P = np.asarray(pts, np.float32)
    acc = np.zeros((N, N), np.float32)
    x0, y0 = int(max(0, P[:, 0].min() - 2)), int(max(0, P[:, 1].min() - 2))
    x1, y1 = int(min(N, P[:, 0].max() + 3)), int(min(N, P[:, 1].max() + 3))
    Xs, Ys = X[y0:y1, x0:x1], Y[y0:y1, x0:x1]
    a = acc[y0:y1, x0:x1]
    for oy in (0.125, 0.375, 0.625, 0.875):
        for ox in (0.125, 0.375, 0.625, 0.875):
            px, py = Xs + ox, Ys + oy
            inside = np.zeros(px.shape, bool)
            for i in range(len(P)):
                (xa, ya), (xb, yb) = P[i], P[(i + 1) % len(P)]
                cond = (ya > py) != (yb > py)
                xint = xa + (py - ya) * (xb - xa) / ((yb - ya) if yb != ya else 1e-6)
                inside ^= cond & (px < xint)
            a += inside
    return acc / 16


def over(img, color, cov):
    c = np.array(color, np.float32)[None, None, :3]
    img[..., :3] = img[..., :3] * (1 - cov[..., None]) + c * cov[..., None]


def inpaint(img, mask, axes=(0, 1), blur=6, hblur=0):
    """Fill masked pixels from the skin around them: row and column interpolation, then blur."""
    out = img.copy()
    m = mask > 0.5
    h = v = None
    for axis in axes:
        a = img if axis == 0 else img.transpose(1, 0, 2)
        mm = m if axis == 0 else m.T
        res = a.copy()
        for r in np.where(mm.any(1))[0]:
            row = mm[r]; idx = np.where(~row)[0]
            if len(idx) < 2: continue
            for ch in range(3):
                res[r, row, ch] = np.interp(np.where(row)[0], idx, a[r, idx, ch])
        if axis == 1: res = res.transpose(1, 0, 2)
        if axis == 0: h = res
        else: v = res
    fill = (h + v) / 2 if h is not None and v is not None else (h if h is not None else v)
    for _ in range(blur):  # soften the cross pattern
        fill = (fill + np.roll(fill, 3, 0) + np.roll(fill, -3, 0) + np.roll(fill, 3, 1) + np.roll(fill, -3, 1)) / 5
    for _ in range(hblur):  # horizontal only: hides column streaks of a vertical fill
        fill = (fill + np.roll(fill, 4, 1) + np.roll(fill, -4, 1)) / 3
    k = np.clip(mask, 0, 1)[..., None]
    out[..., :3] = img[..., :3] * (1 - k) + fill[..., :3] * k
    return out


def warp(img, fields):
    """Backward warp: each field is (cx, cy, sigma, fn(dx, dy) -> displacement)."""
    DX = np.zeros((N, N), np.float32); DY = np.zeros((N, N), np.float32)
    for cx, cy, sx, sy, kind, a, b in fields:
        w = np.exp(-(((X - cx) / sx) ** 2 + ((Y - cy) / sy) ** 2))
        if kind == 'move':
            DX += w * a; DY += w * b
        else:  # 'scale': a horizontal, b vertical, about the centre
            DX += w * (X - cx) * (1 - 1 / a); DY += w * (Y - cy) * (1 - 1 / b)
    sx_, sy_ = np.clip(X - DX, 0, N - 1.001), np.clip(Y - DY, 0, N - 1.001)
    x0, y0 = sx_.astype(int), sy_.astype(int); fx, fy = sx_ - x0, sy_ - y0
    out = img.copy()
    for ch in range(4):
        c = img[..., ch]
        out[..., ch] = (c[y0, x0] * (1 - fx) * (1 - fy) + c[y0, x0 + 1] * fx * (1 - fy)
                        + c[y0 + 1, x0] * (1 - fx) * fy + c[y0 + 1, x0 + 1] * fx * fy)
    return out


# --- her face, measured on face_default.png ---------------------------------------------------
EYES = [dict(c=(338, 318), l=(232, 312), r=(432, 322)), dict(c=(684, 318), l=(598, 322), r=(796, 306))]
BROWS = [((322, 196), (455, 208)), ((585, 205), (720, 188))]
MOUTH = dict(l=(372, 545), r=(642, 548), c=(507, 568))
LASH = (0.08, 0.05, 0.10)
LID_LINE = (0.16, 0.08, 0.12)
INSIDE = (0.32, 0.07, 0.11)
TONGUE = (0.78, 0.38, 0.42)
TEETH = (0.97, 0.95, 0.93)

base = load(os.path.join(HERE, 'face', 'face_default.png'))
SKIN = base[400, 420, :3].copy()
LIP = base[595, 507, :3].copy()


def alpha_mask():
    m = np.maximum(ellipse(510, 262, 330, 125, 22), ellipse(507, 592, 200, 100, 18))
    return m


def closed_eye(img, e, arc=34, lash=True):
    (lx, ly), (rx, ry), (cx, cy) = e['l'], e['r'], e['c']
    hole = ellipse(cx, cy - 10, (rx - lx) / 2 + 30, 86, 8)
    img[:] = inpaint(img, hole, axes=(1,), blur=4, hblur=60)
    mid = ((lx + rx) / 2, min(ly, ry) - arc)
    pts = bezier((lx + 10, ly + 16), mid, (rx - 10, ry + 16))
    crease = bezier((lx + 24, ly - 2), (mid[0], mid[1] - 26), (rx - 24, ry - 2))
    over(img, SKIN * 0.9, stroke(crease, 8, 2) * 0.3)
    over(img, LID_LINE, stroke(pts, 15, 4))
    over(img, LASH, stroke(pts, 10, 3))
    if lash:  # three lashes off the outer end
        outer = (lx + 6, ly + 14) if lx < 400 else (rx - 6, ry + 14)
        s = -1 if lx < 400 else 1
        for k, (dx, dy) in enumerate(((s * 26, -14), (s * 30, -2), (s * 24, 10))):
            p = np.array([[outer[0] - s * k * 8, outer[1] - k * 3], [outer[0] - s * k * 8 + dx, outer[1] - k * 3 + dy]], np.float32)
            over(img, LASH, stroke(p, 5, 1.5))
    # The cheek pushes up under a laughing eye.
    over(img, SKIN * 0.97 + np.array([0.03, -0.02, -0.02]), ellipse(cx, cy + 62, 80, 22, 20) * 0.35)


def mouth_shape(img, l, r, top_mid, bot_mid, teeth=True, tongue=True):
    hole = ellipse(MOUTH['c'][0], MOUTH['c'][1] + 12, 190, 78, 6)
    img[:] = inpaint(img, hole)
    up = bezier(l, top_mid, r, 48)
    lo = bezier(r, bot_mid, l, 48)
    shape = np.vstack([up, lo])
    inside = poly_fill(shape)
    over(img, INSIDE, inside)
    if tongue:
        over(img, TONGUE, inside * ellipse(bot_mid[0], bot_mid[1] - 10, (r[0] - l[0]) * 0.3, 26, 10))
    if teeth:
        band = poly_fill(np.vstack([up, bezier(r, (top_mid[0], top_mid[1] + 40), l, 48)]))
        over(img, TEETH, band * inside)
        over(img, (0.85, 0.82, 0.82), stroke(bezier(l, (top_mid[0], top_mid[1] + 34), r), 2.5) * inside)
    # Lips: a fuller bottom lip, a thin top one, soft dark corners.
    over(img, LIP, stroke(bezier((l[0] + 14, l[1] + 6), (bot_mid[0], bot_mid[1] + 20), (r[0] - 14, r[1] + 6)), 22, 6))
    over(img, LIP * 0.9, stroke(bezier((l[0] + 4, l[1] - 2), (top_mid[0], top_mid[1] - 8), (r[0] - 4, r[1] - 2)), 11, 3))
    over(img, LID_LINE, stroke(up, 3, 1.5) * 0.6)
    for c in (l, r):
        over(img, INSIDE, ellipse(c[0], c[1], 7, 5, 3) * 0.6)


def brows_move(fields, which, dy_in, dy_out, dx_in=0):
    (ax, ay), (bx, by) = BROWS[which]
    inner, outer = ((bx, by), (ax, ay)) if which == 0 else ((ax, ay), (bx, by))
    fields.append((inner[0], inner[1], 55, 55, 'move', dx_in, dy_in))
    fields.append(((ax + bx) / 2, (ay + by) / 2, 60, 55, 'move', 0, (dy_in + dy_out) / 2))
    fields.append((outer[0], outer[1], 55, 55, 'move', 0, dy_out))


def laugh():
    img = base.copy()
    f = []
    brows_move(f, 0, -16, -10); brows_move(f, 1, -16, -10)
    img = warp(img, f)
    for e in EYES:
        closed_eye(img, e)
    l, r = (350, 528), (664, 530)
    mouth_shape(img, l, r, (507, 556), (507, 655))
    # Rosier cheeks.
    for cx in (300, 722):
        over(img, (0.93, 0.55, 0.55), ellipse(cx, 420, 70, 45, 40) * 0.25)
    img[..., 3] = alpha_mask()
    return img


def surprised():
    img = base.copy()
    f = []
    brows_move(f, 0, -42, -30); brows_move(f, 1, -42, -30)
    for e in EYES:
        f.append((e['c'][0], e['c'][1], 150, 95, 'scale', 1.16, 1.4))
    img = warp(img, f)
    mouth_shape(img, (452, 588), (562, 588), (507, 528), (507, 660), teeth=False, tongue=False)
    img[..., 3] = alpha_mask()
    return img


def smirk():
    img = base.copy()
    f = []
    brows_move(f, 1, 24, 4, dx_in=-10)    # her left brow (screen right): down and in
    brows_move(f, 0, -12, -18)            # the other: up a little
    for e in EYES:  # narrowed: squash toward a line just below the centre
        f.append((e['c'][0], e['c'][1] + 14, 150, 70, 'scale', 1.0, 0.66))
    f.append((MOUTH['r'][0], MOUTH['r'][1], 75, 60, 'move', 16, -40))   # her left corner up
    f.append((MOUTH['l'][0], MOUTH['l'][1], 50, 35, 'move', -4, 6))
    img = warp(img, f)
    # Heavy upper lids over the narrowed eyes.
    for e in EYES:
        (lx, ly), (rx, ry), (cx, cy) = e['l'], e['r'], e['c']
        over(img, SKIN * 0.88, stroke(bezier((lx + 20, ly - 22), (cx, cy - 52), (rx - 20, ry - 22)), 10, 2) * 0.35)
    over(img, (0.6, 0.36, 0.34), ellipse(MOUTH['r'][0] + 14, MOUTH['r'][1] - 22, 10, 6, 5) * 0.35)  # dimple
    img[..., 3] = alpha_mask()
    return img


for name, fn in (('laugh', laugh), ('surprised', surprised), ('smirk', smirk)):
    save(fn(), os.path.join(HERE, 'face', f'face_{name}.png'))
    print('EXPR', name)
d = base.copy(); d[..., 3] = alpha_mask()
save(d, os.path.join(HERE, 'face', 'face_smile.png'))
print('EXPR smile')
