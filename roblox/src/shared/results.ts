import type { Objective } from './modes';

/**
 * The final order of a match, worked out once on the server when it ends and sent to everyone as
 * each fighter's Place, so the podium, the awards, "YOU: #N" and the top bar all agree (playtest
 * #121, #122, #85). The order follows the mode's own goal (#174, #200):
 *
 * - every mode: the winning team's animals first, and the animal the banner names on top;
 * - last animal standing: whoever was still in, then the later you were knocked out the better;
 * - king of the haystack: seconds on the haystack;
 * - golden egg heist: eggs captured, then eggs grabbed and returned;
 * - bad egg: knockouts, with an egg set or made safe worth two;
 * - knockout modes: knockouts;
 *
 * then knockouts, fewer times knocked out, and splats break ties, and the id keeps it steady.
 */
export interface ResultRow {
  id: number;
  team: number;
  alive: boolean;
  /** The place a survival mode gave when knocked out (1 = winner), 0 while still in. */
  out: number;
  knockouts: number;
  deaths: number;
  splats: number;
  /** Seconds on the haystack. */
  hill: number;
  /** Golden eggs captured. */
  captures: number;
  /** Golden eggs grabbed from the other coop or sent home; stink eggs set or made safe. */
  plays: number;
}

/** The mode's goal for one fighter, the number the podium is ranked by after the team. */
export function goalOf(objective: Objective, r: ResultRow): number[] {
  if (objective === 'survival') return [r.alive ? 1 : 0, r.out > 0 ? -r.out : 0];
  if (objective === 'hill') return [math.floor(r.hill)];
  if (objective === 'bomb') return [r.knockouts + r.plays * 2, r.plays];
  if (objective === 'flag') return [r.captures, r.plays];
  return [r.knockouts];
}

/** Ids from first place to last. */
export function rankResults(objective: Objective, rows: ResultRow[], winnerTeam: number, winnerPlayer = -1): number[] {
  const key = (r: ResultRow): number[] => [
    winnerTeam >= 0 && r.team === winnerTeam ? 1 : 0,
    // The one the banner names always stands on top (#121).
    r.id === winnerPlayer ? 1 : 0,
    ...goalOf(objective, r),
    r.knockouts,
    -r.deaths,
    r.splats,
  ];
  const before = (a: ResultRow, b: ResultRow): boolean => {
    const ka = key(a);
    const kb = key(b);
    for (let i = 0; i < ka.size(); i++) if (ka[i] !== kb[i]) return ka[i] > kb[i];
    return a.id < b.id;
  };
  // An insertion sort: a few dozen rows, and the same in Luau and the tests (no comparator quirks).
  const sorted: ResultRow[] = [];
  for (const r of rows) {
    let i = sorted.size();
    sorted.push(r);
    while (i > 0 && before(r, sorted[i - 1])) {
      sorted[i] = sorted[i - 1];
      sorted[i - 1] = r;
      i--;
    }
  }
  return sorted.map((r) => r.id);
}

/** "The last ___ standing": a cow or pig isn't a hen (playtest #123). */
export const LAST_NOUN: Record<string, string> = { Chicken: 'hen', Cow: 'cow', Pig: 'pig' };
