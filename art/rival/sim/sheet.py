"""Contact sheet from a film's frames: sheet.py -- name view step start count"""
import bpy, sys, numpy as np, os
n, v, st, a, ct = sys.argv[sys.argv.index('--') + 1:]; st, a, ct = int(st), int(a), int(ct)
W = (os.environ.get('WORK') or os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'work')); S = 270; C = 6; R = -(-ct // C)
A = np.ones((R * S, C * S, 4), np.float32)
for k in range(ct):
    f = f'{W}/film_{n}/{v}_{a + k * st:04d}.jpg'
    if not os.path.exists(f): break
    i = bpy.data.images.load(f); p = np.array(i.pixels[:], np.float32).reshape(540, 540, 4)[::2, ::2]; y = R - 1 - k // C; x = k % C; A[y * S:(y + 1) * S, x * S:(x + 1) * S] = p; bpy.data.images.remove(i)
i = bpy.data.images.new('s', C * S, R * S); i.pixels = A.ravel(); i.filepath_raw = f'{W}/sheet_{n}_{v}_{a}.png'; i.file_format = 'PNG'; i.save()
