import type { Prop } from './mapgen';

/**
 * The ground each building, vehicle and piece of cover really takes up (launch audit, Dec 2026).
 * The planner used to keep things a round distance from each other's middles, so a long barn still
 * ran into a greenhouse, and paths, rocks and crates ended up inside walls. Boxes in the prop's own
 * frame (it faces -Z), in studs, already scaled. Pure data: no Roblox APIs.
 */
export type Box = [x0: number, x1: number, z0: number, z1: number];
export interface Stand {
  x: number;
  z: number;
  yaw: number;
}

const grown = (s: number, b: Box): Box => [b[0] * s, b[1] * s, b[2] * s, b[3] * s];

export function footprint(p: Prop): Box[] {
  const s = p.scale;
  if (p.kind === 'barn') {
    // Three sizes of barn, by scale (props.ts).
    const d = s < 0.98 ? 23 : s < 1.1 ? 29 : 35;
    return [[-21, 21, -d, d]];
  }
  // The ladder stands out from the back.
  if (p.kind === 'silo') return [grown(s, [-9, 9, -9, 14.4])];
  // The egg pad in front, the coop and its run behind.
  if (p.kind === 'coop') return [[-19, 15, 10, 26], [-8, 8, -8, 10]];
  if (p.kind === 'homeBarn') return [[-32, 32, -32, 42]];
  if (p.kind === 'farmhouse') return [[-17, 17, -21, 13]];
  if (p.kind === 'greenhouse') return [[-10, 10, -16, 16]];
  if (p.kind === 'windmill') return [[-7, 7, -7, 11.6]];
  // The posts, the mailbox and the signpost: the drive between them is open.
  if (p.kind === 'arch') return [[8.5, 15, -3.5, 1.5], [-15.5, -8.5, -3, 1.5]];
  if (p.kind === 'haystack') {
    // A King of the Haystack stack and its bale ramp, or a few bales.
    if (s > 2) return [[-19, 19, -19, 19], [-3, 3, -37, -19]];
    return [p.variant === 1 ? grown(s, [-7.6, 7.6, -1.6, 5]) : grown(s, [-3, 3, -3.5, 10.9])];
  }
  if (p.kind === 'tractor') return [grown(s, [-4.5, 4.5, -7, 7])];
  if (p.kind === 'combine') return [grown(s, [-12, 12, -14.3, 10])];
  if (p.kind === 'truck') return [grown(s, [-4, 4, -9.6, 9])];
  if (p.kind === 'fence') return [grown(s, [-16.3, 16.3, -0.5, 0.5])];
  if (p.kind === 'tree') return [grown(s, [-1.5, 1.5, -1.5, 1.5])];
  if (p.kind === 'scarecrow') return [[-0.5, 0.5, -0.5, 0.5]];
  if (p.kind === 'beehive') return [[-2, 2, -2, 2]];
  if (p.kind === 'clutter') return [[-5, 5, -2.5, 2.5]];
  return [];
}

/** How far (x, z) is outside a box; 0 inside it. */
export function boxGap(at: Stand, b: Box, x: number, z: number): number {
  const c = math.cos(at.yaw);
  const s = math.sin(at.yaw);
  const dx = x - at.x;
  const dz = z - at.z;
  const lx = dx * c - dz * s;
  const lz = dx * s + dz * c;
  const ox = math.max(b[0] - lx, lx - b[1], 0);
  const oz = math.max(b[2] - lz, lz - b[3], 0);
  return math.sqrt(ox * ox + oz * oz);
}

/** Nothing's box reaches further from its middle than this (the home barn's back corner: 53). */
const REACH = 54;

/** How far (x, z) is from the nearest of `props`, counting no further than `most`; 0 inside one. */
export function propGap(props: readonly Prop[], x: number, z: number, most: number): number {
  let d = most;
  for (const p of props) {
    if (math.abs(p.x - x) > REACH + d || math.abs(p.z - z) > REACH + d) continue;
    for (const b of footprint(p)) d = math.min(d, boxGap(p, b, x, z));
  }
  return d;
}

/** A point in a prop's own frame, in the world. */
export function outOf(at: Stand, lx: number, lz: number): { x: number; z: number } {
  const c = math.cos(at.yaw);
  const s = math.sin(at.yaw);
  return { x: at.x + lx * c + lz * s, z: at.z - lx * s + lz * c };
}

/** A box's corners in the world, grown by `m`. */
export function cornersOf(at: Stand, b: Box, m = 0): { x: number; z: number }[] {
  return [
    outOf(at, b[0] - m, b[2] - m),
    outOf(at, b[1] + m, b[2] - m),
    outOf(at, b[1] + m, b[3] + m),
    outOf(at, b[0] - m, b[3] + m),
  ];
}

/** Whether some line along one of `a`'s sides keeps the two boxes apart. */
function apart(a: { x: number; z: number }[], b: { x: number; z: number }[]): boolean {
  for (let i = 0; i < 2; i++) {
    const nx = -(a[i + 1].z - a[i].z);
    const nz = a[i + 1].x - a[i].x;
    let a0 = math.huge;
    let a1 = -math.huge;
    let b0 = math.huge;
    let b1 = -math.huge;
    for (const p of a) {
      a0 = math.min(a0, p.x * nx + p.z * nz);
      a1 = math.max(a1, p.x * nx + p.z * nz);
    }
    for (const p of b) {
      b0 = math.min(b0, p.x * nx + p.z * nz);
      b1 = math.max(b1, p.x * nx + p.z * nz);
    }
    if (a1 <= b0 || b1 <= a0) return true;
  }
  return false;
}

/** Whether two sets of boxes come within `margin` of each other. */
export function clash(a: Stand, as: readonly Box[], b: Stand, bs: readonly Box[], margin: number): boolean {
  for (const x of as) {
    const ca = cornersOf(a, x, margin);
    for (const y of bs) {
      const cb = cornersOf(b, y);
      if (!apart(ca, cb) && !apart(cb, ca)) return true;
    }
  }
  return false;
}
