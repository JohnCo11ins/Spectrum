import {
  COMBAT_PACKED_LENGTH,
  packCombat,
  stepCombat,
  unpackCombat,
  createCombatState,
  type CombatState,
  type Shot,
} from '../combat/combat.js';
import { DEFAULT_ACTIVE_LOADOUT } from '../combat/combat.js';
import { REGEN_DELAY_TICKS, damageTaken, type ActiveLoadout } from '../combat/armor.js';
import {
  splash,
  spawnProjectile,
  stepProjectile,
  type Projectile,
  type Target,
} from '../combat/projectiles.js';
import { WEAPONS, WeaponKind } from '../combat/weapons.js';
import { carrierMovement } from '../game/rules.js';
import type { InputFrame } from '../movement/input.js';
import {
  MoveMode,
  createMoveState,
  packState,
  stepMovement,
  unpackState,
  type MoveState,
  type StepEvents,
} from '../movement/movement.js';
import type { ArmorMovement } from '../movement/params.js';
import type { MoveWorld } from '../movement/world.js';
import { Btn, inputSlot, withSlot } from '../movement/input.js';
import {
  VEHICLE_PACKED_LENGTH,
  VEHICLES,
  exitPosition,
  packVehicle,
  seatPosition,
  stepVehicle,
  unpackVehicle,
  type VehicleShot,
  type VehicleState,
  type VehicleStepEvents,
} from '../vehicles/vehicle.js';
import { vehicleGun } from '../vehicles/guns.js';

/** Everything simulated per player from inputs: movement plus combat (cooldowns, shots). */
export interface PlayerSim {
  move: MoveState;
  combat: CombatState;
  /**
   * The player's own explosive shots still in flight, flown inside the sim
   * for self-splash (only with `loadout.self`). Their splash hits only this
   * player; the server's own copy of each shot hits everyone else.
   */
  own: Projectile[];
  /** Vehicle seat: which vehicle and seat, and the button edges that drive enter/exit. */
  seat: SeatState;
  /**
   * The vehicle this player drives (seat 0), simulated inside the player's own
   * step so the driver predicts it. On the server it is the vehicle's own state
   * object; null when on foot or riding in another seat.
   */
  veh: VehicleState | null;
}

export interface SeatState {
  /** Vehicle id, -1 on foot. */
  vid: number;
  /** Seat index (0: driver). */
  slot: number;
  /** Use button last step (edge detection). */
  useHeld: number;
  /** Loadout slot bits last step: a change while seated asks for that seat. */
  slotHeld: number;
}

export const SEAT_PACKED_LENGTH = 4;
const emptySeat = (): SeatState => ({ vid: -1, slot: 0, useHeld: 0, slotHeld: 0 });

export interface PlayerCtx {
  params: ArmorMovement;
  world: MoveWorld;
  dt: number;
  owner: number;
  loadout?: ActiveLoadout;
}

/** The sim's own splash landed on its player this step. */
export interface SelfHit {
  weapon: number;
  /** Damage after armor. */
  damage: number;
  x: number;
  y: number;
  z: number;
}

export interface PlayerStepEvents extends StepEvents {
  selfHits: SelfHit[] | null;
  /** Use pressed while not driving: the server tries to seat the player (or let a rider out). */
  useRequest: boolean;
  /** A loadout slot key pressed while seated: the server tries to move the player to that seat. */
  seatRequest: number;
  /** The driver left (Use, or died): the vehicle goes on unpiloted. */
  leftVehicle: VehicleState | null;
  vehicle: VehicleStepEvents | null;
}

/** Something the server did to a player outside its inputs. */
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
  /** Energy drained (EMP). */
  drain?: number;
  /** Damage to the vehicle this player drives (after the vehicle's armor). */
  vehDamage?: number;
}

export const MOVE_PACKED_LENGTH = 14;
/**
 * Packed length on the wire: movement and combat. Own shots in flight are not
 * sent (each side flies its own copy from the same shot); `packPlayer(sim, true)`
 * appends them (a count, then 9 numbers each) for recordings and tests.
 */
export const PLAYER_PACKED_LENGTH = MOVE_PACKED_LENGTH + COMBAT_PACKED_LENGTH + SEAT_PACKED_LENGTH;
/** Where the driven vehicle starts in a packed player (present only while driving). */
export const VEHICLE_PACKED_AT = PLAYER_PACKED_LENGTH;
const OWN_PACKED = 9;
/** Own shots tracked at once (a full magazine of discs in the air). */
export const MAX_OWN_SHOTS = 8;

export function createPlayerSim(
  spawn: readonly [number, number, number],
  params: ArmorMovement,
  health: number,
  loadout: ActiveLoadout = DEFAULT_ACTIVE_LOADOUT,
): PlayerSim {
  return {
    move: createMoveState(spawn[0], spawn[1], spawn[2], params),
    combat: createCombatState(health, loadout),
    own: [],
    seat: emptySeat(),
    veh: null,
  };
}

/** Shots that can splash their own shooter. */
const splashesSelf = (weapon: number) => {
  const d = WEAPONS[weapon]!;
  return (
    d.kind === WeaponKind.Projectile &&
    d.splashRadius > 0 &&
    (d.selfDamageScale > 0 || d.selfKnockbackScale > 0)
  );
};

const NO_TARGETS: readonly Target[] = [];

/** One tick of a player: movement, then combat, then own shots. Dead players drift with no input. */
export function stepPlayer(
  sim: PlayerSim,
  input: InputFrame,
  ctx: PlayerCtx,
  shots: Shot[] | null,
): PlayerStepEvents {
  const f = sim.combat.alive ? input : { ...input, moveX: 0, moveY: 0, buttons: 0 };
  const params = sim.combat.carrying ? carrierMovement(ctx.params) : ctx.params;
  const seat = sim.seat;
  const useHeld = (f.buttons & Btn.Use) !== 0 ? 1 : 0;
  const usePressed = useHeld === 1 && seat.useHeld === 0;
  seat.useHeld = useHeld;
  const slotBits = inputSlot(f.buttons);
  const slotChanged = slotBits !== seat.slotHeld;
  seat.slotHeld = slotBits;
  if (seat.vid >= 0) return stepSeated(sim, f, ctx, params, shots, usePressed, slotChanged);
  const e = stepMovement(sim.move, f, params, ctx.world, ctx.dt) as PlayerStepEvents;
  e.selfHits = null;
  e.useRequest = usePressed && sim.combat.alive;
  e.seatRequest = -1;
  e.leftVehicle = null;
  e.vehicle = null;
  const self = ctx.loadout?.self;
  // Shots already in the air move first: a shot fired this step starts flying next step,
  // like the server's copy (spawned after the shooter's step, age 0).
  if (self && sim.own.length) e.selfHits = stepOwnShots(sim, ctx, self);
  const fired: Shot[] | null = self ? [] : shots;
  stepCombat(
    sim.combat,
    sim.move,
    f,
    params,
    ctx.owner,
    fired,
    ctx.loadout ?? DEFAULT_ACTIVE_LOADOUT,
  );
  if (self && fired) {
    for (const s of fired) {
      if (splashesSelf(s.weapon) && sim.own.length < MAX_OWN_SHOTS)
        sim.own.push(spawnProjectile(s));
      shots?.push(s);
    }
  }
  return e;
}

const NO_EVENTS = (): PlayerStepEvents => ({
  landed: false,
  impactSpeed: 0,
  speedLost: 0,
  jumped: false,
  launched: false,
  hitBox: false,
  selfHits: null,
  useRequest: false,
  seatRequest: -1,
  leftVehicle: null,
  vehicle: null,
});

/**
 * A seated step. The driver steps the vehicle from its input and sits in it;
 * Use (or death) gets out, predicted exactly. Other seats are placed by the
 * server each tick (their vehicle belongs to its driver), so their step only
 * keeps the combat timers going and reports Use and seat keys.
 */
function stepSeated(
  sim: PlayerSim,
  f: InputFrame,
  ctx: PlayerCtx,
  params: ArmorMovement,
  shots: Shot[] | null,
  usePressed: boolean,
  slotChanged: boolean,
): PlayerStepEvents {
  const e = NO_EVENTS();
  // Weapons stay holstered: no firing, no switching (the slot keys pick seats).
  const holstered: InputFrame = { ...f, buttons: withSlot(0, sim.combat.slot) };
  const v = sim.veh;
  if (v && sim.seat.slot === 0) {
    if (usePressed || !sim.combat.alive || v.health <= 0) {
      leaveVehicle(sim, v);
      e.leftVehicle = v;
    } else {
      const gun = vehicleGun(v.kind);
      const muzzles: VehicleShot[] | null = shots ? [] : null;
      e.vehicle = stepVehicle(
        v,
        f,
        ctx.world,
        ctx.dt,
        muzzles,
        gun >= 0 ? WEAPONS[gun]!.refireTicks : 0,
      );
      if (e.vehicle.fired) sim.combat.shots = (sim.combat.shots + 1) & 0xffff;
      if (muzzles && shots)
        for (const m of muzzles) shots.push(vehicleShot(m, v, gun, ctx.owner, sim.combat.shots));
      sitIn(sim, v, 0);
    }
  } else {
    e.useRequest = usePressed && sim.combat.alive;
  }
  if (slotChanged && sim.seat.vid >= 0) e.seatRequest = sim.seat.slotHeld;
  stepCombat(
    sim.combat,
    sim.move,
    holstered,
    params,
    ctx.owner,
    null,
    ctx.loadout ?? DEFAULT_ACTIVE_LOADOUT,
  );
  return e;
}

function vehicleShot(
  m: VehicleShot,
  v: VehicleState,
  weapon: number,
  owner: number,
  counter: number,
): Shot {
  const def = WEAPONS[weapon]!;
  const k = def.inheritance;
  return {
    owner,
    counter,
    weapon,
    ox: m.ox,
    oy: m.oy,
    oz: m.oz,
    dx: m.dx,
    dy: m.dy,
    dz: m.dz,
    vx: m.dx * def.projectileSpeed + v.vx * k,
    vy: m.dy * def.projectileSpeed + v.vy * k,
    vz: m.dz * def.projectileSpeed + v.vz * k,
  };
}

/** Put a rider at a seat of a vehicle, moving with it. */
export function sitIn(sim: PlayerSim, v: VehicleState, seat: number): void {
  const m = sim.move;
  const p = seatPosition(v, seat);
  m.px = p.x;
  m.py = p.y;
  m.pz = p.z;
  m.vx = v.vx;
  m.vy = v.vy;
  m.vz = v.vz;
  m.grounded = false;
  m.mode = MoveMode.Airborne;
  m.airTime = 0;
}

/** Get out of a vehicle: beside it, or ejected above it when it is fast or airborne. */
export function leaveVehicle(sim: PlayerSim, v: VehicleState): void {
  const out = exitPosition(v, sim.seat.slot);
  const m = sim.move;
  m.px = out.x;
  m.py = out.y;
  m.pz = out.z;
  m.vx = out.vx;
  m.vy = out.vy;
  m.vz = out.vz;
  m.grounded = false;
  m.mode = MoveMode.Airborne;
  sim.seat.vid = -1;
  sim.seat.slot = 0;
  sim.veh = null;
}

/** Seat a player (server): as driver they carry the vehicle's state in their own sim. */
export function enterVehicle(sim: PlayerSim, vid: number, v: VehicleState, seat: number): void {
  sim.seat.vid = vid;
  sim.seat.slot = seat;
  sim.veh = seat === 0 ? v : null;
  sitIn(sim, v, seat);
}

/** True if the vehicle kind has this seat. */
export const hasSeat = (kind: number, seat: number) => seat >= 0 && seat < VEHICLES[kind]!.seats;

function stepOwnShots(
  sim: PlayerSim,
  ctx: PlayerCtx,
  self: NonNullable<ActiveLoadout['self']>,
): SelfHit[] | null {
  let hits: SelfHit[] | null = null;
  const m = sim.move;
  for (const p of sim.own) {
    const hit = stepProjectile(p, ctx.world, NO_TARGETS, ctx.dt);
    if (!hit || hit.expired) continue;
    const me: Target = {
      id: ctx.owner,
      x: m.px,
      y: m.py,
      z: m.pz,
      radius: ctx.params.radius,
      height: ctx.params.height,
      alive: sim.combat.alive,
      mass: ctx.params.mass,
    };
    for (const d of splash(hit, [me])) {
      const def = WEAPONS[p.weapon]!;
      const damage = d.damage * damageTaken(self.armor, def.damageType, self.pack);
      applyChange(
        sim,
        { dvx: d.dvx, dvy: d.dvy, dvz: d.dvz, damage, ...(d.drain > 0 ? { drain: d.drain } : {}) },
        self.respawnTicks,
        self.maxHealth,
      );
      (hits ??= []).push({ weapon: p.weapon, damage, x: hit.x, y: hit.y, z: hit.z });
    }
  }
  sim.own = sim.own.filter((p) => p.alive);
  return hits;
}

/**
 * Apply a server-side change to a player (shared by the server, the replayer
 * and self-splash, so all of them reproduce it exactly): knockback, damage,
 * death and the respawn timer. Knocked upward off the ground counts as a launch.
 */
export function applyChange(
  sim: PlayerSim,
  c: Omit<ExternalChange, 'step'>,
  respawnTicks: number,
  maxHealth = Infinity,
): void {
  const m = sim.move;
  if (sim.veh) {
    // A driver's knockback moves the vehicle, scaled by its weight.
    const k = 100 / VEHICLES[sim.veh.kind]!.mass;
    sim.veh.vx += c.dvx * k;
    sim.veh.vy += c.dvy * k;
    sim.veh.vz += c.dvz * k;
  } else if (sim.seat.vid < 0) {
    m.vx += c.dvx;
    m.vy += c.dvy;
    m.vz += c.dvz;
  }
  if (c.dvy > 1 && m.grounded && sim.seat.vid < 0) {
    m.grounded = false;
    m.mode = MoveMode.Airborne;
  }
  if (c.damage > 0 && sim.combat.alive) {
    sim.combat.health -= c.damage;
    sim.combat.regenDelay = REGEN_DELAY_TICKS;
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
  if (c.drain) m.energy = Math.max(0, m.energy - c.drain);
  if (c.vehDamage && sim.veh) {
    // Negative: repaired, up to full.
    const max = VEHICLES[sim.veh.kind]!.health;
    sim.veh.health = Math.max(0, Math.min(max, sim.veh.health - c.vehDamage));
  }
}

/** Movement and combat; with `withOwn`, then the own shots in flight. */
export function packPlayer(sim: PlayerSim, withOwn = false): number[] {
  const s = sim.seat;
  const out = [
    ...packState(sim.move),
    ...packCombat(sim.combat),
    s.vid,
    s.slot,
    s.useHeld,
    s.slotHeld,
  ];
  if (sim.veh) out.push(...packVehicle(sim.veh));
  if (!withOwn) return out;
  out.push(sim.own.length);
  for (const p of sim.own) out.push(p.id, p.weapon, p.age, p.x, p.y, p.z, p.vx, p.vy, p.vz);
  return out;
}

export const cloneOwn = (own: readonly Projectile[]): Projectile[] => own.map((p) => ({ ...p }));

export function unpackPlayer(a: readonly number[]): PlayerSim {
  const seatAt = MOVE_PACKED_LENGTH + COMBAT_PACKED_LENGTH;
  const seat: SeatState = {
    vid: a[seatAt] ?? -1,
    slot: a[seatAt + 1] ?? 0,
    useHeld: a[seatAt + 2] ?? 0,
    slotHeld: a[seatAt + 3] ?? 0,
  };
  const driving = seat.vid >= 0 && seat.slot === 0;
  const veh = driving
    ? unpackVehicle(a.slice(VEHICLE_PACKED_AT, VEHICLE_PACKED_AT + VEHICLE_PACKED_LENGTH))
    : null;
  const at = VEHICLE_PACKED_AT + (veh ? VEHICLE_PACKED_LENGTH : 0);
  const n = Math.min(MAX_OWN_SHOTS, a[at] ?? 0);
  const own: Projectile[] = [];
  for (let i = 0; i < n; i++) {
    const o = at + 1 + i * OWN_PACKED;
    const id = a[o]!;
    own.push({
      id,
      owner: Math.floor(id / 65536),
      weapon: a[o + 1]!,
      age: a[o + 2]!,
      x: a[o + 3]!,
      y: a[o + 4]!,
      z: a[o + 5]!,
      vx: a[o + 6]!,
      vy: a[o + 7]!,
      vz: a[o + 8]!,
      alive: true,
    });
  }
  return {
    move: unpackState(a.slice(0, MOVE_PACKED_LENGTH)),
    combat: unpackCombat(a.slice(MOVE_PACKED_LENGTH, seatAt)),
    own,
    seat,
    veh,
  };
}

export function clonePlayer(sim: PlayerSim): PlayerSim {
  return {
    move: { ...sim.move },
    combat: { ...sim.combat },
    own: cloneOwn(sim.own),
    seat: { ...sim.seat },
    veh: sim.veh ? { ...sim.veh } : null,
  };
}
