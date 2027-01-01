import { CITY_SHOWN } from './citygate';
import { MODES, type ModeDef, type ModeId } from './modes';

/**
 * Playlists players vote for in the lobby menu (plan 9.17). The next round's mode comes from the
 * playlist with the most votes among the players in the server; ties and no votes play
 * everything in turn.
 */
export type PlaylistId = 'everything' | 'teams' | 'solo' | 'storm' | 'war' | 'heist' | 'quick' | 'zombie' | 'city';

export interface Playlist {
  id: PlaylistId;
  name: string;
  /** Starts with the plain kind of mode, since the names are playful (UX audit G16, G20). */
  blurb: string;
  modes: ModeId[];
  /** Quick matches: half the score to win and five minutes on the clock (see `shortened`). */
  short?: boolean;
  /**
   * Kept but not offered (John, Dec 2026: Everything, Twister Season and Quick Matches cluttered
   * a new player's first look). Hidden ones aren't in the lobby or end-screen pickers and their
   * votes don't count; Everything still plays all the modes in turn when nobody has voted or the
   * vote is tied. Remove `hidden` to offer one again.
   */
  hidden?: boolean;
}

export const PLAYLISTS: Playlist[] = [
  { id: 'everything', name: 'Everything', blurb: 'All seven modes in turn.', modes: ['battle_royale', 'royale_teams', 'king_of_the_hill', 'free_for_all', 'team_4v4', 'team_8v8', 'capture_the_flag'], hidden: true },
  { id: 'teams', name: 'Team Pens', blurb: 'Team modes: Red Barn against Blue Barn.', modes: ['team_4v4', 'team_8v8', 'king_of_the_hill', 'capture_the_flag', 'royale_teams'] },
  { id: 'solo', name: 'Every Bird for Itself', blurb: 'Solo modes: free-for-all and battle royale.', modes: ['free_for_all', 'battle_royale'] },
  { id: 'storm', name: 'Twister Season', blurb: 'Battle royale: solo and 32 against 32.', modes: ['battle_royale', 'royale_teams'], hidden: true },
  { id: 'war', name: 'Barnyard War', blurb: 'Team battle royale: 32 against 32.', modes: ['royale_teams'] },
  // Zombie survival, co-op against the Rotters (it was only reachable from Studio until Dec 21).
  { id: 'zombie', name: 'Last Chopper Out', blurb: 'Co-op: hold the hill against the Rotters until the chopper lands.', modes: ['zombie_survival'] },
  // The city (shared/citygate.ts says who can see it).
  { id: 'city', name: 'Bad Egg', blurb: 'Team rounds in the city, 5 against 5: set the stink egg, or stop it. No jetpacks.', modes: ['bad_egg'], hidden: !CITY_SHOWN },
  { id: 'heist', name: 'Egg Heists', blurb: 'Objective modes: steal the egg, hold the haystack.', modes: ['capture_the_flag', 'king_of_the_hill'] },
  // Launch phase 5, item 56: for players with only a few minutes.
  { id: 'quick', name: 'Quick Matches', blurb: '5 minutes, half the score: 20 knockouts to win.', modes: ['team_4v4', 'free_for_all', 'king_of_the_hill'], short: true, hidden: true },
];

/** Seconds on the clock in a quick match. */
export const SHORT_TIME = 300;

/** A mode cut down for the Quick Matches playlist: half the score to win, five minutes long. */
export function shortened(mode: ModeDef): ModeDef {
  const limit = math.max(1, math.ceil(mode.scoreLimit / 2));
  let tagline = mode.tagline;
  if (mode.objective === 'knockouts') tagline = mode.teams > 0 ? `Quick match. First team to ${limit} knockouts.` : `Quick match. First to ${limit} knockouts.`;
  else if (mode.objective === 'hill') tagline = `Quick match. Hold the haystack alone: first to ${limit} points.`;
  return { ...mode, scoreLimit: mode.scoreLimit > 0 ? limit : 0, timeLimit: math.min(mode.timeLimit, SHORT_TIME), tagline };
}

export function isPlaylistId(v: unknown): v is PlaylistId {
  return PLAYLISTS.some((p) => p.id === v);
}

/** The playlists players can pick, in order. */
export const PICKABLE: Playlist[] = PLAYLISTS.filter((p) => p.hidden !== true);

/** A playlist players can pick now (not one of the hidden ones). */
export function isPickable(v: unknown): v is PlaylistId {
  return PICKABLE.some((p) => p.id === v);
}

/** A new player's first pick: team play, with AI animals filling the pens. */
export const FIRST_PICK: PlaylistId = 'teams';

/** The playlist that wins a vote: most votes; ties (and no votes) go to Everything. */
export function winningPlaylist(votes: PlaylistId[]): PlaylistId {
  const count = new Map<PlaylistId, number>();
  for (const v of votes) count.set(v, (count.get(v) ?? 0) + 1);
  let best: PlaylistId = 'everything';
  let bestN = 0;
  let tie = false;
  for (const p of PLAYLISTS) {
    const n = count.get(p.id) ?? 0;
    if (n > bestN) {
      best = p.id;
      bestN = n;
      tie = false;
    } else if (n === bestN && n > 0) tie = true;
  }
  return tie ? 'everything' : best;
}

/** Could any of a playlist's modes hold this many people? If not, a vote for it can't win there. */
export function holds(id: PlaylistId, people: number): boolean {
  return PLAYLISTS.find((p) => p.id === id)?.modes.some((m) => MODES[m].maxPlayers >= people) === true;
}

/** Vote counts as "id:n,id:n" for the lobby to show. */
export function tally(votes: PlaylistId[]): string {
  const parts: string[] = [];
  for (const p of PLAYLISTS) {
    let n = 0;
    for (const v of votes) if (v === p.id) n++;
    if (n > 0) parts.push(`${p.id}:${n}`);
  }
  return parts.join(',');
}

/** A playlist's team size and how long its matches run, for its card: "4 V 4 TO 32 V 32", "8-12 MIN". */
export function playlistFacts(p: Playlist): { size: string; time: string } {
  let solo = 0;
  let small = math.huge;
  let big = 0;
  let short = math.huge;
  let long = 0;
  // Everyone on one side against the Rotters: a co-op group, not two teams.
  if (p.modes.every((id) => MODES[id].objective === 'extract')) {
    const m = MODES[p.modes[0]];
    return { size: `CO-OP, ${m.minPlayers}-${m.maxPlayers}`, time: `ABOUT 8 MIN` };
  }
  // Rounds, so the clock says nothing: about a minute and a half each, three to five of them and the swaps.
  if (p.modes.every((id) => MODES[id].objective === 'bomb')) return { size: '5 V 5', time: 'ABOUT 8 MIN' };
  for (const id of p.modes) {
    const m = MODES[id];
    const n = m.teams > 0 ? m.teamSize : m.maxPlayers;
    if (m.teams === 0) solo++;
    small = math.min(small, n);
    big = math.max(big, n);
    const mins = math.ceil((p.short ? math.min(m.timeLimit, SHORT_TIME) : m.timeLimit) / 60);
    short = math.min(short, mins);
    long = math.max(long, mins);
  }
  const one = (n: number) => (solo > 0 ? `${n}` : `${n} V ${n}`);
  const size = small === big ? one(small) : `${one(small)} TO ${one(big)}`;
  return { size: solo === p.modes.size() ? `SOLO, ${size}` : solo > 0 ? 'ALL SIZES' : size, time: short === long ? `${short} MIN` : `${short}-${long} MIN` };
}
