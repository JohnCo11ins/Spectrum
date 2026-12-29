# worst stretch of any edge, over every 12th frame of a clip; cracks between twin points
import bpy,json,sys,numpy as np
clip=sys.argv[sys.argv.index('--')+1]; FR=json.load(open(clip)); o=bpy.data.objects['Mesh_0']; arm=o.parent; me=o.data
C=np.array(((-1,0,0),(0,0,1),(0,1,0.))); co=np.array([v.co for v in me.vertices]); E=np.array([e.vertices[:] for e in me.edges]); L0=np.linalg.norm(co[E[:,0]]-co[E[:,1]],axis=1); ok=L0>.004
n=[g.name for g in o.vertex_groups]; W=np.zeros((len(co),len(n)))
for v in me.vertices:
    for g in v.groups: W[v.index,g.group]=g.weight
W/=W.sum(1,keepdims=True); key={}; tw=[]
for i,c in enumerate(np.round(co/.0005).astype(int)):
    t=tuple(c); 
    if t in key: tw.append((key[t],i))
    else: key[t]=i
tw=np.array(tw); worst={}; bones=list(arm.data.bones); lab={}
for i in range(0,len(FR),12):
    p=FR[i]; M={}
    for b in bones:
        R=C.T@np.array(p['bones'][b.name]).reshape(3,3)@C; h=np.array(b.head_local); D=np.eye(4); D[:3,:3]=R; D[:3,3]=h-R@h; M[b.name]=(M[b.parent.name]@D) if b.parent else D
    X=np.zeros_like(co)
    for j,q in enumerate(n): X+=W[:,j:j+1]*(co@M[q][:3,:3].T+M[q][:3,3])
    L=np.linalg.norm(X[E[:,0]]-X[E[:,1]],axis=1); r=np.where(ok,L/np.maximum(L0,1e-9),1); add=L-L0; cr=np.linalg.norm(X[tw[:,0]]-X[tw[:,1]],axis=1)
    w=worst.setdefault(p['label'],[0,0,0,0,None]); j=int(np.argmax(add))
    if add[j]>w[1]: w[1]=add[j]; w[4]=co[E[j,0]].round(2).tolist()
    w[0]=max(w[0],int((r>2).sum())); w[2]=max(w[2],cr.max()); w[3]=max(w[3],int((cr>.002).sum()))
for l,w in worst.items(): print('STRAIN %-18s edges>2x %4d  most added %.3f m at %s  crack %.3f m, %d open points'%(l,w[0],w[1],w[4],w[2],w[3]))
print('STRAIN TOTAL',sum(w[0] for w in worst.values()),max(w[1] for w in worst.values()),sum(w[3] for w in worst.values()))
