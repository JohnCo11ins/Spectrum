import { DEFUSE_SECONDS, PLANT_SECONDS, type EggState, type SiteId, type Stage } from './badegg';
import { cityAt } from './city';

/**
 * How the AI animals play Bad Egg (phase 1: simple, and honest). Attackers take the egg along one
 * of three ways to the site their team has picked and guard it once it is set; defenders split
 * between the sites and go where the egg has been seen. They only know what their own side has
 * seen or been told: nobody is led to an enemy through a wall. Fighting, aiming and finding the
 * way are the brain's (server/ai/brain.ts); this only says where to be, and when to stand still.
 */
type Pt = readonly [x: number, y: number];

/** From the attackers' start to each site, in the drawing's studs: the long way round, the middle and the far side. */
export const ROUTES: Record<SiteId, readonly (readonly Pt[])[]> = {
  A: [
    [[120, 400], [60, 388], [56, 308], [69, 258], [56, 236], [42, 200], [44, 158]],
    [[234, 360], [205, 258], [140, 218], [102, 196], [102, 156]],
    [[234, 360], [214, 250], [182, 210], [190, 130], [150, 113], [110, 108]],
  ],
  B: [
    [[300, 392], [336, 346], [323, 262], [350, 244], [348, 180], [342, 150]],
    [[234, 360], [244, 236], [262, 231], [294, 232], [291, 180], [294, 142]],
    [[234, 360], [214, 250], [182, 210], [190, 112], [232, 109], [276, 116]],
  ],
};

/** Where defenders wait, and what they watch. */
export const POSTS: Record<SiteId | 'mid', readonly { at: Pt; watch: Pt }[]> = {
  A: [
    { at: [103, 92], watch: [104, 160] },
    { at: [50, 122], watch: [40, 165] },
    { at: [74, 72], watch: [124, 107] },
  ],
  B: [
    { at: [298, 138], watch: [291, 180] },
    { at: [342, 132], watch: [350, 180] },
    { at: [276, 80], watch: [262, 115] },
  ],
  mid: [{ at: [190, 104], watch: [190, 210] }, { at: [182, 84], watch: [190, 210] }],
};

/** Where one attacker keeps the defenders from crossing the middle. */
export const MIDDLE: { at: Pt; watch: Pt } = { at: [205, 250], watch: [190, 110] };

/** Where the egg goes, inside each painted square, and where its guards stand after. */
export const SPOTS: Record<SiteId, readonly Pt[]> = {
  A: [[74, 118], [90, 104], [58, 104], [74, 87]],
  B: [[305, 100], [305, 122], [297, 128], [313, 94]],
};
export const GUARDS: Record<SiteId, readonly Pt[]> = {
  A: [[104, 94], [50, 88], [76, 130], [46, 126], [100, 120]],
  B: [[298, 142], [338, 104], [275, 82], [326, 134], [312, 76]],
};

/** Where outnumbered defenders fall back to, and gather before they take a site back: round the corner, on the middle's side. */
export const RALLY: Record<SiteId, Pt> = { A: [150, 113], B: [232, 109] };

/** What one AI animal remembers from one look to the next. */
export interface Role {
  round: number;
  /** How far along its way it is, and which post it holds. */
  leg: number;
  post: number;
  until: number;
  /** Seconds the egg has been held back this round, and when it last was. */
  held: number;
  heldAt: number;
  /** A defender: falling back until then, and gone in to take the site back. */
  back: number;
  in: boolean;
  /** An attacker's job, kept all round whoever is knocked out: 0 and 1 lead, 2 has the middle, 3 comes round another way. */
  job?: number;
  /** The way they are on, and to which site. */
  way?: number;
  site?: SiteId;
}
export const newRole = (): Role => ({ round: -1, leg: 0, post: 0, until: 0, held: 0, heldAt: 0, back: 0, in: false });

export interface Mate {
  id: number;
  person: boolean;
  x: number;
  z: number;
}

export interface EggView {
  id: number;
  attacking: boolean;
  round: number;
  stage: Stage;
  timeLeft: number;
  egg: { state: EggState; carrier: number; x: number; z: number; site?: SiteId };
  /** The site the attackers have settled on this round (attackers only). */
  call: SiteId;
  /** Everyone up on their own side, themselves included, by id. */
  mates: readonly Mate[];
  /** Seconds since anyone on their side saw the egg's carrier, and where. */
  seen?: { x: number; z: number; ago: number };
  /** Where a person on their side last asked for them, and how long ago. */
  asked?: { x: number; z: number; ago: number };
  /** How many attackers their side has seen round them in the last few seconds (defenders only). */
  foes?: number;
  /** Somebody is making the egg safe: everyone near can hear it. */
  defusing: boolean;
  /** Nobody in sight, nobody shooting at them, for a moment now. */
  calm: boolean;
  now: number;
  /** 0 to 1, a fresh roll of the dice. */
  luck: number;
}

export interface EggOrder {
  x: number;
  z: number;
  /** Close enough. */
  arrive: number;
  /** A fight doesn't pull them off it. */
  urgent: boolean;
  /** Plant or defuse: not a step, not a shot. */
  still?: boolean;
  /** Which way to look once there. */
  watch?: { x: number; z: number };
}

const near = (ax: number, az: number, bx: number, bz: number) => math.sqrt((ax - bx) ** 2 + (az - bz) ** 2);
const go = (p: Pt, arrive: number, urgent = false, watch?: Pt): EggOrder => {
  const [x, z] = cityAt(p[0], p[1]);
  let to: { x: number; z: number } | undefined;
  if (watch) {
    const [wx, wz] = cityAt(watch[0], watch[1]);
    to = { x: wx, z: wz };
  }
  return { x, z, arrive, urgent, watch: to };
};

/** The site nearest to a spot. */
export function siteNear(x: number, z: number): [SiteId, number] {
  const [ax, az] = cityAt(74, 103);
  const [bx, bz] = cityAt(305, 110);
  const a = near(x, z, ax, az);
  const b = near(x, z, bx, bz);
  return a < b ? ['A', a] : ['B', b];
}

/** Where one AI animal should be now. Nothing: stay put. */
export function eggOrder(v: EggView, role: Role): EggOrder | undefined {
  const at = v.mates.find((m) => m.id === v.id);
  if (!at || (v.stage !== 'live' && v.stage !== 'planted')) return undefined;
  if (role.round !== v.round) {
    role.round = v.round;
    role.leg = 0;
    role.until = 0;
    role.held = 0;
    role.back = 0;
    role.in = false;
    role.job = undefined;
    role.way = undefined;
    role.site = undefined;
  }
  const bots = v.mates.filter((m) => !m.person);
  const nth = math.max(0, bots.findIndex((m) => m.id === v.id));
  return v.stage === 'planted' ? afterPlant(v, role, at, nth) : v.attacking ? attack(v, role, at) : defend(v, role, at, nth);
}

/** The egg waits this long in a round, all told, for the way ahead to clear. */
const HOLD_SECONDS = 10;

/** How long somebody's ping or "Help at B!" is followed. */
const ASK_SECONDS = 14;

/** A person asked for help somewhere: the two nearest AI go. */
function answering(v: EggView, me: Mate): EggOrder | undefined {
  const a = v.asked;
  if (!a || a.ago > ASK_SECONDS) return undefined;
  const mine = near(me.x, me.z, a.x, a.z);
  const nearer = v.mates.filter((m) => !m.person && m.id !== me.id && m.id !== v.egg.carrier && near(m.x, m.z, a.x, a.z) < mine).size();
  return nearer < 2 ? { x: a.x, z: a.z, arrive: 8, urgent: false } : undefined;
}

function attack(v: EggView, role: Role, me: Mate): EggOrder | undefined {
  const e = v.egg;
  if (e.state === 'dropped') {
    // The nearest of them fetches it (a person who is nearer may beat them to it); the rest close in.
    const mine = near(me.x, me.z, e.x, e.z);
    const nearer = v.mates.filter((m) => !m.person && m.id !== me.id && near(m.x, m.z, e.x, e.z) < mine).size();
    return { x: e.x, z: e.z, arrive: nearer === 0 ? 1 : 16, urgent: nearer === 0 };
  }
  const mine = e.carrier === me.id;
  const carrier = v.mates.find((m) => m.id === e.carrier);
  const others = v.mates.filter((m) => !m.person && m.id !== e.carrier);
  const nth = math.max(0, others.findIndex((m) => m.id === me.id));
  if (role.job === undefined) role.job = mine ? 1 : nth;
  const job = role.job;
  let site = v.call;
  if (carrier && !mine && carrier.person) {
    // A person leads: stay round them, and once they near a site, go in there.
    const [close, far] = siteNear(carrier.x, carrier.z);
    if (far > 95) {
      const a = (nth / 4) * math.pi * 2;
      return { x: carrier.x + math.cos(a) * 11, z: carrier.z + math.sin(a) * 11, arrive: 7, urgent: false };
    }
    site = close;
    role.leg = 99;
  }
  if (!mine) {
    const help = answering(v, me);
    if (help) return help;
  }
  // Two go ahead of the egg, one watches the middle until it is nearly there, one comes round another way.
  const far = carrier ? toSite(site, carrier.x, carrier.z) : 999;
  const late = v.timeLeft < 55 || far < 75;
  if (!mine && job === 2 && !late) return go(MIDDLE.at, 6, false, MIDDLE.watch);
  const ways = ROUTES[site];
  if (role.site !== site || role.way === undefined) {
    // Joining a way at its nearest point, not from the start: the middle one is half there already.
    role.way = !mine && job === 2 ? 1 : (v.round + (mine || job < 2 ? 0 : 1)) % ways.size();
    role.site = site;
    if (role.leg < 99) {
      let best = 999;
      const pts = ways[role.way];
      for (let i = 0; i < pts.size(); i++) {
        const [x, z] = cityAt(pts[i][0], pts[i][1]);
        const d = near(me.x, me.z, x, z);
        if (d < best) [best, role.leg] = [d, i];
      }
    }
  }
  const way = ways[role.way];
  if (mine && v.timeLeft > 45 && role.held < HOLD_SECONDS) {
    // Behind the first two, and not into a fight they haven't finished.
    const leads = others.filter((_, i) => i < 2);
    const ahead = leads.some((m) => toSite(site, m.x, m.z) < far - 4);
    if ((leads.size() > 0 && !ahead && far > 50) || !v.calm) {
      role.held += math.clamp(v.now - role.heldAt, 0, 1.5);
      role.heldAt = v.now;
      return { x: me.x, z: me.z, arrive: 4, urgent: false };
    }
  }
  while (role.leg < way.size()) {
    const [x, z] = cityAt(way[role.leg][0], way[role.leg][1]);
    if (near(me.x, me.z, x, z) > 13) return go(way[role.leg], 5, mine && v.timeLeft < 45);
    role.leg++;
  }
  if (mine) {
    const spot = SPOTS[site][v.round % SPOTS[site].size()];
    const [x, z] = cityAt(spot[0], spot[1]);
    const there = near(me.x, me.z, x, z) < 3;
    // Set it once it is quiet, or whatever happens when time is short.
    const now = v.calm || v.timeLeft < PLANT_SECONDS + 12;
    return { ...go(spot, 2, true), still: there && now };
  }
  return go(GUARDS[site][nth % GUARDS[site].size()], 5, false, ROUTES[site][v.round % 3][4]);
}

function toSite(site: SiteId, x: number, z: number): number {
  const [sx, sz] = site === 'A' ? cityAt(74, 103) : cityAt(305, 110);
  return near(x, z, sx, sz);
}

function defend(v: EggView, role: Role, me: Mate, nth: number): EggOrder | undefined {
  // Each keeps their place all round, whoever is knocked out.
  if (role.job === undefined) role.job = nth;
  nth = role.job;
  // More of them than of us here: back round the corner, and in again together. Never leaving a person to it.
  const by = v.mates.filter((m) => near(m.x, m.z, me.x, me.z) < 60);
  if ((v.foes ?? 0) > by.size() && v.mates.size() > by.size() && !by.some((m) => m.person)) role.back = v.now + 6;
  if (v.now < role.back) {
    const [site] = siteNear(me.x, me.z);
    return go(RALLY[site], 8, true, SPOTS[site][0]);
  }
  // Two and two, and the last one in the middle.
  let home: SiteId | 'mid' = nth === 4 ? 'mid' : (nth + v.round) % 2 === 0 ? 'A' : 'B';
  // The egg has been seen near a site: everyone but one goes there.
  if (v.seen && v.seen.ago < 14) {
    const [site, far] = siteNear(v.seen.x, v.seen.z);
    if (far < 150 && nth !== 3) home = site;
  } else {
    const help = answering(v, me);
    if (help) return help;
  }
  const posts = POSTS[home];
  if (v.now >= role.until) {
    role.until = v.now + 12 + v.luck * 10;
    role.post = math.floor(v.luck * 97);
  }
  const p = posts[(role.post + math.floor(nth / 2)) % posts.size()];
  return go(p.at, 4, false, p.watch);
}

/** Defenders gather before going in for a set egg until this long before it is too late to. */
const GATHER_SPARE = 14;

function afterPlant(v: EggView, role: Role, me: Mate, nth: number): EggOrder | undefined {
  const e = v.egg;
  const site = e.site ?? 'A';
  if (v.attacking) {
    // They hear it being made safe: everyone in, from all sides.
    if (v.defusing) return { x: e.x + math.cos(nth * 1.6) * 5, z: e.z + math.sin(nth * 1.6) * 5, arrive: 4, urgent: true };
    const posts = GUARDS[site];
    const p = posts[(nth + v.round) % posts.size()];
    return { ...go(p, 4), watch: { x: e.x, z: e.z } };
  }
  // Not one by one into the guards: wait just out of reach for a mate, while there is time to.
  const [rx, rz] = cityAt(RALLY[site][0], RALLY[site][1]);
  const bots = v.mates.filter((m) => !m.person);
  if (v.defusing || v.timeLeft < DEFUSE_SECONDS + GATHER_SPARE || bots.every((m) => near(m.x, m.z, rx, rz) < 45) || v.mates.some((m) => m.person && near(m.x, m.z, e.x, e.z) < 45) || bots.size() < 2) role.in = true;
  // Right by it with nobody about: get on with it.
  if (v.calm && near(me.x, me.z, e.x, e.z) < 25) role.in = true;
  if (!role.in) return { x: rx, z: rz, arrive: 8, urgent: true, watch: { x: e.x, z: e.z } };
  // The nearest one makes it safe, a person already by it first; the rest stand round and watch.
  const mine = near(me.x, me.z, e.x, e.z);
  const first = v.mates.every((m) => m.id === me.id || near(m.x, m.z, e.x, e.z) > (m.person ? 8 : mine));
  if (first) {
    // Too late to start: away from it.
    if (!v.defusing && v.timeLeft < DEFUSE_SECONDS) return go(POSTS.mid[0].at, 6);
    const hurry = v.timeLeft < DEFUSE_SECONDS + 5;
    return { x: e.x, z: e.z, arrive: 3.5, urgent: true, still: mine < 5 && (v.calm || hurry) };
  }
  if (mine > 45) return { x: e.x, z: e.z, arrive: 20, urgent: false };
  return go(GUARDS[site][(nth + 2) % GUARDS[site].size()], 5, false, ROUTES[site][v.round % 3][4]);
}
