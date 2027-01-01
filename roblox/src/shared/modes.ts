import { READY_SECONDS } from './badegg';

/**
 * The modes. Each is a data row; the match framework (match.ts) and the objective modules
 * (zone.ts, hill.ts, flag.ts) read these values, so a new mode or playlist is mostly a new row.
 */
export type ModeId =
  | 'battle_royale'
  | 'royale_teams'
  | 'king_of_the_hill'
  | 'free_for_all'
  | 'team_4v4'
  | 'team_8v8'
  | 'capture_the_flag'
  | 'zombie_survival'
  | 'bad_egg';

/**
 * What wins: being last alive, holding the hill, knockouts, golden egg captures, or (zombie
 * survival) holding out together until the rescue chopper takes everyone off the hill, or (Bad Egg)
 * rounds won by setting the stink egg off at a site, or stopping it.
 */
export type Objective = 'survival' | 'hill' | 'knockouts' | 'flag' | 'extract' | 'bomb';

export interface ModeDef {
  id: ModeId;
  name: string;
  tagline: string;
  /** Number of teams; 0 means every animal for itself. */
  teams: number;
  /** Players per team (team modes). */
  teamSize: number;
  minPlayers: number;
  maxPlayers: number;
  objective: Objective;
  /**
   * Score that wins (knockouts, hill points or captures); 0 for none. Set so most matches end on
   * a finish, not the clock: in AI tests the leaders reached about 13 of 25 (brawl), 43 of 50
   * (4v4) and 73 of 75 (8v8) in the time.
   */
  scoreLimit: number;
  /**
   * Seconds before the match ends on time. Kept short for Roblox sessions (UX audit G1, G2):
   * about 10 minutes for a royale (the twister has closed by 4.5), 8 for pen fights and brawls.
   */
  timeLimit: number;
  /** Seconds to respawn after a knockout; -1 means no respawn (eliminated). */
  respawnSeconds: number;
  /** Seconds of countdown before the start, if not the usual. */
  countdown?: number;
}

/**
 * Every mode there is. What the lobby offers is playlists.ts; Bad Egg is here but hidden until
 * citygate.ts opens it.
 */
export const MODE_IDS: readonly ModeId[] = [
  'battle_royale',
  'royale_teams',
  'king_of_the_hill',
  'free_for_all',
  'team_4v4',
  'team_8v8',
  'capture_the_flag',
  // Listed since Dec 21, so the lobby's Last Chopper Out pick can start it (it was Studio-only).
  'zombie_survival',
  'bad_egg',
];

export const MODES: Record<ModeId, ModeDef> = {
  battle_royale: {
    id: 'battle_royale',
    name: 'Last Hen Standing',
    tagline: 'Loot the farm, outlast the twister.',
    teams: 0,
    teamSize: 1,
    minPlayers: 2,
    maxPlayers: 24,
    objective: 'survival',
    scoreLimit: 0,
    timeLimit: 600,
    respawnSeconds: -1,
  },
  royale_teams: {
    id: 'royale_teams',
    name: 'Barnyard War',
    tagline: 'Thirty-two against thirty-two. Outlast the twister: last team standing wins.',
    teams: 2,
    teamSize: 32,
    minPlayers: 2,
    maxPlayers: 64,
    objective: 'survival',
    scoreLimit: 0,
    timeLimit: 720,
    respawnSeconds: -1,
  },
  king_of_the_hill: {
    id: 'king_of_the_hill',
    name: 'King of the Haystack',
    tagline: 'Hold the haystack alone to score. It moves every minute.',
    teams: 2,
    teamSize: 6,
    minPlayers: 2,
    maxPlayers: 12,
    objective: 'hill',
    scoreLimit: 250,
    timeLimit: 480,
    respawnSeconds: 5,
  },
  free_for_all: {
    id: 'free_for_all',
    name: 'Barnyard Brawl',
    tagline: 'Everyone for themselves. First to 15 knockouts.',
    teams: 0,
    teamSize: 1,
    minPlayers: 2,
    maxPlayers: 12,
    objective: 'knockouts',
    scoreLimit: 15,
    timeLimit: 480,
    respawnSeconds: 3,
  },
  team_4v4: {
    id: 'team_4v4',
    name: 'Pen Fight',
    tagline: 'Four against four. First team to 40 knockouts.',
    teams: 2,
    teamSize: 4,
    minPlayers: 2,
    maxPlayers: 8,
    objective: 'knockouts',
    scoreLimit: 40,
    timeLimit: 480,
    respawnSeconds: 4,
  },
  team_8v8: {
    id: 'team_8v8',
    name: 'Big Pen Fight',
    tagline: 'Eight against eight. First team to 70 knockouts.',
    teams: 2,
    teamSize: 8,
    minPlayers: 2,
    maxPlayers: 16,
    objective: 'knockouts',
    scoreLimit: 70,
    timeLimit: 540,
    respawnSeconds: 4,
  },
  capture_the_flag: {
    id: 'capture_the_flag',
    name: 'Golden Egg Heist',
    tagline: 'Steal their golden egg and bring it home. Three captures wins.',
    teams: 2,
    teamSize: 8,
    minPlayers: 2,
    maxPlayers: 16,
    objective: 'flag',
    scoreLimit: 3,
    // 15 minutes until launch phase 5 (item 58): a match with no captures dragged on to the end.
    timeLimit: 540,
    respawnSeconds: 5,
    // Time in the barn to pick a hero and loadout before the doors open.
    countdown: 8,
  },
  zombie_survival: {
    id: 'zombie_survival',
    name: 'Last Chopper Out',
    tagline: 'Hold the hill until the rescue chopper lands.',
    // Everyone on one side: the Rotters are the enemy (shared/horde.ts).
    teams: 1,
    teamSize: 6,
    minPlayers: 1,
    maxPlayers: 6,
    objective: 'extract',
    scoreLimit: 0,
    // The chopper ends it (about 8 minutes); the clock is only a backstop.
    timeLimit: 1200,
    respawnSeconds: 8,
  },
  /**
   * The city mode. Its rounds are in badegg.ts, who can see it in citygate.ts, and its servers of
   * ten in cityrooms.ts.
   */
  bad_egg: {
    id: 'bad_egg',
    name: 'Bad Egg',
    tagline: 'Set the stink egg at A or B, or stop them. Sides swap every round. First to 3.',
    teams: 2,
    teamSize: 5,
    minPlayers: 2,
    maxPlayers: 10,
    objective: 'bomb',
    scoreLimit: 3,
    // The rounds end it (13 minutes at the very longest); the clock is only a backstop.
    timeLimit: 1200,
    respawnSeconds: -1,
    // The first round's get-ready.
    countdown: READY_SECONDS,
  },
};

/** On foot: no jetpack and no slide, a roll instead, and first person only (the city). */
export function onFoot(mode: ModeDef | undefined): boolean {
  return mode?.objective === 'bomb';
}
