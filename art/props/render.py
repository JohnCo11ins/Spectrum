"""
Render a model from art/props/out in Blender with its painted materials, under a soft sun and
sky close to the game's midday look: quick previews without Studio.
Usage: blender -b --python art/props/render.py -- <model> <out.png> [yaw_deg] [pitch_deg] [dist]
"""
import sys, os, json, math
import bpy
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__)); OUT = os.path.join(HERE, 'out')
a = sys.argv[sys.argv.index('--') + 1:]
name, png = a[0], a[1]
yaw = math.radians(float(a[2]) if len(a) > 2 else 35); pitch = math.radians(float(a[3]) if len(a) > 3 else 14)
distk = float(a[4]) if len(a) > 4 else 1.25
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
data = json.load(open(os.path.join(OUT, f'{name}.json')))
lo = Vector((1e9,) * 3); hi = Vector((-1e9,) * 3)

ALIAS = {"walls": "clapboard_white", "paint": "trim_white", "team": "boards_white", "teamtrim": "trim_white", "body": "paint_metal", "hub": "paint_metal", "wing": "canvas", "teamcloth": "canvas", "shirt": "canvas", "pants": "canvas", "wheat": "wheatcard", "corn": "leaves", "cob": "straw", "tassel": "straw", "vine": "leaves", "sunstalk": "leaves", "petals": "canvas", "seedhead": "burlap", "moss": "leaves", "reed": "leaves", "cattail": "bark", "lily": "leaves", "stem": "leaves", "cap": "canvas_red", "wallstone": "fieldstone", "hill": "leaves", "farleaves": "leaves", "rope": "burlap", "eye": "rubber", "stonea": "rock", "stoneb": "rock"}
TINT = {"walls": (0.94, 0.89, 0.75), "paint": (0.27, 0.43, 0.59), "team": (0.25, 0.42, 0.85), "teamtrim": (0.25, 0.42, 0.85), "body": (0.98, 0.77, 0.16), "hub": (0.95, 0.6, 0.15), "wing": (0.98, 0.77, 0.16), "teamcloth": (0.75, 0.16, 0.14), "shirt": (0.67, 0.2, 0.16), "pants": (0.25, 0.35, 0.6), "leaves": (0.42, 0.62, 0.3), "needles": (0.85, 0.95, 0.85), "leafcard": (0.5, 0.7, 0.32), "wheat": (0.95, 0.8, 0.4), "corn": (0.38, 0.62, 0.22), "cob": (1.0, 0.85, 0.3), "tassel": (1.0, 0.9, 0.5), "vine": (0.3, 0.5, 0.2), "sunstalk": (0.35, 0.55, 0.2), "petals": (1.0, 0.8, 0.15), "seedhead": (0.45, 0.3, 0.15), "moss": (0.35, 0.5, 0.2), "reed": (0.45, 0.58, 0.25), "cattail": (0.7, 0.45, 0.3), "lily": (0.3, 0.55, 0.22), "stem": (0.4, 0.62, 0.25), "petals": (1.0, 0.8, 0.15), "hill": (0.45, 0.6, 0.3), "farleaves": (0.3, 0.45, 0.22), "rock": (0.9, 0.88, 0.84), "stonea": (0.92, 0.8, 0.64), "stoneb": (0.72, 0.76, 0.8)}
def material(m):
    m = m[:-2] if m.endswith("_s") else m
    tint = TINT.get(m); m = ALIAS.get(m, m)
    mat = bpy.data.materials.new(m); mat.use_nodes = True
    nt = mat.node_tree; bsdf = nt.nodes['Principled BSDF']
    col = os.path.join(OUT, f'{m}_color.png')
    if os.path.exists(col):
        t = nt.nodes.new('ShaderNodeTexImage'); t.image = bpy.data.images.load(col)
        if tint:
            mix = nt.nodes.new('ShaderNodeMix'); mix.data_type = 'RGBA'; mix.blend_type = 'MULTIPLY'
            mix.inputs['Factor'].default_value = 1.0
            nt.links.new(t.outputs['Color'], mix.inputs['A']); mix.inputs['B'].default_value = (*tint, 1)
            nt.links.new(mix.outputs['Result'], bsdf.inputs['Base Color'])
        else:
            nt.links.new(t.outputs['Color'], bsdf.inputs['Base Color'])
        nm = nt.nodes.new('ShaderNodeTexImage'); nm.image = bpy.data.images.load(os.path.join(OUT, f'{m}_normal.png'))
        nm.image.colorspace_settings.name = 'Non-Color'
        nmap = nt.nodes.new('ShaderNodeNormalMap'); nt.links.new(nm.outputs['Color'], nmap.inputs['Color'])
        nt.links.new(nmap.outputs['Normal'], bsdf.inputs['Normal'])
        r = nt.nodes.new('ShaderNodeTexImage'); r.image = bpy.data.images.load(os.path.join(OUT, f'{m}_rough.png'))
        r.image.colorspace_settings.name = 'Non-Color'
        nt.links.new(r.outputs['Color'], bsdf.inputs['Roughness'])
    # No metalness: Roblox gets none from these textures either, so the preview matches the game.
    if m in ('grime', 'rust', 'leafcard', 'wheatcard', 'birdwing', 'butterfly', 'beefx'):
        al = nt.nodes.new('ShaderNodeTexImage'); al.image = bpy.data.images.load(os.path.join(OUT, f'{m}_alpha.png'))
        al.image.colorspace_settings.name = 'Non-Color'
        nt.links.new(al.outputs['Color'], bsdf.inputs['Alpha'])
    if m == 'glass':
        bsdf.inputs['Alpha'].default_value = 0.55
    return mat

for m, g in data.items():
    P = g['p']; UV = g['uv']
    nv = len(P) // 3
    verts = [(P[i * 3], -P[i * 3 + 2], P[i * 3 + 1]) for i in range(nv)]
    faces = [(i, i + 1, i + 2) for i in range(0, nv, 3)]
    me = bpy.data.meshes.new(m); me.from_pydata(verts, [], faces); me.update()
    uvl = me.uv_layers.new()
    for li, loop in enumerate(me.loops):
        vi = loop.vertex_index; uvl.data[li].uv = (UV[vi * 2], 1 - UV[vi * 2 + 1])
    ob = bpy.data.objects.new(m, me); sc.collection.objects.link(ob)
    ob.data.materials.append(material(m))
    for v in verts:
        lo = Vector(map(min, lo, v)); hi = Vector(map(max, hi, v))

# Ground, sun, sky.
bpy.ops.mesh.primitive_plane_add(size=600, location=(0, 0, lo.z - 0.3))
gm = bpy.data.materials.new('ground'); gm.use_nodes = True
gm.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.16, 0.24, 0.09, 1)
bpy.context.object.data.materials.append(gm)
sun = bpy.data.lights.new('sun', 'SUN'); sun.energy = 4.0; sun.angle = math.radians(4)
so = bpy.data.objects.new('sun', sun); sc.collection.objects.link(so)
so.rotation_euler = (math.radians(48), 0, math.radians(-35))
w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True
sky = w.node_tree.nodes.new('ShaderNodeTexSky')
try: sky.sky_type = 'HOSEK_WILKIE'
except Exception: pass
w.node_tree.links.new(sky.outputs['Color'], w.node_tree.nodes['Background'].inputs['Color'])
w.node_tree.nodes['Background'].inputs['Strength'].default_value = 0.35

c = (lo + hi) / 2; r = (hi - lo).length / 2
cam = bpy.data.cameras.new('cam'); cam.lens = 40
co = bpy.data.objects.new('cam', cam); sc.collection.objects.link(co); sc.camera = co
dist = r * 2.2 * distk
co.location = c + Vector((math.sin(yaw) * math.cos(pitch), -math.cos(yaw) * math.cos(pitch), math.sin(pitch))) * dist
co.rotation_euler = (c - co.location).to_track_quat('-Z', 'Y').to_euler()
sc.render.engine = 'CYCLES'; sc.cycles.samples = 48; sc.cycles.device = 'CPU'
try: sc.cycles.use_denoising = True
except Exception: pass
sc.render.resolution_x = 1280; sc.render.resolution_y = 800
sc.view_settings.view_transform = 'AgX'
sc.render.filepath = png
bpy.ops.render.render(write_still=True)
print('rendered', png)
