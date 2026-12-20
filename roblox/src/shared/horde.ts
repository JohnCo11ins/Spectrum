import type { Spot } from './mapgen';
import { FENCE_R, FENCE_SECTIONS, fenceSection, sectionAt } from './mountain';

/**
 * The Rotters: Last Chopper Out's zombie crowd (phase 1). A Rotter is not a character: no
 * Humanoid, no body, no pathfinding. The server keeps each one as a few numbers and moves it
 * here, a step a frame: up its trail through the forest, to the fence, through the fence once a
 * section falls, and on at the nearest player. Clients draw them from compact snapshots
 * (client/modes/rotters.ts) and shots hit simple upright capsules (server/game/horde.ts).
 * Pure rules, no Roblox APIs, so the tests can run whole waves.
 */
export type RotterKind = 'shambler';

export interface RotterDef {
  hp: number;
  /** Walking speed, studs a second. */
  speed: number;
  /** Fence damage a second while at a standing section. */
  fenceDps: number;
  /** Damage per bite, and seconds between bites. */
  bite: number;
  biteEvery: number;
  /** How close it must be to bite, studs (to the target's middle). */
  reach: number;
  /** Its capsule: radius and height (from its feet). */
  radius: number;
  height: number;
}

export const ROTTERS: Record<RotterKind, RotterDef> = {
  // The everyday Rotter: slow, takes a few hits (about 9 Corn Popper kernels, or one egg).
  shambler: { hp: 60, speed: 8.5, fenceDps: 9, bite: 12, biteEvery: 1.2, reach: 4.6, radius: 1.8, height: 5.4 },
};

/**
 * Health of one fence section. Five Shamblers bring one down in about 27 seconds (playtest,
 * Dec 2026: at 600 the first wave's dozen broke straight through and overran a solo player).
 */
export const FENCE_HP = 1200;
/** At most this many Rotters at once, whatever the wave asks (the test switch can go higher). */
export const MAX_ALIVE = 150;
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

export type RotterState = 'climb' | 'fence' | 'inside' | 'chase' | 'return';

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
}

export interface Target {
  id: number;
  x: number;
  y: number;
  z: number;
}

export type HordeEvent =
  | { kind: 'fenceDown'; section: number }
  | { kind: 'bite'; target: number; damage: number; by: number };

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
  /** Studs from each trail's start to each of its points. */
  private readonly lengths: number[][] = [];

  constructor(
    readonly trails: Spot[][],
    private readonly height: (x: number, z: number) => number,
    private readonly rand: () => number,
  ) {
    for (let i = 0; i < FENCE_SECTIONS; i++) this.fence.push(FENCE_HP);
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

  /** A new Rotter at the foot of `trail`. Undefined when the crowd is full. */
  spawn(trail: number, kind: RotterKind = 'shambler', hpScale = 1, speedScale = 1, cap = MAX_ALIVE): Rotter | undefined {
    if (this.size() >= cap) return undefined;
    const def = ROTTERS[kind];
    const lane = (this.rand() * 2 - 1) * LANE;
    const s = this.rand() * 12;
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
      spot: 0,
      cool: 0,
      target: 0,
      attacking: false,
      lift: 0,
      rush: 0,
    };
    // Ids wrap well before the 16 bits the snapshots carry.
    if (this.nextId > 60000) this.nextId = 1;
    this.rotters.set(r.id, r);
    return r;
  }

  /** Deal `amount` to Rotter `id`. Returns true if that finished it (it is removed). */
  damage(id: number, amount: number): boolean {
    const r = this.rotters.get(id);
    if (!r) return false;
    r.hp -= amount;
    if (r.hp > 0) return false;
    this.rotters.delete(id);
    return true;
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
    const wasUp = this.fence.map((h) => h > 0);
    for (const [, r] of this.rotters) this.move(r, dt, targets, events);
    this.pile(dt);
    this.separate();
    for (let i = 0; i < FENCE_SECTIONS; i++)
      if (wasUp[i] && this.fence[i] <= 0) {
        events.push({ kind: 'fenceDown', section: i });
        this.breach(i);
      }
    for (const [, r] of this.rotters) r.y = this.height(r.x, r.z) + r.lift;
    return events;
  }

  /** Stack the crowd at each standing section: ground row, then levels, then over the top. */
  private pile(dt: number): void {
    const at = new Map<number, Rotter[]>();
    for (const [, r] of this.rotters) {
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
      // First come, first at the wire.
      byId(list);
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
    const pace = r.speed;
    if (r.rush > 0) {
      r.rush -= dt;
      r.speed = pace * RUSH;
    }
    this.moveAt(r, dt, targets, events);
    r.speed = pace;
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
      r.s += r.speed * dt;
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
        this.toFence(r, pick);
      }
    } else if (r.state === 'fence') {
      const sec = fenceSection(r.section);
      const a = sec.angle + r.spot;
      if (this.fence[r.section] > 0) {
        // Those up on the pile stay put (pile() places them).
        const left = r.lift > 0 ? 0 : this.walk(r, math.cos(a) * (FENCE_R + AT_FENCE), math.sin(a) * (FENCE_R + AT_FENCE), dt);
        if (left < 0.8) {
          r.attacking = true;
          r.yaw = a + math.pi;
          this.fence[r.section] = math.max(0, this.fence[r.section] - def.fenceDps * dt);
        }
      } else {
        // Through the gap.
        const left = this.walk(r, math.cos(a) * (FENCE_R - 6), math.sin(a) * (FENCE_R - 6), dt);
        if (left < 1) r.state = 'inside';
      }
    } else if (r.state === 'inside') {
      if (t) {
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
      if (r.state === 'climb' || r.lift > 0) continue;
      const k = key(math.floor(r.x / CELL), math.floor(r.z / CELL));
      const list = cells.get(k);
      if (list) list.push(r);
      else cells.set(k, [r]);
    }
    for (const [, r] of this.rotters) {
      if (r.state === 'climb' || r.lift > 0) continue;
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
}

/**
 * Five waves: about 9 minutes with the breaks, then the chopper. Retuned after the second
 * playtest: waves 1 to 4 cost nothing solo and wave 5 cost a life, so the start is busier and
 * the last wave a smaller step up.
 */
export const WAVES: WaveDef[] = [
  { count: 14, every: 1.6, trails: 1, hp: 1, speed: 1 },
  { count: 24, every: 1.2, trails: 2, hp: 1.05, speed: 1 },
  { count: 34, every: 0.95, trails: 2, hp: 1.1, speed: 1.05 },
  { count: 44, every: 0.8, trails: 3, hp: 1.15, speed: 1.08, overTop: true },
  { count: 54, every: 0.6, trails: 4, hp: 1.2, speed: 1.12, overTop: true },
];
/** Seconds to look round before the first wave. */
export const SETUP_SECONDS = 30;
/** Seconds between waves. */
export const BREAK_SECONDS = 15;
/** A wave that drags on (Rotters stuck, or left alone) moves on after this. */
export const WAVE_MAX_SECONDS = 120;
/**
 * Once a wave has sent everyone, it waits for the stragglers to climb (about 70 s from the foot)
 * this long at most past WAVE_MAX_SECONDS, so it isn't called held with Rotters still on the slope.
 */
export const WAVE_GRACE_SECONDS = 90;
/** A wave also counts as held once every Rotter is sent and this few are left (stuck or lost ones). */
export const WAVE_STRAGGLERS = 0;
/** From the radio call to the chopper on the pad. */
export const CHOPPER_FLIGHT = 40;
/** Seconds it waits on the pad before lifting off with everyone. */
export const CHOPPER_HOLD = 15;
/** While the chopper comes and waits, Rotters keep coming this often. */
export const TRICKLE_EVERY = 0.9;

export type RunPhase = 'setup' | 'wave' | 'break' | 'inbound' | 'landed' | 'gone' | 'test';

export interface SpawnOrder {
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
  private open: number[] = [];
  /** Whether the last wave ended with every Rotter down (false: it ran out of time). */
  heldClean = true;

  constructor(
    private readonly trailCount: number,
    private readonly rand: () => number,
  ) {}

  /** The test switch: keep `n` Rotters on the hill at all times, from every trail, and no waves. */
  test(n: number): void {
    this.phase = 'test';
    this.left = n;
  }

  /** Advance by `dt` with `alive` Rotters on the hill. Returns who to send now. */
  step(dt: number, alive: number): SpawnOrder[] {
    const out: SpawnOrder[] = [];
    if (this.phase === 'gone') return out;
    if (this.phase === 'test') {
      // A few a frame, so a jump to 200 doesn't land in one frame.
      for (let k = alive; k < this.left && out.size() < 8; k++) out.push({ trail: math.floor(this.rand() * this.trailCount), hp: 1, speed: 1 });
      return out;
    }
    this.timeLeft -= dt;
    if (this.phase === 'setup' || this.phase === 'break') {
      if (this.timeLeft <= 0) this.startWave(this.wave + 1);
    } else if (this.phase === 'wave') {
      const w = WAVES[this.wave - 1];
      // The spawn clock only runs while there are Rotters to send, so it can't build up a backlog.
      if (this.left > 0) this.clock -= dt;
      while (this.clock <= 0 && this.left > 0) {
        out.push({ trail: this.open[math.floor(this.rand() * this.open.size())], hp: w.hp, speed: w.speed });
        this.left--;
        this.clock += w.every;
      }
      const cleared = this.left === 0 && alive + out.size() <= WAVE_STRAGGLERS;
      // Past the time limit, a wave still waits (up to the grace) for Rotters that are on their way.
      const timedOut = this.timeLeft <= 0 && (alive + out.size() === 0 || this.timeLeft <= -WAVE_GRACE_SECONDS);
      if (cleared || timedOut) {
        this.heldClean = cleared;
        if (this.wave >= WAVES.size()) {
          this.phase = 'inbound';
          this.timeLeft = CHOPPER_FLIGHT;
          this.clock = TRICKLE_EVERY;
        } else {
          this.phase = 'break';
          this.timeLeft = BREAK_SECONDS;
        }
      }
    } else if (this.phase === 'inbound' || this.phase === 'landed') {
      const last = WAVES[WAVES.size() - 1];
      this.clock -= dt;
      // At most one a tick: even after a long hitch, the trickle stays a trickle.
      if (this.clock <= 0) {
        out.push({ trail: math.floor(this.rand() * this.trailCount), hp: last.hp, speed: last.speed });
        this.clock = math.max(this.clock + TRICKLE_EVERY, 0.1);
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

  private startWave(n: number): void {
    const w = WAVES[n - 1];
    this.wave = n;
    this.phase = 'wave';
    this.timeLeft = WAVE_MAX_SECONDS;
    this.left = w.count;
    this.clock = 0;
    // Which trails this wave uses: a different few each time.
    const all: number[] = [];
    for (let i = 0; i < this.trailCount; i++) all.push(i);
    this.open = [];
    while (this.open.size() < math.min(w.trails, this.trailCount)) {
      const k = math.floor(this.rand() * all.size());
      this.open.push(all[k]);
      all.remove(k);
    }
  }
}
