/**
 * Servers of ten for Bad Egg. A farm server holds far more people than the city does, so pressing
 * PLAY on Bad Egg sends a party to a server with room for it: the fullest one that fits, or a new
 * one. Only the rules are here (and tested); the asking and sending is server/game/cityrooms.ts.
 */
export const ROOM_SIZE = 10;
/** Seconds places are kept for people on their way. */
export const HOLD_SECONDS = 30;

export interface Hold {
  n: number;
  /** os.time it runs out. */
  until: number;
}

/** A server's card on the list every server shares. */
export interface Room {
  /** People there, by its own last count. */
  n: number;
  holds: Hold[];
  /** The game version it runs: nobody is sent to an old one. */
  v: number;
  /** How to get in: a reserved server's code, or a public server's JobId. */
  access: string;
  job: string;
}

export function cleanRoom(raw: unknown): Room | undefined {
  if (!typeIs(raw, 'table')) return undefined;
  const r = raw as Partial<Room>;
  if (!typeIs(r.n, 'number') || !typeIs(r.v, 'number')) return undefined;
  const holds: Hold[] = [];
  if (typeIs(r.holds, 'table')) for (const h of r.holds as Hold[]) if (typeIs(h.n, 'number') && typeIs(h.until, 'number')) holds.push({ n: h.n, until: h.until });
  return { n: r.n, v: r.v, holds, access: typeIs(r.access, 'string') ? r.access : '', job: typeIs(r.job, 'string') ? r.job : '' };
}

export function seatsFree(room: Room, now: number): number {
  let used = room.n;
  for (const h of room.holds) if (h.until > now) used += h.n;
  return math.max(0, ROOM_SIZE - used);
}

/** Keep `size` places for people on their way, or undefined if there isn't room. */
export function hold(room: Room, size: number, now: number): Room | undefined {
  if (size < 1 || seatsFree(room, now) < size) return undefined;
  return { ...room, holds: [...room.holds.filter((h) => h.until > now), { n: size, until: now + HOLD_SECONDS }] };
}

/**
 * The room's own count, keeping places held for people who haven't arrived. `arrived` is how many
 * came in since it last said so: each uses up a held place, oldest first, so nobody counts twice.
 */
export function recount(was: Room | undefined, own: { n: number; v: number; access: string; job: string }, arrived: number, now: number): Room {
  let used = arrived;
  const holds: Hold[] = [];
  for (const h of was?.holds ?? []) {
    if (h.until <= now) continue;
    const gone = math.min(used, h.n);
    used -= gone;
    if (h.n > gone) holds.push({ n: h.n - gone, until: h.until });
  }
  return { ...own, holds };
}

/** Where the list keeps a room: fullest first, with the ones nobody can join at the very end. */
export function rankOf(room: Room, now: number): number {
  return seatsFree(room, now) > 0 ? ROOM_SIZE - seatsFree(room, now) : -1;
}

/** The ones a party of `size` could go to, the fullest first, so matches have real people in them. */
export function goodRooms(rooms: readonly [string, Room][], size: number, v: number, now: number, notJob = ''): string[] {
  const left = rooms.filter(([, r]) => r.v === v && seatsFree(r, now) >= size && (notJob === '' || r.job !== notJob));
  const out: string[] = [];
  while (left.size() > 0) {
    let best = 0;
    for (let i = 1; i < left.size(); i++) if (seatsFree(left[i][1], now) < seatsFree(left[best][1], now)) best = i;
    out.push(left[best][0]);
    left.remove(best);
  }
  return out;
}

/**
 * Can Bad Egg just start on this farm server, with no journey? Only when nobody here is in a match,
 * everyone fits, and it is what the people here voted for.
 */
export function canStartHere(s: { people: number; busy: boolean; wins: boolean }): boolean {
  return !s.busy && s.wins && s.people <= ROOM_SIZE;
}
