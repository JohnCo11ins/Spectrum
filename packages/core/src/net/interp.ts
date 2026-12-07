import type { NetPlayer } from './snapshot.js';

/** Remote players are drawn this far in the past so there are always two snapshots to blend. */
export const INTERP_DELAY_TICKS = 6; // 100 ms at 60 Hz
/** How far past the newest snapshot we extrapolate before freezing (ticks). */
const MAX_EXTRAPOLATE_TICKS = 12;

export interface RemoteSample {
  tick: number;
  p: NetPlayer;
}

export interface RemoteView {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** Quantised yaw of the sample before the render time. */
  yaw: number;
  yawNext: number;
  /** 0..1 between yaw and yawNext. */
  k: number;
  p: NetPlayer;
}

/**
 * Snapshot buffer for one remote player. `sample(renderTick)` blends the two
 * samples around the render time with a Hermite curve through their
 * velocities (smooth through curves and jumps), extrapolates briefly when
 * packets are late, and never blends across a respawn. Shared by the client
 * renderer and the test bots, so both see remote players the same way.
 */
function isHold(a: NetPlayer, b: NetPlayer): boolean {
  return (
    (b.vx !== 0 || b.vy !== 0 || b.vz !== 0) &&
    a.x === b.x &&
    a.y === b.y &&
    a.z === b.z &&
    a.vx === b.vx &&
    a.vy === b.vy &&
    a.vz === b.vz
  );
}

export class RemoteBuffer {
  private samples: RemoteSample[] = [];

  push(tick: number, p: NetPlayer): void {
    const last = this.samples[this.samples.length - 1];
    // Interest management holds far players: the server repeats their last row on snapshots
    // that skip them. A moving player can't be in the same place twice, so an identical moving
    // sample is a hold: skip it and interpolate across the gap instead of pausing.
    if (last && last.p.life === p.life && isHold(last.p, p)) return;
    if (last && last.p.life !== p.life) this.samples.length = 0;
    if (!last || tick > last.tick || last.p.life !== p.life) this.samples.push({ tick, p });
    if (this.samples.length > 30) this.samples.shift();
  }

  get latest(): RemoteSample | undefined {
    return this.samples[this.samples.length - 1];
  }

  sample(t: number, out: RemoteView = {} as RemoteView): RemoteView | null {
    const s = this.samples;
    if (s.length === 0) return null;
    let a = s[0]!;
    let b = a;
    for (let i = s.length - 1; i >= 0; i--) {
      if (s[i]!.tick <= t) {
        a = s[i]!;
        b = s[i + 1] ?? a;
        break;
      }
    }
    const pa = a.p;
    out.p = pa;
    out.yaw = pa.yaw;
    out.yawNext = b.p.yaw;
    if (b !== a) {
      const k = (t - a.tick) / (b.tick - a.tick);
      const span = (b.tick - a.tick) / 60;
      const pb = b.p;
      const k2 = k * k;
      const k3 = k2 * k;
      const h00 = 2 * k3 - 3 * k2 + 1;
      const h10 = k3 - 2 * k2 + k;
      const h01 = -2 * k3 + 3 * k2;
      const h11 = k3 - k2;
      out.x = h00 * pa.x + h10 * span * pa.vx + h01 * pb.x + h11 * span * pb.vx;
      out.y = h00 * pa.y + h10 * span * pa.vy + h01 * pb.y + h11 * span * pb.vy;
      out.z = h00 * pa.z + h10 * span * pa.vz + h01 * pb.z + h11 * span * pb.vz;
      out.vx = pa.vx + (pb.vx - pa.vx) * k;
      out.vy = pa.vy + (pb.vy - pa.vy) * k;
      out.vz = pa.vz + (pb.vz - pa.vz) * k;
      out.k = k;
    } else {
      const ahead = Math.min(Math.max(t - a.tick, 0), MAX_EXTRAPOLATE_TICKS) / 60;
      out.x = pa.x + pa.vx * ahead;
      out.y = pa.y + pa.vy * ahead;
      out.z = pa.z + pa.vz * ahead;
      out.vx = pa.vx;
      out.vy = pa.vy;
      out.vz = pa.vz;
      out.k = 0;
    }
    return out;
  }
}

/**
 * Estimates the server's current tick from snapshot arrivals: tracks the
 * smallest observed delay (newest packets) and drifts slowly otherwise.
 */
export class ServerClock {
  private offset: number | null = null;

  constructor(private readonly tickRate: number) {}

  observe(tick: number, nowMs: number): void {
    const o = tick - (nowMs / 1000) * this.tickRate;
    if (this.offset === null || o > this.offset) this.offset = o;
    else this.offset += (o - this.offset) * 0.02;
  }

  get ready(): boolean {
    return this.offset !== null;
  }

  /** Estimated server tick now (arrival time of the newest snapshot). */
  now(nowMs: number): number {
    return (nowMs / 1000) * this.tickRate + (this.offset ?? 0);
  }

  /** The tick remote players are drawn at. */
  renderTick(nowMs: number): number {
    return this.now(nowMs) - INTERP_DELAY_TICKS;
  }
}
