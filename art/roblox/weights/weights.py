"""New joint weights for the three animals; no point, face, UV or picture changes.

  blender -b <a>/base.blend --python weights.py -- <chicken|pig|cow> <out.blend> <out.npz>

Every arm and leg is one clean piece in the resting pose, so each gets one tidy chain of weights that
fades into the body over a short way along the skin. Points that lie on a seam (the same place, twice)
always get the same weights, so a seam can't open.
"""
import bpy,bmesh,heapq,sys,os,numpy as np
A,OUT,NPZ=sys.argv[sys.argv.index('--')+1:]
C={ # arm: where it is free of the body; legs: below this they are free; how far each fades in; pack: behind and above this is the jetpack
 'chicken':dict(hz=1.05,sx=.30,sz=1.17,sy=.05,Dn=.0,Dh=.05,arm=.50,In=.10,leg=.205,Da=.07,Dl=.20,py=.13,pz=.44,foot=.13,toe=True),
 'pig':dict(hz=1.12,sx=.27,sz=1.29,sy=.0,Dn=.0,Dh=.05,arm=.475,In=.12,leg=.20,Da=.05,Dl=.26,py=.14,pz=.50,foot=.075,toe=False),
 'cow':dict(hz=1.50,sx=.33,sz=1.68,sy=-.12,Dn=.0,Dh=.05,arm=.50,In=.13,leg=.315,Da=.09,Dl=.34,py=.14,pz=.66,foot=.16,toe=False)}[A]
for k in list(C):
    if os.environ.get(k): C[k]=float(os.environ[k])
o=bpy.data.objects['Mesh_0']; arm=o.parent; me=o.data; names=[g.name for g in o.vertex_groups]; I={n:i for i,n in enumerate(names)}; nb=len(names)
co=np.array([v.co for v in me.vertices]); W=np.zeros((len(co),nb))
for v in me.vertices:
    for g in v.groups: W[v.index,g.group]=g.weight
# weld
from mathutils.kdtree import KDTree
kd=KDTree(len(co)); [kd.insert(c,i) for i,c in enumerate(co)]; kd.balance(); rep=-np.ones(len(co),int); k=0
for i in range(len(co)):
    if rep[i]>=0: continue
    st=[i]; rep[i]=k
    while st:
        for _,j,_ in kd.find_range(co[st.pop()],1e-3):
            if rep[j]<0: rep[j]=k; st.append(j)
    k+=1
cnt=np.bincount(rep); P=np.stack([np.bincount(rep,co[:,q])/cnt for q in range(3)],1); W0=np.stack([np.bincount(rep,W[:,q])/cnt for q in range(nb)],1); W0/=W0.sum(1,keepdims=True)
E=set()
for f in me.polygons:
    t=[int(rep[i]) for i in f.vertices]
    for a,b in ((0,1),(1,2),(2,0)):
        if t[a]!=t[b]: E.add((min(t[a],t[b]),max(t[a],t[b])))
E=np.array(sorted(E)); N=[[] for _ in range(k)]
for a,b in E: N[a].append(int(b)); N[b].append(int(a))
def comp(mask,seed):
    s=[seed]; seen=np.zeros(k,bool); seen[seed]=True
    while s:
        for y in N[s.pop()]:
            if mask[y] and not seen[y]: seen[y]=True; s.append(y)
    return seen
def geo(src):
    d=np.where(src,0.,9.); h=[(0.,int(i)) for i in np.where(src)[0]]; heapq.heapify(h)
    while h:
        q,i=heapq.heappop(h)
        if q>d[i] or q>.7: continue
        for j in N[i]:
            r=q+np.linalg.norm(P[i]-P[j])
            if r<d[j]: d[j]=r; heapq.heappush(h,(r,j))
    return d
ss=lambda a,b,x:(lambda t:t*t*(3-2*t))(np.clip((x-a)/(b-a),0,1))
H={b.name:np.array(b.head_local) for b in arm.data.bones}
pack=(P[:,1]>C['py'])&(P[:,2]>C['pz'])
LIMB=[n for n in names if n.endswith(('Arm','ForeArm','Hand','UpLeg','Leg','Foot','ToeBase'))]
SOFT=[I[n] for n in ('Bell','Comb','LeftEar','RightEar') if n in I]; HEAD=[I[n] for n in ('Head','headfront','head_end','neck') if n in I]
# the head is one solid ball; under it a band that turns with the neck, fading into the body
if 'Bell' in I: # the belt buckle below was tied to the bell
    q=(P[:,2]<1.25); W0[q,I['Spine']]+=W0[q,I['Bell']]; W0[q,I['Bell']]=0
strap=(abs(P[:,0])>C['sx'])&(P[:,2]<C['sz'])&(P[:,1]>C['sy']);
if A=='pig': # the strap runs right against the cheek: anything there that isn't pink is strap
    im=[i for i in bpy.data.images if i.size[0]>0]; im=[n.image for n in me.materials[0].node_tree.nodes if n.type=='TEX_IMAGE' and any(l.to_socket.name=='Base Color' for o_ in n.outputs for l in o_.links)] or im
    im=im[0]; w,h_=im.size; px=np.array(im.pixels[:]).reshape(h_,w,-1); uv=np.zeros((k,2)); 
    for l in me.loops: uv[rep[l.vertex_index]]=me.uv_layers[0].data[l.index].uv
    c=px[(uv[:,1]%1*(h_-1)).astype(int),(uv[:,0]%1*(w-1)).astype(int),:3]; pink=(c[:,1]>.3)&(c[:,0]-c[:,1]>.1)
    strap=(~pink)&(P[:,2]<1.33)&(abs(P[:,0])>.24)&(P[:,1]>-.3)
    for _ in range(2): strap=strap|(np.array([any(strap[j] for j in N[i]) for i in range(k)])&(P[:,2]<1.27)&(abs(P[:,0])>.24)&(P[:,1]>-.3))
    print('STRAP',im.name,strap.sum(),pink.mean().round(2))
cut=(P[:,2]>C['hz']+.2*(P[:,1]+.35))&~strap; hd=comp(cut,int(np.argmax(np.where(abs(P[:,0])<.12,P[:,2],-9)))); dh=geo(hd); pack&=~hd
print('HEAD',hd.sum(),abs(P[hd,0]).max().round(2),P[hd,1].max().round(2))
# the body: as it was, less the limbs
lost=W0[:,[I[n] for n in LIMB]].sum(1); B=W0.copy(); B[:,[I[n] for n in LIMB]]=0; B[:,I['Spine']]+=np.where(lost>.999,1,0); 
thin=B.sum(1)<.35; B[thin,I['Spine']]+=.35; B/=B.sum(1,keepdims=True)
keep=(W0[:,SOFT].sum(1)>.02)|hd; B[:,HEAD]=np.where(keep[:,None],B[:,HEAD],0); B[:,I['Spine']]+=np.maximum(0,1-B.sum(1))
def smooth(M,free,n):
    dg=np.array([len(x) for x in N])[:,None]
    for _ in range(n):
        A_=np.zeros_like(M); np.add.at(A_,E[:,0],M[E[:,1]]); np.add.at(A_,E[:,1],M[E[:,0]]); M=np.where(free[:,None],.5*M+.5*A_/dg,M)
    return M
B[pack&~keep]=0; B[pack&~keep,I['Spine']]=1
B=smooth(B,~keep&~pack,14)
bell=W0[:,I['Bell']]>.02 if 'Bell' in I else np.zeros(k,bool); sf=W0[:,SOFT].sum(1); J=np.zeros((k,nb)); J[:,SOFT]=W0[:,SOFT]; J[:,I['Head']]=1-sf
h=1-ss(0,.03,dh); n_=(1-ss(C['Dn'],C['Dn']+C['Dh'],dh))*(1-h)
G=J*h[:,None]; G[:,I['neck']]+=n_; free=(~hd&~pack&~bell&~strap); B=np.where(free[:,None],B*(1-h-n_)[:,None]+G,B); B[hd]=J[hd]
if bell.any(): B[bell]=0; B[bell,I['Bell']]=W0[bell,I['Bell']]; B[bell,I['Spine']]=1-W0[bell,I['Bell']]
B=smooth(B,free&(dh<.2),1)
F=B.copy(); tot=np.zeros(k)
for side,s in (('Left',1),('Right',-1)):
    X=P[:,0]*s
    seed=int(np.argmax(np.where(P[:,1]<.25,X,-9))); a_=comp(X>C['arm'],seed); d=geo(a_); r=np.where(a_,C['arm']-X,d); a=1-ss(-C['In'],C['Da'],r)
    a=a*np.where(pack&~a_,0,1)*np.where(keep&~a_,0,1); a=smooth(a[:,None],~(a_&(X>C['arm']+C['In']))&~(pack&~a_)&~(keep&~a_),4)[:,0]
    e,w=abs(H[side+'ForeArm'][0]),abs(H[side+'Hand'][0]); f=ss(e-.09,e+.09,X); h=ss(w-.06,w+.05,X); L=np.zeros((k,nb)); L[:,I[side+'Arm']]=1-f; L[:,I[side+'ForeArm']]=f*(1-h); L[:,I[side+'Hand']]=f*h
    F=F*(1-a[:,None])+L*a[:,None]
    z=P[:,2]; seed=int(np.argmin(np.where(X>.05,z,9))); l_=comp((z<C['leg'])&(X>.02),seed); d=geo(l_); a=np.where(l_,1,1-ss(0,C['Dl'],d))*ss(-.02,.10,X)
    a=np.where(l_,1,a)*np.where(pack|(keep&~l_),0,1); a=smooth(a[:,None],~l_&~pack&~keep,6)[:,0]
    kn,fo=H[side+'Leg'][2],C['foot']; f=1-ss(kn-.09,kn+.09,z); g=1-ss(fo-.015,fo+.075,z); L=np.zeros((k,nb)); L[:,I[side+'UpLeg']]=1-f; L[:,I[side+'Leg']]=f*(1-g); L[:,I[side+'Foot']]=f*g
    if C['toe']:
        t=ss(-.02,.07,H[side+'ToeBase'][1]-P[:,1])*ss(.0,.05,fo-z+.02); L[:,I[side+'ToeBase']]=L[:,I[side+'Foot']]*t; L[:,I[side+'Foot']]*=1-t
    F=F*(1-a[:,None])+L*a[:,None]
# four bones a point at most
o4=np.argsort(-F,1)[:,4:]; np.put_along_axis(F,o4,0,1); F[F<.004]=0; F/=F.sum(1,keepdims=True)
NW=F[rep]; print('WEIGHTS',A,'points',k,'moved',int((abs(F-W0).sum(1)>.05).sum()),'pack',int(pack.sum()),'kept',int(keep.sum()))
np.savez(NPZ,names=np.array(names),W=NW,co=co)
for g in o.vertex_groups: g.remove(range(len(co)))
for v,b in zip(*np.nonzero(NW)): o.vertex_groups[int(b)].add([int(v)],float(NW[v,b]),'REPLACE')
if 'Bell' in I: # the bell hangs from the collar, which stays with the chest: it must not swing round with the head
    bpy.context.view_layer.objects.active=arm; bpy.ops.object.mode_set(mode='EDIT'); e=arm.data.edit_bones; e['Bell'].use_connect=False; e['Bell'].parent=e['Spine']; bpy.ops.object.mode_set(mode='OBJECT')
bpy.ops.wm.save_as_mainfile(filepath=OUT)
