/**
 * Fixed-timestep accumulator. The simulation always advances in whole ticks
 * of 1/tickRate seconds, independent of frame rate or timer jitter, which is
 * what makes replays and client prediction possible.
 */
export class FixedStep {
  readonly dt: number;
  private acc = 0;
  tick = 0;

  constructor(
    readonly tickRate: number,
    /** Max ticks run per update, so a long stall can't spiral. */
    private readonly maxCatchUp = 8,
  ) {
    this.dt = 1 / tickRate;
  }

  /** Add elapsed real time (seconds) and run `step` for each whole tick due. Returns ticks run. */
  advance(elapsed: number, step: (tick: number, dt: number) => void): number {
    this.acc += elapsed;
    let n = 0;
    while (this.acc >= this.dt && n < this.maxCatchUp) {
      step(this.tick, this.dt);
      this.tick++;
      this.acc -= this.dt;
      n++;
    }
    if (n === this.maxCatchUp && this.acc > this.dt) this.acc = 0; // drop the backlog
    return n;
  }

  /** Fraction of a tick accumulated, for render interpolation. */
  get alpha(): number {
    return this.acc / this.dt;
  }
}
