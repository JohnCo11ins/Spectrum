#!/bin/zsh
# Films a hero's idles and combat: [HERO=Violet] ./film.sh [idle] [combat]  ->  <hero's art folder>/work/<hero>_idle.mp4 ...
cd ${0:a:h}; export HERO=${HERO:-Flint}
case $HERO in Flint) export WORK=${PWD:h}/work;; Violet) export WORK=${PWD:h:h}/violet/work;; Celeste) export WORK=${PWD:h:h}/celeste/work;; esac
B=/Applications/Blender.app/Contents/MacOS/Blender; W=$WORK; BL=$W/${HERO:l}_built.blend; mkdir -p $W/sim
# Until Celeste has a body, she is filmed on Violet's.
[ $HERO = Celeste ] && { cp -n ${PWD:h:h}/violet/work/bones.json $W/ 2>/dev/null; BL=${PWD:h:h}/violet/work/violet_film.blend; }
[ $HERO = Violet ] && { [ $W/violet_film.blend -nt $BL ] || { $B -b $BL --python-exit-code 1 --python upright.py 2>&1 | grep -E 'UPRIGHT|Error'; rm -f $W/bones.json; }; BL=$W/violet_film.blend; }
[ -f $W/bones.json ] || BONES=$W/bones.json $B -b $BL --python-exit-code 1 --python ../measure.py 2>&1 | grep -E "Error|line |M size"
../../../roblox/node_modules/.bin/esbuild clips.ts --bundle --platform=node --outfile=$W/sim/clips.cjs --log-level=warning || exit 1
(( $# )) || set -- idle combat
for n in $@; do (node $W/sim/clips.cjs $W $n $HERO && [ -z "$DRY" ] && $B -b $BL --python-exit-code 1 --python film.py -- $n 2>&1 | grep -E "FILM|Error|line ") & done; wait
