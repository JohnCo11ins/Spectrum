import { Btn, quantizeYaw, type InputFrame } from '../movement/input.js';
import { MoveMode, type MoveState } from '../movement/movement.js';
import type { ArmorMovement } from '../movement/params.js';
import { atan2 } from '../math/dmath.js';

/**
 * Waypoint autopilot: the first step toward bots. Steers toward each waypoint,
 * skis everywhere, and jets to climb or to cross marked gaps. Deterministic
 * (uses dmath), so tests driving it are repeatable.
 */
export interface Waypoint {
  x: number;
  z: number;
  /** Advance when within this horizontal distance (m). */
  radius: number;
  /** Jet while heading to this waypoint (gaps, climbs). */
  jet?: boolean;
  /** Minimum height above ground to hold while heading here (jets to keep it). */
  minAltitude?: number;
}

export interface AutopilotOptions {
  /** Keep this much energy in reserve unless a waypoint demands jetting. */
  energyReserve?: number;
  /** Jet uphill when ground speed falls below this (m/s). */
  climbJetSpeed?: number;
}

export class Autopilot {
  index = 0;
  private seq = 0;

  constructor(
    readonly waypoints: readonly Waypoint[],
    private readonly opts: AutopilotOptions = {},
  ) {}

  get done(): boolean {
    return this.index >= this.waypoints.length;
  }

  get target(): Waypoint | undefined {
    return this.waypoints[this.index];
  }

  next(s: MoveState, p: ArmorMovement, groundHeight: (x: number, z: number) => number): InputFrame {
    let wp = this.waypoints[this.index];
    while (wp) {
      const dx = wp.x - s.px;
      const dz = wp.z - s.pz;
      if (dx * dx + dz * dz > wp.radius * wp.radius) break;
      this.index++;
      wp = this.waypoints[this.index];
    }
    const seq = (this.seq = (this.seq + 1) & 0xffff);
    if (!wp) return { seq, moveX: 0, moveY: 0, buttons: Btn.Ski, yaw: 0, pitch: 0 };

    const dx = wp.x - s.px;
    const dz = wp.z - s.pz;
    const dist = Math.sqrt(dx * dx + dz * dz);
    const hspeed = Math.sqrt(s.vx * s.vx + s.vz * s.vz);
    const ground = groundHeight(s.px, s.pz);
    const ahead = groundHeight(s.px + (dx / dist) * 25, s.pz + (dz / dist) * 25);
    const reserve = this.opts.energyReserve ?? p.energyMax * 0.25;
    const climbSpeed = this.opts.climbJetSpeed ?? 12;

    // Pursuit steering: aim the push at the difference between the velocity we
    // want (toward the waypoint at current speed) and the velocity we have, so
    // most of the push goes sideways when we need to turn.
    let aimX = dx / dist;
    let aimZ = dz / dist;
    let turning = false;
    if (hspeed > 8) {
      const cosErr = (s.vx * aimX + s.vz * aimZ) / hspeed;
      if (cosErr < 0.996) {
        // > ~5 degrees off
        turning = cosErr < 0.985; // > ~10 degrees off: worth jetting
        const sx = aimX * hspeed - s.vx;
        const sz = aimZ * hspeed - s.vz;
        const sl = Math.sqrt(sx * sx + sz * sz);
        if (sl > 1e-6) {
          aimX = sx / sl;
          aimZ = sz / sl;
        }
      }
    }
    // forward = (-sin yaw, -cos yaw)  =>  yaw = atan2(-x, -z)
    const yaw = atan2(-aimX, -aimZ);

    let jet = false;
    if (wp.jet && s.energy > 1) jet = true;
    if (wp.minAltitude !== undefined && s.py - ground < wp.minAltitude && s.energy > 1) jet = true;
    // Uphill ahead and slow: jet to climb.
    if (ahead > ground + 2 && hspeed < climbSpeed && s.energy > reserve) jet = true;
    // Turning hard at speed: directional jet thrust is the strongest steering we have.
    if (turning && s.energy > reserve) jet = true;
    // Stuck nearly still: jet out.
    if (s.mode !== MoveMode.Airborne && hspeed < 3 && s.energy > 5) jet = true;

    let buttons = Btn.Ski;
    if (jet) buttons |= Btn.Jet;
    return { seq, moveX: 0, moveY: 127, buttons, yaw: quantizeYaw(yaw), pitch: 0 };
  }
}
