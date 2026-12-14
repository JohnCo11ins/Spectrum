/**
 * Golden Egg Heist. Each team has a golden egg at its coop. Touch the enemy egg to carry it;
 * bring it onto your own barn's stage to capture (even while yours is away; see REQUIRE_OWN_EGG). Knock a carrier out and the
 * egg drops where they fell: the owners touch it to send it home, the thieves touch it to carry
 * on, and it returns by itself after `FLAG_RETURN_SECONDS`.
 */
export const FLAG_RETURN_SECONDS = 20;
/**
 * Grabbing an egg from home gives the carrier a moment to break away: for EGG_GUARD_SECONDS
 * they take EGG_GUARD_SHARE of the damage (QA, Dec 2026: carriers fell within 0 to 6 seconds,
 * nearly always beside the egg, and no match scored). Attribute on the carrier: server clock.
 * Raised from 4 s and a half after a later test, where carriers still fell 5 to 8 seconds out.
 */
export const EGG_GUARD_SECONDS = 7;
export const EGG_GUARD_SHARE = 0.4;
export const EGG_GUARD_ATTR = 'EggGuardUntil';
/**
 * Carrying an egg makes an animal a little quicker on foot (launch phase 5, item 5: in QA no
 * carrier made it home). Attribute on the carrier while they hold it.
 */
export const CARRIER_SPEED = 1.15;
export const CARRYING_ATTR = 'CarryingEgg';
export const FLAG_TOUCH_RADIUS = 7;
/**
 * Scoring counts anywhere on your egg's stage (its top is about 9 studs across from the middle),
 * not only right by the egg: carriers who ran up onto the stage used to stop short and not score.
 */
export const CAPTURE_RADIUS = 10;
export const CAPTURE_HEIGHT = 8;
/**
 * Classic capture-the-flag needs your own egg home before you can score. Off for now: with
 * eggs often taken at both ends it stalled matches and players couldn't tell why.
 */
export const REQUIRE_OWN_EGG = false;

export type EggStatus = 'home' | 'carried' | 'dropped';

export interface Egg {
  team: number;
  status: EggStatus;
  /** Carrier's player id while carried, else -1. */
  carrier: number;
  x: number;
  y: number;
  z: number;
  homeX: number;
  homeY: number;
  homeZ: number;
  returnIn: number;
}

export type EggEvent =
  | { kind: 'taken'; team: number; player: number }
  | { kind: 'dropped'; team: number; player: number }
  | { kind: 'returned'; team: number; player: number }
  | { kind: 'captured'; team: number; player: number; scoringTeam: number };

export function newEgg(team: number, x: number, y: number, z: number): Egg {
  return { team, status: 'home', carrier: -1, x, y, z, homeX: x, homeY: y, homeZ: z, returnIn: 0 };
}

function near(e: Egg, x: number, y: number, z: number): boolean {
  const dx = e.x - x;
  const dy = e.y - y;
  const dz = e.z - z;
  return dx * dx + dy * dy + dz * dz <= FLAG_TOUCH_RADIUS * FLAG_TOUCH_RADIUS;
}

/** On the egg's home stage: within CAPTURE_RADIUS across and CAPTURE_HEIGHT up or down. */
function onPad(e: Egg, x: number, y: number, z: number): boolean {
  const dx = e.homeX - x;
  const dz = e.homeZ - z;
  return dx * dx + dz * dz <= CAPTURE_RADIUS * CAPTURE_RADIUS && math.abs(e.homeY - y) <= CAPTURE_HEIGHT;
}

function sendHome(e: Egg): void {
  e.status = 'home';
  e.carrier = -1;
  e.x = e.homeX;
  e.y = e.homeY;
  e.z = e.homeZ;
  e.returnIn = 0;
}

/**
 * A living player of `team` is at (x, y, z). Handles pickups, returns and captures for every
 * egg; mutates the eggs and returns what happened.
 */
export function touchEggs(
  eggs: Egg[],
  player: number,
  team: number,
  x: number,
  y: number,
  z: number,
): EggEvent[] {
  const events: EggEvent[] = [];
  for (const e of eggs) {
    if (e.status === 'carried' || !near(e, x, y, z)) continue;
    if (e.team === team) {
      if (e.status === 'dropped') {
        sendHome(e);
        events.push({ kind: 'returned', team: e.team, player });
      }
    } else if (!carrying(eggs, player)) {
      e.status = 'carried';
      e.carrier = player;
      e.returnIn = 0;
      events.push({ kind: 'taken', team: e.team, player });
    }
  }
  // Capture: carrying an enemy egg onto our own stage (and, if REQUIRE_OWN_EGG, with ours home).
  let own: Egg | undefined;
  for (const e of eggs) if (e.team === team) own = e;
  if (own && (own.status === 'home' || !REQUIRE_OWN_EGG) && onPad(own, x, y, z)) {
    for (const e of eggs) {
      if (e.status === 'carried' && e.carrier === player) {
        sendHome(e);
        events.push({ kind: 'captured', team: e.team, player, scoringTeam: team });
      }
    }
  }
  return events;
}

export function carrying(eggs: Egg[], player: number): Egg | undefined {
  for (const e of eggs) if (e.status === 'carried' && e.carrier === player) return e;
  return undefined;
}

/** Keep carried eggs on their carriers. Call each tick with the carrier's position. */
export function moveCarried(eggs: Egg[], player: number, x: number, y: number, z: number): void {
  for (const e of eggs)
    if (e.status === 'carried' && e.carrier === player) {
      e.x = x;
      e.y = y;
      e.z = z;
    }
}

/** The player was knocked out or left: drop whatever they carried where they were. */
export function dropEggs(eggs: Egg[], player: number): EggEvent[] {
  const events: EggEvent[] = [];
  for (const e of eggs)
    if (e.status === 'carried' && e.carrier === player) {
      e.status = 'dropped';
      e.carrier = -1;
      e.returnIn = FLAG_RETURN_SECONDS;
      events.push({ kind: 'dropped', team: e.team, player });
    }
  return events;
}

/** Count down dropped eggs; they go home on their own when the timer runs out. */
export function stepEggs(eggs: Egg[], dt: number): EggEvent[] {
  const events: EggEvent[] = [];
  for (const e of eggs)
    if (e.status === 'dropped') {
      e.returnIn -= dt;
      if (e.returnIn <= 0) {
        sendHome(e);
        events.push({ kind: 'returned', team: e.team, player: -1 });
      }
    }
  return events;
}
