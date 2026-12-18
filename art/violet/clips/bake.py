"""work/clips/*.json (extract.py) to roblox/src/shared/clips.ts: step cycles for the gait, whole-body clips for emotes."""
import json, math, os
here = os.path.dirname(os.path.abspath(__file__)); W = os.path.join(os.path.dirname(here), 'work', 'clips'); OUT = os.path.join(here, '../../../roblox/src/shared/clips.ts')
load = lambda n: json.load(open(f'{W}/{n}.json'))
BONES = 'Hips Spine02 Spine01 Spine neck Head LeftShoulder LeftArm LeftForeArm LeftHand RightShoulder RightArm RightForeArm RightHand LeftUpLeg LeftLeg LeftFoot RightUpLeg RightLeg RightFoot'.split()
def yxz(q):
    w, x, y, z = q; return (math.asin(max(-1, min(1, 2 * (w * x - y * z)))), math.atan2(2 * (x * z + w * y), 1 - 2 * (x * x + y * y)), math.atan2(2 * (x * y + w * z), 1 - 2 * (x * x + z * z)))
def toe(q): w, x, y, z = q; return math.atan2(2 * (y * z + w * x), 1 - 2 * (x * x + y * y))
def at(v, i): a = int(math.floor(i)); t = i - a; n = len(v); return v[a % n] * (1 - t) + v[(a + 1) % n] * t

# ---- step cycles: 24 samples from one foot's landing to its next, both feet averaged
N = 24; gaits = []
def gait(name, clip, start, period, low=.04, cycle=None):
    d = load(clip); F = d['frames'][start:start + period]; A = d['ankle']; T = period / d['fps']
    chan = lambda f: [f(x) for x in F]
    z = [chan(lambda f, s=s: f['feet'][s][2]) for s in (0, 1)]; y = [chan(lambda f, s=s: f['feet'][s][1] - A) for s in (0, 1)]
    x = [chan(lambda f, s=s: f['feet'][s][0] * (-1, 1)[s]) for s in (0, 1)]; p = [chan(lambda f, s=s: toe(f['footrot'][s])) for s in (0, 1)]
    land = [min(range(period), key=lambda i, s=s: z[s][i]) for s in (0, 1)]
    # The ground's speed under a planted foot: the steepest steady stretch while it's low.
    sp = sorted(z[s][(i + 1) % period] - z[s][i] for s in (0, 1) for i in range(period) if y[s][i] < low and y[s][(i + 1) % period] < low and z[s][(i + 1) % period] > z[s][i])
    v = sp[len(sp) // 2] * d['fps']; cycle = cycle or v * T
    rows = []
    for k in range(N):
        u = k / N * period; r = [sum(at(c[s], land[s] + u) for s in (0, 1)) / 2 for c in (z, y, p, x)]; rows.append([round(-r[0], 4), round(max(r[1], 0), 4), round(r[2], 3), round(r[3], 4)])
    mid = sum(r[0] for r in rows) / N
    # Hips and chest from the left foot's landing; the second half of the stride mirrors the first.
    hy = chan(lambda f: f['hips'][1]); hr = [yxz(f['hiprot']) for f in F]; cr = [yxz(f['chest']) for f in F]
    def osc(v, odd):
        m = sum(v) / period if not odd else 0; return [(at(v, land[0] + k / N * period) + (-1 if odd else 1) * at(v, land[0] + (k / N + .5) * period)) / 2 - m for k in range(N)]
    body = list(zip(osc(hy, False), osc([r[1] for r in hr], True), osc([r[2] for r in hr], True), osc([r[1] for r in cr], True)))
    lean = (sum(r[0] for r in cr) - 0) / period; base = sum(hy) / period
    print(name, 'cycle', round(cycle, 3), 'secs', round(T, 2), 'lands', land, 'lean', round(lean, 3), 'hips', round(base, 3))
    f = lambda rs: '[' + ', '.join('[' + ', '.join(f'{x:g}' for x in r) + ']' for r in rs) + ']'
    gaits.append(f"  {name}: {{\n    cycle: {cycle:.3f},\n    hips: {base:.4f},\n    lean: {lean:.3f},\n    foot: {f(rows)},\n    body: {f([[round(x, 4) for x in r] for r in body])},\n  }},")
gait('walk', 'Confident_Walk', 21, 43); gait('run', 'Running', 0, 19); gait('sprint', 'RunFast', 0, 15, .07, 1.6)

# ---- whole-body clips at 15 frames a second
ABC = [chr(c) for c in range(35, 127) if chr(c) not in "'`\\$"][:88]; B = len(ABC)
def num(v, lo, hi): n = round((max(lo, min(hi, v)) - lo) / (hi - lo) * (B * B - 1)); return ABC[n // B] + ABC[n % B]
def quat(q):
    k = max(range(4), key=lambda i: abs(q[i])); s = 1 if q[k] >= 0 else -1; return ABC[k] + ''.join(num(q[i] * s, -.7072, .7072) for i in range(4) if i != k)
def qm(a, b): w, x, y, z = a; W_, X, Y, Z = b; return [w * W_ - x * X - y * Y - z * Z, w * X + x * W_ + y * Z - z * Y, w * Y - x * Z + y * W_ + z * X, w * Z + x * Y - y * X + z * W_]
def drift(v, n): return [sum(v[max(0, min(len(v) - 1, i + j))] * math.exp(-.5 * (j / n) ** 2) for j in range(-3 * n, 3 * n + 1)) / sum(math.exp(-.5 * (j / n) ** 2) for j in range(-3 * n, 3 * n + 1)) for i in range(len(v))]
clips = []
def clip(name, src, a, b, mirror=False, path=False, hop=1.0):
    F = load(src)['frames'][a:b + 1]; n = len(F); H = [list(f['hips']) for f in F]; R = [dict(f['bones']) for f in F]
    if mirror:
        sw = lambda q: q.replace('Left', '#').replace('Right', 'Left').replace('#', 'Right')
        R = [{sw(k): [q[0], q[1], -q[2], -q[3]] for k, q in r.items()} for r in R]; H = [[-h[0], h[1], h[2]] for h in H]
    if path:
        # A lap of the stage: round a circle back to where she set off, as far each frame as her planted foot goes.
        g = [f['feet'] for f in F]; s = [0]
        for i in range(1, n):
            k = 0 if g[i][0][1] + g[i - 1][0][1] < g[i][1][1] + g[i - 1][1][1] else 1; s.append(s[-1] + max(0, g[i][k][2] - g[i - 1][k][2]))
        r = s[-1] / math.tau; print(name, 'walks', round(s[-1], 2), 'radius', round(r, 3))
        for i in range(n):
            t = s[i] / r; H[i][0] += r * (1 - math.cos(t)); H[i][2] += -r * math.sin(t); R[i]['Hips'] = qm([math.cos(-t / 2), 0, math.sin(-t / 2), 0], R[i]['Hips'])
    else:
        for c in (0, 2):
            d = drift([h[c] for h in H], 20)
            for i in range(n): H[i][c] -= d[i]
    for h in H: h[1] = h[1] * hop if h[1] > 0 else h[1]
    keep = range(0, n, 2); data = ''.join(''.join(num(x, -2, 2) for x in H[i]) + ''.join(quat(R[i][b]) for b in BONES) for i in keep)
    print(name, len(keep), 'frames', round((n - 1) / 30, 2), 's', len(data), 'chars'); clips.append(f"  {name}: {{ seconds: {(len(keep) - 1) / 15:.2f}, data: '{data}' }},")
clip('catwalk', 'Confident_Walk', 0, 124, mirror=True, path=True)
clip('allnight', 'All_Night_Dance', 0, 244); clip('crystal', 'Crystal_Beads', 0, 184); clip('denim', 'Denim_Pop_Dance', 0, 252); clip('pound', 'Jumping_Punch', 12, 80, hop=.6)
open(OUT, 'w').write(f"""/**
 * Violet's captured movement, baked by art/violet/clips/bake.py from her Meshy clips. Don't edit by hand.
 *
 * GAITS: one stride each, {N} samples from a foot's landing to its next. Lengths are in mesh heights.
 * `cycle` is how far the ground goes by in a stride, `hips` and `lean` the body's average height and
 * pitch; `foot` is [ahead, up, toes up (radians), out]; `body` is [hip height, hip turn, hip roll,
 * chest turn] from the left foot's landing.
 *
 * CLIPS: whole-body moves, 15 frames a second. A frame is the hips' place, then each bone's turn from
 * its parent in the order of CLIP_BONES (see decode in shared/rig.ts).
 */
export interface Gait {{
  cycle: number;
  hips: number;
  lean: number;
  foot: number[][];
  body: number[][];
}}
export const GAITS: Record<'walk' | 'run' | 'sprint', Gait> = {{
{chr(10).join(gaits)}
}};

export const CLIP_RATE = 15;
export const CLIP_BONES = [{', '.join(f"'{b}'" for b in BONES)}] as const;
/** The digits the clips are written in, low to high. */
export const CLIP_DIGITS = '{''.join(ABC)}';
export type ClipId = 'catwalk' | 'allnight' | 'crystal' | 'denim' | 'pound';
export const CLIPS: Record<ClipId, {{ seconds: number; data: string }}> = {{
{chr(10).join(clips)}
}};
""")
