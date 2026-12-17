/**
 * Live counts of weapon effects, for the F3 performance panel (weapon effects plan 1.13). Effect
 * modules add to `emitted` and register a counter for what they keep alive; the panel reads them.
 */
export const fxStats = {
  /** Particles asked for since the panel last read it. */
  emitted: 0,
  counters: new Map<string, () => number>(),
};

/** Note `n` particles emitted. */
export function counted(n: number): number {
  fxStats.emitted += n;
  return n;
}

/** Show `read()` in the panel under `name` (lines, marks, lights, shots...). */
export function track(name: string, read: () => number): void {
  fxStats.counters.set(name, read);
}
