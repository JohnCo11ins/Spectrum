import { Group, Vector3 } from 'three';
import { MoveMode, dequantizeYaw, type PlayerState } from '@spectrum/core';
import { Avatar } from './avatar.js';
import type { JetFx } from './jetFx.js';

/** Remote players are drawn this far in the past so there are always two snapshots to blend. */
export const INTERP_DELAY_TICKS = 6; // 100 ms at 60 Hz
/** How far past the newest snapshot we extrapolate before freezing (ticks). */
const MAX_EXTRAPOLATE_TICKS = 12;

interface Sample {
  tick: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  mode: number;
  life: number;
}

interface Remote {
  avatar: Avatar;
  samples: Sample[];
  seen: number;
}

/**
 * Remote players. Each snapshot is stored per player with its server tick;
 * every frame the avatars are placed at (estimated server time - 100 ms) by
 * blending the two samples around that time. Late packets briefly extrapolate
 * along the last velocity. Respawns snap instead of sliding across the map.
 */
export class PlayerViews {
  readonly root = new Group();
  private remotes = new Map<number, Remote>();
  /** Estimated (server tick - local seconds * tickRate), smoothed. */
  private tickOffset: number | null = null;
  private readonly tmp = new Vector3();
  private readonly nozzle = new Vector3();

  constructor(
    private readonly tickRate: number,
    private readonly fx: JetFx,
  ) {}

  apply(tick: number, players: PlayerState[], selfId: number | null): void {
    const now = performance.now();
    const offset = tick - (now / 1000) * this.tickRate;
    // Track the latest-arriving packets (smallest delay) and drift slowly otherwise.
    if (this.tickOffset === null || offset > this.tickOffset) this.tickOffset = offset;
    else this.tickOffset += (offset - this.tickOffset) * 0.02;

    for (const p of players) {
      if (p.id === selfId) continue;
      let r = this.remotes.get(p.id);
      if (!r) {
        const avatar = new Avatar(p.team, p.armor, p.name);
        this.root.add(avatar.root);
        r = { avatar, samples: [], seen: now };
        this.remotes.set(p.id, r);
      }
      const s = p.s;
      const sample: Sample = {
        tick,
        x: s[0]!,
        y: s[1]!,
        z: s[2]!,
        vx: s[3]!,
        vy: s[4]!,
        vz: s[5]!,
        yaw: dequantizeYaw(p.yaw),
        mode: s[12]!,
        life: p.life,
      };
      const last = r.samples[r.samples.length - 1];
      if (last && last.life !== p.life) r.samples.length = 0; // respawned: don't blend across
      if (!last || tick > last.tick) r.samples.push(sample);
      if (r.samples.length > 30) r.samples.shift();
      r.seen = now;
    }
    for (const [id, r] of this.remotes) {
      if (now - r.seen > 2000) {
        this.root.remove(r.avatar.root);
        r.avatar.dispose();
        this.remotes.delete(id);
      }
    }
  }

  /** Current interpolation render tick. */
  renderTick(): number {
    return (performance.now() / 1000) * this.tickRate + (this.tickOffset ?? 0) - INTERP_DELAY_TICKS;
  }

  update(dt: number): void {
    if (this.tickOffset === null) return;
    const t = this.renderTick();
    for (const r of this.remotes.values()) {
      const s = r.samples;
      if (s.length === 0) continue;
      let a = s[0]!;
      let b = a;
      for (let i = s.length - 1; i >= 0; i--) {
        if (s[i]!.tick <= t) {
          a = s[i]!;
          b = s[i + 1] ?? a;
          break;
        }
      }
      const pos = r.avatar.root.position;
      let yaw = a.yaw;
      if (b !== a) {
        const k = (t - a.tick) / (b.tick - a.tick);
        // Hermite blend using velocities: smooth through curves and jumps.
        hermite(pos, a, b, k, (b.tick - a.tick) / this.tickRate);
        let dy = b.yaw - a.yaw;
        dy = Math.atan2(Math.sin(dy), Math.cos(dy));
        yaw = a.yaw + dy * k;
      } else {
        const ahead = Math.min(Math.max(t - a.tick, 0), MAX_EXTRAPOLATE_TICKS) / this.tickRate;
        pos.set(a.x + a.vx * ahead, a.y + a.vy * ahead, a.z + a.vz * ahead);
      }
      const jetting = a.mode === MoveMode.Jetting;
      r.avatar.pose(yaw, jetting, a.mode === MoveMode.Skiing, dt);
      if (jetting) {
        this.tmp.set(a.vx, a.vy, a.vz);
        for (const n of r.avatar.nozzles) {
          n.getWorldPosition(this.nozzle);
          this.fx.emit(this.nozzle, this.tmp, 2);
        }
      }
    }
  }

  get count(): number {
    return this.remotes.size;
  }
}

function hermite(out: Vector3, a: Sample, b: Sample, k: number, span: number): void {
  const k2 = k * k;
  const k3 = k2 * k;
  const h00 = 2 * k3 - 3 * k2 + 1;
  const h10 = k3 - 2 * k2 + k;
  const h01 = -2 * k3 + 3 * k2;
  const h11 = k3 - k2;
  out.set(
    h00 * a.x + h10 * span * a.vx + h01 * b.x + h11 * span * b.vx,
    h00 * a.y + h10 * span * a.vy + h01 * b.y + h11 * span * b.vy,
    h00 * a.z + h10 * span * a.vz + h01 * b.z + h11 * span * b.vz,
  );
}
