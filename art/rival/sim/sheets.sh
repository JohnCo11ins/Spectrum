#!/bin/zsh
# Contact sheets: [HERO=Violet] ./sheets.sh "combat 0 6 29 36" ...  (film, view, step, first frame, count)
cd ${0:a:h}; case ${HERO:-Flint} in Flint) export WORK=${PWD:h}/work;; Violet) export WORK=${PWD:h:h}/violet/work;; esac
rm -f $WORK/sheet_*.png(N)
for a in "$@"; do /Applications/Blender.app/Contents/MacOS/Blender -b --python sheet.py -- ${=a} >/dev/null 2>&1 & done; wait; ls $WORK/sheet_*
