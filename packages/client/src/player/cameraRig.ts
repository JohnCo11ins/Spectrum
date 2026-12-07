import { MathUtils, PerspectiveCamera, Vector3 } from 'three';
import type { Heightfield } from '@spectrum/core';

export type ViewMode = 'first' | 'third';

/** Camera feel numbers. Kept together so the tuning pass in Sprint 6 has one place to look. */
export const CameraFeel = {
  baseFov: 80,
  /** Extra FOV at fullSpeedKmh, for a sense of speed. */
  speedFov: 22,
  fullSpeedKmh: 250,
  /** Max roll (radians) from turning and strafing at speed. */
  maxRoll: 0.07,
  thirdDistance: 6.5,
  thirdHeight: 1.6,
  /** Landing dip strength per m/s of impact. */
  landingKick: 0.012,
};

/**
 * First/third-person camera on the local player. Adds speed-based FOV, a
 * gentle roll into turns, and a short dip on hard landings, all smoothed so
 * nothing snaps.
 */
export class CameraRig {
  mode: ViewMode = 'first';
  /** Base FOV in degrees (Settings); speed adds CameraFeel.speedFov on top. */
  baseFov = CameraFeel.baseFov;
  /** Accessibility: no speed FOV, landing dip or roll. */
  reducedMotion = false;
  private fov = CameraFeel.baseFov;
  private roll = 0;
  private dip = 0;
  private dipVel = 0;
  private lastYaw = 0;
  private readonly tmp = new Vector3();

  constructor(
    readonly camera: PerspectiveCamera,
    public terrain: Heightfield,
  ) {}

  toggle(): void {
    this.mode = this.mode === 'first' ? 'third' : 'first';
  }

  /**
   * Chase camera while seated in a vehicle: behind and above the vehicle
   * along the view direction (which is also where the driver steers), so the
   * camera leads and the vehicle swings into line under it. `distance` and
   * `height` come from the vehicle's size. Speed widens the FOV as on foot.
   */
  updateVehicle(
    dt: number,
    centre: Vector3,
    vel: Vector3,
    yaw: number,
    pitch: number,
    distance: number,
    height: number,
  ): void {
    this.speedFov(dt, vel, 0.6);
    this.roll = MathUtils.damp(this.roll, 0, 6, dt);
    this.lastYaw = yaw;
    const cam = this.camera;
    const back = this.tmp.set(
      Math.sin(yaw) * Math.cos(pitch),
      -Math.sin(pitch),
      Math.cos(yaw) * Math.cos(pitch),
    );
    cam.position.copy(centre).addScaledVector(back, distance);
    cam.position.y += height;
    const ground = this.terrain.sample(cam.position.x, cam.position.z) + 0.8;
    if (cam.position.y < ground) cam.position.y = ground;
    // Look slightly down at the vehicle, along the aim.
    cam.rotation.set(pitch - Math.atan2(height * 0.5, distance), yaw, 0, 'YXZ');
  }

  private speedFov(dt: number, vel: Vector3, scale = 1): void {
    const speedKmh = vel.length() * 3.6;
    const t = this.reducedMotion ? 0 : MathUtils.clamp(speedKmh / CameraFeel.fullSpeedKmh, 0, 1.2);
    const targetFov = this.baseFov + CameraFeel.speedFov * scale * t * t * (3 - 2 * Math.min(t, 1));
    this.fov = MathUtils.damp(this.fov, targetFov, 4, dt);
    if (Math.abs(this.camera.fov - this.fov) > 0.01) {
      this.camera.fov = this.fov;
      this.camera.updateProjectionMatrix();
    }
  }

  /** Call when the player lands hard (impact speed in m/s). */
  kick(impact: number): void {
    if (this.reducedMotion) return;
    this.dipVel -= Math.min(impact, 40) * CameraFeel.landingKick * 10;
  }

  update(
    dt: number,
    feet: Vector3,
    vel: Vector3,
    eyeHeight: number,
    yaw: number,
    pitch: number,
    strafe: number,
  ): void {
    const speedKmh = vel.length() * 3.6;
    this.speedFov(dt, vel);

    // Roll into turns (yaw rate) and strafes, scaled by speed.
    let dyaw = yaw - this.lastYaw;
    dyaw = Math.atan2(Math.sin(dyaw), Math.cos(dyaw));
    this.lastYaw = yaw;
    const yawRate = dt > 0 ? dyaw / dt : 0;
    const speedK = MathUtils.clamp(speedKmh / 120, 0, 1);
    const targetRoll = MathUtils.clamp(
      (yawRate * 0.02 - strafe * 0.5) * CameraFeel.maxRoll * speedK,
      -CameraFeel.maxRoll,
      CameraFeel.maxRoll,
    );
    this.roll = MathUtils.damp(this.roll, this.reducedMotion ? 0 : targetRoll, 6, dt);

    // Landing dip: a critically damped spring back to zero.
    // Semi-implicit Euler in small fixed substeps stays stable at any frame rate.
    const k = 120;
    const c = 2 * Math.sqrt(k);
    for (let left = dt; left > 0; left -= 1 / 240) {
      const h = Math.min(left, 1 / 240);
      this.dipVel += (-k * this.dip - c * this.dipVel) * h;
      this.dip += this.dipVel * h;
    }
    this.dip = MathUtils.clamp(this.dip, -0.6, 0.3);

    const cam = this.camera;
    const eye = this.tmp.copy(feet);
    eye.y += eyeHeight + this.dip;
    if (this.mode === 'first') {
      cam.position.copy(eye);
    } else {
      const back = new Vector3(
        Math.sin(yaw) * Math.cos(pitch),
        -Math.sin(pitch),
        Math.cos(yaw) * Math.cos(pitch),
      );
      cam.position.copy(eye).addScaledVector(back, CameraFeel.thirdDistance);
      cam.position.y += CameraFeel.thirdHeight;
      const ground = this.terrain.sample(cam.position.x, cam.position.z) + 0.6;
      if (cam.position.y < ground) cam.position.y = ground;
    }
    cam.rotation.set(pitch, yaw, this.roll, 'YXZ');
  }
}
