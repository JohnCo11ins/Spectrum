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
import { WEAPONS, WeaponKind } from './weapons.js';
import { activeLoadout, defaultLoadout, type ActiveLoadout } from './armor.js';

/** Used when a caller passes no loadout (tests, tools). */
export const DEFAULT_ACTIVE_LOADOUT: ActiveLoadout = activeLoadout(defaultLoadout('Medium'));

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
  /** Grenades left. */
  grenades: number;
  /** Ticks until the next grenade can be thrown. */
  grenadeCooldown: number;
  /** 1 while carrying the enemy flag (set by the server; changes movement, see carrierMovement). */
  carrying: number;
  /** Shots of the current burst still to fire. */
  burstLeft: number;
  /** Ticks until the next shot of the burst. */
  burstTimer: number;
  /** Spin-up guns: ticks the trigger has been held (up to the weapon's spinUpTicks). */
  spin: number;
  /** Ticks until pack regeneration may start (reset by damage). */
  regenDelay: number;
  /** Ticks toward the next pack grenade refill. */
  refill: number;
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
  /** Damage scale of power-scaled shots (0.25..1); absent means 1. */
  power?: number;
}

export function createCombatState(
  health: number,
  loadout: ActiveLoadout = DEFAULT_ACTIVE_LOADOUT,
): CombatState {
  return {
    health,
    alive: true,
    slot: 0,
    weapon: loadout.weapons[0]!,
    switchTicks: 0,
    cooldown: 0,
    spread: 0,
    shots: 0,
    respawnTicks: 0,
    grenades: loadout.grenades,
    grenadeCooldown: 0,
    carrying: 0,
    burstLeft: 0,
    burstTimer: 0,
    spin: 0,
    regenDelay: 0,
    refill: 0,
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
  'grenades',
  'grenadeCooldown',
  'carrying',
  'burstLeft',
  'burstTimer',
  'spin',
  'regenDelay',
  'refill',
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
  loadout: ActiveLoadout = DEFAULT_ACTIVE_LOADOUT,
): void {
  if (c.cooldown > 0) c.cooldown--;
  if (c.grenadeCooldown > 0) c.grenadeCooldown--;
  if (c.switchTicks > 0) c.switchTicks--;
  const active = WEAPONS[c.weapon]!;
  c.spread = Math.max(0, c.spread - active.spreadRecoverDegPerTick);
  if (!c.alive) {
    // The death timer is part of the simulation, so replays and prediction see it too.
    if (c.respawnTicks > 0) c.respawnTicks--;
    return;
  }
  // Pack effects, in the shared step so prediction keeps them exactly.
  if (c.regenDelay > 0) c.regenDelay--;
  else if (loadout.regen && c.health < loadout.regen.maxHealth)
    c.health = Math.min(loadout.regen.maxHealth, c.health + loadout.regen.perTick);
  if (loadout.refillTicks && c.grenades < loadout.grenades) {
    if (++c.refill >= loadout.refillTicks) {
      c.refill = 0;
      c.grenades++;
    }
  } else c.refill = 0;

  const slot = inputSlot(input.buttons);
  const wanted = loadout.weapons[slot];
  if (slot !== c.slot && wanted !== undefined) {
    c.slot = slot;
    c.weapon = wanted;
    c.switchTicks = WEAPONS[wanted]!.switchTicks;
    c.spread = 0;
    // Switching cancels a burst and lets the barrels spin down.
    c.burstLeft = 0;
    c.burstTimer = 0;
    c.spin = 0;
    return;
  }
  // Grenade: thrown with AltFire, independent of the weapon in hand.
  if (
    (input.buttons & Btn.AltFire) !== 0 &&
    loadout.grenade >= 0 &&
    c.grenades > 0 &&
    c.grenadeCooldown === 0
  ) {
    const g = WEAPONS[loadout.grenade]!;
    c.grenades--;
    c.grenadeCooldown = g.refireTicks;
    c.shots = (c.shots + 1) & 0xffff;
    if (out) out.push(makeShot(c, m, input, p, owner, loadout.grenade, 0));
  }
  // The rest of a burst fires on its own timer, trigger or not.
  if (c.burstLeft > 0) {
    if (--c.burstTimer <= 0) {
      c.burstLeft--;
      c.burstTimer = active.burstGapTicks;
      fireActive(c, m, input, p, owner, out, 1);
    }
    return;
  }
  const held = (input.buttons & Btn.Fire) !== 0;
  if (active.spinUpTicks > 0) {
    // Spin-up guns turn their barrels while the trigger is held, and wind down twice as fast.
    c.spin = held ? Math.min(active.spinUpTicks, c.spin + 1) : Math.max(0, c.spin - 2);
    if (c.spin < active.spinUpTicks) return;
  }
  if (!held || c.cooldown > 0 || c.switchTicks > 0) return;
  let power = 1;
  if (active.powerScaled) {
    // Drain what we have up to the full cost; the shot's damage scales with it.
    if (m.energy < active.energyCost * 0.25) return;
    const drained = Math.min(m.energy, active.energyCost);
    power = drained / active.energyCost;
    m.energy -= drained;
  } else {
    if (m.energy < active.energyCost) return;
    m.energy -= active.energyCost;
  }
  c.cooldown = active.refireTicks;
  if (active.burst > 1) {
    c.burstLeft = active.burst - 1;
    c.burstTimer = active.burstGapTicks;
  }
  fireActive(c, m, input, p, owner, out, power);
}

function fireActive(
  c: CombatState,
  m: MoveState,
  input: InputFrame,
  p: ArmorMovement,
  owner: number,
  out: Shot[] | null,
  power: number,
): void {
  const active = WEAPONS[c.weapon]!;
  c.shots = (c.shots + 1) & 0xffff;
  const spreadDeg = active.spreadDeg + c.spread;
  c.spread = Math.min(active.spreadMaxDeg, c.spread + active.spreadPerShotDeg);
  if (!out) return;
  const shot = makeShot(c, m, input, p, owner, c.weapon, spreadDeg);
  if (power < 1) shot.power = power;
  out.push(shot);
}

function makeShot(
  c: CombatState,
  m: MoveState,
  input: InputFrame,
  p: ArmorMovement,
  owner: number,
  weapon: number,
  spreadDeg: number,
): Shot {
  const def = WEAPONS[weapon]!;
  let [dx, dy, dz] = viewDir(input.yaw, input.pitch);
  if (spreadDeg > 0) [dx, dy, dz] = applySpread(dx, dy, dz, spreadDeg, owner, c.shots);
  const shot: Shot = {
    owner,
    counter: c.shots,
    weapon,
    ox: m.px + dx * 0.5,
    oy: m.py + p.eyeHeight + dy * 0.5,
    oz: m.pz + dz * 0.5,
    dx,
    dy,
    dz,
    vx: 0,
    vy: 0,
    vz: 0,
  };
  if (def.kind === WeaponKind.Projectile) {
    const k = def.inheritance;
    shot.vx = dx * def.projectileSpeed + m.vx * k;
    shot.vy = dy * def.projectileSpeed + m.vy * k;
    shot.vz = dz * def.projectileSpeed + m.vz * k;
  }
  return shot;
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
