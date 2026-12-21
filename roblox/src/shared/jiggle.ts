/**
 * Jiggle bones: the chicken's comb, the pig's and cow's ears and the cow's bell swing on springs
 * when the head moves, then settle back to their sculpted pose.
 *
 * Each soft part has its own bone (added in Blender, a child of Head) with the part's vertices
 * weighted to it. Every frame we measure how fast the bone's root is accelerating; the part
 * swings the opposite way, like a real ear flopping back when you start running.
 */

interface Soft {
  /** Root-to-tip direction in mesh space (X is the animal's right, Y up, Z back). */
  dir: Vector3;
  /** Spring stiffness: higher snaps back faster. */
  k: number;
  /** Damping: lower wobbles longer. */
  c: number;
  /** How far the part swings for a given acceleration. */
  gain: number;
  /** Most it can bend, in radians. */
  max: number;
}

import type { AnimalId } from './animals';

const SOFT: Record<string, Soft> = {
  Comb: { dir: new Vector3(0, 1, 0.2).Unit, k: 150, c: 7, gain: 0.8, max: 0.35 },
  LeftEar: { dir: new Vector3(-1, 0.1, 0).Unit, k: 90, c: 4.5, gain: 1.2, max: 0.7 },
  RightEar: { dir: new Vector3(1, 0.1, 0).Unit, k: 90, c: 4.5, gain: 1.2, max: 0.7 },
  Bell: { dir: new Vector3(0, -1, 0), k: 60, c: 3, gain: 1.4, max: 0.8 },
};

/**
 * Per animal tweaks on top: the pig's ears are floppier and bounce longer with its trot, the
 * cow's heavier and slower to swing.
 */
const TUNE: Partial<Record<AnimalId, Record<string, Partial<Soft>>>> = {
  Pig: {
    LeftEar: { k: 75, c: 3.6, gain: 1.4 },
    RightEar: { k: 75, c: 3.6, gain: 1.4 },
  },
  Cow: {
    LeftEar: { k: 60, c: 3.8, gain: 1.1 },
    RightEar: { k: 60, c: 3.8, gain: 1.1 },
  },
};

interface Part extends Soft {
  bone: Bone;
  angle: Vector3; // axis * angle, world space
  spin: Vector3;
  lastPos?: Vector3;
  /** The next frame's velocity is taken as is (no acceleration from it). */
  seed?: boolean;
  vel: Vector3;
}

export class Jiggle {
  private readonly parts: Part[] = [];

  constructor(
    private readonly mesh: BasePart,
    animal?: AnimalId,
  ) {
    const tune = animal !== undefined ? TUNE[animal] : undefined;
    for (const d of mesh.GetDescendants()) {
      const soft = SOFT[d.Name];
      if (soft && d.IsA('Bone') && d.Parent?.IsA('Bone')) {
        this.parts.push({ ...soft, ...(tune?.[d.Name] ?? {}), bone: d, angle: Vector3.zero, spin: Vector3.zero, vel: Vector3.zero });
      }
    }
  }

  /** Settle every part back to its sculpted pose and forget its motion (when switched off). */
  rest(): void {
    for (const p of this.parts) {
      p.angle = Vector3.zero;
      p.spin = Vector3.zero;
      p.lastPos = undefined;
      p.bone.Transform = new CFrame();
    }
  }

  /**
   * A jolt from outside: a shot's kick or a hit. Combs, ears and bells only followed the body's
   * own movement, so they sat still through recoil and hits (combat audit 6.21).
   */
  jolt(amount: number): void {
    for (const p of this.parts) {
      const axis = new Vector3(math.random() - 0.5, (math.random() - 0.5) * 0.3, math.random() - 0.5);
      p.spin = p.spin.add(axis.mul(amount * p.gain * 40));
    }
  }

  step(dt: number): void {
    if (dt <= 0) return;
    for (const p of this.parts) {
      const parent = p.bone.Parent as Bone;
      const base = parent.TransformedWorldCFrame.mul(p.bone.CFrame);
      const pos = base.Position;
      // Smoothed velocity, then acceleration, so frame-time jitter doesn't shake the part.
      if (!p.lastPos) {
        // First frame (or back on after being off): start from rest, not with a fling from
        // zero up to however fast the animal is already moving.
        p.lastPos = pos;
        p.seed = true;
        continue;
      }
      const raw = pos.sub(p.lastPos).div(dt);
      p.lastPos = pos;
      if (p.seed) {
        p.seed = false;
        p.vel = raw;
      }
      const prev = p.vel;
      p.vel = prev.Lerp(raw, 1 - math.exp(-25 * dt));
      let acc = p.vel.sub(prev).div(dt);
      // Teleports and respawns would fling it: ignore anything wild.
      if (acc.Magnitude > 600) acc = Vector3.zero;

      const dir = this.mesh.CFrame.VectorToWorldSpace(p.dir);
      const push = dir.Cross(acc.mul(-p.gain));
      const n = math.max(1, math.ceil(dt / (1 / 120)));
      const h = dt / n;
      for (let i = 0; i < n; i++) {
        p.spin = p.spin.add(push.sub(p.angle.mul(p.k)).sub(p.spin.mul(p.c)).mul(h));
        p.angle = p.angle.add(p.spin.mul(h));
      }
      const a = p.angle.Magnitude;
      if (a > p.max) {
        p.angle = p.angle.mul(p.max / a);
        p.spin = p.spin.mul(0.5);
      }
      p.bone.Transform =
        a > 1e-4 ? CFrame.fromAxisAngle(base.VectorToObjectSpace(p.angle.Unit), math.min(a, p.max)) : new CFrame();
    }
  }
}
