import { PerspectiveCamera, Vector3 } from 'three';
import type { Heightfield } from '@spectrum/core';

/**
 * Free-fly spectator camera for exploring the grey-box map in Sprint 1.
 * Replaced by the player controller in Sprint 2.
 */
export class Spectator {
  yaw = 0;
  pitch = -0.15;
  speed = 40;
  sensitivity = 0.0022;
  invertY = false;
  private keys = new Set<string>();
  private vel = new Vector3();

  constructor(
    readonly camera: PerspectiveCamera,
    public terrain: Heightfield,
    private readonly canvas: HTMLCanvasElement,
  ) {
    addEventListener('keydown', (e) => this.keys.add(e.code));
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());
    addEventListener('mousemove', (e) => {
      if (document.pointerLockElement !== this.canvas) return;
      this.yaw -= e.movementX * this.sensitivity;
      this.pitch = Math.max(
        -1.55,
        Math.min(1.55, this.pitch - e.movementY * this.sensitivity * (this.invertY ? -1 : 1)),
      );
    });
    addEventListener('wheel', (e) => {
      this.speed = Math.max(5, Math.min(400, this.speed * (e.deltaY > 0 ? 0.85 : 1.18)));
    });
  }

  get locked(): boolean {
    return document.pointerLockElement === this.canvas;
  }

  update(dt: number): void {
    const forward = new Vector3(
      -Math.sin(this.yaw) * Math.cos(this.pitch),
      Math.sin(this.pitch),
      -Math.cos(this.yaw) * Math.cos(this.pitch),
    );
    const right = new Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    const wish = new Vector3();
    if (this.locked) {
      if (this.keys.has('KeyW')) wish.add(forward);
      if (this.keys.has('KeyS')) wish.sub(forward);
      if (this.keys.has('KeyD')) wish.add(right);
      if (this.keys.has('KeyA')) wish.sub(right);
      if (this.keys.has('Space')) wish.y += 1;
      if (this.keys.has('KeyC') || this.keys.has('ControlLeft')) wish.y -= 1;
    }
    if (wish.lengthSq() > 0) wish.normalize();
    const boost = this.keys.has('ShiftLeft') ? 3 : 1;
    const target = wish.multiplyScalar(this.speed * boost);
    // Smooth acceleration feels silky without lag.
    this.vel.lerp(target, 1 - Math.exp(-dt * 8));
    const p = this.camera.position.addScaledVector(this.vel, dt);
    const half = this.terrain.half - 2;
    p.x = Math.max(-half, Math.min(half, p.x));
    p.z = Math.max(-half, Math.min(half, p.z));
    const ground = this.terrain.sample(p.x, p.z) + 1.7;
    if (p.y < ground) p.y = ground;
    this.camera.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
  }
}
