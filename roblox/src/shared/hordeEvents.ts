import { heightAt, type FarmPlan } from './mapgen';
import { FENCE_R, FENCE_SECTIONS, fenceSection, sectionAt } from './mountain';
import { teamScale, type RunPhase } from './horde';
import { signSpots, trailMouth } from './nightwatch';

/**
 * Last Chopper Out's events (pacing plan phase 4): one in wave 2 or 3 and one in wave 4, never the
 * same twice, so rounds differ. Each gives a few seconds' warning first.
 *
 * - power: the floodlights die for a while (flares are topped up, the moon stays);
 * - weak: two Brutes make straight for one fence section, which the pilot names;
 * - drop: a crate of supplies floats down outside the fence, there for a short time;
 * - honker: a Honker up in the trees keeps calling Rotters until someone shoots it.
 *
 * This is the choosing and the timing; server/game/horde.ts makes them happen, and
 * client/modes/{laststand,nightwatch}.ts and ui/top.ts show them.
 */
export type NightKind = 'power' | 'weak' | 'drop' | 'honker';
export const NIGHT_KINDS: readonly NightKind[] = ['power', 'weak', 'drop', 'honker'];

/** Seconds of warning. */
export const NIGHT_WARN = 5;
/** Seconds into the wave the warning comes: well after the pilot has named the wave's side. */
export const NIGHT_AT = 13;
/** Held back for a team in trouble until this far in, then left out. */
export const NIGHT_LATEST = 32;
/** How long each lasts at most, once it has started. */
export const NIGHT_SECONDS: Record<NightKind, number> = { power: 22, weak: 40, drop: 28, honker: 28 };
/** Below this share of the beacon, the team has enough to deal with. */
export const NIGHT_CALM = 0.35;
/** Brutes are met in wave 3 first. */
const WEAK_FROM = 3;

/** Which wave gets which event. `only`: that one in every wave (the Studio switch). */
export function planNight(rand: () => number, only?: NightKind): Map<number, NightKind> {
  const out = new Map<number, NightKind>();
  if (only) {
    for (let w = 1; w <= 5; w++) out.set(w, only);
    return out;
  }
  const first = rand() < 0.5 ? 2 : 3;
  const a = NIGHT_KINDS.filter((k) => k !== 'weak' || first >= WEAK_FROM);
  const one = a[math.min(math.floor(rand() * a.size()), a.size() - 1)];
  const b = NIGHT_KINDS.filter((k) => k !== one);
  out.set(first, one);
  out.set(4, b[math.min(math.floor(rand() * b.size()), b.size() - 1)]);
  return out;
}

export type NightMove = 'warn' | 'start' | 'end';

/** The running order of a round's events. */
export class NightRun {
  /** The one under way, its warning included. */
  now?: NightKind;
  /** Still only being warned of. */
  warning = false;
  /** Seconds left of the warning, then of the event. */
  left = 0;
  private into = 0;
  private wave = 0;
  private done = true;

  constructor(private readonly plan: Map<number, NightKind>) {}

  /** The event `wave` will have, if any. */
  planned(wave: number): NightKind | undefined {
    return this.plan.get(wave);
  }

  /** On by `dt`. `busy`: the team is in trouble, so nothing new starts. */
  step(dt: number, phase: RunPhase, wave: number, busy: boolean): NightMove | undefined {
    if (this.now === undefined) {
      if (phase !== 'wave') return undefined;
      if (wave !== this.wave) {
        this.wave = wave;
        this.into = 0;
        this.done = this.plan.get(wave) === undefined;
      }
      this.into += dt;
      if (this.done || this.into < NIGHT_AT) return undefined;
      if (this.into > NIGHT_LATEST) this.done = true;
      if (this.done || busy) return undefined;
      this.done = true;
      this.now = this.plan.get(wave);
      this.warning = true;
      this.left = NIGHT_WARN;
      return 'warn';
    }
    this.left -= dt;
    // The wave is over: so is this, but for a crate still lying out there.
    const over = phase !== 'wave' && !(this.now === 'drop' && phase === 'break');
    if (over || (!this.warning && this.left <= 0)) return this.finish();
    if (this.warning && this.left <= 0) {
      this.warning = false;
      this.left = NIGHT_SECONDS[this.now];
      return 'start';
    }
    return undefined;
  }

  /** Over early (the Honker shot, the crate taken, the Brutes down). */
  finish(): NightMove | undefined {
    if (this.now === undefined) return undefined;
    this.now = undefined;
    this.warning = false;
    return 'end';
  }
}

// ---------------------------------------------------------------- how hard

/** Brutes that go for the weak spot. */
export function weakBrutes(players: number): number {
  return players >= 5 ? 3 : 2;
}
/** Their share of a Brute's usual health: someone alone has to stop both. */
export function weakHealth(players: number): number {
  return math.min(1, 0.35 + 0.2 * (math.max(1, players) - 1));
}
/** They hurry up the hill (at the usual pace once there), or the event would be all walking. */
export const WEAK_SPEED = 1.55;
/** Seconds between a Honker's calls from the trees, and Rotters each one brings. */
export const CALL_EVERY = 6;
export function callSize(players: number): number {
  return math.floor(1.5 * teamScale(players) + 0.5);
}
/** Shamblers the wave sends fewer of, so an event is a change of fight more than a harder one. */
export function nightEase(kind: NightKind, players: number): number {
  const n = kind === 'weak' ? 9 : kind === 'honker' ? 5 : kind === 'power' ? 3 : 2;
  return math.floor(n * teamScale(players) + 0.5);
}
/** Fetching the supplies gives the beacon back this share too, so the whole team gains by it. */
export const DROP_BEACON = 0.15;
/** Studs up the crate starts from: it is down about as the warning ends. */
export const DROP_FROM = 80;

// ---------------------------------------------------------------- where

function turnBetween(a: number, b: number): number {
  const turn = math.pi * 2;
  const d = (((a - b) % turn) + turn) % turn;
  return math.min(d, turn - d);
}

/** The fence section `trail` comes up to, or the nearest to it still standing (-1: none is). */
export function weakSection(plan: FarmPlan, trail: number, fence: readonly number[]): number {
  const t = plan.mountain?.trails[trail];
  if (!t) return -1;
  const top = t[t.size() - 1];
  const ahead = sectionAt(math.atan2(top.z, top.x));
  for (let k = 0; k <= FENCE_SECTIONS / 2; k++)
    for (const side of [1, -1]) {
      const i = (ahead + k * side + FENCE_SECTIONS) % FENCE_SECTIONS;
      if (fence[i] > 0) return i;
    }
  return -1;
}

/** Studs past the fence the supplies land. */
const DROP_OUT = 26;
/** Clear of anything standing there by this much. */
const DROP_CLEAR = 9;

/** Where the supplies land: outside the fence, away from the trails in use, on open ground. */
export function dropSpot(plan: FarmPlan, open: readonly number[], rand: () => number): { x: number; y: number; z: number } {
  const from: number[] = [];
  for (const t of open) {
    const m = trailMouth(plan, t);
    if (m) from.push(math.atan2(m.z, m.x));
  }
  const r = FENCE_R + DROP_OUT;
  const turn0 = rand() * math.pi * 2;
  let best = { x: r, z: 0 };
  let bestScore = -math.huge;
  for (let k = 0; k < 24; k++) {
    const a = turn0 + (k / 24) * math.pi * 2;
    const x = math.cos(a) * r;
    const z = math.sin(a) * r;
    let score = 0.9;
    for (const f of from) score = math.min(score, turnBetween(a, f));
    for (const p of plan.props) if ((p.x - x) ** 2 + (p.z - z) ** 2 < DROP_CLEAR * DROP_CLEAR) score -= 10;
    if (score > bestScore) {
      bestScore = score;
      best = { x, z };
    }
  }
  return { x: best.x, y: heightAt(plan, best.x, best.z), z: best.z };
}

/** Where the Honker sits, and the trail its Rotters come up: a side the wave isn't using if there is one. */
export function honkerSpot(plan: FarmPlan, open: readonly number[], rand: () => number): { trail: number; x: number; y: number; z: number } | undefined {
  const n = plan.mountain?.trails.size() ?? 0;
  const free: number[] = [];
  for (let t = 0; t < n; t++) if (!open.includes(t)) free.push(t);
  if (free.size() === 0) for (let t = 0; t < n; t++) free.push(t);
  if (free.size() === 0) return undefined;
  const trail = free[math.min(math.floor(rand() * free.size()), free.size() - 1)];
  const spots = signSpots(plan, trail);
  if (spots.size() === 0) return undefined;
  const s = spots[math.min(math.floor(rand() * spots.size()), spots.size() - 1)];
  return { trail, x: s.x, y: s.y, z: s.z };
}

/** The middle of a fence section, for the marker and its side. */
export function sectionSpot(i: number): { x: number; z: number } {
  const s = fenceSection(i);
  return { x: s.x, z: s.z };
}

// ---------------------------------------------------------------- the words

/** What the pilot says as it is about to happen. */
export function nightCall(kind: NightKind, side: string): string {
  if (kind === 'power') return 'Your generator is cutting out, Hilltop. Use your flares!';
  if (kind === 'weak') return `Brutes are heading for the ${side} fence. Stop them!`;
  if (kind === 'drop') return `Supplies coming down outside the ${side} fence. Go and grab them!`;
  return 'A Honker in the trees is calling them in. Listen for it, and shoot it!';
}

/** The same in large words, for playing with the sound off. */
export function nightWords(kind: NightKind, side: string): string {
  if (kind === 'power') return 'THE LIGHTS ARE FAILING';
  if (kind === 'weak') return `BRUTES: ${side.upper()} FENCE`;
  if (kind === 'drop') return `SUPPLIES: ${side.upper()} SIDE`;
  return 'FIND THE HONKER';
}

/** The job while it lasts. */
export function nightGoal(kind: NightKind, side: string): string {
  if (kind === 'power') return 'Lights out: throw a flare';
  if (kind === 'weak') return `Stop the Brutes at the ${side} fence`;
  if (kind === 'drop') return `Fetch the supplies outside the ${side} fence`;
  return 'Shoot the Honker calling from the trees';
}
