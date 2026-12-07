import { emptyInput, seqNewer, type InputFrame } from '../movement/input.js';
import {
  createMoveState,
  stepMovement,
  type MoveState,
  type StepEvents,
} from '../movement/movement.js';
import type { ArmorMovement } from '../movement/params.js';
import type { MoveWorld } from '../movement/world.js';

export interface AuthorityOptions {
  /** Seconds per movement step (one input frame). */
  dt: number;
  /**
   * Token bucket: one movement step per server tick on average, with bursts up
   * to this many to catch up after network jitter. A client can never move
   * faster than real time (speed-hack guard).
   */
  maxBurst?: number;
  /** After this many ticks without input, step with an idle input so the player can't hang in mid-air. */
  starveTicks?: number;
  /** Queued inputs beyond this are dropped (oldest first). */
  maxQueue?: number;
}

export interface AuthorityStats {
  applied: number;
  /** Duplicates and frames older than the newest one received (redundant copies land here). */
  stale: number;
  /** Frames skipped because the queue overflowed. */
  overflow: number;
  /** Steps taken with an idle input because the client went quiet. */
  idleSteps: number;
}

/**
 * Server side of one player's movement. Inputs are queued as they arrive
 * (newest-wins, redundant copies ignored) and applied one movement step per
 * input from `tick()`. The state is authoritative; `lastSeq` tells the client
 * which of its inputs the state includes.
 */
export class MovementAuthority {
  state: MoveState;
  /** Last applied input sequence, -1 before the first. */
  lastSeq = -1;
  /** Last input applied (for view direction in snapshots). */
  lastInput: InputFrame = emptyInput(0);
  /** Respawn counter. */
  life = 0;
  readonly stats: AuthorityStats = { applied: 0, stale: 0, overflow: 0, idleSteps: 0 };
  private queue: InputFrame[] = [];
  private newestSeq = -1;
  private tokens: number;
  private starved = 0;
  private readonly maxBurst: number;
  private readonly starveTicks: number;
  private readonly maxQueue: number;

  constructor(
    readonly params: ArmorMovement,
    readonly world: MoveWorld,
    spawn: readonly [number, number, number],
    readonly opts: AuthorityOptions,
  ) {
    this.state = createMoveState(spawn[0], spawn[1], spawn[2], params);
    this.maxBurst = opts.maxBurst ?? 10;
    this.starveTicks = opts.starveTicks ?? 12;
    this.maxQueue = opts.maxQueue ?? 32;
    this.tokens = this.maxBurst;
  }

  /** Queue frames from one input message (oldest first). */
  receive(frames: readonly InputFrame[]): void {
    for (const f of frames) {
      if (this.newestSeq !== -1 && !seqNewer(f.seq, this.newestSeq)) {
        this.stats.stale++;
        continue;
      }
      this.newestSeq = f.seq;
      this.queue.push(f);
      if (this.queue.length > this.maxQueue) {
        this.queue.shift();
        this.stats.overflow++;
      }
    }
  }

  /** One server tick. Returns the events of every step taken. */
  tick(onStep?: (e: StepEvents) => void): number {
    this.tokens = Math.min(this.tokens + 1, this.maxBurst);
    let steps = 0;
    while (this.queue.length > 0 && this.tokens >= 1) {
      const f = this.queue.shift()!;
      const e = stepMovement(this.state, f, this.params, this.world, this.opts.dt);
      onStep?.(e);
      this.lastSeq = f.seq;
      this.lastInput = f;
      this.tokens--;
      this.stats.applied++;
      steps++;
    }
    if (steps > 0) {
      this.starved = 0;
      return steps;
    }
    // Before the first input, wait longer: the first frames are still in flight on a laggy link.
    const patience = this.newestSeq === -1 ? this.starveTicks * 5 : this.starveTicks;
    if (++this.starved > patience && this.tokens >= 1) {
      // Idle: no movement keys, no buttons, same view. Prediction reconciles afterwards.
      const idle: InputFrame = { ...this.lastInput, moveX: 0, moveY: 0, buttons: 0 };
      const e = stepMovement(this.state, idle, this.params, this.world, this.opts.dt);
      onStep?.(e);
      this.tokens--;
      this.stats.idleSteps++;
      return 1;
    }
    return 0;
  }

  respawn(spawn: readonly [number, number, number]): void {
    this.state = createMoveState(spawn[0], spawn[1], spawn[2], this.params);
    this.life++;
  }
}
