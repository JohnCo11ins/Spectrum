#!/bin/zsh
# Pose sheets of Flint without Studio: ./run.sh [name,name...]  ->  ../work/sim_*.png
cd ${0:a:h}; W=../work; rm -rf $W/sim; rm -f $W/sim_*.png(N); mkdir -p $W/sim
../../../roblox/node_modules/.bin/esbuild poses.ts --bundle --platform=node --outfile=$W/sim/poses.cjs --log-level=warning && node $W/sim/poses.cjs $W $1 || exit 1
/Applications/Blender.app/Contents/MacOS/Blender -b $W/flint_built.blend --python-exit-code 1 --python render.py 2>&1 | grep -E "Error|Traceback|line |SHEET"
ls $W/sim_*.png
