import { hashFloat } from '../math/rng.js';

/** Quintic fade so value noise has continuous slope (no creases to snag skiers). */
const fade = (t: number): number => t * t * t * (t * (t * 6 - 15) + 10);

/** 2D value noise in [-1, 1], deterministic for a given seed. */
export function valueNoise(x: number, z: number, seed: number): number {
  const xi = Math.floor(x);
  const zi = Math.floor(z);
  const tx = fade(x - xi);
  const tz = fade(z - zi);
  const a = hashFloat(xi, zi, seed);
  const b = hashFloat(xi + 1, zi, seed);
  const c = hashFloat(xi, zi + 1, seed);
  const d = hashFloat(xi + 1, zi + 1, seed);
  const ab = a + (b - a) * tx;
  const cd = c + (d - c) * tx;
  return (ab + (cd - ab) * tz) * 2 - 1;
}

/** Fractal (fBm) value noise. Returns roughly [-1, 1]. */
export function fbm(
  x: number,
  z: number,
  seed: number,
  octaves: number,
  lacunarity = 2,
  gain = 0.5,
): number {
  let sum = 0;
  let amp = 1;
  let freq = 1;
  let norm = 0;
  for (let o = 0; o < octaves; o++) {
    sum += amp * valueNoise(x * freq, z * freq, seed + o * 1013);
    norm += amp;
    amp *= gain;
    freq *= lacunarity;
  }
  return sum / norm;
}

/** Ridged noise: sharp crests, useful for the mountain ring. Returns [0, 1]. */
export function ridged(x: number, z: number, seed: number, octaves: number): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let o = 0; o < octaves; o++) {
    const n = 1 - Math.abs(valueNoise(x * freq, z * freq, seed + o * 7919));
    sum += amp * n * n;
    norm += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return sum / norm;
}
