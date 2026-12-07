import type { LoadedMap, TeamId } from '../terrain/map.js';
import { dequantizeYaw, quantizeYaw } from '../movement/input.js';
import { setDeployed, type DeployedPiece, type MoveWorld } from '../movement/world.js';
import type { Shot } from '../combat/combat.js';
import type { Target } from '../combat/projectiles.js';
import { traceHitscan } from '../combat/hitscan.js';
import { WEAPONS } from '../combat/weapons.js';
import { DEPLOYABLES, type Loadout } from '../combat/armor.js';
import {
  StructureTable,
  TURRET_NAMES,
  TURRET_WEAPONS,
  TurretTable,
  ctfRules,
  type CtfRules,
  type TurretDef,
} from './rules.js';

/** Target ids at or above this are structures (players use 1-255). */
export const STRUCTURE_ID_BASE = 256;

export const enum StructureKind {
  Generator = 0,
  Station = 1,
  Sensor = 2,
  Turret = 3,
  MiniTurret = 4,
  MotionSensor = 5,
  Beacon = 6,
  RemoteStation = 7,
  ForceField = 8,
  JumpPad = 9,
  /** Vehicle pad (Launch Pad): spawns vehicles while powered. */
  LaunchPad = 10,
}

export const STRUCTURE_KIND_NAMES = [
  'Generator',
  'Station',
  'Sensor',
  'Turret',
  'MiniTurret',
  'MotionSensor',
  'Beacon',
  'RemoteStation',
  'ForceField',
  'JumpPad',
  'LaunchPad',
];

/** Deployed structures that are part of the movement world (walls, pads). */
export function deployedPieces(
  structures: readonly {
    kind: number;
    online: boolean;
    x: number;
    y: number;
    z: number;
    yaw: number;
  }[],
): DeployedPiece[] {
  const out: DeployedPiece[] = [];
  for (const s of structures) {
    if (!s.online) continue;
    if (s.kind === StructureKind.ForceField)
      out.push({ kind: 'wall', x: s.x, y: s.y, z: s.z, yaw: s.yaw });
    else if (s.kind === StructureKind.JumpPad)
      out.push({ kind: 'pad', x: s.x, y: s.y, z: s.z, yaw: 0 });
  }
  return out;
}

export const enum FlagState {
  Home = 0,
  Carried = 1,
  Dropped = 2,
}

export const enum MatchPhase {
  Warmup = 0,
  Playing = 1,
  Ended = 2,
}

export const MATCH_PHASE_NAMES = ['warmup', 'playing', 'ended'] as const;

export interface TurretState {
  row: number;
  def: TurretDef;
  weapon: number;
  /** Current aim (radians, same convention as the player's view). */
  yaw: number;
  pitch: number;
  cooldown: number;
  /** Target player id, or -1. */
  target: number;
  /** Ticks until the target is chosen again. */
  retarget: number;
  shots: number;
}

export interface Structure {
  id: number;
  kind: StructureKind;
  team: TeamId;
  x: number;
  y: number;
  z: number;
  yaw: number;
  radius: number;
  height: number;
  health: number;
  maxHealth: number;
  /** False once destroyed, until repaired to the online fraction. */
  online: boolean;
  /** Online and (if it needs power) its team has a working generator. */
  powered: boolean;
  /** Player who deployed it, or -1 for map structures. */
  owner: number;
  turret: TurretState | null;
}

export interface Flag {
  team: TeamId;
  state: FlagState;
  carrier: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  home: [number, number, number];
  /** While dropped: ticks until it returns by itself. */
  returnTicks: number;
}

/** A player as the game rules see it. */
export interface GamePlayer {
  id: number;
  team: TeamId;
  alive: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  height: number;
  /** Wearing a sensor jammer: hidden from sensors, turrets engage only up close. */
  jammed?: boolean;
  /** In a vehicle: can't pick up or return flags. */
  mounted?: boolean;
}

export type CtfEvent =
  | { k: 'flag'; team: TeamId; action: 'take' | 'drop' | 'return' | 'capture'; by: number }
  /** The server must set this player's carrying bit (it changes movement). */
  | { k: 'carry'; id: number; on: 0 | 1 }
  | { k: 'power'; team: TeamId; on: boolean }
  | { k: 'structure'; id: number; online: boolean; by: number }
  | { k: 'phase'; phase: MatchPhase }
  /** The end screen is over: load the next map. */
  | { k: 'nextMap'; mapId: string }
  /** Arena: a round entered a state (loadout: DT_ArenaLoadouts row index; winner on 'end'). */
  | {
      k: 'round';
      round: number;
      state: 'freeze' | 'live' | 'end';
      winner: TeamId | -1;
      loadout: number;
    };

export interface PlayerScore {
  score: number;
  kills: number;
  deaths: number;
  captures: number;
  returns: number;
  flagTakes: number;
  repairs: number;
  destroys: number;
}

const emptyScore = (): PlayerScore => ({
  score: 0,
  kills: 0,
  deaths: 0,
  captures: 0,
  returns: 0,
  flagTakes: 0,
  repairs: 0,
  destroys: 0,
});

const KIND_BY_NAME = {
  generator: StructureKind.Generator,
  station: StructureKind.Station,
  sensor: StructureKind.Sensor,
  turret: StructureKind.Turret,
  launchpad: StructureKind.LaunchPad,
} as const;

/** Gravity for dropped flags (m/s²). */
const FLAG_GRAVITY = 20;
/** Fraction of its range at which a turret still sees a jammed player. */
const JAMMED_TURRET_RANGE = 0.35;
/** Turrets re-pick a target this often (ticks). */
const RETARGET_TICKS = 12;

/**
 * Capture the Flag rules, base structures and the match clock. Pure game
 * logic: the server feeds it players every tick and applies what it returns
 * (carry changes, damage, shots), so it can be tested without sockets.
 */
export class CtfGame {
  readonly rules: CtfRules;
  structures: Structure[] = [];
  flags: [Flag, Flag];
  /** Captures per team. */
  captures: [number, number] = [0, 0];
  phase = MatchPhase.Warmup;
  /** Ticks left in the current phase (warmup counts down only once enough players are in). */
  phaseTicks: number;
  readonly scores = new Map<number, PlayerScore>();
  readonly votes = new Map<number, string>();
  /** Team power: true while at least one generator is online. */
  power: [boolean, boolean] = [true, true];
  /** Repair points not yet turned into score, per player. */
  private repairCredit = new Map<number, number>();
  private carrierLast = new Map<number, GamePlayer>();
  private nextStructureId = 0;
  /** Enemy players a team's sensors see this tick (ids). */
  spotted = new Set<number>();

  constructor(
    readonly map: LoadedMap,
    readonly world: MoveWorld,
    readonly tickRate: number,
    /** Maps offered in the end-of-match vote. */
    readonly mapPool: readonly string[] = [map.def.id],
    rules: Partial<CtfRules> = {},
  ) {
    this.rules = { ...ctfRules(), ...rules };
    this.phaseTicks = this.secs(this.rules.warmupSeconds);
    const flagHome = (team: TeamId): [number, number, number] => {
      const st = map.structures.find((s) => s.kind === 'flag' && s.team === team);
      if (st) return [...st.position];
      const sp = map.spawns.find((s) => s.team === team)!.position;
      return [sp[0], sp[1], sp[2]];
    };
    this.flags = [this.newFlag(0, flagHome(0)), this.newFlag(1, flagHome(1))];
    for (const st of map.structures) {
      if (st.kind === 'flag') continue;
      this.addStructure(KIND_BY_NAME[st.kind], st.team, st.position, st.yaw, -1);
    }
    this.updatePower();
  }

  protected secs(s: number): number {
    return Math.round(s * this.tickRate);
  }

  private newFlag(team: TeamId, home: [number, number, number]): Flag {
    return {
      team,
      state: FlagState.Home,
      carrier: -1,
      x: home[0],
      y: home[1],
      z: home[2],
      vx: 0,
      vy: 0,
      vz: 0,
      home,
      returnTicks: 0,
    };
  }

  // ------------------------------------------------------------ structures

  addStructure(
    kind: StructureKind,
    team: TeamId,
    pos: readonly [number, number, number],
    yaw: number,
    owner: number,
  ): Structure {
    let radius: number;
    let height: number;
    let health: number;
    let turret: TurretState | null = null;
    if (kind === StructureKind.Turret || kind === StructureKind.MiniTurret) {
      const row = TURRET_NAMES.indexOf(kind === StructureKind.Turret ? 'BaseTurret' : 'MiniTurret');
      const def = TurretTable.rows[TURRET_NAMES[row]!]!;
      ({ radius, height, health } = def);
      turret = {
        row,
        def,
        weapon: TURRET_WEAPONS[row]!,
        yaw,
        pitch: 0,
        cooldown: 0,
        target: -1,
        retarget: 0,
        shots: 0,
      };
    } else {
      const def = StructureTable.rows[STRUCTURE_KIND_NAMES[kind]!]!;
      ({ radius, height, health } = def);
    }
    const s: Structure = {
      id: this.nextStructureId++,
      kind,
      team,
      x: pos[0],
      y: pos[1],
      z: pos[2],
      yaw,
      radius,
      height,
      health,
      maxHealth: health,
      online: true,
      powered: true,
      owner,
      turret,
    };
    this.structures.push(s);
    this.updatePower();
    return s;
  }

  removeStructure(id: number): void {
    this.structures = this.structures.filter((s) => s.id !== id);
    this.syncWorld();
  }

  /** Keep the movement world's deployed walls and pads in step with the structures. */
  private syncWorld(): void {
    setDeployed(this.world, deployedPieces(this.structures));
  }

  structure(targetId: number): Structure | undefined {
    const id = targetId - STRUCTURE_ID_BASE;
    return this.structures.find((s) => s.id === id);
  }

  private needsPower(s: Structure): boolean {
    if (s.kind === StructureKind.Generator) return false;
    if (s.turret) return s.turret.def.needsPower === 1;
    // Deployables carry their own power; map stations and sensors need the generator.
    return s.owner < 0;
  }

  /** Recompute team power and each structure's powered state. Returns power changes. */
  private updatePower(): CtfEvent[] {
    const out: CtfEvent[] = [];
    for (const team of [0, 1] as const) {
      const gens = this.structures.filter(
        (s) => s.kind === StructureKind.Generator && s.team === team,
      );
      // A base without generators (a test map) is always powered.
      const on = gens.length === 0 || gens.some((g) => g.online);
      if (on !== this.power[team]) out.push({ k: 'power', team, on });
      this.power[team] = on;
    }
    for (const s of this.structures)
      s.powered = s.online && (!this.needsPower(s) || this.power[s.team]);
    return out;
  }

  /** Structures as hittable targets (ids from STRUCTURE_ID_BASE; too heavy to push). */
  targets(): Target[] {
    return this.structures.map((s) => ({
      id: STRUCTURE_ID_BASE + s.id,
      x: s.x,
      y: s.y,
      z: s.z,
      radius: s.radius,
      height: s.height,
      alive: true,
      mass: 1e12,
    }));
  }

  /** Damage a structure. Destroying it can cut its team's power. */
  damageStructure(targetId: number, amount: number, by: number, byTeam: TeamId | -1): CtfEvent[] {
    const s = this.structure(targetId);
    if (!s || amount <= 0 || s.team === byTeam || !s.online) {
      if (s && !s.online) s.health = Math.max(0, s.health - amount);
      return [];
    }
    s.health = Math.max(0, s.health - amount);
    if (s.health > 0) return [];
    s.online = false;
    if (s.kind === StructureKind.ForceField || s.kind === StructureKind.JumpPad) this.syncWorld();
    this.credit(by).destroys++;
    this.credit(by).score += this.rules.destroyScore;
    const out: CtfEvent[] = [{ k: 'structure', id: s.id, online: false, by }];
    if (s.turret) s.turret.target = -1;
    return out.concat(this.updatePower());
  }

  /** Repair a structure (friendly repair beam). Brings it back online at the online fraction. */
  repairStructure(targetId: number, amount: number, by: number, byTeam: TeamId): CtfEvent[] {
    const s = this.structure(targetId);
    if (!s || s.team !== byTeam || s.health >= s.maxHealth) return [];
    const before = s.health;
    s.health = Math.min(s.maxHealth, s.health + amount);
    const credit = (this.repairCredit.get(by) ?? 0) + (s.health - before);
    const whole = Math.floor(credit / 100);
    this.repairCredit.set(by, credit - whole * 100);
    if (whole > 0) {
      this.credit(by).repairs += whole * 100;
      this.credit(by).score += whole * this.rules.repairScorePer100;
    }
    const def =
      s.turret === null
        ? StructureTable.rows[STRUCTURE_KIND_NAMES[s.kind]!]!
        : { onlineFraction: 0.5 };
    if (!s.online && s.health >= s.maxHealth * def.onlineFraction) {
      s.online = true;
      if (s.kind === StructureKind.ForceField || s.kind === StructureKind.JumpPad) this.syncWorld();
      return [{ k: 'structure', id: s.id, online: true, by } as CtfEvent].concat(
        this.updatePower(),
      );
    }
    return [];
  }

  /** The friendly Launch Pad this player stands at (powered or not), if any. */
  launchPadFor(p: GamePlayer): Structure | null {
    const range = StructureTable.rows.LaunchPad!.range;
    for (const s of this.structures) {
      if (s.kind !== StructureKind.LaunchPad || s.team !== p.team) continue;
      if (Math.hypot(p.x - s.x, p.y - s.y, p.z - s.z) <= range + s.radius) return s;
    }
    return null;
  }

  /** The powered friendly inventory station this player can use, if any. */
  stationFor(p: GamePlayer): Structure | null {
    let best: Structure | null = null;
    let bestD = Infinity;
    const range = StructureTable.rows.Station!.range;
    for (const s of this.structures) {
      const station = s.kind === StructureKind.Station || s.kind === StructureKind.RemoteStation;
      if (!station || s.team !== p.team || !s.powered) continue;
      const d = Math.hypot(p.x - s.x, p.y - s.y, p.z - s.z);
      if (d <= range + s.radius && d < bestD) {
        best = s;
        bestD = d;
      }
    }
    return best;
  }

  /**
   * Place a deployable for a player. Returns the reason it was refused, or the
   * new structure. Placement: on open ground in front of the player.
   */
  deploy(
    p: GamePlayer,
    deployable: number,
    at: readonly [number, number, number],
    yaw = 0,
  ): Structure | string {
    const def = DEPLOYABLES[deployable];
    if (!def || (def.turret < 0 && def.structure < 0) || def.maxPerPlayer === 0)
      return 'nothing to deploy';
    if (!p.alive) return 'dead';
    const kind = def.turret >= 0 ? StructureKind.MiniTurret : (def.structure as StructureKind);
    const mine = this.structures.filter((s) => s.owner === p.id && s.kind === kind);
    if (mine.length >= def.maxPerPlayer) return 'already deployed';
    // Snap to the snapshot's 1 cm grid so clients rebuild walls and pads exactly.
    const x = Math.round(at[0] * 100) / 100;
    const z = Math.round(at[2] * 100) / 100;
    if (Math.hypot(x - p.x, z - p.z) > def.range + 1) return 'too far';
    const half = this.world.terrain.half - 5;
    if (Math.abs(x) > half || Math.abs(z) > half) return 'out of bounds';
    const ground = Math.round(this.world.terrain.smoothHeight(x, z) * 100) / 100;
    if (Math.abs(ground - p.y) > 3) return 'needs ground';
    for (const b of this.world.boxes) {
      const dx = x - b.cx;
      const dz = z - b.cz;
      if (Math.abs(dx * b.c - dz * b.s) < b.hx + 1 && Math.abs(dx * b.s + dz * b.c) < b.hz + 1)
        if (ground < b.cy + b.hy && ground + 1.5 > b.cy - b.hy) return 'blocked';
    }
    for (const s of this.structures)
      if (Math.hypot(s.x - x, s.z - z) < s.radius + 2) return 'too close to another structure';
    // Walls face the player; the yaw goes over the wire quantised, so use the quantised value.
    const wallYaw = kind === StructureKind.ForceField ? dequantizeYaw(quantizeYaw(yaw)) : 0;
    const s = this.addStructure(kind, p.team, [x, ground, z], wallYaw, p.id);
    this.syncWorld();
    return s;
  }

  /** Remove everything a player deployed (they left or changed loadout). */
  removeDeployed(playerId: number): void {
    this.structures = this.structures.filter((s) => s.owner !== playerId);
    this.syncWorld();
  }

  /** Where a player respawns if their inventory beacon is up, else null. */
  beaconFor(playerId: number): [number, number, number] | null {
    const b = this.structures.find(
      (s) => s.owner === playerId && s.kind === StructureKind.Beacon && s.online,
    );
    return b ? [b.x + 1.5, b.y + 0.2, b.z] : null;
  }

  /** Recompute which players enemy sensors see (map sensors need power; motion sensors don't). */
  private stepSensors(players: readonly GamePlayer[]): void {
    this.spotted.clear();
    for (const s of this.structures) {
      const range =
        s.kind === StructureKind.Sensor || s.kind === StructureKind.MotionSensor
          ? StructureTable.rows[STRUCTURE_KIND_NAMES[s.kind]!]!.range
          : 0;
      if (range <= 0 || !s.powered) continue;
      for (const p of players) {
        if (!p.alive || p.team === s.team || p.jammed || this.spotted.has(p.id)) continue;
        if (Math.hypot(p.x - s.x, p.y - s.y, p.z - s.z) <= range) this.spotted.add(p.id);
      }
    }
  }

  // ------------------------------------------------------------ scores

  credit(id: number): PlayerScore {
    let s = this.scores.get(id);
    if (!s) this.scores.set(id, (s = emptyScore()));
    return s;
  }

  /** Record a kill (server calls this from its damage code). */
  kill(attacker: number, victim: number, attackerTeam: TeamId | -1, victimTeam: TeamId): void {
    this.credit(victim).deaths++;
    if (attacker !== victim && attackerTeam !== victimTeam && attacker < STRUCTURE_ID_BASE) {
      const a = this.credit(attacker);
      a.kills++;
      if (this.phase === MatchPhase.Playing) a.score += this.rules.killScore;
    }
  }

  forget(playerId: number): void {
    this.scores.delete(playerId);
    this.votes.delete(playerId);
    this.carrierLast.delete(playerId);
  }

  // ------------------------------------------------------------ flags and clock

  /** Whether players can be hurt now (Arena: not during the freeze before a round). */
  damageOn(): boolean {
    return true;
  }

  /** Whether dead players respawn on their timer (Arena: not inside a live round). */
  canRespawn(): boolean {
    return true;
  }

  /** A fixed loadout everyone must use now (Arena rounds), or null for free choice. */
  forcedLoadout(): Loadout | null {
    return null;
  }

  /** The flag a player is carrying, if any. */
  carriedBy(id: number): Flag | null {
    return this.flags.find((f) => f.state === FlagState.Carried && f.carrier === id) ?? null;
  }

  /** One tick of rules: flags, captures, returns, the match clock. */
  step(players: readonly GamePlayer[]): CtfEvent[] {
    const out: CtfEvent[] = [];
    this.stepClock(players, out);
    this.stepSensors(players);
    if (this.phase === MatchPhase.Playing) {
      const byId = new Map(players.map((p) => [p.id, p]));
      for (const f of this.flags) this.stepFlag(f, players, byId, out);
    }
    return out;
  }

  protected stepClock(players: readonly GamePlayer[], out: CtfEvent[]): void {
    switch (this.phase) {
      case MatchPhase.Warmup:
        if (players.length < this.rules.minPlayersToStart) {
          this.phaseTicks = this.secs(this.rules.warmupSeconds);
          return;
        }
        if (--this.phaseTicks <= 0) this.startMatch(out);
        return;
      case MatchPhase.Playing:
        if (--this.phaseTicks <= 0 || this.captures.some((c) => c >= this.rules.captureLimit))
          this.endMatch(out);
        return;
      case MatchPhase.Ended:
        if (--this.phaseTicks <= 0) out.push({ k: 'nextMap', mapId: this.voteWinner() });
        return;
    }
  }

  /** Start the match now: fresh flags, structures and scores. */
  startMatch(out: CtfEvent[] = []): CtfEvent[] {
    this.phase = MatchPhase.Playing;
    this.phaseTicks = this.secs(this.rules.matchSeconds);
    this.captures = [0, 0];
    for (const f of this.flags) {
      if (f.state === FlagState.Carried) out.push({ k: 'carry', id: f.carrier, on: 0 });
      this.sendHome(f);
    }
    this.structures = this.structures.filter((s) => s.owner < 0);
    this.syncWorld();
    for (const s of this.structures) {
      s.health = s.maxHealth;
      s.online = true;
      if (s.turret) s.turret.target = -1;
    }
    out.push(...this.updatePower());
    for (const s of this.scores.values()) Object.assign(s, emptyScore());
    this.votes.clear();
    out.push({ k: 'phase', phase: MatchPhase.Playing });
    return out;
  }

  endMatch(out: CtfEvent[] = []): CtfEvent[] {
    this.phase = MatchPhase.Ended;
    this.phaseTicks = this.secs(this.rules.endSeconds);
    for (const f of this.flags) {
      if (f.state === FlagState.Carried) out.push({ k: 'carry', id: f.carrier, on: 0 });
      this.sendHome(f);
    }
    out.push({ k: 'phase', phase: MatchPhase.Ended });
    return out;
  }

  /** 0 or 1 for a winning team, -1 for a draw. */
  winner(): TeamId | -1 {
    const [a, b] = this.captures;
    return a === b ? -1 : a > b ? 0 : 1;
  }

  vote(playerId: number, mapId: string): boolean {
    if (this.phase !== MatchPhase.Ended || !this.mapPool.includes(mapId)) return false;
    this.votes.set(playerId, mapId);
    return true;
  }

  /** Most votes wins; with no votes (or a tie) the next map in the pool after the current one. */
  voteWinner(): string {
    const tally = new Map<string, number>();
    for (const m of this.votes.values()) tally.set(m, (tally.get(m) ?? 0) + 1);
    const i = this.mapPool.indexOf(this.map.def.id);
    const rotation = this.mapPool[(i + 1) % this.mapPool.length] ?? this.map.def.id;
    let best = rotation;
    let bestN = tally.get(rotation) ?? 0;
    for (const [m, n] of tally) if (n > bestN) [best, bestN] = [m, n];
    return best;
  }

  private sendHome(f: Flag): void {
    f.state = FlagState.Home;
    f.carrier = -1;
    [f.x, f.y, f.z] = f.home;
    f.vx = f.vy = f.vz = 0;
    f.returnTicks = 0;
  }

  private stepFlag(
    f: Flag,
    players: readonly GamePlayer[],
    byId: Map<number, GamePlayer>,
    out: CtfEvent[],
  ): void {
    const r = this.rules;
    const near = (p: GamePlayer, x: number, y: number, z: number, radius: number) =>
      Math.abs(p.x - x) <= radius + 1 &&
      Math.abs(p.z - z) <= radius + 1 &&
      Math.hypot(p.x - x, p.z - z) <= radius &&
      y >= p.y - radius &&
      y <= p.y + p.height + radius;

    if (f.state === FlagState.Carried) {
      const c = byId.get(f.carrier);
      if (c && c.alive) {
        f.x = c.x;
        f.y = c.y + c.height;
        f.z = c.z;
        this.carrierLast.set(c.id, c);
        // Capture: carrier at their own flag stand while their flag is home.
        const own = this.flags[c.team];
        if (
          own.state === FlagState.Home &&
          near(c, own.home[0], own.home[1], own.home[2], r.captureRadius)
        ) {
          this.captures[c.team]++;
          const sc = this.credit(c.id);
          sc.captures++;
          sc.score += r.captureScore;
          out.push({ k: 'flag', team: f.team, action: 'capture', by: c.id });
          out.push({ k: 'carry', id: c.id, on: 0 });
          this.sendHome(f);
        }
        return;
      }
      // Carrier died or left: the flag drops where they were, tossed along with their motion.
      const last = c ?? this.carrierLast.get(f.carrier);
      out.push({ k: 'flag', team: f.team, action: 'drop', by: f.carrier });
      if (c) out.push({ k: 'carry', id: c.id, on: 0 });
      this.carrierLast.delete(f.carrier);
      f.state = FlagState.Dropped;
      f.carrier = -1;
      f.returnTicks = this.secs(r.flagReturnSeconds);
      if (last) {
        f.x = last.x;
        f.y = last.y + 1;
        f.z = last.z;
        f.vx = last.vx * 0.5;
        f.vy = Math.max(0, last.vy * 0.5) + r.dropTossSpeed;
        f.vz = last.vz * 0.5;
      }
      return;
    }

    if (f.state === FlagState.Dropped) {
      this.fall(f);
      if (--f.returnTicks <= 0) {
        out.push({ k: 'flag', team: f.team, action: 'return', by: -1 });
        this.sendHome(f);
        return;
      }
    }

    for (const p of players) {
      if (!p.alive || p.mounted || !near(p, f.x, f.y, f.z, r.pickupRadius)) continue;
      if (p.team === f.team) {
        if (f.state === FlagState.Dropped) {
          const sc = this.credit(p.id);
          sc.returns++;
          sc.score += r.returnScore;
          out.push({ k: 'flag', team: f.team, action: 'return', by: p.id });
          this.sendHome(f);
          return;
        }
        continue;
      }
      if (this.carriedBy(p.id)) continue;
      f.state = FlagState.Carried;
      f.carrier = p.id;
      this.carrierLast.set(p.id, p);
      this.credit(p.id).flagTakes++;
      out.push({ k: 'flag', team: f.team, action: 'take', by: p.id });
      out.push({ k: 'carry', id: p.id, on: 1 });
      return;
    }
  }

  /** Dropped flags fall to the ground (terrain or block tops) and stop. */
  private fall(f: Flag): void {
    if (f.vx === 0 && f.vy === 0 && f.vz === 0) return;
    const dt = 1 / this.tickRate;
    f.vy -= FLAG_GRAVITY * dt;
    let nx = f.x + f.vx * dt;
    let nz = f.z + f.vz * dt;
    const half = this.world.terrain.half - 2;
    nx = Math.max(-half, Math.min(half, nx));
    nz = Math.max(-half, Math.min(half, nz));
    const ny = f.y + f.vy * dt;
    const ground = groundAt(this.world, nx, nz, f.y);
    f.x = nx;
    f.z = nz;
    if (ny <= ground) {
      f.y = ground;
      f.vx = f.vy = f.vz = 0;
    } else f.y = ny;
  }

  // ------------------------------------------------------------ turrets

  /**
   * Turrets: pick the nearest visible enemy in range, turn toward where it will
   * be (lead by the bolt's flight time), fire when on target. Server only.
   */
  stepTurrets(players: readonly GamePlayer[], out: Shot[]): void {
    for (const s of this.structures) {
      const t = s.turret;
      if (!t) continue;
      if (t.cooldown > 0) t.cooldown--;
      if (!s.powered) {
        t.target = -1;
        continue;
      }
      const mx = s.x;
      const my = s.y + s.height * 0.85;
      const mz = s.z;
      if (--t.retarget <= 0) {
        t.retarget = RETARGET_TICKS;
        t.target = -1;
        let bestD = t.def.range;
        for (const p of players) {
          if (!p.alive || p.team === s.team) continue;
          const d = Math.hypot(p.x - mx, p.y + p.height * 0.5 - my, p.z - mz);
          // Jammed players show up only close to the turret.
          if (p.jammed && d > t.def.range * JAMMED_TURRET_RANGE) continue;
          if (d < bestD && this.visible(mx, my, mz, p.x, p.y + p.height * 0.6, p.z, d)) {
            bestD = d;
            t.target = p.id;
          }
        }
      }
      const p = players.find((q) => q.id === t.target);
      if (!p || !p.alive) {
        t.target = -1;
        continue;
      }
      const w = WEAPONS[t.weapon]!;
      // Lead: where the target will be when the bolt arrives (two refinement passes).
      let ax = p.x;
      let ay = p.y + p.height * 0.55;
      let az = p.z;
      for (let i = 0; i < 2; i++) {
        const tof = Math.hypot(ax - mx, ay - my, az - mz) / w.projectileSpeed;
        ax = p.x + p.vx * tof * t.def.leadQuality;
        ay = p.y + p.height * 0.55 + p.vy * tof * t.def.leadQuality;
        az = p.z + p.vz * tof * t.def.leadQuality;
      }
      const dx = ax - mx;
      const dy = ay - my;
      const dz = az - mz;
      const dist = Math.hypot(dx, dy, dz) || 1;
      const wantYaw = Math.atan2(-dx, -dz);
      const wantPitch = Math.asin(dy / dist);
      const turn = (t.def.turnDegPerTick * Math.PI) / 180;
      let dyaw = wantYaw - t.yaw;
      dyaw = Math.atan2(Math.sin(dyaw), Math.cos(dyaw));
      t.yaw += Math.max(-turn, Math.min(turn, dyaw));
      t.pitch += Math.max(-turn, Math.min(turn, wantPitch - t.pitch));
      const err = Math.hypot(dyaw, wantPitch - t.pitch);
      if (t.cooldown > 0 || err > (t.def.fireConeDeg * Math.PI) / 180) continue;
      t.cooldown = w.refireTicks;
      t.shots = (t.shots + 1) & 0xffff;
      const cp = Math.cos(t.pitch);
      const fx = -Math.sin(t.yaw) * cp;
      const fy = Math.sin(t.pitch);
      const fz = -Math.cos(t.yaw) * cp;
      const o = s.radius + 0.6;
      out.push({
        owner: STRUCTURE_ID_BASE + s.id,
        counter: t.shots,
        weapon: t.weapon,
        ox: mx + fx * o,
        oy: my + fy * o,
        oz: mz + fz * o,
        dx: fx,
        dy: fy,
        dz: fz,
        vx: fx * w.projectileSpeed,
        vy: fy * w.projectileSpeed,
        vz: fz * w.projectileSpeed,
      });
    }
  }

  /** Line of sight through the world (terrain and blocks). */
  visible(
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number,
    d: number,
  ): boolean {
    if (d < 1e-3) return true;
    const r = traceHitscan(
      ax,
      ay,
      az,
      (bx - ax) / d,
      (by - ay) / d,
      (bz - az) / d,
      d,
      -1,
      this.world,
      [],
    );
    return r.dist >= d - 0.75;
  }
}

/** Highest walkable surface under (x, z) at or below `y` + 0.5: terrain or a block top. */
export function groundAt(world: MoveWorld, x: number, z: number, y = Infinity): number {
  let g = world.terrain.smoothHeight(x, z);
  for (const b of world.boxes) {
    const dx = x - b.cx;
    const dz = z - b.cz;
    if (Math.abs(dx * b.c - dz * b.s) > b.hx || Math.abs(dx * b.s + dz * b.c) > b.hz) continue;
    const top = b.cy + b.hy;
    if (top > g && top <= y + 0.5) g = top;
  }
  return g;
}

/**
 * Client side of the deployed world: rebuild walls and pads from a snapshot's
 * structures when they change (yaw arrives quantised). Returns the new key;
 * pass the previous one to skip unchanged snapshots.
 */
export function syncDeployedWorld(
  world: MoveWorld,
  structures: readonly {
    kind: number;
    online: boolean;
    x: number;
    y: number;
    z: number;
    yaw: number;
  }[],
  prevKey: string,
): string {
  const pieces = deployedPieces(
    structures
      .filter((s) => s.kind === StructureKind.ForceField || s.kind === StructureKind.JumpPad)
      .map((s) => ({ ...s, yaw: dequantizeYaw(s.yaw) })),
  );
  const key = pieces.map((p) => `${p.kind}${p.x},${p.y},${p.z},${p.yaw}`).join(';');
  if (key !== prevKey) setDeployed(world, pieces);
  return key;
}
