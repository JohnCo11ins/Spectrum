import type { Camera, Vector3 } from 'three';
import { SOUNDS, SOUND_INDEX, type SoundBus, type SoundDef } from './sounds.js';

const MAX_VOICES = 24;
/** Spatial sounds beyond this distance are not started (they'd be inaudible). */
const MAX_DISTANCE = 450;

export interface AudioSettings {
  master: number;
  sfx: number;
  ui: number;
  ambience: number;
}

interface Voice {
  src: AudioBufferSourceNode;
  priority: number;
  ends: number;
}

/**
 * Audio engine (audio v1): renders the sound recipes into buffers once,
 * plays them on buses (sfx, ui, ambience → master) with 3D panning for world
 * sounds, a voice cap with priorities (an explosion beats a footstep), and a
 * listener that follows the camera. Starts on the first user gesture, as
 * browsers require.
 */
export class AudioEngine {
  ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private buses = new Map<SoundBus, GainNode>();
  private buffers = new Map<string, AudioBuffer>();
  private voices: Voice[] = [];
  private readonly listenerPos = { x: 0, y: 0, z: 0 };
  settings: AudioSettings = { master: 0.8, sfx: 1, ui: 0.8, ambience: 0.7 };
  /** Plays per sound id, for tests and the debug overlay. */
  readonly played = new Map<string, number>();

  /** Create the context and build every buffer (call from a click or key). */
  start(): AudioContext | null {
    if (this.ctx) {
      void this.ctx.resume();
      return this.ctx;
    }
    const AC =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    const ctx = new AC();
    this.ctx = ctx;
    this.master = ctx.createGain();
    // A gentle limiter so stacked explosions never clip.
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -10;
    comp.ratio.value = 6;
    comp.attack.value = 0.003;
    comp.release.value = 0.2;
    this.master.connect(comp).connect(ctx.destination);
    for (const bus of ['sfx', 'ui', 'ambience'] as const) {
      const g = ctx.createGain();
      g.connect(this.master);
      this.buses.set(bus, g);
    }
    this.applySettings();
    for (const def of SOUNDS) {
      const data = def.render(ctx.sampleRate);
      const buf = ctx.createBuffer(1, data.length, ctx.sampleRate);
      buf.getChannelData(0).set(data);
      this.buffers.set(def.id, buf);
    }
    return ctx;
  }

  /** A bus (other audio, e.g. wind on ambience, joins here). */
  bus(name: SoundBus): GainNode | null {
    return this.buses.get(name) ?? null;
  }

  /** The master output. */
  get output(): GainNode | null {
    return this.master;
  }

  applySettings(): void {
    if (!this.ctx || !this.master) return;
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(this.settings.master, t, 0.02);
    for (const [bus, g] of this.buses) g.gain.setTargetAtTime(this.settings[bus], t, 0.02);
  }

  /** Follow the camera (position and facing) once per frame. */
  updateListener(camera: Camera): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const l = ctx.listener;
    const e = camera.matrixWorld.elements;
    const [x, y, z] = [e[12]!, e[13]!, e[14]!];
    this.listenerPos.x = x;
    this.listenerPos.y = y;
    this.listenerPos.z = z;
    // Forward is -Z of the camera, up is +Y.
    const fx = -e[8]!;
    const fy = -e[9]!;
    const fz = -e[10]!;
    if (l.positionX) {
      const t = ctx.currentTime;
      l.positionX.setValueAtTime(x, t);
      l.positionY.setValueAtTime(y, t);
      l.positionZ.setValueAtTime(z, t);
      l.forwardX.setValueAtTime(fx, t);
      l.forwardY.setValueAtTime(fy, t);
      l.forwardZ.setValueAtTime(fz, t);
      l.upX.setValueAtTime(e[4]!, t);
      l.upY.setValueAtTime(e[5]!, t);
      l.upZ.setValueAtTime(e[6]!, t);
    } else {
      l.setPosition(x, y, z);
      l.setOrientation(fx, fy, fz, e[4]!, e[5]!, e[6]!);
    }
  }

  /**
   * Play a sound: 2D (no position) or at a world position. `rate` detunes
   * (1 = as rendered), `gain` scales. Returns false when culled.
   */
  play(id: string, at?: Vector3 | null, opts: { rate?: number; gain?: number } = {}): boolean {
    const ctx = this.ctx;
    const def = SOUND_INDEX.get(id);
    const buf = this.buffers.get(id);
    if (!ctx || !def || !buf) return false;
    if (def.spatial && at) {
      const d = Math.hypot(
        at.x - this.listenerPos.x,
        at.y - this.listenerPos.y,
        at.z - this.listenerPos.z,
      );
      if (d > MAX_DISTANCE) return false;
    }
    if (!this.claimVoice(def, buf.duration)) return false;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = (opts.rate ?? 1) * (1 + (Math.random() - 0.5) * 0.06);
    const g = ctx.createGain();
    g.gain.value = def.gain * (opts.gain ?? 1);
    let node: AudioNode = src.connect(g);
    if (def.spatial && at) {
      const p = ctx.createPanner();
      p.panningModel = 'HRTF';
      p.distanceModel = 'inverse';
      p.refDistance = 6;
      p.rolloffFactor = 1.1;
      p.maxDistance = MAX_DISTANCE;
      if (p.positionX) {
        p.positionX.value = at.x;
        p.positionY.value = at.y;
        p.positionZ.value = at.z;
      } else p.setPosition(at.x, at.y, at.z);
      node = node.connect(p);
    }
    node.connect(this.buses.get(def.bus)!);
    src.start();
    const v: Voice = { src, priority: def.priority, ends: ctx.currentTime + buf.duration };
    this.voices.push(v);
    src.onended = () => {
      const i = this.voices.indexOf(v);
      if (i >= 0) this.voices.splice(i, 1);
    };
    this.played.set(id, (this.played.get(id) ?? 0) + 1);
    return true;
  }

  /** Make room for a new voice: steal the lowest-priority, oldest one if it ranks below. */
  private claimVoice(def: SoundDef, _duration: number): boolean {
    if (this.voices.length < MAX_VOICES) return true;
    let worst = 0;
    for (let i = 1; i < this.voices.length; i++) {
      const a = this.voices[i]!;
      const b = this.voices[worst]!;
      if (a.priority < b.priority || (a.priority === b.priority && a.ends < b.ends)) worst = i;
    }
    const victim = this.voices[worst]!;
    if (victim.priority > def.priority) return false;
    victim.src.onended = null;
    try {
      victim.src.stop();
    } catch {
      /* already stopped */
    }
    this.voices.splice(worst, 1);
    return true;
  }

  get activeVoices(): number {
    return this.voices.length;
  }
}
