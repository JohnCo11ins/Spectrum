/** Small statistics helpers for the test reports. */

/** P(X <= k) for X ~ Binomial(n, p), summed in log space (no underflow for large n). */
export function binomCdf(k: number, n: number, p: number): number {
  if (k >= n) return 1;
  let logTerm = n * Math.log(1 - p); // log P(X = 0)
  let logSum = logTerm;
  const r = Math.log(p / (1 - p));
  for (let i = 0; i < k; i++) {
    logTerm += Math.log((n - i) / (i + 1)) + r;
    const hi = Math.max(logSum, logTerm);
    logSum = hi + Math.log(Math.exp(logSum - hi) + Math.exp(logTerm - hi));
  }
  return Math.min(1, Math.exp(logSum));
}

/** Wilson 95% interval for a proportion. */
export function wilson(k: number, n: number): [number, number] {
  if (n === 0) return [0, 1];
  const z = 1.96;
  const ph = k / n;
  const d = 1 + (z * z) / n;
  const c = ph + (z * z) / (2 * n);
  const r = z * Math.sqrt((ph * (1 - ph)) / n + (z * z) / (4 * n * n));
  return [(c - r) / d, (c + r) / d];
}
