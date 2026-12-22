"""
Celeste, step 4: her weapons with their paint inside the files, ready for Studio's importer.

  blender -b work/gear/gear.blend --python-exit-code 1 --python upload.py      (after gear.py)
"""
import bpy, math, os
W = f'{os.path.dirname(os.path.abspath(__file__))}/work'; G = f'{W}/gear'; os.makedirs(f'{W}/upload', exist_ok=True)
for g, maps in (('crossbow', 'crossbow'), ('bolt', 'bolt'), ('flare_pistol', 'flare_pistol'), ('flare_frame', 'flare_pistol'), ('flare_barrel', 'flare_pistol'), ('flare_shell', 'flare_pistol')):
    bpy.ops.wm.read_factory_settings(use_empty=True); bpy.ops.import_scene.gltf(filepath=f'{G}/{g}.glb')
    o = next(q for q in bpy.data.objects if q.type == 'MESH'); o.name = o.data.name = g
    print('UPLOAD', g, len(o.data.polygons))
    # Studio's importer turns a model half way round (right for the bodies); the game wants a barrel along +Z.
    bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o
    o.rotation_mode = 'XYZ'; o.rotation_euler = (0, 0, math.pi); bpy.ops.object.transform_apply(location=False, rotation=True, scale=False)
    m = bpy.data.materials.new(g); m.use_nodes = True; n, l = m.node_tree.nodes, m.node_tree.links; b = n['Principled BSDF']
    for k, to in (('color', 'Base Color'), ('rough', 'Roughness'), ('metal', 'Metallic'), ('normal', None)):
        t = n.new('ShaderNodeTexImage'); t.image = bpy.data.images.load(f'{G}/{maps}_{k}.png'); s = max(t.image.size)
        if s > 1024: t.image.scale(1024, 1024)
        if k != 'color': t.image.colorspace_settings.name = 'Non-Color'
        if to: l.new(t.outputs['Color'], b.inputs[to])
        else: q = n.new('ShaderNodeNormalMap'); l.new(t.outputs['Color'], q.inputs['Color']); l.new(q.outputs['Normal'], b.inputs['Normal'])
    o.data.materials.clear(); o.data.materials.append(m)
    bpy.ops.export_scene.gltf(filepath=f'{W}/upload/celeste_{g}.glb', export_format='GLB', export_animations=False)
