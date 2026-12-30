import type { Spot } from './mapgen';
import { FENCE_R, FENCE_SECTIONS, KILL_ZONE_R, TOP_Y, fenceSection, sectionAt } from './mountain';

/**
 * The Rotters: Last Chopper Out's zombie crowd (phase 1). A Rotter is not a character: no
 * Humanoid, no body, no pathfinding. The server keeps each one as a few numbers and moves it
 * here, a step a frame: up its trail through the forest, to the fence, through the fence once a
 * section falls, and on at the nearest player. Clients draw them from compact snapshots
 * (client/modes/rotters.ts) and shots hit simple upright capsules (server/game/horde.ts).
 * Pure rules, no Roblox APIs, so the tests can run whole waves.
 */
export type RotterKind = 'shambler' | 'runner' | 'brute' | 'climber' | 'crow' | 'bloater' | 'honker' | 'spitter' | 'boar';
/** Every kind, in the order snapshots number them (a byte each). */
export const ROTTER_KINDS: RotterKind[] = ['shambler', 'runner', 'brute', 'climber', 'crow', 'bloater', 'honker', 'spitter', 'boar'];

export interface RotterDef {
  hp: number;
  /** Walking speed, studs a second. */
  speed: number;
  /** Fence damage a second while at a standing section. */
  fenceDps: number;
  /** Damage a second to the radio beacon (0: never goes for it). */
  beaconDps: number;
  /** Damage per bite, and seconds between bites. */
  bite: number;
  biteEvery: number;
  /** How close it must be to bite, studs (to the target's middle). */
  reach: number;
  /** Its capsule: radius and height (from its feet). */
  radius: number;
  height: number;
  /** What it does besides walking and biting (plan phase 5): each special breaks one lazy habit. */
  ram?: boolean;
  leap?: boolean;
  fly?: boolean;
  pops?: boolean;
  honks?: boolean;
  spits?: boolean;
  boss?: boolean;
  /** Its name on screen. */
  name: string;
}

export const ROTTERS: Record<RotterKind, RotterDef> = {
  // The everyday Rotter: slow, takes a few hits (about 9 Corn Popper kernels, or one egg).
  shambler: { name: 'Shambler', hp: 60, speed: 8.5, fenceDps: 9, beaconDps: 5, bite: 12, biteEvery: 1.2, reach: 4.6, radius: 1.8, height: 5.4 },
  // A rotten chicken: small and quick, but one good shot drops it (5.02).
  runner: { name: 'Runner', hp: 16, speed: 17, fenceDps: 4, beaconDps: 3, bite: 7, biteEvery: 0.7, reach: 3.6, radius: 1.1, height: 3.2 },
  // A rotten cow: shoulders to the wire and flattens a section in seconds, so everyone has to focus it (5.03).
  brute: { name: 'Brute', hp: 480, speed: 6.5, fenceDps: 85, beaconDps: 20, bite: 30, biteEvery: 1.8, reach: 6.2, radius: 2.8, height: 7.6, ram: true },
  // A scarecrow: leaps the fence instead of breaking it (5.04).
  climber: { name: 'Climber', hp: 40, speed: 10, fenceDps: 0, beaconDps: 5, bite: 10, biteEvery: 1, reach: 4.4, radius: 1.5, height: 6, leap: true },
  // Crows fly in at jetpack height and go for anyone up in the air or on the tower (5.05).
  crow: { name: 'Crow', hp: 12, speed: 30, fenceDps: 0, beaconDps: 0, bite: 6, biteEvery: 1, reach: 4, radius: 1.3, height: 1.6, fly: true },
  // A swollen pig: bursts into a stinking cloud that blinds and slows (5.06). Shoot it far off.
  bloater: { name: 'Bloater', hp: 70, speed: 6, fenceDps: 6, beaconDps: 0, bite: 0, biteEvery: 1, reach: 5, radius: 2.3, height: 5.6, pops: true },
  // A goose: screams to call the horde onto you, so it has to die first (5.07).
  honker: { name: 'Honker', hp: 34, speed: 12, fenceDps: 3, beaconDps: 3, bite: 8, biteEvery: 1, reach: 3.8, radius: 1.3, height: 4.2, honks: true },
  // A rotten hen: stops at the treeline and spits at you from there (5.08).
  spitter: { name: 'Spitter', hp: 30, speed: 9, fenceDps: 3, beaconDps: 3, bite: 8, biteEvery: 1, reach: 3.8, radius: 1.3, height: 3.8, spits: true },
  // The final wave's boss: a barn-sized boar that takes the whole team (5.09).
  boar: { name: 'The Old Boar', hp: 2400, speed: 7, fenceDps: 220, beaconDps: 0, bite: 45, biteEvery: 1.6, reach: 8.5, radius: 4.5, height: 11, ram: true, boss: true },
};

/** A Honker calls everything this near onto whoever it saw... */
export const HONK_REACH = 120;
/** ...when someone comes this close, then waits this long before screaming again. */
export const HONK_SEE = 70;
export const HONK_EVERY = 7;
/** A Spitter's range, seconds between spits, and the glob's speed, damage and how close it must land. */
export const SPIT_RANGE = 200;
export const SPIT_EVERY = 3.5;
export const SPIT_SPEED = 55;
export const SPIT_DAMAGE = 12;
export const SPIT_HIT = 5;
/** A Bloater's cloud: how wide, how long it blinds and slows, how much it slows and what it costs. */
export const GAS_RADIUS = 14;
export const GAS_SECONDS = 4;
export const GAS_SLOW = 0.6;
export const GAS_DAMAGE = 8;
/** Crows circle the hilltop this far out and this high above it, and hunt anyone this high off the ground. */
export const CROW_CIRCLE = 130;
export const CROW_HEIGHT = 40;
export const AIRBORNE = 8;
/** A crow with nobody up high to chase dives at whoever is nearest after this long. */
export const CROW_BORED = 25;
/** The boar charges at someone this near (and not too near), this fast, for this long, this often. */
export const CHARGE_REACH = 45;
export const CHARGE_SPEED = 3;
export const CHARGE_SECONDS = 1.4;
export const CHARGE_EVERY = 7;
/** A Climber crouches this long at the wire, then sails over in this long, this high. */
const LEAP_WIND = 0.8;
const LEAP_TIME = 1;
const LEAP_HEIGHT = 10;
/** A hit of this share of its health staggers a Rotter for this long (5.10); the boss only a tenth as long, from a tenth. */
export const STAGGER_SHARE = 0.25;
export const STAGGER_SECONDS = 0.35;
/**
 * Coming back on the hill (pacing plan, after phase 6): nothing hurts you for this long, whether you
 * fire or not, and the Rotters this near reel for a moment, so you never get up straight into a
 * ring of teeth (playtest: all three chances gone in 25 seconds). The boss reels for a third as long.
 */
export const HILL_SHIELD_SECONDS = 5;
export const STARTLE_REACH = 30;
export const STARTLE_SECONDS = 1.8;
/** Any hit makes it flinch for this long (drawn). */
export const FLINCH_SECONDS = 0.25;

/**
 * Health of one fence section. Five Shamblers bring one down in about 27 seconds (playtest,
 * Dec 2026: at 600 the first wave's dozen broke straight through and overran a solo player).
 */
export const FENCE_HP = 1200;
/**
 * The radio beacon by the pad (the camp's generator), which the chopper finds the hill by (pacing plan
 * phase 2). If it goes dark the hill is lost. Slow to break: see beaconMaxDps.
 */
export const BEACON_HP = 1000;
/** The lights and the alarm warn at these shares of it. */
export const BEACON_HALF = 0.5;
export const BEACON_LOW = 0.25;
/** A wave held cleanly gives this share back. */
export const BEACON_MEND = 0.25;
/** How near its middle a Rotter stands to hit it, besides its own width. */
const BEACON_R = 4.4;
/**
 * However big the crowd, it loses no more than this a second. Someone alone can't hold the fence and
 * watch it too, so they get 83 seconds from full to get back to it; a team of six, 45.
 */
export function beaconMaxDps(players: number): number {
  return 12 + 2 * (math.clamp(players, 1, 6) - 1);
}
/** A Rotter bound for the beacon turns on a player this close instead. */
export const BEACON_DISTRACT = 16;

/** How bad the beacon is at this share of its health: 0 fine, 1 half, 2 nearly gone, 3 dark. */
export function beaconBand(share: number): number {
  return share <= 0 ? 3 : share <= BEACON_LOW ? 2 : share <= BEACON_HALF ? 1 : 0;
}

/**
 * At most this many Rotters at once, whatever the wave asks (the test switch can go higher). The
 * rest wait their turn (HordeRun.step). 150 until waves grew with the team: phones are untested.
 */
export const MAX_ALIVE = 80;
/**
 * Rotters join a trail this far (studs along it) from its top, in the trees below the hilltop's rim,
 * strung out over START_SPREAD more. From the foot (about 650) every wave began with a minute of
 * nothing but walking (pacing plan phase 1, Dec 2026).
 */
export const START_RUN = 250;
const START_SPREAD = 40;
/** Never this near a player out on the slope: they start further down instead. */
export const START_CLEAR = 90;
/** A Rotter on the slope turns on a player this close who is outside the fence... */
export const NOTICE = 32;
/** ...and gives up past this. */
export const LOSE_INTEREST = 75;
/** Rotters at the fence stand this far out from its line. */
const AT_FENCE = 2.4;
/** How far either side of a trail's middle Rotters walk. */
const LANE = 6;
/**
 * Piling up at a standing section (plan 2.06): the first PILE_GROUND to arrive claw at the wire,
 * the next ones climb on their backs, PILE_ROW to a level and PILE_LEVELS levels high, and any
 * more spill over the top and inside. A crowd that big gets over without breaking it.
 */
export const PILE_GROUND = 5;
export const PILE_ROW = 4;
export const PILE_LEVELS = 2;
/** Studs a level of the pile stands. */
export const PILE_STEP = 2.8;
/** When a section falls, Rotters near it rush the gap this much faster (plan 2.07)... */
export const RUSH = 1.5;
/** ...for this long. */
const RUSH_SECONDS = 6;
/** Climbing Rotters this close to a fresh gap join the rush. */
const RUSH_REACH = 80;

/**
 * Standing beside a damaged section mends it (pacing plan phase 4): about this long from nearly
 * gone to whole, once nothing has clawed at it for MEND_QUIET. One that has fallen stays down.
 */
export const MEND_SECONDS = 6;
export const MEND_QUIET = 1.5;
/** How near the fence line you stand to mend it. */
export const MEND_REACH = 8;

/** 'perch': up in a tree, calling (a Honker event). */
export type RotterState = 'climb' | 'fence' | 'inside' | 'chase' | 'return' | 'fly' | 'perch';

export interface Rotter {
  id: number;
  kind: RotterKind;
  trail: number;
  /** Studs along the trail. */
  s: number;
  /** Studs to the side of the trail's middle. */
  lane: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  hp: number;
  maxHp: number;
  speed: number;
  state: RotterState;
  /** The fence section it is heading for or hitting (-1 for none). */
  section: number;
  /** The section it was sent for (-1: whichever its trail leads to). */
  goal: number;
  /** Where along its section it stands, radians from the section's middle. */
  spot: number;
  /** Seconds until it can bite again. */
  cool: number;
  /** The player it is after (0 for none). */
  target: number;
  /** Hitting the fence or biting this step (for the drawing). */
  attacking: boolean;
  /** Studs above the ground: climbing the pile at the fence. */
  lift: number;
  /** Seconds left rushing a fresh gap. */
  rush: number;
  /** Seconds it can't move, knocked back by a big hit (5.10), and seconds it flinches (drawn). */
  stagger: number;
  flinch: number;
  /** Seconds until its trick is ready again (honk, spit, charge), and seconds left charging. */
  act: number;
  charge: number;
  /** A Climber's leap over the fence: seconds since it reached the wire (-1: not leaping). */
  leap: number;
  /** A crow: where it is on its circle (radians), and seconds since it last hunted. */
  circle: number;
  bored: number;
}

export interface Target {
  id: number;
  x: number;
  y: number;
  z: number;
}

export type HordeEvent =
  | { kind: 'fenceDown'; section: number }
  | { kind: 'bite'; target: number; damage: number; by: number }
  /** A Bloater burst beside someone (it is gone). */
  | { kind: 'pop'; by: number; x: number; y: number; z: number }
  /** A Honker screamed: the horde near it is coming for `target`. */
  | { kind: 'honk'; by: number; target: number; x: number; y: number; z: number }
  /** A Spitter spat at `target`, aiming where they stood. */
  | { kind: 'spit'; by: number; target: number; x: number; y: number; z: number; tx: number; ty: number; tz: number }
  /** The boar lowered its head and charged. */
  | { kind: 'charge'; by: number }
  /** A perched Honker screamed: more Rotters are to come up its trail. */
  | { kind: 'call'; by: number; trail: number; x: number; y: number; z: number }
  /** The beacon got worse: 1 half gone, 2 nearly gone, 3 dark (beaconBand). */
  | { kind: 'beacon'; band: number };

/** Sort by id, oldest first (insertion sort: the lists are short, and it reads the same in Luau and the tests). */
function byId(list: Rotter[]): void {
  for (let i = 1; i < list.size(); i++) {
    const r = list[i];
    let j = i - 1;
    while (j >= 0 && list[j].id > r.id) {
      list[j + 1] = list[j];
      j--;
    }
    list[j + 1] = r;
  }
}

function flatDistance(ax: number, az: number, bx: number, bz: number): number {
  return math.sqrt((ax - bx) ** 2 + (az - bz) ** 2);
}

export class Horde {
  readonly rotters = new Map<number, Rotter>();
  /** Health of each fence section, FENCE_HP when whole, 0 when down. */
  readonly fence: number[] = [];
  /**
   * Levels a pile stands before the rest spill over: PILE_LEVELS normally, one in the last waves
   * (John, Dec 2026: crowds of about 9 at a section climb over in waves 4 and 5).
   */
  pileLevels = PILE_LEVELS;
  private nextId = 1;
  /** The radio beacon, while there is one to lose. Safe once the chopper is down. */
  beacon?: { x: number; z: number; hp: number; safe: boolean };
  /** How many are playing, down or not. */
  team = 1;
  /** Damage due to it this step. */
  private beaconHurt = 0;
  /** Where the living players were last step, to start new Rotters clear of them. */
  private players: Target[] = [];
  /** Rotters that took themselves out this step (a Bloater bursting). */
  private readonly gone = new Set<number>();
  /** Seconds since each section was last clawed at. */
  private readonly rested: number[] = [];
  /** Who is mending the fence now, and how whole their section is (0 to 1). */
  readonly mending = new Map<number, number>();
  /** Seconds between a perched Honker's screams. */
  callEvery = 6;
  /** Studs from each trail's start to each of its points. */
  private readonly lengths: number[][] = [];

  constructor(
    readonly trails: Spot[][],
    private readonly height: (x: number, z: number) => number,
    private readonly rand: () => number,
  ) {
    for (let i = 0; i < FENCE_SECTIONS; i++) {
      this.fence.push(FENCE_HP);
      this.rested.push(99);
    }
    for (const t of trails) {
      const run = [0];
      for (let i = 1; i < t.size(); i++) run.push(run[i - 1] + flatDistance(t[i - 1].x, t[i - 1].z, t[i].x, t[i].z));
      this.lengths.push(run);
    }
  }

  size(): number {
    let n = 0;
    for (const _ of this.rotters) n++;
    return n;
  }

  trailLength(trail: number): number {
    const run = this.lengths[trail];
    return run[run.size() - 1];
  }

  /** Point `s` studs along `trail`, `lane` studs to its side, and the way the trail runs there. */
  trailPoint(trail: number, s: number, lane: number): [number, number, number] {
    const t = this.trails[trail];
    const run = this.lengths[trail];
    const last = t.size() - 1;
    let i = math.clamp(math.floor((s / math.max(run[last], 1)) * last), 0, last - 1);
    while (i > 0 && run[i] > s) i--;
    while (i < last - 1 && run[i + 1] < s) i++;
    const a = t[i];
    const b = t[i + 1];
    const seg = math.max(run[i + 1] - run[i], 1e-3);
    const k = math.clamp((s - run[i]) / seg, 0, 1);
    const dx = (b.x - a.x) / seg;
    const dz = (b.z - a.z) / seg;
    return [a.x + (b.x - a.x) * k - dz * lane, a.z + (b.z - a.z) * k + dx * lane, math.atan2(dz, dx)];
  }

  /** Studs along `trail` where a new Rotter starts: in the trees near the top, or further down if a player is there. */
  private startS(trail: number): number {
    let s = math.max(0, this.trailLength(trail) - START_RUN - this.rand() * START_SPREAD);
    while (s > 0) {
      const [x, z] = this.trailPoint(trail, s, 0);
      if (!this.players.some((p) => flatDistance(p.x, p.z, x, z) < START_CLEAR)) break;
      s = math.max(0, s - 20);
    }
    return s;
  }

  /** A new Rotter part of the way up `trail`. Undefined when the crowd is full. */
  spawn(trail: number, kind: RotterKind = 'shambler', hpScale = 1, speedScale = 1, cap = MAX_ALIVE): Rotter | undefined {
    if (this.size() >= cap) return undefined;
    const def = ROTTERS[kind];
    const lane = (this.rand() * 2 - 1) * LANE;
    const s = this.startS(trail);
    const [x, z, yaw] = this.trailPoint(trail, s, lane);
    const hp = def.hp * hpScale;
    const r: Rotter = {
      id: this.nextId++,
      kind,
      trail,
      s,
      lane,
      x,
      y: this.height(x, z),
      z,
      yaw,
      hp,
      maxHp: hp,
      // A little each way, so a crowd strings out instead of marching in step.
      speed: def.speed * speedScale * (0.85 + this.rand() * 0.3),
      state: 'climb',
      section: -1,
      goal: -1,
      spot: 0,
      cool: 0,
      target: 0,
      attacking: false,
      lift: 0,
      rush: 0,
      stagger: 0,
      flinch: 0,
      act: this.rand() * 2,
      charge: 0,
      leap: -1,
      circle: this.rand() * math.pi * 2,
      bored: 0,
    };
    if (def.fly) {
      r.state = 'fly';
      r.y = this.height(x, z) + 20;
    }
    // Ids wrap well before the 16 bits the snapshots carry.
    if (this.nextId > 60000) this.nextId = 1;
    this.rotters.set(r.id, r);
    return r;
  }

  /** A Honker up in a tree at (x, y, z), calling Rotters up `trail` until it's shot (or taken away). */
  spawnPerched(trail: number, x: number, y: number, z: number): Rotter | undefined {
    const r = this.spawn(trail, 'honker', 1, 1, math.huge);
    if (!r) return undefined;
    r.state = 'perch';
    r.x = x;
    r.z = z;
    r.lift = y - this.height(x, z);
    r.y = y;
    r.yaw = math.atan2(-z, -x);
    r.act = 0.6;
    return r;
  }

  /** Deal `amount` to Rotter `id`. Returns true if that finished it (it is removed). */
  damage(id: number, amount: number): boolean {
    const r = this.rotters.get(id);
    if (!r) return false;
    r.hp -= amount;
    if (r.hp > 0) {
      // A big hit knocks it back a step (5.10); the boss only staggers a moment, and from less.
      const def = ROTTERS[r.kind];
      r.flinch = FLINCH_SECONDS;
      if (amount >= r.maxHp * STAGGER_SHARE * (def.boss ? 0.4 : 1)) r.stagger = math.max(r.stagger, def.boss ? 0.15 : STAGGER_SECONDS);
      return false;
    }
    this.rotters.delete(id);
    return true;
  }

  /** Someone is back on their feet at (x, z): the Rotters round them reel. Returns how many. */
  startle(x: number, z: number): number {
    let n = 0;
    for (const [, r] of this.rotters) {
      if (r.state !== 'inside' || (r.x - x) ** 2 + (r.z - z) ** 2 > STARTLE_REACH ** 2) continue;
      r.stagger = math.max(r.stagger, ROTTERS[r.kind].boss ? STARTLE_SECONDS / 3 : STARTLE_SECONDS);
      n++;
    }
    return n;
  }

  clear(): void {
    this.rotters.clear();
    for (let i = 0; i < FENCE_SECTIONS; i++) this.fence[i] = FENCE_HP;
  }

  /** Sections still standing. */
  standing(): number {
    let n = 0;
    for (const h of this.fence) if (h > 0) n++;
    return n;
  }

  /** Move every Rotter on by `dt`. `targets`: the living players. */
  step(dt: number, targets: Target[]): HordeEvent[] {
    const events: HordeEvent[] = [];
    this.players = targets;
    const wasBand = beaconBand(this.beaconShare());
    const wasUp = this.fence.map((h) => h > 0);
    for (let i = 0; i < FENCE_SECTIONS; i++) this.rested[i] += dt;
    for (const [, r] of this.rotters) this.move(r, dt, targets, events);
    if (this.beacon) this.beacon.hp = math.max(0, this.beacon.hp - math.min(this.beaconHurt, beaconMaxDps(this.team) * dt));
    this.beaconHurt = 0;
    const band = beaconBand(this.beaconShare());
    if (band > wasBand) events.push({ kind: 'beacon', band });
    for (const id of this.gone) this.rotters.delete(id);
    this.gone.clear();
    this.pile(dt);
    this.separate();
    for (let i = 0; i < FENCE_SECTIONS; i++)
      if (wasUp[i] && this.fence[i] <= 0) {
        events.push({ kind: 'fenceDown', section: i });
        this.breach(i);
      }
    this.mend(dt, targets);
    for (const [, r] of this.rotters) if (r.state !== 'fly') r.y = this.height(r.x, r.z) + r.lift;
    return events;
  }

  /** Everyone standing by a damaged section nothing is at mends it (two at one are no quicker). */
  private mend(dt: number, targets: Target[]): void {
    this.mending.clear();
    const done = new Set<number>();
    for (const t of targets) {
      if (math.abs(math.sqrt(t.x * t.x + t.z * t.z) - FENCE_R) > MEND_REACH || t.y - this.height(t.x, t.z) > 5) continue;
      const i = sectionAt(math.atan2(t.z, t.x));
      if (this.fence[i] <= 0 || this.fence[i] >= FENCE_HP || this.rested[i] < MEND_QUIET) continue;
      if (!done.has(i)) this.fence[i] = math.min(FENCE_HP, this.fence[i] + (FENCE_HP / MEND_SECONDS) * dt);
      done.add(i);
      this.mending.set(t.id, this.fence[i] / FENCE_HP);
    }
  }

  /** How much of the beacon is left, 0 to 1 (1 with no beacon). */
  beaconShare(): number {
    return this.beacon ? this.beacon.hp / BEACON_HP : 1;
  }

  /** Give the beacon back `share` of its health, unless it has already gone dark. */
  mendBeacon(share: number): void {
    const b = this.beacon;
    if (b && b.hp > 0) b.hp = math.min(BEACON_HP, b.hp + BEACON_HP * share);
  }

  /**
   * Every other Rotter that gets inside goes for the beacon, unless a player is close enough to
   * turn on. Returns whether it did.
   */
  private atBeacon(r: Rotter, td: number, dt: number): boolean {
    const b = this.beacon;
    const def = ROTTERS[r.kind];
    if (!b || b.safe || b.hp <= 0 || def.beaconDps <= 0 || r.id % 2 !== 0 || td < BEACON_DISTRACT) return false;
    const reach = BEACON_R + def.radius;
    // A little slack once it's there, so the crowd's jostling doesn't stop the blows.
    if (flatDistance(r.x, r.z, b.x, b.z) > reach) this.walk(r, b.x, b.z, dt);
    if (flatDistance(r.x, r.z, b.x, b.z) <= reach + 2.5) {
      r.attacking = true;
      r.yaw = math.atan2(b.z - r.z, b.x - r.x);
      this.beaconHurt += def.beaconDps * dt;
    }
    return true;
  }

  /** Stack the crowd at each standing section: ground row, then levels, then over the top. */
  private pile(dt: number): void {
    const at = new Map<number, Rotter[]>();
    for (const [, r] of this.rotters) {
      // Climbers go over by themselves, crows fly.
      const def = ROTTERS[r.kind];
      if (def.leap || def.fly || r.state === 'perch') continue;
      // At the section: clawing at it, up on the pile, or in the crush just behind.
      const near = math.sqrt(r.x * r.x + r.z * r.z) - FENCE_R < AT_FENCE + 8;
      const on = r.state === 'fence' && this.fence[r.section] > 0 && (r.attacking || r.lift > 0 || near);
      if (!on) {
        r.lift = math.max(0, r.lift - 6 * dt);
        continue;
      }
      const list = at.get(r.section);
      if (list) list.push(r);
      else at.set(r.section, [r]);
    }
    for (const [i, list] of at) {
      // First come, first at the wire; a Brute or the boar shoulders its way to the front.
      byId(list);
      const front = list.filter((r) => ROTTERS[r.kind].ram === true);
      if (front.size() > 0) {
        const rest = list.filter((r) => ROTTERS[r.kind].ram !== true);
        let k = 0;
        for (const r of front) list[k++] = r;
        for (const r of rest) list[k++] = r;
      }
      const sec = fenceSection(i);
      list.forEach((r, k) => {
        if (k < PILE_GROUND) {
          r.lift = math.max(0, r.lift - 6 * dt);
          return;
        }
        const level = math.floor((k - PILE_GROUND) / PILE_ROW) + 1;
        if (level > this.pileLevels) {
          // Over the top and down inside.
          const a = sec.angle + r.spot;
          r.x = math.cos(a) * (FENCE_R - 3);
          r.z = math.sin(a) * (FENCE_R - 3);
          r.lift = 0;
          r.state = 'inside';
          return;
        }
        // On the backs of the row in front, leaning on the wire.
        const want = level * PILE_STEP;
        r.lift = math.min(want, r.lift + 3 * dt);
        const a = sec.angle + r.spot;
        const out = FENCE_R + AT_FENCE + 0.6 * level;
        r.x = math.cos(a) * out;
        r.z = math.sin(a) * out;
        r.yaw = a + math.pi;
        r.attacking = true;
      });
    }
  }

  /** Section `i` just fell: the crowd along that stretch rushes the gap. */
  breach(i: number): void {
    const gap = fenceSection(i);
    for (const [, r] of this.rotters) {
      if (r.state === 'fence') {
        const off = math.abs(((r.section - i + FENCE_SECTIONS + FENCE_SECTIONS / 2) % FENCE_SECTIONS) - FENCE_SECTIONS / 2);
        if (off <= 2 && this.fence[r.section] > 0) {
          r.section = i;
          r.rush = RUSH_SECONDS;
        }
      } else if (r.state === 'climb' && flatDistance(r.x, r.z, gap.x, gap.z) < RUSH_REACH) r.rush = RUSH_SECONDS;
    }
  }

  private nearest(r: Rotter, targets: Target[]): [Target | undefined, number] {
    let best: Target | undefined;
    let bestD = math.huge;
    for (const t of targets) {
      const d = flatDistance(r.x, r.z, t.x, t.z);
      if (d < bestD) {
        best = t;
        bestD = d;
      }
    }
    return [best, bestD];
  }

  /** Walk straight at (x, z), at most `speed * dt`. Returns the distance left. */
  private walk(r: Rotter, x: number, z: number, dt: number): number {
    const dx = x - r.x;
    const dz = z - r.z;
    const d = math.sqrt(dx * dx + dz * dz);
    if (d < 1e-3) return 0;
    const go = math.min(d, r.speed * dt);
    r.x += (dx / d) * go;
    r.z += (dz / d) * go;
    r.yaw = math.atan2(dz, dx);
    return d - go;
  }

  /**
   * High places a crowd can still get at (the lookout tower, plan 3.05): a target standing on
   * one can be clawed by Rotters at its foot, who scramble up the legs and the ladder.
   */
  perches: { x: number; z: number; r: number }[] = [];

  /** Whether `t`, up on a perch, is within reach of `r` at the perch's foot. */
  private onPerch(r: Rotter, t: Target, reach: number): boolean {
    for (const p of this.perches)
      if (flatDistance(t.x, t.z, p.x, p.z) < p.r && flatDistance(r.x, r.z, p.x, p.z) < p.r + reach) return true;
    return false;
  }

  private bite(r: Rotter, t: Target, d: number, events: HordeEvent[]): void {
    const def = ROTTERS[r.kind];
    const perched = math.abs(t.y - r.y) > 8 && this.onPerch(r, t, def.reach);
    if (!perched && (d > def.reach || math.abs(t.y - r.y) > 8)) return;
    r.attacking = true;
    r.yaw = math.atan2(t.z - r.z, t.x - r.x);
    if (def.pops) {
      // It doesn't bite: it bursts.
      if (!this.gone.has(r.id)) events.push({ kind: 'pop', by: r.id, x: r.x, y: r.y + 2.5, z: r.z });
      this.gone.add(r.id);
      return;
    }
    if (r.cool > 0) return;
    r.cool = def.biteEvery;
    events.push({ kind: 'bite', target: t.id, damage: def.bite, by: r.id });
  }

  /** Go for fence section `i`: through it if it's down, at it if not. */
  private toFence(r: Rotter, i: number): void {
    r.state = 'fence';
    r.section = i;
    r.spot = (this.rand() * 2 - 1) * ((math.pi / FENCE_SECTIONS) * 0.8);
  }

  private move(r: Rotter, dt: number, targets: Target[], events: HordeEvent[]): void {
    r.flinch = math.max(0, r.flinch - dt);
    r.act -= dt;
    if (r.stagger > 0) {
      r.stagger -= dt;
      r.cool -= dt;
      r.attacking = false;
      return;
    }
    if (r.state === 'fly') return this.fly(r, dt, targets, events);
    if (r.state === 'perch') {
      const [t] = this.nearest(r, targets);
      if (t) r.yaw = math.atan2(t.z - r.z, t.x - r.x);
      if (r.act <= 0) {
        r.act = this.callEvery;
        events.push({ kind: 'call', by: r.id, trail: r.trail, x: r.x, y: r.y, z: r.z });
      }
      return;
    }
    const pace = r.speed;
    if (r.rush > 0) {
      r.rush -= dt;
      r.speed = pace * RUSH;
    }
    if (r.charge > 0) {
      r.charge -= dt;
      r.speed = pace * CHARGE_SPEED;
    }
    this.moveAt(r, dt, targets, events);
    // One sent in a hurry (goal) takes its own pace once it's at the fence.
    r.speed = r.goal >= 0 && r.state !== 'climb' ? math.min(pace, ROTTERS[r.kind].speed) : pace;
    this.trick(r, targets, events);
  }

  /** A special's own move, once it has walked: the Honker's scream, the Spitter's spit, the boar's charge. */
  private trick(r: Rotter, targets: Target[], events: HordeEvent[]): void {
    const def = ROTTERS[r.kind];
    if (r.act > 0 || !(def.honks || def.spits || def.boss)) return;
    const [t, td] = this.nearest(r, targets);
    if (!t) return;
    if (def.honks && td < HONK_SEE && r.state !== 'return') {
      r.act = HONK_EVERY;
      // It stands and screams.
      r.stagger = 1.1;
      r.yaw = math.atan2(t.z - r.z, t.x - r.x);
      events.push({ kind: 'honk', by: r.id, target: t.id, x: r.x, y: r.y, z: r.z });
      const outside = math.sqrt(t.x * t.x + t.z * t.z) > FENCE_R + 2;
      for (const [, o] of this.rotters) {
        if (o === r || o.state === 'fly' || flatDistance(o.x, o.z, r.x, r.z) > HONK_REACH) continue;
        o.rush = RUSH_SECONDS;
        if (outside && o.goal < 0 && (o.state === 'climb' || o.state === 'return')) {
          o.state = 'chase';
          o.target = t.id;
        }
      }
    } else if (def.spits && td < SPIT_RANGE && r.state === 'climb' && math.sqrt(r.x * r.x + r.z * r.z) <= KILL_ZONE_R + 14) {
      r.act = SPIT_EVERY;
      r.yaw = math.atan2(t.z - r.z, t.x - r.x);
      events.push({ kind: 'spit', by: r.id, target: t.id, x: r.x, y: r.y + 3, z: r.z, tx: t.x, ty: t.y, tz: t.z });
    } else if (def.boss && td < CHARGE_REACH && td > 10 && r.state !== 'climb' && r.state !== 'return') {
      r.act = CHARGE_EVERY;
      r.charge = CHARGE_SECONDS;
      events.push({ kind: 'charge', by: r.id });
    }
  }

  /** Is `t` up where only a crow can get at them: in the air, or up on a perch? */
  private highUp(t: Target): boolean {
    const ground = this.height(t.x, t.z);
    if (t.y - ground > AIRBORNE) return true;
    for (const p of this.perches) if (flatDistance(t.x, t.z, p.x, p.z) < p.r && t.y - ground > 3) return true;
    return false;
  }

  /** Fly at (x, y, z), at most `speed * dt`. Returns the distance left. */
  private fly3(r: Rotter, x: number, y: number, z: number, dt: number): number {
    const dx = x - r.x;
    const dy = y - r.y;
    const dz = z - r.z;
    const d = math.sqrt(dx * dx + dy * dy + dz * dz);
    if (d < 1e-3) return 0;
    const go = math.min(d, r.speed * dt);
    r.x += (dx / d) * go;
    r.y += (dy / d) * go;
    r.z += (dz / d) * go;
    if (dx * dx + dz * dz > 0.01) r.yaw = math.atan2(dz, dx);
    // Never into the ground.
    r.y = math.max(r.y, this.height(r.x, r.z) + 3);
    return d - go;
  }

  /** A crow (5.05): up the slope, then round the hilltop until someone takes to the air. */
  private fly(r: Rotter, dt: number, targets: Target[], events: HordeEvent[]): void {
    const def = ROTTERS[r.kind];
    r.cool -= dt;
    r.attacking = false;
    r.bored += dt;
    let mark: Target | undefined;
    if (r.target !== 0) for (const t of targets) if (t.id === r.target) mark = t;
    if (!mark || (!this.highUp(mark) && r.bored < CROW_BORED)) {
      mark = undefined;
      r.target = 0;
      let best = math.huge;
      for (const t of targets) {
        const d = flatDistance(r.x, r.z, t.x, t.z);
        if (d < best && d < 300 && (r.bored >= CROW_BORED || this.highUp(t))) {
          best = d;
          mark = t;
        }
      }
      if (mark) r.target = mark.id;
    }
    if (mark && r.act <= 0) {
      const left = this.fly3(r, mark.x, mark.y + 1.5, mark.z, dt);
      if (left < def.reach) {
        r.attacking = true;
        if (r.cool <= 0) {
          r.cool = def.biteEvery;
          events.push({ kind: 'bite', target: mark.id, damage: def.bite, by: r.id });
          // Peck and away, then back round for another go.
          r.act = 2.2;
          r.bored = 0;
          r.circle = math.atan2(r.z, r.x);
        }
      }
      return;
    }
    // Round the hilltop, a little higher than the tower.
    r.circle += dt * (r.id % 2 === 0 ? 0.3 : -0.3);
    const rad = CROW_CIRCLE + (r.id % 5) * 8;
    this.fly3(r, math.cos(r.circle) * rad, TOP_Y + CROW_HEIGHT + (r.id % 3) * 6, math.sin(r.circle) * rad, dt);
  }


  private moveAt(r: Rotter, dt: number, targets: Target[], events: HordeEvent[]): void {
    const def = ROTTERS[r.kind];
    r.cool -= dt;
    r.attacking = false;
    const [t, td] = this.nearest(r, targets);
    const rr = math.sqrt(r.x * r.x + r.z * r.z);
    if ((r.state === 'climb' || r.state === 'return') && t && td < NOTICE && math.sqrt(t.x * t.x + t.z * t.z) > FENCE_R + 2) {
      r.state = 'chase';
      r.target = t.id;
    }
    if (r.state === 'climb') {
      // A Spitter holds at the treeline while it has someone to spit at.
      const hold = def.spits === true && t !== undefined && td < SPIT_RANGE && rr <= KILL_ZONE_R + 14;
      if (!hold) r.s += r.speed * dt;
      const len = this.trailLength(r.trail);
      const [x, z, yaw] = this.trailPoint(r.trail, math.min(r.s, len), r.lane);
      r.x = x;
      r.z = z;
      r.yaw = yaw;
      if (r.s >= len) {
        r.rush = 0;
        // At the top: through a fallen section nearby if there is one, else at the one ahead or
        // a neighbour, so a crowd off one trail spreads along the fence.
        const ahead = sectionAt(math.atan2(r.z, r.x));
        let pick = (ahead + math.floor(this.rand() * 3) - 1 + FENCE_SECTIONS) % FENCE_SECTIONS;
        for (const k of [0, -1, 1, -2, 2]) {
          const i = (ahead + k + FENCE_SECTIONS) % FENCE_SECTIONS;
          if (this.fence[i] <= 0) {
            pick = i;
            break;
          }
        }
        if (r.goal >= 0 && this.fence[r.goal] > 0) pick = r.goal;
        this.toFence(r, pick);
      }
    } else if (r.state === 'fence') {
      const sec = fenceSection(r.section);
      const a = sec.angle + r.spot;
      if (def.leap && (this.fence[r.section] > 0 || r.leap >= 0)) {
        // A Climber: crouch at the wire, then over the top in one bound.
        const left = r.leap >= 0 ? 0 : this.walk(r, math.cos(a) * (FENCE_R + AT_FENCE), math.sin(a) * (FENCE_R + AT_FENCE), dt);
        if (left < 0.8) {
          r.leap = math.max(r.leap, 0) + dt;
          r.yaw = a + math.pi;
          const k = math.clamp((r.leap - LEAP_WIND) / LEAP_TIME, 0, 1);
          const out = FENCE_R + AT_FENCE - (AT_FENCE + 6) * k;
          r.x = math.cos(a) * out;
          r.z = math.sin(a) * out;
          r.lift = math.sin(k * math.pi) * LEAP_HEIGHT;
          r.attacking = k <= 0;
          if (k >= 1) {
            r.leap = -1;
            r.lift = 0;
            r.state = 'inside';
          }
        }
      } else if (this.fence[r.section] > 0) {
        // Those up on the pile stay put (pile() places them).
        const left = r.lift > 0 ? 0 : this.walk(r, math.cos(a) * (FENCE_R + AT_FENCE), math.sin(a) * (FENCE_R + AT_FENCE), dt);
        if (left < 0.8) {
          r.attacking = true;
          r.yaw = a + math.pi;
          this.fence[r.section] = math.max(0, this.fence[r.section] - def.fenceDps * dt);
          this.rested[r.section] = 0;
        }
      } else {
        // Through the gap.
        const left = this.walk(r, math.cos(a) * (FENCE_R - 6), math.sin(a) * (FENCE_R - 6), dt);
        if (left < 1) r.state = 'inside';
      }
    } else if (r.state === 'inside') {
      if (this.atBeacon(r, td, dt)) {
        // Busy with it.
      } else if (t) {
        // Up to arm's length, not into the player.
        if (td > def.reach * 0.7) this.walk(r, t.x, t.z, dt);
        this.bite(r, t, flatDistance(r.x, r.z, t.x, t.z), events);
      } else this.walk(r, 0, 0, dt);
    } else if (r.state === 'chase') {
      let mark: Target | undefined;
      for (const c of targets) if (c.id === r.target) mark = c;
      const d = mark ? flatDistance(r.x, r.z, mark.x, mark.z) : math.huge;
      if (!mark || d > LOSE_INTEREST) {
        r.state = 'return';
        r.target = 0;
        r.s = this.nearestS(r);
      } else {
        if (d > def.reach * 0.7) this.walk(r, mark.x, mark.z, dt);
        // A standing fence still stops it: it starts on the section instead.
        const now = math.sqrt(r.x * r.x + r.z * r.z);
        if (now < FENCE_R + AT_FENCE && rr >= FENCE_R + AT_FENCE - 0.01) {
          const i = sectionAt(math.atan2(r.z, r.x));
          if (this.fence[i] > 0) {
            r.x *= (FENCE_R + AT_FENCE) / now;
            r.z *= (FENCE_R + AT_FENCE) / now;
            this.toFence(r, i);
          }
        }
        this.bite(r, mark, d, events);
      }
    } else if (r.state === 'return') {
      const [x, z] = this.trailPoint(r.trail, r.s, r.lane);
      if (this.walk(r, x, z, dt) < 2) r.state = 'climb';
    }
    r.y = this.height(r.x, r.z);
  }

  /** Studs along its trail to the point nearest where the Rotter is now. */
  private nearestS(r: Rotter): number {
    const t = this.trails[r.trail];
    let best = 0;
    let bestD = math.huge;
    for (let i = 0; i < t.size(); i++) {
      const d = flatDistance(r.x, r.z, t[i].x, t[i].z);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    return this.lengths[r.trail][best];
  }

  /** Crowds off the trail (at the fence, inside, chasing) push apart so they don't stack. */
  private separate(): void {
    const CELL = 4;
    const cells = new Map<number, Rotter[]>();
    const key = (i: number, j: number) => i * 4096 + j;
    for (const [, r] of this.rotters) {
      if (r.state === 'climb' || r.state === 'fly' || r.lift > 0) continue;
      const k = key(math.floor(r.x / CELL), math.floor(r.z / CELL));
      const list = cells.get(k);
      if (list) list.push(r);
      else cells.set(k, [r]);
    }
    for (const [, r] of this.rotters) {
      if (r.state === 'climb' || r.state === 'fly' || r.lift > 0) continue;
      const ci = math.floor(r.x / CELL);
      const cj = math.floor(r.z / CELL);
      // Shoulder to shoulder at most (playtest: crowds squashed into one clump round a player).
      const need = ROTTERS[r.kind].radius * 2.1;
      for (let i = ci - 1; i <= ci + 1; i++)
        for (let j = cj - 1; j <= cj + 1; j++) {
          const list = cells.get(key(i, j));
          if (!list) continue;
          for (const o of list) {
            if (o.id <= r.id) continue;
            const dx = o.x - r.x;
            const dz = o.z - r.z;
            const d = math.sqrt(dx * dx + dz * dz);
            if (d >= need) continue;
            const push = (need - d) * 0.5;
            const ux = d > 1e-3 ? dx / d : 1;
            const uz = d > 1e-3 ? dz / d : 0;
            r.x -= ux * push;
            r.z -= uz * push;
            o.x += ux * push;
            o.z += uz * push;
          }
        }
    }
  }
}

// ---------------------------------------------------------------- waves and the rescue

export interface WaveDef {
  /** Rotters in the wave. */
  count: number;
  /** Seconds between them. */
  every: number;
  /** How many trails they come up (picked at random each wave). */
  trails: number;
  hp: number;
  speed: number;
  /** A crowd of about 9 at one section climbs over the fence (pile one level high). */
  overTop?: boolean;
  /** One of the last, hardest waves: smaller for one or two players (smallTeam). */
  late?: boolean;
  /**
   * The specials in it (5.13), out of `count`; the rest are Shamblers. Each wave brings in a new
   * one or two, so players learn them one at a time, and the last wave has them all.
   */
  specials: Partial<Record<RotterKind, number>>;
  /** The boss comes up a third of the way through (5.09). */
  boss?: RotterKind;
}

/** Each player past the first brings this share more Rotters: six face 2.75 times as many as one. */
export const MORE_ROTTERS = 0.35;
/** ...and gives the boss this share more health. */
export const MORE_BOSS = 0.6;

/** How many times bigger a wave is for `players` people. */
export function teamScale(players: number): number {
  return 1 + MORE_ROTTERS * (math.max(1, players) - 1);
}

/**
 * Waves 4 and 5, the Boar and the rescue are this much smaller for one player and for two (pacing
 * plan phase 6): with fewer than three there's nobody to hold one side while you fight on another.
 */
export const SMALL_TEAM: readonly number[] = [0.55, 0.75];
export function smallTeam(players: number): number {
  return SMALL_TEAM[math.max(1, players) - 1] ?? 1;
}

/** `w` for a team of `players`: more Rotters of every kind, coming quicker, so it lasts about as long. */
export function waveFor(w: WaveDef, players: number): WaveDef {
  const k = teamScale(players) * (w.late ? smallTeam(players) : 1);
  if (k === 1) return w;
  const specials: Partial<Record<RotterKind, number>> = {};
  for (const kind of ROTTER_KINDS) {
    const n = w.specials[kind];
    if (n !== undefined) specials[kind] = math.floor(n * k + 0.5);
  }
  return { ...w, count: math.floor(w.count * k + 0.5), every: w.every / k, specials };
}

/**
 * Five waves for one player (waveFor makes them bigger for a team): about 6 minutes with the
 * breaks, then the chopper. Retuned after the second
 * playtest: waves 1 to 4 cost nothing solo and wave 5 cost a life, so the start is busier and
 * the last wave a smaller step up.
 */
export const WAVES: WaveDef[] = [
  // Shamblers, and the first quick Runners.
  { count: 14, every: 1.6, trails: 1, hp: 1, speed: 1, specials: { runner: 3 } },
  // The first Climbers, which leap the fence: watch behind you (pacing plan phase 3).
  { count: 24, every: 1.2, trails: 2, hp: 1.05, speed: 1, specials: { runner: 4, climber: 3 } },
  // Brutes that flatten the fence, Bloaters to shoot while they're far off, and a Honker calling them on.
  { count: 34, every: 0.95, trails: 2, hp: 1.1, speed: 1.05, specials: { brute: 2, climber: 2, bloater: 3, honker: 1 } },
  // From the air and from the treeline: Crows for anyone flying, Spitters for anyone standing still.
  { count: 44, every: 0.8, trails: 3, hp: 1.15, speed: 1.08, overTop: true, late: true, specials: { crow: 6, spitter: 4, runner: 5 } },
  // Everything at once, and the Old Boar.
  { count: 54, every: 0.6, trails: 4, hp: 1.2, speed: 1.12, overTop: true, late: true, specials: { runner: 6, brute: 2, climber: 4, crow: 4, bloater: 3, honker: 2, spitter: 3 }, boss: 'boar' },
];

/**
 * The order a wave's Rotters come in: its specials spread through the Shamblers, none in the
 * first few (they lead with the everyday crowd), the boss a third of the way in.
 */
export function waveOrder(w: WaveDef, rand: () => number): RotterKind[] {
  const out: RotterKind[] = [];
  for (let i = 0; i < w.count; i++) out.push('shambler');
  const lead = math.min(3, w.count);
  for (const kind of ROTTER_KINDS) {
    const n = w.specials[kind] ?? 0;
    for (let k = 0; k < n; k++) {
      // A free Shambler slot past the lead, tried a few times at random, else the first free one.
      let at = -1;
      for (let tries = 0; tries < 8 && at < 0; tries++) {
        const i = lead + math.floor(rand() * (w.count - lead));
        if (out[i] === 'shambler') at = i;
      }
      if (at < 0) at = out.findIndex((x, i) => i >= lead && x === 'shambler');
      if (at >= 0) out[at] = kind;
    }
  }
  if (w.boss) {
    const at = math.floor(w.count / 3);
    out.insert(at, w.boss);
  }
  return out;
}
/** Seconds to look round before the first wave (30 until the pacing plan, Dec 2026; the pilot speaks, then names the side). */
export const SETUP_SECONDS = 8;
/** Seconds between waves (the next one then needs about 10 more to come out of the trees). */
export const BREAK_SECONDS = 8;
/**
 * Matching the pace to the team (pacing plan phase 6): how often Rotters come changes, never how
 * hard they are. A team that held the last wave without a scratch (nobody knocked out, no section
 * lost, the beacon untouched) is coasting: its break is this short (all the signs of the next wave
 * still fit, see HUSH_AT)...
 */
export const COAST_BREAK_SECONDS = 6;
/** ...and while no more than this many Rotters (more for a team) are up, the next come this much sooner. */
export const COAST_FEW = 4;
export const COAST_RATE = 1.6;
/** After everyone went down and a chance was lost, nothing new sets off for this long. */
export const SETBACK_SECONDS = 8;
/** A wave that drags on (Rotters stuck, or left alone) moves on after this. */
export const WAVE_MAX_SECONDS = 120;
/**
 * Once a wave has sent everyone, it waits for the stragglers to climb
 * this long at most past WAVE_MAX_SECONDS, so it isn't called held with Rotters still on the slope.
 */
export const WAVE_GRACE_SECONDS = 30;
/** A wave counts as held once every Rotter is sent and this few are left, the boss not among them: nobody hunts for the last ones. */
export const WAVE_STRAGGLERS = 3;
/** A handful more, if they hang back this long: four Spitters out of reach held a round up for a minute (playtest). */
export const WAVE_LINGERERS = 6;
export const LINGER_SECONDS = 15;
/** The chopper is called once the boss is down to this share of its health, so the last fight and the rescue overlap (pacing plan phase 5). */
export const CALL_SHARE = 0.5;
/** From the radio call to the chopper on the pad. */
export const CHOPPER_FLIGHT = 45;
/** Seconds it waits on the pad before lifting off with everyone. */
export const CHOPPER_HOLD = 20;
/** Seconds until you're back up if you're knocked out while it waits. */
export const PAD_RESPAWN = 4;
/** While the chopper comes and waits, Rotters keep coming this often. */
export const TRICKLE_EVERY = 0.9;

export type RunPhase = 'setup' | 'wave' | 'break' | 'inbound' | 'landed' | 'gone' | 'test';

export interface SpawnOrder {
  kind: RotterKind;
  trail: number;
  hp: number;
  speed: number;
}

/** The round's running order: setup, the waves and their breaks, then the rescue. */
export class HordeRun {
  phase: RunPhase = 'setup';
  /** Seconds left in this phase (a wave's: until it moves on regardless). */
  timeLeft = SETUP_SECONDS;
  /** The wave under way or just done, from 1. */
  wave = 0;
  /** Rotters this wave still to send. */
  left = 0;
  private clock = 0;
  /** The trails this wave uses; between waves, those the next one will (so its signs can point the right way). */
  open: number[] = [];
  /** People playing: set by the server each step, read as each wave starts and through the rescue. */
  players = 1;
  /** Whether the last wave was beaten (false: it ran out of time). */
  heldClean = true;
  /** Nothing has gone wrong this wave so far; and nothing did in the one before. */
  private smooth = true;
  private lastSmooth = false;
  /** Seconds still to hold the next Rotters back for, after a lost chance. */
  private holding = 0;

  constructor(
    private readonly trailCount: number,
    private readonly rand: () => number,
  ) {
    this.pickTrails(1);
  }

  /** Is the team finding it easy? Never in the first wave, which is for learning. */
  coasting(): boolean {
    return this.lastSmooth && this.smooth;
  }

  /** Someone was knocked out, a fence section fell or the beacon was hurt: the team isn't coasting. */
  trouble(): void {
    this.smooth = false;
  }

  /** Everyone went down and it cost a chance: hold the next Rotters back while they get up. */
  setBack(): void {
    this.smooth = false;
    // Between waves the break just starts over, warning signs and all.
    if (this.phase === 'break') this.timeLeft = math.max(this.timeLeft, SETBACK_SECONDS);
    else this.holding = SETBACK_SECONDS;
  }

  /** Are Rotters being held back after a lost chance? */
  held(): boolean {
    return this.holding > 0;
  }

  /** Send `n` fewer Shamblers in what's left of this wave (an event is taking their place). */
  ease(n: number): void {
    for (let k = 0; k < n; k++) {
      let at = -1;
      this.order.forEach((kind, i) => {
        if (kind === 'shambler') at = i;
      });
      if (at < 0) return;
      this.order.remove(at);
      this.left--;
    }
  }

  /** The test switch: keep `n` Rotters of `kind` on the hill at all times, from every trail, and no waves. */
  test(n: number, kind: RotterKind = 'shambler'): void {
    this.phase = 'test';
    this.left = n;
    this.testKind = kind;
  }
  private testKind: RotterKind = 'shambler';
  /** This wave's Rotters still to send, in order. */
  private order: RotterKind[] = [];
  /** Seconds between this wave's Rotters, for the team that started it. */
  private every = 1;
  /** Seconds this wave has been down to its last handful. */
  private lingering = 0;
  /** Whether this wave's boss has been sent. */
  private bossSent = false;

  /** Studio: open on wave `n`. */
  skipTo(n: number): void {
    this.wave = math.clamp(n, 1, WAVES.size()) - 1;
    this.pickTrails(this.wave + 1);
  }

  /** Advance by `dt` with `alive` Rotters on the hill, `boss` the share of its health left if there's one up. Returns who to send now. */
  step(dt: number, alive: number, boss?: number): SpawnOrder[] {
    const out: SpawnOrder[] = [];
    if (this.phase === 'gone') return out;
    if (this.phase === 'test') {
      // A few a frame, so a jump to 200 doesn't land in one frame.
      for (let k = alive; k < this.left && out.size() < 8; k++) out.push({ kind: this.testKind, trail: math.floor(this.rand() * this.trailCount), hp: 1, speed: 1 });
      return out;
    }
    // Held back after a lost chance: the wave's own clock waits too (never the chopper's).
    const held = this.held();
    this.holding = math.max(0, this.holding - dt);
    if (!held || this.phase === 'inbound' || this.phase === 'landed') this.timeLeft -= dt;
    if (this.phase === 'setup' || this.phase === 'break') {
      if (this.timeLeft <= 0) this.startWave(this.wave + 1);
    } else if (this.phase === 'wave') {
      const w = WAVES[this.wave - 1];
      const facing = this.bossSent;
      if (!held) this.sendWave(dt, alive, w, out);
      // The last fight and the rescue overlap: the call goes out with the boss half beaten, or the
      // time up, and what's left of the wave keeps coming.
      if (w.boss !== undefined) {
        const beaten = facing && (boss ?? 0) <= CALL_SHARE;
        if (beaten || this.timeLeft <= 0) {
          this.heldClean = beaten;
          this.phase = 'inbound';
          this.timeLeft = CHOPPER_FLIGHT;
        }
        return out;
      }
      const allOut = this.left === 0;
      const about = alive + out.size();
      this.lingering = allOut && about <= WAVE_LINGERERS ? this.lingering + dt : 0;
      const cleared = allOut && (about <= WAVE_STRAGGLERS || this.lingering >= LINGER_SECONDS);
      // Past the time limit, a wave still waits (up to the grace) for Rotters that are on their way.
      const timedOut = this.timeLeft <= 0 && (alive + out.size() === 0 || this.timeLeft <= -WAVE_GRACE_SECONDS);
      if (cleared || timedOut) {
        this.heldClean = cleared;
        this.phase = 'break';
        this.holding = 0;
        this.lastSmooth = cleared && this.smooth;
        this.timeLeft = this.lastSmooth ? COAST_BREAK_SECONDS : BREAK_SECONDS;
        this.pickTrails(this.wave + 1);
      }
    } else if (this.phase === 'inbound' || this.phase === 'landed') {
      const last = WAVES[WAVES.size() - 1];
      if (held) this.clock = math.max(this.clock, dt);
      else if (this.left > 0) this.sendWave(dt, alive, last, out);
      else this.clock -= dt;
      // At most one a tick: even after a long hitch, the trickle stays a trickle.
      if (this.left === 0 && out.size() === 0 && this.clock <= 0 && alive < MAX_ALIVE) {
        // Mostly Shamblers, a Runner now and then.
        out.push({ kind: this.rand() < 0.2 ? 'runner' : 'shambler', trail: math.floor(this.rand() * this.trailCount), hp: last.hp, speed: last.speed });
        this.clock = math.max(this.clock + TRICKLE_EVERY / (teamScale(this.players) * smallTeam(this.players)), 0.1);
      }
      if (this.timeLeft <= 0) {
        if (this.phase === 'inbound') {
          this.phase = 'landed';
          this.timeLeft = CHOPPER_HOLD;
        } else this.phase = 'gone';
      }
    }
    return out;
  }

  /** Send what's due of the wave under way. */
  private sendWave(dt: number, alive: number, w: WaveDef, out: SpawnOrder[]): void {
    // The spawn clock only runs while there are Rotters to send, so it can't build up a backlog.
    const quick = this.coasting() && alive <= COAST_FEW * teamScale(this.players);
    if (this.left > 0) this.clock -= quick ? dt * COAST_RATE : dt;
    while (this.clock <= 0 && this.left > 0) {
      // A full hill: the rest wait their turn (the boss never does).
      if (alive + out.size() >= MAX_ALIVE && !(this.order.size() > 0 && ROTTERS[this.order[0]].boss)) {
        this.clock = 0;
        break;
      }
      const kind = this.order.shift() ?? 'shambler';
      // The boss comes up the middle of the wave's trails, not tucked away.
      const trail = this.open[math.floor(this.rand() * this.open.size())];
      const boss = ROTTERS[kind].boss === true;
      if (boss) this.bossSent = true;
      out.push({ kind, trail, hp: boss ? smallTeam(this.players) + MORE_BOSS * (math.max(1, this.players) - 1) : w.hp, speed: boss ? 1 : w.speed });
      this.left--;
      this.clock += this.every;
    }
  }

  private startWave(n: number): void {
    const w = waveFor(WAVES[n - 1], this.players);
    this.wave = n;
    this.every = w.every;
    this.phase = 'wave';
    this.timeLeft = WAVE_MAX_SECONDS;
    this.order = waveOrder(w, this.rand);
    this.left = this.order.size();
    this.clock = 0;
    this.lingering = 0;
    this.bossSent = false;
    this.smooth = true;
  }

  /** Which trails wave `n` uses: a different few each time. */
  private pickTrails(n: number): void {
    const all: number[] = [];
    for (let i = 0; i < this.trailCount; i++) all.push(i);
    this.open = [];
    while (this.open.size() < math.min(WAVES[n - 1].trails, this.trailCount)) {
      const k = math.floor(this.rand() * all.size());
      this.open.push(all[k]);
      all.remove(k);
    }
  }
}
