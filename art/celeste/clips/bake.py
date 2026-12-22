"""
work/clips/*.json (extract.py) to roblox/src/shared/clipsCeleste.ts, with the tools and in the format of
art/violet/clips/bake.py: her walk, run and sprint, and her whole-body moves.
"""
import os
here = os.path.dirname(os.path.abspath(__file__)); code = open(f'{here}/../../violet/clips/bake.py').read(); W = f'{here}/../work/clips'; OUT = f'{here}/../../../roblox/src/shared/clipsCeleste.ts'
import json, math
part = lambda a, b: code[code.index(a):code.index(b)]
exec(part("load = lambda", "# ---- step cycles")); exec(part("N = 24;", "gait('walk'"))
gait('walk', 'walk', 0, 31); gait('run', 'run', 0, 19); gait('sprint', 'sprint', 0, 17, .07, 1.5)
# She runs tall: Meshy's runner kicks his heels up to his seat, which would throw her skirt over her back.
import re
def calm(m):
    rows = json.loads(m[2]); return m[1] + '[' + ', '.join('[' + ', '.join(f'{x:g}' for x in (r[0], round(r[1] if r[1] < .06 else .06 + (r[1] - .06) * .4, 4), round(max(r[2], -1 + (r[2] + 1) * .35), 3), r[3])) + ']' for r in rows) + ']'
gaits[1:] = [re.sub(r'(foot: )(\[\[.*?\]\])', calm, g) for g in gaits[1:]]
exec(part("ABC = ", "clip('catwalk'"))
clip('sway', 'joyful', 0, 196); clip('bow', 'bow', 0, 230); clip('wave', 'wave', 0, 160); clip('look', 'look', 0, 338); clip('cherish', 'cherish', 0, 470)
open(OUT, 'w').write(f"""/**
 * Celeste's captured movement, baked by art/celeste/clips/bake.py from her Meshy clips. Don't edit by hand.
 * The format is that of shared/clips.ts.
 */
import type {{ Gait }} from './clips';

export const CELESTE_GAITS: Record<'walk' | 'run' | 'sprint', Gait> = {{
{chr(10).join(gaits)}
}};

export type CelesteClipId = 'sway' | 'bow' | 'wave' | 'look' | 'cherish';
export const CELESTE_CLIPS: Record<CelesteClipId, {{ seconds: number; data: string }}> = {{
{chr(10).join(clips)}
}};
""")
