import type { AnimalId } from './animals';
import { MELEE, type WeaponDef, type WeaponId } from './weapons';

/**
 * Each hero's one ability (AAA audit phase 5): a name, a wait between uses, and the numbers behind it.
 * The server decides when one may be used and what it does to others (server/game/abilities.ts); the
 * player's own screen moves their own body (client/controller.ts), and every screen draws it
 * (client/abilities.ts). No Roblox in here, so it can be tested.
 */
export type AbilityId = 'flapDash' | 'mudRush' | 'barnDoor' | 'vanish' | 'quickDraw' | 'sanctuary';

export interface AbilityDef {
  id: AbilityId;
  name: string;
  /** What it does, in one sentence (hero select, the controls page). */
  line: string;
  /** Seconds from one use to the next. */
  cooldown: number;
  /** Seconds it goes on for. */
  seconds: number;
}

export const ABILITIES: Record<AnimalId, AbilityDef> = {
  Chicken: {
    id: 'flapDash', name: 'Flap Dash', cooldown: 7, seconds: 0.22,
    line: 'A quick burst whichever way you are moving, even in the air.',
  },
  Pig: {
    id: 'mudRush', name: 'Mud Rush', cooldown: 11, seconds: 1.1,
    line: 'A fast slide that knocks enemies aside and leaves mud that slows them.',
  },
  Cow: {
    id: 'barnDoor', name: 'Barn Door', cooldown: 15, seconds: 5,
    line: 'Holds up a door that stops enemy shots. Teammates can shoot through it. Firing puts it away.',
  },
  Violet: {
    id: 'vanish', name: 'Vanish', cooldown: 16, seconds: 4,
    line: 'Gone in a puff of purple smoke: enemies cannot see you, or find you on the map, for four seconds.',
  },
  Flint: {
    id: 'quickDraw', name: 'Quick Draw', cooldown: 12, seconds: 3,
    line: 'Reloads the weapon in your hand at once, and halves the wait after your next shot.',
  },
  Celeste: {
    id: 'sanctuary', name: 'Sanctuary', cooldown: 15, seconds: 5,
    line: 'A circle of light on the ground. She and teammates inside take a quarter less damage.',
  },
};

/**
 * Character attributes the server stamps, in server time: when the ability was last used, when it
 * may be used again, and when the current use is over (cleared early if it ends early).
 */
export const ABILITY_AT = 'AbilityAt';
export const ABILITY_READY = 'AbilityReady';
export const ABILITY_UNTIL = 'AbilityUntil';
/** On a vanished animal: until when, in server time. Shooting doesn't end it; being knocked out does. */
export const VANISH_UNTIL = 'VanishUntil';

/** A little slack on the wait for the trip across the network. */
export const ABILITY_SLACK = 0.12;

/** May it be used now? `readyAt` is undefined when it hasn't been used this life. */
export function abilityReady(now: number, readyAt: number | undefined, slack = 0): boolean {
  return readyAt === undefined || now >= readyAt - slack;
}

/** How much of the wait is over, 0 just used to 1 ready. */
export function readiness(now: number, readyAt: number | undefined, cooldown: number): number {
  if (readyAt === undefined) return 1;
  return math.clamp(1 - (readyAt - now) / math.max(0.01, cooldown), 0, 1);
}

// ---- Flap Dash -------------------------------------------------------------------------------

export const DASH_SPEED = 118;
/** What is left of the speed once the dash is over, so it ends rather than floating on. */
const DASH_KEEP = 0.36;
/** Carrying a golden egg, the moving abilities are this much weaker: the egg is won by the team, not by one hero. */
export const CARRY_SHARE = 0.55;

/** Dash velocity along a unit direction. Along the ground it lifts the feet a touch. */
export function dashVelocity(x: number, y: number, z: number, grounded: boolean, share = 1): [number, number, number] {
  const s = DASH_SPEED * share;
  return [x * s, math.max(y * s, grounded ? 12 : -s), z * s];
}

/** Speed after the dash, from the speed during it. */
export function dashEnd(v: number): number {
  return v * DASH_KEEP;
}

// ---- Mud Rush --------------------------------------------------------------------------------

export const RUSH_SPEED = 62;
/** How near an enemy must be to be knocked aside, and how far forward that reaches. */
export const RUSH_REACH = 6.5;
export const RUSH_KNOCK = 62;
/** Seconds each patch of mud stays, and the share of speed left walking on it (the farm's own mud is the same). */
export const MUD_SECONDS = 6;
export const MUD_GAP = 5.5;

/** Which way an enemy at (dx, dz) from a rush heading (hx, hz) is thrown: out to their side, and on a little. */
export function rushThrow(dx: number, dz: number, hx: number, hz: number): [number, number] {
  // The side they are on: the part of the offset across the heading.
  const along = dx * hx + dz * hz;
  let sx = dx - hx * along;
  let sz = dz - hz * along;
  let len = math.sqrt(sx * sx + sz * sz);
  if (len < 0.05) {
    // Dead ahead: to the right.
    sx = -hz;
    sz = hx;
    len = math.sqrt(sx * sx + sz * sz);
  }
  const x = (sx / math.max(len, 1e-3)) * 0.85 + hx * 0.5;
  const z = (sz / math.max(len, 1e-3)) * 0.85 + hz * 0.5;
  const n = math.max(1e-3, math.sqrt(x * x + z * z));
  return [x / n, z / n];
}

/** Credited like a weapon, the way a bonk is: by its own id, which isn't in the list of weapons to carry. */
export const MUD_RUSH: WeaponDef = {
  ...MELEE,
  id: 'MudRush' as WeaponId,
  displayName: 'Mud Rush',
  role: 'Knocks enemies aside',
  description: 'A shove from a pig at full tilt.',
  directDamage: 24,
  // It throws them itself, out to the side.
  knockback: 0,
};

// ---- Barn Door -------------------------------------------------------------------------------

export const DOOR_HEALTH = 260;
/** Width, height and thickness in studs, and how far in front it is held. */
export const DOOR_SIZE: readonly [number, number, number] = [9.5, 8, 0.5];
export const DOOR_AHEAD = 4.2;
/** Walking speed while holding it. */
export const DOOR_WALK = 0.75;
/** Folders in Workspace: the doors being held, and the mud left behind. Parts carry By (UserId) and Team. */
export const DOORS = 'BarnDoors';
export const MUD = 'RushMud';

/**
 * Does the line from a to b cross a door? Both ends are in the door's own space (x across, y up,
 * z through it). Used for blasts and bonks, which nothing solid stops.
 */
export function crossesDoor(a: readonly [number, number, number], b: readonly [number, number, number]): boolean {
  if (a[2] > 0 === b[2] > 0) return false;
  const t = a[2] / (a[2] - b[2]);
  const x = a[0] + (b[0] - a[0]) * t;
  const y = a[1] + (b[1] - a[1]) * t;
  return math.abs(x) <= DOOR_SIZE[0] / 2 && math.abs(y) <= DOOR_SIZE[1] / 2;
}

/** Is this mud, or this door, the other side's? Nobody's own, and not a teammate's. */
export function othersSide(by: unknown, team: unknown, myId: number, myTeam: unknown): boolean {
  if (by === myId) return false;
  return !(typeIs(myTeam, 'number') && myTeam >= 0 && team === myTeam);
}

/** How far across a patch of mud slows feet, and how high above it. */
export const MUD_RADIUS = 4.2;
export const MUD_REACH = 5;
/** Walking speed on the other side's mud (the farm's own mud is the same). */
export const MUD_WALK = 0.6;

// ---- Vanish ----------------------------------------------------------------------------------

/** How see-through she is to herself and her own team, who still need to know where she is. Enemies see nothing. */
export const VANISH_MATE = 0.65;

/** Is an animal with this `VanishUntil` out of sight now? */
export function vanished(now: number, ends: unknown): boolean {
  return typeIs(ends, 'number') && now < ends;
}

// ---- Quick Draw ------------------------------------------------------------------------------

/** The wait after the next shot is this share of the usual. */
export const QUICK_SHARE = 0.5;

// ---- Sanctuary -------------------------------------------------------------------------------

/** Folder in Workspace: the circles of light. Parts carry By (UserId) and Team, as mud does. */
export const SANCTUARIES = 'Sanctuaries';
/** How far across it shelters from its middle, and how high above the ground, so she can hover in her own. */
export const SANCTUARY_RADIUS = 14;
export const SANCTUARY_TALL = 12;
/** The share of a hit that still gets through. */
export const SANCTUARY_SHARE = 0.75;

/** Is something `dx, dy, dz` from the middle of a circle inside it? */
export function sheltered(dx: number, dy: number, dz: number): boolean {
  return dx * dx + dz * dz <= SANCTUARY_RADIUS * SANCTUARY_RADIUS && dy > -4 && dy < SANCTUARY_TALL;
}
