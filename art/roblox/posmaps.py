# blender -b --python posmaps.py -- glb outdir size : position, normal (object space), AO, and old maps, per texel, as .npy
import bpy,sys,numpy as np
from mathutils import Vector
g,out,S=sys.argv[-3:];S=int(S)
if g.endswith('.blend'): bpy.ops.wm.open_mainfile(filepath=g)
else: bpy.ops.wm.read_factory_settings(use_empty=True);bpy.ops.import_scene.gltf(filepath=g)
o=max((q for q in bpy.data.objects if q.type=='MESH'),key=lambda q:len(q.data.polygons));sc=bpy.context.scene
for q in list(bpy.data.objects):
    if q is not o and q.type=='MESH': bpy.data.objects.remove(q)
for m in o.modifiers: m.show_render=m.show_viewport=False
P=np.array([o.matrix_world@v.co for v in o.data.vertices]);lo,hi=P.min(0),P.max(0);print('BOX',lo.round(4).tolist(),hi.round(4).tolist())
sc.render.engine='CYCLES';sc.cycles.device='CPU';sc.cycles.samples=24;sc.render.bake.margin=0
mat=o.data.materials[0];t=mat.node_tree
for im in bpy.data.images:
    if im.size[0]: print('IMG',im.name,im.size[:])
bs=next(n for n in t.nodes if n.type=='BSDF_PRINCIPLED')
def src(sock):
    q=bs.inputs[sock]
    seen=[l.from_node for l in q.links]
    while seen:
        n=seen.pop()
        if n.type=='TEX_IMAGE': return n.image
        for i in n.inputs: seen+=[l.from_node for l in i.links]
for k in ('Base Color','Normal','Roughness','Metallic'):
    im=src(k)
    if im: a=np.empty(im.size[0]*im.size[1]*4,np.float32);im.pixels.foreach_get(a);np.save(f'{out}/old_{k.split()[0]}.npy',a.reshape(im.size[1],im.size[0],4));print('OLD',k,im.name)
def tgt(n):
    im=bpy.data.images.new(n,S,S,float_buffer=True,alpha=True);im.generated_color=(0,0,0,0);im.colorspace_settings.name='Non-Color'
    x=t.nodes.new('ShaderNodeTexImage');x.image=im;t.nodes.active=x;return im
def save(im,n): a=np.empty(S*S*4,np.float32);im.pixels.foreach_get(a);np.save(f'{out}/{n}.npy',a.reshape(S,S,4))
for q in bpy.data.objects: q.select_set(False)
o.hide_render=False;o.select_set(True);bpy.context.view_layer.objects.active=o
em=t.nodes.new('ShaderNodeEmission');mo=next(n for n in t.nodes if n.type=='OUTPUT_MATERIAL');old=mo.inputs[0].links[0].from_socket;ge=t.nodes.new('ShaderNodeNewGeometry')
t.links.new(em.outputs[0],mo.inputs[0])
sc.cycles.samples=1
for n,s in(('pos','Position'),('nrm','True Normal' if 0 else 'Normal')):
    im=tgt(n);t.links.new(ge.outputs[s],em.inputs[0]);bpy.ops.object.bake(type='EMIT');save(im,n)
ao=t.nodes.new('ShaderNodeAmbientOcclusion');ao.samples=24;ao.inputs['Distance'].default_value=float(max(hi-lo))*.06;im=tgt('ao');t.links.new(ao.outputs['AO'],em.inputs[0]);sc.cycles.samples=8;bpy.ops.object.bake(type='EMIT');save(im,'ao')
print('DONE')
