import { Rng } from './rng';

/**
 * The twister: Last Hen Standing's shrinking safe circle. Each stage waits, then the circle
 * closes from the previous one to the next over `shrink` seconds. Outside it, animals take
 * damage every second, more in later stages. Seeded, so every round closes somewhere new.
 */
export interface ZoneStage {
  /** Seconds the circle holds before it starts closing. */
  wait: number;
  /** Seconds it takes to close to this stage's circle. */
  shrink: number;
  x: number;
  z: number;
  radius: number;
  /** Damage per second outside the circle. */
  dps: number;
}

export interface ZoneCircle {
  x: number;
  z: number;
  radius: number;
  dps: number;
  /** Stage index the circle is heading for (stages.size() once fully closed). */
  stage: number;
  closing: boolean;
  /** Seconds until the circle next starts or stops moving. */
  timer: number;
}

const RADIUS_FACTORS = [0.62, 0.4, 0.24, 0.12, 0.04];
// Closed by about 4.5 minutes (it was 6): in QA, royales were over by 3 to 4 minutes, so the
// twister rarely got the chance to matter.
/** The first wait is long enough to loot before the circle first closes (playtest #98, John's call Dec 2026). */
const WAITS = [75, 40, 30, 22, 15];
const SHRINKS = [40, 30, 25, 20, 15];
const DPS = [2, 4, 8, 14, 25];

/**
 * Plan the stages for a map of half-size `half` centred on the origin. Each next centre is
 * chosen inside the current circle so the new circle fits wholly within it.
 */
export function planZone(seed: number, half: number): ZoneStage[] {
  const rng = new Rng(seed);
  const stages: ZoneStage[] = [];
  let cx = 0;
  let cz = 0;
  let r = half * 1.15;
  for (let i = 0; i < RADIUS_FACTORS.size(); i++) {
    const nextR = half * RADIUS_FACTORS[i];
    const slack = r - nextR;
    const angle = rng.range(0, math.pi * 2);
    const dist = rng.range(0, slack * 0.85);
    cx += math.cos(angle) * dist;
    cz += math.sin(angle) * dist;
    r = nextR;
    stages.push({ wait: WAITS[i], shrink: SHRINKS[i], x: cx, z: cz, radius: r, dps: DPS[i] });
  }
  return stages;
}

export function startZone(half: number, stages: ZoneStage[]): ZoneCircle {
  return {
    x: 0,
    z: 0,
    radius: half * 1.15,
    dps: 1,
    stage: 0,
    closing: false,
    timer: stages[0].wait,
  };
}

/**
 * After the last circle has held FINAL_HOLD seconds, a match still running is hurried along
 * (launch phase 5, item 53): the circle keeps shrinking to nothing and the twister hits harder
 * every second.
 */
export const FINAL_HOLD = 45;
export const OVERTIME_SHRINK = 0.5;
export const OVERTIME_DPS_GROWTH = 1;

/** Move the circle on by `dt` seconds. */
export function stepZone(c: ZoneCircle, stages: ZoneStage[], dt: number, half: number): ZoneCircle {
  if (c.stage >= stages.size()) {
    // Fully closed: `timer` counts the seconds since, below zero.
    const timer = c.timer - dt;
    const over = math.max(0, -timer - FINAL_HOLD);
    if (over <= 0) return { ...c, timer };
    const step = math.min(dt, over);
    return { ...c, timer, radius: math.max(0, c.radius - OVERTIME_SHRINK * step), dps: c.dps + OVERTIME_DPS_GROWTH * step };
  }
  const timer = c.timer - dt;
  const target = stages[c.stage];
  if (!c.closing) {
    if (timer > 0) return { ...c, timer };
    // Start closing, and spend the overshoot on the closing itself.
    return stepZone({ ...c, closing: true, timer: target.shrink }, stages, -timer, half);
  }
  const prev = c.stage === 0 ? { x: 0, z: 0, radius: half * 1.15 } : stages[c.stage - 1];
  if (timer > 0) {
    const t = 1 - timer / target.shrink;
    return {
      ...c,
      timer,
      x: prev.x + (target.x - prev.x) * t,
      z: prev.z + (target.z - prev.z) * t,
      radius: prev.radius + (target.radius - prev.radius) * t,
      dps: target.dps,
    };
  }
  const stage = c.stage + 1;
  const nextWait = stage < stages.size() ? stages[stage].wait : 0;
  return {
    x: target.x,
    z: target.z,
    radius: target.radius,
    dps: target.dps,
    stage,
    closing: false,
    timer: nextWait + timer,
  };
}

export function outsideZone(c: ZoneCircle, x: number, z: number): boolean {
  const dx = x - c.x;
  const dz = z - c.z;
  return dx * dx + dz * dz > c.radius * c.radius;
}
