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

/** In the streets (Bad Egg) the wheel has these instead: they also tell the AI on your team where to go. */
export const STREET_PHRASES = [
  'Going A!',
  'Going B!',
  'Help at A!',
  'Help at B!',
  'Egg is here!',
  'Group up!',
  'Nice shot!',
  'Thanks!',
] as const;

/** A phrase by its number on the wire: the usual ones, then the streets'. */
export function phraseAt(i: number): string | undefined {
  return i < PHRASES.size() ? PHRASES[i] : STREET_PHRASES[i - PHRASES.size()];
}

/** Where a street phrase sends people: a site, or where the speaker stands. */
export function phraseSpot(i: number): 'A' | 'B' | 'here' | undefined {
  const s = STREET_PHRASES[i - PHRASES.size()];
  return s === 'Going A!' || s === 'Help at A!' ? 'A' : s === 'Going B!' || s === 'Help at B!' ? 'B' : s === 'Egg is here!' || s === 'Group up!' ? 'here' : undefined;
}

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

// ---------------------------------------------------------------- pings

/** What a ping points at (AAA audit 7.14), chosen by what is under the crosshair. */
export type PingKind = 'go' | 'enemy' | 'egg' | 'hill' | 'sack' | 'crate';
export const PING_WORDS: Record<PingKind, string> = {
  go: 'GO HERE',
  enemy: 'ENEMY',
  egg: 'GOLDEN EGG',
  hill: 'HAYSTACK',
  sack: 'HEALTH AND AMMO',
  crate: 'WEAPON',
};
/** Danger, somewhere to go, or something to take: each has its own sound (7.16). */
export const PING_TONE: Record<PingKind, 'danger' | 'go' | 'item'> = { go: 'go', enemy: 'danger', egg: 'item', hill: 'go', sack: 'item', crate: 'item' };

export function isPingKind(v: unknown): v is PingKind {
  return typeIs(v, 'string') && PING_WORDS[v as PingKind] !== undefined;
}

/** How near the crosshair something must be to be pinged or answered, in degrees off the aim. */
export const PING_CONE = 3.5;

/** The closest of `spots` to the line of sight, within `cone` degrees of it and no further than `reach`. */
export function aimedAt(eye: Vector3, look: Vector3, spots: readonly Vector3[], cone = PING_CONE, reach = PING_RANGE): number | undefined {
  let best: number | undefined;
  let bestDot = math.cos(math.rad(cone));
  spots.forEach((at, i) => {
    const to = at.sub(eye);
    const far = to.Magnitude;
    if (far < 1 || far > reach) return;
    const dot = to.Dot(look) / far;
    if (dot >= bestDot) {
      bestDot = dot;
      best = i;
    }
  });
  return best;
}

/** Extra seconds a ping stands once a teammate answers it. */
export const PING_ANSWERED = 6;

// ---------------------------------------------------------------- the wheel

/** Places on the quick chat and emote wheels. */
export const WHEEL_MAX = 8;
/** Seconds a key is held before the emote wheel opens; a shorter press plays the favourite. */
export const WHEEL_HOLD = 0.22;

/**
 * Which place on a wheel of `n` the pointer is over: 0 at the top, then clockwise. `x` is to the
 * right and `y` down, both as shares of the wheel's radius; nothing in the middle.
 */
export function wheelSpot(x: number, y: number, n: number, dead = 0.3): number | undefined {
  if (n < 1 || math.sqrt(x * x + y * y) < dead) return undefined;
  const turn = math.atan2(x, -y) / (math.pi * 2);
  const at = math.floor(turn * n + 0.5);
  return ((at % n) + n) % n;
}

/** The emotes on the wheel: the favourite first, then the newest of the rest, up to eight. */
export function wheelEmotes(owned: readonly string[], favourite: string): string[] {
  const out = [favourite];
  for (let i = owned.size() - 1; i >= 0 && out.size() < WHEEL_MAX; i--) if (!out.includes(owned[i])) out.push(owned[i]);
  return out;
}
