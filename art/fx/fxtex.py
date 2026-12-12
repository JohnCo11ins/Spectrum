"""
Effect textures (object overhaul 11): hand-painted particle and beam images for weapons, impacts,
movement and weather, replacing Roblox's stock particle set (the same grey smoke and orange
starburst every Roblox game uses). Painted to match the props: soft shapes with a light top and
a shaded underside, a little texture, warm whites rather than pure ones. Particles are tinted in
the game, so most are drawn near white with the shape and shading in the brightness and alpha.

    python3 fxtex.py            # writes every image to out/
    python3 fxtex.py smoke      # just one

Each is an RGBA PNG uploaded as an image (not through the 3D importer, which loses soft alpha).
"""
import os, sys, zlib, struct
import numpy as np

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'out')


def write_rgba(path, rgb, a):
    px = np.concatenate([np.clip(rgb, 0, 1), np.clip(a, 0, 1)[..., None]], -1)
    px = (px * 255 + 0.5).astype(np.uint8)
    h, w = px.shape[:2]
    raw = b''.join(b'\x00' + px[y].tobytes() for y in range(h))
    def chunk(t, d): return struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
    with open(path, 'wb') as f:
        f.write(b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 6, 0, 0, 0))
                + chunk(b'IDAT', zlib.compress(raw, 9)) + chunk(b'IEND', b''))


def grid(n):
    y, x = np.mgrid[0:n, 0:n] / (n - 1)
    return x * 2 - 1, y * 2 - 1  # -1..1, y down


def blur(a, r):
    if r < 1: return a
    k = np.exp(-np.linspace(-2.5, 2.5, 2 * r + 1) ** 2); k /= k.sum()
    for axis in (0, 1):
        a = np.apply_along_axis(lambda v: np.convolve(np.pad(v, r, mode='edge'), k, 'valid'), axis, a)
    return a


def field(n, seed, scales=((4, 1.0), (9, 0.5), (20, 0.25))):
    """Smooth random field in [0,1]: value noise with `cells` lattice cells across, at a few sizes."""
    r = np.random.default_rng(seed)
    out = np.zeros((n, n))
    tot = 0
    for size, w in scales:
        c = max(2, size)
        lat = r.random((c + 3, c + 3))
        u = np.linspace(1, c + 1, n)
        i = np.floor(u).astype(int); f = u - i; f = f * f * (3 - 2 * f)
        a = lat[np.ix_(i, i)] * (1 - f)[:, None] * (1 - f)[None] + lat[np.ix_(i + 1, i)] * f[:, None] * (1 - f)[None] \
            + lat[np.ix_(i, i + 1)] * (1 - f)[:, None] * f[None] + lat[np.ix_(i + 1, i + 1)] * f[:, None] * f[None]
        out += a * w; tot += w
    return out / tot


def smoothstep(e0, e1, v):
    t = np.clip((v - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


def puff(n, seed, lobes, grain=0.25, light=(-0.45, -0.6)):
    """A cartoon cloud puff: overlapping round lobes, lit from the top left, with a soft rim."""
    x, y = grid(n)
    r = np.random.default_rng(seed)
    dens = np.zeros((n, n))
    shade = np.zeros((n, n))
    for cx, cy, rad in lobes:
        d = np.sqrt((x - cx) ** 2 + (y - cy) ** 2) / rad
        body = smoothstep(1.0, 0.3, d)
        dens = np.maximum(dens, body)
        # Each lobe lit on its upper left: a sphere-ish normal from the lobe centre.
        nz = np.sqrt(np.clip(1 - np.clip(d, 0, 1) ** 2, 0, 1))
        lit = np.clip(((x - cx) / rad * light[0] + (y - cy) / rad * light[1]) + nz * 0.7, 0, 1)
        shade = np.where(body > 0.02, np.maximum(shade, lit * body), shade)
    f = field(n, seed + 7)
    edge = dens * (1 - grain + grain * f * 2)
    a = smoothstep(0.05, 0.75, edge)
    tone = 0.7 + 0.3 * np.clip(shade, 0, 1)
    return tone, a


def smoke(n=512):
    lobes = [(-0.28, 0.12, 0.42), (0.22, 0.18, 0.44), (0.0, -0.18, 0.46), (-0.4, -0.1, 0.3), (0.42, -0.08, 0.3), (0.05, 0.38, 0.32)]
    tone, a = puff(n, 11, lobes)
    rgb = np.stack([tone, tone * 0.985, tone * 0.96], -1)
    return rgb, a * 0.92


def dust(n=256):
    """Earthy dust: a lumpier, grainier puff that breaks up at the edge (footsteps, landings)."""
    lobes = [(-0.25, 0.1, 0.4), (0.25, 0.12, 0.38), (0.0, -0.2, 0.42), (-0.45, 0.25, 0.25), (0.48, 0.28, 0.24)]
    tone, a = puff(n, 23, lobes, grain=0.55)
    f = field(n, 29, ((5, 1.0), (12, 0.5)))
    a = a * (0.55 + 0.45 * smoothstep(0.3, 0.7, f)) ** (1.0 + (1 - a))
    rgb = np.stack([tone, tone * 0.93, tone * 0.82], -1)
    return rgb, a * 0.85


def core(n=256):
    """The flash of a shot or pop: a hot white middle in a soft round glow with short rays."""
    x, y = grid(n)
    d = np.sqrt(x * x + y * y)
    ang = np.arctan2(y, x)
    rays = 0.5 + 0.5 * np.cos(ang * 6 + 0.4)
    glow = np.exp(-(d / 0.42) ** 2)
    burst = np.exp(-(d / (0.5 + 0.3 * rays)) ** 2.5) * 0.6
    hot = np.exp(-(d / 0.16) ** 2)
    a = np.clip(glow * 0.85 + burst * 0.6 + hot, 0, 1) * smoothstep(1.0, 0.85, d)
    t = np.clip(hot * 1.2 + glow * 0.4, 0, 1)
    rgb = np.stack([np.ones_like(t), 0.86 + 0.14 * t, 0.6 + 0.4 * t], -1)
    return rgb, a


def ring(n=512):
    """A shockwave: a soft ring, brighter on its inner edge, a touch broken up."""
    x, y = grid(n)
    d = np.sqrt(x * x + y * y)
    f = field(n, 31, ((5, 1.0), (11, 0.4)))
    w = 0.09 + 0.04 * f
    a = np.exp(-((d - 0.78) / w) ** 2) * (0.75 + 0.25 * f)
    a += np.exp(-((d - 0.7) / 0.05) ** 2) * 0.35
    rgb = np.ones((n, n, 3))
    return rgb, np.clip(a, 0, 1) * smoothstep(1.0, 0.94, d)


def sparks(n=256):
    """One spark streak: a hot white head with a tail that cools and thins (particles stretch it)."""
    x, y = grid(n)
    # Along +x is the head.
    t = (x + 1) / 2
    width = 0.04 + 0.12 * t ** 2
    body = np.exp(-(y / width) ** 2) * smoothstep(0.0, 0.7, t) * smoothstep(1.0, 0.92, t)
    head = np.exp(-(((x - 0.72) / 0.18) ** 2 + (y / 0.14) ** 2))
    a = np.clip(body * 0.9 + head, 0, 1)
    heat = np.clip(head + t * 0.5, 0, 1)
    rgb = np.stack([np.ones_like(heat), 0.7 + 0.3 * heat, 0.35 + 0.65 * heat ** 2], -1)
    return rgb, a


def glint(n=256):
    """A twinkle: a four-point star with a soft halo and thin diagonal flares."""
    x, y = grid(n)
    d = np.sqrt(x * x + y * y)
    cross = np.exp(-(np.abs(x) / 0.035) ** 1.2) * np.exp(-(np.abs(y) / 0.8) ** 2) \
        + np.exp(-(np.abs(y) / 0.035) ** 1.2) * np.exp(-(np.abs(x) / 0.8) ** 2)
    u, v = (x + y) / np.sqrt(2), (x - y) / np.sqrt(2)
    diag = (np.exp(-(np.abs(u) / 0.02)) * np.exp(-(np.abs(v) / 0.35) ** 2)
            + np.exp(-(np.abs(v) / 0.02)) * np.exp(-(np.abs(u) / 0.35) ** 2)) * 0.45
    halo = np.exp(-(d / 0.22) ** 2)
    a = np.clip(cross + diag + halo, 0, 1) * smoothstep(1.0, 0.9, d)
    return np.ones((n, n, 3)), a


def feather(n=256):
    """A small downy feather: a curved quill with soft barbs, fluffier toward the base."""
    x, y = grid(n)
    # Curve the quill a little; feather points up (-y), base down.
    s = -y  # along the feather, -1 base .. 1 tip
    qx = 0.12 * (s ** 2 - 0.3)
    dx = x - qx
    half = 0.36 * np.sqrt(np.clip(1 - ((s - 0.05) / 0.88) ** 2, 0, 1)) * (0.75 + 0.25 * (1 - s) / 2)
    vane = smoothstep(1.0, 0.82, np.abs(dx) / np.maximum(half, 1e-3)) * (np.abs(s) < 0.93)
    # Barbs: fine diagonal lines running out from the quill.
    barbs = 0.88 + 0.12 * np.sin((s * 14 + np.abs(dx) * 12) * np.pi)
    f = field(n, 41, ((6, 1.0), (14, 0.5)))
    fluff = 1 - smoothstep(-0.2, -0.6, s) * 0.45 * (1 - f)
    notch = 1 - 0.85 * np.exp(-(((s - 0.15) / 0.06) ** 2 + ((dx - half * 0.7) / 0.08) ** 2))
    a = vane * barbs * fluff * notch
    quill = np.exp(-(dx / 0.015) ** 2) * (s > -0.98) * (s < 0.9)
    a = np.clip(np.maximum(a, quill), 0, 1)
    tone = 0.86 + 0.14 * np.clip(1 - np.abs(dx) / np.maximum(half, 1e-3), 0, 1)
    tone = np.where(quill > 0.5, 0.78, tone)
    rgb = np.stack([tone, tone * 0.985, tone * 0.95], -1)
    return rgb, blur(a, 1)


def drop(n=256):
    """A water drop for splashes and rain: a teardrop with a bright highlight and a darker rim."""
    x, y = grid(n)
    # Teardrop pointing up.
    yy = (-y + 0.15) / 0.8
    w = 0.55 * np.sqrt(np.clip((1 - yy) / 2, 0, 1)) * np.clip(1 + yy, 0, 1) ** 0.5
    inside = np.abs(x) / np.maximum(w, 1e-3)
    body = smoothstep(1.0, 0.85, inside) * (yy > -1) * (yy < 1)
    rim = smoothstep(0.55, 0.95, inside) * body
    hl = np.exp(-(((x + 0.12) / 0.07) ** 2 + ((y - 0.05) / 0.1) ** 2))
    a = np.clip(body * (0.6 + 0.35 * rim) + hl, 0, 1)
    tone = np.clip(0.8 + 0.2 * hl - 0.15 * rim, 0, 1)
    rgb = np.stack([tone * 0.9, tone * 0.97, tone], -1)
    return rgb, blur(a, 1)


def flake(n=128):
    """A snowflake: a soft six-armed star (it's tiny on screen, so softness over detail)."""
    x, y = grid(n)
    d = np.sqrt(x * x + y * y)
    ang = np.arctan2(y, x)
    arms = np.abs(np.cos(ang * 3)) ** 18
    a = np.exp(-(d / 0.25) ** 2) + arms * np.exp(-(d / 0.8) ** 2) * 0.8
    return np.ones((n, n, 3)), np.clip(a, 0, 1) * smoothstep(1.0, 0.85, d)


def chip(n=128):
    """A torn chip for confetti, eggshell, straw and splinters: an uneven five-sided scrap with
    a fold across it (one half a little darker), so it flickers as it tumbles. White for tinting."""
    x, y = grid(n)
    ang = np.arctan2(y, x)
    d = np.sqrt(x * x + y * y)
    # An uneven pentagon: five straight sides at uneven angles and distances, edges a little torn.
    sides = [(0.3, 0.72), (1.55, 0.6), (2.75, 0.7), (3.9, 0.58), (5.1, 0.66)]
    tear = 0.012 * np.sin(ang * 31) + 0.01 * np.sin(ang * 53 + 1) + 0.03 * (field(n, 78, ((16, 1.0),)) - 0.5)
    out = np.full_like(x, -1.0)
    for th, r in sides:
        out = np.maximum(out, (x * np.cos(th) + y * np.sin(th)) / r)
    a = smoothstep(1.0, 0.96, out + tear)
    fold = smoothstep(0.03, 0.07, x * 0.6 + y * 0.8)
    tone = (1.0 - 0.2 * fold) * (0.95 + 0.05 * field(n, 77, ((8, 1.0),)))
    return np.stack([tone, tone, tone * 0.98], -1), a


def streak(n=128):
    """A rain streak: a thin, soft vertical line, brightest in the middle, fading at both ends."""
    x, y = grid(n)
    a = np.exp(-(x / 0.07) ** 2) * np.clip(1 - np.abs(y) ** 2, 0, 1)
    return np.ones((n, n, 3)) * np.array([0.92, 0.96, 1.0]), a * 0.9


def flame(n=256):
    """A jetpack flame tongue: a teardrop of fire, white-hot at the root, orange at the edges,
    licking up into ragged tips. The game tints and fades it over its short life."""
    x, y = grid(n)
    s = -y  # -1 root (bottom) .. 1 tip (top)
    f = field(n, 91, ((5, 1.0), (11, 0.5)))
    width = 0.55 * np.clip(1 - s, 0, 2) ** 0.7 * np.clip(s + 1, 0, 1) ** 0.4
    lick = 0.18 * (f - 0.5) * (s + 1)
    inside = 1 - np.abs(x + lick * 0.6) / np.maximum(width, 1e-3)
    a = smoothstep(0.0, 0.35, inside) * smoothstep(-1.0, -0.8, s) * (1 - smoothstep(0.55, 1.0, s + 0.3 * (f - 0.5)))
    heat = np.clip(inside * 1.4 - (s + 1) * 0.35, 0, 1)
    rgb = np.stack([np.ones_like(heat), 0.55 + 0.45 * heat, 0.2 + 0.8 * heat ** 2], -1)
    return rgb, np.clip(a, 0, 1)


ALL = {'smoke': smoke, 'dust': dust, 'core': core, 'ring': ring, 'sparks': sparks, 'glint': glint,
       'feather': feather, 'drop': drop, 'flake': flake, 'chip': chip, 'streak': streak, 'flame': flame}

if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    for name in (sys.argv[1:] or ALL):
        rgb, a = ALL[name]()
        write_rgba(os.path.join(OUT, f'fx_{name}.png'), rgb, a)
        print('wrote', name)
