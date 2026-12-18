"""Render the built hero: rest from four sides, and a running pose with the coat swung, in a team colour."""
import bpy, math, os, sys
import numpy as np
from mathutils import Vector, Matrix
OUT = os.path.abspath(sys.argv[-1]); D = os.path.dirname(OUT)
arm = bpy.data.objects['Armature']; sc = bpy.context.scene
mat = bpy.data.materials['Flint']; nt = mat.node_tree
tint = nt.nodes.new('ShaderNodeTexImage'); tint.image = bpy.data.images.load(os.path.join(D, 'flint_tint.png')); tint.image.alpha_mode = 'CHANNEL_PACKED'
mix = nt.nodes.new('ShaderNodeMix'); mix.data_type = 'RGBA'; mix.blend_type = 'MULTIPLY'
mix.inputs['B'].default_value = (.75, .05, .04, 1)
cs = [i for i in mix.inputs if i.type == 'RGBA']; cs[1].default_value = (.75, .05, .04, 1)
nt.links.new(tint.outputs['Color'], cs[0]); nt.links.new(tint.outputs['Alpha'], mix.inputs[0])
nt.links.new(next(o for o in mix.outputs if o.type == 'RGBA'), next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED').inputs['Base Color'])
w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True
bg = w.node_tree.nodes['Background']; bg.inputs[0].default_value = (.8, .87, .95, 1); bg.inputs[1].default_value = .9
sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN')); sun.data.energy = 3; sun.rotation_euler = (.8, .2, .5); sc.collection.objects.link(sun)
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); cam.data.type = 'ORTHO'; sc.collection.objects.link(cam); sc.camera = cam
sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'; sc.cycles.samples = 24; sc.cycles.use_denoising = False; S = 700
sc.render.resolution_x = sc.render.resolution_y = S; sc.view_settings.view_transform = 'Standard'
def rot(n, axis, deg):
    """Turn a bone about a world axis through its head."""
    b = arm.pose.bones[n]; bpy.context.view_layer.update(); h = b.head.copy()
    b.matrix = Matrix.Translation(h) @ Matrix.Rotation(math.radians(deg), 4, axis) @ Matrix.Translation(-h) @ b.matrix
def arms():
    rot('LeftArm', 'Y', 68); rot('RightArm', 'Y', -68)
def run():
    arms()
    for n, a in (('LeftUpLeg', -55), ('LeftLeg', 60), ('RightUpLeg', 35), ('RightLeg', 50), ('CoatFL', -50), ('CoatFR', 5), ('CoatBL', 22), ('CoatBR', 42), ('CoatFL2', 12), ('CoatBL2', 12), ('CoatBR2', 15), ('LeftArm', 35), ('RightArm', -35), ('LeftForeArm', -50), ('RightForeArm', -50)): rot(n, 'X', a)
def shot(ang, z=.95, scale=2.1, el=5):
    a, e = math.radians(ang), math.radians(el); at = Vector((0, 0, z))
    cam.location = at + Vector((math.sin(a) * math.cos(e), -math.cos(a) * math.cos(e), math.sin(e))) * 6
    cam.rotation_euler = (math.pi / 2 - e, 0, a); cam.data.ortho_scale = scale
    p = os.path.join(D, '_s.png'); sc.render.filepath = p; bpy.ops.render.render(write_still=True)
    i = bpy.data.images.load(p); r = np.array(i.pixels[:], np.float32).reshape(S, S, 4); bpy.data.images.remove(i); os.remove(p); return r
arms(); top = [shot(0), shot(150), shot(25, 1.62, .75)]
for b in arm.pose.bones: b.matrix_basis = Matrix.Identity(4)
run(); bot = [shot(40), shot(90), shot(155)]
g = np.concatenate([np.concatenate(bot, 1), np.concatenate(top, 1)], 0)
o = bpy.data.images.new('grid', S * 3, S * 2); o.pixels = g.ravel(); o.filepath_raw = OUT; o.file_format = 'PNG'; o.save(); print('PREVIEW', OUT)
