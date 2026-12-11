"""
Write .glb files for Studio's Import 3D (which uploads them to the owner's Roblox account).

  blender -b --python art/props/export_glb.py -- swatches [mat ...]  -> out/glb/swatches[_<first>].glb
      one small quad per material carrying its painted textures; importing it uploads every
      texture once and gives each a SurfaceAppearance to reuse on all models.
  blender -b --python art/props/export_glb.py -- model <name> [...]  -> out/glb/<name>.glb
      the model's meshes, one object per material (named <name>_<material>), no textures.
Coordinates: studs, Roblox axes, converted to glTF's Y-up (the same as Roblox's).
"""
import sys, os, json
import bpy

HERE = os.path.dirname(os.path.abspath(__file__)); OUT = os.path.join(HERE, 'out')
a = sys.argv[sys.argv.index('--') + 1:]
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
os.makedirs(os.path.join(OUT, 'glb'), exist_ok=True)
MATS = ['barn_red', 'trim_white', 'shingle_wood', 'fieldstone', 'boards_raw', 'iron', 'glass', 'brass', 'grime']

def pbr(m):
    mat = bpy.data.materials.new(m); mat.use_nodes = True
    nt = mat.node_tree; b = nt.nodes['Principled BSDF']
    def tex(file, colour=True):
        t = nt.nodes.new('ShaderNodeTexImage'); t.image = bpy.data.images.load(os.path.join(OUT, file))
        if not colour: t.image.colorspace_settings.name = 'Non-Color'
        return t
    c = tex(f'{m}_color.png'); nt.links.new(c.outputs['Color'], b.inputs['Base Color'])
    n = tex(f'{m}_normal.png', False); nm = nt.nodes.new('ShaderNodeNormalMap')
    nt.links.new(n.outputs['Color'], nm.inputs['Color']); nt.links.new(nm.outputs['Normal'], b.inputs['Normal'])
    r = tex(f'{m}_rough.png', False); sep = nt.nodes.new('ShaderNodeSeparateColor')
    nt.links.new(r.outputs['Color'], sep.inputs['Color'])
    nt.links.new(sep.outputs['Red'], b.inputs['Roughness'])
    b.inputs['Metallic'].default_value = 0.0
    if m in ('grime', 'rust', 'leafcard', 'wheatcard', 'birdwing', 'butterfly', 'beefx'):
        al = tex(f'{m}_alpha.png', False); nt.links.new(al.outputs['Color'], b.inputs['Alpha'])
        mat.blend_method = 'BLEND' if hasattr(mat, 'blend_method') else None
    return mat

def mesh(name, P, UV):
    nv = len(P) // 3
    verts = [(P[i * 3], -P[i * 3 + 2], P[i * 3 + 1]) for i in range(nv)]
    me = bpy.data.meshes.new(name); me.from_pydata(verts, [], [(i, i + 1, i + 2) for i in range(0, nv, 3)])
    me.update()
    uvl = me.uv_layers.new()
    for li, loop in enumerate(me.loops):
        vi = loop.vertex_index; uvl.data[li].uv = (UV[vi * 2], 1 - UV[vi * 2 + 1])
    import bmesh
    bm = bmesh.new(); bm.from_mesh(me)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.002)
    bm.to_mesh(me); bm.free()
    # Smooth across bevels, sharp at real corners.
    me.shade_smooth()
    try: me.set_sharpness_by_angle(angle=0.75)
    except Exception: pass
    ob = bpy.data.objects.new(name, me); sc.collection.objects.link(ob)
    return ob

if a[0] == 'swatches':
    chosen = a[1:] or MATS
    for i, m in enumerate(chosen):
        x = i * 3.0
        ob = mesh(f'mat_{m}', [x, 0, 0, x + 2, 0, 0, x + 2, 2, 0, x, 0, 0, x + 2, 2, 0, x, 2, 0], [0, 1, 1, 1, 1, 0, 0, 1, 1, 0, 0, 0])
        ob.data.materials.append(pbr(m))
    path = os.path.join(OUT, 'glb', 'swatches.glb' if not a[1:] else f'swatches_{a[1]}.glb')
else:
    for name in a[1:]:
        data = json.load(open(os.path.join(OUT, f'{name}.json')))
        for m, g in data.items():
            ob = mesh(f'{name}_{m}', g['p'], g['uv'])
            # Smooth-merge duplicate verts so the file is small; flat normals are kept by the importer.
            bpy.context.view_layer.objects.active = ob
    path = os.path.join(OUT, 'glb', f'{a[1]}.glb' if len(a) == 2 else 'models.glb')
bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', export_yup=True, export_apply=True)
print('exported', path)
