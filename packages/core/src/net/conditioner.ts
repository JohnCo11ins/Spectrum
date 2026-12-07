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
 * Preserves ordering (like the TCP/WebSocket transport we use) by never
 * delivering a message before the one queued ahead of it.
 */
export class DelayLine<T> {
  private lastDeliverAt = 0;
  private readonly rng: Rng;
  private pending = new Set<ReturnType<typeof setTimeout>>();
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
    if (at - now <= 0) {
      this.delivered++;
      this.deliver(item);
      return;
    }
    const h = setTimeout(() => {
      this.pending.delete(h);
      this.delivered++;
      this.deliver(item);
    }, at - now);
    this.pending.add(h);
  }

  clear(): void {
    for (const h of this.pending) clearTimeout(h);
    this.pending.clear();
  }
}
