"""
Tiling painted materials for Cluckstorm's buildings and props (object overhaul, phase 2).

Run: blender -b --python art/props/tex.py -- [names...]
Writes art/props/out/<name>_color.png, _normal.png, _rough.png (1024 square, seamless).

Style (phase 1 style guide): stylised and hand-painted rather than photographic. Broad, soft
colour shifts; every board, shingle or stone a slightly different shade; a light bevel
highlight painted on top edges and a dark crease in every gap, so shapes read from far away;
wear on edges, never noise everywhere. Heights drive the normal map so lighting agrees with
the paint.
"""
import sys, os, math
import numpy as np

N = 1024
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'out')
rng = np.random.default_rng(7)

# ------------------------------------------------------------------ tileable noise
def noise(cells, seed, octaves=1, persistence=0.5):
    """Periodic value noise in [0,1], `cells` lattice cells across the tile (tiles seamlessly)."""
    r = np.random.default_rng(seed)
    out = np.zeros((N, N))
    amp, total = 1.0, 0.0
    for o in range(octaves):
        c = cells * (2 ** o)
        lat = r.random((c, c))
        u = np.arange(N) * c / N
        i0 = np.floor(u).astype(int) % c
        i1 = (i0 + 1) % c
        f = u - np.floor(u)
        f = f * f * (3 - 2 * f)
        a = lat[np.ix_(i0, i0)]; b = lat[np.ix_(i0, i1)]
        cc = lat[np.ix_(i1, i0)]; d = lat[np.ix_(i1, i1)]
        fy = f[:, None]; fx = f[None, :]
        out += amp * ((a * (1 - fx) + b * fx) * (1 - fy) + (cc * (1 - fx) + d * fx) * fy)
        total += amp; amp *= persistence
    return out / total

def stretched(cx, cy, seed, octaves=3):
    """Noise with different cell counts across and down (grain along boards)."""
    r = np.random.default_rng(seed)
    out = np.zeros((N, N)); amp = 1; total = 0
    for o in range(octaves):
        ax, ay = cx * 2 ** o, cy * 2 ** o
        lat = r.random((ay, ax))
        v = np.arange(N) * ay / N; u = np.arange(N) * ax / N
        y0 = np.floor(v).astype(int) % ay; y1 = (y0 + 1) % ay
        x0 = np.floor(u).astype(int) % ax; x1 = (x0 + 1) % ax
        fy = v - np.floor(v); fx = u - np.floor(u)
        fy = (fy * fy * (3 - 2 * fy))[:, None]; fx = (fx * fx * (3 - 2 * fx))[None, :]
        a = lat[np.ix_(y0, x0)]; b = lat[np.ix_(y0, x1)]; c = lat[np.ix_(y1, x0)]; d = lat[np.ix_(y1, x1)]
        out += amp * ((a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy)
        total += amp; amp *= 0.5
    return out / total

def blur(a, r):
    """Box blur that wraps (keeps tiling)."""
    for axis in (0, 1):
        acc = np.zeros_like(a)
        for k in range(-r, r + 1): acc += np.roll(a, k, axis=axis)
        a = acc / (2 * r + 1)
    return a

def normal_from_height(h, strength):
    dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * strength
    dy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * strength
    n = np.stack([-dx, dy, np.ones_like(h)], -1)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    return n * 0.5 + 0.5

def rgb(hexs):
    hexs = hexs.lstrip('#'); return np.array([int(hexs[i:i + 2], 16) / 255 for i in (0, 2, 4)])

def lerp(a, b, t):
    t = np.asarray(t)[..., None] if np.ndim(t) else t
    return a * (1 - t) + b * t

def write_png(path, data):
    """8-bit RGB PNG from floats in [0,1] (top row first), without needing an image library."""
    import zlib, struct
    a = (np.clip(data, 0, 1) * 255 + 0.5).astype(np.uint8)
    h, w = a.shape[:2]
    raw = b''.join(b'\x00' + a[y].tobytes() for y in range(h))
    def chunk(t, d): return struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
    with open(path, 'wb') as f:
        f.write(b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 2, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(raw, 6)) + chunk(b'IEND', b''))

def save(name, color, normal, rough):
    os.makedirs(OUT, exist_ok=True)
    for suffix, data in (('color', color), ('normal', normal), ('rough', np.repeat(rough[..., None], 3, -1))):
        write_png(os.path.join(OUT, f'{name}_{suffix}.png'), data)
        # A half-size raw RGBA copy for previewing in Studio without uploading (preview.py).
        small = np.clip(data, 0, 1).reshape(N // 2, 2, N // 2, 2, 3).mean((1, 3))
        rgba = np.concatenate([small, np.ones((N // 2, N // 2, 1))], -1)
        os.makedirs(os.path.join(OUT, 'raw'), exist_ok=True)
        (rgba * 255 + 0.5).astype(np.uint8).tofile(os.path.join(OUT, 'raw', f'{name}_{suffix}.rgba'))
    print('wrote', name)

# ------------------------------------------------------------------ boards (barn walls)
def boards(name, base, boards_across=8, gap=0.012, seed=1, paint_wear=0.0, wear_color=None):
    """Vertical boards: one tile is `boards_across` boards wide and one board-length tall
    (with a butt joint at a random height per board)."""
    x = (np.arange(N) / N)[None, :].repeat(N, 0)
    y = (np.arange(N) / N)[:, None].repeat(N, 1)
    col = np.floor(x * boards_across).astype(int)
    fx = x * boards_across - col                      # 0..1 across each board
    r = np.random.default_rng(seed)
    shade = r.uniform(-1, 1, boards_across)[col]       # per-board tone
    joint = r.uniform(0, 1, boards_across)[col]        # height of the butt joint
    dj = np.minimum(np.abs(y - joint), 1 - np.abs(y - joint))
    w = gap * boards_across
    edge = np.minimum(fx, 1 - fx)                      # distance to a board's side, in boards
    groove = np.clip(1 - edge / w, 0, 1) ** 2          # 1 in the gap
    jointg = np.clip(1 - dj / 0.006, 0, 1) ** 2
    bevel = np.clip(1 - edge / (w * 3.5), 0, 1)        # rounded board edges
    grain = stretched(boards_across * 3, 2, seed + 10, 4)
    fine = stretched(boards_across * 24, 6, seed + 11, 2)
    knots = (noise(24, seed + 12) > 0.86).astype(float); knots = blur(knots, 3)
    big = noise(3, seed + 13, 3)
    h = 1 - 0.55 * groove - 0.3 * jointg - 0.25 * bevel ** 2 + 0.06 * (grain - 0.5) + 0.03 * (fine - 0.5) - 0.08 * knots
    c = base * (1 + 0.10 * shade[..., None] + 0.18 * (grain[..., None] - 0.5) + 0.10 * (big[..., None] - 0.5))
    c = c * (1 - 0.25 * knots[..., None])
    # Painted highlight on the board's left edge (light from the upper left) and dark creases.
    hl = np.clip(1 - np.abs(fx - w * 2.2) / (w * 1.4), 0, 1) * (1 - groove)
    c = c * (1 + 0.10 * hl[..., None])
    c = lerp(c, base * 0.18, np.clip(groove + jointg, 0, 1) * 0.9)
    rough = 0.82 + 0.1 * (grain - 0.5) + 0.1 * groove
    if paint_wear > 0:
        # Paint worn through to grey wood along edges and in patches.
        wood = rgb('8a7a66') * (0.8 + 0.4 * grain[..., None])
        worn = np.clip((noise(10, seed + 14, 4) - (1 - paint_wear)) * 6 + bevel * 0.9 - 0.4, 0, 1)
        c = lerp(c, wood if wear_color is None else wear_color, worn)
        rough = rough + 0.08 * worn
        h = h - 0.04 * worn
    save(name, c, normal_from_height(blur(h, 1), 6.0), rough)

# ------------------------------------------------------------------ shingles (roofs)
def shingles(name, base, rows=8, per_row=6, seed=3, moss=0.0):
    x = (np.arange(N) / N)[None, :].repeat(N, 0)
    y = (np.arange(N) / N)[:, None].repeat(N, 1)
    row = np.floor(y * rows).astype(int)
    fy = y * rows - row                               # 0 at a row's top (upslope), 1 at its butt
    r = np.random.default_rng(seed)
    offset = np.where(row % 2 == 0, 0.0, 0.5)
    widths = r.uniform(0.7, 1.3, (rows, per_row * 2))
    # Irregular shingle widths: cumulative positions per row, wrapped to the tile.
    xs = x * per_row + offset
    idx = np.floor(xs).astype(int)
    fx = xs - idx
    jitter = r.uniform(-0.18, 0.18, (rows, per_row + 2))
    split = 0.5 + jitter[row % rows, idx % (per_row + 2)]
    sub = np.where(fx < split, 0, 1)
    fxs = np.where(fx < split, fx / split, (fx - split) / (1 - split))
    key = (row * 97 + idx * 13 + sub * 5) % 1000
    shade = np.random.default_rng(seed + 1).uniform(-1, 1, 1000)[key]
    side = np.minimum(fxs, 1 - fxs)
    gap = np.clip(1 - side / 0.05, 0, 1) ** 2 * (fy > 0.15)
    butt = np.clip((fy - 0.82) / 0.18, 0, 1)          # shadow under the next row's edge
    grain = stretched(per_row * 6, rows * 1, seed + 2, 3)
    h = 0.35 + 0.65 * fy - 0.6 * gap - 0.9 * butt ** 3 + 0.05 * (grain - 0.5)
    c = base * (1 + 0.16 * shade[..., None] + 0.2 * (grain[..., None] - 0.5))
    c = c * (1 + 0.12 * fy[..., None])                # thicker butt catches light
    c = lerp(c, base * 0.15, np.clip(gap * 0.9 + butt ** 2 * 0.85, 0, 1))
    if moss > 0:
        m = np.clip((noise(6, seed + 4, 4) - (1 - moss)) * 5, 0, 1) * (1 - gap)
        c = lerp(c, rgb('5d6b2e') * (0.8 + 0.4 * grain[..., None]), m * 0.8)
    rough = 0.85 + 0.08 * (grain - 0.5)
    save(name, c, normal_from_height(blur(h, 1), 5.0), rough)

# ------------------------------------------------------------------ painted trim
def trim(name, base, seed=5):
    grain = stretched(4, 1, seed, 4)
    chips = np.clip((noise(14, seed + 1, 4) - 0.72) * 8, 0, 1)
    dirt = noise(4, seed + 2, 3)
    wood = rgb('7d6a55')
    c = base * (0.94 + 0.08 * (grain[..., None] - 0.5) - 0.06 * (dirt[..., None] - 0.5))
    c = lerp(c, wood * (0.8 + 0.4 * grain[..., None]), chips)
    h = 1 - 0.15 * chips + 0.02 * (grain - 0.5)
    rough = 0.6 + 0.25 * chips
    save(name, c, normal_from_height(blur(h, 1), 4.0), rough)

# ------------------------------------------------------------------ fieldstone (footings, walls)
def stone(name, base, cells=6, seed=9, mortar=rgb('8c8476')):
    """Rounded fieldstones in mortar, from a tiling Worley (cell) pattern."""
    r = np.random.default_rng(seed)
    pts = 0.2 + 0.6 * r.random((cells * cells, 2))
    gx, gy = np.meshgrid(np.arange(cells), np.arange(cells))
    pts = (pts + np.stack([gx.ravel(), gy.ravel()], -1)) / cells
    tones = r.uniform(-1, 1, len(pts))
    yy, xx = np.mgrid[0:N, 0:N] / N
    d1 = np.full((N, N), 9.0); d2 = np.full((N, N), 9.0); idx = np.zeros((N, N), int)
    for i, (px, py) in enumerate(pts):
        for ox in (-1, 0, 1):
            for oy in (-1, 0, 1):
                d = np.sqrt((xx - px - ox) ** 2 + (yy - py - oy) ** 2)
                closer = d < d1
                d2 = np.where(closer, d1, np.minimum(d2, d))
                idx = np.where(closer, i, idx)
                d1 = np.where(closer, d, d1)
    edge = (d2 - d1) * cells                           # 0 on the boundary between stones
    dome = np.clip(edge / 0.35, 0, 1)
    dome = np.sqrt(dome)
    mort = np.clip(1 - edge / 0.12, 0, 1)
    rough_n = noise(32, seed + 1, 3)
    big = noise(4, seed + 2, 3)
    h = dome * (0.85 + 0.15 * rough_n) - 0.2 * mort
    c = base * (1 + 0.25 * tones[idx][..., None] + 0.15 * (rough_n[..., None] - 0.5) + 0.1 * (big[..., None] - 0.5))
    c = c * (0.75 + 0.3 * dome[..., None])
    c = lerp(c, mortar * (0.8 + 0.3 * rough_n[..., None]), mort)
    c = lerp(c, mortar * 0.35, np.clip(mort * (1 - mort) * 4, 0, 1) * 0.5)
    rough = 0.9 - 0.1 * dome
    save(name, c, normal_from_height(blur(h, 1), 7.0), rough)

def grime(name):
    v = (np.arange(N) / N)[:, None].repeat(N, 1)          # 0 at the top of the strip, 1 at the ground
    splash = noise(12, 31, 4)
    streak = stretched(40, 2, 32, 3)
    a = np.clip((v - 0.25) * 1.5 + (splash - 0.5) * 0.7 + (streak - 0.5) * 0.4, 0, 1) ** 1.4
    c = np.stack([np.full((N, N), 0.23), np.full((N, N), 0.17), np.full((N, N), 0.11)], -1) * (0.8 + 0.4 * splash[..., None])
    os.makedirs(OUT, exist_ok=True)
    write_png(os.path.join(OUT, f'{name}_color.png'), c)
    write_png(os.path.join(OUT, f'{name}_alpha.png'), np.repeat(a[..., None], 3, -1))
    write_png(os.path.join(OUT, f'{name}_normal.png'), np.full((N, N, 3), (0.5, 0.5, 1.0)))
    write_png(os.path.join(OUT, f'{name}_rough.png'), np.full((N, N, 3), 0.95))
    print('wrote', name)

LIBRARY = {
    'grime': lambda: grime('grime'),
    'barn_red': lambda: boards('barn_red', rgb('8a2a20'), 8, seed=1, paint_wear=0.3),
    'trim_white': lambda: trim('trim_white', rgb('ece4d2')),
    'shingle_wood': lambda: shingles('shingle_wood', rgb('5a4636'), seed=3, moss=0.25),
    'fieldstone': lambda: stone('fieldstone', rgb('9a948a')),
    'boards_raw': lambda: boards('boards_raw', rgb('a0835f'), 8, seed=2),
    'iron': lambda: trim('iron', rgb('3b3631'), seed=21),
    'glass': lambda: trim('glass', rgb('7f98a0'), seed=22),
    'brass': lambda: trim('brass', rgb('b08a3c'), seed=23),
}

if __name__ == '__main__':
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    for name in (argv or LIBRARY.keys()): LIBRARY[name]()
