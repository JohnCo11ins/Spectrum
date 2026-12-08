/**
 * A small seeded random number generator (Park–Miller). Every product stays below 2^53, so Luau
 * and JavaScript produce the same sequence: a seed gives the same map and twister everywhere.
 */
export class Rng {
  private state: number;

  constructor(seed: number) {
    const s = math.floor(math.abs(seed)) % 2147483647;
    this.state = s === 0 ? 1 : s;
  }

  /** A number in [0, 1). */
  next(): number {
    this.state = (this.state * 16807) % 2147483647;
    return (this.state - 1) / 2147483646;
  }

  /** A number in [min, max). */
  range(min: number, max: number): number {
    return min + (max - min) * this.next();
  }

  /** An integer in [min, max]. */
  int(min: number, max: number): number {
    return math.min(max, min + math.floor((max - min + 1) * this.next()));
  }

  /** One element of a non-empty array. */
  pick<T>(items: readonly T[]): T {
    return items[this.int(0, items.size() - 1)];
  }
}
