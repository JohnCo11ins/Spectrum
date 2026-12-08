import { Vector3 } from 'three';

/**
 * Farm ambience (Cluckstorm): on farm maps, songbirds twitter around the listener and, now and
 * then, a distant cow, pig, chicken or rooster calls from across the fields. Each call is one of
 * the ordinary sound recipes played far away at low gain, so the farm sounds alive without a
 * looping track to download.
 */
type Play = (id: string, at: Vector3, opts: { rate?: number; gain?: number }) => unknown;

const CRITTERS: readonly { id: string; gain: number; rate: [number, number] }[] = [
  { id: 'sfx_moo', gain: 1, rate: [0.85, 1.1] },
  { id: 'sfx_moo', gain: 0.9, rate: [0.9, 1.15] },
  { id: 'sfx_oink', gain: 0.9, rate: [0.9, 1.2] },
  { id: 'sfx_cluck', gain: 0.8, rate: [0.95, 1.25] },
  { id: 'sfx_rooster', gain: 0.8, rate: [0.95, 1.05] },
];

export class FarmAmbience {
  /** On only on farm maps. */
  enabled = false;
  private birdIn = 2;
  private critterIn = 6;
  private readonly at = new Vector3();
  /** Calls made, for tests and the debug overlay. */
  calls = 0;

  constructor(
    private readonly play: Play,
    private readonly random: () => number = Math.random,
  ) {}

  /** Advance by `dt` seconds around the listener at `listener`. */
  update(dt: number, listener: Vector3): void {
    if (!this.enabled) return;
    this.birdIn -= dt;
    this.critterIn -= dt;
    if (this.birdIn <= 0) {
      this.birdIn = 2.5 + this.random() * 5;
      this.call('sfx_bird_chirp', listener, 8, 22, 0.8 + this.random() * 0.4, 0.8);
    }
    if (this.critterIn <= 0) {
      this.critterIn = 12 + this.random() * 18;
      const c = CRITTERS[Math.floor(this.random() * CRITTERS.length)]!;
      const rate = c.rate[0] + this.random() * (c.rate[1] - c.rate[0]);
      this.call(c.id, listener, 35, 70, rate, c.gain);
    }
  }

  private call(id: string, l: Vector3, near: number, far: number, rate: number, gain: number) {
    const a = this.random() * Math.PI * 2;
    const d = near + this.random() * (far - near);
    this.at.set(l.x + Math.cos(a) * d, l.y + 4 + this.random() * 8, l.z + Math.sin(a) * d);
    this.play(id, this.at, { rate, gain });
    this.calls++;
  }
}
