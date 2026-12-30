"""Small painting helpers shared by the repaints (art/zapper, art/rival/coat.py): everything works on per-texel maps from roblox/posmaps.py."""
import numpy as np
def step(a, b, x): t = np.clip((x - a) / (b - a + 1e-12), 0, 1); return t * t * (3 - 2 * t)
def blur(a, r):
    if r < 1: return a
    k = np.exp(-np.arange(-2 * r, 2 * r + 1) ** 2 / (2 * r * r / 1.5)); k /= k.sum()
    for ax in (0, 1): a = np.apply_along_axis(lambda v: np.convolve(v, k, 'same'), ax, a)
    return a
def grow(img, on, n=24):
    """Carry the paint past the edge of every piece of the layout, so no seam shows when the picture shrinks."""
    img, on = img.copy(), on.copy()
    for _ in range(n):
        s = np.zeros_like(img); w = np.zeros(on.shape, np.float32)
        for d in ((1, 0), (-1, 0), (0, 1), (0, -1)): q = np.roll(on, d, (0, 1)); s += np.roll(img, d, (0, 1)) * q[..., None]; w += q
        new = ~on & (w > 0); img[new] = s[new] / w[new][:, None]; on |= new
    img[~on] = img[on].mean(0); return img
def noise3(P, scale, seed=0, octaves=4):
    """Smooth value noise in space, about 0..1."""
    rng = np.random.default_rng(seed); T = rng.random((32, 32, 32)).astype(np.float32); out = 0; amp = 1; tot = 0
    for _ in range(octaves):
        q = P * scale; i = np.floor(q).astype(int); f = q - i; f = f * f * (3 - 2 * f); v = 0
        for a in (0, 1):
            for b in (0, 1):
                for c in (0, 1): v = v + T[(i[..., 0] + a) % 32, (i[..., 1] + b) % 32, (i[..., 2] + c) % 32] * np.abs(1 - a - f[..., 0]) * np.abs(1 - b - f[..., 1]) * np.abs(1 - c - f[..., 2])
        out = out + v * amp; tot += amp; amp *= .5; scale = np.asarray(scale) * 2.03
    return out / tot
def big(a, S):
    """Bilinear resize to S x S."""
    h, w = a.shape[:2]; y = np.clip((np.arange(S) + .5) * h / S - .5, 0, h - 1); x = np.clip((np.arange(S) + .5) * w / S - .5, 0, w - 1); y0, x0 = y.astype(int), x.astype(int); y1, x1 = np.minimum(y0 + 1, h - 1), np.minimum(x0 + 1, w - 1); fy, fx = (y - y0)[:, None, None], (x - x0)[None, :, None]
    return (a[y0][:, x0] * (1 - fy) + a[y1][:, x0] * fy) * (1 - fx) + (a[y0][:, x1] * (1 - fy) + a[y1][:, x1] * fy) * fx
