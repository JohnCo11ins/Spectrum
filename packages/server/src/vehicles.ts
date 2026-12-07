import {
  ENTER_RANGE,
  NET_SEATS,
  SEATS,
  SeatRole,
  StructureKind,
  VEHICLES,
  VEHICLE_FLAGS,
  VEHICLE_FLARE_BASE,
  VEHICLE_ID_BASE,
  VEHICLE_NAMES,
  WEAPONS,
  createVehicle,
  enterVehicle,
  gunnerGun,
  hasSeat,
  leaveVehicle,
  quantizeVehicleAngle,
  quantizeYaw,
  seatPosition,
  sitIn,
  stepVehicle,
  vehicleDamage,
  viewDir,
  weaponId,
  type ExternalChange,
  type Flags,
  type GameEvent,
  type InputFrame,
  type MoveWorld,
  type NetVehicle,
  type PlayerSim,
  type Shot,
  type Structure,
  type Target,
  type VehicleState,
} from '@spectrum/core';

/** A vehicle in the match. Its state object is shared with the driver's sim while driven. */
export interface Vehicle {
  id: number;
  team: 0 | 1;
  state: VehicleState;
  /** Player id per seat, -1 empty. */
  seats: number[];
  /** The Launch Pad it came from (structure id), -1 for none. */
  pad: number;
  /** Who hit it last (kill credit when it blows up), and who drove it last. */
  lastHitBy: number;
  lastDriver: number;
  /** Ticks left as a wreck; 0 while it works. */
  wreckTicks: number;
  /** Ticks with nobody aboard, away from its pad. */
  emptyTicks: number;
  gunCooldown: number;
  boosting: boolean;
}

/** A player as the vehicle system sees them. */
export interface Rider {
  id: number;
  team: 0 | 1;
  sim: PlayerSim;
  input: InputFrame;
  radius: number;
  height: number;
  mass: number;
}

/** What the vehicle system needs from the server around it. */
export interface VehicleHost {
  readonly tickRate: number;
  world(): MoveWorld;
  rider(id: number): Rider | null;
  riders(): Rider[];
  /** A seat changed for this player: restart their recording. */
  seated(id: number): void;
  /** Apply a change to a driver (vehicle damage), recorded for replays. */
  change(id: number, c: Omit<ExternalChange, 'step'>): void;
  damagePlayer(
    attacker: number,
    victim: number,
    weapon: number,
    dmg: number,
    dvx: number,
    dvy: number,
    dvz: number,
  ): void;
  /** A wreck's explosion: splash from `owner` at a point. */
  blast(owner: number, weapon: number, x: number, y: number, z: number): void;
  fire(shooter: number, shot: Shot): void;
  event(e: GameEvent): void;
}

/** Victims are hit by a vehicle at most this often (ticks): one hit per pass. */
const ROADKILL_REPEAT_TICKS = 30;
/** An empty vehicle this close to its pad is parked, not abandoned (m). */
const PARKED_RANGE = 15;
/** Vehicles spawn this high above the pad (m). */
const PAD_LIFT = 0.6;
/** Another vehicle within this distance of the pad blocks a new one (m). */
const PAD_CLEARANCE = 6;

const ROADKILL = weaponId('Roadkill');
const BLAST = weaponId('VehicleBlast');

/**
 * Vehicles on the server (Sprint 7): Launch Pad requests with team limits,
 * cooldowns and generator power; seats (enter, exit, switch, ejection);
 * unpiloted vehicles; the gunner seat; roadkills; damage, wrecks and their
 * blast; snapshot rows. Driven vehicles move inside their driver's player
 * step (predicted); everything here is server-only.
 */
export class VehicleSystem {
  readonly vehicles = new Map<number, Vehicle>();
  private nextId = 0;
  private cooldownUntil: [number[], number[]] = [[], []];
  private roadkillAt = new Map<number, number>();
  private tick = 0;
  readonly counters = { spawned: 0, destroyed: 0, roadkills: 0 };

  constructor(private readonly host: VehicleHost) {}

  clear(): void {
    this.vehicles.clear();
    this.cooldownUntil = [[], []];
    this.roadkillAt.clear();
  }

  // ------------------------------------------------------------ pads

  /** Why this player can't have a vehicle of this kind now, or null. */
  refuse(r: Rider, kind: number, pad: Structure | null, flags: Flags): string | null {
    const def = VEHICLES[kind];
    const name = VEHICLE_NAMES[kind];
    if (!def || !name) return 'no such vehicle';
    if (!flags.get(VEHICLE_FLAGS[kind]!.name)) return `${name} is disabled on this server`;
    if (!r.sim.combat.alive) return 'dead';
    if (r.sim.seat.vid >= 0) return 'already in a vehicle';
    if (r.sim.combat.carrying) return 'flag carriers cannot take vehicles';
    if (!pad || pad.kind !== StructureKind.LaunchPad || pad.team !== r.team)
      return 'stand on your Launch Pad';
    if (!pad.online) return 'Launch Pad destroyed';
    if (!pad.powered) return 'Launch Pad has no power';
    const alive = [...this.vehicles.values()].filter(
      (v) => v.team === r.team && v.state.kind === kind && v.wreckTicks === 0,
    ).length;
    if (alive >= def.teamLimit) return `team limit: ${def.teamLimit} ${name}`;
    const until = this.cooldownUntil[r.team][kind] ?? 0;
    if (this.tick < until)
      return `${name} ready in ${Math.ceil((until - this.tick) / this.host.tickRate)} s`;
    for (const v of this.vehicles.values())
      if (Math.hypot(v.state.px - pad.x, v.state.pz - pad.z) < PAD_CLEARANCE) return 'pad occupied';
    return null;
  }

  /** Spawn a vehicle on the pad and seat the player as its driver. */
  spawn(r: Rider, kind: number, pad: Structure): Vehicle {
    const def = VEHICLES[kind]!;
    const v: Vehicle = {
      id: this.nextId++ & 0xffff,
      team: r.team,
      state: createVehicle(kind, pad.x, pad.y + PAD_LIFT, pad.z, pad.yaw),
      seats: Array.from({ length: def.seats }, () => -1),
      pad: pad.id,
      lastHitBy: -1,
      lastDriver: r.id,
      wreckTicks: 0,
      emptyTicks: 0,
      gunCooldown: 0,
      boosting: false,
    };
    this.vehicles.set(v.id, v);
    this.cooldownUntil[r.team][kind] =
      this.tick + Math.round(def.padCooldownSeconds * this.host.tickRate);
    this.counters.spawned++;
    this.host.event({ k: 'vehicle', id: v.id, kind, action: 'spawn', by: r.id });
    this.seat(r, v, 0);
    return v;
  }

  // ------------------------------------------------------------ seats

  /** The vehicle a player sits in, if any. */
  vehicleOf(id: number): Vehicle | undefined {
    const r = this.host.rider(id);
    return r && r.sim.seat.vid >= 0 ? this.vehicles.get(r.sim.seat.vid) : undefined;
  }

  /** Use pressed (not driving): a rider gets out; someone on foot gets into the nearest vehicle. */
  use(r: Rider): boolean {
    if (r.sim.seat.vid >= 0) {
      const v = this.vehicles.get(r.sim.seat.vid);
      if (v) this.unseat(r, v);
      else this.forceOut(r);
      return true;
    }
    if (!r.sim.combat.alive || r.sim.combat.carrying) return false;
    const m = r.sim.move;
    let best: Vehicle | null = null;
    let bestD = Infinity;
    for (const v of this.vehicles.values()) {
      if (v.team !== r.team || v.wreckTicks > 0 || !v.seats.includes(-1)) continue;
      const d = VEHICLES[v.state.kind]!;
      const dist = Math.hypot(
        v.state.px - m.px,
        v.state.py + d.height / 2 - m.py,
        v.state.pz - m.pz,
      );
      if (dist < d.radius + d.length / 2 + ENTER_RANGE && dist < bestD) {
        best = v;
        bestD = dist;
      }
    }
    if (!best) return false;
    // The pilot's seat first, then the gunner's, then the benches.
    this.seat(r, best, best.seats.indexOf(-1));
    return true;
  }

  /** A seat key while seated: move to that seat if it is free. */
  switchSeat(r: Rider, seat: number): boolean {
    const v = this.vehicles.get(r.sim.seat.vid);
    if (!v || v.wreckTicks > 0 || !hasSeat(v.state.kind, seat) || v.seats[seat] !== -1)
      return false;
    v.seats[r.sim.seat.slot] = -1;
    if (r.sim.seat.slot === 0) r.sim.veh = null;
    this.seat(r, v, seat);
    return true;
  }

  private seat(r: Rider, v: Vehicle, seat: number): void {
    v.seats[seat] = r.id;
    if (seat === 0) v.lastDriver = r.id;
    v.emptyTicks = 0;
    enterVehicle(r.sim, v.id, v.state, seat);
    this.host.seated(r.id);
    this.host.event({ k: 'seat', id: r.id, vehicle: v.id, seat });
  }

  private unseat(r: Rider, v: Vehicle): void {
    const slot = r.sim.seat.slot;
    if (v.seats[slot] === r.id) v.seats[slot] = -1;
    leaveVehicle(r.sim, v.state);
    this.host.seated(r.id);
    this.host.event({ k: 'seat', id: r.id, vehicle: v.id, seat: -1 });
  }

  /** A seat that points at a vehicle that is gone: back on foot where they are. */
  private forceOut(r: Rider): void {
    r.sim.seat.vid = -1;
    r.sim.seat.slot = 0;
    r.sim.veh = null;
    this.host.seated(r.id);
  }

  /** The driver's own step took them out (Use, death or a dead vehicle). */
  driverLeft(id: number, state: VehicleState): void {
    for (const v of this.vehicles.values()) {
      if (v.state !== state) continue;
      if (v.seats[0] === id) v.seats[0] = -1;
      this.host.event({ k: 'seat', id, vehicle: v.id, seat: -1 });
      this.host.seated(id);
    }
  }

  /** A player respawned, changed loadout or left: free their seat (no exit placement). */
  release(id: number): void {
    for (const v of this.vehicles.values()) {
      const i = v.seats.indexOf(id);
      if (i >= 0) v.seats[i] = -1;
    }
  }

  // ------------------------------------------------------------ tick

  step(tick: number, dt: number): void {
    this.tick = tick;
    const world = this.host.world();
    for (const v of this.vehicles.values()) {
      const d = VEHICLES[v.state.kind]!;
      // Seats whose riders died, left or were moved elsewhere are free again.
      for (let i = 0; i < v.seats.length; i++) {
        const id = v.seats[i]!;
        if (id < 0) continue;
        const r = this.host.rider(id);
        if (!r || r.sim.seat.vid !== v.id || r.sim.seat.slot !== i) v.seats[i] = -1;
        else if (!r.sim.combat.alive && i > 0) this.unseat(r, v);
      }
      const driver = v.seats[0]! >= 0 ? this.host.rider(v.seats[0]!) : null;
      if (driver && driver.sim.veh !== v.state) {
        // The driver's sim no longer holds this vehicle (respawned): it goes on alone.
        v.seats[0] = -1;
      }
      if (v.seats[0] === -1) {
        const e = stepVehicle(v.state, null, world, dt, null, 0);
        if (e.crashDamage > 0 && v.lastHitBy < 0) v.lastHitBy = v.lastDriver;
        v.boosting = false;
      } else {
        v.boosting = !!driver && (driver.input.buttons & 4) !== 0 && v.state.energy > 0;
      }
      if (v.wreckTicks > 0) {
        if (--v.wreckTicks === 0) this.vehicles.delete(v.id);
        continue;
      }
      // Riders who are not driving sit where their seat is now.
      for (let i = 1; i < v.seats.length; i++) {
        const r = v.seats[i]! >= 0 ? this.host.rider(v.seats[i]!) : null;
        if (r) sitIn(r.sim, v.state, i);
      }
      this.gunner(v);
      this.roadkills(v, driver, d.roadkillSpeed, d.roadkillDamagePerMps, d.radius, d.height);
      if (v.state.health <= 0) {
        this.destroy(v);
        continue;
      }
      // Empty and away from its pad: removed after a while.
      const pad = this.padPos(v);
      const parked = pad && Math.hypot(v.state.px - pad[0], v.state.pz - pad[1]) < PARKED_RANGE;
      if (v.seats.every((s) => s < 0) && !parked) {
        if (++v.emptyTicks > d.abandonSeconds * this.host.tickRate) this.vehicles.delete(v.id);
      } else v.emptyTicks = 0;
    }
  }

  private padPos(v: Vehicle): [number, number] | null {
    return v.pad >= 0 ? (this.padLookup?.(v.pad) ?? null) : null;
  }

  /** Where a pad stands (set by the server: structures live in the CTF game). */
  padLookup: ((id: number) => [number, number] | null) | null = null;

  /** The gunner seat fires the vehicle's turret along the gunner's view. */
  private gunner(v: Vehicle): void {
    if (v.gunCooldown > 0) v.gunCooldown--;
    const gun = gunnerGun(v.state.kind);
    if (gun < 0) return;
    const seat = SEATS[v.state.kind]!.findIndex((s) => s.role === SeatRole.Gunner);
    const r = seat >= 0 && v.seats[seat]! >= 0 ? this.host.rider(v.seats[seat]!) : null;
    if (!r || (r.input.buttons & 8) === 0 || v.gunCooldown > 0) return;
    const def = WEAPONS[gun]!;
    v.gunCooldown = def.refireTicks;
    const [dx, dy, dz] = viewDir(r.input.yaw, r.input.pitch);
    const p = seatPosition(v.state, seat);
    const c = r.sim.combat;
    c.shots = (c.shots + 1) & 0xffff;
    const k = def.inheritance;
    this.host.fire(r.id, {
      owner: r.id,
      counter: c.shots,
      weapon: gun,
      ox: p.x + dx * 1.5,
      oy: p.y - 0.6 + dy * 1.5,
      oz: p.z + dz * 1.5,
      dx,
      dy,
      dz,
      vx: dx * def.projectileSpeed + v.state.vx * k,
      vy: dy * def.projectileSpeed + v.state.vy * k,
      vz: dz * def.projectileSpeed + v.state.vz * k,
    });
  }

  /** Enemies on foot in the vehicle's way are run down, by speed. */
  private roadkills(
    v: Vehicle,
    driver: Rider | null,
    minSpeed: number,
    perMps: number,
    radius: number,
    height: number,
  ): void {
    const s = v.state;
    const speed = Math.hypot(s.vx, s.vy, s.vz);
    if (speed < minSpeed) return;
    const by = driver?.id ?? v.lastDriver;
    for (const r of this.host.riders()) {
      if (r.team === v.team || r.sim.seat.vid >= 0 || !r.sim.combat.alive) continue;
      const m = r.sim.move;
      const dx = m.px - s.px;
      const dz = m.pz - s.pz;
      if (dx * dx + dz * dz > (radius + r.radius) ** 2) continue;
      if (m.py > s.py + height || m.py + r.height < s.py) continue;
      const rel = Math.hypot(s.vx - m.vx, s.vy - m.vy, s.vz - m.vz);
      if (rel < minSpeed) continue;
      const last = this.roadkillAt.get(r.id) ?? -Infinity;
      if (this.tick - last < ROADKILL_REPEAT_TICKS) continue;
      this.roadkillAt.set(r.id, this.tick);
      this.counters.roadkills++;
      // Thrown along the vehicle's path and up.
      const k = 0.6;
      this.host.damagePlayer(by, r.id, ROADKILL, rel * perMps, s.vx * k, 8 + speed * 0.1, s.vz * k);
    }
  }

  /** Blow it up: everyone aboard is thrown out, then the blast. */
  private destroy(v: Vehicle): void {
    v.wreckTicks = Math.max(
      1,
      Math.round(VEHICLES[v.state.kind]!.wreckSeconds * this.host.tickRate),
    );
    this.counters.destroyed++;
    for (let i = 0; i < v.seats.length; i++) {
      const id = v.seats[i]!;
      if (id < 0) continue;
      const r = this.host.rider(id);
      if (r && r.sim.seat.vid === v.id) this.unseat(r, v);
      v.seats[i] = -1;
    }
    const by = v.lastHitBy >= 0 ? v.lastHitBy : v.lastDriver;
    this.host.event({ k: 'vehicle', id: v.id, kind: v.state.kind, action: 'destroyed', by });
    const d = VEHICLES[v.state.kind]!;
    this.host.blast(by, BLAST, v.state.px, v.state.py + d.height / 2, v.state.pz);
  }

  // ------------------------------------------------------------ combat

  /** Working vehicles as targets; a burning flare is a decoy the vehicle hides behind. */
  targets(): Target[] {
    const out: Target[] = [];
    for (const v of this.vehicles.values()) {
      if (v.wreckTicks > 0) continue;
      const d = VEHICLES[v.state.kind]!;
      const s = v.state;
      const flare = s.flareTicks > 0;
      out.push({
        id: VEHICLE_ID_BASE + v.id,
        x: s.px,
        y: s.py,
        z: s.pz,
        radius: d.radius,
        height: d.height,
        alive: true,
        mass: d.mass,
        ...(flare ? { noLock: true } : {}),
      });
      if (flare) {
        // The flare falls away behind and below the vehicle.
        const age = d.flareTicks - s.flareTicks;
        const t = age / this.host.tickRate;
        out.push({
          id: VEHICLE_FLARE_BASE + v.id,
          x: s.px - s.vx * 0.15 + Math.sin(s.yaw) * 6,
          y: s.py - 2 - 5 * t * t,
          z: s.pz - s.vz * 0.15 + Math.cos(s.yaw) * 6,
          radius: 0.6,
          height: 1.2,
          alive: true,
          mass: 1,
        });
      }
    }
    return out;
  }

  teamOf(targetId: number): 0 | 1 | -1 {
    const id =
      targetId >= VEHICLE_FLARE_BASE ? targetId - VEHICLE_FLARE_BASE : targetId - VEHICLE_ID_BASE;
    return this.vehicles.get(id)?.team ?? -1;
  }

  /** Damage a vehicle (target id). Returns the damage after its armor. */
  damage(
    attacker: number,
    targetId: number,
    weapon: number,
    dmg: number,
    dvx: number,
    dvy: number,
    dvz: number,
  ): number {
    if (targetId >= VEHICLE_FLARE_BASE) return 0; // a flare soaked it up
    const v = this.vehicles.get(targetId - VEHICLE_ID_BASE);
    if (!v || v.wreckTicks > 0) return 0;
    const def = WEAPONS[weapon]!;
    const scaled = vehicleDamage(v.state.kind, def.damageType, dmg, def.vehicleScale);
    if (scaled <= 0) return 0;
    if (attacker >= 0 && attacker !== v.seats[0]) v.lastHitBy = attacker;
    const driver = v.seats[0]! >= 0 ? v.seats[0]! : -1;
    if (driver >= 0 && this.host.rider(driver)?.sim.veh === v.state) {
      this.host.change(driver, { dvx: 0, dvy: 0, dvz: 0, damage: 0, vehDamage: scaled });
    } else {
      v.state.health = Math.max(0, v.state.health - scaled);
      // Only an unpiloted vehicle is pushed around (a driver's knockback would mispredict).
      v.state.vx += dvx;
      v.state.vy += dvy;
      v.state.vz += dvz;
    }
    return scaled;
  }

  /** Repair beam on a friendly vehicle. False if there was nothing to repair. */
  repair(targetId: number, amount: number): boolean {
    const v = this.vehicles.get(targetId - VEHICLE_ID_BASE);
    if (!v || v.wreckTicks > 0 || targetId >= VEHICLE_FLARE_BASE) return false;
    const max = VEHICLES[v.state.kind]!.health;
    if (v.state.health >= max) return false;
    const driver = v.seats[0]!;
    if (driver >= 0 && this.host.rider(driver)?.sim.veh === v.state)
      this.host.change(driver, { dvx: 0, dvy: 0, dvz: 0, damage: 0, vehDamage: -amount });
    else v.state.health = Math.min(max, v.state.health + amount);
    return true;
  }

  // ------------------------------------------------------------ snapshot

  rows(): NetVehicle[] {
    const out: NetVehicle[] = [];
    for (const v of this.vehicles.values()) {
      const s = v.state;
      const seats: number[] = [];
      for (let i = 0; i < NET_SEATS; i++) seats.push(v.seats[i] ?? -1);
      out.push({
        id: v.id,
        kind: s.kind,
        team: v.team,
        wreck: v.wreckTicks > 0,
        boosting: v.boosting,
        flare: s.flareTicks > 0,
        grounded: s.grounded === 1,
        x: s.px,
        y: s.py,
        z: s.pz,
        vx: s.vx,
        vy: s.vy,
        vz: s.vz,
        yaw: quantizeYaw(s.yaw),
        pitch: quantizeVehicleAngle(s.pitch),
        roll: quantizeVehicleAngle(s.roll),
        health: s.health / VEHICLES[s.kind]!.health,
        seats,
      });
    }
    return out;
  }

  /** Players whose seat keeps them out of hit tests (enclosed seats: hits land on the vehicle). */
  shielded(id: number): boolean {
    const r = this.host.rider(id);
    if (!r || r.sim.seat.vid < 0) return false;
    const v = this.vehicles.get(r.sim.seat.vid);
    if (!v) return false;
    return !SEATS[v.state.kind]![r.sim.seat.slot]?.exposed;
  }
}
