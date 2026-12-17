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

# ------------------------------------------------------------------ metals and concrete (silo, sheds)
def galv(name, base, waves=12, laps=2, seed=41):
    """Corrugated galvanised sheet: corrugations run across (along U), sheet laps with a row of
    bolts twice per tile, a spangled zinc mottle, darker oxidised patches and pin-points of rust."""
    yy, xx = np.mgrid[0:N, 0:N] / N
    wave = 0.5 + 0.5 * np.sin(yy * waves * 2 * np.pi)
    lap_d = np.abs(((yy * laps) % 1) - 0.5) * 2         # 1 at a lap line
    lap = np.clip((lap_d - 0.965) / 0.035, 0, 1)
    dy = np.abs(((yy * laps) % 1) - 0.5) / laps          # tile units to the nearest lap line
    dy = np.abs(dy - 0.5 / laps + 0.006)                   # bolts just below the lap edge
    dx = np.abs(((xx * 16) % 1) - 0.5) / 16
    bolts = np.clip(1 - np.hypot(dx, dy) / 0.0055, 0, 1) ** 0.7
    spang = noise(48, seed, 2); mott = noise(6, seed + 1, 4); patch = noise(3, seed + 2, 3)
    rust = np.clip((noise(20, seed + 3, 4) - 0.74) * 6, 0, 1)
    streak = stretched(30, 2, seed + 4, 3)
    h = 0.55 * wave + 0.25 * bolts - 0.15 * lap
    c = base * (0.9 + 0.12 * (spang[..., None] - 0.5) + 0.22 * (mott[..., None] - 0.5) - 0.18 * np.clip(patch[..., None] - 0.55, 0, 1))
    c = c * (0.86 + 0.22 * wave[..., None])             # crests catch light, troughs hold shade
    c = lerp(c, base * 0.45, lap * 0.6)
    c = lerp(c, rgb('5d5a55'), bolts * 0.7)
    c = lerp(c, rgb('7a4222') * (0.7 + 0.5 * streak[..., None]), np.clip(rust + bolts * 0.35, 0, 1) * 0.8)
    rough = 0.45 + 0.2 * mott + 0.3 * rust - 0.1 * wave
    save(name, c, normal_from_height(blur(h, 1), 5.0), rough)

def sheet(name, base, seed=51):
    """Smooth pressed steel panels (roofs, doors, stiffeners): mottled zinc, oxidised patches."""
    mott = noise(6, seed, 4); spang = noise(40, seed + 1, 2); patch = noise(3, seed + 2, 3)
    rust = np.clip((noise(16, seed + 3, 4) - 0.78) * 6, 0, 1)
    c = base * (0.92 + 0.1 * (spang[..., None] - 0.5) + 0.25 * (mott[..., None] - 0.5) - 0.2 * np.clip(patch[..., None] - 0.55, 0, 1))
    c = lerp(c, rgb('7a4222'), rust * 0.75)
    h = 0.5 + 0.03 * (mott - 0.5) - 0.05 * rust
    rough = 0.4 + 0.2 * mott + 0.35 * rust
    save(name, c, normal_from_height(blur(h, 1), 3.0), rough)

def concrete(name, base, seed=61):
    big = noise(4, seed, 4); fine = noise(64, seed + 1, 2)
    pits = np.clip((noise(90, seed + 2, 1) - 0.8) * 8, 0, 1)
    stain = stretched(10, 2, seed + 3, 3)
    c = base * (0.9 + 0.18 * (big[..., None] - 0.5) + 0.1 * (fine[..., None] - 0.5))
    c = c * (1 - 0.25 * np.clip(stain[..., None] - 0.6, 0, 1) * 2)
    c = c * (1 - 0.35 * pits[..., None])
    h = 0.5 + 0.05 * (fine - 0.5) - 0.25 * pits
    rough = 0.92 - 0.05 * big
    save(name, c, normal_from_height(blur(h, 1), 4.0), rough)

def plate(name, base, cells=10, seed=71):
    """Diamond (tread) plate: raised lozenges in alternating directions, worn bright on top."""
    yy, xx = np.mgrid[0:N, 0:N] / N
    cx = xx * cells; cy = yy * cells
    ix = np.floor(cx).astype(int); iy = np.floor(cy).astype(int)
    fx = cx - ix - 0.5; fy = cy - iy - 0.5
    flip = (ix + iy) % 2 == 0
    u = np.where(flip, (fx + fy), (fx - fy)) / 1.414; v = np.where(flip, (fx - fy), (fx + fy)) / 1.414
    loz = np.clip(1 - (np.abs(u) / 0.32) ** 2 - (np.abs(v) / 0.07) ** 2, 0, 1)
    mott = noise(5, seed, 4); rust = np.clip((noise(12, seed + 1, 4) - 0.75) * 5, 0, 1)
    h = 0.4 + 0.6 * np.sqrt(loz)
    c = base * (0.85 + 0.25 * (mott[..., None] - 0.5)) * (0.9 + 0.35 * loz[..., None])
    c = lerp(c, rgb('6e3f22'), rust * 0.6)
    rough = 0.5 - 0.15 * loz + 0.3 * rust
    save(name, c, normal_from_height(blur(h, 1), 6.0), rough)

def rust(name, seed=81):
    """Rust run-off for an overlay: streaks hanging from the top (V 0) and from a ring every
    1/6 of the way down, of every length, fading out; dirt splashed up from the ground (V 1)."""
    yy, xx = np.mgrid[0:N, 0:N] / N
    cols = stretched(70, 1, seed, 3)
    cn = (cols - cols.min()) / (cols.max() - cols.min())
    row = np.minimum((yy * 6).astype(int), 5)
    lengths = np.stack([noise(28, seed + 10 + k, 2)[0] for k in range(6)])   # each ring's own runs
    L = lengths[row, (xx * N).astype(int) % N]
    fy = (yy * 6) % 1
    run = np.clip(1 - fy / (0.1 + 0.9 * L ** 2), 0, 1) ** 2 * blur(np.clip((cn - 0.5) * 3, 0, 1), 2)
    top = np.clip(1 - yy / 0.5, 0, 1) * np.clip((stretched(14, 1, seed + 2, 3) - 0.3) * 2, 0, 1)
    splash = np.clip((yy - 0.93) / 0.07 + (noise(16, seed + 3, 3) - 0.5) * 0.6, 0, 1)
    a = np.clip(np.maximum(run * 0.9, top * 0.6) + splash * 0.85, 0, 1)
    c = rgb('6a3418') * (0.8 + 0.4 * cols[..., None])
    c = lerp(c, rgb('3a2c1e'), splash)
    os.makedirs(OUT, exist_ok=True)
    write_png(os.path.join(OUT, f'{name}_color.png'), c)
    write_png(os.path.join(OUT, f'{name}_alpha.png'), np.repeat(a[..., None], 3, -1))
    write_png(os.path.join(OUT, f'{name}_normal.png'), np.full((N, N, 3), (0.5, 0.5, 1.0)))
    write_png(os.path.join(OUT, f'{name}_rough.png'), np.full((N, N, 3), 0.8))
    print('wrote', name)

# ------------------------------------------------------------------ clapboard, timber, canvas (windmill, houses)
def clapboard(name, base, rows=10, seed=91, paint_wear=0.25):
    """Horizontal lapped weatherboards: each board's lower edge stands proud and throws a soft
    shadow on the board below; paint worn to grey wood on the lips and in patches."""
    yy, xx = np.mgrid[0:N, 0:N] / N
    row = np.floor(yy * rows).astype(int); fy = yy * rows - row     # 0 at a board's top, 1 at its lip
    r = np.random.default_rng(seed)
    shade = r.uniform(-1, 1, rows)[row]
    grain = stretched(2, rows * 3, seed + 1, 4).T
    lip = np.clip((fy - 0.86) / 0.14, 0, 1)
    shadow = np.clip(1 - fy / 0.22, 0, 1) ** 2
    h = 0.3 + 0.6 * fy - 0.9 * lip ** 4 + 0.04 * (grain - 0.5)
    c = base * (1 + 0.05 * shade[..., None] + 0.08 * (grain[..., None] - 0.5) + 0.08 * fy[..., None])
    c = lerp(c, base * 0.42, shadow * 0.6)
    worn = np.clip((noise(9, seed + 2, 4) - (1 - paint_wear)) * 6 + lip * 0.7 - 0.35, 0, 1)
    c = lerp(c, rgb('8a7a66') * (0.8 + 0.4 * grain[..., None]), worn)
    rough = 0.75 + 0.15 * worn
    save(name, c, normal_from_height(blur(h, 1), 5.0), rough)

def canvas(name, base, seed=95):
    """Sailcloth: a fine weave, seams across, weather stains and the odd darker patch."""
    yy, xx = np.mgrid[0:N, 0:N] / N
    weave = 0.5 + 0.25 * np.sin(xx * N * np.pi / 3) * np.sin(yy * N * np.pi / 3)
    seam = np.clip(1 - np.abs(((yy * 4) % 1) - 0.5) * 2 / 0.03, 0, 1)
    stain = noise(5, seed, 4); patch = (noise(3, seed + 1, 2) > 0.72).astype(float); patch = blur(patch, 4)
    c = base * (0.9 + 0.08 * (weave[..., None] - 0.5) - 0.25 * np.clip(stain[..., None] - 0.55, 0, 1) * 2)
    c = lerp(c, base * 0.8, patch * 0.6)
    c = lerp(c, base * 0.65, seam * 0.7)
    h = 0.5 + 0.1 * weave + 0.2 * seam
    rough = 0.9 + 0.05 * (stain - 0.5)
    save(name, c, normal_from_height(blur(h, 1), 2.0), rough)

def paint_metal(name, base, seed=171):
    """Painted machine steel (white, tinted in game): faint orange-peel, fine scratches, chips to
    dark primer and bare metal at the edges of the chips, and dust settling in patches."""
    peel = noise(90, seed, 2)
    rng = np.random.default_rng(seed)
    scratch = np.zeros((N, N))
    for _ in range(260):
        x0, y0 = rng.random() * N, rng.random() * N
        a = rng.uniform(0, np.pi); L = rng.uniform(20, 120)
        t = np.linspace(0, 1, int(L))
        xs = (x0 + np.cos(a) * L * t).astype(int) % N; ys = (y0 + np.sin(a) * L * t).astype(int) % N
        scratch[ys, xs] = 1
    chips = np.clip((noise(6, seed + 1, 5) - 0.79) * 9, 0, 1)
    rim = np.clip((noise(6, seed + 1, 5) - 0.76) * 9, 0, 1) - chips
    dust = noise(5, seed + 2, 3)
    c = base * (0.96 + 0.04 * (peel[..., None] - 0.5))
    c = c * (1 - 0.12 * scratch[..., None])
    c = lerp(c, rgb('9a9a96'), np.clip(rim, 0, 1) * 0.7)
    c = lerp(c, rgb('3a3430'), chips)
    c = lerp(c, rgb('b8a888'), np.clip(dust - 0.6, 0, 1) * 0.8)
    h = 1 - 0.25 * chips - 0.05 * scratch + 0.01 * peel
    rough = 0.45 + 0.35 * chips + 0.15 * np.clip(dust - 0.6, 0, 1)
    save(name, c, normal_from_height(blur(h, 1), 5.0), rough)

def rubber(name, base, seed=181):
    """Tyre rubber: matte black with a faint moulded texture, dust and dried mud in patches."""
    grain = noise(140, seed, 2); mud = noise(6, seed + 1, 4)
    c = base * (0.9 + 0.2 * (grain[..., None] - 0.5))
    c = lerp(c, rgb('6b5a44'), np.clip(mud - 0.58, 0, 1) * 1.6)
    h = 0.5 + 0.1 * grain + 0.3 * np.clip(mud - 0.58, 0, 1)
    rough = 0.92 + 0.0 * grain
    save(name, c, normal_from_height(blur(h, 1), 3.0), rough)

def straw(name, base, seed=151):
    """Loose hay: thousands of short fibres lying mostly one way, some crossing, gold to pale
    with darker gaps between and the odd green-brown stalk."""
    rng = np.random.default_rng(seed)
    h = np.zeros((N, N)); col = np.zeros((N, N))
    for layer, (count, length, spread) in enumerate(((5200, 90, 0.25), (2600, 60, 0.9))):
        for _ in range(count):
            x0, y0 = rng.random() * N, rng.random() * N
            a = rng.normal(0, spread)
            L = length * (0.5 + rng.random())
            t = np.linspace(0, 1, int(L))
            xs = (x0 + np.cos(a) * L * t).astype(int) % N
            ys = (y0 + np.sin(a) * L * t + np.sin(t * 3 + rng.random() * 6) * 2).astype(int) % N
            for dy in (0, 1):
                h[(ys + dy) % N, xs] = np.maximum(h[(ys + dy) % N, xs], 0.55 + 0.45 * rng.random())
                col[(ys + dy) % N, xs] = rng.random()
    h = blur(h, 1)
    shade = 0.62 + 0.5 * h - 0.1 * (noise(6, seed + 9, 3) - 0.5)
    tint = np.stack([1 + 0.12 * (col - 0.5), 1 + 0.06 * (col - 0.5), 1 - 0.25 * (col - 0.5)], -1)
    c = base * shade[..., None] * tint
    stalk = (col > 0.93) * (h > 0.5)
    c = lerp(c, rgb('8a7a3a'), stalk * 0.6)
    rough = 0.9 + 0.05 * (1 - h)
    save(name, c, normal_from_height(h, 3.0), rough)

def burlap(name, base, seed=131, threads=48):
    """Sackcloth: a coarse open weave (over-under threads), fuzz, and dusty stains."""
    yy, xx = np.mgrid[0:N, 0:N] / N
    u = xx * threads; v = yy * threads
    fu = u % 1; fv = v % 1
    over = ((np.floor(u) + np.floor(v)) % 2).astype(float)
    tu = np.sin(fu * np.pi) ** 0.6; tv = np.sin(fv * np.pi) ** 0.6
    h = np.where(over > 0.5, tv * (0.6 + 0.4 * tu), tu * (0.6 + 0.4 * tv))
    gap = np.clip(1 - np.minimum(tu, tv) / 0.25, 0, 1) * 0.0 + np.clip(0.35 - np.maximum(tu, tv), 0, 1) * 2
    fuzz = noise(120, seed, 2); stain = noise(4, seed + 1, 3)
    c = base * (0.75 + 0.35 * h[..., None] + 0.1 * (fuzz[..., None] - 0.5))
    c = lerp(c, base * 0.35, np.clip(gap, 0, 1))
    c = c * (1 - 0.25 * np.clip(stain[..., None] - 0.55, 0, 1) * 2)
    rough = 0.95 + 0.0 * h
    save(name, c, normal_from_height(blur(h, 1), 4.0), rough)

# ------------------------------------------------------------------ brick (chimneys, walls)
def brick(name, base, rows=16, per_row=6, seed=101, mortar=rgb('b3aa98')):
    """Running-bond brick: each brick its own shade, soft rounded edges, recessed mortar, soot."""
    yy, xx = np.mgrid[0:N, 0:N] / N
    row = np.floor(yy * rows).astype(int); fy = yy * rows - row
    xs = xx * per_row + np.where(row % 2 == 0, 0.0, 0.5)
    col = np.floor(xs).astype(int); fx = xs - col
    key = (row * 31 + (col % per_row) * 7) % 997
    shade = np.random.default_rng(seed).uniform(-1, 1, 997)[key]
    ex = np.minimum(fx, 1 - fx) * 2.2; ey = np.minimum(fy, 1 - fy)   # distance to the edge, about equal in studs
    edge = np.minimum(ex / per_row * rows / 2.2, ey)
    mort = np.clip(1 - edge / 0.07, 0, 1)
    dome = np.clip(edge / 0.2, 0, 1) ** 0.5
    speck = noise(80, seed + 1, 2); big = noise(4, seed + 2, 3)
    soot = np.clip(1 - yy * 1.6, 0, 1) * noise(6, seed + 3, 3)
    c = base * (1 + 0.18 * shade[..., None] + 0.12 * (speck[..., None] - 0.5) + 0.1 * (big[..., None] - 0.5))
    c = c * (0.85 + 0.2 * dome[..., None])
    c = lerp(c, mortar * (0.85 + 0.2 * speck[..., None]), mort)
    c = lerp(c, rgb('2a2420'), soot * 0.5)
    h = 0.4 + 0.5 * dome - 0.3 * mort + 0.04 * (speck - 0.5)
    rough = 0.88 + 0.05 * mort
    save(name, c, normal_from_height(blur(h, 1), 6.0), rough)

# ------------------------------------------------------------------ trees and plants (phase 7)
def bark(name, base, seed=191):
    """Stylised bark: long vertical ridges that split and rejoin, deep dark furrows between,
    lighter worn tops, a few lichen flecks."""
    ridge = stretched(14, 2, seed, 4)
    fine = stretched(40, 5, seed + 1, 3)
    h = np.clip((ridge - 0.35) * 1.8 + (fine - 0.5) * 0.5, 0, 1) ** 0.8
    c = base * (0.45 + 0.75 * h)[..., None]
    lichen = (noise(18, seed + 2, 3) > 0.72) * (h > 0.55)
    c = lerp(c, rgb('8c9a6a'), lichen * 0.45)
    save(name, c, normal_from_height(blur(h, 1), 7.0), 0.92 - 0.05 * h)

def _leaf_layer(seed, count, size, alpha_edge=False):
    """Hundreds of pointed leaves at random angles, each shaded light to dark from tip to stem
    with a midrib, layered so the ones on top are lighter. Returns colour value, height, mask."""
    r = np.random.default_rng(seed)
    val = np.zeros((N, N)); h = np.zeros((N, N)); m = np.zeros((N, N))
    S = size
    yy, xx = np.mgrid[-S:S + 1, -S:S + 1].astype(float)
    for k in range(count):
        cx, cy = r.random() * N, r.random() * N
        a = r.random() * math.pi * 2
        L = S * (0.6 + 0.4 * r.random())
        u = (xx * math.cos(a) + yy * math.sin(a)) / L          # along the leaf, -1..1
        v = (-xx * math.sin(a) + yy * math.cos(a)) / L
        width = 0.42 * np.sqrt(np.clip(1 - u * u, 0, 1)) * (1 - 0.25 * u)
        inside = (np.abs(v) < width) & (np.abs(u) < 1)
        depth = k / count
        shade = 0.55 + 0.35 * depth + 0.15 * (u * 0.5) - 0.25 * (np.abs(v) < 0.03)
        hh = 0.3 + 0.7 * depth + 0.2 * (1 - np.abs(v) / np.maximum(width, 1e-3))
        ix = (np.arange(-S, S + 1) + int(cx)) % N
        iy = (np.arange(-S, S + 1) + int(cy)) % N
        sub = np.ix_(iy, ix)
        val[sub] = np.where(inside, shade + 0.1 * (r.random() - 0.5), val[sub])
        h[sub] = np.where(inside, hh, h[sub])
        m[sub] = np.where(inside, 1, m[sub])
    return val, h, m

def leaves(name, seed=201):
    """Leaf clumps for tree crowns and hedges: dense overlapping leaves, painted pale green-grey
    so the season's colour (a tint in the game) carries the hue."""
    val, h, m = _leaf_layer(seed, 2600, 34)
    gaps = 1 - m
    v = np.where(m > 0, val, 0.25)
    tone = noise(5, seed + 3, 2)
    c = np.stack([v * 0.9, v * 1.0, v * 0.82], -1) * (0.9 + 0.2 * tone[..., None])
    c = lerp(c, rgb('3a4a30') * 0.6, gaps * 0.8)
    save(name, c, normal_from_height(blur(h, 1), 5.0), 0.8 - 0.1 * m)

def leafcard(name, seed=211):
    """Loose leaf sprays for the edges of crowns: separate leaves on transparent ground."""
    val, h, m = _leaf_layer(seed, 900, 40)
    edge = noise(4, seed + 1, 2)
    m = m * (edge > 0.25)
    c = np.stack([val * 0.9, val, val * 0.82], -1)
    os.makedirs(OUT, exist_ok=True)
    write_png(os.path.join(OUT, f'{name}_color.png'), c)
    write_png(os.path.join(OUT, f'{name}_alpha.png'), np.repeat(m[..., None], 3, -1))
    write_png(os.path.join(OUT, f'{name}_normal.png'), normal_from_height(blur(h, 1), 5.0))
    write_png(os.path.join(OUT, f'{name}_rough.png'), np.full((N, N, 3), 0.75))
    print('wrote', name)

def needles(name, seed=291):
    """Conifer needles for the evergreens' fronds (tinted in game like "leaves"): feathered
    twigs scattered at all angles, each with short needles off both sides, light at the tips,
    layered over a dark shadowed base so the gaps read as depth."""
    rng2 = np.random.default_rng(seed)
    val = np.zeros((N, N)); hgt = np.zeros((N, N))
    for layer, (count, lit) in enumerate(((620, 0.5), (520, 0.78), (400, 1.0))):
        acc = np.zeros((N, N)); hh = np.zeros((N, N))
        for _ in range(count):
            x0, y0 = rng2.random(2) * N
            ang = rng2.uniform(0, 2 * np.pi)
            L = rng2.uniform(40, 90)
            d = np.array([np.cos(ang), np.sin(ang)]); nrm = np.array([-d[1], d[0]])
            t = np.linspace(0, L, int(L))
            pts = [np.stack([x0 + d[0] * t, y0 + d[1] * t], -1)]
            w = []
            w.append(np.full(len(t), 0.5))
            for k in np.arange(2, L, 3.2):
                for sgn in (-1, 1):
                    nd = d * 0.55 + nrm * sgn * 0.83
                    nl = rng2.uniform(9, 15) * (1 - 0.5 * k / L)
                    u = np.linspace(0, nl, int(nl) + 1)
                    pts.append(np.stack([x0 + d[0] * k + nd[0] * u, y0 + d[1] * k + nd[1] * u], -1))
                    w.append(0.45 + 0.55 * u / nl)
            P = np.concatenate(pts).astype(int) % N; W = np.concatenate(w)
            np.maximum.at(acc, (P[:, 1], P[:, 0]), W * rng2.uniform(0.8, 1.1))
            np.maximum.at(hh, (P[:, 1], P[:, 0]), 1.0)
        acc = blur(acc, 1) * 1.6
        hh = blur(hh, 1)
        m = np.clip(hh * 2.2, 0, 1)
        val = val * (1 - m) + np.clip(acc, 0, 1) * lit * m
        hgt = hgt * (1 - m) + (layer + 1) / 3 * m
    tone = noise(6, seed + 3, 3)
    v = 0.1 + 0.85 * val * (0.85 + 0.3 * tone)
    c = np.stack([v * 0.8, v, v * 0.76], -1)
    save(name, np.clip(c, 0, 1), normal_from_height(blur(hgt, 1), 5.0), 0.8 - 0.15 * val)

def snow(name, seed=221):
    """Soft packed snow: gentle lumps, blue in the hollows, a few glints."""
    h = noise(8, seed, 4)
    c = lerp(rgb('c9d6e6'), rgb('fafcff'), np.clip(h * 1.4 - 0.1, 0, 1))
    glint = noise(200, seed + 1, 1) > 0.97
    c = lerp(c, np.array([1.0, 1.0, 1.0]), glint * 0.8)
    save(name, c, normal_from_height(blur(h, 2), 3.0), 0.85 - 0.3 * glint)

def fruit(name, base, seed=231):
    """Waxy fruit skin: soft streaks of colour, a lighter blush, small pale speckles."""
    streak = stretched(30, 3, seed, 3)
    c = base * (0.8 + 0.35 * streak)[..., None]
    c = lerp(c, rgb('e8c040'), (noise(4, seed + 1, 2) > 0.7) * 0.35)
    speck = noise(160, seed + 2, 1) > 0.93
    c = lerp(c, rgb('f0e0b0'), speck * 0.4)
    save(name, c, normal_from_height(streak * 0.2, 1.0), 0.45 + 0.1 * streak)

def wheatcard(name, seed=251):
    """A strip of wheat seen side on, for crossed cards: stalks of varying height with plump
    bearded heads, thicker blades low down, on a transparent ground. Pale, for tinting."""
    r = np.random.default_rng(seed)
    a = np.zeros((N, N)); val = np.zeros((N, N))
    def dot(x, y, rad, v):
        x0, x1 = int(max(x - rad, 0)), int(min(x + rad + 1, N)); y0, y1 = int(max(y - rad, 0)), int(min(y + rad + 1, N))
        if x1 <= x0 or y1 <= y0: return
        yy, xx = np.mgrid[y0:y1, x0:x1]
        m = (xx - x) ** 2 + (y - yy) ** 2 <= rad * rad
        a[y0:y1, x0:x1] = np.maximum(a[y0:y1, x0:x1], m)
        val[y0:y1, x0:x1] = np.where(m, v, val[y0:y1, x0:x1])
    # Blades low down.
    for k in range(140):
        x = r.random() * N; h = N * r.uniform(0.15, 0.4); lean = r.uniform(-0.25, 0.25)
        for t in np.linspace(0, 1, 60):
            dot((x + lean * h * t * t) % N, N - 1 - h * t, 5 * (1 - t) + 1, 0.55 + 0.2 * t)
    # Stalks and heads.
    for k in range(42):
        x = r.random() * N; h = N * r.uniform(0.62, 0.9); lean = r.uniform(-0.08, 0.08)
        tone = r.uniform(0.75, 1.0)
        for t in np.linspace(0, 1, 160):
            dot((x + lean * h * t) % N, N - 1 - h * t, 3, 0.7 * tone)
        hx, hy = (x + lean * h) % N, N - 1 - h
        for g in range(9):
            for side in (-1, 1):
                gy = hy + 8 - g * 10
                dot((hx + side * 5) % N, gy, 6, tone * (0.95 - 0.15 * (side > 0)))
            if g % 2 == 0:
                for t in np.linspace(0, 1, 18):
                    dot((hx + 9 * t * (1 if g % 4 else -1)) % N, hy + 4 - g * 10 - 26 * t, 1, tone)
    c = np.stack([val * 1.0, val * 0.95, val * 0.8], -1)
    os.makedirs(OUT, exist_ok=True)
    write_png(os.path.join(OUT, f'{name}_color.png'), c)
    write_png(os.path.join(OUT, f'{name}_alpha.png'), np.repeat(a[..., None], 3, -1))
    write_png(os.path.join(OUT, f'{name}_normal.png'), np.full((N, N, 3), (0.5, 0.5, 1.0)))
    write_png(os.path.join(OUT, f'{name}_rough.png'), np.full((N, N, 3), 0.85))
    print('wrote', name)

def voronoi(cells, seed, warp=0.0, wseed=0):
    """Tileable Worley noise: (F1, F2 - F1) in units of a cell, `cells` jittered points across.
    `warp` pushes the lookup around with value noise so cell edges come out ragged, not ruled."""
    r = np.random.default_rng(seed)
    pts = r.random((cells, cells, 2))
    v = np.arange(N) * cells / N
    gy, gx = np.meshgrid(v, v, indexing='ij')
    if warp:
        gx = gx + (noise(cells * 3, wseed, 3) - 0.5) * warp
        gy = gy + (noise(cells * 3, wseed + 1, 3) - 0.5) * warp
    iy = np.floor(gy).astype(int); ix = np.floor(gx).astype(int)
    f1 = np.full((N, N), 9.0); f2 = np.full((N, N), 9.0)
    for dy in (-1, 0, 1):
        for dx in (-1, 0, 1):
            cy = iy + dy; cx = ix + dx
            p = pts[cy % cells, cx % cells]
            d = np.hypot(cx + p[..., 0] - gx, cy + p[..., 1] - gy)
            f2 = np.where(d < f1, f1, np.minimum(f2, d))
            f1 = np.minimum(f1, d)
    return f1, f2 - f1

def rock(name, base, seed=261):
    """Stylised boulder stone (map objects plan 3.05): broad soft tone patches, angular cracks
    along broken cell edges (some wide, many hairline) with a soft shadow round them and a
    weathered light lip, small round pits, and lichen in two colours (sage crusts and a few
    rusty-orange spots) that keeps out of the cracks. Neutral grey so the game can warm or cool it."""
    tone = noise(4, seed, 3)
    _, e1 = voronoi(5, seed + 2, warp=0.5, wseed=seed + 20)
    _, e2 = voronoi(11, seed + 3, warp=0.35, wseed=seed + 21)
    big = np.clip(1 - e1 / 0.05, 0, 1) * (noise(5, seed + 4, 2) > 0.46)
    hair = np.clip(1 - e2 / 0.025, 0, 1) * (noise(7, seed + 5, 2) > 0.66)
    cracks = np.maximum(big, hair * 0.75)
    halo = np.clip(blur(cracks, 7) * 2.4, 0, 1)
    f1, _ = voronoi(46, seed + 6)
    pits = np.clip(1 - f1 / 0.16, 0, 1) * (noise(46, seed + 7, 1) > 0.72)
    facets = noise(9, seed + 8, 1)
    h = 0.5 + 0.25 * (tone - 0.5) + 0.1 * (facets - 0.5) - 0.65 * cracks - 0.2 * pits
    c = base * (0.86 + 0.48 * (tone - 0.5) + 0.12 * (facets - 0.5))[..., None]
    c = lerp(c, base * 0.66, halo * 0.5)
    c = lerp(c, base * 0.22, cracks * 0.92)
    c = lerp(c, base * 0.55, pits * 0.6)
    lip = np.clip(np.roll(cracks, 3, axis=0) - cracks, 0, 1)
    c = lerp(c, base * 1.22, lip * 0.4)
    open_ = 1 - halo
    sage = np.clip((noise(10, seed + 9, 4) - 0.58) * 7, 0, 1) * open_
    c = lerp(c, rgb('a2a86e'), sage * 0.72)
    fleck = np.clip(1 - voronoi(80, seed + 10)[0] / 0.25, 0, 1)
    c = lerp(c, rgb('cdd0a6'), fleck * sage * 0.55)
    rust = np.clip(1 - voronoi(34, seed + 11)[0] / 0.22, 0, 1) * (noise(6, seed + 12, 2) > 0.74) * open_
    c = lerp(c, rgb('c98a4b'), rust * 0.6)
    save(name, np.clip(c, 0, 1), normal_from_height(blur(h, 1), 6.5), 0.92 - 0.06 * tone + 0.05 * cracks)

def _alpha_save(name, c, a, h, rough=0.7):
    os.makedirs(OUT, exist_ok=True)
    write_png(os.path.join(OUT, f'{name}_color.png'), c)
    write_png(os.path.join(OUT, f'{name}_alpha.png'), np.repeat(np.clip(a, 0, 1)[..., None], 3, -1))
    write_png(os.path.join(OUT, f'{name}_normal.png'), normal_from_height(blur(h, 1), 3.0))
    write_png(os.path.join(OUT, f'{name}_rough.png'), np.full((N, N, 3), rough))
    print('wrote', name)

def wool(name, seed=271):
    """Fleece: packed curly locks, each a soft bump lit on top with a dark crease round it.
    Near white, so the game tints it for black sheep."""
    r = np.random.default_rng(seed)
    h = np.zeros((N, N))
    S = 26
    yy, xx = np.mgrid[-S:S + 1, -S:S + 1].astype(float)
    for k in range(2600):
        cx, cy = r.random() * N, r.random() * N
        rad = S * (0.55 + 0.45 * r.random())
        d = np.sqrt(xx * xx + yy * yy) / rad
        a = np.arctan2(yy, xx)
        curl = 0.12 * np.sin(a * 3 + d * 9 + r.random() * 6)
        bump = np.clip(1 - d + curl, 0, 1) ** 0.7
        ix = (np.arange(-S, S + 1) + int(cx)) % N
        iy = (np.arange(-S, S + 1) + int(cy)) % N
        sub = np.ix_(iy, ix)
        h[sub] = np.maximum(h[sub], bump * (0.6 + 0.4 * r.random()))
    tone = noise(6, seed + 1, 2)
    v = 0.62 + 0.38 * h - 0.08 * (tone - 0.5)
    c = lerp(rgb('8a8070'), rgb('fbf8ef'), np.clip(v, 0, 1)[..., None] ** 1.3)
    save(name, c, normal_from_height(blur(h, 1), 6.0), 0.95 - 0.05 * h)

def hide(name, base, seed=281):
    """Short animal hair: fine streaks running one way, soft patches, a little sheen."""
    hair = stretched(300, 18, seed, 2)
    patch = noise(5, seed + 1, 3)
    h = 0.6 * hair + 0.4 * patch
    c = base * (0.82 + 0.25 * (hair - 0.5) + 0.25 * (patch - 0.5))[..., None]
    save(name, c, normal_from_height(blur(hair, 1) * 0.6, 2.5), 0.7 - 0.15 * hair)

def feather(name, seed=291):
    """Body feathers: soft, overlapping rounded feathers in loose offset rows, near white for
    tinting (white farm ducks, brown hens, green heads). Seen from a few studs away, so the
    feathers are big and low in contrast, with wobbly rows; small, sharp, even scales read as
    knitting (overhaul 13). Each row's feathers hang over the top of the row below, so their
    rounded tips cast a soft shadow and no straight line runs across."""
    rows, per, R = 8, 6, 1.15
    y = np.linspace(0, rows, N, endpoint=False)[:, None] + 0.3 * (noise(3, seed + 3, 2) - 0.5)
    x = np.linspace(0, per, N, endpoint=False)[None, :] + 0.3 * (noise(3, seed + 4, 2) - 0.5)
    y = np.broadcast_to(y, (N, N)); x = np.broadcast_to(x, (N, N))
    r = np.random.default_rng(seed)
    shifts = r.uniform(0.25, 0.75, rows)
    def nearest(k):
        """Distance to the nearest feather root of row k (wrapping), and an id for that feather."""
        sh = shifts[k.astype(int) % rows]
        xs = x + sh
        fx = xs - np.floor(xs) - 0.5
        dy = y - k
        return np.sqrt(fx * fx * 1.3 + dy * dy), np.floor(xs) * 7.3 + (k % rows) * 3.1, fx
    row = np.floor(y)
    d0, id0, fx0 = nearest(row)
    d1, id1, fx1 = nearest(row - 1)
    over = d1 < R                                   # the feather from the row above covers it
    d = np.where(over, d1, d0); cid = np.where(over, id1, id0); fx = np.where(over, fx1, fx0)
    shadow = np.where(over, 0, np.clip(1 - (d1 - R) / 0.25, 0, 1))
    dome = np.clip(1 - d / R, 0, 1)
    each = 0.5 + 0.5 * np.sin(cid * 12.9898) * np.cos(cid * 4.1414)
    barbs = 0.5 + 0.5 * np.sin(fx * 70 + d * 10)
    soft = noise(24, seed + 5, 3)
    h = 0.5 * dome + 0.05 * barbs - 0.25 * shadow + 0.15 * soft
    v = 0.87 + 0.06 * dome + 0.02 * barbs - 0.08 * shadow + 0.04 * (soft - 0.5) + 0.03 * (each - 0.5)
    tone = noise(5, seed, 2)
    c = lerp(rgb('a8a298'), rgb('fdfbf6'), np.clip(v + 0.06 * (tone - 0.5), 0, 1)[..., None])
    save(name, c, normal_from_height(blur(h, 3), 1.6), (0.8 - 0.06 * dome).copy())

def horn(name, base, seed=301):
    """Horn, hoof and bill: growth rings across, faint streaks along, waxy."""
    rings = stretched(4, 120, seed, 2)
    streak = stretched(80, 4, seed + 1, 2)
    h = 0.6 * rings + 0.4 * streak
    c = base * (0.8 + 0.25 * (rings - 0.5) + 0.15 * (streak - 0.5))[..., None]
    save(name, c, normal_from_height(blur(h, 1), 2.0), 0.4 + 0.15 * rings)

def birdwing(name, seed=321):
    """A spread wing seen from above on transparent ground: long primaries fanned at the tip,
    secondaries along the trailing edge, covert rows near the shoulder. U runs shoulder (0) to
    tip (1), V leading edge (0) to trailing edge (1). Mid grey for tinting."""
    yy, xx = np.mgrid[0:N, 0:N] / N
    u, v = xx, yy
    a = np.zeros((N, N)); val = np.zeros((N, N)) + 0.5; h = np.zeros((N, N))
    # Outline: a leading edge that sweeps back, the trailing edge scalloped by feather tips.
    lead = 0.12 + 0.18 * u ** 2
    nf = 11
    k = np.floor(u * nf)
    fu = u * nf - k
    tip = 0.62 + 0.22 * (1 - (u - 0.55) ** 2 * 3) - 0.07 * (fu - 0.5) ** 2 * 4
    tip = np.where(u > 0.75, tip - (u - 0.75) * 1.6 * (0.5 + 0.5 * np.cos(fu * math.pi * 2)), tip)
    inside = (v > lead) & (v < tip) & (u < 0.98) & (u > 0.01)
    a = inside.astype(float)
    t = np.clip((v - lead) / np.maximum(tip - lead, 1e-3), 0, 1)
    shaft = np.abs(fu - 0.5) < 0.04
    covert = t < 0.35
    val = 0.45 + 0.25 * (1 - t) - 0.18 * (np.abs(fu - 0.5) > 0.45) + 0.1 * shaft
    val = np.where(covert, 0.62 + 0.08 * np.sin(u * 70 + t * 20), val)
    h = (1 - t) * 0.5 + 0.2 * shaft
    c = np.repeat(np.clip(val, 0, 1)[..., None], 3, -1)
    _alpha_save(name, c, a, h)

def butterfly(name, seed=331):
    """One butterfly wing pair half (fore and hind wing) on transparent ground, hinge at U 0:
    a dark rim with pale spots, a light field to take the game's tint, veins running out."""
    yy, xx = np.mgrid[0:N, 0:N] / N
    x, y = xx, yy - 0.5
    fore = ((x / 0.95) ** 2 + ((y + 0.12) / 0.42) ** 2 < 1) & (y < 0.08)
    hind = (((x - 0.02) / 0.7) ** 2 + ((y - 0.18) / 0.32) ** 2 < 1) & (y > -0.05)
    a = (fore | hind) & (x > 0.0)
    r = np.sqrt(x ** 2 + y ** 2)
    ang = np.arctan2(y, x)
    veins = np.abs(np.sin(ang * 9)) < 0.08
    rim = ~(((x / 0.8) ** 2 + ((y + 0.1) / 0.34) ** 2 < 1) & (y < 0.06)) & ~((((x - 0.02) / 0.56) ** 2 + ((y - 0.17) / 0.24) ** 2 < 1) & (y > -0.04))
    val = np.where(rim, 0.12, 0.92) - 0.25 * veins * (~rim)
    spots = np.zeros((N, N), bool)
    for t in np.linspace(-0.9, 0.9, 7):
        sx, sy = 0.5 + 0.38 * math.cos(t), 0.5 - 0.1 + 0.33 * math.sin(t)
        spots |= (xx - sx) ** 2 + (yy - sy) ** 2 < 0.0009
    val = np.where(spots & rim, 0.95, val)
    c = np.repeat(np.clip(val, 0, 1)[..., None], 3, -1)
    _alpha_save(name, c, a.astype(float), val * 0.2, 0.5)

def beefx(name, seed=341):
    """A bee for particles, seen from above: striped yellow and black body, two pale wings."""
    yy, xx = np.mgrid[0:N, 0:N] / N
    x, y = xx - 0.5, yy - 0.55
    body = (x / 0.16) ** 2 + (y / 0.3) ** 2 < 1
    head = (x / 0.12) ** 2 + ((y + 0.33) / 0.1) ** 2 < 1
    stripes = np.sin((y + 0.3) * 30) > 0.2
    wings = ((np.abs(x) - 0.22) / 0.2) ** 2 + ((y + 0.12) / 0.12) ** 2 < 1
    c = np.zeros((N, N, 3)) + rgb('d8e6f0')
    c = np.where(body[..., None], np.where(stripes[..., None], rgb('1c1610'), rgb('f2c12e')), c)
    c = np.where(head[..., None], rgb('1c1610'), c)
    a = np.where(body | head, 1.0, np.where(wings, 0.55, 0.0))
    _alpha_save(name, c, a, body * 1.0, 0.5)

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
    'galv': lambda: galv('galv', rgb('a3a8aa')),
    'sheet_steel': lambda: sheet('sheet_steel', rgb('b4b8b8')),
    'concrete': lambda: concrete('concrete', rgb('b5afa4')),
    'plate': lambda: plate('plate', rgb('7c8082')),
    'rust': lambda: rust('rust'),
    'clapboard_white': lambda: clapboard('clapboard_white', rgb('e6dfcf')),
    'timber_dark': lambda: boards('timber_dark', rgb('4d3828'), 3, gap=0.004, seed=97),
    'canvas': lambda: canvas('canvas', rgb('ddd0b0')),
    'burlap': lambda: burlap('burlap', rgb('a88a5c')),
    'straw': lambda: straw('straw', rgb('e0b85a')),
    'paint_metal': lambda: paint_metal('paint_metal', rgb('f2f0ea')),
    'rubber': lambda: rubber('rubber', rgb('2a2826')),
    'canvas_red': lambda: canvas('canvas_red', rgb('b8352e'), seed=99),
    'velvet': lambda: canvas('velvet', rgb('8c1c24'), seed=97),
    'brick': lambda: brick('brick', rgb('8e4636')),
    'bark': lambda: bark('bark', rgb('6b5a48')),
    'leaves': lambda: leaves('leaves'),
    'leafcard': lambda: leafcard('leafcard'),
    'needles': lambda: needles('needles'),
    'snow': lambda: snow('snow'),
    'apple': lambda: fruit('apple', rgb('b8282a')),
    'rock': lambda: rock('rock', rgb('9a968e')),
    'wool': lambda: wool('wool'),
    'hide': lambda: hide('hide', rgb('d8d2c8')),
    'feather': lambda: feather('feather'),
    'horn': lambda: horn('horn', rgb('d6c9a8')),
    'birdwing': lambda: birdwing('birdwing'),
    'butterfly': lambda: butterfly('butterfly'),
    'beefx': lambda: beefx('beefx'),
    'wheatcard': lambda: wheatcard('wheatcard'),
    'pumpkin': lambda: fruit('pumpkin', rgb('e07a1e'), seed=241),
    'boards_white': lambda: boards('boards_white', rgb('ebe5d8'), 8, seed=4, paint_wear=0.28),
}

if __name__ == '__main__':
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    for name in (argv or LIBRARY.keys()): LIBRARY[name]()
