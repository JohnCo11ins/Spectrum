/**
 * Spreading the round build over several frames (plan 12.11). Building a farm is seconds of
 * work; done in one go it stalls the server, so every player's game hitches while it happens.
 * Builders call breathe() between pieces: once a few milliseconds of work have piled up it
 * waits for the next frame, so the server keeps ticking and the farm streams in smoothly.
 */
let last = os.clock();
const BUDGET = 0.012;

export function breathe(): void {
  if (os.clock() - last < BUDGET) return;
  task.wait();
  last = os.clock();
}

/** Start the clock fresh before a build. */
export function freshBreath(): void {
  last = os.clock();
}
