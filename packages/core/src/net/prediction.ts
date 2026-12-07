import type { Shot } from '../combat/combat.js';
import type { InputFrame } from '../movement/input.js';
import type { MoveState, StepEvents } from '../movement/movement.js';
import type { ArmorMovement } from '../movement/params.js';
import type { ActiveLoadout } from '../combat/armor.js';
import type { MoveWorld } from '../movement/world.js';
import type { Projectile } from '../combat/projectiles.js';
import { VEHICLE_HEALTH_INDEX } from '../vehicles/vehicle.js';
import {
  MOVE_PACKED_LENGTH,
  VEHICLE_PACKED_AT,
  cloneOwn,
  clonePlayer,
  packPlayer,
  stepPlayer,
  unpackPlayer,
  type PlayerCtx,
  type PlayerSim,
} from '../sim/player.js';

export interface PredictionStats {
  /** Server states compared with our prediction. */
  checks: number;
  /** Comparisons where movement differed and forced a rewind and replay. */
  corrections: number;
  /** Largest position error seen at a correction (m). */
  maxError: number;
  /** Combat-only differences (damage taken, a refused shot): resynced silently. */
  combatResyncs: number;
  /** Hard resets (respawn). */
  snaps: number;
  /**
   * The server seated us or moved us between seats (entering a vehicle, a seat
   * switch, a rider getting out): decided by the server, so resynced without
   * counting as a misprediction.
   */
  seatChanges: number;
}

interface Entry {
  input: InputFrame;
  after: number[];
  /** Own shots in flight after this input (not on the wire: kept to rewind to). */
  own: Projectile[];
}

/**
 * Client-side prediction. Every local input is applied immediately and kept
 * with the state it produced. When a snapshot says "after input N the state
 * was S", the entry for N is compared with S; on any difference the state is
 * rewound to S and every newer input replayed (without firing again).
 * Movement is deterministic, so on a clean connection predictions match bit
 * for bit and nothing is replayed.
 */
export class Predictor {
  sim: PlayerSim;
  readonly stats: PredictionStats = {
    checks: 0,
    corrections: 0,
    maxError: 0,
    combatResyncs: 0,
    snaps: 0,
    seatChanges: 0,
  };
  private history: Entry[] = [];
  private readonly ctx: PlayerCtx;

  constructor(
    params: ArmorMovement,
    world: MoveWorld,
    sim: PlayerSim,
    dt: number,
    owner = 0,
    private readonly maxHistory = 180,
  ) {
    this.sim = clonePlayer(sim);
    this.ctx = { params, world, dt, owner };
  }

  get state(): MoveState {
    return this.sim.move;
  }

  get params(): ArmorMovement {
    return this.ctx.params;
  }

  set params(p: ArmorMovement) {
    this.ctx.params = p;
  }

  set owner(id: number) {
    this.ctx.owner = id;
  }

  set loadout(l: ActiveLoadout) {
    this.ctx.loadout = l;
  }

  set world(w: MoveWorld) {
    this.ctx.world = w;
  }

  /** Predict one input. Shots fired by it are pushed into `shots`. */
  apply(input: InputFrame, shots: Shot[] | null = null): StepEvents {
    const e = stepPlayer(this.sim, input, this.ctx, shots);
    this.history.push({ input, after: packPlayer(this.sim), own: cloneOwn(this.sim.own) });
    if (this.history.length > this.maxHistory) this.history.shift();
    return e;
  }

  /** Inputs not yet acknowledged by the server. */
  get pending(): number {
    return this.history.length;
  }

  /**
   * Compare the server's state after input `ack` with our prediction.
   * Returns the position error in metres (0 when movement was predicted exactly).
   */
  reconcile(server: readonly number[], ack: number): number {
    if (ack < 0) return 0;
    const i = this.history.findIndex((e) => e.input.seq === ack);
    if (i < 0) return 0; // already reconciled past this ack
    this.stats.checks++;
    const entry = this.history[i]!;
    const predicted = entry.after;
    this.history.splice(0, i + 1);
    if (sameAll(predicted, server)) return 0;
    const seatAt = VEHICLE_PACKED_AT - 4;
    const seatMoved =
      predicted[seatAt] !== server[seatAt] || predicted[seatAt + 1] !== server[seatAt + 1];
    // Riders (not driving) are placed by the server each tick: never a misprediction.
    const riding = (server[seatAt] ?? -1) >= 0 && server[seatAt + 1] !== 0;
    const moveSame =
      riding || (same(predicted, server, 0, MOVE_PACKED_LENGTH) && sameVehicle(predicted, server));
    let err = 0;
    if (seatMoved) {
      this.stats.seatChanges++;
    } else if (moveSame) {
      this.stats.combatResyncs++;
    } else {
      err = Math.hypot(
        predicted[0]! - server[0]!,
        predicted[1]! - server[1]!,
        predicted[2]! - server[2]!,
      );
      this.stats.corrections++;
      if (err > this.stats.maxError) this.stats.maxError = err;
    }
    this.sim = unpackPlayer(server);
    // The server's own shots are ours: the same shots, flown the same way.
    this.sim.own = cloneOwn(entry.own);
    for (const e of this.history) {
      stepPlayer(this.sim, e.input, this.ctx, null);
      e.after = packPlayer(this.sim);
      e.own = cloneOwn(this.sim.own);
    }
    return err;
  }

  /** Hard reset (respawn). */
  reset(server: readonly number[]): void {
    this.sim = unpackPlayer(server);
    this.history.length = 0;
    this.stats.snaps++;
  }
}

function sameAll(a: readonly number[], b: readonly number[]): boolean {
  return same(a, b, 0, b.length);
}

/** The driven vehicle's motion matches (its health is the server's to change). */
function sameVehicle(a: readonly number[], b: readonly number[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = VEHICLE_PACKED_AT; i < b.length; i++)
    if (i !== VEHICLE_PACKED_AT + VEHICLE_HEALTH_INDEX && a[i] !== b[i]) return false;
  return true;
}

function same(a: readonly number[], b: readonly number[], from: number, to: number): boolean {
  if (a.length !== b.length) return false;
  for (let i = from; i < to; i++) if (a[i] !== b[i]) return false;
  return true;
}
