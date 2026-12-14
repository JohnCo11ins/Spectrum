# Blender: rigid weights for hard gold parts (buckles, bell, horns, nose ring). Run: blender -b --python rigid.py -- team_<a>.glb out.npz
import bpy, sys, numpy as np, colorsys, collections
args = sys.argv[sys.argv.index('--')+1:]
path, out = args
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=path)
o = [x for x in bpy.data.objects if x.type=='MESH' and x.vertex_groups][0]
me=o.data; names=[g.name for g in o.vertex_groups]; nb=len(names)
arm=[x for x in bpy.data.objects if x.type=='ARMATURE'][0]
img=[n for n in me.materials[0].node_tree.nodes if n.type=='TEX_IMAGE'][0].image
W,H=img.size; px=np.array(img.pixels[:]).reshape(H,W,4)
nv=len(me.vertices)
vcol=np.zeros((nv,3)); cnt=np.zeros(nv); uv=me.uv_layers.active.data
for l in me.loops:
    u,v=uv[l.index].uv; x=min(int(u%1*W),W-1); y=min(int(v%1*H),H-1)
    vcol[l.vertex_index]+=px[y,x,:3]; cnt[l.vertex_index]+=1
vcol/=np.maximum(cnt,1)[:,None]
co=np.array([tuple(v.co) for v in me.vertices])  # local coords (match glb after axis conv)
wco=np.array([tuple(o.matrix_world@v.co) for v in me.vertices])
Wt=np.zeros((nv,nb))
for v in me.vertices:
    for g in v.groups: Wt[v.index,g.group]=g.weight
def isgold(c):
    h,l,s=colorsys.rgb_to_hls(*c); return 0.07<h<0.17 and s>0.45 and l>0.2
gold=np.array([isgold(c) for c in vcol])
adj=[set() for _ in range(nv)]
for e in me.edges:
    a,b=e.vertices; adj[a].add(b); adj[b].add(a)
key=collections.defaultdict(list)
for i,c in enumerate(wco): key[tuple((c*1000).round().astype(int))].append(i)
for l in key.values():
    for a in l:
        adj[a].update(x for x in l if x!=a)
seen=np.zeros(nv,bool); cl=[]
for i in np.where(gold)[0]:
    if seen[i]: continue
    st=[i]; seen[i]=True; comp=[]
    while st:
        x=st.pop(); comp.append(x)
        for y in adj[x]:
            if gold[y] and not seen[y]: seen[y]=True; st.append(y)
    if len(comp)>=8: cl.append(comp)
bonehead={b.name: np.array(arm.matrix_world@b.head_local) for b in arm.data.bones}
idx={n:i for i,n in enumerate(names)}
LIMB=('Arm','ForeArm','Hand','Ear','Comb','Bell','Leg','Foot','ToeBase','UpLeg')
HEAD={'Head','headfront','head_end','neck'}
newW=Wt.copy(); touched=np.zeros(nv); part=-np.ones(nv,int)
report=[]
for c in cl:
    c=np.array(c); avg=Wt[c].mean(0); m=wco[c].mean(0)
    limb=sum(avg[i] for i in range(nb) if names[i].endswith(LIMB) and names[i]!='Bell')
    if len(c)>400 or limb>0.5:
        report.append(('skip(limb)',len(c),m.round(2),0,[])); continue
    w=avg.copy()
    tag='body'
    if False:
        pass
    elif sum(avg[idx[n]] for n in HEAD if n in idx)>0.5:
        w=np.array([0 if names[i].endswith(LIMB) else avg[i] for i in range(nb)]); tag='head'
    else:
        dom=names[int(np.argmax(avg))]
        # keep a limb bone only if it owns the part outright (a ring on a hand)
        for i in range(nb):
            if names[i].endswith(LIMB) and not (names[i]==dom and avg[i]>0.6): w[i]=0
            if names[i] in HEAD or names[i]=='Head': w[i]=0
    keep=np.argsort(-w)[:4]; w2=np.zeros(nb); w2[keep]=w[keep]; w2/=w2.sum()
    # part + one ring rigid, second ring half way back to the skin
    ring1=set(c.tolist())
    for x in c: ring1|=adj[x]
    ring2=set()
    for x in ring1: ring2|=adj[x]
    ring2-=ring1
    for x in ring1: newW[x]=w2; touched[x]=1; part[x]=len(report)
    for x in ring2:
        if touched[x]==0: newW[x]=0.5*Wt[x]+0.5*w2; touched[x]=0.5
    before=Wt[c].std(0).sum()
    report.append((tag,len(c),m.round(2),round(before,2),[(names[i],round(w2[i],2)) for i in np.argsort(-w2)[:4] if w2[i]>0]))
for r in report: print('PART',*r)
# top-4 per vertex
J=np.zeros((nv,4),int); Wo=np.zeros((nv,4))
for v in range(nv):
    k=np.argsort(-newW[v])[:4]; J[v]=k; Wo[v]=newW[v][k]
Wo/=np.maximum(Wo.sum(1,keepdims=True),1e-9)
np.savez(out, names=np.array(names), J=J, W=Wo, co=co, changed=np.where(touched>0)[0], part=part)
print('CHANGED', int((touched>0).sum()))
