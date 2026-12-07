import type { CheckpointDef, MapDef, RouteDef } from '../terrain/map.js';

export type RouteTimerPhase = 'ready' | 'running' | 'finished';

export interface RouteResult {
  ticks: number;
  timeSec: number;
  /** Line identified by the gates passed (or 'mixed' / 'unknown'). */
  route: string;
  gates: string[];
  maxSpeed: number;
}

/**
 * Times a run from leaving the start circle to entering the finish circle,
 * counting fixed ticks (so times are exact and replayable), and records which
 * line's gates were passed.
 */
export class RouteTimer {
  phase: RouteTimerPhase = 'ready';
  ticks = 0;
  gates: string[] = [];
  maxSpeed = 0;
  result: RouteResult | null = null;
  private readonly start: CheckpointDef;
  private readonly finish: CheckpointDef;
  private readonly gateDefs: CheckpointDef[];
  private readonly routes: RouteDef[];

  constructor(
    map: MapDef,
    readonly tickRate: number,
  ) {
    const cps = map.checkpoints ?? [];
    const start = cps.find((c) => c.kind === 'start');
    const finish = cps.find((c) => c.kind === 'finish');
    if (!start || !finish) throw new Error(`Map ${map.id} has no route checkpoints`);
    this.start = start;
    this.finish = finish;
    this.gateDefs = cps.filter((c) => c.kind === 'gate');
    this.routes = map.routes ?? [];
  }

  reset(): void {
    this.phase = 'ready';
    this.ticks = 0;
    this.gates = [];
    this.maxSpeed = 0;
    this.result = null;
  }

  /** Call once per simulation tick with the player's position and speed. Returns the result on finish. */
  update(x: number, z: number, speed: number): RouteResult | null {
    const inside = (c: CheckpointDef) => (x - c.x) ** 2 + (z - c.z) ** 2 <= c.radius * c.radius;
    if (this.phase === 'ready') {
      if (!inside(this.start)) {
        this.phase = 'running';
        this.ticks = 0;
      }
      return null;
    }
    if (this.phase !== 'running') return null;
    this.ticks++;
    if (speed > this.maxSpeed) this.maxSpeed = speed;
    for (const g of this.gateDefs) {
      if (!this.gates.includes(g.name) && inside(g)) this.gates.push(g.name);
    }
    if (inside(this.finish)) {
      this.phase = 'finished';
      const matched = this.routes.filter((r) => this.gates.includes(r.gate));
      this.result = {
        ticks: this.ticks,
        timeSec: this.ticks / this.tickRate,
        route: matched.length === 1 ? matched[0]!.name : matched.length > 1 ? 'mixed' : 'unknown',
        gates: [...this.gates],
        maxSpeed: this.maxSpeed,
      };
      return this.result;
    }
    return null;
  }

  get elapsedSec(): number {
    return this.ticks / this.tickRate;
  }
}
