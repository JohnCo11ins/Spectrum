import type { Backdrop, Spot } from './mapgen';
import type { Rng } from './rng';

/** What stands beyond the farm: how far out the ground, the way out and the distant scenery are. */

/** How far the ground is written beyond the play area (terrain.ts), as a share of `half`. */
export const GROUND_REACH = 1.3;
/** Where the invisible walls round the farm stand (scenery.ts), as a share of `half`: past the last trees. */
export const EDGE_WALL = 1.25;
/** The far hill's two humps: how far out from its middle each reaches at scale 1, and where the second stands. */
export const FAR_HILL = { big: 210, small: 150, dx: 160, dz: 90 };

/** How far (x, z) is outside a square of half side `l`. */
function outside(x: number, z: number, l: number): number {
  const ox = math.max(math.abs(x) - l, 0);
  const oz = math.max(math.abs(z) - l, 0);
  return math.sqrt(ox * ox + oz * oz);
}

/**
 * Something far off, out along `a`: moved out until all of it (`r` studs round) is past the ground,
 * so a big one can't stand in the farm (launch audit: hills reached the fields on 44 of 150 farms).
 */
export function farOff(half: number, a: number, from: number, r: number, hill = 0, clear: Backdrop[] = []): Spot {
  const l = half * GROUND_REACH;
  let d = from;
  for (let i = 0; i < 80; i++, d += 25) {
    const x = math.cos(a) * d;
    const z = math.sin(a) * d;
    if (outside(x, z, l) < r) continue;
    if (hill > 0 && outside(x + FAR_HILL.dx, z + FAR_HILL.dz, l) < FAR_HILL.small * hill) continue;
    // Not over the neighbours' farm or the town either.
    if (hill > 0 && clear.some((b) => (b.x - x) * (b.x - x) + (b.z - z) * (b.z - z) < (r + 150) * (r + 150))) continue;
    return { x, z };
  }
  return { x: math.cos(a) * d, z: math.sin(a) * d };
}

/** The ring of far hills, each as far out as its own size needs. */
export function farHills(rng: Rng, half: number, count: number, small: number, big: number, clear: Backdrop[]): Backdrop[] {
  const out: Backdrop[] = [];
  for (let i = 0; i < count; i++) {
    const a = (i / count) * math.pi * 2 + rng.range(-0.1, 0.1);
    const scale = rng.range(small, big);
    const at = farOff(half, a, half * rng.range(1.6, 2.4), FAR_HILL.big * scale, scale, clear);
    out.push({ kind: 'hill', x: at.x, z: at.z, yaw: rng.range(0, math.pi * 2), scale });
  }
  return out;
}
