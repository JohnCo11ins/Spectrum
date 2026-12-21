/**
 * When the next shot may go (combat audit 2.04). The clock runs on from when this shot was due,
 * not from the frame it went on, so an automatic weapon fires at its real rate whatever the frame
 * rate; after a pause longer than one interval it starts afresh from now. Plain numbers, so the
 * tests can check it outside Roblox.
 */
export function nextShotAt(now: number, due: number, base: number, interval: number): number {
  return (now - due < base ? due : now) + interval;
}
