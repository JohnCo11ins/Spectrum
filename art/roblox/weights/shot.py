# shot.py -- clip out.png [labels:frac,...] [angles] [zoom] [lookz] ; env WHO=1 paints weights
import bpy,json,math,os,sys,numpy as np
from mathutils import Matrix,Vector
a=sys.argv[sys.argv.index('--')+1:]; frames=json.load(open(a[0])); out=a[1]
want=a[2].split(',') ; ANG=[float(x) for x in a[3].split(',')]; ZOOM=float(a[4]) if len(a)>4 else 1.15; LOOK=float(a[5]) if len(a)>5 else .5; S=int(os.environ.get('S',420))
o=bpy.data.objects['Mesh_0']; arm=bpy.data.objects['Armature']; sc=bpy.context.scene
P=[v.co for v in o.data.vertices]; lo=Vector(map(min,zip(*P))); hi=Vector(map(max,zip(*P))); c=(lo+hi)/2; H=hi.z-lo.z
C=Matrix(((-1,0,0),(0,0,1),(0,1,0)))
rot=lambda r:(C.transposed()@Matrix((r[0:3],r[3:6],r[6:9]))@C).to_4x4()
mat=lambda m:Matrix.Translation(C.transposed()@Vector(m[9:12])*H)@rot(m)
for q in list(sc.objects):
    if q not in (o,arm) and not q.name.startswith('KEEP'): bpy.data.objects.remove(q)
m=o.data.materials[0]
for m in o.data.materials:
    n=m.node_tree; b=next((x for x in n.nodes if x.type=='BSDF_PRINCIPLED'),None)
    if b:
        for l in list(b.inputs['Alpha'].links): n.links.remove(l)
        b.inputs['Alpha'].default_value=1; 
    m.surface_render_method='DITHERED'; m.use_backface_culling=True
if os.environ.get('WHO'):
    import colorsys
    from collections import defaultdict
    nm=[g.name for g in o.vertex_groups]; pal={n:(*colorsys.hsv_to_rgb((i*.37)%1,.85,.9),1) for i,n in enumerate(nm)}
    pal['Spine']=(.55,.55,.55,1); pal['Spine02']=(.8,.8,.8,1); at=o.data.color_attributes.new('who','FLOAT_COLOR','POINT')
    for v in o.data.vertices:
        c0=[0,0,0]
        for g_ in v.groups:
            for q in range(3): c0[q]+=pal[nm[g_.group]][q]*g_.weight
        at.data[v.index].color=(*c0,1)
    mm=bpy.data.materials.new('who'); mm.use_nodes=True; vc=mm.node_tree.nodes.new('ShaderNodeVertexColor'); vc.layer_name='who'; mm.node_tree.links.new(vc.outputs[0],mm.node_tree.nodes['Principled BSDF'].inputs[0]); o.data.materials.clear(); o.data.materials.append(mm)
def sun(e,r):
    l=bpy.data.lights.new('s','SUN'); l.energy=e; q=bpy.data.objects.new('s',l); q.rotation_euler=r; sc.collection.objects.link(q)
sun(3,(.8,.2,-.5)); sun(2,(.9,0,2.6))
w=bpy.data.worlds.new('w'); sc.world=w; w.use_nodes=True; g=w.node_tree.nodes['Background']; g.inputs[0].default_value=(.75,.8,.9,1); g.inputs[1].default_value=.7
n=w.node_tree; g2=n.nodes.new('ShaderNodeBackground'); g2.inputs[0].default_value=(1,0,.8,1) if os.environ.get('PINK','1')=='1' else (.1,.4,.1,1); lp=n.nodes.new('ShaderNodeLightPath'); mx=n.nodes.new('ShaderNodeMixShader'); n.links.new(lp.outputs['Is Camera Ray'],mx.inputs[0]); n.links.new(g.outputs[0],mx.inputs[1]); n.links.new(g2.outputs[0],mx.inputs[2]); n.links.new(mx.outputs[0],n.nodes['World Output'].inputs[0])
cam=bpy.data.objects.new('c',bpy.data.cameras.new('c')); sc.collection.objects.link(cam); sc.camera=cam; cam.data.type='ORTHO'; cam.data.ortho_scale=ZOOM*H
sc.render.engine='BLENDER_EEVEE'; sc.eevee.taa_render_samples=8; sc.view_settings.view_transform='Standard'; sc.render.resolution_x=sc.render.resolution_y=S; sc.render.image_settings.file_format='PNG'
labs={}
for i,f in enumerate(frames): labs.setdefault(f['label'],[]).append(i)
Cen=Matrix.Translation(c); A=np.ones((S*len(want),S*len(ANG),4),np.float32); tmp=out+'.tmp.png'
for r,wq in enumerate(want):
    lab,fr=wq.split(':'); p=None
    if lab!='rest': L=labs[lab]; p=frames[L[min(len(L)-1,int(float(fr)*len(L)))]]
    M={}
    for b in arm.data.bones:
        d=rot(p['bones'][b.name]) if p else Matrix.Identity(4); R=b.matrix_local; q=b.parent; D=M[q.name]@q.matrix_local.inverted() if q else Matrix.Identity(4)
        M[b.name]=D@Matrix.Translation(R.translation)@d@Matrix.Translation(-R.translation)@R
        arm.pose.bones[b.name].rotation_mode='QUATERNION'; arm.pose.bones[b.name].matrix_basis=R.inverted()@(D.inverted()@M[b.name])
    for k,ang in enumerate(ANG):
        t=math.radians(ang); T=Vector((c.x,c.y,lo.z+LOOK*H)); cam.location=T+Vector((math.sin(t)*6,-math.cos(t)*6,1.2)); cam.rotation_euler=(T-cam.location).to_track_quat('-Z','Y').to_euler()
        sc.render.filepath=tmp; bpy.ops.render.render(write_still=True); im=bpy.data.images.load(tmp); y=(len(want)-1-r)*S; A[y:y+S,k*S:k*S+S]=np.array(im.pixels[:],np.float32).reshape(S,S,4); bpy.data.images.remove(im)
os.remove(tmp); i=bpy.data.images.new('x',A.shape[1],A.shape[0]); i.pixels=A.ravel(); i.filepath_raw=out; i.file_format='PNG'; i.save(); print('SHOT',out)
