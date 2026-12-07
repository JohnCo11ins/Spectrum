import { emptyInput, seqNewer, type InputFrame } from '../movement/input.js';
import type { Shot } from '../combat/combat.js';
import type { MoveState, StepEvents } from '../movement/movement.js';
import {
  createPlayerSim,
  stepPlayer,
  type PlayerCtx,
  type PlayerSim,
  type PlayerStepEvents,
} from '../sim/player.js';
import type { ArmorMovement } from '../movement/params.js';
import type { ActiveLoadout } from '../combat/armor.js';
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
  /** ...of which after the first input arrived: each forces the client to correct once. */
  idleStepsAfterInput: number;
}

/**
 * Server side of one player's movement. Inputs are queued as they arrive
 * (newest-wins, redundant copies ignored) and applied one movement step per
 * input from `tick()`. The state is authoritative; `lastSeq` tells the client
 * which of its inputs the state includes.
 */
export class MovementAuthority {
  sim: PlayerSim;
  /** Last applied input sequence, -1 before the first. */
  lastSeq = -1;
  /** Last input applied (for view direction in snapshots). */
  lastInput: InputFrame = emptyInput(0);
  /** Respawn counter. */
  life = 0;
  readonly stats: AuthorityStats = {
    applied: 0,
    stale: 0,
    overflow: 0,
    idleSteps: 0,
    idleStepsAfterInput: 0,
  };
  private queue: InputFrame[] = [];
  private newestSeq = -1;
  private tokens: number;
  private starved = 0;
  private readonly maxBurst: number;
  private readonly starveTicks: number;
  private readonly maxQueue: number;
  private readonly ctx: PlayerCtx;
  private health: number;

  constructor(
    public params: ArmorMovement,
    public world: MoveWorld,
    spawn: readonly [number, number, number],
    readonly opts: AuthorityOptions & { owner?: number; health?: number; loadout?: ActiveLoadout },
  ) {
    this.health = opts.health ?? 100;
    this.sim = createPlayerSim(spawn, params, this.health, opts.loadout);
    this.ctx = { params, world, dt: opts.dt, owner: opts.owner ?? 0 };
    if (opts.loadout) this.ctx.loadout = opts.loadout;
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

  get state(): MoveState {
    return this.sim.move;
  }

  /**
   * One server tick. Returns the number of steps taken; shots fired go into
   * `shots`, each tagged with the input that fired it (for lag compensation).
   */
  tick(
    onStep?: (e: PlayerStepEvents, input: InputFrame) => void,
    shots: Shot[] | null = null,
  ): number {
    this.tokens = Math.min(this.tokens + 1, this.maxBurst);
    let steps = 0;
    while (this.queue.length > 0 && this.tokens >= 1) {
      const f = this.queue.shift()!;
      const before = shots?.length ?? 0;
      const e = stepPlayer(this.sim, f, this.ctx, shots);
      if (shots) for (let i = before; i < shots.length; i++) shots[i]!.seq = f.seq;
      onStep?.(e, f);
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
      const e = stepPlayer(this.sim, idle, this.ctx, shots);
      onStep?.(e, idle);
      this.tokens--;
      this.stats.idleSteps++;
      if (this.newestSeq !== -1) this.stats.idleStepsAfterInput++;
      return 1;
    }
    return 0;
  }

  /** The map changed: simulate in the new world from the next respawn on. */
  setWorld(world: MoveWorld): void {
    this.world = world;
    this.ctx.world = world;
  }

  get loadout(): ActiveLoadout | undefined {
    return this.ctx.loadout;
  }

  get maxHealth(): number {
    return this.health;
  }

  /**
   * Start a new life at `spawn`, optionally with a new class and loadout (an
   * inventory station, or the loadout picked while dead). The client sees the
   * life counter change and resets its prediction to the new state.
   */
  respawn(
    spawn: readonly [number, number, number],
    next?: { params: ArmorMovement; health: number; loadout: ActiveLoadout },
  ): void {
    if (next) {
      this.params = next.params;
      this.ctx.params = next.params;
      this.health = next.health;
      this.ctx.loadout = next.loadout;
    }
    const shots = this.sim.combat.shots;
    this.sim = createPlayerSim(spawn, this.params, this.health, this.ctx.loadout);
    this.sim.combat.shots = shots; // keep projectile ids unique across lives
    this.life++;
  }
}
