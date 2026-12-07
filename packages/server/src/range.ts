/**
 * Weapon and vehicle test range (Sprint 8 carry-over). RANGE=1 turns a server into a range:
 * target dummies stand at fixed distances in front of team 0's base, one per armor class, some
 * strafing, and respawn on their spot. The base's stations and Launch Pad work as usual, so any
 * loadout and vehicle can be tried; turrets ignore the dummies and the match never ends.
 * The client shows a damage meter from the hit events (ui/rangeHud.ts).
 */
import type { ArmorClass, InputFrame } from '@spectrum/core';

export interface RangeSpot {
  /** Metres from the spawn, toward the middle of the map. */
  distance: number;
  /** Metres to the side (positive: right, looking from the spawn). */
  side: number;
  armor: ArmorClass;
  /** Strafes left and right (practice leading shots). */
  strafe: boolean;
}

/** The range layout. Names come from it, so keep the labels short. */
export const RANGE_SPOTS: readonly RangeSpot[] = [
  { distance: 25, side: -6, armor: 'Light', strafe: false },
  { distance: 25, side: 6, armor: 'Heavy', strafe: false },
  { distance: 50, side: 0, armor: 'Medium', strafe: false },
  { distance: 50, side: 14, armor: 'Medium', strafe: true },
  { distance: 100, side: -10, armor: 'Light', strafe: true },
  { distance: 100, side: 10, armor: 'Heavy', strafe: false },
  { distance: 200, side: 0, armor: 'Medium', strafe: false },
];

/** Overrides for the match rules: no warmup, no end. */
export const RANGE_RULES = {
  warmupSeconds: 0,
  minPlayersToStart: 1,
  matchSeconds: 12 * 3600,
  captureLimit: 9999,
};

export function spotName(s: RangeSpot): string {
  return `${s.distance} m ${s.armor}${s.strafe ? ' moving' : ''}`;
}

/** The middle of team 0's spawn points: the range is laid out from there. */
export function rangeOrigin(
  spawns: readonly { team: number; position: readonly [number, number, number] }[],
): [number, number, number] {
  const own = spawns.filter((s) => s.team === 0);
  if (!own.length) return [0, 0, 0];
  let x = 0;
  let y = 0;
  let z = 0;
  for (const s of own) {
    x += s.position[0];
    y += s.position[1];
    z += s.position[2];
  }
  return [x / own.length, y / own.length, z / own.length];
}

/**
 * Where a spot is on this map: from team 0's spawns toward team 1's base, on the ground.
 * Returns the position and the yaw that faces the spawn (quantised like inputs).
 */
export function placeSpot(
  s: RangeSpot,
  spawn: readonly [number, number, number],
  enemyBase: readonly [number, number],
  groundAt: (x: number, z: number) => number,
): { at: [number, number, number]; yaw: number } {
  let dx = enemyBase[0] - spawn[0];
  let dz = enemyBase[1] - spawn[2];
  const len = Math.hypot(dx, dz) || 1;
  dx /= len;
  dz /= len;
  // Sideways: perpendicular to the forward direction (x, z) on the ground.
  const x = spawn[0] + dx * s.distance - dz * s.side;
  const z = spawn[2] + dz * s.distance + dx * s.side;
  // Inputs: yaw 0 looks down -z, increasing turns toward -x (see onDeploy's forward vector).
  const back = Math.atan2(dx, dz); // looking from the dummy back to the spawn
  const yaw =
    Math.round(((((back % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) / (2 * Math.PI)) * 65536) &
    0xffff;
  return { at: [x, groundAt(x, z) + 1, z], yaw };
}

/** A dummy's input this tick: stand still, or strafe back and forth every two seconds. */
export function dummyInput(
  s: RangeSpot,
  seq: number,
  yaw: number,
  tick: number,
  tickRate: number,
): InputFrame {
  const phase = Math.floor(tick / (tickRate * 2)) % 2;
  return {
    seq: seq & 0xffff,
    moveX: s.strafe ? (phase ? 127 : -127) : 0,
    moveY: 0,
    buttons: 0,
    yaw,
    pitch: 0,
  };
}
