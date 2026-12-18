export const TEAM_NAMES = ['Red Barn', 'Blue Barn'];

/**
 * What to call the two teams on this screen. Your side is always blue and theirs always red
 * (ui/style.ts matchColor), so a player on the Red Barn team must never read "RED BARN" in blue:
 * it's "your team" and "their team". Whoever is only watching gets the barns' names.
 */
export function sideName(team: number, mine: number): string {
  if (mine < 0) return TEAM_NAMES[team] ?? `Team ${team + 1}`;
  return team === mine ? 'Your team' : 'Their team';
}

/** The match news from the server names the barns, the same for everyone: put it in this player's words. */
export function sideWords(text: string, mine: number): string {
  if (mine < 0) return text;
  let out = text;
  TEAM_NAMES.forEach((name, t) => {
    const whose = t === mine ? 'your' : 'their';
    const swap = (from: string, to: string) => (out = out.split(from).join(to));
    swap(`The ${name} golden egg`, `${t === mine ? 'Your' : 'Their'} golden egg`);
    swap(`the ${name} golden egg`, `${whose} golden egg`);
    swap(`${name.upper()} EGG`, `${whose.upper()} EGG`);
    swap(name.upper(), sideName(t, mine).upper());
    swap(name, sideName(t, mine));
  });
  return out;
}
