/** The sums behind the in-match screen (AAA audit, phase 4), apart from the drawing so they can be tested. */

/** Roblox's own size for a stud, in metres. Every distance on screen goes through here. */
const STUD_METRES = 0.28;

export function metres(studs: number): number {
  return math.floor(studs * STUD_METRES + 0.5);
}

/** "52 m" */
export function distanceText(studs: number): string {
  return `${metres(studs)} m`;
}

/** How long lost health stays up as a pale chunk before it drains, and how fast it goes (share of full a second). */
export const CHUNK_HOLD = 0.4;
const CHUNK_DRAIN = 1.2;

/** The pale chunk's top edge after `dt`: never under the health left, and still until `since` the last hit is past the hold. */
export function stepChunk(chunk: number, hp: number, since: number, dt: number): number {
  if (chunk <= hp) return hp;
  if (since < CHUNK_HOLD) return chunk;
  return math.max(hp, chunk - CHUNK_DRAIN * dt);
}

/** A bar that shortens in clear steps: rounded up, so it's only empty when they're out. */
export function steppedShare(share: number, steps = 10): number {
  return math.clamp(math.ceil(share * steps - 1e-6), 0, steps) / steps;
}

/** Health in three bands: plenty, hurt, nearly out. */
export function healthBand(share: number): 0 | 1 | 2 {
  return share > 0.6 ? 0 : share > 0.35 ? 1 : 2;
}

const STREAKS = ['DOUBLE CLUCK!', 'TRIPLE CLUCK!', 'FOWL PLAY!', 'BARNSTORM!', 'HAYMAKER!', 'COOP TROOPER!', 'STAMPEDE!', 'TOP OF THE ROOST!', 'UNSTOPPABLE!'];

/** What a run of `n` knockouts is called, from two up; past ten, the count says how far it has gone. */
export function streakName(n: number): string {
  return STREAKS[n - 2] ?? `UNSTOPPABLE! ${n} IN A ROW`;
}

/** Whether a hit came from well above or below, not just around you. */
export function hitHeight(up: number, flat: number): 'up' | 'down' | undefined {
  const a = math.atan2(up, math.max(flat, 0.1));
  return a > math.rad(25) ? 'up' : a < -math.rad(25) ? 'down' : undefined;
}

/**
 * A spot on a round map that turns with you: right and down from its middle, in studs. `heading`
 * is the way you look, in radians clockwise from north (-Z).
 */
export function aroundYou(dx: number, dz: number, heading: number): [number, number] {
  const c = math.cos(heading);
  const s = math.sin(heading);
  return [dx * c + dz * s, dz * c - dx * s];
}

/** A marker's strength near the end of its life: full, then gone over the last second. */
export function markFade(left: number): number {
  return math.clamp(left, 0, 1);
}
