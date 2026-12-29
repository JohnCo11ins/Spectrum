"""
The Haybaler, ready to upload: turned half way round, because Roblox turns every .glb that comes in and
the game wants a weapon's barrel along +Z.   blender -b --python art/haybaler/upload.py   (after build.py)
"""
import bpy, math, os
W = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'work')
bpy.ops.wm.read_factory_settings(use_empty=True); bpy.ops.import_scene.gltf(filepath=f'{W}/haybaler.glb')
o = next(q for q in bpy.data.objects if q.type == 'MESH'); o.name = o.data.name = 'haybaler'
bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o
o.rotation_mode = 'XYZ'; bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
o.rotation_euler = (0, 0, math.pi); bpy.ops.object.transform_apply(location=False, rotation=True, scale=False)
bpy.ops.export_scene.gltf(filepath=f'{W}/haybaler_upload.glb', use_selection=True, export_format='GLB', export_animations=False)
print('READY', len(o.data.polygons), [i.name for i in bpy.data.images])
