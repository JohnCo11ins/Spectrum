import { Rng } from '../math/rng.js';

export interface NetConditions {
  /** Round-trip latency in ms (split evenly between directions). */
  latencyMs: number;
  /** Extra random delay per message, 0..jitterMs, one way. */
  jitterMs: number;
  /** Probability (0..1) that an unreliable message is dropped. */
  loss: number;
  seed?: number;
}

export const PERFECT: NetConditions = { latencyMs: 0, jitterMs: 0, loss: 0 };

/**
 * Delays and drops messages in one direction to emulate a bad connection.
 * Preserves ordering (like the TCP/WebSocket transport we use): messages wait
 * in one FIFO queue drained by a single timer, so a message can never overtake
 * one queued ahead of it. (One timer per message did reorder: timers round to
 * whole milliseconds, so two messages a fraction of a millisecond apart could
 * fire in either order.)
 */
export class DelayLine<T> {
  private lastDeliverAt = 0;
  private readonly rng: Rng;
  private queue: { at: number; item: T }[] = [];
  private timer: ReturnType<typeof setTimeout> | null = null;
  dropped = 0;
  delivered = 0;

  constructor(
    private readonly cond: NetConditions,
    private readonly deliver: (item: T) => void,
    seedOffset = 0,
  ) {
    this.rng = new Rng((cond.seed ?? 1) + seedOffset);
  }

  push(item: T, unreliable: boolean): void {
    if (unreliable && this.cond.loss > 0 && this.rng.next() < this.cond.loss) {
      this.dropped++;
      return;
    }
    const oneWay = this.cond.latencyMs / 2 + this.rng.next() * this.cond.jitterMs;
    const now = performance.now();
    const at = Math.max(now + oneWay, this.lastDeliverAt);
    this.lastDeliverAt = at;
    if (at <= now && this.queue.length === 0) {
      this.delivered++;
      this.deliver(item);
      return;
    }
    this.queue.push({ at, item });
    if (!this.timer) this.schedule();
  }

  private schedule(): void {
    const head = this.queue[0];
    if (!head) return;
    this.timer = setTimeout(() => this.drain(), Math.max(0, head.at - performance.now()));
  }

  private drain(): void {
    this.timer = null;
    // Deliver everything that is due, in order (half a millisecond of timer slack).
    const now = performance.now() + 0.5;
    while (this.queue.length && this.queue[0]!.at <= now) {
      const { item } = this.queue.shift()!;
      this.delivered++;
      this.deliver(item);
    }
    this.schedule();
  }

  clear(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.queue = [];
  }
}
