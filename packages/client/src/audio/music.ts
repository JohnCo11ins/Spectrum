/**
 * Music, synthesised so it ships no files. Cluckstorm: a looping barnyard hoedown for the
 * menus (boom-chick bass and chords, a banjo-style roll, a fiddle tune) and a short banjo
 * fanfare when the match goes live. Original material in G major; the volume is
 * Settings → Music.
 */
const BPM = 132;
const BEAT = 60 / BPM;
/** I–IV–I–V in G, two bars each (MIDI roots). */
const PROGRESSION = [43, 48, 43, 50];
/** Banjo roll over each chord, in eighths: root, fifth, octave, tenth… */
const ROLL = [12, 19, 24, 28, 24, 19, 16, 19];
/** Major-triad offsets for the "chick" chords. */
const TRIAD = [0, 4, 7];
/**
 * The fiddle tune: one entry per eighth over the 8-bar loop (64 eighths), MIDI note or 0 for a
 * rest; a note followed by -1 is held for that eighth too.
 */
// prettier-ignore
const TUNE = [
  // G
  67, 69, 71, -1, 74, -1, 71, 69,   67, -1, 71, 74, 76, -1, 74, -1,
  // C
  76, 79, 76, 74, 72, -1, 76, -1,   72, 74, 76, -1, 74, 72, 71, 69,
  // G
  67, 69, 71, -1, 74, -1, 79, -1,   78, 79, 76, 74, 71, -1, 67, -1,
  // D
  69, -1, 71, 72, 74, -1, 72, 71,   69, 66, 69, 72, 71, -1, 69, -1,
];
const midi = (n: number) => 440 * Math.pow(2, (n - 69) / 12);

export class Music {
  private gain: GainNode | null = null;
  private timer = 0;
  private nextAt = 0;
  private step = 0;
  private playing = false;
  volume = 0.5;

  constructor(
    private readonly ctx: () => AudioContext | null,
    private readonly out: () => AudioNode | null,
  ) {}

  private bus(): GainNode | null {
    const ctx = this.ctx();
    const out = this.out();
    if (!ctx || !out) return null;
    if (!this.gain) {
      this.gain = ctx.createGain();
      this.gain.gain.value = 0;
      this.gain.connect(out);
    }
    return this.gain;
  }

  setVolume(v: number): void {
    this.volume = v;
    const ctx = this.ctx();
    if (this.gain && ctx && this.playing)
      this.gain.gain.setTargetAtTime(v * 0.35, ctx.currentTime, 0.1);
  }

  /** A plain enveloped note (bass, banjo, chords). */
  private note(freq: number, at: number, len: number, type: OscillatorType, level: number): void {
    const ctx = this.ctx()!;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.value = freq;
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(level, at + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0008, at + len);
    o.connect(g).connect(this.gain!);
    o.start(at);
    o.stop(at + len + 0.05);
  }

  /** A fiddle note: a bowed saw through a low-pass, with a slight scoop up and vibrato. */
  private fiddle(freq: number, at: number, len: number, level: number): void {
    const ctx = this.ctx()!;
    const o = ctx.createOscillator();
    const lfo = ctx.createOscillator();
    const depth = ctx.createGain();
    const f = ctx.createBiquadFilter();
    const g = ctx.createGain();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(freq * 0.97, at);
    o.frequency.linearRampToValueAtTime(freq, at + 0.04);
    lfo.frequency.value = 5.5;
    depth.gain.value = freq * 0.006;
    lfo.connect(depth).connect(o.frequency);
    f.type = 'lowpass';
    f.frequency.value = 2400;
    f.Q.value = 2;
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(level, at + 0.03);
    g.gain.setValueAtTime(level, at + len * 0.75);
    g.gain.linearRampToValueAtTime(0.0001, at + len);
    o.connect(f).connect(g).connect(this.gain!);
    o.start(at);
    lfo.start(at);
    o.stop(at + len + 0.05);
    lfo.stop(at + len + 0.05);
  }

  /** Start the menu loop (fades in); scheduling runs ahead on a timer. */
  startMenu(): void {
    const ctx = this.ctx();
    const g = this.bus();
    if (!ctx || !g || this.playing) return;
    this.playing = true;
    g.gain.cancelScheduledValues(ctx.currentTime);
    g.gain.setTargetAtTime(this.volume * 0.35, ctx.currentTime, 0.8);
    this.nextAt = ctx.currentTime + 0.1;
    const tick = () => {
      const c = this.ctx();
      if (!c || !this.playing) return;
      while (this.nextAt < c.currentTime + 0.3) this.eighth(this.nextAt);
      this.timer = window.setTimeout(tick, 100);
    };
    tick();
  }

  /** Schedule one eighth note of the loop at `at`. */
  private eighth(at: number): void {
    const loop = this.step % 64;
    const bar = Math.floor(loop / 16) % PROGRESSION.length;
    const root = PROGRESSION[bar]!;
    const s = loop % 8;
    // Banjo roll: short, bright plucks.
    this.note(midi(root + ROLL[s]!), at, BEAT * 0.4, 'triangle', 0.13);
    this.note(midi(root + ROLL[s]! + 12), at, BEAT * 0.12, 'square', 0.018);
    // Boom (bass on 1 and 3: root then fifth) and chick (a staccato chord on 2 and 4).
    if (s === 0) this.note(midi(root - 12), at, BEAT * 0.8, 'sine', 0.34);
    if (s === 4) this.note(midi(root - 5), at, BEAT * 0.8, 'sine', 0.3);
    if (s === 2 || s === 6)
      for (const iv of TRIAD) this.note(midi(root + iv + 12), at, BEAT * 0.18, 'square', 0.02);
    // The fiddle tune: every other time round, so the loop breathes.
    const n = TUNE[loop]!;
    if (Math.floor(this.step / 64) % 2 === 1 && n > 0) {
      let len = 1;
      while (TUNE[(loop + len) % 64] === -1) len++;
      this.fiddle(midi(n), at, (BEAT / 2) * len, 0.07);
    }
    this.nextAt += BEAT / 2;
    this.step++;
  }

  /** Fade the loop out. */
  stop(): void {
    const ctx = this.ctx();
    if (!this.playing) return;
    this.playing = false;
    clearTimeout(this.timer);
    if (ctx && this.gain) this.gain.gain.setTargetAtTime(0, ctx.currentTime, 0.4);
  }

  /** A banjo run up to a big G chord when the match goes live. */
  sting(): void {
    const ctx = this.ctx();
    const g = this.bus();
    if (!ctx || !g) return;
    this.stop();
    const t0 = ctx.currentTime + 0.05;
    g.gain.cancelScheduledValues(t0);
    g.gain.setValueAtTime(this.volume * 0.4, t0);
    [55, 59, 62, 67, 71, 74].forEach((n, i) =>
      this.note(midi(n), t0 + i * 0.07, 0.3, 'triangle', 0.14),
    );
    for (const n of [55, 59, 62, 67, 71]) this.note(midi(n), t0 + 0.45, 1.4, 'triangle', 0.1);
    this.fiddle(midi(79), t0 + 0.45, 1.2, 0.08);
    this.note(midi(31), t0 + 0.45, 1.2, 'sine', 0.35);
    g.gain.setTargetAtTime(0, t0 + 2.1, 0.3);
  }
}
