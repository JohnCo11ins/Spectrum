"""Take leftover animation clips out of an animal model file (performance audit 1).

    pip install lz4 zstandard
    python3 tools/strip-clips.py assets/Animals.rbxm

The game moves every animal in code (src/shared/rig.ts), so the clips and poses that Studio's importer
leaves in the models only make the file, every player's download and every spawn heavier. Everything
else in the file is kept exactly as it was: only item numbers change.
"""

import struct
import sys
import lz4.block
import zstandard
CLIPS = {'Pose', 'Keyframe', 'KeyframeSequence', 'AnimationController', 'ObjectValue', 'CFrameValue'}
src = dst = sys.argv[1]
drop = CLIPS


def dec(b, n):
    a = 0
    r = []
    for k in range(n):
        v = b[k] << 24 | b[n + k] << 16 | b[2 * n + k] << 8 | b[3 * n + k]
        a += v >> 1 ^ -(v & 1)
        r.append(a)
    return r


def enc(xs):
    n = len(xs)
    o = bytearray(4 * n)
    p = 0
    for k, x in enumerate(xs):
        d = x - p
        p = x
        v = (d << 1 ^ d >> 31) & 4294967295
        o[k], o[n + k], o[2 * n + k], o[3 * n + k] = (v >> 24, v >> 16 & 255, v >> 8 & 255, v & 255)
    return bytes(o)
d = open(src, 'rb').read()
i = 32
ch = []
while i < len(d):
    nm = d[i:i + 4]
    cl, ul, _ = struct.unpack('<III', d[i + 4:i + 16])
    i += 16
    raw = d[i:i + (cl or ul)]
    orig = d[i - 16:i + (cl or ul)]
    i += cl or ul
    if cl:
        raw = zstandard.ZstdDecompressor().decompress(raw, max_output_size=ul) if raw[:4] == b'(\xb5/\xfd' else lz4.block.decompress(raw, uncompressed_size=ul)
    ch.append((nm, raw, orig))
    if nm == b'END\x00':
        break
T = {}
R = {}
cls = {}
for nm, raw, _ in ch:
    if nm == b'INST':
        t, l = struct.unpack('<II', raw[:8])
        c = raw[8:8 + l].decode()
        n, = struct.unpack('<I', raw[9 + l:13 + l])
        ids = dec(raw[13 + l:], n)
        cls[t] = c
        if c not in drop:
            T[t] = len(T)
            for x in ids:
                R[x] = None
for k, x in enumerate(sorted(R)):
    R[x] = k


def pack(nm, raw):
    c = lz4.block.compress(raw, store_size=False, mode='high_compression')
    return nm + struct.pack('<III', len(c), len(raw), 0) + c
out = bytearray(d[:16] + struct.pack('<ii', len(T), len(R)) + d[24:32])
for nm, raw, orig in ch:
    if nm in (b'INST', b'PROP'):
        t, l = struct.unpack('<II', raw[:8])
        if t not in T:
            continue
        head = struct.pack('<I', T[t])
        if nm == b'INST':
            n, = struct.unpack('<I', raw[9 + l:13 + l])
            ids = [R[x] for x in dec(raw[13 + l:], n)]
            raw = head + raw[4:13 + l] + enc(ids) + raw[13 + l + 4 * n:]
        else:
            if raw[8 + l] == 19:
                b = raw[9 + l:]
                n = len(b) // 4
                v = dec(b, n)
                print('ref prop', cls[t], raw[8:8 + l], v[:5])
                raw = raw[:9 + l] + enc([R.get(x, -1) for x in v])
            raw = head + raw[4:]
        out += pack(nm, raw)
    elif nm == b'PRNT':
        n, = struct.unpack('<I', raw[1:5])
        a = dec(raw[5:], n)
        b = dec(raw[5 + 4 * n:], n)
        keep = [(R[x], -1 if y == -1 else R[y]) for x, y in zip(a, b) if x in R]
        out += pack(nm, raw[:1] + struct.pack('<I', len(keep)) + enc([k[0] for k in keep]) + enc([k[1] for k in keep]))
    else:
        out += orig
        print('kept', nm, len(raw))
open(dst, 'wb').write(out)
print(len(d), '->', len(out), len(R), 'instances')
