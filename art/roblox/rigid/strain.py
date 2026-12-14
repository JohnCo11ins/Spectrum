import bpy, sys, numpy as np, math
args=sys.argv[sys.argv.index('--')+1:]
path,npz=args
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=path)
o=[x for x in bpy.data.objects if x.type=='MESH' and x.vertex_groups][0]
arm=[x for x in bpy.data.objects if x.type=='ARMATURE'][0]
d=np.load(npz); ch=set(d['changed'].tolist())
me=o.data
E=np.array([e.vertices[:] for e in me.edges]); pt=d['part']; m=(pt[E[:,0]]>=0)&(pt[E[:,0]]==pt[E[:,1]])
E=E[m]
def coords():
    dg=bpy.context.evaluated_depsgraph_get(); ev=o.evaluated_get(dg)
    return np.array([tuple(v.co) for v in ev.data.vertices])
base=coords(); l0=np.linalg.norm(base[E[:,0]]-base[E[:,1]],axis=1)
pose={'Bell':(0.6,0,0.3),'Head':(0,0.4,0),'neck':(0.1,0.2,0),'Spine01':(0.2,0,0.1),'Spine02':(0.15,0,0),'LeftArm':(0,0,1.0),'RightArm':(0.8,0,0),'LeftShoulder':(0,0,0.3),'RightShoulder':(0,0.3,0),'LeftUpLeg':(0.6,0,0),'RightUpLeg':(-0.5,0,0),'LeftEar':(0.5,0,0)}
for n,r in pose.items():
    pb=arm.pose.bones.get(n)
    if pb: pb.rotation_mode='XYZ'; pb.rotation_euler=r
bpy.context.view_layer.update()
p=coords(); l1=np.linalg.norm(p[E[:,0]]-p[E[:,1]],axis=1)
s=np.abs(l1/np.maximum(l0,1e-6)-1)
print('PARTS',{int(k):round(float(s[pt[E[:,0]]==k].max()),3) for k in np.unique(pt[E[:,0]])}); print('STRAIN parts: mean %.4f p95 %.4f max %.4f'%(s.mean(),np.percentile(s,95),s.max()))
