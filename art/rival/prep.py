"""
Flint, step 1: Tripo's rigged FBX -> a game-ready skeleton at Violet's scale.

  blender -b --python prep.py -- <rigged.fbx> <out.blend>

Scales him to 1.9 m, centres him, renames the Mixamo bones to the game's (shared/rig.ts), levels
the arms, brings his wide T-pose legs in under him, and bakes that as the rest pose.
"""
import bpy, sys
from mathutils import Vector, Matrix

src, out = sys.argv[-2], sys.argv[-1]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.fbx(filepath=src)
arm = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
mesh = next(o for o in bpy.data.objects if o.type == 'MESH')
for a in list(bpy.data.actions):
    bpy.data.actions.remove(a)
if arm.animation_data:
    arm.animation_data_clear()
arm.name = 'Armature'; mesh.name = 'Flint'

def activate(o):
    bpy.ops.object.mode_set(mode='OBJECT') if bpy.context.object and bpy.context.object.mode != 'OBJECT' else None
    bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o

# Both into world space, then one scale and a nudge so the neck sits on x = 0.
mw_mesh, mw_arm = mesh.matrix_world.copy(), arm.matrix_world.copy()
top = max((mw_mesh @ v.co).z for v in mesh.data.vertices)
cx = (mw_arm @ arm.data.bones['mixamorig:Neck'].head_local).x
M = Matrix.Scale(1.9 / top, 4) @ Matrix.Translation((-cx, 0, 0))
mesh.parent = None
mesh.matrix_world = Matrix.Identity(4); mesh.data.transform(M @ mw_mesh)
arm.data.transform(M @ mw_arm); arm.matrix_world = Matrix.Identity(4)

RENAME = {'Spine': 'Spine02', 'Spine1': 'Spine01', 'Spine2': 'Spine', 'Neck': 'neck', 'HeadTop_End': 'head_end'}
for b in arm.data.bones:
    base = b.name.split(':')[-1]
    new = RENAME.get(base, base)
    g = mesh.vertex_groups.get(b.name)
    if g: g.name = new
    b.name = new

activate(arm)
bpy.ops.object.mode_set(mode='POSE')
pb = arm.pose.bones
def aim(bone, child, d):
    bpy.context.view_layer.update()
    h, c = pb[bone].head.copy(), pb[child].head.copy()
    q = (c - h).normalized().rotation_difference(d.normalized())
    pb[bone].matrix = Matrix.Translation(h) @ q.to_matrix().to_4x4() @ Matrix.Translation(-h) @ pb[bone].matrix
    bpy.context.view_layer.update()
for side, s in (('Left', 1), ('Right', -1)):
    for a, b in (('Arm', 'ForeArm'), ('ForeArm', 'Hand'), ('Hand', 'HandMiddle1')):
        aim(side + a, side + b, Vector((s, 0, 0)))
    foot0 = (pb[f'{side}ToeBase'].head - pb[f'{side}Foot'].head).copy()
    for a, b in (('UpLeg', 'Leg'), ('Leg', 'Foot')):
        d = pb[side + b].head - pb[side + a].head
        aim(side + a, side + b, Vector((d.x * 0.45, d.y, d.z)))
    aim(f'{side}Foot', f'{side}ToeBase', foot0)
bpy.ops.object.mode_set(mode='OBJECT')
activate(mesh)
for m in list(mesh.modifiers):
    if m.type == 'ARMATURE':
        m.object = arm; bpy.ops.object.modifier_apply(modifier=m.name)
activate(arm)
bpy.ops.object.mode_set(mode='POSE'); bpy.ops.pose.armature_apply(selected=False)
bpy.ops.object.mode_set(mode='OBJECT')
# Straightening the legs lifts or drops the soles a little: back onto the ground.
lo = min(v.co.z for v in mesh.data.vertices)
T = Matrix.Translation((0, 0, -lo)); mesh.data.transform(T); arm.data.transform(T)
mesh.parent = arm
mesh.modifiers.new('Armature', 'ARMATURE').object = arm
bpy.ops.file.pack_all()
bpy.ops.wm.save_as_mainfile(filepath=out)
print('PREP ok', len(arm.data.bones), 'bones, height', round(max(v.co.z for v in mesh.data.vertices), 3))
