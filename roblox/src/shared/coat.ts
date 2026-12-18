/**
 * A long coat's tails (Flint's duster): four panels, front and back on each side, hang from the
 * hips on two bones each (CoatFL, CoatFR, CoatBL, CoatBR and the same names ending in 2 for the
 * lower half, added by art/rival/build.py).
 *
 * Every frame each panel swings on a spring toward where it would hang: straight down in the
 * world, streaming back from the way he moves, lifted by a fall and spread by the jetpack. The
 * legs then push it: a front panel never swings behind its thigh, nor a back panel in front of it,
 * so the knees don't come through the cloth.
 *
 * Angles are about the mesh's own axes, as in rig.ts: positive X swings a hem forward, positive Z
 * swings it to the mesh's +X side.
 */
interface Half {
  bone: Bone;
  /** The bone's rest rotation in mesh space. */
  rest: CFrame;
  x: number;
  z: number;
  vx: number;
  vz: number;
}

interface Panel {
  front: boolean;
  /** Left (0) or right (1) leg. */
  leg: number;
  /** Which way is outward for this panel (the mesh's X). */
  out: number;
  upper: Half;
  lower: Half;
}

export interface CoatInput {
  dt: number;
  time: number;
  /** World velocity in the body's own axes, studs a second. */
  velocity: Vector3;
  /** How far the body and hips lean forward or back (positive = back) and sideways. */
  pitch: number;
  roll: number;
  yawRate: number;
  /** Each thigh's forward swing and swing toward +X, and its shin's forward swing, against the hips. */
  thigh: [number, number];
  thighZ: [number, number];
  shin: [number, number];
  /** Jetpack and slide blends, 0..1. */
  jet: number;
  slide: number;
}

/** Cloth lies this far off the leg's own angle before the leg pushes it (radians). */
const SLACK = 0.1;

export class Coat {
  private readonly panels: Panel[] = [];

  constructor(rest: ReadonlyMap<Instance, CFrame>, right: number) {
    const halves = new Map<string, Half>();
    for (const [bone, cf] of rest) {
      if (bone.Name.sub(1, 4) === 'Coat') halves.set(bone.Name, { bone: bone as Bone, rest: cf.Rotation, x: 0, z: 0, vx: 0, vz: 0 });
    }
    for (const front of [true, false]) {
      for (const leg of [0, 1]) {
        const name = `Coat${front ? 'F' : 'B'}${leg === 0 ? 'L' : 'R'}`;
        const upper = halves.get(name);
        const lower = halves.get(`${name}2`);
        if (upper && lower) this.panels.push({ front, leg, out: leg === 0 ? -right : right, upper, lower });
      }
    }
  }

  step(i: CoatInput): void {
    if (this.panels.size() === 0 || i.dt <= 0) return;
    const v = i.velocity;
    // Air drag: the hem trails behind the way he moves and lifts in a fall.
    const speed = v.Magnitude;
    const back = math.clamp(v.Z / 34, -0.75, 0.75);
    const across = math.clamp(-v.X / 42, -0.5, 0.5);
    const fall = math.clamp(-v.Y / 70, 0, 0.9) * (1 - i.jet);
    const spread = fall + i.jet * 0.4 + math.min(math.abs(i.yawRate) * 0.05, 0.35);
    const wind = math.clamp(speed / 45, 0, 1) * 0.1 + i.jet * 0.07 + 0.012;
    // Straight down in the world, seen from the leaning body.
    const hang = math.clamp(-i.pitch, -1, 1) * 0.8;
    const hangZ = math.clamp(-i.roll, -0.5, 0.5) * 0.8;
    this.panels.forEach((p, n) => {
      const thigh = i.thigh[p.leg];
      const shin = i.shin[p.leg];
      const sign = p.front ? 1 : -1;
      const flutter = math.sin(i.time * 8.3 + n * 1.9) + 0.6 * math.sin(i.time * 13.1 + n * 2.7);
      // The slide lays the back panels out behind him instead of under him.
      const free = hang - back + sign * spread + flutter * wind - (p.front ? 0 : i.slide * 0.5);
      const held = (a: number, limb: number) => (p.front ? math.max(a, limb - SLACK) : math.min(a, limb + SLACK));
      const top = math.clamp(held(free, thigh), p.front ? -0.3 : -1.25, p.front ? 1.5 : 0.35);
      const side = hangZ + across + p.out * (0.5 * spread + 0.03) + i.thighZ[p.leg] * 0.7;
      this.swing(p.upper, top, math.clamp(side, -0.7, 0.7), 110, 13, i.dt);
      // The leg is solid: the cloth can lag behind it but not pass through it.
      p.upper.x = math.clamp(held(p.upper.x, thigh - sign * 0.05), -1.35, 1.6);
      // The lower half hangs from the upper, a beat behind, and drapes over a raised knee.
      const low = held(free * 1.15, math.clamp(shin, -0.9, 1.2));
      const bend = math.clamp(low - p.upper.x, -1.1, 0.7);
      this.swing(p.lower, bend, math.clamp(side * 0.3, -0.25, 0.25), 70, 9, i.dt);
      p.lower.x = math.clamp(p.lower.x, -1.2, 0.8);
      for (const h of [p.upper, p.lower]) {
        const d = CFrame.Angles(h.x, 0, h.z);
        h.bone.Transform = h.rest.Inverse().mul(d).mul(h.rest);
      }
    });
  }

  /** One damped spring step toward the target angles, in slices short enough to stay stable. */
  private swing(h: Half, x: number, z: number, k: number, c: number, dt: number): void {
    const n = math.max(1, math.ceil(dt * 120));
    const s = dt / n;
    for (let i = 0; i < n; i++) {
      h.vx += ((x - h.x) * k - h.vx * c) * s;
      h.vz += ((z - h.z) * k - h.vz * c) * s;
      h.x += h.vx * s;
      h.z += h.vz * s;
    }
  }
}
