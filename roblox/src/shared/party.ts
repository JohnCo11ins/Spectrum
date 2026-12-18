/**
 * Playing together (AAA audit phase 7): what each member of a party is doing, who leads it, the
 * title on a player's card, and how often someone may nudge or invite another.
 */

/** What a player in the lobby menu has open. Their own client says; anything else reads as 'lobby'. */
export type Doing = 'lobby' | 'hero' | 'settings' | 'locker' | 'practice' | 'away';
export const DOINGS: readonly Doing[] = ['lobby', 'hero', 'settings', 'locker', 'practice', 'away'];

export function isDoing(v: unknown): v is Doing {
  return DOINGS.some((d) => d === v);
}

/** Seconds without a press or a move before a player in the lobby counts as away. */
export const AWAY_AFTER = 90;

export type Tone = 'ready' | 'busy' | 'match' | 'away';

/** One or two words for a party member, and how to colour them. */
export function memberState(m: { inLobby: boolean; watching: boolean; picked: boolean; doing: Doing }): { word: string; tone: Tone } {
  if (!m.inLobby) return m.watching ? { word: 'WATCHING', tone: 'match' } : { word: 'IN A MATCH', tone: 'match' };
  if (m.doing === 'away') return { word: 'AWAY', tone: 'away' };
  if (m.doing === 'hero') return { word: 'CHOOSING', tone: 'busy' };
  if (m.doing === 'settings') return { word: 'IN SETTINGS', tone: 'busy' };
  if (m.doing === 'locker') return { word: 'IN THE LOCKER', tone: 'busy' };
  if (m.doing === 'practice') return { word: 'PRACTISING', tone: 'busy' };
  return m.picked ? { word: 'READY', tone: 'ready' } : { word: 'PICKING A MODE', tone: 'busy' };
}

/** The party's leader: whoever has been in this server the longest, the lower id settling a tie. */
export function leaderOf(members: readonly { id: number; at: number }[]): number | undefined {
  let best: { id: number; at: number } | undefined;
  for (const m of members) if (!best || m.at < best.at || (m.at === best.at && m.id < best.id)) best = m;
  return best?.id;
}

/** Seconds between nudges to the same friend. */
export const NUDGE_EVERY = 10;
/** Seconds before the same person can be asked to a party again. */
export const INVITE_EVERY = 120;
/** Seconds an invitation stays on the screen, and good on the server. */
export const INVITE_LASTS = 30;

/** Who has asked whom to their party, so nobody is pestered: times are in seconds. */
export class InviteBook {
  private readonly asked = new Map<string, number>();
  private readonly refused = new Set<string>();

  /** May `from` ask `to` now? Remembers it if so. */
  ask(from: number, to: number, now: number): 'ok' | 'soon' | 'no' {
    const key = `${from}>${to}`;
    if (from === to || this.refused.has(key)) return 'no';
    const last = this.asked.get(key);
    if (last !== undefined && now - last < INVITE_EVERY) return 'soon';
    this.asked.set(key, now);
    return 'ok';
  }

  /** Is an invitation from `from` to `to` still standing? Using it up takes it off the book. */
  accept(from: number, to: number, now: number): boolean {
    const key = `${from}>${to}`;
    const last = this.asked.get(key);
    // A little grace, for the trip to the server.
    if (last === undefined || this.refused.has(key) || now - last > INVITE_LASTS + 5) return false;
    this.asked.delete(key);
    return true;
  }

  /** `to` said no: `from` can't ask them again in this server. */
  refuse(from: number, to: number): void {
    this.refused.add(`${from}>${to}`);
  }

  /** Someone left: forget them. */
  forget(id: number): void {
    const gone: string[] = [];
    for (const [key] of this.asked) {
      const [a, b] = key.split('>');
      if (a === `${id}` || b === `${id}`) gone.push(key);
    }
    for (const key of gone) this.asked.delete(key);
  }
}

/** The title under a player's name, from their level. */
const TITLES: readonly [number, string][] = [
  [1, 'Hatchling'],
  [3, 'Farmhand'],
  [6, 'Coop Keeper'],
  [10, 'Rancher'],
  [15, 'Field Marshal'],
  [20, 'Barn Boss'],
  [30, 'Storm Chaser'],
  [40, 'Farmyard Legend'],
];

export function titleFor(level: number): string {
  let word = TITLES[0][1];
  for (const [at, name] of TITLES) if (level >= at) word = name;
  return word;
}
