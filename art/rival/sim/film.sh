#!/bin/zsh
# Films Flint's idles and combat: ./film.sh  ->  ../work/flint_idle.mp4 and flint_combat.mp4
cd ${0:a:h}; W=../work; mkdir -p $W/sim
../../../roblox/node_modules/.bin/esbuild clips.ts --bundle --platform=node --outfile=$W/sim/clips.cjs --log-level=warning || exit 1
(( $# )) || set -- idle combat
for n in $@; do (node $W/sim/clips.cjs $W $n && /Applications/Blender.app/Contents/MacOS/Blender -b $W/flint_built.blend --python-exit-code 1 --python film.py -- $n 2>&1 | grep -E "FILM|Error|line ") & done; wait
