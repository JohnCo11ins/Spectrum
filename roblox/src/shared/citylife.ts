import type { Weather } from './mapgen';
import { Rng } from './rng';

/**
 * What makes New Yolk City feel lived in (Bad Egg): the weather of the day, where the pigeons sit,
 * which vents steam, what the traffic lights say and where the airship is. Worked out the same way
 * on every screen from the map's seed and the server's clock, so a flock that takes off takes off
 * for both teams.
 */
export type CityMood = 'afternoon' | 'evening' | 'morning';

/** A look is picked before the match and holds to its end. */
export const MOODS: Record<CityMood, { clock: number; weather: Weather; mist: number }> = {
  afternoon: { clock: 14.6, weather: 'clear', mist: 0 },
  // Rain on the signs, with the lamps lit, before it is truly dark: everyone can still be seen.
  evening: { clock: 17.7, weather: 'drizzle', mist: 0 },
  morning: { clock: 7.6, weather: 'hazy', mist: 0.5 },
};

/** The drawing's studs to the world's (as `cityAt`, which needs this file first). */
export const onMap = (x: number, y: number): [number, number] => [x - 194, y - 218];

/** Half the matches are the clear afternoon, which is the easiest to see in. */
export function cityMood(seed: number): CityMood {
  const v = new Rng(seed * 31 + 5).range(0, 1);
  return v < 0.5 ? 'afternoon' : v < 0.75 ? 'evening' : 'morning';
}

/** Where each flock pecks about, in the drawing's studs: open street, clear of the painted squares and the doorways. */
export const FLOCKS: readonly (readonly [x: number, y: number])[] = [[44, 92], [109, 119], [164, 246], [226, 220], [70, 346], [66, 404], [340, 150], [292, 393]];
/** Anyone moving faster than this, this near, sends a flock up: walk softly and it stays. */
export const SCARE_SPEED = 12;
export const SCARE_REACH = 14;
/** Seconds before it comes down again. */
export const FLOCK_BACK = 26;

/** One bird's place in its flock, from the middle. */
export function perch(flock: number, bird: number): [number, number] {
  const a = bird * 2.4 + flock;
  const r = 1 + (bird % 4) * 1.1;
  return [math.cos(a) * r, math.sin(a) * r];
}

export function flockAt(i: number): [number, number] {
  return onMap(FLOCKS[i][0], FLOCKS[i][1]);
}

/** Grates with a thin breath of steam: by a wall, never in a doorway, on a site or across a lane. */
export const VENTS: readonly (readonly [x: number, y: number])[] = [[99, 180], [148, 209], [176, 100], [220, 301], [30, 224], [283, 159]];
/** Where the rain lies in a puddle: x, y and how wide. */
export const PUDDLES: readonly (readonly [x: number, y: number, wide: number])[] = [
  [190, 84, 7], [189, 108, 5], [189, 176, 8], [160, 222, 6], [214, 250, 7], [234, 290, 6], [234, 340, 8], [110, 35, 6], [272, 84, 6], [338, 110, 8], [180, 386, 7], [270, 380, 5], [74, 60, 5], [344, 180, 6],
];

/** The traffic lights, over the street: where, and which way the street runs. */
export const TRAFFIC: readonly (readonly [x: number, y: number, wide: number])[] = [[190, 160, 34], [190, 200, 34], [235, 272, 36], [235, 362, 36]];
/** What a light says at server time `t`: 0 stop, 1 wait, 2 go. */
export function trafficLight(i: number, t: number): number {
  const at = (t + i * 7) % 24;
  return at < 11 ? 2 : at < 13 ? 1 : at < 23 ? 0 : 1;
}

/** The airship goes round slowly, high over the streets: where it is and which way it points at time `t`. */
const AIRSHIP_LAP = 210;
export const AIRSHIP_HIGH = 168;
export function airshipAt(t: number): { x: number; y: number; z: number; yaw: number } {
  const a = ((t % AIRSHIP_LAP) / AIRSHIP_LAP) * math.pi * 2;
  const [x, z] = [math.cos(a) * 62, math.sin(a) * 120];
  // Along the curve: its nose is its -z.
  return { x, y: AIRSHIP_HIGH + math.sin(a * 3) * 3, z, yaw: math.atan2(math.sin(a) * 62, -math.cos(a) * 120) };
}
