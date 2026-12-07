/**
 * Deterministic pseudo-random numbers. Integer-only state so results are
 * identical on every JS engine (browser and Node). Never use Math.random()
 * in simulation code.
 */

/** 32-bit integer hash of up to three integers (based on the "lowbias32" mix). */
export function hash3(x: number, y: number, z = 0): number {
  let h = (x | 0) * 0x27d4eb2d;
  h = (h ^ ((y | 0) * 0x165667b1)) | 0;
  h = (h ^ ((z | 0) * 0x1b873593)) | 0;
  h ^= h >>> 16;
  h = Math.imul(h, 0x7feb352d);
  h ^= h >>> 15;
  h = Math.imul(h, 0x846ca68b);
  h ^= h >>> 16;
  return h >>> 0;
}

/** Hash to a float in [0, 1). */
export function hashFloat(x: number, y: number, z = 0): number {
  return hash3(x, y, z) / 4294967296;
}

/** Small, fast, seedable generator (mulberry32). */
export class Rng {
  private state: number;

  constructor(seed: number) {
    this.state = seed >>> 0;
  }

  /** Next unsigned 32-bit integer. */
  nextU32(): number {
    this.state = (this.state + 0x6d2b79f5) >>> 0;
    let t = this.state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (t ^ (t >>> 14)) >>> 0;
  }

  /** Float in [0, 1). */
  next(): number {
    return this.nextU32() / 4294967296;
  }

  /** Float in [min, max). */
  range(min: number, max: number): number {
    return min + (max - min) * this.next();
  }

  /** Integer in [min, max]. */
  int(min: number, max: number): number {
    return min + Math.floor(this.next() * (max - min + 1));
  }
}
