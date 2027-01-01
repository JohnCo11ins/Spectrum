import type { Rng } from './rng';

/**
 * Bad Egg: the rounds inside a match (John's rules, 1 Jan 2027). Two teams of five. One attacker,
 * picked at random each round, wears the stink egg to one of two sites and sets it down; the
 * defenders stop that, or get to it before it goes off. Nobody comes back until the next round,
 * the sides swap every round, and the first team to three points wins.
 *
 * It knows nothing about Roblox: the server tells it where everyone is and broadcasts the events
 * it returns. Points themselves are kept by the match (match.ts addTeamScore).
 */
export const READY_SECONDS = 8;
export const ROUND_SECONDS = 100;
export const PLANT_SECONDS = 3;
export const FUSE_SECONDS = 40;
export const DEFUSE_SECONDS = 6;
/** Between one round's end and the next one's get-ready. */
export const PAUSE_SECONDS = 5;
/** Close enough to pick the egg up, and to work on it once it is set. */
export const PICKUP_REACH = 5;
export const DEFUSE_REACH = 7;
/** Above or below the egg by more than this is another floor. */
export const SAME_FLOOR = 7;
/** Planting and defusing mean standing still: farther than this from where they began stops it. */
/** A person this close to an AI teammate with the egg, for this long, is given it. */
export const HAND_REACH = 5;
export const HAND_SECONDS = 1.5;
/** A person given the egg who never moves puts it down after this long. */
export const IDLE_SECONDS = 12;
export const STAY_WITHIN = 1.6;
/**
 * All the attackers out after the egg is set ends the round for the defenders (John: "if all
 * players on either team are knocked out, the surviving team gets a point"). False is the
 * Counter-Strike way: the defenders still have to make the egg safe in time.
 */
export const WIPE_ENDS_PLANTED = true;

export type Stage = 'ready' | 'live' | 'planted' | 'over';
export type EggState = 'none' | 'carried' | 'dropped' | 'planted' | 'defused' | 'blown';
/** How far the stink reaches: what breaks within it breaks. It hurts nobody: the round is over. */
/** Objective points for whoever sets the egg, sees it go off, or makes it safe: XP, and the objective challenges. */
export const PLANT_POINTS = 25;
export const BOOM_POINTS = 25;
export const DEFUSE_POINTS = 40;
export const BLAST_REACH = 60;

export type RoundEnd = 'wipe' | 'boom' | 'defused' | 'time';
export type SiteId = 'A' | 'B';

/** A painted square where the egg can be set. */
export interface PlantSite {
  id: SiteId;
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  /** Its floor. */
  y: number;
}

/** Someone still standing, this step. */
export interface Body {
  id: number;
  team: number;
  /** A person, not an AI animal. */
  person: boolean;
  x: number;
  y: number;
  z: number;
  /** Feet on the ground and hardly moving. */
  still: boolean;
  /** Shooting, rolling, or using an ability. */
  busy: boolean;
}

export interface Work {
  kind: 'plant' | 'defuse';
  who: number;
  /** Seconds done so far. */
  done: number;
  x: number;
  z: number;
}

export type BadEggEvent =
  | { kind: 'given'; player: number }
  | { kind: 'dropped'; player: number }
  | { kind: 'taken'; player: number }
  | { kind: 'working'; player: number; what: 'plant' | 'defuse' }
  | { kind: 'stopped'; player: number; what: 'plant' | 'defuse' }
  | { kind: 'planted'; player: number; site: SiteId }
  | { kind: 'won'; team: number; how: RoundEnd; player: number }
  | { kind: 'next' };

export class BadEgg {
  round = 0;
  stage: Stage = 'over';
  /** Seconds left in this stage. */
  timeLeft = 0;
  /** The team attacking this round. */
  attackers = 0;
  egg: { state: EggState; carrier: number; x: number; y: number; z: number; site?: SiteId } = { state: 'none', carrier: -1, x: 0, y: 0, z: 0 };
  work?: Work;
  /** A person given the egg at GO who hasn't moved yet: where they stand. And one it was taken from for that. */
  private waiting?: { id: number; x: number; z: number };
  private readonly spots = new Map<number, { at: number; x: number; z: number }>();
  /** How long a person has stood by the AI carrying it. */
  private handed?: { id: number; t: number };
  private idler?: { id: number; x: number; z: number };
  /** Where the AI on the attacking side mean to take it this round. */
  call: SiteId = 'A';
  /** When (by the server's clock) and where the defenders' AI last saw the egg: all that side goes by it. */
  sighted?: { at: number; x: number; z: number };
  private readonly firstAttackers: number;

  constructor(
    private readonly rng: Rng,
    readonly sites: readonly PlantSite[],
    /** Where a dropped egg comes to rest: the nearest spot somebody can walk to. */
    private readonly settle: (x: number, y: number, z: number) => [number, number, number] = (x, y, z) => [x, y, z],
  ) {
    this.firstAttackers = rng.range(0, 1) < 0.5 ? 0 : 1;
    this.attackers = this.firstAttackers;
  }

  /** Who set the egg this round, so its going off is credited to them. */
  private planter = -1;

  /** Is `team` attacking this round? */
  attacking(team: number): boolean {
    return team === this.attackers;
  }

  /** Get ready for the next round: the sides swap, and last round's egg is gone. */
  begin(): void {
    this.round++;
    this.attackers = (this.firstAttackers + this.round - 1) % 2;
    this.stage = 'ready';
    this.planter = -1;
    this.timeLeft = READY_SECONDS;
    this.egg = { state: 'none', carrier: -1, x: 0, y: 0, z: 0 };
    this.work = undefined;
    this.call = this.rng.range(0, 1) < 0.5 ? 'A' : 'B';
    this.sighted = undefined;
    this.spots.clear();
    this.waiting = undefined;
    this.idler = undefined;
    this.handed = undefined;
  }

  /** GO: one attacker gets the egg, a person if there is one. */
  go(bodies: readonly Body[]): BadEggEvent[] {
    if (this.stage !== 'ready') return [];
    this.stage = 'live';
    this.timeLeft = ROUND_SECONDS;
    const all = bodies.filter((b) => b.team === this.attackers);
    const people = all.filter((b) => b.person);
    const pool = people.size() > 0 ? people : all;
    if (pool.size() === 0) return [];
    const who = pool[this.rng.int(0, pool.size() - 1)];
    this.egg = { state: 'carried', carrier: who.id, x: who.x, y: who.y, z: who.z };
    if (who.person && all.size() > 1) this.waiting = { id: who.id, x: who.x, z: who.z };
    return [{ kind: 'given', player: who.id }];
  }

  /** The site somebody at (x, y, z) is standing in, if any. */
  siteAt(x: number, y: number, z: number): PlantSite | undefined {
    for (const s of this.sites) if (x >= s.x0 && x <= s.x1 && z >= s.z0 && z <= s.z1 && math.abs(y - s.y) < SAME_FLOOR) return s;
    return undefined;
  }

  /** One step: everyone still standing, and the seconds since the last one. */
  step(dt: number, bodies: readonly Body[]): BadEggEvent[] {
    const out: BadEggEvent[] = [];
    this.timeLeft -= dt;
    // The get-ready ends with go(), which the server calls once everyone is in place.
    if (this.stage === 'ready') return out;
    if (this.stage === 'over') {
      if (this.timeLeft <= 0) {
        this.timeLeft = math.huge; // said once
        out.push({ kind: 'next' });
      }
      return out;
    }
    let attackers = 0;
    let defenders = 0;
    for (const b of bodies) {
      if (b.team === this.attackers) attackers++;
      else defenders++;
    }
    this.moveEgg(dt, bodies, out);
    const done = this.stepWork(dt, bodies, out);
    if (this.stage === 'live') {
      // Both teams' last out at once: the egg was never set, so the defenders kept it away.
      if (attackers === 0) return this.won(1 - this.attackers, 'wipe', -1, out);
      if (defenders === 0) return this.won(this.attackers, 'wipe', -1, out);
      // Out of time before it was set, however nearly.
      if (this.timeLeft <= 0) return this.won(1 - this.attackers, 'time', -1, out);
      if (done) this.plant(done, out);
      return out;
    }
    // Set: both out at once, and nobody is left to stop it.
    if (defenders === 0) return this.won(this.attackers, 'wipe', -1, out);
    if (attackers === 0 && WIPE_ENDS_PLANTED) return this.won(1 - this.attackers, 'wipe', -1, out);
    if (this.timeLeft <= 0) {
      this.egg.state = 'blown';
      return this.won(this.attackers, 'boom', this.planter, out);
    }
    if (done) {
      this.egg.state = 'defused';
      return this.won(1 - this.attackers, 'defused', done.who, out);
    }
    return out;
  }

  /** The egg goes where its carrier goes, falls where they fell, and is picked up again by touch. */
  private moveEgg(dt: number, bodies: readonly Body[], out: BadEggEvent[]): void {
    const e = this.egg;
    if (e.state === 'carried') {
      const b = bodies.find((v) => v.id === e.carrier);
      const w = this.waiting;
      if (w && b && math.sqrt((b.x - w.x) ** 2 + (b.z - w.z) ** 2) > STAY_WITHIN) this.waiting = undefined;
      // Nobody at the controls: a teammate takes it from here, or the whole round waits for them.
      const idle = this.waiting !== undefined && ROUND_SECONDS - this.timeLeft >= IDLE_SECONDS;
      if (b && !idle) {
        [e.x, e.y, e.z] = [b.x, b.y, b.z];
        this.handOver(dt, b, bodies, out);
        return;
      }
      if (b) this.idler = w;
      this.waiting = undefined;
      const who = e.carrier;
      const [x, y, z] = this.settle(e.x, e.y, e.z);
      this.egg = { state: 'dropped', carrier: -1, x, y, z };
      out.push({ kind: 'dropped', player: who });
      return;
    }
    if (e.state !== 'dropped') return;
    let best: Body | undefined;
    let near = PICKUP_REACH;
    for (const b of bodies) {
      const i = this.idler;
      if (i && b.id === i.id) {
        if (math.sqrt((b.x - i.x) ** 2 + (b.z - i.z) ** 2) <= STAY_WITHIN) continue;
        this.idler = undefined;
      }
      if (b.team !== this.attackers || math.abs(b.y - e.y) > SAME_FLOOR) continue;
      const d = math.sqrt((b.x - e.x) ** 2 + (b.z - e.z) ** 2);
      if (d <= near) {
        best = b;
        near = d;
      }
    }
    if (!best) return;
    this.egg = { state: 'carried', carrier: best.id, x: best.x, y: best.y, z: best.z };
    out.push({ kind: 'taken', player: best.id });
  }

  /** An AI gives the egg to a person on its side who comes close and stays there. */
  private handOver(dt: number, from: Body, bodies: readonly Body[], out: BadEggEvent[]): void {
    if (from.person || this.work) {
      this.handed = undefined;
      return;
    }
    const i = this.idler;
    const asleep = (b: Body) => i !== undefined && b.id === i.id && math.sqrt((b.x - i.x) ** 2 + (b.z - i.z) ** 2) <= STAY_WITHIN;
    const to = bodies.find((b) => b.person && b.team === from.team && !asleep(b) && math.abs(b.y - from.y) < SAME_FLOOR && math.sqrt((b.x - from.x) ** 2 + (b.z - from.z) ** 2) <= HAND_REACH);
    if (!to) {
      this.handed = undefined;
      return;
    }
    if (this.handed?.id !== to.id) this.handed = { id: to.id, t: 0 };
    this.handed.t += dt;
    if (this.handed.t < HAND_SECONDS) return;
    this.handed = undefined;
    this.egg = { state: 'carried', carrier: to.id, x: to.x, y: to.y, z: to.z };
    out.push({ kind: 'taken', player: to.id });
  }

  /** A defender sees an attacker: the egg itself, or two of them close together, tells the whole side where they are coming. */
  spot(id: number, at: number, x: number, z: number): void {
    this.spots.set(id, { at, x, z });
    let pair = id === this.egg.carrier;
    this.spots.forEach((s, other) => {
      if (other !== id && at - s.at < 4 && math.sqrt((s.x - x) ** 2 + (s.z - z) ** 2) < 60) pair = true;
    });
    if (pair) this.sighted = { at, x, z };
  }

  /** How many attackers the defenders have seen near a spot in the last few seconds. */
  foesNear(x: number, z: number, now: number): number {
    let n = 0;
    this.spots.forEach((s) => {
      if (now - s.at < 4 && math.sqrt((s.x - x) ** 2 + (s.z - z) ** 2) < 100) n++;
    });
    return n;
  }

  /** May `b` plant or defuse where they are, now? */
  private able(b: Body): 'plant' | 'defuse' | undefined {
    if (b.busy || !b.still) return undefined;
    const e = this.egg;
    if (this.stage === 'live') return e.state === 'carried' && e.carrier === b.id && this.siteAt(b.x, b.y, b.z) ? 'plant' : undefined;
    if (b.team === this.attackers || math.abs(b.y - e.y) > SAME_FLOOR) return undefined;
    return math.sqrt((b.x - e.x) ** 2 + (b.z - e.z) ** 2) <= DEFUSE_REACH ? 'defuse' : undefined;
  }

  /** Planting or defusing, one person at a time and from the beginning each time. Returns it once finished. */
  private stepWork(dt: number, bodies: readonly Body[], out: BadEggEvent[]): Work | undefined {
    const w = this.work;
    if (w) {
      const b = bodies.find((v) => v.id === w.who);
      const moved = b ? math.sqrt((b.x - w.x) ** 2 + (b.z - w.z) ** 2) > STAY_WITHIN : true;
      if (!b || moved || this.able(b) !== w.kind) {
        this.work = undefined;
        out.push({ kind: 'stopped', player: w.who, what: w.kind });
        return undefined;
      }
      w.done += dt;
      if (w.done < (w.kind === 'plant' ? PLANT_SECONDS : DEFUSE_SECONDS) - 1e-6) return undefined;
      this.work = undefined;
      return w;
    }
    for (const b of bodies) {
      const kind = this.able(b);
      if (!kind) continue;
      this.work = { kind, who: b.id, done: 0, x: b.x, z: b.z };
      out.push({ kind: 'working', player: b.id, what: kind });
      break;
    }
    return undefined;
  }

  private plant(w: Work, out: BadEggEvent[]): void {
    const e = this.egg;
    const site = this.siteAt(e.x, e.y, e.z);
    if (!site) return;
    this.egg = { state: 'planted', carrier: -1, x: e.x, y: site.y, z: e.z, site: site.id };
    this.stage = 'planted';
    this.planter = w.who;
    this.timeLeft = FUSE_SECONDS;
    out.push({ kind: 'planted', player: w.who, site: site.id });
  }

  private won(team: number, how: RoundEnd, player: number, out: BadEggEvent[]): BadEggEvent[] {
    this.stage = 'over';
    this.timeLeft = PAUSE_SECONDS;
    this.work = undefined;
    out.push({ kind: 'won', team, how, player });
    return out;
  }
}
