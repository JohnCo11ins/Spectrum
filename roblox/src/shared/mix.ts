/**
 * The rules of the sound mix (AAA audit phase 11), as plain sums so the tests can check them: how far
 * and how loud each side's sounds carry, what gives way to danger, what counts as a near miss, and
 * how many lines of speech may be asked for. client/sound.ts and client/speech.ts play by them.
 */

/** Whose sound it is, from where you stand. Solo modes have only you and foes. */
export type Side = 'own' | 'mate' | 'foe';

/** Footsteps: how loud, how far (studs) and how sharp, by side (11.1, 11.2). */
export const STEPS: Record<Side, { vol: number; range: number; pitch: number; voices: number }> = {
  own: { vol: 0.8, range: 45, pitch: 1, voices: 3 },
  mate: { vol: 0.5, range: 40, pitch: 1.12, voices: 3 },
  foe: { vol: 1.7, range: 80, pitch: 0.9, voices: 8 },
};

/** Jetpacks: an enemy's is sharper and carries further (11.3). `bright` is the lift to its top end, in decibels. */
export const JETS: Record<Side, { vol: number; range: number; pitch: number; bright: number }> = {
  own: { vol: 1, range: 160, pitch: 1, bright: 0 },
  mate: { vol: 0.65, range: 130, pitch: 0.94, bright: -4 },
  foe: { vol: 1.35, range: 210, pitch: 1.3, bright: 7 },
};

/** Abilities: an enemy's is louder, lower and heard further than a friend's (11.10). */
export const ABILITY_SOUND: Record<Side, { vol: number; range: number; pitch: number }> = {
  own: { vol: 1, range: 170, pitch: 1 },
  mate: { vol: 0.6, range: 130, pitch: 1.14 },
  foe: { vol: 1.5, range: 230, pitch: 0.82 },
};

/** Whose side someone is on: your team, or a foe. Teams below 0 mean none (the solo modes). */
export function sideBetween(own: boolean, mine: number, theirs: number): Side {
  if (own) return 'own';
  return mine >= 0 && mine === theirs ? 'mate' : 'foe';
}

// ---- walls (11.4) ------------------------------------------------------------------------------

export interface Bands { low: number; mid: number; high: number }
/** How a sound is dulled: `far` 0 beside you to 1 at the edge of hearing, `wall` 0 clear to 1 behind a wall, plus a lift to the top end. */
export function dulled(far: number, wall: number, bright = 0): Bands {
  const air = math.max(0, far - 0.35);
  return {
    low: -4 * wall,
    mid: -math.clamp(air * 8, 0, 5) - 8 * wall + bright * 0.4,
    high: math.clamp(-math.clamp(air * 30, 0, 18) - 20 * wall + bright, -40, 10),
  };
}

// ---- who keeps a voice (11.2) --------------------------------------------------------------------

/**
 * With every voice taken, which one gives way to a new sound `d` studs off: the place in `playing` of
 * the furthest, or undefined when the new one is further still and shouldn't sound.
 */
export function givesWay(playing: readonly number[], d: number): number | undefined {
  let worst = -1;
  let worstD = d;
  playing.forEach((p, i) => {
    if (p > worstD) {
      worst = i;
      worstD = p;
    }
  });
  return worst >= 0 ? worst : undefined;
}

// ---- near misses (11.19) -------------------------------------------------------------------------

/** How close a shot has to pass to whiz, in studs. */
export const WHIZ_NEAR = 11;
/** The point nearest `ear` on the way from `a` to `b`, if the shot went past rather than stopping or starting there. */
export function passesBy(a: Vector3, b: Vector3, ear: Vector3, near = WHIZ_NEAR): Vector3 | undefined {
  const way = b.sub(a);
  const len = way.Magnitude;
  if (len < 1e-3) return undefined;
  const t = ear.sub(a).Dot(way) / (len * len);
  if (t <= 0 || t >= 1) return undefined;
  const at = a.add(way.mul(t));
  return at.sub(ear).Magnitude <= near ? at : undefined;
}

// ---- the mix for where you're listening (11.17) ---------------------------------------------------

export const SOUND_MIXES = ['full', 'night', 'phone'] as const;
export type SoundMix = (typeof SOUND_MIXES)[number];
/** Night and a phone's speaker bring loud and quiet closer together; a phone also loses the bass it can't play. */
export const MIX: Record<SoundMix, { threshold: number; ratio: number; makeup: number; low: number; mid: number; high: number } | undefined> = {
  full: undefined,
  night: { threshold: -30, ratio: 5, makeup: 7, low: -5, mid: 0, high: -2 },
  phone: { threshold: -24, ratio: 4, makeup: 7, low: -14, mid: 3, high: 2 },
};

// ---- asking for speech -----------------------------------------------------------------------------

/**
 * Roblox allows a game 1 + 6 new lines of speech a minute for each player in it, so every player keeps
 * to five a minute, with a few saved up for the start. A line already loaded costs nothing.
 */
export class Allowance {
  private left: number;
  private at = 0;
  constructor(private readonly most = 6, private readonly perMinute = 5) {
    this.left = most;
  }
  private refill(now: number): void {
    this.left = math.min(this.most, this.left + (math.max(0, now - this.at) * this.perMinute) / 60);
    this.at = now;
  }
  /** Take one if there is one, keeping `spare` back for something more pressing. */
  take(now: number, spare = 0): boolean {
    this.refill(now);
    if (this.left < 1 + spare) return false;
    this.left -= 1;
    return true;
  }
}

// ---- music on the beat (11.13) ---------------------------------------------------------------------

export interface Beat { bpm: number; first: number }
/** Seconds until `track`'s next bar (four beats), from `at` seconds into it. */
export function toNextBar(track: Beat, at: number): number {
  const bar = 240 / track.bpm;
  const into = (((at - track.first) % bar) + bar) % bar;
  return into < 0.02 ? 0 : bar - into;
}

// ---- buttons (11.18) ---------------------------------------------------------------------------------

const BACK_WORDS = ['BACK', 'CLOSE', 'CANCEL', 'NO', 'NO THANKS', 'NOT NOW', 'X', 'LEAVE'];
/** Whether a button's words mean going back or turning something down. */
export function goesBack(text: string): boolean {
  const t = text.upper();
  return BACK_WORDS.includes(t) || t.sub(1, 5) === 'BACK ';
}
