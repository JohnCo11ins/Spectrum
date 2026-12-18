import { heightAt, slopeAt, spawnOk, type FarmPlan } from './mapgen';

/**
 * The farm run (AAA audit 3.20): a line of hoops near the edge of each farm to race through, for
 * practising sliding, jumping and flying. The plan only says where they stand; client/course.ts
 * draws and times them on each player's own screen, so they never get in the way of a fight.
 */
export interface Hoop {
  x: number;
  y: number;
  z: number;
  /** Faces the next one. */
  yaw: number;
}

export const HOOP_RADIUS = 7;
const GAP = 34;
/** Each hoop's middle above the ground: run, slide, hop, fly up and over, and drop into the finish. */
const LIFT = [5, 5, 10, 5, 17, 27, 24, 10, 5];

/** Where the hoops stand, in order, or nothing if this farm has no clear stretch of edge for them. */
export function planCourse(plan: FarmPlan): Hoop[] {
  const n = LIFT.size();
  const long = GAP * (n - 1);
  let best: [number, number][] | undefined;
  let bestSlope = math.huge;
  for (const out of [0.78, 0.74, 0.7, 0.82, 0.66])
    for (const side of [0, 1, 2, 3])
      for (let start = -plan.half * 0.7; start + long <= plan.half * 0.7; start += 20) {
        const line: [number, number][] = [];
        let steep = 0;
        for (let i = 0; i < n; i++) {
          const along = start + i * GAP;
          // Weaving a little, so it isn't one straight dash.
          const d = plan.half * out + math.sin(i * 1.3) * 9;
          const x = side === 0 ? along : side === 1 ? d : side === 2 ? -along : -d;
          const z = side === 0 ? -d : side === 1 ? along : side === 2 ? d : -along;
          if (!spawnOk(plan, x, z)) break;
          steep = math.max(steep, slopeAt(plan, x, z));
          line.push([x, z]);
        }
        if (line.size() === n && steep < bestSlope) {
          best = line;
          bestSlope = steep;
        }
      }
  if (!best) return [];
  const at = best;
  return at.map(([x, z], i) => {
    const a = at[math.max(0, i - 1)];
    const b = at[math.min(n - 1, i + 1)];
    return { x, y: heightAt(plan, x, z) + LIFT[i], z, yaw: math.atan2(-(b[0] - a[0]), -(b[1] - a[1])) };
  });
}
