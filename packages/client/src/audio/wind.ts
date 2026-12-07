/**
 * Procedural wind and jet audio with Web Audio: looping noise through filters
 * whose gain and pitch follow speed (wind) and jet thrust (hiss). No assets.
 * It shares the audio engine's context and master bus (engine.ts).
 */
export class WindAudio {
  private ctx: AudioContext | null = null;
  private windGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private jetGain: GainNode | null = null;
  private landGain: GainNode | null = null;
  /** Our own vehicle's engine, and the nearest other vehicle's. */
  private engines: EngineVoice[] = [];
  volume = 0.6;

  /** Start on the engine's context, into its master bus (after a user gesture). */
  start(ctx: AudioContext | null, out: AudioNode | null): void {
    if (this.ctx || !ctx || !out) return;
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
    master.connect(out);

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

    for (let i = 0; i < 2; i++) this.engines.push(engineVoice(ctx, master));
  }

  /**
   * Vehicle engines, per frame. `own` is the vehicle we sit in (null on foot);
   * `near` the closest other vehicle and its distance. Pitch follows speed,
   * the filter opens with throttle (load) and boost adds a growl on top.
   */
  vehicles(
    own: { kind: number; speed: number; load: number; boost: boolean } | null,
    near: { kind: number; speed: number; distance: number } | null,
  ): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const [a, b] = this.engines;
    drive(a!, t, own ? { ...own, gain: 0.32 } : null);
    drive(
      b!,
      t,
      near && near.distance < 90
        ? {
            kind: near.kind,
            speed: near.speed,
            load: 0.5,
            boost: false,
            gain: 0.3 * Math.pow(1 - near.distance / 90, 2),
          }
        : null,
    );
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

interface EngineVoice {
  osc: OscillatorNode;
  sub: OscillatorNode;
  filter: BiquadFilterNode;
  gain: GainNode;
}

/** Base pitch (Hz) and pitch per m/s for each vehicle kind: buzzy bike, whiny jet, deep transport. */
const ENGINE_TONE: readonly (readonly [number, number])[] = [
  [62, 1.6],
  [90, 1.9],
  [38, 0.9],
];

function engineVoice(ctx: AudioContext, out: AudioNode): EngineVoice {
  const osc = ctx.createOscillator();
  osc.type = 'sawtooth';
  const sub = ctx.createOscillator();
  sub.type = 'square';
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.Q.value = 2;
  const gain = ctx.createGain();
  gain.gain.value = 0;
  const subGain = ctx.createGain();
  subGain.gain.value = 0.4;
  osc.connect(filter);
  sub.connect(subGain).connect(filter);
  filter.connect(gain).connect(out);
  osc.start();
  sub.start();
  return { osc, sub, filter, gain };
}

function drive(
  v: EngineVoice,
  t: number,
  s: { kind: number; speed: number; load: number; boost: boolean; gain: number } | null,
): void {
  if (!s) {
    v.gain.gain.setTargetAtTime(0, t, 0.15);
    return;
  }
  const [base, perMps] = ENGINE_TONE[s.kind] ?? ENGINE_TONE[0]!;
  const f = base + s.speed * perMps + (s.boost ? base * 0.4 : 0);
  v.osc.frequency.setTargetAtTime(f, t, 0.08);
  v.sub.frequency.setTargetAtTime(f * 0.5, t, 0.08);
  v.filter.frequency.setTargetAtTime(300 + s.load * 1400 + (s.boost ? 1200 : 0), t, 0.06);
  v.gain.gain.setTargetAtTime(s.gain * (0.6 + 0.4 * s.load), t, 0.1);
}
