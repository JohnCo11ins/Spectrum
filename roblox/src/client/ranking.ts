import { everyone } from 'shared/roster';

const num = (p: Player, key: string): number => {
  const v = p.GetAttribute(key);
  return typeIs(v, 'number') ? v : 0;
};

/** Everyone in the match, best first. */
export function ranked(): Player[] {
  const list = everyone().filter((p) => p.GetAttribute('Spectating') !== true);
  list.sort((a, b) => {
    const pa = num(a, 'Place');
    const pb = num(b, 'Place');
    // At the end the server gives everyone a final Place by the mode's goal (shared/results.ts).
    if (pa > 0 && pb > 0 && pa !== pb) return pa < pb;
    if ((pa > 0) !== (pb > 0)) return pa > 0;
    if (num(a, 'Score') !== num(b, 'Score')) return num(a, 'Score') > num(b, 'Score');
    return num(a, 'Knockouts') > num(b, 'Knockouts');
  });
  return list;
}

/** How the match went for this player: a match lost gets a calmer ending (AAA audit 8.16). */
export function outcome(me: Player, state: Instance): 'won' | 'lost' | 'draw' {
  const team = state.GetAttribute('winnerTeam');
  const who = state.GetAttribute('winnerPlayer');
  const mine = me.GetAttribute('Team');
  // Last Chopper Out: you won if you got aboard, and lost otherwise, never a draw (playtest).
  if (state.GetAttribute('mode') === 'zombie_survival') return me.GetAttribute('Rescued') === true ? 'won' : 'lost';
  if ((!typeIs(team, 'number') || team < 0) && (!typeIs(who, 'number') || who < 0)) return 'draw';
  if (typeIs(mine, 'number') && mine >= 0) return team === mine ? 'won' : 'lost';
  return who === me.UserId ? 'won' : 'lost';
}
