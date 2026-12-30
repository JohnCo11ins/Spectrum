import { heightAt, type FarmPlan } from './mapgen';
import { FENCE_SECTIONS, KILL_ZONE_R, TOP_Y, sectionAt } from './mountain';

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
export type RadioMoment = 'setup' | 'waveHeld' | 'fenceDown' | 'idle' | 'boar' | 'inbound' | 'close' | 'landed' | 'lastWave' | 'beaconHalf' | 'beaconLow' | 'beaconDark';

/** What the pilot says, in turn, for each moment. Short, so the text-to-speech is quick to fetch. */
export const RADIO: Record<RadioMoment, readonly string[]> = {
  setup: ['Hilltop, this is Rescue One. Off to refuel. Keep that beacon lit, we will be back.', 'Rescue One, fuelling up. Stay off the slopes after dark.'],
  waveHeld: ['Nice work, Hilltop. Catch your breath.', 'That wave is broken. Your beacon is coming back up.'],
  fenceDown: ['You have a hole in the fence, Hilltop!', 'Fence is down on one side. Plug that gap!'],
  idle: ['Rescue One, still on schedule.', 'Keep those floodlights burning, Hilltop.', 'Weather is clear. We will see your lights from the valley.'],
  lastWave: ['This is the big one, Hilltop. Every trail is moving.'],
  boar: ['Something huge is coming up that hill. Hurt it, and we will come in.'],
  inbound: ['Rescue One is coming in now. Hold on, Hilltop!', 'Less than a minute out. Clear the helipad.'],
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

/** The searchlight leaves the hill for the pad this long before the chopper is down. */
const SEARCH_HOME = 11;
/**
 * Where on the hilltop the chopper's searchlight falls, `left` seconds before it lands (pacing plan
 * phase 5): slow sweeps along the fence and in, then home to the pad. Never quick enough to flicker.
 */
export function searchSpot(left: number): { x: number; z: number } {
  const home = math.clamp((left - 3) / (SEARCH_HOME - 3), 0, 1);
  const a = left * 0.3;
  const r = (78 + 34 * math.sin(left * 0.43)) * home * home * (3 - 2 * home);
  return { x: math.cos(a) * r, z: math.sin(a) * r };
}

/** Seconds of quiet between the pilot's idle check-ins during a wave. */
export const RADIO_IDLE = 75;

// ---------------------------------------------------------------- signs of the next wave (pacing plan phase 3)

/**
 * The last seconds before a wave, one sign at a time: the woods go quiet, birds burst out where the
 * Rotters are coming from, then eyes light up there and the pilot names the side.
 */
export type Sign = 'none' | 'hush' | 'birds' | 'side';
export const HUSH_AT = 6;
export const BIRDS_AT = 4.4;
export const SIDE_AT = 3;

/** Which sign belongs `left` seconds before a wave. */
export function signAt(left: number): Sign {
  return left > HUSH_AT ? 'none' : left > BIRDS_AT ? 'hush' : left > SIDE_AT ? 'birds' : 'side';
}

const SIDES = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];

/** The compass side a point on the hill lies to (north is -Z, as on the compass strip). */
export function sideOf(x: number, z: number): string {
  const turn = math.floor((math.deg(math.atan2(x, -z)) + 360 + 22.5) / 45);
  return SIDES[turn % 8];
}

/** The sides, each named once: "north", "north and east", "north, east and south". */
export function sideList(sides: readonly string[]): string {
  const list: string[] = [];
  for (const s of sides) if (!list.includes(s)) list.push(s);
  let out = list[0] ?? '';
  for (let i = 1; i < list.size(); i++) out += (i === list.size() - 1 ? ' and ' : ', ') + list[i];
  return out;
}

/** What the pilot says as the eyes light up. */
export function sideCall(sides: readonly string[]): string {
  if (sides.size() >= 4) return RADIO.lastWave[0];
  return sides.size() > 1 ? `Watch the ${sideList(sides)}! Here they come.` : `Movement to the ${sideList(sides)}. Here they come.`;
}

export interface SignSpot {
  x: number;
  y: number;
  z: number;
}
/** Pairs of eyes a side. */
const EYES_A_SIDE = 4;
/** A full-size pine's height, and how high up the hilltop's grass and sandbags let you see into the woods. */
const PINE = 40;
const EYES_UP = 11;

/** Where `trail` comes out of the woods. */
export function trailMouth(plan: FarmPlan, trail: number): { x: number; z: number } | undefined {
  let best: { x: number; z: number } | undefined;
  let off = math.huge;
  for (const q of plan.mountain?.trails[trail] ?? []) {
    const d = math.abs(math.sqrt(q.x * q.x + q.z * q.z) - (KILL_ZONE_R + 8));
    if (d < off) {
      off = d;
      best = q;
    }
  }
  return best;
}

/**
 * Where eyes light up for `trail`: up in the trees nearest where it leaves the woods, high enough
 * to show over the grass, the sandbags and the brow of the hill. The birds leave from the first.
 */
export function signSpots(plan: FarmPlan, trail: number): SignSpot[] {
  const mouth = trailMouth(plan, trail);
  if (!mouth) return [];
  const near: { x: number; z: number; r: number; d: number }[] = [];
  for (const p of plan.props) {
    if (p.kind !== 'tree') continue;
    const d = math.sqrt((p.x - mouth.x) ** 2 + (p.z - mouth.z) ** 2);
    if (d > 85) continue;
    // Tall enough to have branches up there.
    if (heightAt(plan, p.x, p.z) + PINE * p.scale * 0.7 < TOP_Y + EYES_UP) continue;
    near.push({ x: p.x, z: p.z, r: math.sqrt(p.x * p.x + p.z * p.z), d });
  }
  const out: SignSpot[] = [];
  // Differing heights, so they don't sit in a row.
  const up = () => TOP_Y + EYES_UP + ((out.size() * 5) % 8);
  while (out.size() < EYES_A_SIDE && near.size() > 0) {
    let k = 0;
    for (let i = 1; i < near.size(); i++) if (near[i].d < near[k].d) k = i;
    const t = near[k];
    near.remove(k);
    // In front of the branches, on the side facing the hill.
    const pull = (t.r - 7) / t.r;
    out.push({ x: t.x * pull, y: up(), z: t.z * pull });
  }
  // Too few trees there: in the dark either side of the trail.
  while (out.size() < 3) {
    const r = math.sqrt(mouth.x * mouth.x + mouth.z * mouth.z);
    const off = [10, -10, 22][out.size()] / r;
    out.push({ x: mouth.x - mouth.z * off, y: up(), z: mouth.z + mouth.x * off });
  }
  return out;
}
