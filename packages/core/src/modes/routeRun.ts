import { Autopilot } from '../ai/autopilot.js';
import { armorMovement, type ArmorClass, type ArmorMovement } from '../movement/params.js';
import { createMoveState, speedOf, stepMovement } from '../movement/movement.js';
import { worldFromMap } from '../movement/world.js';
import type { LoadedMap, RouteDef } from '../terrain/map.js';
import { RouteTimer } from './routeTimer.js';

/**
 * Drives the autopilot down one route of a route map with one armor class and
 * records the time, max speed and glitch counters (steps below the ground, the
 * biggest per-tick speed gain). Shared by the route test and tools/route-report.ts.
 */
export interface RouteRun {
  armor: ArmorClass;
  route: string;
  finished: boolean;
  timeSec: number;
  identified: string;
  maxSpeedKmh: number;
  belowGround: number;
  maxSpeedJump: number;
}

export function runRoute(
  map: LoadedMap,
  route: RouteDef,
  armor: ArmorClass,
  params?: ArmorMovement,
  maxSec = 240,
): RouteRun {
  const p = params ?? armorMovement(armor);
  const world = worldFromMap(map);
  const spawn = map.spawns.find((s) => s.team === 0)!.position;
  const s = createMoveState(spawn[0], spawn[1], spawn[2], p);
  const pilot = new Autopilot(route.waypoints);
  const timer = new RouteTimer(map.def, 60);
  const ground = (x: number, z: number) => world.terrain.sampleSmooth(x, z);
  let belowGround = 0;
  let maxSpeedJump = 0;
  let prev = 0;
  for (let t = 0; t < maxSec * 60; t++) {
    const f = pilot.next(s, p, ground);
    stepMovement(s, f, p, world, 1 / 60);
    const spd = speedOf(s);
    if (s.py < ground(s.px, s.pz) - 1e-6) belowGround++;
    if (t > 0) maxSpeedJump = Math.max(maxSpeedJump, spd - prev);
    prev = spd;
    const r = timer.update(s.px, s.pz, spd);
    if (r) {
      return {
        armor,
        route: route.name,
        finished: true,
        timeSec: r.timeSec,
        identified: r.route,
        maxSpeedKmh: r.maxSpeed * 3.6,
        belowGround,
        maxSpeedJump,
      };
    }
  }
  return {
    armor,
    route: route.name,
    finished: false,
    timeSec: NaN,
    identified: `stuck near ${s.px.toFixed(0)},${s.pz.toFixed(0)} wp ${pilot.index}`,
    maxSpeedKmh: timer.maxSpeed * 3.6,
    belowGround,
    maxSpeedJump,
  };
}
