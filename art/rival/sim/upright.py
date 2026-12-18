"""Saves a film-ready copy of Violet's built model: stood up the way the film expects, with her textures attached."""
import bpy, math, os
from mathutils import Matrix
W = os.environ['WORK']; o = bpy.data.objects['Violet']; arm = bpy.data.objects['Armature']
R = Matrix.Rotation(math.pi / 2, 4, 'X'); o.data.transform(R); arm.data.transform(R); arm.matrix_world = Matrix.Identity(4); o.matrix_world = Matrix.Identity(4); o.data.update()
m = o.data.materials[0]; n = m.node_tree; b = next(x for x in n.nodes if x.type == 'BSDF_PRINCIPLED')
for k in ('baseColor', 'normal', 'roughness', 'metallic'):
    im = bpy.data.images.load(f'{W}/violet_{k}.png')
    if k != 'baseColor': im.colorspace_settings.name = 'Non-Color'
    sock = {'baseColor': 'Base Color', 'roughness': 'Roughness', 'metallic': 'Metallic'}.get(k)
    if sock:
        t = n.nodes.new('ShaderNodeTexImage'); t.image = im; n.links.new(t.outputs[0], b.inputs[sock])
    else:
        t = n.nodes.new('ShaderNodeTexImage'); t.image = im; q = n.nodes.new('ShaderNodeNormalMap'); n.links.new(t.outputs[0], q.inputs['Color']); n.links.new(q.outputs[0], b.inputs['Normal'])
for q in b.inputs['Alpha'].links: n.links.remove(q)
b.inputs['Alpha'].default_value = 1
bpy.ops.wm.save_as_mainfile(filepath=f'{W}/violet_film.blend'); print('UPRIGHT ok')
