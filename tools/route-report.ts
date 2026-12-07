/**
 * Route report: drives the autopilot down every line of a route map with every
 * armor class and records times, max speed and glitch checks. Writes
 * artifacts/route-times.csv for the tuning sheet. Usage:
 *   npx tsx tools/route-report.ts [mapId]
 */
import { ARMOR_CLASSES, Maps, loadMap, runRoute, type RouteRun } from '@spectrum/core';
import { writeArtifact } from './lib.js';

if (import.meta.url === `file://${process.argv[1]}`) {
  const mapId = process.argv[2] ?? 'route_timer';
  const map = loadMap(Maps[mapId]!);
  const rows: RouteRun[] = [];
  for (const armor of ARMOR_CLASSES)
    for (const r of map.def.routes ?? []) rows.push(runRoute(map, r, armor));
  console.table(
    rows.map((r) => ({
      armor: r.armor,
      route: r.route,
      finished: r.finished,
      time: r.timeSec.toFixed(2),
      identified: r.identified,
      maxKmh: r.maxSpeedKmh.toFixed(0),
      below: r.belowGround,
      jump: r.maxSpeedJump.toFixed(2),
    })),
  );
  const csv = [
    'armor,route,finished,time_s,identified,max_kmh',
    ...rows.map(
      (r) =>
        `${r.armor},${r.route},${r.finished},${r.timeSec.toFixed(3)},${r.identified},${r.maxSpeedKmh.toFixed(1)}`,
    ),
  ].join('\n');
  console.log('wrote', writeArtifact('route-times.csv', csv + '\n'));
}
