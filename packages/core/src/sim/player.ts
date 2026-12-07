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
import type { ActiveLoadout } from '../combat/armor.js';
import { carrierMovement } from '../game/rules.js';
import type { InputFrame } from '../movement/input.js';
import {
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
}

export interface PlayerCtx {
  params: ArmorMovement;
  world: MoveWorld;
  dt: number;
  owner: number;
  loadout?: ActiveLoadout;
}

export const MOVE_PACKED_LENGTH = 14;
export const PLAYER_PACKED_LENGTH = MOVE_PACKED_LENGTH + COMBAT_PACKED_LENGTH;

export function createPlayerSim(
  spawn: readonly [number, number, number],
  params: ArmorMovement,
  health: number,
  loadout: ActiveLoadout = DEFAULT_ACTIVE_LOADOUT,
): PlayerSim {
  return {
    move: createMoveState(spawn[0], spawn[1], spawn[2], params),
    combat: createCombatState(health, loadout),
  };
}

/** One tick of a player: movement, then combat. Dead players drift with no input. */
export function stepPlayer(
  sim: PlayerSim,
  input: InputFrame,
  ctx: PlayerCtx,
  shots: Shot[] | null,
): StepEvents {
  const f = sim.combat.alive ? input : { ...input, moveX: 0, moveY: 0, buttons: 0 };
  const params = sim.combat.carrying ? carrierMovement(ctx.params) : ctx.params;
  const e = stepMovement(sim.move, f, params, ctx.world, ctx.dt);
  stepCombat(
    sim.combat,
    sim.move,
    f,
    params,
    ctx.owner,
    shots,
    ctx.loadout ?? DEFAULT_ACTIVE_LOADOUT,
  );
  return e;
}

export function packPlayer(sim: PlayerSim): number[] {
  return [...packState(sim.move), ...packCombat(sim.combat)];
}

export function unpackPlayer(a: readonly number[]): PlayerSim {
  return {
    move: unpackState(a.slice(0, MOVE_PACKED_LENGTH)),
    combat: unpackCombat(a.slice(MOVE_PACKED_LENGTH)),
  };
}

export function clonePlayer(sim: PlayerSim): PlayerSim {
  return { move: { ...sim.move }, combat: { ...sim.combat } };
}
