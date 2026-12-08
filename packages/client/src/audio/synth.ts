/**
 * Synthesis helpers for the sound recipes (sounds.ts, animals.ts): oscillators, filters,
 * envelopes and a small formant voice for the animal calls. Everything is deterministic, so a
 * recipe renders the same samples in the browser and in the asset validator.
 */

/** Deterministic noise source in [-1, 1). */
export function noise(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 2147483648 - 1;
  };
}

/** One-pole low-pass state (cutoff in Hz, may change per sample). */
export function lowpass(rate: number) {
  let y = 0;
  return (x: number, hz: number) => {
    const a = 1 - Math.exp((-2 * Math.PI * hz) / rate);
    y += a * (x - y);
    return y;
  };
}

export function highpass(rate: number) {
  const lp = lowpass(rate);
  return (x: number, hz: number) => x - lp(x, hz);
}

/**
 * Resonant band-pass (biquad, 0 dB at the centre): centre and Q may change per sample, the
 * coefficients are refreshed every 16 samples.
 */
export function bandpass(rate: number) {
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  let b0 = 0;
  let a1 = 0;
  let a2 = 0;
  let n = 0;
  return (x: number, hz: number, q: number) => {
    if (n++ % 16 === 0) {
      const w = (2 * Math.PI * Math.min(hz, rate * 0.45)) / rate;
      const alpha = Math.sin(w) / (2 * q);
      const a0 = 1 + alpha;
      b0 = alpha / a0;
      a1 = (-2 * Math.cos(w)) / a0;
      a2 = (1 - alpha) / a0;
    }
    const y = b0 * x - b0 * x2 - a1 * y1 - a2 * y2;
    x2 = x1;
    x1 = x;
    y2 = y1;
    y1 = y;
    return y;
  };
}

/** Attack-then-exponential-decay envelope. */
export const env = (t: number, attack: number, decay: number) =>
  t < attack ? t / attack : Math.exp(-(t - attack) / decay);

/** A smooth 0→1→0 window over [start, start + len] with soft edges (for syllables). */
export function window(t: number, start: number, len: number, edge = 0.012): number {
  const u = t - start;
  if (u <= 0 || u >= len) return 0;
  const e = Math.min(edge, len / 2);
  return Math.min(1, u / e, (len - u) / e);
}

/** Render `seconds` of samples, fade the tail and keep the peak at most 0.95. */
export function make(
  rate: number,
  seconds: number,
  fn: (t: number, i: number) => number,
): Float32Array {
  const n = Math.ceil(rate * seconds);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = fn(i / rate, i);
  // Fade the last 5 ms to avoid a click.
  const fade = Math.min(n, Math.ceil(rate * 0.005));
  for (let i = 0; i < fade; i++) out[n - 1 - i]! *= i / fade;
  // Master: peak at most 0.95 (gains in the defs set loudness, not the recipe).
  let peak = 0;
  for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(out[i]!));
  if (peak > 0.95) for (let i = 0; i < n; i++) out[i]! *= 0.95 / peak;
  return out;
}

/** Sine sweep: frequency from f0 to f1 exponentially over `dur`. */
export function sweep(rate: number) {
  let phase = 0;
  return (t: number, f0: number, f1: number, dur: number) => {
    const f = f0 * Math.pow(f1 / f0, Math.min(1, t / dur));
    phase += (2 * Math.PI * f) / rate;
    return Math.sin(phase);
  };
}

/** A sine whose frequency is set per sample. */
export function osc(rate: number) {
  let phase = 0;
  return (hz: number) => {
    phase += (2 * Math.PI * hz) / rate;
    return Math.sin(phase);
  };
}

/** A short musical blip (UI): sine plus a soft octave, quick decay. */
export function blip(rate: number, notes: readonly [number, number][], decay = 0.08): Float32Array {
  const end = Math.max(...notes.map(([, at]) => at)) + decay * 6;
  return make(rate, end, (t) => {
    let s = 0;
    for (const [f, at] of notes) {
      if (t < at) continue;
      const u = t - at;
      const e = env(u, 0.004, decay);
      s += (Math.sin(2 * Math.PI * f * u) + 0.3 * Math.sin(4 * Math.PI * f * u)) * e;
    }
    return s * 0.45;
  });
}

/**
 * Plucked strings (Karplus-Strong): a banjo-ish twang per note. `notes` are [Hz, start s];
 * `bright` (0..1) keeps more of the pick's top end.
 */
export function pluck(
  rate: number,
  notes: readonly [number, number][],
  seconds: number,
  bright = 0.6,
  seed = 7,
): Float32Array {
  const out = new Float32Array(Math.ceil(rate * seconds));
  const nz = noise(seed);
  for (const [hz, at] of notes) {
    const period = Math.max(2, Math.round(rate / hz));
    const line = new Float32Array(period);
    for (let i = 0; i < period; i++) line[i] = nz();
    const start = Math.floor(at * rate);
    let k = 0;
    let prev = 0;
    for (let i = start; i < out.length; i++) {
      const cur = line[k]!;
      const next = line[(k + 1) % period]!;
      // Averaging damps the string; `bright` blends some of the undamped sample back in.
      const v = (0.5 * (cur + next) * (1 - bright * 0.5) + cur * bright * 0.5) * 0.996;
      line[k] = v;
      out[i]! += cur * 0.5 + prev * 0.1;
      prev = cur;
      k = (k + 1) % period;
    }
  }
  return out;
}

/** One formant: centre Hz, Q and level. */
export type Formant = readonly [number, number, number];

/**
 * A voiced call (the animals): a buzzy glottal pulse at pitch `f0(t)` with optional jitter
 * (`rough`) and breath, shaped by band-pass formants that may move over time. Returns a
 * per-sample function of time; multiply by an envelope or syllable windows.
 */
export function voice(
  rate: number,
  opts: {
    f0: (t: number) => number;
    formants: (t: number) => readonly Formant[];
    rough?: number;
    breath?: number;
    seed?: number;
  },
) {
  const nz = noise(opts.seed ?? 99);
  const bands = [bandpass(rate), bandpass(rate), bandpass(rate), bandpass(rate)];
  const tilt = lowpass(rate);
  let phase = 0;
  let jitter = 0;
  return (t: number) => {
    jitter += ((opts.rough ?? 0) * nz() - jitter) * 0.02;
    const f = opts.f0(t) * (1 + jitter);
    phase = (phase + f / rate) % 1;
    // A sawtooth tilted down a little: a throat, not a synth.
    const src = tilt(1 - 2 * phase, 5000) + (opts.breath ?? 0) * nz();
    let s = 0;
    const fs = opts.formants(t);
    for (let i = 0; i < fs.length && i < bands.length; i++) {
      const [hz, q, level] = fs[i]!;
      s += bands[i]!(src, hz, q) * level;
    }
    return s;
  };
}

/** Linear interpolation through [t, value] breakpoints (clamped at the ends). */
export function curve(points: readonly [number, number][]): (t: number) => number {
  return (t) => {
    if (t <= points[0]![0]) return points[0]![1];
    for (let i = 1; i < points.length; i++) {
      const [t1, v1] = points[i]!;
      if (t <= t1) {
        const [t0, v0] = points[i - 1]!;
        return v0 + ((v1 - v0) * (t - t0)) / (t1 - t0);
      }
    }
    return points[points.length - 1]![1];
  };
}
