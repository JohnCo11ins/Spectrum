/**
 * Replay a server input recording (RECORD_DIR=... on the server writes one per
 * player life). Re-simulates the inputs and server-side changes and checks the
 * result against the recorded end state, so a bug report can be reproduced
 * deterministically and stepped through in a debugger.
 *
 *   npm run replay -- artifacts/recordings/player3-life2-1733550000000.json
 */
import { readFileSync } from 'node:fs';
import {
  Maps,
  PLAYER_PACKED_LENGTH,
  loadMap,
  packPlayer,
  replayRecording,
  worldFromMap,
  type InputRecording,
} from '@spectrum/core';

const file = process.argv[2];
if (!file) {
  console.error('usage: npm run replay -- <recording.json>');
  process.exit(2);
}
const rec = JSON.parse(readFileSync(file, 'utf8')) as InputRecording;
const def = Maps[rec.mapId];
if (!def) {
  console.error(`unknown map ${rec.mapId}`);
  process.exit(2);
}
const world = worldFromMap(loadMap(def));
const t0 = performance.now();
const end = packPlayer(replayRecording(rec, world), true);
const ms = performance.now() - t0;
const frames = Buffer.from(rec.frames, 'base64').length / 9;
console.log(
  `${file}\n  ${rec.note ?? ''}\n  map ${rec.mapId}, ${rec.armor}, player ${rec.owner}, ` +
    `${frames} inputs (${(frames / rec.tickRate).toFixed(1)} s), ${rec.changes.length} server changes, ` +
    `replayed in ${ms.toFixed(1)} ms`,
);
const diffs: string[] = [];
for (let i = 0; i < PLAYER_PACKED_LENGTH; i++)
  if (end[i] !== rec.end[i]) diffs.push(`  [${i}] recorded ${rec.end[i]} replayed ${end[i]}`);
if (diffs.length) {
  console.error(`DIVERGED in ${diffs.length} fields:\n${diffs.join('\n')}`);
  process.exit(1);
}
console.log('  replay matches the recorded end state exactly');
