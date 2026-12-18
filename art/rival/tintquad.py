"""One quad carrying the tint map (colour + mask in alpha), so Studio's importer uploads it whole."""
import bpy, os
W = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'work')
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.mesh.primitive_plane_add(size=1); o = bpy.context.object; o.name = 'TintQuad'
m = bpy.data.materials.new('Tint'); m.use_nodes = True; n = m.node_tree; t = n.nodes.new('ShaderNodeTexImage'); t.image = bpy.data.images.load(f'{W}/flint_tint.png')
b = n.nodes['Principled BSDF']; n.links.new(t.outputs['Color'], b.inputs['Base Color']); n.links.new(t.outputs['Alpha'], b.inputs['Alpha'])
if hasattr(m, 'blend_method'): m.blend_method = 'BLEND'
o.data.materials.append(m); print('TINT', t.image.size[:], t.image.channels)
bpy.ops.export_scene.gltf(filepath=f'{W}/flint_tintquad.glb', export_format='GLB')
