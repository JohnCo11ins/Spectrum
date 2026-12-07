import { decodeInputs, encodeInputs } from '../movement/ghost.js';
import type { InputFrame } from '../movement/input.js';
import { MoveMode } from '../movement/movement.js';
import type { ArmorClass, ArmorMovement } from '../movement/params.js';
import { armorDef, type ActiveLoadout } from '../combat/armor.js';
import type { MoveWorld } from '../movement/world.js';
import { packPlayer, stepPlayer, unpackPlayer, type PlayerSim } from '../sim/player.js';

/** Something the server did to a player outside its inputs, at a given step. */
export interface ExternalChange {
  /** Number of steps already applied when this happened. */
  step: number;
  dvx: number;
  dvy: number;
  dvz: number;
  damage: number;
  /** Health restored (repair beam). */
  heal?: number;
  /** New flag-carrying state (0/1). */
  carry?: number;
}

/**
 * A server-side recording of one player's life: start state, every input the
 * server actually applied (including idle steps), and every external change
 * (knockback, damage). Replaying it reproduces the server's result exactly,
 * so a bug report can carry the inputs instead of a video.
 */
export interface InputRecording {
  version: 1;
  mapId: string;
  armor: ArmorClass;
  owner: number;
  tickRate: number;
  params: ArmorMovement;
  loadout?: ActiveLoadout;
  start: number[];
  frames: string;
  changes: ExternalChange[];
  end: number[];
  recordedAt: string;
  note?: string;
}

export class InputRecorder {
  private frames: InputFrame[] = [];
  private changes: ExternalChange[] = [];
  private start: number[] = [];

  constructor(
    readonly mapId: string,
    readonly armor: ArmorClass,
    readonly owner: number,
    readonly tickRate: number,
    readonly params: ArmorMovement,
    readonly loadout: ActiveLoadout | undefined,
    /** Frames kept before the recording restarts from the current state (2 minutes at 60 Hz). */
    private readonly maxFrames = 7200,
  ) {}

  begin(sim: PlayerSim): void {
    this.start = packPlayer(sim);
    this.frames = [];
    this.changes = [];
  }

  /** Call before each step with the state it starts from and the input applied. */
  step(sim: PlayerSim, f: InputFrame): void {
    if (this.frames.length >= this.maxFrames) this.begin(sim);
    this.frames.push(f);
  }

  change(c: Omit<ExternalChange, 'step'>): void {
    this.changes.push({ step: this.frames.length, ...c });
  }

  get length(): number {
    return this.frames.length;
  }

  finish(sim: PlayerSim, note?: string): InputRecording {
    return {
      version: 1,
      mapId: this.mapId,
      armor: this.armor,
      owner: this.owner,
      tickRate: this.tickRate,
      params: { ...this.params },
      ...(this.loadout ? { loadout: this.loadout } : {}),
      start: this.start,
      frames: encodeInputs(this.frames),
      changes: [...this.changes],
      end: packPlayer(sim),
      recordedAt: new Date().toISOString(),
      ...(note ? { note } : {}),
    };
  }
}

/**
 * Apply a server-side change to a player (shared by the server and the replayer,
 * so a recording reproduces it exactly): knockback, damage, death and the
 * respawn timer. Knocked upward off the ground counts as a launch.
 */
export function applyChange(
  sim: PlayerSim,
  c: Omit<ExternalChange, 'step'>,
  respawnTicks: number,
  maxHealth = Infinity,
): void {
  const m = sim.move;
  m.vx += c.dvx;
  m.vy += c.dvy;
  m.vz += c.dvz;
  if (c.dvy > 1 && m.grounded) {
    m.grounded = false;
    m.mode = MoveMode.Airborne;
  }
  if (c.damage > 0 && sim.combat.alive) {
    sim.combat.health -= c.damage;
    if (sim.combat.health <= 0) {
      sim.combat.health = 0;
      sim.combat.alive = false;
      sim.combat.respawnTicks = respawnTicks;
      sim.combat.carrying = 0;
    }
  }
  if (c.heal && sim.combat.alive)
    sim.combat.health = Math.min(maxHealth, sim.combat.health + c.heal);
  if (c.carry !== undefined && sim.combat.alive) sim.combat.carrying = c.carry;
}

/** Re-simulate a recording. Returns the final state; compare with `rec.end`. */
export function replayRecording(rec: InputRecording, world: MoveWorld): PlayerSim {
  const sim = unpackPlayer(rec.start);
  const frames = decodeInputs(rec.frames);
  const ctx = {
    params: rec.params,
    world,
    dt: 1 / rec.tickRate,
    owner: rec.owner,
    ...(rec.loadout ? { loadout: rec.loadout } : {}),
  };
  const { respawnTicks: respawn, health } = armorDef(rec.armor);
  let ci = 0;
  for (let i = 0; i <= frames.length; i++) {
    while (ci < rec.changes.length && rec.changes[ci]!.step === i)
      applyChange(sim, rec.changes[ci++]!, respawn, health);
    if (i < frames.length) stepPlayer(sim, frames[i]!, ctx, null);
  }
  return sim;
}
