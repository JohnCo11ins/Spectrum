/**
 * One useful tip after three knockouts in a row (AAA audit 12.17), from what actually happened,
 * never the same one twice in a match. client/ui/news.ts shows it on the respawn card.
 */
export const LOSING_STREAK = 3;

/** How a life ended, as the player's own screen saw it. */
export interface Fall {
  how: 'shot' | 'fall' | 'self' | 'storm';
  /** Studs to whoever did it. */
  distance?: number;
  /** Hardly moving when it happened. */
  still: boolean;
  reloading: boolean;
  overheated: boolean;
  /** The hero's power was there to use. */
  powerReady: boolean;
  /** Whoever did it had all but all their health left. */
  untouched: boolean;
  team: boolean;
}

export type LosingTip = 'storm' | 'fall' | 'self' | 'reload' | 'heat' | 'still' | 'far' | 'close' | 'together' | 'power' | 'heal';

export const LOSING_TIPS: Record<LosingTip, string> = {
  storm: 'Move in as soon as the next circle shows.',
  fall: 'Keep a little fuel back for the way home.',
  self: 'Step back before you fire that up close.',
  reload: 'Caught reloading? Swap weapons and keep shooting.',
  heat: 'Let go of the jet before it overheats.',
  still: 'Keep moving. Jump and slide while you shoot.',
  far: 'They shot from far off. Put a wall between you.',
  close: 'They got in close. Jet up and shoot down.',
  together: 'Fight next to a teammate. Two beat one.',
  power: 'Your hero’s power was ready. Use it first.',
  heal: 'Hurt? Hide for a few seconds and heal.',
};

const WHEN: [LosingTip, (f: Fall) => boolean][] = [
  ['storm', (f) => f.how === 'storm'],
  ['fall', (f) => f.how === 'fall'],
  ['self', (f) => f.how === 'self'],
  ['reload', (f) => f.reloading],
  ['heat', (f) => f.overheated],
  ['still', (f) => f.still],
  ['far', (f) => (f.distance ?? 0) > 110],
  ['close', (f) => f.distance !== undefined && f.distance < 20],
  ['together', (f) => f.untouched && f.team],
  ['power', (f) => f.powerReady],
  ['heal', () => true],
];

/** The tip for this fall, or nothing if every one that fits has been given this match. */
export function losingTip(f: Fall, given: ReadonlySet<LosingTip>): LosingTip | undefined {
  return WHEN.find(([id, fits]) => !given.has(id) && fits(f))?.[0];
}
