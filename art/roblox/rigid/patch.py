# Write rigid.py weights into a copy of the glb (only JOINTS_0/WEIGHTS_0 bytes change). Run: python3 patch.py team_<a>.glb out.npz rigid_<a>.glb
import json,struct,sys,numpy as np
src,npz,dst=sys.argv[1:]
b=open(src,'rb').read()
L=struct.unpack('<I',b[12:16])[0]; j=json.loads(b[20:20+L])
binoff=20+L+8; BL=struct.unpack('<I',b[20+L:24+L])[0]
bin_=bytearray(b[binoff:binoff+BL])
d=np.load(npz)
prim=j['meshes'][0]['primitives'][0]['attributes']
def acc(k):
    a=j['accessors'][prim[k]]; bv=j['bufferViews'][a['bufferView']]
    return a,bv,bv.get('byteOffset',0)+a.get('byteOffset',0)
a,bv,off=acc('POSITION'); n=a['count']
assert bv.get('byteStride',12) in (12,), bv
pos=np.frombuffer(bytes(bin_[off:off+n*12]),'<f4').reshape(n,3)
bl=np.stack([pos[:,0],-pos[:,2],pos[:,1]],1)*100
err=np.abs(bl-d['co']).max(); print('order check max err',err); assert err<1e-2
joints=[j['nodes'][i]['name'] for i in j['skins'][0]['joints']]
ji={n:i for i,n in enumerate(joints)}
names=list(d['names']); J=np.vectorize(lambda k: ji[names[k]])(d['J']).astype('u1'); W=d['W'].astype('<f4')
a,bv,off=acc('JOINTS_0'); assert a['componentType']==5121 and bv.get('byteStride',4)==4
oldJ=np.frombuffer(bytes(bin_[off:off+n*4]),'u1').reshape(n,4)
a2,bv2,off2=acc('WEIGHTS_0'); assert bv2.get('byteStride',16)==16
oldW=np.frombuffer(bytes(bin_[off2:off2+n*16]),'<f4').reshape(n,4)
ch=d['changed']
# unchanged verts keep their original bytes exactly
NJ=oldJ.copy(); NW=oldW.copy(); NJ[ch]=J[ch]; NW[ch]=W[ch]
NJ[NW==0]=0
bin_[off:off+n*4]=NJ.tobytes(); bin_[off2:off2+n*16]=NW.tobytes()
out=b[:binoff]+bytes(bin_)+b[binoff+BL:]
open(dst,'wb').write(out); print('wrote',dst,len(ch),'verts reweighted')
