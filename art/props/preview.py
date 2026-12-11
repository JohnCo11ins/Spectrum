"""
Preview a model from art/props/out in Roblox Studio's edit view without uploading anything:
sends the mesh and its half-size textures in chunks over Studio's MCP bridge and builds them
there as EditableMeshes and EditableImages (which work in edit mode without publishing).

Usage: python3 art/props/preview.py <model> <x> <y> <z> [--keep-textures]
Needs the scratchpad bridge scripts (lua.sh). Removes the previous preview first.
"""
import sys, os, json, base64, struct, subprocess

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, 'out')
BRIDGE = os.environ.get('BRIDGE', '/private/tmp/claude-501/s/254375723605/scratchpad')
CHUNK = 350_000

def run(code, tag):
    path = os.path.join(BRIDGE, f'pv_{tag}.lua')
    with open(path, 'w') as f: f.write(code)
    r = subprocess.run(['zsh', os.path.join(BRIDGE, 'lua.sh'), 'Edit', path], capture_output=True, text=True)
    out = r.stdout.strip().splitlines()
    return out[-1] if out else r.stderr.strip()

def send(key, blob):
    b64 = base64.b64encode(blob).decode()
    run(f'_G.pv = _G.pv or {{}} _G.pv[{json.dumps(key)}] = {{}} return 1', 'init')
    for i in range(0, len(b64), CHUNK):
        run(f'table.insert(_G.pv[{json.dumps(key)}], "{b64[i:i + CHUNK]}") return 1', 'chunk')

def main():
    name = sys.argv[1]; ox, oy, oz = map(float, sys.argv[2:5])
    keep = '--keep-textures' in sys.argv
    data = json.load(open(os.path.join(OUT, f'{name}.json')))
    mats = list(data.keys())
    if not keep:
        for m in mats:
            for suf in ('color', 'normal'):
                raw = os.path.join(OUT, 'raw', f'{m}_{suf}.rgba')
                if os.path.exists(raw): send(f'tex_{m}_{suf}', open(raw, 'rb').read())
    for m in mats:
        g = data[m]
        blob = struct.pack(f'<{len(g["p"])}f', *g['p']) + struct.pack(f'<{len(g["n"])}f', *g['n']) + struct.pack(f'<{len(g["uv"])}f', *g['uv'])
        send(f'mesh_{m}', blob)
    build = open(os.path.join(HERE, 'preview_build.luau')).read()
    print(run(build.replace('__MATS__', json.dumps(mats)[1:-1]).replace('__NAME__', name).replace('__O__', f'{ox},{oy},{oz}'), 'build'))

main()
