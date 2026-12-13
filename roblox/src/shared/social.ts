/**
 * Quick chat and ping markers (launch phase 8, items 163 and 164): fixed phrases, so they need
 * no typing on a phone, suit younger players and can't carry anything that needs filtering.
 */
export const PHRASES = [
  'Need help!',
  'On the egg!',
  'Follow me!',
  'Enemy here!',
  'Good game!',
  'Nice shot!',
  'Thanks!',
  'Group up!',
] as const;

/** Seconds a ping marker stays up, and how far away a ping can be placed. */
export const PING_SECONDS = 6;
export const PING_RANGE = 600;
/** Seconds a quick chat bubble stays over an animal. */
export const CHAT_SECONDS = 4;

/** May a ping at `at` from an animal at `from` be shown? Keeps pings to real places in range. */
export function validPing(from: Vector3, at: Vector3): boolean {
  if (at.X !== at.X || at.Y !== at.Y || at.Z !== at.Z) return false;
  return from.sub(at).Magnitude <= PING_RANGE;
}
