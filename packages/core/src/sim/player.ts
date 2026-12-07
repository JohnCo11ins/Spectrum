import {
  COMBAT_PACKED_LENGTH,
  packCombat,
  stepCombat,
  unpackCombat,
  createCombatState,
  type CombatState,
  type Shot,
} from '../combat/combat.js';
import { DEFAULT_ACTIVE_LOADOUT } from '../combat/combat.js';
import { REGEN_DELAY_TICKS, damageTaken, type ActiveLoadout } from '../combat/armor.js';
import {
  splash,
  spawnProjectile,
  stepProjectile,
  type Projectile,
  type Target,
} from '../combat/projectiles.js';
import { WEAPONS, WeaponKind } from '../combat/weapons.js';
import { carrierMovement } from '../game/rules.js';
import type { InputFrame } from '../movement/input.js';
import {
  MoveMode,
  createMoveState,
  packState,
  stepMovement,
  unpackState,
  type MoveState,
  type StepEvents,
} from '../movement/movement.js';
import type { ArmorMovement } from '../movement/params.js';
import type { MoveWorld } from '../movement/world.js';

/** Everything simulated per player from inputs: movement plus combat (cooldowns, shots). */
export interface PlayerSim {
  move: MoveState;
  combat: CombatState;
  /**
   * The player's own explosive shots still in flight, flown inside the sim
   * for self-splash (only with `loadout.self`). Their splash hits only this
   * player; the server's own copy of each shot hits everyone else.
   */
  own: Projectile[];
}

export interface PlayerCtx {
  params: ArmorMovement;
  world: MoveWorld;
  dt: number;
  owner: number;
  loadout?: ActiveLoadout;
}

/** The sim's own splash landed on its player this step. */
export interface SelfHit {
  weapon: number;
  /** Damage after armor. */
  damage: number;
  x: number;
  y: number;
  z: number;
}

export interface PlayerStepEvents extends StepEvents {
  selfHits: SelfHit[] | null;
}

/** Something the server did to a player outside its inputs. */
export interface ExternalChange {
  /** Number of steps already applied when this happened. */
  step: number;
  dvx: number;
  dvy: number;
  dvz: number;
  damage: number;
  /** Health restored (repair beam). */
  heal?: number;
  /** New flag-carrying state (0/1). */
  carry?: number;
  /** Energy drained (EMP). */
  drain?: number;
}

export const MOVE_PACKED_LENGTH = 14;
/**
 * Packed length on the wire: movement and combat. Own shots in flight are not
 * sent (each side flies its own copy from the same shot); `packPlayer(sim, true)`
 * appends them (a count, then 9 numbers each) for recordings and tests.
 */
export const PLAYER_PACKED_LENGTH = MOVE_PACKED_LENGTH + COMBAT_PACKED_LENGTH;
const OWN_PACKED = 9;
/** Own shots tracked at once (a full magazine of discs in the air). */
export const MAX_OWN_SHOTS = 8;

export function createPlayerSim(
  spawn: readonly [number, number, number],
  params: ArmorMovement,
  health: number,
  loadout: ActiveLoadout = DEFAULT_ACTIVE_LOADOUT,
): PlayerSim {
  return {
    move: createMoveState(spawn[0], spawn[1], spawn[2], params),
    combat: createCombatState(health, loadout),
    own: [],
  };
}

/** Shots that can splash their own shooter. */
const splashesSelf = (weapon: number) => {
  const d = WEAPONS[weapon]!;
  return (
    d.kind === WeaponKind.Projectile &&
    d.splashRadius > 0 &&
    (d.selfDamageScale > 0 || d.selfKnockbackScale > 0)
  );
};

const NO_TARGETS: readonly Target[] = [];

/** One tick of a player: movement, then combat, then own shots. Dead players drift with no input. */
export function stepPlayer(
  sim: PlayerSim,
  input: InputFrame,
  ctx: PlayerCtx,
  shots: Shot[] | null,
): PlayerStepEvents {
  const f = sim.combat.alive ? input : { ...input, moveX: 0, moveY: 0, buttons: 0 };
  const params = sim.combat.carrying ? carrierMovement(ctx.params) : ctx.params;
  const e = stepMovement(sim.move, f, params, ctx.world, ctx.dt) as PlayerStepEvents;
  e.selfHits = null;
  const self = ctx.loadout?.self;
  // Shots already in the air move first: a shot fired this step starts flying next step,
  // like the server's copy (spawned after the shooter's step, age 0).
  if (self && sim.own.length) e.selfHits = stepOwnShots(sim, ctx, self);
  const fired: Shot[] | null = self ? [] : shots;
  stepCombat(
    sim.combat,
    sim.move,
    f,
    params,
    ctx.owner,
    fired,
    ctx.loadout ?? DEFAULT_ACTIVE_LOADOUT,
  );
  if (self && fired) {
    for (const s of fired) {
      if (splashesSelf(s.weapon) && sim.own.length < MAX_OWN_SHOTS)
        sim.own.push(spawnProjectile(s));
      shots?.push(s);
    }
  }
  return e;
}

function stepOwnShots(
  sim: PlayerSim,
  ctx: PlayerCtx,
  self: NonNullable<ActiveLoadout['self']>,
): SelfHit[] | null {
  let hits: SelfHit[] | null = null;
  const m = sim.move;
  for (const p of sim.own) {
    const hit = stepProjectile(p, ctx.world, NO_TARGETS, ctx.dt);
    if (!hit || hit.expired) continue;
    const me: Target = {
      id: ctx.owner,
      x: m.px,
      y: m.py,
      z: m.pz,
      radius: ctx.params.radius,
      height: ctx.params.height,
      alive: sim.combat.alive,
      mass: ctx.params.mass,
    };
    for (const d of splash(hit, [me])) {
      const def = WEAPONS[p.weapon]!;
      const damage = d.damage * damageTaken(self.armor, def.damageType, self.pack);
      applyChange(
        sim,
        { dvx: d.dvx, dvy: d.dvy, dvz: d.dvz, damage, ...(d.drain > 0 ? { drain: d.drain } : {}) },
        self.respawnTicks,
        self.maxHealth,
      );
      (hits ??= []).push({ weapon: p.weapon, damage, x: hit.x, y: hit.y, z: hit.z });
    }
  }
  sim.own = sim.own.filter((p) => p.alive);
  return hits;
}

/**
 * Apply a server-side change to a player (shared by the server, the replayer
 * and self-splash, so all of them reproduce it exactly): knockback, damage,
 * death and the respawn timer. Knocked upward off the ground counts as a launch.
 */
export function applyChange(
  sim: PlayerSim,
  c: Omit<ExternalChange, 'step'>,
  respawnTicks: number,
  maxHealth = Infinity,
): void {
  const m = sim.move;
  m.vx += c.dvx;
  m.vy += c.dvy;
  m.vz += c.dvz;
  if (c.dvy > 1 && m.grounded) {
    m.grounded = false;
    m.mode = MoveMode.Airborne;
  }
  if (c.damage > 0 && sim.combat.alive) {
    sim.combat.health -= c.damage;
    sim.combat.regenDelay = REGEN_DELAY_TICKS;
    if (sim.combat.health <= 0) {
      sim.combat.health = 0;
      sim.combat.alive = false;
      sim.combat.respawnTicks = respawnTicks;
      sim.combat.carrying = 0;
    }
  }
  if (c.heal && sim.combat.alive)
    sim.combat.health = Math.min(maxHealth, sim.combat.health + c.heal);
  if (c.carry !== undefined && sim.combat.alive) sim.combat.carrying = c.carry;
  if (c.drain) m.energy = Math.max(0, m.energy - c.drain);
}

/** Movement and combat; with `withOwn`, then the own shots in flight. */
export function packPlayer(sim: PlayerSim, withOwn = false): number[] {
  const out = [...packState(sim.move), ...packCombat(sim.combat)];
  if (!withOwn) return out;
  out.push(sim.own.length);
  for (const p of sim.own) out.push(p.id, p.weapon, p.age, p.x, p.y, p.z, p.vx, p.vy, p.vz);
  return out;
}

export const cloneOwn = (own: readonly Projectile[]): Projectile[] => own.map((p) => ({ ...p }));

export function unpackPlayer(a: readonly number[]): PlayerSim {
  const at = MOVE_PACKED_LENGTH + COMBAT_PACKED_LENGTH;
  const n = Math.min(MAX_OWN_SHOTS, a[at] ?? 0);
  const own: Projectile[] = [];
  for (let i = 0; i < n; i++) {
    const o = at + 1 + i * OWN_PACKED;
    const id = a[o]!;
    own.push({
      id,
      owner: Math.floor(id / 65536),
      weapon: a[o + 1]!,
      age: a[o + 2]!,
      x: a[o + 3]!,
      y: a[o + 4]!,
      z: a[o + 5]!,
      vx: a[o + 6]!,
      vy: a[o + 7]!,
      vz: a[o + 8]!,
      alive: true,
    });
  }
  return {
    move: unpackState(a.slice(0, MOVE_PACKED_LENGTH)),
    combat: unpackCombat(a.slice(MOVE_PACKED_LENGTH, at)),
    own,
  };
}

export function clonePlayer(sim: PlayerSim): PlayerSim {
  return {
    move: { ...sim.move },
    combat: { ...sim.combat },
    own: cloneOwn(sim.own),
  };
}
