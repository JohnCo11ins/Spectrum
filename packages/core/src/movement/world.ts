import type { Heightfield, SmoothSample } from '../terrain/heightfield.js';
import type { LoadedMap, StructureKindName } from '../terrain/map.js';
import { cos, sin } from '../math/dmath.js';

/** Static oriented box (rotated about y) the player collides with. */
export interface CollisionBox {
  cx: number;
  cy: number;
  cz: number;
  hx: number;
  hy: number;
  hz: number;
  /** cos/sin of yaw, precomputed with dmath for determinism. */
  c: number;
  s: number;
}

/** Everything movement collides with. Shared by client prediction and server. */
export interface MoveWorld {
  terrain: Heightfield;
  boxes: CollisionBox[];
}

export function worldFromMap(map: LoadedMap): MoveWorld {
  const boxes: CollisionBox[] = map.blocks.map((b) => ({
    cx: b.center[0],
    cy: b.center[1],
    cz: b.center[2],
    hx: b.size[0] / 2,
    hy: b.size[1] / 2,
    hz: b.size[2] / 2,
    c: cos(b.yaw),
    s: sin(b.yaw),
  }));
  // Base structures are solid too (a slightly smaller box than their hit capsule,
  // so shots meet the structure before its box).
  for (const st of map.structures ?? []) {
    const size = STRUCTURE_BOX[st.kind];
    if (!size) continue;
    boxes.push({
      cx: st.position[0],
      cy: st.position[1] + size[1] / 2,
      cz: st.position[2],
      hx: size[0] / 2,
      hy: size[1] / 2,
      hz: size[0] / 2,
      c: cos(st.yaw),
      s: sin(st.yaw),
    });
  }
  return { terrain: map.terrain, boxes };
}

/** Collision box (width, height) per structure kind; flags are not solid. */
export const STRUCTURE_BOX: Partial<Record<StructureKindName, [number, number]>> = {
  generator: [2, 2.6],
  station: [1.6, 2.2],
  sensor: [1, 3.8],
  turret: [1.6, 1.6],
};

export interface BoxContact {
  /** Push-out vector applied to the player position. */
  px: number;
  py: number;
  pz: number;
  /** Contact normal (unit). */
  nx: number;
  ny: number;
  nz: number;
}

/**
 * Resolve a vertical cylinder (feet at y, given radius and height) against an
 * oriented box. Returns the minimum push-out, or null if not overlapping.
 */
export function collideBox(
  b: CollisionBox,
  x: number,
  y: number,
  z: number,
  radius: number,
  height: number,
): BoxContact | null {
  // To box-local: inverse of Three.js Ry(yaw), which maps local (x, z) to
  // world (c*x + s*z, -s*x + c*z).
  const dx = x - b.cx;
  const dz = z - b.cz;
  const lx = dx * b.c - dz * b.s;
  const lz = dx * b.s + dz * b.c;
  const ex = b.hx + radius;
  const ez = b.hz + radius;
  const bottom = b.cy - b.hy;
  const top = b.cy + b.hy;
  if (lx <= -ex || lx >= ex || lz <= -ez || lz >= ez || y >= top || y + height <= bottom)
    return null;

  const pushUp = top - y;
  const pushDown = y + height - bottom;
  const pushXPos = ex - lx;
  const pushXNeg = ex + lx;
  const pushZPos = ez - lz;
  const pushZNeg = ez + lz;
  let best = pushUp;
  let axis = 0;
  if (pushDown < best) ((best = pushDown), (axis = 1));
  if (pushXPos < best) ((best = pushXPos), (axis = 2));
  if (pushXNeg < best) ((best = pushXNeg), (axis = 3));
  if (pushZPos < best) ((best = pushZPos), (axis = 4));
  if (pushZNeg < best) ((best = pushZNeg), (axis = 5));

  let lnx = 0;
  let lny = 0;
  let lnz = 0;
  if (axis === 0) lny = 1;
  else if (axis === 1) lny = -1;
  else if (axis === 2) lnx = 1;
  else if (axis === 3) lnx = -1;
  else if (axis === 4) lnz = 1;
  else lnz = -1;
  // Back to world space (Ry(yaw)).
  const nx = lnx * b.c + lnz * b.s;
  const nz = -lnx * b.s + lnz * b.c;
  return { px: nx * best, py: lny * best, pz: nz * best, nx, ny: lny, nz };
}

export type { SmoothSample };
