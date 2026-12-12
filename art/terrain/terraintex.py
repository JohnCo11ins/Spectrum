"""
Painted ground for Cluckstorm's terrain (object overhaul 2.02, 2.03): one tiling set per surface the
farm uses, in the same hand-painted style as the props (art/props/tex.py), with summer, spring and
autumn versions of the grassy ones. Roblox doesn't tint custom terrain materials with the season
colours, so each season gets its own colour map; the bumps and shine are shared.

Run: python3 art/terrain/terraintex.py [names...]
Writes art/terrain/out/t_<name>_color.png, _normal.png, _rough.png (1024 square, seamless).
The game picks them in server/world/terrain.ts (MaterialService overrides per season).
"""
import os, sys
import numpy as np

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'props'))
import tex
from tex import N, noise, stretched, blur, lerp, rgb, normal_from_height

tex.OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'out')


def save(name, c, normal, rough):
    tex.save('t_' + name, np.clip(c, 0, 1), normal, np.clip(rough, 0, 1))


def color_only(name, c):
    """A season's colour map (bumps and shine come from the shared set)."""
    os.makedirs(tex.OUT, exist_ok=True)
    tex.write_png(os.path.join(tex.OUT, f't_{name}_color.png'), np.clip(c, 0, 1))
    print('wrote', name)


def stamps(count, rmin, rmax, seed):
    """Round stones scattered over the tile (wrapping): a height field of soft domes and an id
    per stone for its shade."""
    r = np.random.default_rng(seed)
    h = np.zeros((N, N)); idv = np.zeros((N, N))
    yy, xx = np.mgrid[0:N, 0:N]
    for i in range(count):
        cx, cy = r.random() * N, r.random() * N
        rad = r.uniform(rmin, rmax)
        sq = r.uniform(0.7, 1.0)
        x0, x1 = int(cx - rad) - 1, int(cx + rad) + 2
        y0, y1 = int(cy - rad) - 1, int(cy + rad) + 2
        ys = np.arange(y0, y1) % N; xs = np.arange(x0, x1) % N
        dy = (np.arange(y0, y1) - cy)[:, None] / sq
        dx = (np.arange(x0, x1) - cx)[None, :]
        d = np.sqrt(dx * dx + dy * dy) / rad
        dome = np.sqrt(np.clip(1 - d * d, 0, 1))
        sub = h[np.ix_(ys, xs)]
        take = dome > sub
        h[np.ix_(ys, xs)] = np.where(take, dome, sub)
        idv[np.ix_(ys, xs)] = np.where(take, r.random(), idv[np.ix_(ys, xs)])
    return h, idv


# ------------------------------------------------------------------ grass
GRASS = {  # season: (dark, light, accent) - close to the colours the game used before
    'summer': ('4f7a2a', '86b448', 'b8c45a'),
    'spring': ('5a8a32', '98cc58', 'e8e6a0'),
    'autumn': ('7a6e2c', 'b4a24c', 'c8783a'),
}


def grass_fields(seed):
    clumps = noise(6, seed, 3)
    blades = stretched(220, 70, seed + 1, 2)
    fine = noise(180, seed + 2, 1)
    hollow = noise(3, seed + 3, 2)
    return clumps, blades, fine, hollow


def grass(season, seed=401, lush=False):
    clumps, blades, fine, hollow = grass_fields(seed + (50 if lush else 0))
    dark, light, accent = (rgb(x) for x in GRASS[season])
    if lush:
        dark, light = dark * 0.85, light * 0.9
    v = 0.45 + 0.35 * (clumps - 0.5) + 0.3 * (blades - 0.5) + 0.12 * (fine - 0.5) - 0.16 * np.clip((0.4 - hollow) * 4, 0, 1)
    c = lerp(dark, light, np.clip(v, 0, 1))
    # Little flowers and seed heads (clover in spring, dry stalks in autumn), sparse.
    dots = noise(140, seed + 4, 1) > (0.93 if not lush else 0.96)
    c = lerp(c, accent, dots * 0.7)
    return c, clumps, blades


def grass_set(seed=401, lush=False):
    name = 'lush' if lush else 'grass'
    for i, season in enumerate(GRASS):
        c, clumps, blades = grass(season, seed, lush)
        if i == 0:
            h = 0.5 * clumps + 0.5 * blades
            save(name, c, normal_from_height(blur(h, 1), 3.0 if lush else 2.2), 0.92 - 0.05 * blades)
        color_only(f'{name}_{season}', c)


# ------------------------------------------------------------------ worn ground (grass and dirt)
DIRT = {'summer': ('6e5a3c', 'a08660'), 'spring': ('6a5638', '9c8460'), 'autumn': ('74583a', 'a6845c'),
        'winter': ('6a5e52', '9a8e80')}


def worn(seed=431):
    patch = noise(5, seed, 4)
    bare = np.clip((patch - 0.48) * 6, 0, 1)
    peb, pid = stamps(900, 2, 6, seed + 1)
    grit = noise(200, seed + 2, 1)
    h = 0.4 * (1 - bare) * stretched(220, 70, seed + 3, 2) + 0.6 * peb * bare + 0.1 * grit
    for season in DIRT:
        d0, d1 = (rgb(x) for x in DIRT[season])
        dirt = lerp(d0, d1, np.clip(0.5 + 0.4 * (noise(9, seed + 4, 3) - 0.5) + 0.2 * (grit - 0.5), 0, 1))
        dirt = lerp(dirt, d1 * 1.15, peb * (0.3 + 0.4 * pid) * (peb > 0.2))
        if season == 'winter':
            g = lerp(rgb('5c6a4a'), rgb('8a9a74'), stretched(220, 70, seed + 3, 2))
        else:
            g, _, _ = grass(season, seed + 7)
        c = lerp(g, dirt, bare)
        if season == 'summer':
            save('worn', c, normal_from_height(blur(h, 1), 3.0), 0.95 - 0.1 * peb)
        color_only(f'worn_{season}', c)


# ------------------------------------------------------------------ tilled soil (fields)
def soil(seed=461):
    y = np.linspace(0, 1, N, endpoint=False)[:, None]
    wob = noise(4, seed, 2) - 0.5
    rows = 0.5 + 0.5 * np.sin((y * 8 + 0.08 * wob) * 2 * np.pi)
    clods, cid = stamps(1400, 3, 9, seed + 1)
    crumbs = noise(160, seed + 2, 2)
    h = 0.6 * rows + 0.3 * clods + 0.15 * crumbs
    v = 0.35 + 0.35 * rows + 0.15 * clods * cid + 0.12 * (crumbs - 0.5)
    c = lerp(rgb('3e2a1c'), rgb('8a6444'), np.clip(v, 0, 1))
    damp = np.clip((0.4 - rows) * 3, 0, 1) * (noise(6, seed + 3, 2) > 0.5)
    c = lerp(c, rgb('2e2016'), damp * 0.5)
    save('soil', c, normal_from_height(blur(h, 2), 4.0), 0.92 - 0.25 * damp)


# ------------------------------------------------------------------ dirt track
def path(seed=491):
    pack = noise(7, seed, 4)
    peb, pid = stamps(700, 2, 7, seed + 1)
    dust = noise(220, seed + 2, 1)
    h = 0.35 * pack + 0.55 * peb + 0.1 * dust
    c = lerp(rgb('8c7050'), rgb('cdb088'), np.clip(0.5 + 0.45 * (pack - 0.5) + 0.15 * (dust - 0.5), 0, 1))
    c = lerp(c, lerp(rgb('8a8478'), rgb('c8c0b0'), pid), np.clip(peb * 1.6, 0, 1) * (peb > 0.15))
    c = lerp(c, rgb('6e5438'), np.clip((peb > 0.02) & (peb < 0.15), 0, 1) * 0.4)
    save('path', c, normal_from_height(blur(h, 1), 3.5), 0.93 - 0.1 * peb)


# ------------------------------------------------------------------ gravel
def gravel(seed=521):
    peb, pid = stamps(5200, 6, 14, seed)
    gaps = peb < 0.05
    h = peb + 0.05 * noise(120, seed + 1, 1)
    stone = lerp(rgb('8a857c'), rgb('bdb6a8'), pid)
    stone = stone * (0.75 + 0.35 * peb)[..., None]
    c = lerp(stone, rgb('5e5446'), gaps * 0.8)
    save('gravel', c, normal_from_height(blur(h, 1), 5.0), 0.85 - 0.1 * peb)


# ------------------------------------------------------------------ mud
def mud(seed=551):
    lumps = noise(8, seed, 4)
    wet = np.clip((noise(4, seed + 1, 3) - 0.55) * 6, 0, 1)
    prints, _ = stamps(60, 10, 16, seed + 2)
    h = 0.6 * lumps - 0.4 * wet - 0.2 * prints
    c = lerp(rgb('3a2a1e'), rgb('6e5034'), np.clip(lumps * 1.2 - 0.1, 0, 1))
    c = lerp(c, rgb('2a2018'), wet * 0.6)
    save('mud', c, normal_from_height(blur(h, 2), 3.0), 0.75 - 0.6 * wet)


# ------------------------------------------------------------------ rock
def rock(seed=581):
    tone = noise(4, seed, 3)
    strata = stretched(3, 22, seed + 1, 3)
    cells = noise(9, seed + 2, 1)
    crack = np.clip(1 - np.abs(blur(cells, 3) - 0.5) * 28, 0, 1) * np.clip((noise(6, seed + 3, 2) - 0.5) * 4, 0, 1)
    h = 0.5 + 0.3 * (tone - 0.5) + 0.2 * (strata - 0.5) - 0.5 * crack
    base = rgb('8e8a80')
    c = base * (0.8 + 0.4 * (tone - 0.5) + 0.2 * (strata - 0.5))[..., None]
    c = lerp(c, base * 0.55, crack * 0.6)
    moss = np.clip((noise(10, seed + 4, 3) - 0.6) * 5, 0, 1)
    c = lerp(c, rgb('6e7a40'), moss * 0.5)
    save('rock', c, normal_from_height(blur(h, 1), 6.0), 0.9 - 0.05 * tone)


# ------------------------------------------------------------------ snow and ice
def snow(seed=611):
    drift = noise(5, seed, 4)
    crust = noise(60, seed + 1, 2)
    h = 0.8 * drift + 0.2 * crust
    c = lerp(rgb('bccbe0'), rgb('fbfcff'), np.clip(drift * 1.3 - 0.05, 0, 1))
    c = c * (0.97 + 0.05 * crust)[..., None]
    glint = noise(260, seed + 2, 1) > 0.975
    c = lerp(c, np.array([1.0, 1.0, 1.0]), glint * 0.8)
    save('snow', c, normal_from_height(blur(h, 2), 2.5), 0.8 - 0.35 * glint)


def glacier(seed=641):
    tone = noise(4, seed, 3)
    cells = noise(7, seed + 1, 1)
    crack = np.clip(1 - np.abs(blur(cells, 3) - 0.5) * 40, 0, 1) * np.clip((noise(5, seed + 2, 2) - 0.55) * 4, 0, 1)
    frost = noise(90, seed + 3, 2)
    h = 0.3 * tone - 0.3 * crack + 0.1 * frost
    c = lerp(rgb('9cc4dc'), rgb('e6f4fc'), np.clip(tone * 0.9 + 0.3 * frost, 0, 1))
    c = lerp(c, rgb('f8fcff'), crack * 0.35)
    save('glacier', c, normal_from_height(blur(h, 1), 2.0), 0.25 + 0.3 * frost)


ALL = {'grass': grass_set, 'lush': lambda: grass_set(lush=True), 'worn': worn, 'soil': soil, 'path': path,
       'gravel': gravel, 'mud': mud, 'rock': rock, 'snow': snow, 'glacier': glacier}

if __name__ == '__main__':
    for name in (sys.argv[1:] or ALL):
        ALL[name]()
