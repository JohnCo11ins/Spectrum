import { cos, sin, DEG2RAD, TAU } from '../math/dmath.js';
import { hashFloat } from '../math/rng.js';
import {
  dequantizePitch,
  dequantizeYaw,
  inputSlot,
  Btn,
  type InputFrame,
} from '../movement/input.js';
import type { MoveState } from '../movement/movement.js';
import type { ArmorMovement } from '../movement/params.js';
import { DEFAULT_LOADOUT, WEAPONS, WeaponKind } from './weapons.js';

/** Per-player combat state, simulated next to movement (and predicted for the local player). */
export interface CombatState {
  health: number;
  alive: boolean;
  /** Selected loadout slot. */
  slot: number;
  /** Active weapon id (DT_Weapons row index). */
  weapon: number;
  /** Ticks until the newly selected weapon can fire. */
  switchTicks: number;
  /** Ticks until the active weapon can fire again. */
  cooldown: number;
  /** Extra spread from sustained fire (degrees). */
  spread: number;
  /** Shot counter (u16, wraps): with the owner id it names every projectile. */
  shots: number;
  /** While dead: ticks until respawn. */
  respawnTicks: number;
}

/** A shot fired this tick, in world space. */
export interface Shot {
  owner: number;
  counter: number;
  weapon: number;
  /** Origin (eye) and unit direction after spread. */
  ox: number;
  oy: number;
  oz: number;
  dx: number;
  dy: number;
  dz: number;
  /** Initial projectile velocity (projectiles only). */
  vx: number;
  vy: number;
  vz: number;
  /** Input sequence that fired it (set by the server, for lag compensation). */
  seq?: number;
}

export function createCombatState(health: number, loadout = DEFAULT_LOADOUT): CombatState {
  return {
    health,
    alive: true,
    slot: 0,
    weapon: loadout[0]!,
    switchTicks: 0,
    cooldown: 0,
    spread: 0,
    shots: 0,
    respawnTicks: 0,
  };
}

const FIELDS = [
  'health',
  'slot',
  'weapon',
  'switchTicks',
  'cooldown',
  'spread',
  'shots',
  'respawnTicks',
] as const;

export function packCombat(c: CombatState): number[] {
  return [...FIELDS.map((k) => c[k]), c.alive ? 1 : 0];
}

export function unpackCombat(a: readonly number[]): CombatState {
  const c = {} as CombatState;
  FIELDS.forEach((k, i) => (c[k] = a[i]!));
  c.alive = a[FIELDS.length] === 1;
  return c;
}

export const COMBAT_PACKED_LENGTH = FIELDS.length + 1;

/** Unit view direction from quantised yaw/pitch (deterministic trig). */
export function viewDir(yawQ: number, pitchQ: number): [number, number, number] {
  const yaw = dequantizeYaw(yawQ);
  const pitch = dequantizePitch(pitchQ);
  const cp = cos(pitch);
  return [-sin(yaw) * cp, sin(pitch), -cos(yaw) * cp];
}

/**
 * One combat tick, after the movement step of the same input. Handles weapon
 * switching, cooldowns, spread and firing; pushes shots into `out` (pass null
 * when replaying predicted inputs, so nothing fires twice). Damage is never
 * applied here: only the server applies damage.
 */
export function stepCombat(
  c: CombatState,
  m: MoveState,
  input: InputFrame,
  p: ArmorMovement,
  owner: number,
  out: Shot[] | null,
  loadout = DEFAULT_LOADOUT,
): void {
  if (c.cooldown > 0) c.cooldown--;
  if (c.switchTicks > 0) c.switchTicks--;
  const active = WEAPONS[c.weapon]!;
  c.spread = Math.max(0, c.spread - active.spreadRecoverDegPerTick);
  if (!c.alive) {
    // The death timer is part of the simulation, so replays and prediction see it too.
    if (c.respawnTicks > 0) c.respawnTicks--;
    return;
  }

  const slot = inputSlot(input.buttons);
  const wanted = loadout[slot];
  if (slot !== c.slot && wanted !== undefined) {
    c.slot = slot;
    c.weapon = wanted;
    c.switchTicks = WEAPONS[wanted]!.switchTicks;
    c.spread = 0;
    return;
  }
  if ((input.buttons & Btn.Fire) === 0 || c.cooldown > 0 || c.switchTicks > 0) return;
  if (m.energy < active.energyCost) return;

  m.energy -= active.energyCost;
  c.cooldown = active.refireTicks;
  c.shots = (c.shots + 1) & 0xffff;
  let [dx, dy, dz] = viewDir(input.yaw, input.pitch);
  const spreadDeg = active.spreadDeg + c.spread;
  if (spreadDeg > 0) [dx, dy, dz] = applySpread(dx, dy, dz, spreadDeg, owner, c.shots);
  c.spread = Math.min(active.spreadMaxDeg, c.spread + active.spreadPerShotDeg);
  if (!out) return;
  const ox = m.px + dx * 0.5;
  const oy = m.py + p.eyeHeight + dy * 0.5;
  const oz = m.pz + dz * 0.5;
  const shot: Shot = {
    owner,
    counter: c.shots,
    weapon: c.weapon,
    ox,
    oy,
    oz,
    dx,
    dy,
    dz,
    vx: 0,
    vy: 0,
    vz: 0,
  };
  if (active.kind === WeaponKind.Projectile) {
    const k = active.inheritance;
    shot.vx = dx * active.projectileSpeed + m.vx * k;
    shot.vy = dy * active.projectileSpeed + m.vy * k;
    shot.vz = dz * active.projectileSpeed + m.vz * k;
  }
  out.push(shot);
}

/** Deterministic cone spread: the same owner and shot number give the same direction everywhere. */
function applySpread(
  dx: number,
  dy: number,
  dz: number,
  deg: number,
  owner: number,
  counter: number,
): [number, number, number] {
  const r = deg * DEG2RAD * Math.sqrt(hashFloat(owner, counter, 1));
  const a = TAU * hashFloat(owner, counter, 2);
  // Orthonormal basis around d.
  let ux = -dz;
  let uy = 0;
  let uz = dx;
  let ul = Math.sqrt(ux * ux + uz * uz);
  if (ul < 1e-6) {
    ux = 1;
    uz = 0;
    ul = 1;
  }
  ux /= ul;
  uz /= ul;
  const vx = dy * uz - dz * uy;
  const vy = dz * ux - dx * uz;
  const vz = dx * uy - dy * ux;
  const ca = cos(a) * r;
  const sa = sin(a) * r;
  const nx = dx + ux * ca + vx * sa;
  const ny = dy + uy * ca + vy * sa;
  const nz = dz + uz * ca + vz * sa;
  const l = Math.sqrt(nx * nx + ny * ny + nz * nz);
  return [nx / l, ny / l, nz / l];
}
