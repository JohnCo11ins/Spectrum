import { MoveMode, speedOf, type MoveState } from '../movement/movement.js';

/**
 * The interactive tutorial (Sprint 9): six steps on Proving Grounds, each finished by doing
 * it, not by reading about it. Pure logic, fed one frame per simulation tick by the client,
 * so the conditions are tested headless. Text lives in the client's string tables under
 * `tutorial.<step>`.
 */
export const TUTORIAL_STEPS = ['walk', 'ski', 'jet', 'downslope', 'lead', 'flag'] as const;
export type TutorialStep = (typeof TUTORIAL_STEPS)[number];

/** Thresholds (m, m/s). Generous on purpose: the tutorial teaches, it doesn't test. */
export const TUTORIAL_RULES = {
  walkMetres: 15,
  skiSpeed: 20,
  jetHeight: 12,
  /** A landing counts from this speed, keeping this share of it. */
  landSpeed: 16,
  landKeep: 0.9,
  flagRadius: 3,
};

export interface TutorialFrame {
  state: MoveState;
  /** Ground height under the player. */
  ground: number;
  /** A shot we fired hit the moving target this tick. */
  targetHit: boolean;
  /** Distance to the tutorial flag (m). */
  flagDistance: number;
}

export class Tutorial {
  index = 0;
  /** 0 to 1 within the current step, for the progress bar. */
  progress = 0;
  private origin: [number, number] | null = null;
  private airSpeed = 0;
  private wasAir = false;

  get step(): TutorialStep | null {
    return TUTORIAL_STEPS[this.index] ?? null;
  }

  get done(): boolean {
    return this.index >= TUTORIAL_STEPS.length;
  }

  /** Advance on one frame. Returns the step just finished, if any. */
  update(f: TutorialFrame): TutorialStep | null {
    const step = this.step;
    if (!step) return null;
    const s = f.state;
    const r = TUTORIAL_RULES;
    const speed = speedOf(s);
    const air = !s.grounded;
    let ok = false;
    switch (step) {
      case 'walk': {
        this.origin ??= [s.px, s.pz];
        const d = Math.hypot(s.px - this.origin[0], s.pz - this.origin[1]);
        this.progress = Math.min(1, d / r.walkMetres);
        ok = d >= r.walkMetres;
        break;
      }
      case 'ski':
        this.progress = s.mode === MoveMode.Skiing ? Math.min(1, speed / r.skiSpeed) : 0;
        ok = s.mode === MoveMode.Skiing && speed >= r.skiSpeed;
        break;
      case 'jet':
        this.progress = Math.max(0, Math.min(1, (s.py - f.ground) / r.jetHeight));
        ok = s.py - f.ground >= r.jetHeight;
        break;
      case 'downslope':
        // Landing on a slope that falls away keeps your speed; landing flat or uphill bleeds it.
        if (air) this.airSpeed = speed;
        else if (this.wasAir && this.airSpeed >= r.landSpeed) {
          const kept = speed / this.airSpeed;
          this.progress = Math.max(this.progress, Math.min(1, kept / r.landKeep));
          ok = kept >= r.landKeep;
        }
        break;
      case 'lead':
        ok = f.targetHit;
        this.progress = ok ? 1 : 0;
        break;
      case 'flag':
        this.progress = Math.max(0, Math.min(1, 1 - (f.flagDistance - r.flagRadius) / 200));
        ok = f.flagDistance <= r.flagRadius;
        break;
    }
    this.wasAir = air;
    if (!ok) return null;
    this.index++;
    this.progress = 0;
    this.origin = null;
    this.wasAir = false;
    return step;
  }
}
