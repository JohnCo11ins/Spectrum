"""python turn.py <in.glb> <out.glb>: turns every joint half round its own length, last step before an upload.
Roblox's upload service (open_cloud_invoke) stores joints that way round compared with Studio's own importer, which made
the first animals', Violet's and Flint's templates: without this the bodies face backwards in the game. The skin itself does not move.
Not for heroes whose template came from the upload service too (Celeste)."""
import json,struct,sys,numpy as np
src,out=sys.argv[1:]; b=bytearray(open(src,'rb').read()); n=struct.unpack('<I',b[12:16])[0]; j=json.loads(b[20:20+n]); off=20+n+8
j.pop('animations',None) # the game animates every hero in code
assert not j.get('extras',{}).get('turned'),'already turned'
N=j['nodes']; s=j['skins'][0]; J=set(s['joints']); up={c:i for i,x in enumerate(N) for c in x.get('children',[])}
def mul(a,c): x,y,z,w=a; X,Y,Z,W=c; return [w*X+x*W+y*Z-z*Y,w*Y-x*Z+y*W+z*X,w*Z+x*Y-y*X+z*W,w*W-x*X-y*Y-z*Z]
def world(N,i):
    m=np.eye(4)
    while i is not None:
        x,y,z,q=N[i].get('rotation',[0,0,0,1]); R=np.array([[1-2*(y*y+z*z),2*(x*y-z*q),2*(x*z+y*q)],[2*(x*y+z*q),1-2*(x*x+z*z),2*(y*z-x*q)],[2*(x*z-y*q),2*(y*z+x*q),1-2*(x*x+y*y)]])
        l=np.eye(4); l[:3,:3]=R*np.array(N[i].get('scale',[1,1,1])); l[:3,3]=N[i].get('translation',[0,0,0]); m=l@m; i=up.get(i)
    return m
H=[0,1,0,0]; F=np.diag([-1.,1,-1,1]); before={i:world(N,i) for i in range(len(N))}
for i,x in enumerate(N):
    assert 'matrix' not in x; q=x.get('rotation',[0,0,0,1])
    if up.get(i) in J: t=x.get('translation',[0,0,0]); x['translation']=[-t[0],t[1],-t[2]]; q=mul([0,-1,0,0],q)
    if i in J: q=mul(q,H)
    if i in J or up.get(i) in J: x['rotation']=q
for i in range(len(N)): assert np.abs(world(N,i)-before[i]@(F if i in J else np.eye(4))).max()<1e-4*max(1,np.abs(before[i]).max()),N[i].get('name')
A=j['accessors'][s['inverseBindMatrices']]; V=j['bufferViews'][A['bufferView']]
I=np.frombuffer(b,'<f4',A['count']*16,off+V.get('byteOffset',0)+A.get('byteOffset',0)).reshape(-1,4,4); I[:]=I@F.astype('f4')
A.pop('min',None); A.pop('max',None); j.setdefault('extras',{})['turned']=True
js=json.dumps(j,separators=(',',':')).encode(); js+=b' '*(-len(js)%4); r=b'glTF'+struct.pack('<II',2,20+len(js)+len(b)-20-n)+struct.pack('<I',len(js))+b'JSON'+js+bytes(b[20+n:]); open(out,'wb').write(r); print(out,'turned',len(J),'joints')
