/**
 * Music (Sprint 9), synthesised so it ships no files: a bright looping menu theme and a short
 * match-start sting. Original material in a major key with a light, bouncy pulse to suit the
 * cartoon look; the volume is Settings → Music.
 */
const BPM = 104;
const BEAT = 60 / BPM;
/** I–vi–IV–V in D major, two bars each (MIDI roots). */
const PROGRESSION = [50, 47, 43, 45];
const ARP = [0, 7, 12, 16, 12, 7, 4, 7];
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

  private note(freq: number, at: number, len: number, type: OscillatorType, level: number): void {
    const ctx = this.ctx()!;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.value = freq;
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(level, at + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0008, at + len);
    o.connect(g).connect(this.gain!);
    o.start(at);
    o.stop(at + len + 0.05);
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
      while (this.nextAt < c.currentTime + 0.3) {
        const bar = Math.floor(this.step / 16) % PROGRESSION.length;
        const root = PROGRESSION[bar]!;
        const s = this.step % 16;
        // Eighth-note arpeggio, a bass on the beat, a soft pad every bar.
        this.note(midi(root + 12 + ARP[s % 8]!), this.nextAt, BEAT * 0.45, 'triangle', 0.16);
        if (s % 4 === 0) this.note(midi(root - 12), this.nextAt, BEAT * 0.9, 'sine', 0.32);
        if (s === 0)
          for (const iv of [0, 4, 7])
            this.note(
              midi(root + iv + (bar === 1 ? -1 : 0) + 12),
              this.nextAt,
              BEAT * 7.5,
              'sine',
              0.05,
            );
        this.nextAt += BEAT / 2;
        this.step++;
      }
      this.timer = window.setTimeout(tick, 100);
    };
    tick();
  }

  /** Fade the loop out. */
  stop(): void {
    const ctx = this.ctx();
    if (!this.playing) return;
    this.playing = false;
    clearTimeout(this.timer);
    if (ctx && this.gain) this.gain.gain.setTargetAtTime(0, ctx.currentTime, 0.4);
  }

  /** A rising fanfare when the match goes live. */
  sting(): void {
    const ctx = this.ctx();
    const g = this.bus();
    if (!ctx || !g) return;
    this.stop();
    const t0 = ctx.currentTime + 0.05;
    g.gain.cancelScheduledValues(t0);
    g.gain.setValueAtTime(this.volume * 0.4, t0);
    [62, 66, 69, 74].forEach((n, i) => this.note(midi(n), t0 + i * 0.11, 0.35, 'square', 0.08));
    for (const n of [62, 66, 69, 74, 78]) this.note(midi(n), t0 + 0.5, 1.6, 'triangle', 0.12);
    this.note(midi(38), t0 + 0.5, 1.4, 'sine', 0.35);
    g.gain.setTargetAtTime(0, t0 + 2.2, 0.3);
  }
}
