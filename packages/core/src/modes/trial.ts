import { Autopilot } from '../ai/autopilot.js';
import { GhostPlayer, GhostRecorder, type Ghost } from '../movement/ghost.js';
import { createMoveState, speedOf, stepMovement, unpackState } from '../movement/movement.js';
import { armorMovement, type ArmorClass } from '../movement/params.js';
import { worldFromMap } from '../movement/world.js';
import type { LoadedMap, MapDef, RouteDef } from '../terrain/map.js';
import { RouteTimer } from './routeTimer.js';

/** Time-trial courses: maps with a start, a finish and named lines. */
export const isTrialMap = (def: MapDef): boolean =>
  (def.checkpoints?.length ?? 0) > 0 && (def.routes?.length ?? 0) > 0;

/** Longest run a leaderboard accepts (s). */
export const TRIAL_MAX_SECONDS = 600;
/** How far from a spawn point a run may start (m). */
const START_SLACK_M = 25;

export interface TrialVerdict {
  ok: boolean;
  reason?: string;
  timeSec?: number;
  ticks?: number;
  route?: string;
  armor?: ArmorClass;
}

/**
 * Check a time-trial run by replaying it. A ghost is the start state plus every input frame
 * and movement is deterministic, so the replay reproduces the run exactly: the leaderboard
 * trusts what the replay says, never the time the client reports. Refused: other maps, tuned
 * movement, starts away from the spawns, runs that do not finish on a single line.
 */
export function verifyTrialRun(ghost: Ghost, map: LoadedMap): TrialVerdict {
  const no = (reason: string): TrialVerdict => ({ ok: false, reason });
  if (!ghost || ghost.version !== 1) return no('not a ghost');
  if (ghost.mapId !== map.def.id) return no('ghost is for another course');
  if (!isTrialMap(map.def)) return no('not a time-trial course');
  if (ghost.tickRate !== 60) return no('runs are recorded at 60 Hz');
  let base;
  try {
    base = armorMovement(ghost.armor);
  } catch {
    return no('unknown armor');
  }
  if (JSON.stringify(ghost.params) !== JSON.stringify(base)) return no('tuned movement');
  let player: GhostPlayer;
  try {
    player = new GhostPlayer(ghost, worldFromMap(map));
  } catch (e) {
    return no(e instanceof Error ? e.message : 'corrupt ghost');
  }
  if (player.frames.length > TRIAL_MAX_SECONDS * 60) return no('run too long');
  const s0 = unpackState(ghost.start);
  const nearSpawn = map.spawns.some(
    (sp) =>
      sp.team === 0 && Math.hypot(sp.position[0] - s0.px, sp.position[2] - s0.pz) <= START_SLACK_M,
  );
  if (!nearSpawn) return no('run does not start at the course start');
  if (Math.hypot(s0.vx, s0.vy, s0.vz) > 1) return no('run does not start at rest');
  const timer = new RouteTimer(map.def, 60);
  const s = player.state;
  while (player.step()) {
    const r = timer.update(s.px, s.pz, speedOf(s));
    if (r) {
      if (r.route === 'mixed' || r.route === 'unknown') return no('run did not follow one line');
      return { ok: true, timeSec: r.timeSec, ticks: r.ticks, route: r.route, armor: ghost.armor };
    }
  }
  return no('run did not finish');
}

/**
 * Drive the autopilot down one line and keep the inputs as a ghost: how the developer ghosts
 * are made (tools/dev-ghosts.ts). Returns null if the autopilot does not finish.
 */
export function recordAutopilotGhost(
  map: LoadedMap,
  route: RouteDef,
  armor: ArmorClass,
  maxSec = 300,
): Ghost | null {
  const p = armorMovement(armor);
  const world = worldFromMap(map);
  const spawn = map.spawns.find((sp) => sp.team === 0)!.position;
  const s = createMoveState(spawn[0], spawn[1], spawn[2], p);
  const rec = new GhostRecorder(map.def.id, armor, p, 60, s);
  const pilot = new Autopilot(route.waypoints);
  const timer = new RouteTimer(map.def, 60);
  const ground = (x: number, z: number) => world.terrain.sampleSmooth(x, z);
  for (let t = 0; t < maxSec * 60; t++) {
    const f = pilot.next(s, p, ground);
    rec.push(f);
    stepMovement(s, f, p, world, 1 / 60);
    const r = timer.update(s.px, s.pz, speedOf(s));
    if (r) {
      if (r.route !== route.name) return null;
      const g = rec.finish({ label: `Dev · ${route.name} · ${armor}`, timeSec: r.timeSec });
      delete g.recordedAt; // keep committed ghost files stable
      return g;
    }
  }
  return null;
}

/** Developer ghosts per course, loaded on demand (they are large; only trial maps need them). */
const DEV_GHOSTS: Record<string, () => Promise<{ default: unknown }>> = {
  route_timer: () => import('../data/ghosts/route_timer.json'),
  trial_canyon: () => import('../data/ghosts/trial_canyon.json'),
};

export async function loadDevGhosts(mapId: string): Promise<Ghost[]> {
  const load = DEV_GHOSTS[mapId];
  return load ? ((await load()).default as Ghost[]) : [];
}
