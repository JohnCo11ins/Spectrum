/**
 * Tips for the lobby and the card between matches: one list for both (UI audit A23, E26). It sits in
 * ReplicatedFirst and imports nothing, so it can be read before the rest of the
 * game arrives.
 *
 * A tip about the controls says it in the words of what's in the player's hands, and is left out
 * where it makes no sense. {hero}, {photo} and so on stand for the player's own key for that
 * action; without the keys to hand those tips are left out.
 */
export type TipInput = 'keys' | 'pad' | 'touch';

interface TipDef {
  /** The same words on everything. */
  all?: string;
  keys?: string;
  pad?: string;
  touch?: string;
}

export const TIPS: TipDef[] = [
  { all: 'Slide down hills to build speed, then jet off the top.' },
  { all: 'Splash weapons hit round corners: aim at their feet.' },
  // One for each hero, true to the numbers in shared/animals.ts.
  { all: 'Eggbert is the quickest on foot and in the air, and the easiest to knock out.' },
  { all: 'Hamhock slides further than anyone: use every hill.' },
  { all: 'Big Moo has the most health, and is the hardest to knock back.' },
  { all: 'Violet is almost as quick as Eggbert, with a little more health.' },
  { all: 'Flint slides nearly as far as Hamhock, and stays steady when hit.' },
  { all: 'Celeste heals whoever is hurt in front of her. Landing shots charges it.' },
  // And what each can do.
  { keys: 'Press {ability} for your hero\'s ability. Each hero has a different one.', pad: 'Press {ability} for your hero\'s ability. Each hero has a different one.', touch: 'Tap the round button left of FIRE for your hero\'s ability.' },
  { all: 'Eggbert can Flap Dash in the air: save it for when you are spotted.' },
  { all: 'Hamhock\'s Mud Rush throws enemies aside. Near an edge, that is all it takes.' },
  { all: 'Stand behind Big Moo\'s Barn Door: you can shoot through it, they cannot.' },
  { all: 'Violet can vanish for four seconds, even in the middle of a fight.' },
  { all: 'Flint\'s Quick Draw reloads at once: save it for an empty weapon.' },
  { all: 'Stand in Celeste\'s circle of light to take a quarter less damage.' },
  { all: 'Shoot the ground under you to egg-jump.' },
  { keys: 'Hold Tab in a match to see the scoreboard.', pad: 'Hold the View button in a match to see the scoreboard.', touch: 'Tap MORE, then SCORES, to see the scoreboard.' },
  { keys: 'Press {hero} to change your hero.', pad: 'Press {hero} to change your hero.', touch: 'Tap MORE, then HERO, to change your hero.' },
  { keys: 'Press {photo} in a match for photo mode.' },
  { all: 'Run your jetpack dry and it overheats: land to cool it down.' },
  { all: 'Stay out of a fight for 5 seconds and you heal by yourself.' },
  { keys: 'Hold {cursor} to free the mouse pointer in a match.' },
  { all: 'Every hero has their own two weapons. Tap one in hero select to see it fire.' },
  { keys: 'Your settings are under the cog at the top left.', pad: 'Press {settings} to open your settings.', touch: 'Your settings are under the cog at the top left.' },
];

/** Put the player's own keys in. Undefined when a key is needed and there's no way to know it. */
function fill(words: string, label?: (action: string) => string): string | undefined {
  const parts = words.split('{');
  let out = parts[0];
  for (let i = 1; i < parts.size(); i++) {
    if (!label) return undefined;
    const bits = parts[i].split('}');
    out += label(bits[0]) + (bits[1] ?? '');
  }
  return out;
}

/** Every tip that makes sense on this kind of input, in its words. */
export function tipsFor(input: TipInput, label?: (action: string) => string): string[] {
  const out: string[] = [];
  for (const t of TIPS) {
    const words = t.all ?? t[input];
    const line = words !== undefined ? fill(words, label) : undefined;
    if (line !== undefined) out.push(line);
  }
  return out;
}

/** A tip other than `last`, so the same one never shows twice in a row. */
export function nextTip(input: TipInput, last?: string): string {
  const all = tipsFor(input);
  let pick = all[math.random(0, all.size() - 1)];
  while (pick === last && all.size() > 1) pick = all[math.random(0, all.size() - 1)];
  return pick;
}
