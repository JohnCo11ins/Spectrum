/**
 * Procedural wind and jet audio with Web Audio: looping noise through filters
 * whose gain and pitch follow speed (wind) and jet thrust (hiss). No assets.
 * Browsers only allow audio after a user gesture, so `start()` is called from
 * the click that captures the mouse.
 */
export class WindAudio {
  private ctx: AudioContext | null = null;
  private windGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private jetGain: GainNode | null = null;
  private landGain: GainNode | null = null;
  volume = 0.6;

  start(): void {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }
    const AC =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;
    const noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = noise.getChannelData(0);
    let b = 0;
    let seed = 22222;
    for (let i = 0; i < d.length; i++) {
      seed = (seed * 16807) % 2147483647;
      const white = seed / 1073741823.5 - 1;
      b = 0.97 * b + 0.03 * white; // pinkish
      d[i] = b * 4;
    }
    const src = (): AudioBufferSourceNode => {
      const s = ctx.createBufferSource();
      s.buffer = noise;
      s.loop = true;
      s.start();
      return s;
    };
    const master = ctx.createGain();
    master.gain.value = this.volume;
    master.connect(ctx.destination);

    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass';
    this.windFilter.Q.value = 0.8;
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0;
    src().connect(this.windFilter).connect(this.windGain).connect(master);

    const jetFilter = ctx.createBiquadFilter();
    jetFilter.type = 'highpass';
    jetFilter.frequency.value = 900;
    this.jetGain = ctx.createGain();
    this.jetGain.gain.value = 0;
    src().connect(jetFilter).connect(this.jetGain).connect(master);

    const landFilter = ctx.createBiquadFilter();
    landFilter.type = 'lowpass';
    landFilter.frequency.value = 260;
    this.landGain = ctx.createGain();
    this.landGain.gain.value = 0;
    src().connect(landFilter).connect(this.landGain).connect(master);
  }

  /** Per frame: speed in m/s, jetting flag. */
  update(speed: number, jetting: boolean): void {
    if (!this.ctx || !this.windGain || !this.windFilter || !this.jetGain) return;
    const t = this.ctx.currentTime;
    const k = Math.min(speed / 70, 1.3);
    this.windGain.gain.setTargetAtTime(0.02 + k * k * 0.5, t, 0.12);
    this.windFilter.frequency.setTargetAtTime(250 + k * 1400, t, 0.12);
    this.jetGain.gain.setTargetAtTime(jetting ? 0.22 : 0, t, 0.05);
  }

  /** A thump on landing, scaled by impact speed (m/s). */
  land(impact: number): void {
    if (!this.ctx || !this.landGain || impact < 4) return;
    const t = this.ctx.currentTime;
    const g = Math.min(impact / 25, 1) * 0.9;
    this.landGain.gain.cancelScheduledValues(t);
    this.landGain.gain.setValueAtTime(g, t);
    this.landGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
  }
}
