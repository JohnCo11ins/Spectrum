import { ArrowHelper, Group, Vector3 } from 'three';
import { MODE_NAMES, type MoveState, type PredictionStats } from '@spectrum/core';

/**
 * Movement debug overlay (F3, flag debug.Movement.Overlay): a velocity arrow
 * and ground-normal arrow on the player, plus the raw state and prediction
 * numbers. Third person shows the arrows best.
 */
export class DebugOverlay {
  readonly root = new Group();
  private readonly vel = new ArrowHelper(
    new Vector3(0, 0, -1),
    new Vector3(),
    1,
    0xffe04d,
    0.6,
    0.35,
  );
  private readonly normal = new ArrowHelper(
    new Vector3(0, 1, 0),
    new Vector3(),
    2,
    0x47e891,
    0.4,
    0.25,
  );
  private readonly dir = new Vector3();

  constructor(private readonly el: HTMLElement) {
    this.root.add(this.vel, this.normal);
    this.setVisible(false);
  }

  setVisible(v: boolean): void {
    this.root.visible = v;
    this.el.classList.toggle('hidden', !v);
  }

  update(
    feet: Vector3,
    s: MoveState,
    pred: PredictionStats | null,
    pending: number,
    extra: string,
  ): void {
    if (!this.root.visible) return;
    const speed = Math.hypot(s.vx, s.vy, s.vz);
    const origin = this.dir.copy(feet);
    origin.y += 1;
    this.vel.position.copy(origin);
    if (speed > 0.05) {
      this.vel.visible = true;
      this.vel.setDirection(new Vector3(s.vx, s.vy, s.vz).divideScalar(speed));
      this.vel.setLength(Math.min(1 + speed * 0.15, 14), 0.6, 0.35);
    } else this.vel.visible = false;
    this.normal.position.copy(feet);
    this.normal.visible = s.grounded;
    if (s.grounded) this.normal.setDirection(new Vector3(s.nx, s.ny, s.nz));

    const slopeDeg = (Math.acos(Math.min(1, s.ny)) * 180) / Math.PI;
    const lines = [
      `mode ${MODE_NAMES[s.mode]}${s.grounded ? ' · grounded' : ` · air ${s.airTime.toFixed(2)} s`}`,
      `pos ${s.px.toFixed(2)}, ${s.py.toFixed(2)}, ${s.pz.toFixed(2)}`,
      `vel ${s.vx.toFixed(2)}, ${s.vy.toFixed(2)}, ${s.vz.toFixed(2)} · ${(speed * 3.6).toFixed(1)} km/h`,
      `horizontal ${(Math.hypot(s.vx, s.vz) * 3.6).toFixed(1)} km/h · vertical ${s.vy.toFixed(1)} m/s`,
      `energy ${s.energy.toFixed(1)}${s.grounded ? ` · slope ${slopeDeg.toFixed(1)}°` : ''}`,
    ];
    if (pred) {
      lines.push(
        `prediction: ${pred.checks} checks · ${pred.corrections} corrections · max ${pred.maxError.toFixed(3)} m · ${pending} pending`,
      );
    }
    if (extra) lines.push(extra);
    this.el.textContent = lines.join('\n');
  }
}
