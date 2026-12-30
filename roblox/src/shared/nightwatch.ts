import { FENCE_SECTIONS, sectionAt } from './mountain';

/**
 * Last Chopper Out, plan phase 4 (night, sound and readability): the rules the client and server
 * share. Flares (4.06), which fence sections to point at (4.05), how often the horde groans (4.04)
 * and what the chopper pilot says on the radio (4.08). Drawn in client/modes/nightwatch.ts; the
 * flares themselves are thrown on the server (server/game/flares.ts).
 */

/** Flares each player can throw in a wave; everyone is topped up as each wave starts. */
export const FLARES_PER_WAVE = 2;
/** Seconds a flare burns. */
export const FLARE_SECONDS = 28;
/** How fast a flare leaves the hand, and how much of gravity it feels while in the air (a lob that carries). */
export const FLARE_SPEED = 85;
export const FLARE_FLOAT = 0.6;
/** Seconds between two throws by the same player. */
export const FLARE_GAP = 1;

/** Each player's flares left this wave (by user id). Everyone starts full. */
export class FlareBag {
  private readonly used = new Map<number, number>();

  left(id: number): number {
    return math.max(0, FLARES_PER_WAVE - (this.used.get(id) ?? 0));
  }

  /** Take one, if there's one left. */
  take(id: number): boolean {
    if (this.left(id) <= 0) return false;
    this.used.set(id, (this.used.get(id) ?? 0) + 1);
    return true;
  }

  /** A new wave: everyone full again. */
  refill(): void {
    this.used.clear();
  }
}

/**
 * Which way a flare flies when thrown along `look` (a unit vector): tipped up so it lobs out over
 * the fence even when you aim level or a little down.
 */
export function flareVelocity(lx: number, ly: number, lz: number): [number, number, number] {
  const flat = math.sqrt(lx * lx + lz * lz);
  const fx = flat > 0.01 ? lx / flat : 1;
  const fz = flat > 0.01 ? lz / flat : 0;
  // Up between about 20 and 60 degrees: never straight down at your feet, never straight up.
  const up = math.clamp(ly + 0.45, 0.35, 1.7);
  const len = math.sqrt(1 + up * up);
  return [(fx / len) * FLARE_SPEED, (up / len) * FLARE_SPEED, (fz / len) * FLARE_SPEED];
}

export interface FenceAlert {
  section: number;
  /** Rotters at it. */
  count: number;
  /** 3 whole, 2 dented, 1 torn, 0 down. */
  look: number;
}

/** At most this many fence arrows at once. */
export const MAX_ALERTS = 3;

/**
 * The fence sections worth an arrow (4.05), most urgent first: a down section with Rotters at it,
 * then a torn one, then wherever the crowd is thickest. A whole section needs a crowd (3 or more)
 * before it's worth pointing at.
 */
export function fenceAlerts(atFence: [number, number][], looks: string, max = MAX_ALERTS): FenceAlert[] {
  const counts: number[] = [];
  for (let i = 0; i < FENCE_SECTIONS; i++) counts.push(0);
  for (const [x, z] of atFence) counts[sectionAt(math.atan2(z, x))]++;
  const out: FenceAlert[] = [];
  for (let i = 0; i < FENCE_SECTIONS; i++) {
    const look = tonumber(looks.sub(i + 1, i + 1)) ?? 3;
    const n = counts[i];
    if (n === 0 || (look === 3 && n < 3)) continue;
    out.push({ section: i, count: n, look });
  }
  const urgency = (a: FenceAlert) => (3 - a.look) * 6 + a.count;
  // Insertion sort (reads the same in Luau and the tests).
  for (let i = 1; i < out.size(); i++) {
    const a = out[i];
    let j = i - 1;
    while (j >= 0 && urgency(out[j]) < urgency(a)) {
      out[j + 1] = out[j];
      j--;
    }
    out[j + 1] = a;
  }
  while (out.size() > max) out.pop();
  return out;
}

/** Seconds between groans with `n` Rotters about: a moan now and then, a chorus once they crowd in. */
export function groanGap(n: number): number {
  if (n <= 0) return math.huge;
  return math.clamp(2.6 - n * 0.016, 0.35, 2.6);
}

/** Moments the pilot calls in on (4.08). */
export type RadioMoment = 'setup' | 'wave' | 'waveHeld' | 'fenceDown' | 'idle' | 'inbound' | 'close' | 'landed' | 'lastWave' | 'beaconHalf' | 'beaconLow' | 'beaconDark';

/** What the pilot says, in turn, for each moment. Short, so the text-to-speech is quick to fetch. */
export const RADIO: Record<RadioMoment, readonly string[]> = {
  setup: ['Hilltop, this is Rescue One. We read you. Hold that fence.', 'Rescue One, fuelling up. Stay off the slopes after dark.'],
  wave: ['Movement on the trails. Here they come.', 'Thermal shows a crowd heading up the hill.', 'They are climbing again, Hilltop. Eyes out.'],
  waveHeld: ['Nice work, Hilltop. Catch your breath.', 'That wave is broken. Your beacon is coming back up.'],
  fenceDown: ['You have a hole in the fence, Hilltop!', 'Fence is down on one side. Plug that gap!'],
  idle: ['Rescue One, still on schedule.', 'Keep those floodlights burning, Hilltop.', 'Weather is clear. We will see your lights from the valley.'],
  lastWave: ['This is the big one, Hilltop. Every trail is moving.'],
  inbound: ['Rescue One is in the air. Hold the pad!', 'Less than a minute out. Clear the helipad.'],
  close: ['I see your lights. Coming in hot.'],
  beaconHalf: ['Your beacon is getting weak, Hilltop. Keep them off it.'],
  beaconLow: ['We are losing your signal! Protect that beacon!'],
  beaconDark: ['Hilltop? Hilltop, come in. We have lost your light.'],
  landed: ['Wheels down! Get aboard, get aboard!', 'We cannot wait long. Move!'],
};

/** The pilot's `n`th line for a moment (they take turns, so the same words don't come twice running). */
export function radioLine(moment: RadioMoment, n: number): string {
  const lines = RADIO[moment];
  return lines[n % lines.size()];
}

/** Seconds of quiet between the pilot's idle check-ins during a wave. */
export const RADIO_IDLE = 75;
