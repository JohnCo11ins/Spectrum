"""
Violet's face, step 1: an orthographic front picture of her painted face (flat, unlit), which is
also the texture of the face mask (planar UVs, same framing). Writes face/face_default.png.

  blender -b work/violet_t.blend --python face_bake.py
"""
import bpy, os
from mathutils import Vector
HERE = os.path.dirname(bpy.data.filepath) + '/..'
CX, CZ, SIZE = 0.0, 1.63, 0.26
sc = bpy.context.scene
me = bpy.data.objects['Violet']
mat = me.data.materials[0]
nt = mat.node_tree
bsdf = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
tex = bsdf.inputs['Base Color'].links[0].from_node
em = nt.nodes.new('ShaderNodeEmission')
nt.links.new(tex.outputs['Color'], em.inputs['Color'])
out = next(n for n in nt.nodes if n.type == 'OUTPUT_MATERIAL')
nt.links.new(em.outputs[0], out.inputs['Surface'])
cam = bpy.data.objects.new('fc', bpy.data.cameras.new('fc'))
sc.collection.objects.link(cam); sc.camera = cam
cam.data.type = 'ORTHO'; cam.data.ortho_scale = SIZE
cam.location = (CX, -1.0, CZ); cam.rotation_euler = (1.5707963, 0, 0)
sc.render.engine = 'BLENDER_EEVEE'
sc.view_settings.view_transform = 'Standard'
sc.render.resolution_x = sc.render.resolution_y = 1024
sc.render.film_transparent = True
sc.render.filepath = HERE + '/face/face_default.png'
bpy.ops.render.render(write_still=True)
print('FACE ok')
