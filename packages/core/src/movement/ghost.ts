import { INPUT_FRAME_BYTES, readInput, writeInput, type InputFrame } from './input.js';
import {
  createMoveState,
  packState,
  stepMovement,
  unpackState,
  type MoveState,
} from './movement.js';
import type { ArmorClass, ArmorMovement } from './params.js';
import type { MoveWorld } from './world.js';

/**
 * A ghost is a recorded run: the start state, the parameters, and every input
 * frame. Because movement is deterministic, replaying the inputs reproduces
 * the run exactly, so a ghost file is tiny (9 bytes per tick).
 */
export interface Ghost {
  version: 1;
  mapId: string;
  armor: ArmorClass;
  tickRate: number;
  params: ArmorMovement;
  start: number[];
  /** Base64 of packed 9-byte input frames. */
  inputs: string;
  /** Optional result metadata. */
  label?: string;
  timeSec?: number;
  recordedAt?: string;
}

export function encodeInputs(frames: readonly InputFrame[]): string {
  const buf = new Uint8Array(frames.length * INPUT_FRAME_BYTES);
  const view = new DataView(buf.buffer);
  frames.forEach((f, i) => writeInput(view, i * INPUT_FRAME_BYTES, f));
  let bin = '';
  for (let i = 0; i < buf.length; i++) bin += String.fromCharCode(buf[i]!);
  return btoa(bin);
}

export function decodeInputs(b64: string): InputFrame[] {
  const bin = atob(b64);
  if (bin.length % INPUT_FRAME_BYTES !== 0) throw new Error('ghost: corrupt input stream');
  const buf = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
  const view = new DataView(buf.buffer);
  const out: InputFrame[] = [];
  for (let o = 0; o < buf.length; o += INPUT_FRAME_BYTES) out.push(readInput(view, o));
  return out;
}

export class GhostRecorder {
  private frames: InputFrame[] = [];
  private start: number[];

  constructor(
    readonly mapId: string,
    readonly armor: ArmorClass,
    readonly params: ArmorMovement,
    readonly tickRate: number,
    startState: MoveState,
  ) {
    this.start = packState(startState);
  }

  push(f: InputFrame): void {
    this.frames.push({ ...f });
  }

  get length(): number {
    return this.frames.length;
  }

  finish(meta: { label?: string; timeSec?: number } = {}): Ghost {
    return {
      version: 1,
      mapId: this.mapId,
      armor: this.armor,
      tickRate: this.tickRate,
      params: { ...this.params },
      start: this.start,
      inputs: encodeInputs(this.frames),
      recordedAt: new Date().toISOString(),
      ...meta,
    };
  }
}

/** Replays a ghost tick by tick. */
export class GhostPlayer {
  readonly frames: InputFrame[];
  readonly state: MoveState;
  tick = 0;

  constructor(
    readonly ghost: Ghost,
    private readonly world: MoveWorld,
  ) {
    if (ghost.version !== 1) throw new Error(`ghost: unsupported version ${ghost.version}`);
    this.frames = decodeInputs(ghost.inputs);
    this.state = unpackState(ghost.start);
  }

  get done(): boolean {
    return this.tick >= this.frames.length;
  }

  /** Advance one tick; returns false when finished. */
  step(): boolean {
    const f = this.frames[this.tick];
    if (!f) return false;
    stepMovement(this.state, f, this.ghost.params, this.world, 1 / this.ghost.tickRate);
    this.tick++;
    return true;
  }
}

/** Run a whole input sequence from a start state (used by replay tests). */
export function simulate(
  start: MoveState,
  frames: readonly InputFrame[],
  params: ArmorMovement,
  world: MoveWorld,
  dt: number,
): MoveState {
  const s = { ...start };
  for (const f of frames) stepMovement(s, f, params, world, dt);
  return s;
}

export { createMoveState };
