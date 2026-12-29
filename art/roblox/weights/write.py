"""python write.py <in.glb> <weights.npz> <out.glb>: puts the new weights in the game file. Points, faces, UVs and pictures stay byte for byte.
Big Moo's bell also moves from the Head bone to the Spine bone, in the same place."""
import json,struct,sys,numpy as np
src,npz,out=sys.argv[1:]; b=bytearray(open(src,'rb').read()); n=struct.unpack('<I',b[12:16])[0]; j=json.loads(b[20:20+n]); off=20+n+8; D=np.load(npz); W=D['W']; co=D['co']; names=list(D['names'])
pr=[p for m in j['meshes'] for p in m['primitives']]; assert len(pr)==1; at=pr[0]['attributes']; skin=j['skins'][0]; jn=[j['nodes'][i]['name'] for i in skin['joints']]
def view(i):
    a=j['accessors'][i]; v=j['bufferViews'][a['bufferView']]; t={5121:'u1',5123:'<u2',5125:'<u4',5126:'<f4'}[a['componentType']]; c={'VEC3':3,'VEC4':4,'VEC2':2,'SCALAR':1,'MAT4':16}[a['type']]
    assert v.get('byteStride') in (None,np.dtype(t).itemsize*c); return np.frombuffer(b,t,a['count']*c,off+v.get('byteOffset',0)+a.get('byteOffset',0)).reshape(-1,c),a
P,_=view(at['POSITION']); J,ja=view(at['JOINTS_0']); V,wa=view(at['WEIGHTS_0']); P=np.stack([P[:,0],-P[:,2],P[:,1]],1); s=np.ptp(P,0).max()/np.ptp(co,0).max(); s=100. if s>50 else 1.
from collections import defaultdict
key=lambda p:tuple(np.round(p*2000).astype(int)); H=defaultdict(list)
for i,c in enumerate(co): H[key(c)].append(i)
idx=np.zeros(len(P),int); worst=0
for i,p in enumerate(P/s):
    k0=key(p); best=(9,0)
    for d in np.ndindex(3,3,3):
        for q in H.get((k0[0]+d[0]-1,k0[1]+d[1]-1,k0[2]+d[2]-1),()): best=min(best,(float(np.abs(co[q]-p).max()),q))
    idx[i]=best[1]; worst=max(worst,best[0])
assert worst<1e-4,worst
w=W[idx]; o=np.argsort(-w,1)[:,:4]; ww=np.take_along_axis(w,o,1); ww/=ww.sum(1,keepdims=True); jj=np.array([jn.index(q) for q in names])[o]; jj[ww==0]=0
assert wa['componentType']==5126; J[:]=jj; V[:]=ww
def M(nd):
    x,y,z,q=nd.get('rotation',[0,0,0,1]); R=np.array([[1-2*(y*y+z*z),2*(x*y-z*q),2*(x*z+y*q)],[2*(x*y+z*q),1-2*(x*x+z*z),2*(y*z-x*q)],[2*(x*z-y*q),2*(y*z+x*q),1-2*(x*x+y*y)]]); m=np.eye(4); m[:3,:3]=R*np.array(nd.get('scale',[1,1,1])); m[:3,3]=nd.get('translation',[0,0,0]); return m
N=j['nodes']; ix={x.get('name'):i for i,x in enumerate(N)}
if 'Bell' in ix:
    m=M(N[ix['neck']])@M(N[ix['Head']])@M(N[ix['Bell']]); N[ix['Head']]['children'].remove(ix['Bell']); N[ix['Spine']]['children'].append(ix['Bell'])
    sc=np.linalg.norm(m[:3,:3],axis=0); R=m[:3,:3]/sc; K=np.array([[R[0,0]-R[1,1]-R[2,2],0,0,0],[R[0,1]+R[1,0],R[1,1]-R[0,0]-R[2,2],0,0],[R[0,2]+R[2,0],R[1,2]+R[2,1],R[2,2]-R[0,0]-R[1,1],0],[R[2,1]-R[1,2],R[0,2]-R[2,0],R[1,0]-R[0,1],R.trace()]])/3
    e,v=np.linalg.eigh(K); N[ix['Bell']].update(translation=m[:3,3].tolist(),rotation=v[:,-1].tolist(),scale=sc.tolist()); assert np.abs(M(N[ix['Bell']])-m).max()<1e-3
js=json.dumps(j,separators=(',',':')).encode(); js+=b' '*(-len(js)%4); bin_=bytes(b[20+n:]); r=b'glTF'+struct.pack('<II',2,20+len(js)+len(bin_))+struct.pack('<I',len(js))+b'JSON'+js+bin_; open(out,'wb').write(r)
print(out,len(b),len(r),'match error',worst)
