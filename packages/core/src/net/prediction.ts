import type { InputFrame } from '../movement/input.js';
import {
  cloneMoveState,
  packState,
  stepMovement,
  unpackState,
  type MoveState,
  type StepEvents,
} from '../movement/movement.js';
import type { ArmorMovement } from '../movement/params.js';
import type { MoveWorld } from '../movement/world.js';

export interface PredictionStats {
  /** Server states compared with our prediction. */
  checks: number;
  /** Comparisons that differed and forced a rewind and replay. */
  corrections: number;
  /** Largest position error seen at a correction (m). */
  maxError: number;
  /** Server acks for inputs we no longer remember (history overflow): hard snaps. */
  snaps: number;
}

interface Entry {
  input: InputFrame;
  after: number[];
}

/**
 * Client-side prediction. Every local input is applied immediately and kept
 * with the state it produced. When a snapshot says "after input N the state
 * was S", the entry for N is compared with S; on any difference the state is
 * rewound to S and every newer input replayed. Movement is deterministic, so
 * on a clean connection predictions match bit for bit and nothing is replayed.
 */
export class Predictor {
  state: MoveState;
  readonly stats: PredictionStats = { checks: 0, corrections: 0, maxError: 0, snaps: 0 };
  private history: Entry[] = [];

  constructor(
    public params: ArmorMovement,
    readonly world: MoveWorld,
    state: MoveState,
    readonly dt: number,
    private readonly maxHistory = 180,
  ) {
    this.state = cloneMoveState(state);
  }

  /** Predict one input. */
  apply(input: InputFrame): StepEvents {
    const e = stepMovement(this.state, input, this.params, this.world, this.dt);
    this.history.push({ input, after: packState(this.state) });
    if (this.history.length > this.maxHistory) this.history.shift();
    return e;
  }

  /** Inputs not yet acknowledged by the server, oldest first. */
  get pending(): number {
    return this.history.length;
  }

  /**
   * Compare the server's state after input `ack` with our prediction.
   * Returns the position error in metres (0 when the prediction was exact).
   */
  reconcile(server: readonly number[], ack: number): number {
    if (ack < 0) return 0;
    const i = this.history.findIndex((e) => e.input.seq === ack);
    if (i < 0) {
      // Already reconciled past this ack (an old or duplicate snapshot): nothing to do.
      return 0;
    }
    this.stats.checks++;
    const predicted = this.history[i]!.after;
    this.history.splice(0, i + 1);
    if (sameState(predicted, server)) return 0;
    const err = Math.hypot(
      predicted[0]! - server[0]!,
      predicted[1]! - server[1]!,
      predicted[2]! - server[2]!,
    );
    this.stats.corrections++;
    if (err > this.stats.maxError) this.stats.maxError = err;
    this.state = unpackState(server);
    for (const e of this.history) {
      stepMovement(this.state, e.input, this.params, this.world, this.dt);
      e.after = packState(this.state);
    }
    return err;
  }

  /** Hard reset (respawn, or the server stopped acknowledging inputs we remember). */
  reset(server: readonly number[]): void {
    this.state = unpackState(server);
    this.history.length = 0;
    this.stats.snaps++;
  }
}

function sameState(a: readonly number[], b: readonly number[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}
