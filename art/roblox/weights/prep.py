# team_<a>.glb -> <a>.blend: Mesh_0 + Armature, metres, identity transforms
import bpy,sys
from mathutils import Matrix
src,out=sys.argv[sys.argv.index('--')+1:]
bpy.ops.wm.read_factory_settings(use_empty=True); bpy.ops.import_scene.gltf(filepath=src)
arm=next(o for o in bpy.data.objects if o.type=='ARMATURE'); o=next(o for o in bpy.data.objects if o.type=='MESH' and o.vertex_groups)
for a in list(bpy.data.actions): bpy.data.actions.remove(a)
if arm.animation_data: arm.animation_data_clear()
for b in arm.pose.bones: b.matrix_basis=Matrix.Identity(4)
bpy.context.view_layer.update()
mw=o.matrix_world.copy(); aw=arm.matrix_world.copy()
print('PREP mesh mw',[round(x,3) for r in mw for x in r]); print('PREP arm mw',[round(x,3) for r in aw for x in r])
o.parent=None; o.data.transform(mw); o.matrix_world=Matrix.Identity(4)
arm.parent=None; arm.data.transform(aw); arm.matrix_world=Matrix.Identity(4); 
for q in list(bpy.data.objects):
    if q not in (o,arm): bpy.data.objects.remove(q)
o.parent=arm; o.name=o.data.name='Mesh_0'; arm.name='Armature'
print('PREP dims',o.dimensions[:],[m.type for m in o.modifiers],'mats',[ (m.name,m.blend_method) for m in o.data.materials],[ (i.name,i.size[:]) for i in bpy.data.images])
bpy.ops.file.pack_all(); bpy.ops.wm.save_as_mainfile(filepath=out)
