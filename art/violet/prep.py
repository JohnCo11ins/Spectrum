"""
Violet, step 1: Meshy's rigged FBX -> a game-ready skeleton.

  blender -b --python prep.py -- <rigged.fbx> <out.blend>

- drops Meshy's running clip
- renames the Mixamo bones to the animals' names (shared/rig.ts):
  Hips > Spine02 > Spine01 > Spine > neck > Head, Left/Right Shoulder, Arm, ForeArm, Hand,
  UpLeg, Leg, Foot, ToeBase. Fingers keep their names without the prefix.
- turns the A-pose into the T-pose the game's rig is written for (arms level, hands flat),
  bakes it into the mesh and makes it the rest pose
- adds the Head's end and front bones the animals have
"""
import bpy, sys, math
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
arm.name = 'Armature'
mesh.name = 'Violet'

RENAME = {'Spine': 'Spine02', 'Spine1': 'Spine01', 'Spine2': 'Spine', 'Neck': 'neck'}
for b in arm.data.bones:
    base = b.name.split(':')[-1]
    new = RENAME.get(base, base)
    g = mesh.vertex_groups.get(b.name)
    if g:
        g.name = new
    b.name = new

bpy.context.view_layer.objects.active = arm
bpy.ops.object.mode_set(mode='POSE')
pb = arm.pose.bones
# The clip's last frame is still on the bones: back to the bind pose first.
for p in pb:
    p.matrix_basis = Matrix.Identity(4)
bpy.context.view_layer.update()
mw = arm.matrix_world


def world_head(name):
    return mw @ pb[name].head


def aim(bone, child, target_dir):
    """Rotate `bone` (in world space, about its head) so the direction to `child` is target_dir."""
    bpy.context.view_layer.update()
    h, c = world_head(bone), world_head(child)
    cur = (c - h).normalized()
    q = cur.rotation_difference(target_dir.normalized())
    m = mw.inverted() @ (Matrix.Translation(h) @ q.to_matrix().to_4x4() @ Matrix.Translation(-h)) @ mw
    pb[bone].matrix = m @ pb[bone].matrix
    bpy.context.view_layer.update()


for side, s in (('Left', 1), ('Right', -1)):
    # Mixamo's +X is the character's left; world up is +Y in the imported FBX (Y-up rig under a
    # rotated object), so work out "out to the side" and "up" from the skeleton itself.
    up = (world_head('Head') - world_head('Hips')).normalized()
    side_dir = (world_head(f'{side}Arm') - world_head(f'{side}Shoulder'))
    side_dir = (side_dir - up * side_dir.dot(up)).normalized()
    aim(f'{side}Arm', f'{side}ForeArm', side_dir)
    aim(f'{side}ForeArm', f'{side}Hand', side_dir)
    aim(f'{side}Hand', f'{side}HandMiddle1', side_dir)

bpy.ops.object.mode_set(mode='OBJECT')
# Bake the T-pose into the mesh, then make it the rest pose.
bpy.context.view_layer.objects.active = mesh
mod = next(m for m in mesh.modifiers if m.type == 'ARMATURE')
bpy.ops.object.modifier_apply(modifier=mod.name)
bpy.context.view_layer.objects.active = arm
bpy.ops.object.mode_set(mode='POSE')
bpy.ops.pose.armature_apply(selected=False)
bpy.ops.object.mode_set(mode='EDIT')
eb = arm.data.edit_bones
head = eb['Head']
h_len = (head.tail - head.head).length
if 'head_end' not in eb:
    e = eb.new('head_end')
    e.head = head.tail.copy()
    e.tail = head.tail + (head.tail - head.head).normalized() * h_len * 0.3
    e.parent = head
bpy.ops.object.mode_set(mode='OBJECT')
m2 = mesh.modifiers.new('Armature', 'ARMATURE')
m2.object = arm
bpy.ops.wm.save_as_mainfile(filepath=out)
print('PREP ok', len(arm.data.bones), 'bones')
