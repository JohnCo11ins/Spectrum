import { describe, expect, it } from 'vitest';
import { DelayLine } from '../src/index.js';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('DelayLine (network emulation)', () => {
  it('never reorders messages, even with jitter and sub-millisecond spacing', async () => {
    const got: number[] = [];
    const line = new DelayLine<number>({ latencyMs: 40, jitterMs: 15, loss: 0, seed: 3 }, (n) =>
      got.push(n),
    );
    for (let i = 0; i < 400; i++) {
      line.push(i, i % 2 === 0);
      if (i % 50 === 0) await wait(1);
    }
    await wait(120);
    expect(got).toHaveLength(400);
    expect(got).toEqual([...got].sort((a, b) => a - b));
  });

  it('drops only unreliable messages, at about the configured rate', async () => {
    const got: string[] = [];
    const line = new DelayLine<string>({ latencyMs: 0, jitterMs: 0, loss: 0.2, seed: 9 }, (m) =>
      got.push(m),
    );
    for (let i = 0; i < 1000; i++) line.push(`u${i}`, true);
    for (let i = 0; i < 100; i++) line.push(`r${i}`, false);
    await wait(10);
    expect(got.filter((m) => m.startsWith('r'))).toHaveLength(100);
    const u = got.filter((m) => m.startsWith('u')).length;
    expect(u).toBeGreaterThan(740);
    expect(u).toBeLessThan(860);
    expect(line.dropped).toBe(1000 - u);
  });
});
