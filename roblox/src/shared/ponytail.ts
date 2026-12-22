/**
 * Celeste's ponytail: three bones down from the band (Hair1 to Hair3, added by art/celeste/prep.py),
 * each on its own spring, the lower ones looser so the tip arrives last.
 *
 * Each length keeps the way it points in the world, not on her head, so it stays behind when she
 * turns, nods or bounces and then catches up. It hangs, trails the way she moves, and never swings
 * into her back.
 *
 * Angles are about the mesh's own axes, as in rig.ts: positive X swings the tip forward.
 */
interface Length {
  bone: Bone;
  /** The bone's rest rotation in mesh space. */
  rest: CFrame;
  /** Where it points in the world, and how fast that is changing. */
  way: Vector3;
  rate: Vector3;
}

export interface TailInput {
  dt: number;
  time: number;
  /** The head's and the back's turn from rest, mesh axes to world. */
  head: CFrame;
  back: CFrame;
  /** How fast the band is moving through the world, studs a second. */
  velocity: Vector3;
}

const DOWN = new Vector3(0, -1, 0);
const STIFF = [130, 85, 60];
const DRAG = [13, 9, 7];
/** How much each length keeps its styled shape rather than hanging straight. */
const SHAPE = [1.1, 0.6, 0.35];
/** The speed that would lay the hair out flat, and the most that counts. */
const WIND = 34;
/** Furthest forward it may point, against the back (radians): just clear of the jetpack. */
const CLEAR = 0.03;

export class Ponytail {
  private readonly lengths: Length[] = [];

  constructor(rest: ReadonlyMap<Instance, CFrame>) {
    for (const name of ['Hair1', 'Hair2', 'Hair3']) {
      for (const [bone, cf] of rest) {
        if (bone.Name === name) this.lengths.push({ bone: bone as Bone, rest: cf.Rotation, way: DOWN, rate: Vector3.zero });
      }
    }
  }

  /** Whether this body has a ponytail at all. */
  grown(): boolean {
    return this.lengths.size() > 0;
  }

  step(i: TailInput): void {
    if (!this.grown() || i.dt <= 0) return;
    const speed = i.velocity.Magnitude;
    const wind = i.velocity.mul(-math.min(1, 55 / math.max(speed, 1)) / WIND);
    const slices = math.max(1, math.ceil(i.dt * 120));
    const s = i.dt / slices;
    let up = i.head;
    this.lengths.forEach((l, n) => {
      const flutter = math.sin(i.time * 6.1 - n * 1.1) * (0.015 + 0.05 * math.min(speed / 40, 1));
      const styled = i.head.mul(DOWN).mul(SHAPE[n]);
      const want = DOWN.add(styled).add(wind).add(i.head.mul(new Vector3(flutter, 0, 0))).Unit;
      for (let k = 0; k < slices; k++) {
        l.rate = l.rate.add(want.sub(l.way).mul(STIFF[n]).sub(l.rate.mul(DRAG[n])).mul(s));
        l.way = l.way.add(l.rate.mul(s)).Unit;
      }
      // Her back and the jetpack are solid.
      const near = i.back.Inverse().mul(l.way);
      const [x, z] = angles(near);
      if (x > CLEAR || x < -1.9 || math.abs(z) > 0.9) {
        const kept = CFrame.Angles(math.clamp(x, -1.9, CLEAR), 0, math.clamp(z, -0.9, 0.9)).mul(DOWN);
        l.way = i.back.mul(kept);
        l.rate = l.rate.mul(0.6);
      }
      const [tx, tz] = angles(up.Inverse().mul(l.way));
      const turn = CFrame.Angles(tx, 0, tz);
      l.bone.Transform = l.rest.Inverse().mul(turn).mul(l.rest);
      up = up.mul(turn);
    });
  }
}

/** The swing from hanging straight down to the direction d: forward, and toward +X. */
function angles(d: Vector3): [number, number] {
  return [math.atan2(-d.Z, -d.Y), math.asin(math.clamp(d.X, -1, 1))];
}
