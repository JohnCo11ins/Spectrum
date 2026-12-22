"""
Celeste's Meshy clips to work/clips/<name>.json, in the shape art/violet/clips/extract.py writes: every
bone's turn from rest in mesh axes (X right, Y up, Z back), hips and ankles in mesh heights.

Reads meshy/clips: each clip's bones and keys alone (<name>.npz, taken out of Meshy's 36 MB files) and
the pose the body was bound in (bind.json). Needs only numpy, so Blender's own Python will do:

  /Applications/Blender.app/Contents/Resources/5.3/python/bin/python3.13 clips/extract.py
"""
import glob, json, os
import numpy as np
HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); W = f'{HERE}/work/clips'; os.makedirs(W, exist_ok=True)
C = np.diag([-1., 1., -1.])  # Meshy's bodies face +Z, the game's -Z
ours = json.load(open(f'{HERE}/work/bones.json')); bind = json.load(open(f'{HERE}/meshy/clips/bind.json'))
def rot(q): x, y, z, w = q / np.linalg.norm(q); return np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y)], [2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x)], [2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)]])
def turn(m): m = np.array(m)[:3, :3]; u, _, v = np.linalg.svd(m); return u @ v
def quat(m):
    w = np.sqrt(max(0, 1 + m[0, 0] + m[1, 1] + m[2, 2])) / 2
    if w > .1: q = [w, (m[2, 1] - m[1, 2]) / 4 / w, (m[0, 2] - m[2, 0]) / 4 / w, (m[1, 0] - m[0, 1]) / 4 / w]
    else:
        e, v = np.linalg.eigh(m + m.T); a = v[:, -1]; s = np.array([m[2, 1] - m[1, 2], m[0, 2] - m[2, 0], m[1, 0] - m[0, 1]]) @ a; h = np.arctan2(s, np.trace(m) - 1) / 2; q = [np.cos(h), *(a * np.sin(h))]
    return [round(float(x), 5) for x in q]
def between(a, b):
    a, b = a / np.linalg.norm(a), b / np.linalg.norm(b); v = np.cross(a, b); k = np.array([[0, -v[2], v[1]], [v[2], 0, -v[0]], [-v[1], v[0], 0]]); return np.eye(3) + k + k @ k / (1 + a @ b)
B = [n for n in bind['names'] if n in ours]; rest = {n: np.array(m) for n, m in zip(bind['names'], bind['bind'])}
R0 = {n: C @ turn(rest[n]) for n in B}; P0 = {n: C @ rest[n][:3, 3] for n in B}; at = {n: np.array(ours[n]['at']) for n in B}
S = (at['Head'][1] - at['LeftFoot'][1]) / (P0['Head'][1] - P0['LeftFoot'][1])
# The clips were made for arms half down, the game's rest has them straight out: line the two up.
NEXT = {'Arm': 'ForeArm', 'ForeArm': 'Hand'}; fix = {}
for s in ('Left', 'Right'):
    for a, b in NEXT.items(): fix[s + a] = between(at[s + b] - at[s + a], P0[s + b] - P0[s + a])
    fix[s + 'Hand'] = fix[s + 'ForeArm']
for path in sorted(glob.glob(f'{HERE}/meshy/clips/*.npz')):
    d = np.load(path); m = json.loads(bytes(d['meta'])); N = m['nodes']; up = {c: i for i, n in enumerate(N) for c in n.get('children', [])}; ix = {n.get('name'): i for i, n in enumerate(N)}
    T = d['t0'][:, 0]; n = int(round((T[-1] - T[0]) * 30)) + 1; keys = {}
    for k, (node, what, _) in enumerate(m['channels']): t, v = d[f't{k}'][:, 0], d[f'v{k}']; keys[node, what] = v[np.abs(t[None] - (T[0] + np.arange(n) / 30)[:, None]).argmin(1)]
    out = []
    for f in range(n):
        world = {}
        def g(i):
            if i in world: return world[i]
            q = N[i]; get = lambda w, z: keys[i, w][f] if (i, w) in keys else np.array(q.get(w, z), float); M = np.eye(4); M[:3, :3] = rot(get('rotation', [0, 0, 0, 1])) * get('scale', [1, 1, 1]); M[:3, 3] = get('translation', [0, 0, 0])
            if 'matrix' in q: M = np.array(q['matrix']).reshape(4, 4).T
            world[i] = g(up[i]) @ M if i in up else M; return world[i]
        R = {b: C @ turn(g(ix[b])) @ R0[b].T @ fix.get(b, np.eye(3)) for b in B}; P = {b: (C @ g(ix[b])[:3, 3] - P0['Hips']) * S for b in B}
        loc = {b: quat(R[ours[b]['p']].T @ R[b] if ours[b]['p'] in R else R[b]) for b in B}; r = lambda v: [round(float(x), 5) for x in v]
        out.append({'hips': r(P['Hips']), 'bones': loc, 'feet': [r(P[s + 'Foot']) for s in ('Left', 'Right')], 'footrot': [quat(R[s + 'Foot']) for s in ('Left', 'Right')], 'hiprot': quat(R['Hips']), 'chest': quat(R['Spine'])})
    name = os.path.basename(path)[:-4]; json.dump({'fps': 30, 'ankle': float(at['LeftFoot'][1] - at['Hips'][1]), 'frames': out}, open(f'{W}/{name}.json', 'w'))
    h = np.array([o['hips'] for o in out]); print('CLIP', name, n, 'hips', h.min(0).round(3), h.max(0).round(3), 'first to last', round(max(np.abs(np.array(out[0]['bones'][b]) - out[-1]['bones'][b]).max() for b in B), 3), 'hip start', out[0]['hiprot'])
