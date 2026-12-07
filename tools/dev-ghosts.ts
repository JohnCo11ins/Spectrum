/**
 * Record the developer ghosts for every time-trial course: the autopilot drives each line in
 * Medium armor and its inputs are saved to packages/core/src/data/ghosts/<course>.json. The
 * client races them until you have a ghost of your own. Run after changing a course, movement
 * or the autopilot: `npm run ghosts`. CI checks the files still replay (test/trial.test.ts).
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Maps, isTrialMap, loadMap, recordAutopilotGhost, verifyTrialRun } from '@spectrum/core';

const out = join(import.meta.dirname, '../packages/core/src/data/ghosts');
let failed = false;
for (const def of Object.values(Maps).filter(isTrialMap)) {
  const map = loadMap(def);
  const ghosts = [];
  for (const route of def.routes!) {
    const g = recordAutopilotGhost(map, route, 'Medium');
    const v = g && verifyTrialRun(g, map);
    if (!g || !v?.ok) {
      console.error(`FAIL ${def.id} ${route.name}: ${v?.reason ?? 'autopilot did not finish'}`);
      failed = true;
      continue;
    }
    console.log(`${def.id} ${route.name}: ${v.timeSec!.toFixed(2)} s`);
    ghosts.push(g);
  }
  writeFileSync(join(out, `${def.id}.json`), JSON.stringify(ghosts) + '\n');
}
process.exit(failed ? 1 : 0);
