import type { ModeId } from './modes';

/**
 * Playlists players vote for in the lobby menu (plan 9.17). The next round's mode comes from the
 * playlist with the most votes among the players in the server; ties and no votes play
 * everything in turn.
 */
export type PlaylistId = 'everything' | 'teams' | 'solo' | 'storm' | 'war' | 'heist';

export interface Playlist {
  id: PlaylistId;
  name: string;
  blurb: string;
  modes: ModeId[];
}

export const PLAYLISTS: Playlist[] = [
  { id: 'everything', name: 'Everything', blurb: 'Every mode in turn.', modes: ['battle_royale', 'royale_teams', 'king_of_the_hill', 'free_for_all', 'team_4v4', 'team_8v8', 'capture_the_flag'] },
  { id: 'teams', name: 'Team Pens', blurb: 'Red Barn against Blue Barn.', modes: ['team_4v4', 'team_8v8', 'king_of_the_hill', 'capture_the_flag', 'royale_teams'] },
  { id: 'solo', name: 'Every Bird for Itself', blurb: 'Free-for-all brawls and the last hen standing.', modes: ['free_for_all', 'battle_royale'] },
  { id: 'storm', name: 'Twister Season', blurb: 'Battle royale, over and over.', modes: ['battle_royale', 'royale_teams'] },
  { id: 'war', name: 'Barnyard War', blurb: '32 against 32 battle royale, over and over.', modes: ['royale_teams'] },
  { id: 'heist', name: 'Egg Heists', blurb: 'Golden Egg Heist and King of the Haystack.', modes: ['capture_the_flag', 'king_of_the_hill'] },
];

export function isPlaylistId(v: unknown): v is PlaylistId {
  return PLAYLISTS.some((p) => p.id === v);
}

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
