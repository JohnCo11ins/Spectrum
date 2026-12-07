import { createServer, connect, type Server, type Socket } from 'node:net';
import { Rng } from '@spectrum/core';

export interface StallConditions {
  /** One-way delay each direction adds (ms): round trip = 2 × latencyMs. */
  latencyMs: number;
  jitterMs: number;
  /** Probability that a chunk (≈ one WebSocket message, one TCP segment) is "lost". */
  loss: number;
  /**
   * Extra hold after a loss, on top of a round trip for the retransmit (ms).
   * 200 is Linux's minimum retransmission timeout: a pessimistic model where
   * every loss waits for the timer instead of fast retransmit.
   */
  rtoMs?: number;
  seed?: number;
}

/**
 * TCP proxy that models what packet loss does to a WebSocket: the stream
 * stays reliable and in order, so a lost segment stalls everything behind it
 * until the retransmit arrives (head-of-line blocking). The in-process
 * network emulator (DelayLine) instead drops unreliable messages, the way UDP
 * or WebTransport datagrams would behave. Running the network suite through
 * both shows what the WebSocket transport costs on a lossy link.
 *
 * This is a model, not a kernel: it cannot reproduce congestion control. It
 * exists because `tc netem` needs the sch_netem kernel module, which CI and
 * dev containers may not have.
 */
export class StallProxy {
  private server: Server | null = null;
  private sockets = new Set<Socket>();
  private readonly rng: Rng;
  stalls = 0;

  constructor(
    private readonly targetPort: number,
    private readonly c: StallConditions,
    private readonly targetHost = '127.0.0.1',
  ) {
    this.rng = new Rng(c.seed ?? 1);
  }

  /** Start listening; resolves with the proxy's port. */
  listen(): Promise<number> {
    this.server = createServer((client) => {
      client.setNoDelay(true);
      const upstream = connect(this.targetPort, this.targetHost);
      upstream.setNoDelay(true);
      this.sockets.add(client).add(upstream);
      this.pipe(client, upstream);
      this.pipe(upstream, client);
      const end = () => {
        client.destroy();
        upstream.destroy();
        this.sockets.delete(client);
        this.sockets.delete(upstream);
      };
      client.on('close', end).on('error', end);
      upstream.on('close', end).on('error', end);
    });
    return new Promise((resolve) =>
      this.server!.listen(0, '127.0.0.1', () => {
        const a = this.server!.address();
        resolve(typeof a === 'object' && a ? a.port : 0);
      }),
    );
  }

  /** One direction: release chunks in order, each no earlier than its delay or a stall. */
  private pipe(from: Socket, to: Socket): void {
    let lastRelease = 0;
    let stallUntil = 0;
    const rto = this.c.rtoMs ?? 200;
    // One ordered queue per direction: separate timers per chunk can swap when they round
    // to the same millisecond (Sprint 3's emulator bug).
    const queue: { at: number; chunk: Buffer }[] = [];
    let timer: NodeJS.Timeout | null = null;
    const flush = () => {
      timer = null;
      const now = performance.now();
      while (queue.length && queue[0]!.at <= now + 0.5) {
        const q = queue.shift()!;
        if (to.writable) to.write(q.chunk);
      }
      if (queue.length) timer = setTimeout(flush, Math.max(0, queue[0]!.at - now));
    };
    from.on('data', (chunk: Buffer) => {
      const now = performance.now();
      const delay = this.c.latencyMs + (this.rng.next() * 2 - 1) * this.c.jitterMs;
      if (this.rng.next() < this.c.loss) {
        // Lost: the retransmit arrives after the timeout plus a round trip; the stream waits.
        stallUntil = Math.max(stallUntil, now + rto + 2 * this.c.latencyMs);
        this.stalls++;
      }
      const at = Math.max(lastRelease, now + Math.max(0, delay), stallUntil);
      lastRelease = at;
      queue.push({ at, chunk });
      if (!timer) timer = setTimeout(flush, Math.max(0, at - now));
    });
  }

  close(): void {
    for (const s of this.sockets) s.destroy();
    this.sockets.clear();
    this.server?.close();
  }
}
