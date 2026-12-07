/**
 * Deterministic math for simulation code.
 *
 * IEEE-754 guarantees +, -, *, / and sqrt are correctly rounded, so they give
 * identical results on every engine. Math.sin, Math.cos, Math.atan2, Math.exp,
 * Math.pow etc. are NOT guaranteed to match between browsers and Node, so the
 * simulation (movement, projectiles, terrain) must use these versions instead.
 * Rendering and UI code may use Math.* freely.
 */

export const PI = 3.141592653589793;
export const TAU = 6.283185307179586;
export const HALF_PI = 1.5707963267948966;
export const DEG2RAD = PI / 180;
export const RAD2DEG = 180 / PI;

/** Reduce an angle to [-PI, PI]. */
export function wrapAngle(a: number): number {
  if (a >= -PI && a <= PI) return a;
  const k = Math.floor((a + PI) / TAU);
  return a - k * TAU;
}

// Odd-power series coefficients (exact Taylor terms). Evaluated with Horner's
// rule in a fixed order so every engine produces the same bits.
const SIN_C = [
  1,
  -1 / 6,
  1 / 120,
  -1 / 5040,
  1 / 362880,
  -1 / 39916800,
  1 / 6227020800,
  -1 / 1307674368000,
];
const ATAN_C = [1, -1 / 3, 1 / 5, -1 / 7, 1 / 9, -1 / 11, 1 / 13, -1 / 15, 1 / 17, -1 / 19, 1 / 21];

function oddSeries(x: number, c: readonly number[]): number {
  const x2 = x * x;
  let acc = 0;
  for (let i = c.length - 1; i >= 0; i--) acc = acc * x2 + c[i]!;
  return x * acc;
}

/** sin(x) for x in [-PI/2, PI/2] (abs error < 1e-11). */
function sinKernel(x: number): number {
  return oddSeries(x, SIN_C);
}

export function sin(a: number): number {
  let x = wrapAngle(a);
  if (x > HALF_PI) x = PI - x;
  else if (x < -HALF_PI) x = -PI - x;
  return sinKernel(x);
}

export function cos(a: number): number {
  return sin(a + HALF_PI);
}

/** atan(x) for 0 <= x <= 1 (abs error < 1e-10). */
function atanKernel(x: number): number {
  // atan(x) = PI/4 + atan((x-1)/(x+1)) keeps the series argument below tan(PI/8).
  const TAN_PI_8 = 0.41421356237309503;
  if (x > TAN_PI_8) return PI / 4 + oddSeries((x - 1) / (x + 1), ATAN_C);
  return oddSeries(x, ATAN_C);
}

export function atan(x: number): number {
  if (x < 0) return -atan(-x);
  if (x > 1) return HALF_PI - atanKernel(1 / x);
  return atanKernel(x);
}

export function atan2(y: number, x: number): number {
  if (x > 0) return atan(y / x);
  if (x < 0) return y >= 0 ? atan(y / x) + PI : atan(y / x) - PI;
  if (y > 0) return HALF_PI;
  if (y < 0) return -HALF_PI;
  return 0;
}

export function acos(x: number): number {
  const c = clamp(x, -1, 1);
  return atan2(Math.sqrt(1 - c * c), c);
}

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function smoothstep(e0: number, e1: number, x: number): number {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}

/** Round to float32 precision. Use when a value must survive a float32 round trip. */
export const f32 = Math.fround;
