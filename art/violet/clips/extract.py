"""One Meshy clip to work/clips/<name>.json: every bone's turn from rest in mesh axes (X right, Y up, Z back), hips and ankles in mesh heights.
   blender -b --python-exit-code 1 --python extract.py -- <folder suffix>"""
import bpy, sys, glob, os, json
from mathutils import Matrix, Vector
name = sys.argv[-1]; here = os.path.dirname(os.path.abspath(__file__)); W = os.path.join(os.path.dirname(here), 'work'); os.makedirs(f'{W}/clips', exist_ok=True)
d = glob.glob(os.path.expanduser(f'~/Downloads/Meshy_AI_Violet_Vanguard_*_mixamo_{name}'))[0]
bpy.ops.wm.read_factory_settings(use_empty=True); bpy.ops.import_scene.fbx(filepath=glob.glob(d + '/*.fbx')[0])
sc = bpy.context.scene; arm = next(o for o in sc.objects if o.type == 'ARMATURE')
# Mixamo counts the spine from the hips up, the game's skeleton from the neck down.
TO = {'Spine': 'Spine02', 'Spine1': 'Spine01', 'Spine2': 'Spine', 'Neck': 'neck'}
ours = json.load(open(f'{W}/bones.json')); C = Matrix(((-1, 0, 0), (0, 0, 1), (0, 1, 0)))
B = {}
for b in arm.pose.bones:
    n = b.name.split(':')[-1]; n = TO.get(n, n)
    if 'Hand' in n and not n.endswith('Hand') or n not in ours: continue
    B[n] = b
g = lambda v: C @ v
A = arm.matrix_world
rest = {n: g(A @ b.bone.head_local) for n, b in B.items()}
at = {n: Vector(ours[n]['at']) for n in B}
S = (at['Head'].y - at['LeftFoot'].y) / (rest['Head'].y - rest['LeftFoot'].y)
NEXT = {f'{s}{a}': f'{s}{b}' for s in ('Left', 'Right') for a, b in (('Arm', 'ForeArm'), ('ForeArm', 'Hand'))}
# The clip rests with its arms half down, the game with them straight out: line the two up.
fix = {}
for s in ('Left', 'Right'):
    for a in ('Arm', 'ForeArm'):
        n = s + a; fix[n] = (at[NEXT[n]] - at[n]).rotation_difference(rest[NEXT[n]] - rest[n]).to_matrix()
    fix[s + 'Hand'] = fix[s + 'ForeArm']
act = max(bpy.data.actions, key=lambda a: a.frame_range[1]); f0, f1 = (int(round(x)) for x in act.frame_range)
floor = at['LeftFoot'].y; out = []
for f in range(f0, f1 + 1):
    sc.frame_set(f); R = {}; P = {}
    for n, b in B.items():
        q = (A.to_3x3().normalized() @ b.matrix.to_3x3().normalized()) @ (A.to_3x3().normalized() @ b.bone.matrix_local.to_3x3().normalized()).transposed()
        R[n] = (C @ q @ C.transposed()) @ fix.get(n, Matrix.Identity(3)); P[n] = (g(A @ b.head) - rest['Hips']) * S
    loc = {}
    for n in B:
        p = ours[n]['p']; m = (R[p].transposed() @ R[n]) if p in R else R[n]; q = m.to_quaternion(); loc[n] = [round(x, 5) for x in (q.w, q.x, q.y, q.z)]
    world = lambda n: [round(x, 5) for x in R[n].to_quaternion()]
    out.append({'hips': [round(x, 5) for x in P['Hips']], 'bones': loc, 'feet': [[round(x, 5) for x in P[s + 'Foot']] for s in ('Left', 'Right')], 'footrot': [world(s + 'Foot') for s in ('Left', 'Right')], 'hiprot': world('Hips'), 'chest': world('Spine')})
json.dump({'fps': sc.render.fps, 'ankle': (at['LeftFoot'] - at['Hips']).y, 'frames': out}, open(f'{W}/clips/{name}.json', 'w')); print('CLIP', name, len(out), sc.render.fps)
