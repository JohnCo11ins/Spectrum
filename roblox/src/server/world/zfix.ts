import { breathe } from './breathe';

/**
 * Flicker fix (plan 13.01). When two block parts of one prop have faces in the same plane, facing
 * the same way and overlapping (a trim strip flush with a wall, a stripe flush with a truck's side,
 * a post's top flush with a wall's top), the renderer can't tell which is in front and the two
 * colours shimmer through each other ("z-fighting"). After a farm is built this finds those pairs
 * and moves the smaller part out by a hair, so it always draws on top. Downward faces are skipped:
 * they sit on the ground or inside something and are never seen.
 */
const NUDGE = 0.02;
const PLANE = 0.01;

interface Face {
  n: Vector3;
  d: number;
  c: Vector3;
  /** The face's two half-extents, along its two in-plane axes. */
  u: Vector3;
  v: Vector3;
}

function faces(p: BasePart): Face[] {
  const out: Face[] = [];
  const cf = p.CFrame;
  const h = p.Size.div(2);
  const axes: [Vector3, number][] = [
    [cf.RightVector, h.X],
    [cf.UpVector, h.Y],
    [cf.LookVector, h.Z],
  ];
  for (let i = 0; i < 3; i++) {
    const [ax, len] = axes[i];
    const [u, ul] = axes[(i + 1) % 3];
    const [v, vl] = axes[(i + 2) % 3];
    for (const sg of [1, -1]) {
      const n = ax.mul(sg);
      if (n.Y < -0.9) continue;
      const c = cf.Position.add(n.mul(len));
      out.push({ n, d: c.Dot(n), c, u: u.mul(ul), v: v.mul(vl) });
    }
  }
  return out;
}

function inside(p: BasePart, at: Vector3): boolean {
  const l = p.CFrame.PointToObjectSpace(at);
  const h = p.Size.div(2);
  return math.abs(l.X) <= h.X + 0.001 && math.abs(l.Y) <= h.Y + 0.001 && math.abs(l.Z) <= h.Z + 0.001;
}

/** Does a 5x5 grid over face f (of the smaller part) land inside part b in more than one spot? */
function overlaps(f: Face, b: BasePart): boolean {
  let hits = 0;
  for (let i = -2; i <= 2; i++)
    for (let j = -2; j <= 2; j++) {
      if (inside(b, f.c.add(f.u.mul(i / 2.2)).add(f.v.mul(j / 2.2)))) hits++;
      if (hits > 1) return true;
    }
  return false;
}

function volume(p: BasePart): number {
  return p.Size.X * p.Size.Y * p.Size.Z;
}

/** Fix one group of parts from the same prop. Returns how many parts were moved. */
function fixGroup(parts: BasePart[]): number {
  let moved = 0;
  // Which way each part has already been moved, so it moves at most once along each face.
  const done = new Map<BasePart, Vector3[]>();
  const all = parts.map((p) => ({ p, f: faces(p), r: p.Size.Magnitude / 2 }));
  for (let i = 0; i < all.size(); i++) {
    for (let j = i + 1; j < all.size(); j++) {
      const A = all[i];
      const B = all[j];
      if (A.p.Color === B.p.Color && A.p.Material === B.p.Material) continue;
      if (A.p.Position.sub(B.p.Position).Magnitude > A.r + B.r) continue;
      const [small, big] = volume(A.p) <= volume(B.p) ? [A, B] : [B, A];
      for (const f of small.f) {
        const already = done.get(small.p) ?? [];
        if (already.some((n) => n.Dot(f.n) > 0.999)) continue;
        const hit = big.f.some((g) => f.n.Dot(g.n) > 0.999 && math.abs(f.d - g.d) < PLANE);
        if (hit && overlaps(f, big.p)) {
          small.p.CFrame = small.p.CFrame.add(f.n.mul(NUDGE));
          already.push(f.n);
          done.set(small.p, already);
          moved++;
        }
      }
      // Faces were worked out before any move; refresh the moved part's.
      if (done.has(small.p)) small.f = faces(small.p);
    }
  }
  return moved;
}

/** Run over everything built under `root`, a few groups per frame. */
export function fixFlicker(root: Instance): number {
  const groups = new Map<Instance, BasePart[]>();
  for (const d of root.GetDescendants()) {
    if (!d.IsA('Part') || d.Shape !== Enum.PartType.Block || d.Transparency >= 0.5 || !d.Anchored) continue;
    // A prop's parts can sit in sub-models; its outermost model groups them, else the parent.
    let parent: Instance = d.Parent!;
    let up = d.FindFirstAncestorWhichIsA('Model');
    while (up) {
      if (up.Parent === root || up.Parent === undefined) break;
      const higher = up.Parent.FindFirstAncestorWhichIsA('Model');
      if (!higher) break;
      up = higher;
    }
    if (up) parent = up;
    const list = groups.get(parent) ?? [];
    list.push(d);
    groups.set(parent, list);
  }
  let moved = 0;
  for (const [, parts] of groups) {
    if (parts.size() < 2 || parts.size() > 600) continue;
    breathe();
    moved += fixGroup(parts);
  }
  return moved;
}
