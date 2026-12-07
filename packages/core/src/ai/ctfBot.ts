import { Btn, quantizePitch, quantizeYaw, withSlot, type InputFrame } from '../movement/input.js';
import { MoveMode } from '../movement/movement.js';
import type { ArmorMovement } from '../movement/params.js';
import type { MoveWorld } from '../movement/world.js';
import { WEAPONS, WeaponKind, weaponId } from '../combat/weapons.js';
import { traceHitscan } from '../combat/hitscan.js';
import { hashFloat } from '../math/rng.js';
import { FlagState, StructureKind, groundAt } from '../game/ctf.js';
import type { TeamId } from '../terrain/map.js';
import { SEATS, SeatRole, VEHICLES, VehicleKind } from '../vehicles/vehicle.js';

/** What a bot knows about itself. */
export interface BotSelf {
  id: number;
  team: TeamId;
  alive: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  energy: number;
  grounded: boolean;
  mode: number;
  carrying: boolean;
  /** Weapon id per loadout slot. */
  weapons: readonly number[];
  params: ArmorMovement;
  /** Grenade weapon id (-1 or absent: none) and how many are left. */
  grenade?: number;
  grenades?: number;
  /** DT_Deployables row of the loadout (absent or 0: none). */
  deployable?: number;
  /** Vehicle seat (vid -1 or absent: on foot). */
  seat?: { vid: number; slot: number };
}

/** A vehicle as bots see it. */
export interface BotVehicle {
  id: number;
  kind: number;
  team: TeamId;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** 0..1 of max. */
  health: number;
  wreck: boolean;
  /** Player id per seat, -1 empty. */
  seats: readonly number[];
}

export interface BotPlayer {
  id: number;
  team: TeamId;
  alive: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
}

export interface BotFlag {
  team: TeamId;
  state: FlagState;
  carrier: number;
  x: number;
  y: number;
  z: number;
  home: readonly [number, number, number];
}

export interface BotStructure {
  id: number;
  team: TeamId;
  kind: StructureKind;
  x: number;
  y: number;
  z: number;
  height: number;
  online: boolean;
  /** 0..1 */
  health: number;
}

/** Everything a bot sees in one tick (built by the server, or from snapshots by a network bot). */
export interface BotView {
  tick: number;
  self: BotSelf;
  players: readonly BotPlayer[];
  flags: readonly BotFlag[];
  structures: readonly BotStructure[];
  /** Match is running (flags count). */
  playing: boolean;
  /** Vehicles in play (absent: the host has none). */
  vehicles?: readonly BotVehicle[];
}

export type BotRole = 'attack' | 'defend' | 'sapper';

export interface CtfBotOptions {
  /** 0 (poor aim, slow reactions) .. 1 (sharp). */
  skill?: number;
  role?: BotRole;
  /** Engage enemies within this range (m). */
  engageRange?: number;
  /** Per team base: the way into its generator (outside first). */
  generatorApproach?: readonly (readonly [number, number][])[];
}

/** Waypoints count as reached within this horizontal distance (m). */
const WAYPOINT_RADIUS = 28;
/** Bots look for enemies this often (ticks). */
const SCAN_TICKS = 8;

/**
 * Bots v0 for Capture the Flag. One brain for both hosts: the server runs it
 * in-process to fill empty slots, and the test kit's network bots run it from
 * what their snapshots show. It walks and skis authored routes, jets over
 * obstacles and up climbs, grabs and runs flags, returns its own, repairs its
 * generator, and shoots with simple leading and imperfect aim.
 */
export class CtfBot {
  role: BotRole;
  readonly skill: number;
  private seq = 0;
  private route: [number, number][] = [];
  private routeIndex = 0;
  private routeDir: 1 | -1 = 1;
  private enemy = -1;
  private enemySince = 0;
  private lastScan = -100;
  private stuckAt: [number, number, number] = [0, 0, 0];
  private unstickUntil = 0;
  private patrol: [number, number] | null = null;
  private patrolUntil = 0;
  private readonly engageRange: number;
  private readonly approach: readonly (readonly [number, number][])[];
  private approachIndex = 0;
  private genInSight = false;
  private readonly noisePhase: number;
  private readonly ringer = weaponId('Ringer');
  private readonly buzz = weaponId('Buzzline');
  private readonly patch = weaponId('PatchBeam');
  /** Set by think() when the bot wants its host to place its deployable now. */
  private wantsDeploy = false;
  private deployTries = 0;
  private lastDeployTry = -1000;
  private lastGrenade = -1000;
  private tripwireSet = false;
  /** Weapon picked last time (kept unless another is clearly better: switching costs time). */
  private weaponChoice = -1;
  /** 0..1: how keen this bot is on taking a Skimmer (attackers under 0.5 do). */
  private readonly vehicleAffinity: number;
  /** Vehicle the bot wants its host to request now (-1: none). */
  private wantsVehicle = -1;
  /** No pad requests before this tick (after a refusal or a recent request). */
  private vehicleBackoff = 0;
  /** Walking to a friendly vehicle to get in (its id), or -1. */
  private boarding = -1;
  /** Use was held last frame (seat changes and exits trigger on the press). */
  private useHeld = false;
  /** Slot bits sent last frame: while seated a change asks for another seat. */
  private lastSlot = 0;
  private vehStuckAt: [number, number, number] = [0, 0, 0];
  private vehStuckTicks = 0;

  constructor(
    readonly world: MoveWorld,
    /** Routes from team 0's base to team 1's (x, z points). */
    readonly routes: readonly (readonly [number, number][])[],
    readonly seed: number,
    opts: CtfBotOptions = {},
  ) {
    this.skill = opts.skill ?? 0.5;
    const r = hashFloat(seed, 1, 7);
    this.role = opts.role ?? (r < 0.5 ? 'attack' : r < 0.75 ? 'defend' : 'sapper');
    this.engageRange = opts.engageRange ?? 140;
    this.approach = opts.generatorApproach ?? [];
    this.noisePhase = hashFloat(seed, 2, 7) * 100;
    this.vehicleAffinity = hashFloat(seed, 3, 7);
  }

  /** Forget the current plan (after a respawn). */
  reset(): void {
    this.approachIndex = 0;
    this.route = [];
    this.enemy = -1;
    this.patrol = null;
    this.deployTries = 0;
    this.tripwireSet = false;
    this.weaponChoice = -1;
  }

  /** True once after think() decided to place the deployable (the host sends the deploy). */
  takeDeploy(): boolean {
    const w = this.wantsDeploy;
    this.wantsDeploy = false;
    return w;
  }

  /** The vehicle kind think() wants from the Launch Pad, once (-1: none). */
  takeVehicle(): number {
    const k = this.wantsVehicle;
    this.wantsVehicle = -1;
    return k;
  }

  /** The host refused the vehicle: wait a while before asking again. */
  vehicleRefused(tick: number): void {
    this.vehicleBackoff = tick + 60 * 30;
  }

  /** The host reports that a deploy worked: stop trying this life. */
  deployed(): void {
    this.deployTries = Infinity;
  }

  think(v: BotView): InputFrame {
    const seq = (this.seq = (this.seq + 1) & 0xffff);
    const s = v.self;
    if (!s.alive) return { seq, moveX: 0, moveY: 0, buttons: 0, yaw: 0, pitch: 0 };
    if (s.seat && s.seat.vid >= 0) return this.seated(v, seq, s.seat.vid, s.seat.slot);
    this.planVehicle(v);

    const goal = this.goal(v);
    const target = this.pickEnemy(v);
    // Travel direction toward the goal (pursuit steering like the autopilot), around
    // any block in the way.
    const around = this.detour(s.x, s.z, goal[0], goal[2], s.y);
    const dx = (around ? around[0] : goal[0]) - s.x;
    const dz = (around ? around[1] : goal[2]) - s.z;
    const dist = Math.hypot(dx, dz) || 1;
    let travelX = dx / dist;
    let travelZ = dz / dist;
    const hspeed = Math.hypot(s.vx, s.vz);
    if (hspeed > 8 && dist > 20) {
      const sx = travelX * hspeed - s.vx;
      const sz = travelZ * hspeed - s.vz;
      const sl = Math.hypot(sx, sz);
      if (sl > 1e-6 && (s.vx * travelX + s.vz * travelZ) / hspeed < 0.996) {
        travelX = sx / sl;
        travelZ = sz / sl;
      }
    }

    // View: at the enemy when fighting, otherwise along the travel direction.
    let yaw = Math.atan2(-travelX, -travelZ);
    let pitch = 0;
    let fire = false;
    let slot = 0;
    const repairing = goal[3] === 1;
    if (repairing) {
      const gen = v.structures.find((st) => st.id === goal[4]);
      slot = Math.max(0, s.weapons.indexOf(this.patch));
      if (gen) {
        const eye = s.y + s.params.eyeHeight;
        const gx = gen.x - s.x;
        const gy = gen.y + gen.height * 0.5 - eye;
        const gz = gen.z - s.z;
        const gd = Math.hypot(gx, gy, gz);
        yaw = Math.atan2(-gx, -gz);
        pitch = Math.asin(Math.max(-1, Math.min(1, gy / gd)));
        fire = gd < WEAPONS[this.patch]!.range * 0.8;
      }
    } else if (target) {
      const aim = this.aim(v, target);
      yaw = aim.yaw;
      pitch = aim.pitch;
      slot = aim.slot;
      fire = aim.fire;
    }
    // Grenades (AltFire, thrown along the view) and deployables.
    let alt = false;
    const g = s.grenade !== undefined && s.grenade >= 0 ? WEAPONS[s.grenade] : undefined;
    const hasGrenade = !!g && (s.grenades ?? 0) > 0 && v.tick - this.lastGrenade > 150;
    const own = v.flags.find((f) => f.team === s.team);
    const atHome = !!own && Math.hypot(own.home[0] - s.x, own.home[2] - s.z) < 30;
    if (target && hasGrenade && g.proximityRadius === 0 && !repairing) {
      const gd = Math.hypot(target.x - s.x, target.y - s.y, target.z - s.z);
      const arc = this.lob(g, target.x - s.x, target.y - s.y - s.params.eyeHeight, target.z - s.z);
      if (gd > g.splashRadius * 1.2 && gd < 40 && arc !== null) {
        yaw = Math.atan2(-(target.x - s.x), -(target.z - s.z));
        pitch = arc;
        alt = true;
      }
    } else if (!target && hasGrenade && g.proximityRadius > 0 && !this.tripwireSet && atHome) {
      // Mines go down around the flag stand, a few metres ahead.
      if (this.role === 'defend' && s.grounded) {
        pitch = -0.5;
        alt = true;
        this.tripwireSet = true;
      }
    }
    if (alt) this.lastGrenade = v.tick;
    if (!target && !repairing && s.grounded && this.deployTries < 4) this.planDeploy(v);
    if (!target && !repairing) {
      const sabotage = goal[3] === 2;
      if (sabotage) {
        const gen = v.structures.find((st) => st.id === goal[4]);
        if (gen && Math.hypot(gen.x - s.x, gen.z - s.z) < 45) {
          const eye = s.y + s.params.eyeHeight;
          const gx = gen.x - s.x;
          const gy = gen.y + gen.height * 0.4 - eye;
          const gz = gen.z - s.z;
          const gd = Math.hypot(gx, gy, gz);
          yaw = Math.atan2(-gx, -gz);
          pitch = Math.asin(Math.max(-1, Math.min(1, gy / gd)));
          // Chaingun from a distance: discs this close would splash ourselves.
          slot = Math.max(0, s.weapons.indexOf(gd < 20 ? this.buzz : this.ringer));
          fire = this.visible(s, gen.x, gen.y + gen.height * 0.5, gen.z);
        }
      }
    }

    // Movement keys relative to the view: forward = (-sin yaw, -cos yaw), right = (cos yaw, -sin yaw).
    const fwd = -travelX * Math.sin(yaw) - travelZ * Math.cos(yaw);
    const right = travelX * Math.cos(yaw) - travelZ * Math.sin(yaw);
    let moveX = Math.round(right * 127);
    let moveY = Math.round(fwd * 127);

    // Ski and jet.
    const ground = groundAt(this.world, s.x, s.z, s.y);
    const lookX = s.x + (dx / dist) * 18;
    const lookZ = s.z + (dz / dist) * 18;
    const ahead = groundAt(this.world, lookX, lookZ, s.y + 30);
    const p = s.params;
    const reserve = p.energyMax * (s.carrying ? 0.15 : 0.3);
    let jet = false;
    let ski = hspeed > p.walkSpeed + 1 || ahead < ground - 0.5;
    if (ahead > ground + 2.2 && hspeed < 16 && s.energy > p.energyMax * 0.12) jet = true;
    // Capping run: close to the enemy flag, burn energy to come in fast (defences hit slow targets).
    const enemyFlag = v.flags.find((f) => f.team !== s.team);
    if (
      v.playing &&
      !s.carrying &&
      enemyFlag &&
      enemyFlag.state !== FlagState.Carried &&
      this.role === 'attack' &&
      Math.hypot(enemyFlag.x - s.x, enemyFlag.z - s.z) < 260 &&
      Math.hypot(enemyFlag.x - s.x, enemyFlag.z - s.z) > 35 &&
      s.y - ground < 2.5 &&
      s.y < enemyFlag.y + 4 &&
      hspeed < 55 &&
      s.energy > p.energyMax * 0.12
    )
      jet = true;
    // Cruise: spend spare energy on speed over open ground (it comes back while skiing).
    if (dist > 80 && hspeed < 40 && s.y - ground < 4 && s.energy > p.energyMax * 0.65) jet = true;
    if (goal[1] > s.y + 6 && dist < 60 && s.energy > p.energyMax * 0.12) jet = true;
    // Walking in through a door: keep feet on the ground.
    if (goal[3] !== 0 && dist < 40 && goal[1] < s.y + 2) jet = false;
    if (
      s.mode === MoveMode.Airborne &&
      s.y - ground < 4 &&
      ahead > ground + 1 &&
      s.energy > reserve
    )
      jet = true;
    if (dist < 12 && !s.carrying && this.role !== 'attack') ski = false; // arrive, don't fly past
    // Carrying: get out. Thrust home while slow or still sliding away from home.
    if (s.carrying && s.energy > p.energyMax * 0.1) {
      const along = (s.vx * dx + s.vz * dz) / dist;
      if (hspeed < 30 || along < 0) jet = true;
      if (along < 0) ski = false;
    }
    // Stuck: no progress for two seconds. Jet and strafe out.
    if (v.tick % 120 === 0) {
      const moved = Math.hypot(s.x - this.stuckAt[0], s.y - this.stuckAt[1], s.z - this.stuckAt[2]);
      if (moved < 3 && dist > 10) this.unstickUntil = v.tick + 50;
      this.stuckAt = [s.x, s.y, s.z];
    }
    if (v.tick < this.unstickUntil) {
      jet = s.energy > 5;
      moveX = hashFloat(this.seed, Math.floor(this.unstickUntil / 50), 3) < 0.5 ? -127 : 127;
      moveY = 90;
    }
    let buttons = 0;
    // A low ledge just ahead with the goal on top (a flag stand): hop up.
    if (dist < 10 && goal[1] > s.y + 0.4 && goal[1] < s.y + 4) {
      if (s.grounded) buttons |= Btn.Jump;
      if (s.energy > 3) buttons |= Btn.Jet; // a jump alone clears about a metre
    }
    if (ski) buttons |= Btn.Ski;
    if (jet) buttons |= Btn.Jet;
    if (fire) buttons |= Btn.Fire;
    if (alt) buttons |= Btn.AltFire;
    if (this.boarding >= 0) {
      const b = v.vehicles?.find((x) => x.id === this.boarding);
      if (b && Math.hypot(b.x - s.x, b.y - s.y, b.z - s.z) < VEHICLES[b.kind]!.length * 0.5 + 3) {
        if (!this.useHeld) buttons |= Btn.Use;
      }
    }
    this.useHeld = (buttons & Btn.Use) !== 0;
    this.lastSlot = slot;
    return {
      seq,
      moveX,
      moveY,
      buttons: withSlot(buttons, slot),
      yaw: quantizeYaw(yaw),
      pitch: quantizePitch(Math.max(-1.5, Math.min(1.5, pitch))),
    };
  }

  /**
   * Defenders put their deployable down by the flag; sappers drop a beacon
   * (their respawn point) on the way into the enemy base.
   */
  private planDeploy(v: BotView): void {
    const s = v.self;
    const d = s.deployable ?? 0;
    if (d <= 0 || v.tick - this.lastDeployTry < 120) return;
    const own = v.flags.find((f) => f.team === s.team);
    const gen = v.structures.find(
      (st) => st.team !== s.team && st.kind === StructureKind.Generator,
    );
    let go = false;
    if (this.role === 'defend' && own) {
      const dh = Math.hypot(own.home[0] - s.x, own.home[2] - s.z);
      go = dh > 8 && dh < 35;
    } else if (this.role === 'sapper' && gen) {
      const dg = Math.hypot(gen.x - s.x, gen.z - s.z);
      go = dg > 70 && dg < 180;
    } else if (this.role === 'attack' && own) {
      // A jump pad just outside home speeds the next run out.
      const dh = Math.hypot(own.home[0] - s.x, own.home[2] - s.z);
      go = dh > 40 && dh < 90 && v.playing;
    }
    if (!go) return;
    this.lastDeployTry = v.tick;
    this.deployTries++;
    this.wantsDeploy = true;
  }

  /** Low-arc pitch to throw a gravity projectile at an offset, or null if out of reach. */
  private lob(def: (typeof WEAPONS)[number], dx: number, dy: number, dz: number): number | null {
    const h = Math.hypot(dx, dz);
    const g = 20 * def.gravityScale;
    if (g <= 0) return Math.atan2(dy, h);
    const v2 = def.projectileSpeed ** 2;
    const disc = v2 * v2 - g * (g * h * h + 2 * dy * v2);
    if (disc < 0) return null;
    return Math.atan2(v2 - Math.sqrt(disc), g * h);
  }

  /**
   * Where to go: [x, y, z, mode, structureId]. mode 1 = repair that structure,
   * 2 = destroy it, 0 = just travel.
   */
  private goal(v: BotView): [number, number, number, number, number] {
    const s = v.self;
    const enemyTeam: TeamId = s.team === 0 ? 1 : 0;
    const own = v.flags.find((f) => f.team === s.team);
    const theirs = v.flags.find((f) => f.team === enemyTeam);
    if (!own || !theirs) return [s.x, s.y, s.z, 0, -1];

    // Carrying: run home along a route.
    if (s.carrying) return this.followRoute(v, -1, own.home);

    // Getting a vehicle: walk to the pad, or to the Ferry we are boarding.
    if (this.boarding >= 0) {
      const b = v.vehicles?.find((x) => x.id === this.boarding);
      if (b) return [b.x, b.y, b.z, 0, -1];
    }
    if (this.padTrip(v)) {
      const pad = this.ownPad(v)!;
      return [pad.x, pad.y + 0.4, pad.z, 0, -1];
    }

    if (v.playing) {
      // Our flag is lying somewhere: whoever is close returns it.
      if (own.state === FlagState.Dropped && Math.hypot(own.x - s.x, own.z - s.z) < 350)
        return [own.x, own.y, own.z, 0, -1];
      // Our flag is being carried: chase the carrier if near.
      if (own.state === FlagState.Carried) {
        const c = v.players.find((p) => p.id === own.carrier);
        if (c && Math.hypot(c.x - s.x, c.z - s.z) < 400) return [c.x, c.y, c.z, 0, -1];
      }
    }

    // Our generator is down: repair it if we can and are not far.
    const canRepair = s.weapons.includes(this.patch);
    const myGen = v.structures.find(
      (st) => st.team === s.team && st.kind === StructureKind.Generator && st.health < 1,
    );
    if (
      myGen &&
      canRepair &&
      (!myGen.online || this.role === 'defend') &&
      Math.hypot(myGen.x - s.x, myGen.z - s.z) < 500
    ) {
      const d = Math.hypot(myGen.x - s.x, myGen.z - s.z);
      if (d < 9) return [s.x, s.y, s.z, 1, myGen.id];
      if (d < 120) return this.viaApproach(s, s.team, myGen.x, myGen.y, myGen.z, 1, myGen.id);
      return [myGen.x, myGen.y, myGen.z, 1, myGen.id];
    }
    // Defenders also patch up turrets, stations, sensors and the like nearby.
    if (canRepair && this.role === 'defend') {
      let best: BotStructure | null = null;
      let bestD = 150;
      for (const st of v.structures) {
        if (st.team !== s.team || st.kind === StructureKind.Generator || st.health >= 0.6) continue;
        const d = Math.hypot(st.x - s.x, st.z - s.z);
        if (d < bestD) [best, bestD] = [st, d];
      }
      if (best) {
        if (bestD < 9) return [s.x, s.y, s.z, 1, best.id];
        return [best.x, best.y, best.z, 1, best.id];
      }
    }

    if (this.role === 'sapper') {
      const gen = v.structures.find(
        (st) => st.team === enemyTeam && st.kind === StructureKind.Generator && st.online,
      );
      if (gen) {
        if (Math.hypot(gen.x - s.x, gen.z - s.z) < 160) {
          // Close: in through the door, then stop a few metres short and shoot.
          const dg = Math.hypot(gen.x - s.x, gen.z - s.z);
          // Hold and shoot from wherever we can see it (through the door), checked every few ticks.
          if (dg < 8) return [s.x, s.y, s.z, 2, gen.id];
          if (dg < 45 && v.tick % 6 === 0)
            this.genInSight = this.visible(s, gen.x, gen.y + gen.height * 0.5, gen.z);
          if (dg < 45 && this.genInSight) return [s.x, s.y, s.z, 2, gen.id];
          return this.viaApproach(s, enemyTeam, gen.x, gen.y, gen.z, 2, gen.id);
        }
        return this.followRoute(v, 1, [gen.x, gen.y, gen.z], 2, gen.id);
      }
    }

    if (this.role === 'defend' || !v.playing) {
      // Patrol near our flag.
      if (!this.patrol || v.tick > this.patrolUntil) {
        const a = hashFloat(this.seed, v.tick, 11) * Math.PI * 2;
        const r = 12 + hashFloat(this.seed, v.tick, 12) * 45;
        this.patrol = [own.home[0] + Math.cos(a) * r, own.home[2] + Math.sin(a) * r];
        this.patrolUntil = v.tick + 240 + Math.floor(hashFloat(this.seed, v.tick, 13) * 300);
      }
      const [px, pz] = this.patrol;
      return [px, groundAt(this.world, px, pz), pz, 0, -1];
    }

    // Attack: a teammate has their flag, escort them; else go and take it.
    if (theirs.state === FlagState.Carried) {
      const c = v.players.find((p) => p.id === theirs.carrier);
      if (c && c.id !== s.id) {
        // Ride alongside, a little behind: between the carrier and the chasers.
        const sp = Math.hypot(c.vx, c.vz);
        if (sp < 3) return [c.x, c.y, c.z, 0, -1];
        const side = hashFloat(this.seed, 9, 7) < 0.5 ? -1 : 1;
        const ux = c.vx / sp;
        const uz = c.vz / sp;
        const x = c.x - ux * 10 - uz * 9 * side;
        const z = c.z - uz * 10 + ux * 9 * side;
        return [x, groundAt(this.world, x, z, c.y), z, 0, -1];
      }
    }
    return this.followRoute(v, 1, [theirs.x, theirs.y, theirs.z]);
  }

  /** Head for a generator through its base's approach points (the door), in order. */
  private viaApproach(
    s: BotSelf,
    base: TeamId,
    x: number,
    y: number,
    z: number,
    mode: number,
    id: number,
  ): [number, number, number, number, number] {
    const pts = this.approach[base] ?? [];
    // Skip points already passed: any point nearer the goal than we are.
    const dGoal = Math.hypot(x - s.x, z - s.z);
    // Above the target (on the roof): start over from the first point, outside the door.
    if (s.y > y + 3.5) this.approachIndex = 0;
    while (this.approachIndex < pts.length) {
      const [px, pz] = pts[this.approachIndex]!;
      const reached = Math.hypot(px - s.x, pz - s.z) <= 3.5;
      const passed = s.y <= y + 3.5 && Math.hypot(px - x, pz - z) >= dGoal;
      if (!reached && !passed) break;
      this.approachIndex++;
    }
    const p = pts[this.approachIndex];
    if (!p) return [x, y, z, mode, id];
    return [p[0], groundAt(this.world, p[0], p[1], s.y + 2), p[1], mode, id];
  }

  /** The route (index) with the least enemy presence near its waypoints, heading `want`. */
  private safestRoute(v: BotView, want: 1 | -1): number {
    const s = v.self;
    let best = 0;
    let bestScore = Infinity;
    this.routes.forEach((r, i) => {
      let score = 0;
      for (const p of v.players) {
        if (p.team === s.team || !p.alive) continue;
        for (const [x, z] of r) {
          const d = Math.hypot(x - p.x, z - p.z);
          if (d < 90) score += 1 - d / 90;
        }
      }
      // Ties: prefer the route whose first leg (from here) is shortest.
      const first = want === 1 ? r[0]! : r[r.length - 1]!;
      score += Math.hypot(first[0] - s.x, first[1] - s.z) / 2000;
      if (score < bestScore) [best, bestScore] = [i, score];
    });
    return best;
  }

  // ---------------------------------------------------------------- vehicles

  private ownPad(v: BotView): BotStructure | undefined {
    return v.structures.find(
      (st) => st.kind === StructureKind.LaunchPad && st.team === v.self.team && st.online,
    );
  }

  /**
   * An attacker keen on vehicles, fresh at its base, heads for the pad when no
   * team Skimmer is free nearby and the pad is not cooling down for it.
   */
  private padTrip(v: BotView): boolean {
    const s = v.self;
    if (!v.vehicles || !v.playing || s.carrying || this.role !== 'attack') return false;
    if (this.vehicleAffinity >= 0.5 || v.tick < this.vehicleBackoff) return false;
    const pad = this.ownPad(v);
    if (!pad) return false;
    const mine = v.vehicles.filter((x) => x.team === s.team && !x.wreck);
    if (
      mine.filter((x) => x.kind === VehicleKind.Skimmer).length >=
      VEHICLES[VehicleKind.Skimmer]!.teamLimit
    )
      return false;
    return Math.hypot(pad.x - s.x, pad.z - s.z) < 90;
  }

  /** On foot: decide on the pad (request on arrival) or boarding a friendly Ferry. */
  private planVehicle(v: BotView): void {
    const s = v.self;
    const list = v.vehicles;
    if (!list) return;
    // Boarding: keep at it while the Ferry is still there, slow and has room.
    if (this.boarding >= 0) {
      const b = list.find((x) => x.id === this.boarding);
      const room = b && b.seats.slice(0, VEHICLES[b.kind]!.seats).some((x) => x < 0);
      if (!b || b.wreck || !room || Math.hypot(b.vx, b.vz) > 10 || s.carrying) this.boarding = -1;
    }
    if (this.boarding < 0 && this.role !== 'defend' && !s.carrying && v.playing) {
      // A friendly Ferry with a human (or another bot) at the controls and a free seat: ride.
      for (const b of list) {
        if (b.team !== s.team || b.wreck || b.kind !== VehicleKind.Ferry || b.seats[0]! < 0)
          continue;
        if (!b.seats.slice(1, VEHICLES[b.kind]!.seats).some((x) => x < 0)) continue;
        if (Math.hypot(b.vx, b.vz) > 8) continue;
        if (Math.hypot(b.x - s.x, b.z - s.z) < 40) {
          this.boarding = b.id;
          break;
        }
      }
    }
    if (this.boarding < 0 && this.padTrip(v)) {
      const pad = this.ownPad(v)!;
      if (Math.hypot(pad.x - s.x, pad.y - s.y, pad.z - s.z) < 5) {
        this.wantsVehicle = VehicleKind.Skimmer;
        this.vehicleBackoff = v.tick + 60 * 5;
      }
    }
  }

  /** In a seat: drive (Skimmer), gun (Ferry belly) or ride, and get out at the right time. */
  private seated(v: BotView, seq: number, vid: number, slot: number): InputFrame {
    const s = v.self;
    this.boarding = -1;
    const veh = v.vehicles?.find((x) => x.id === vid);
    let buttons = 0;
    let moveX = 0;
    let moveY = 0;
    let yaw = 0;
    let pitch = 0;
    let leave = !veh || veh.wreck || veh.health < 0.25 || !v.playing;
    const theirs = v.flags.find((f) => f.team !== s.team);
    const flagD = theirs ? Math.hypot(theirs.x - s.x, theirs.z - s.z) : Infinity;
    // Bases are no-vehicle zones: hop out short of the flag.
    if (flagD < 110) leave = true;
    // Stuck for three seconds: walk instead.
    if (v.tick % 60 === 0) {
      const moved = Math.hypot(
        s.x - this.vehStuckAt[0],
        s.y - this.vehStuckAt[1],
        s.z - this.vehStuckAt[2],
      );
      this.vehStuckTicks = moved < 4 ? this.vehStuckTicks + 60 : 0;
      this.vehStuckAt = [s.x, s.y, s.z];
    }
    const role = veh ? SEATS[veh.kind]![slot]?.role : undefined;
    if (veh && role === SeatRole.Driver) {
      if (this.vehStuckTicks >= 180) leave = true;
      const goal = this.goal(v);
      const around = this.detour(s.x, s.z, goal[0], goal[2], s.y);
      const gx = (around ? around[0] : goal[0]) - s.x;
      const gz = (around ? around[1] : goal[2]) - s.z;
      yaw = Math.atan2(-gx, -gz);
      const sp = Math.hypot(veh.vx, veh.vz);
      const heading = sp > 2 ? Math.atan2(-veh.vx, -veh.vz) : yaw;
      let turn = yaw - heading;
      turn = Math.atan2(Math.sin(turn), Math.cos(turn));
      moveY = Math.abs(turn) > 1 ? 50 : 127;
      // Boost in pulses on the straights (energy comes back in between).
      if (Math.abs(turn) < 0.3 && (v.tick + this.seed) % 300 < 140) buttons |= Btn.Jet;
    } else if (veh) {
      // Ferry rider: the belly gunner fights; bench riders wait for the drop.
      // Riders give a parked Ferry ten seconds to fill up and go.
      if (this.vehStuckTicks >= 600 && flagD > 300) leave = true;
      const t = this.pickEnemy(v);
      if (t && role === SeatRole.Gunner) {
        const dx = t.x - s.x;
        const dy = t.y + 1 - s.y;
        const dz = t.z - s.z;
        const d = Math.hypot(dx, dy, dz);
        yaw = Math.atan2(-dx, -dz);
        pitch = Math.asin(Math.max(-1, Math.min(1, dy / (d || 1))));
        if (d < 120) buttons |= Btn.Fire;
      }
    }
    if (leave && !this.useHeld) buttons |= Btn.Use;
    this.useHeld = (buttons & Btn.Use) !== 0;
    return {
      seq,
      moveX,
      moveY,
      // Same slot bits as before: a change would ask the vehicle for another seat.
      buttons: withSlot(buttons, this.lastSlot),
      yaw: quantizeYaw(yaw),
      pitch: quantizePitch(Math.max(-1.5, Math.min(1.5, pitch))),
    };
  }

  /**
   * Follow a route toward the enemy base (dir 1) or home (dir -1), then go
   * straight for `end` once close or past the last waypoint.
   */
  private followRoute(
    v: BotView,
    dir: 1 | -1,
    end: readonly [number, number, number],
    mode = 0,
    id = -1,
  ): [number, number, number, number, number] {
    const s = v.self;
    const dEnd = Math.hypot(end[0] - s.x, end[2] - s.z);
    if (dEnd < 160 || this.routes.length === 0) return [end[0], end[1], end[2], mode, id];
    // Team 1 runs every route backwards (routes are written from team 0's base).
    const towardEnemy = s.team === 0 ? 1 : -1;
    const want = (dir * towardEnemy) as 1 | -1;
    if (this.route.length === 0 || this.routeDir !== want) {
      let pick = Math.floor(hashFloat(this.seed, v.tick, 5) * this.routes.length);
      // Carrying: take the route with the fewest enemies near it (threat-aware escape).
      if (s.carrying && this.routes.length > 1) pick = this.safestRoute(v, want);
      const base = this.routes[pick % this.routes.length]!;
      this.route = want === 1 ? [...base] : [...base].reverse();
      this.routeDir = want;
      // Start from the nearest waypoint that is not behind us.
      let best = 0;
      let bestD = Infinity;
      this.route.forEach(([x, z], i) => {
        const d = Math.hypot(x - s.x, z - s.z);
        if (d < bestD) [best, bestD] = [i, d];
      });
      // Already between that waypoint and the next (a carrier at the flag, past the
      // route's first point behind it): start from the next one.
      while (best + 1 < this.route.length) {
        const [ax, az] = this.route[best]!;
        const [bx, bz] = this.route[best + 1]!;
        if (Math.hypot(bx - s.x, bz - s.z) >= Math.hypot(bx - ax, bz - az)) break;
        best++;
      }
      this.routeIndex = best;
    }
    while (this.routeIndex < this.route.length) {
      const [x, z] = this.route[this.routeIndex]!;
      if (Math.hypot(x - s.x, z - s.z) > WAYPOINT_RADIUS) break;
      this.routeIndex++;
    }
    const wp = this.route[this.routeIndex];
    if (!wp) return [end[0], end[1], end[2], mode, id];
    return [wp[0], groundAt(this.world, wp[0], wp[1]), wp[1], mode, id];
  }

  /**
   * If a block too tall to hop stands on the straight line to the goal (within
   * 30 m), return the corner of it to head for instead (the one that makes the
   * shorter path). Blocks are convex, so going corner to corner gets around.
   */
  private detour(
    sx: number,
    sz: number,
    gx: number,
    gz: number,
    y: number,
  ): [number, number] | null {
    const len = Math.hypot(gx - sx, gz - sz);
    if (len < 1) return null;
    const look = Math.min(30, len);
    const ux = (gx - sx) / len;
    const uz = (gz - sz) / len;
    let hit: (typeof this.world.boxes)[number] | null = null;
    let hitT = Infinity;
    const m = 1.4;
    for (const b of this.world.boxes) {
      if (b.cy + b.hy < y + 1.2 || b.cy - b.hy > y + 2.5) continue; // step over, or overhead
      // The goal stands on this block (a flag stand, a roof): go onto it, not around.
      const gx0 = (gx - b.cx) * b.c - (gz - b.cz) * b.s;
      const gz0 = (gx - b.cx) * b.s + (gz - b.cz) * b.c;
      if (Math.abs(gx0) <= b.hx + 0.5 && Math.abs(gz0) <= b.hz + 0.5) continue;
      // Segment in the box's local frame, slab test on x and z.
      const lx0 = (sx - b.cx) * b.c - (sz - b.cz) * b.s;
      const lz0 = (sx - b.cx) * b.s + (sz - b.cz) * b.c;
      const ldx = ux * b.c - uz * b.s;
      const ldz = ux * b.s + uz * b.c;
      let t0 = 0;
      let t1 = look;
      for (const [o, d, e] of [
        [lx0, ldx, b.hx + m],
        [lz0, ldz, b.hz + m],
      ] as const) {
        if (Math.abs(d) < 1e-9) {
          if (o < -e || o > e) t0 = Infinity;
          continue;
        }
        let a = (-e - o) / d;
        let c = (e - o) / d;
        if (a > c) [a, c] = [c, a];
        t0 = Math.max(t0, a);
        t1 = Math.min(t1, c);
      }
      if (t0 <= t1 && t0 < hitT) {
        hitT = t0;
        hit = b;
      }
    }
    if (!hit) return null;
    const b = hit;
    const e = 3.5;
    let best: [number, number] | null = null;
    let bestLen = Infinity;
    for (const [cx, cz] of [
      [b.hx + e, b.hz + e],
      [-b.hx - e, b.hz + e],
      [b.hx + e, -b.hz - e],
      [-b.hx - e, -b.hz - e],
    ] as const) {
      // Local corner back to world (inverse rotation).
      const wx = b.cx + cx * b.c + cz * b.s;
      const wz = b.cz - cx * b.s + cz * b.c;
      if (Math.hypot(wx - sx, wz - sz) < 2) continue; // already at this corner
      const l = Math.hypot(wx - sx, wz - sz) + Math.hypot(gx - wx, gz - wz);
      if (l < bestLen) [best, bestLen] = [[wx, wz], l];
    }
    return best;
  }

  /** Nearest enemy we can see, re-checked every few ticks. */
  private pickEnemy(v: BotView): BotPlayer | null {
    const s = v.self;
    const current = v.players.find((p) => p.id === this.enemy && p.alive);
    if (v.tick - this.lastScan < SCAN_TICKS && current) return current;
    if (v.tick - this.lastScan < SCAN_TICKS && this.enemy === -1) return null;
    this.lastScan = v.tick;
    const candidates = v.players
      .filter((p) => p.alive && p.team !== s.team)
      .map((p) => ({ p, d: Math.hypot(p.x - s.x, p.y - s.y, p.z - s.z) }))
      .filter((c) => c.d < this.engageRange)
      .sort((a, b) => a.d - b.d)
      .slice(0, 3);
    for (const { p } of candidates) {
      if (this.visible(s, p.x, p.y + 1.2, p.z)) {
        if (p.id !== this.enemy) this.enemySince = v.tick;
        this.enemy = p.id;
        return p;
      }
    }
    this.enemy = -1;
    return null;
  }

  private visible(s: BotSelf, x: number, y: number, z: number): boolean {
    const ey = s.y + s.params.eyeHeight;
    const d = Math.hypot(x - s.x, y - ey, z - s.z);
    if (d < 1) return true;
    const r = traceHitscan(
      s.x,
      ey,
      s.z,
      (x - s.x) / d,
      (y - ey) / d,
      (z - s.z) / d,
      d,
      -1,
      this.world,
      [],
    );
    return r.dist >= d - 1;
  }

  /** Aim with lead, imperfect by skill; choose the weapon by range and target state. */
  private aim(
    v: BotView,
    t: BotPlayer,
  ): { yaw: number; pitch: number; slot: number; fire: boolean } {
    const s = v.self;
    const ex = s.x;
    const ey = s.y + s.params.eyeHeight;
    const ez = s.z;
    const d = Math.hypot(t.x - ex, t.y - ey, t.z - ez);
    const has = (w: number) => s.weapons.indexOf(w);
    const airborne = Math.abs(t.vy) > 4;
    const weapon = this.chooseWeapon(s, t, d, airborne);
    const def = WEAPONS[weapon]!;
    // Lead: where the target will be when the shot arrives (projectiles inherit our velocity).
    let ax = t.x;
    let ay = t.y + (def.splashRadius > 0 && !airborne ? 0.3 : 1.1);
    let az = t.z;
    if (def.kind === WeaponKind.Projectile) {
      // Bots misjudge speed a little, differently each engagement. Homing shots
      // need less lead: they turn into the target themselves.
      const judge =
        (0.6 + 0.55 * hashFloat(this.seed, this.enemySince, 21)) *
        (def.homingDegPerSec > 0 ? 0.5 : 1);
      for (let i = 0; i < 3; i++) {
        const tof = (judge * Math.hypot(ax - ex, ay - ey, az - ez)) / def.projectileSpeed;
        ax = t.x + (t.vx - s.vx * def.inheritance) * tof;
        ay =
          t.y +
          (def.splashRadius > 0 && !airborne ? 0.3 : 1.1) +
          (t.vy - s.vy * def.inheritance) * tof;
        az = t.z + (t.vz - s.vz * def.inheritance) * tof;
      }
    }
    const dx = ax - ex;
    const dy = ay - ey;
    const dz = az - ez;
    const h = Math.hypot(dx, dz);
    let pitch = Math.atan2(dy, h);
    if (def.gravityScale > 0 && def.kind === WeaponKind.Projectile) {
      const g = 20 * def.gravityScale;
      const v2 = def.projectileSpeed ** 2;
      const disc = v2 * v2 - g * (g * h * h + 2 * dy * v2);
      if (disc < 0) return { yaw: Math.atan2(-dx, -dz), pitch, slot: has(weapon), fire: false };
      pitch = Math.atan2(v2 - Math.sqrt(disc), g * h); // low arc
    }
    // Imperfect aim: a slowly wandering error, larger for low skill and at the start of an engagement.
    // Fast targets are harder to track.
    // Capped by a miss distance at the target, so far shots are not hopeless (players
    // aim in metres at the target, not in degrees).
    const fresh = v.tick - this.enemySince < 45;
    const tspeed = Math.hypot(t.vx, t.vy, t.vz);
    const angular =
      0.015 + (1 - this.skill) * 0.08 + (fresh ? 0.04 : 0) + Math.min(0.06, tspeed * 0.0015);
    const metres = 0.5 + (1 - this.skill) * 2 + (fresh ? 1 : 0) + Math.min(2, tspeed * 0.03);
    const err = Math.min(angular, metres / Math.max(d, 1) + 0.003);
    const n = v.tick * 0.05 + this.noisePhase;
    const yaw = Math.atan2(-dx, -dz) + err * (Math.sin(n) + 0.5 * Math.sin(n * 2.7));
    pitch += err * 0.6 * Math.sin(n * 1.3 + 1);
    // React after a short delay, and never into a wall right in front of us.
    const reaction = Math.round(6 + (1 - this.skill) * 20);
    const fire =
      v.tick - this.enemySince >= reaction &&
      (def.splashRadius === 0 || d > def.splashRadius * 0.8);
    return { yaw, pitch, slot: has(weapon), fire };
  }

  /** Best carried weapon for this shot, sticking with the current one unless another is clearly better. */
  private chooseWeapon(s: BotSelf, t: BotPlayer, d: number, airborne: boolean): number {
    let best = -1;
    let bestScore = -Infinity;
    for (const w of s.weapons) {
      const def = WEAPONS[w]!;
      if (def.damage <= 0) continue; // repair tools
      let score = weaponScore(def, s, t, d, airborne);
      if (w === this.weaponChoice) score += 0.3;
      if (score > bestScore) [best, bestScore] = [w, score];
    }
    if (best < 0) best = s.weapons[0]!;
    this.weaponChoice = best;
    return best;
  }
}

/**
 * How well a weapon suits a shot (higher is better; negative: don't). Driven
 * by the weapon's data, so new rows get sensible use without code.
 */
export function weaponScore(
  def: (typeof WEAPONS)[number],
  s: Pick<BotSelf, 'y' | 'energy'>,
  t: Pick<BotPlayer, 'y' | 'vx' | 'vy' | 'vz'>,
  d: number,
  airborne: boolean,
): number {
  const speed = Math.hypot(t.vx, t.vy, t.vz);
  if (def.kind === WeaponKind.Hitscan) {
    if (d > def.range) return -10;
    if (def.powerScaled) {
      if (s.energy < def.energyCost * 0.9) return -5;
      return (d > 60 ? 2.6 : 0.6) - (speed > 35 ? 1 : 0);
    }
    if (s.energy < def.energyCost) return -5;
    if (def.range < 10) return d < def.range * 0.9 ? 3 : -10; // close-range zapper
    if (def.spinUpTicks > 0) return d < 140 ? 2.2 : 0.8;
    return d > 90 || (airborne && d > 40) ? 1.8 : 0.8;
  }
  const reach = (def.projectileSpeed * def.lifetimeTicks) / 60;
  if (d > reach * (def.gravityScale > 0 ? 0.6 : 0.85)) return -10;
  if (def.splashRadius > 0 && d < def.splashRadius * 0.8) return -10; // would splash ourselves
  if (def.homingDegPerSec > 0)
    return airborne && d < def.lockRange ? 2.8 : d < def.lockRange ? 1.2 : -1;
  if (def.gravityScale > 0 && def.splashRadius > 10)
    return !airborne && d > 60 && d < 220 ? 2.4 : -1;
  if (def.bounce > 0) return t.y < s.y - 2 && d < 40 ? 2 : 0.2;
  if (def.burst > 1) return d < 60 ? 2 : 0.5;
  if (def.splashRadius === 0) return d < 70 ? 1.7 : 0.6;
  if (airborne && d > 40) return 1.2;
  return d < 90 ? 1.9 : 0.9;
}
