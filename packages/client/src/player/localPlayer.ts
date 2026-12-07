import { Vector3 } from 'three';
import {
  FixedStep,
  INPUT_REDUNDANCY,
  Predictor,
  activeLoadout,
  armorDef,
  cloneMoveState,
  createPlayerSim,
  loadoutMovement,
  type ArmorMovement,
  type Loadout,
  type InputFrame,
  type MoveState,
  type MoveWorld,
  type SelfState,
  type Shot,
  type StepEvents,
  type VehicleState,
} from '@spectrum/core';

/** Corrections bigger than this snap instead of smoothing (m). */
const SNAP_DISTANCE = 6;
/** Visual correction half-life: most of an error disappears within ~100 ms. */
const CORRECTION_HALF_LIFE = 0.035;

export interface TickHooks {
  /** Called after every predicted tick with the input and the events it produced. */
  onTick?: (input: InputFrame, state: MoveState, events: StepEvents) => void;
  /** Shots our inputs fired this tick (predicted projectiles, muzzle effects). */
  onShots?: (shots: Shot[]) => void;
  /** Called after a respawn or other hard reset, with the new state. */
  onTeleport?: (state: MoveState) => void;
  /** Our class or loadout changed (a new life after a station or a pick while dead). */
  onLoadout?: (l: Loadout) => void;
}

/**
 * The player we control. Runs the shared movement code at a fixed 60 Hz on
 * our own inputs (client prediction), sends every input with the last few
 * repeated, and reconciles against the server's state in each snapshot.
 *
 * Rendering never touches the simulation: it reads `renderPosition`, which
 * interpolates between the last two ticks (silky motion at any frame rate)
 * and adds a decaying offset that hides small corrections.
 */
export class LocalPlayer {
  readonly predictor: Predictor;
  readonly clock: FixedStep;
  /** State before the latest tick, for render interpolation. */
  private prev: MoveState;
  /** Our driven vehicle before the latest tick (null on foot), and the drawn result. */
  private prevVeh: VehicleState | null = null;
  private readonly drawnVeh: VehicleState = {} as VehicleState;
  private recent: InputFrame[] = [];
  private life = -1;
  private readonly correction = new Vector3();
  /** Strongest events since the last frame (camera shake, audio). */
  frameEvents: StepEvents = noEvents();
  lastInput: InputFrame | null = null;
  lastCorrectionM = 0;
  /** Hide corrections by fading them out (flag net.Reconcile.Smoothing); off snaps. */
  smoothing = true;
  private readonly shots: Shot[] = [];
  /** Loadout the server will switch us to at life `life`. */
  private pendingLoadout: { loadout: Loadout; life: number } | null = null;
  loadout: Loadout;

  constructor(
    loadout: Loadout,
    world: MoveWorld,
    spawn: readonly [number, number, number],
    tickRate: number,
    owner: number,
    /** Sends input frames to the server; null when offline. */
    private readonly send: ((frames: readonly InputFrame[]) => void) | null,
    private readonly hooks: TickHooks = {},
    /** Own splash simulated in the sim (the server's welcome says so; always offline). */
    readonly selfSplash = false,
  ) {
    this.loadout = loadout;
    const params = loadoutMovement(loadout);
    const active = activeLoadout(loadout, selfSplash);
    const start = createPlayerSim(spawn, params, armorDef(loadout.armor).health, active);
    this.predictor = new Predictor(params, world, start, 1 / tickRate, owner);
    this.predictor.loadout = active;
    this.clock = new FixedStep(tickRate);
    this.prev = cloneMoveState(start.move);
  }

  get state(): MoveState {
    return this.predictor.state;
  }

  get params(): ArmorMovement {
    return this.predictor.params;
  }

  get maxHealth(): number {
    return armorDef(this.loadout.armor).health;
  }

  /** The server announced our loadout from life `life` on. */
  expectLoadout(loadout: Loadout, life: number): void {
    if (life === this.life) this.applyLoadout(loadout);
    else this.pendingLoadout = { loadout, life };
  }

  /** Switch prediction to a class and loadout (movement, health, weapons). */
  applyLoadout(l: Loadout): void {
    this.loadout = l;
    this.predictor.params = loadoutMovement(l);
    this.predictor.loadout = activeLoadout(l, this.selfSplash);
    this.hooks.onLoadout?.(l);
  }

  /** A new map: same player, new terrain and blocks. */
  setWorld(world: MoveWorld): void {
    this.predictor.world = world;
  }

  /** Swap movement parameters (offline tuning console only: the server would disagree). */
  setParams(p: ArmorMovement): void {
    this.predictor.params = p;
  }

  /** Advance real time; runs as many fixed ticks as are due. */
  update(dt: number, sample: () => InputFrame): void {
    this.frameEvents = noEvents();
    this.clock.advance(dt, () => {
      const f = sample();
      this.prev = cloneMoveState(this.predictor.state);
      const veh = this.predictor.sim.veh;
      this.prevVeh = veh ? { ...veh } : null;
      this.shots.length = 0;
      const e = this.predictor.apply(f, this.shots);
      if (this.shots.length) this.hooks.onShots?.(this.shots);
      this.lastInput = f;
      mergeEvents(this.frameEvents, e);
      if (this.send) {
        this.recent.push(f);
        if (this.recent.length > INPUT_REDUNDANCY) this.recent.shift();
        this.send(this.recent);
      }
      this.hooks.onTick?.(f, this.predictor.state, e);
    });
    this.correction.multiplyScalar(Math.pow(0.5, dt / CORRECTION_HALF_LIFE));
  }

  /** Reconcile with our authoritative state from a snapshot. */
  onServerState(me: SelfState): void {
    if (this.life === -1) {
      this.life = me.life; // first snapshot: our spawn state already matches
    } else if (me.life !== this.life) {
      this.life = me.life;
      if (this.pendingLoadout && this.pendingLoadout.life <= me.life) {
        this.applyLoadout(this.pendingLoadout.loadout);
        this.pendingLoadout = null;
      }
      this.teleport(me.s);
      return;
    }
    const before = this.state;
    const bx = before.px;
    const by = before.py;
    const bz = before.pz;
    const err = this.predictor.reconcile(me.s, me.ack);
    if (err === 0) return;
    this.lastCorrectionM = err;
    const s = this.state;
    const dx = bx - s.px;
    const dy = by - s.py;
    const dz = bz - s.pz;
    if (!this.smoothing || Math.hypot(dx, dy, dz) > SNAP_DISTANCE) {
      this.correction.set(0, 0, 0);
      this.prev = cloneMoveState(s);
      const veh = this.predictor.sim.veh;
      this.prevVeh = veh ? { ...veh } : null;
      return;
    }
    // Keep drawing where we were and fade the difference out.
    this.correction.x += dx;
    this.correction.y += dy;
    this.correction.z += dz;
    this.prev.px -= dx;
    this.prev.py -= dy;
    this.prev.pz -= dz;
    if (this.prevVeh) {
      this.prevVeh.px -= dx;
      this.prevVeh.py -= dy;
      this.prevVeh.pz -= dz;
    }
  }

  /** Jump to a server state with no smoothing (respawn). */
  teleport(packed: readonly number[]): void {
    this.predictor.reset(packed);
    this.prev = cloneMoveState(this.state);
    this.prevVeh = null;
    this.correction.set(0, 0, 0);
    this.hooks.onTeleport?.(this.state);
  }

  /** Offline respawn. */
  resetTo(spawn: readonly [number, number, number]): void {
    const sim = createPlayerSim(
      spawn,
      this.params,
      this.maxHealth,
      activeLoadout(this.loadout, this.selfSplash),
    );
    sim.combat.shots = this.predictor.sim.combat.shots;
    this.predictor.sim = sim;
    const s = sim.move;
    this.prev = cloneMoveState(s);
    this.correction.set(0, 0, 0);
    this.hooks.onTeleport?.(s);
  }

  /** Feet position for this frame: interpolated between ticks plus the fading correction. */
  renderPosition(out: Vector3): Vector3 {
    const a = this.clock.alpha;
    const p = this.prev;
    const s = this.state;
    return out
      .set(p.px + (s.px - p.px) * a, p.py + (s.py - p.py) * a, p.pz + (s.pz - p.pz) * a)
      .add(this.correction);
  }

  /**
   * The vehicle we drive as drawn this frame: interpolated between ticks like
   * our feet, with the same fading correction. Null when not driving.
   */
  renderVehicle(): VehicleState | null {
    const s = this.predictor.sim.veh;
    if (!s) return null;
    const p = this.prevVeh && this.prevVeh.kind === s.kind ? this.prevVeh : s;
    const a = this.clock.alpha;
    const d = Object.assign(this.drawnVeh, s);
    const c = this.correction;
    d.px = p.px + (s.px - p.px) * a + c.x;
    d.py = p.py + (s.py - p.py) * a + c.y;
    d.pz = p.pz + (s.pz - p.pz) * a + c.z;
    d.vx = p.vx + (s.vx - p.vx) * a;
    d.vy = p.vy + (s.vy - p.vy) * a;
    d.vz = p.vz + (s.vz - p.vz) * a;
    d.yaw = p.yaw + wrap(s.yaw - p.yaw) * a;
    d.pitch = p.pitch + (s.pitch - p.pitch) * a;
    d.roll = p.roll + wrap(s.roll - p.roll) * a;
    return d;
  }

  renderVelocity(out: Vector3): Vector3 {
    const a = this.clock.alpha;
    const p = this.prev;
    const s = this.state;
    return out.set(p.vx + (s.vx - p.vx) * a, p.vy + (s.vy - p.vy) * a, p.vz + (s.vz - p.vz) * a);
  }
}

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

function noEvents(): StepEvents {
  return {
    landed: false,
    impactSpeed: 0,
    speedLost: 0,
    jumped: false,
    launched: false,
    hitBox: false,
  };
}

function mergeEvents(into: StepEvents, e: StepEvents): void {
  into.landed ||= e.landed;
  into.impactSpeed = Math.max(into.impactSpeed, e.impactSpeed);
  into.speedLost = Math.max(into.speedLost, e.speedLost);
  into.jumped ||= e.jumped;
  into.launched ||= e.launched;
  into.hitBox ||= e.hitBox;
}
