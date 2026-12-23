import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { AutoQuality, DESKTOP_STEPS, PHONE_STEPS } from '../src/shared/autoquality';

const run = (a: AutoQuality, fps: number, seconds: number) => {
  const moves: string[] = [];
  for (let i = 0; i < seconds; i++) {
    const m = a.second(fps);
    if (m) moves.push(m);
  }
  return moves;
};

describe('automatic graphics (performance audit 2)', () => {
  it('leaves a smooth device alone', () => {
    const a = new AutoQuality(false);
    expect(run(a, 60, 600)).toEqual([]);
    expect(a.cap()).toBe(10);
  });

  it('steps a slow device down to the lowest level and stops there', () => {
    for (const [phone, steps] of [[false, DESKTOP_STEPS], [true, PHONE_STEPS]] as const) {
      const a = new AutoQuality(phone);
      expect(run(a, 15, 300)).toEqual(steps.slice(1).map(() => 'down'));
      expect(a.cap()).toBe(2);
    }
  });

  it('ignores short hitches', () => {
    const a = new AutoQuality(false);
    for (let i = 0; i < 20; i++) {
      run(a, 10, 4);
      run(a, 60, 8);
    }
    expect(a.cap()).toBe(10);
  });

  it('leaves a phone held at 30 by Low Power Mode alone', () => {
    const a = new AutoQuality(true);
    expect(run(a, 30, 300)).toEqual([]);
  });

  it('steps back up after a long smooth spell', () => {
    const a = new AutoQuality(false);
    run(a, 25, 10);
    expect(a.cap()).toBe(5);
    expect(run(a, 60, 70)).toEqual(['up']);
    expect(a.cap()).toBe(10);
  });

  it('does not try a step again once it has failed', () => {
    const a = new AutoQuality(false);
    run(a, 25, 10);
    run(a, 60, 70);
    expect(run(a, 25, 15)).toEqual(['down']);
    expect(run(a, 60, 1000)).toEqual([]);
    expect(a.cap()).toBe(5);
  });
});

describe('the animal models (performance audit 1)', () => {
  it('carry no leftover animation clips', () => {
    // Every player downloads this file and every spawn copies from it. Animals exported from Studio
    // can bring tens of thousands of unused poses along: tools/strip-clips.py takes them out.
    const file = readFileSync('assets/Animals.rbxm');
    expect(file.readInt32LE(20)).toBeLessThan(2000);
  });
});
