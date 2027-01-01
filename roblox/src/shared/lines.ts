import type { AnimalId } from './animals';
import { PHRASES, PING_WORDS, type PingKind } from './social';

/**
 * Everything said out loud in the game (AAA audit 11.6 to 11.9): the announcer's lines, and what each
 * hero says or cries. Violet and Flint talk, spoken by Roblox's own text to speech (client/speech.ts);
 * the animals cluck, oink and moo the same things in their own recorded voices.
 */

// ---- the announcer ------------------------------------------------------------------------------

export type CallId =
  | 'ready' | 'go' | 'ahead' | 'behind' | 'level' | 'lastMinute' | 'halfMinute' | 'nearOurs' | 'nearTheirs' | 'suddenDeath'
  | 'first' | 'streak2' | 'streak3' | 'streak4' | 'streak5' | 'streakEnd' | 'ourEgg' | 'theirEgg' | 'weScore' | 'theyScore'
  | 'badAttack' | 'badDefend' | 'badSetA' | 'badSetB' | 'badTen' | 'badSafe' | 'badBoom' | 'badLast' | 'badPoint'
  | 'hill' | 'finalCircle' | 'twister' | 'supply' | 'fewLeft' | 'win' | 'lose' | 'draw';

export interface Call {
  lines: readonly string[];
  /** The higher speaks first when two want to. */
  rank: number;
}

export const CALLS: Record<CallId, Call> = {
  ready: { lines: ['Barnyard, get ready!', 'Jetpacks on. Here we go!'], rank: 6 },
  go: { lines: ['Let the feathers fly!', 'Go, go, go!'], rank: 8 },
  ahead: { lines: ['Your team takes the lead!', 'You are out in front!'], rank: 5 },
  behind: { lines: ['They have taken the lead!', 'You have fallen behind!'], rank: 5 },
  level: { lines: ['All square!', 'It is neck and neck!'], rank: 4 },
  lastMinute: { lines: ['One minute left!', 'This is the last minute!'], rank: 8 },
  halfMinute: { lines: ['Thirty seconds!'], rank: 7 },
  nearOurs: { lines: ['Nearly there. Finish it!'], rank: 7 },
  nearTheirs: { lines: ['They are nearly there. Stop them!'], rank: 7 },
  suddenDeath: { lines: ['Sudden death!', 'All tied up. Next one wins!'], rank: 9 },
  first: { lines: ['First cluck!'], rank: 3 },
  streak2: { lines: ['Double cluck!'], rank: 3 },
  streak3: { lines: ['Triple cluck!'], rank: 4 },
  streak4: { lines: ['Fowl play!'], rank: 5 },
  streak5: { lines: ['What a barnstorm!', 'Somebody stop them!'], rank: 6 },
  streakEnd: { lines: ['And that is the end of that streak!'], rank: 3 },
  ourEgg: { lines: ['They have your egg!', 'Your egg is gone. Get it back!'], rank: 7 },
  theirEgg: { lines: ['You have their egg!', 'Their egg is on the move. Bring it home!'], rank: 7 },
  weScore: { lines: ['Your team scores!', 'Egg delivered!'], rank: 8 },
  theyScore: { lines: ['They score!', 'They got one home.'], rank: 8 },
  // Bad Egg.
  badAttack: { lines: ['Attack! Plant the Bad Egg.'], rank: 8 },
  badDefend: { lines: ['Defend both sites.'], rank: 8 },
  badSetA: { lines: ['The egg is down at A!'], rank: 9 },
  badSetB: { lines: ['The egg is down at B!'], rank: 9 },
  badTen: { lines: ['Ten seconds!'], rank: 8 },
  badSafe: { lines: ['Egg defused.'], rank: 9 },
  badBoom: { lines: ['That is one stinky plaza.'], rank: 9 },
  badLast: { lines: ['Last one standing.'], rank: 7 },
  badPoint: { lines: ['Match point.'], rank: 7 },
  hill: { lines: ['The haystack is moving!', 'New haystack. Go and find it!'], rank: 6 },
  finalCircle: { lines: ['Final circle!'], rank: 8 },
  twister: { lines: ['The twister is closing in!'], rank: 6 },
  supply: { lines: ['Supply drop on the way!'], rank: 4 },
  fewLeft: { lines: ['Only three left!'], rank: 6 },
  win: { lines: ['Victory! What a show!', 'You win! The farm is yours!'], rank: 10 },
  lose: { lines: ['Good fight. Get them next time!', 'So close. Dust yourselves off!'], rank: 10 },
  draw: { lines: ['It is a draw!'], rank: 10 },
};

/** The order to load them in, most needed first, so the big moments are ready by the first match. */
export const CALL_ORDER: readonly CallId[] = [
  'go', 'win', 'lose', 'lastMinute', 'ahead', 'behind', 'streak2', 'first', 'ourEgg', 'theirEgg', 'weScore', 'theyScore', 'suddenDeath',
  'hill', 'finalCircle', 'twister', 'ready', 'level', 'halfMinute', 'streak3', 'nearOurs', 'nearTheirs', 'supply', 'fewLeft', 'draw',
  'streak4', 'streak5', 'streakEnd',
  'badAttack', 'badDefend', 'badSetA', 'badSetB', 'badTen', 'badSafe', 'badBoom', 'badLast', 'badPoint',
];

/** What a banner from the server is called out as, if anything. `team` is whose egg, or who scored. */
export function bannerCall(style: string, text: string, team: number, mine: number): CallId | undefined {
  if (style === 'egg') return mine < 0 ? undefined : team === mine ? 'ourEgg' : 'theirEgg';
  if (style === 'hill') return 'hill';
  if (style === 'circle') return 'finalCircle';
  if (text.find('SUDDEN DEATH')[0] !== undefined) return 'suddenDeath';
  if (text.find('SUPPLY')[0] !== undefined) return 'supply';
  if (text.find('SCORES')[0] !== undefined && mine >= 0 && team >= 0) return team === mine ? 'weScore' : 'theyScore';
  return undefined;
}

/** What a new stage of a round of Bad Egg is called out as. */
export function badEggCall(stage: string, attacking: boolean, site: string | undefined, how: string | undefined): CallId | undefined {
  if (stage === 'ready') return attacking ? 'badAttack' : 'badDefend';
  if (stage === 'planted') return site === 'B' ? 'badSetB' : 'badSetA';
  if (stage === 'over') return how === 'defused' ? 'badSafe' : how === 'boom' ? 'badBoom' : undefined;
  return undefined;
}

/** What a change of score in a two-team match is called out as: a new leader, or level again. */
export function leadCall(was: readonly number[], now: readonly number[], mine: number): CallId | undefined {
  if (was.size() !== 2 || now.size() !== 2 || mine < 0 || mine > 1) return undefined;
  const gap = (s: readonly number[]) => math.sign(s[mine] - s[1 - mine]);
  const before = gap(was);
  const after = gap(now);
  if (after === before) return undefined;
  if (after === 0) return now[0] > 0 ? 'level' : undefined;
  return after > 0 ? 'ahead' : 'behind';
}

/** Somebody one good push from winning: the score has reached nine tenths of the limit. Only for limits worth counting down to. */
export function nearCall(was: readonly number[], now: readonly number[], limit: number, mine: number): CallId | undefined {
  if (limit < 10 || mine < 0 || mine > 1 || was.size() !== 2 || now.size() !== 2) return undefined;
  const at = limit * 0.9;
  for (const t of [mine, 1 - mine]) if (was[t] < at && now[t] >= at && now[t] < limit) return t === mine ? 'nearOurs' : 'nearTheirs';
  return undefined;
}

export function streakCall(n: number): CallId | undefined {
  return n < 2 ? undefined : n === 2 ? 'streak2' : n === 3 ? 'streak3' : n === 4 ? 'streak4' : 'streak5';
}

// ---- the heroes ----------------------------------------------------------------------------------

/** When a hero speaks up. The last two are efforts: short and cartoonish, never a person's groan. */
export type HeroMoment = 'pick' | 'start' | 'knockout' | 'low' | 'win' | 'hurt' | 'down';

export type Talker = 'Violet' | 'Flint' | 'Celeste';
export const TALKERS: readonly Talker[] = ['Violet', 'Flint', 'Celeste'];
export function talks(id: AnimalId): id is Talker {
  return TALKERS.includes(id as Talker);
}

/** Roblox's voices, by number: the announcer's host and each talking hero's, each with a pitch (semitones) and pace. */
export const VOICES: Record<'host' | 'pilot' | Talker, { id: string; pitch: number; speed: number; radio?: boolean }> = {
  host: { id: '11', pitch: 0, speed: 1.1 },
  // The rescue pilot on Chopper Hill (zombie plan 4.08), heard through a radio: Flint's voice, quicker and lower.
  pilot: { id: '5', pitch: -1, speed: 1.15, radio: true },
  Violet: { id: '2', pitch: 1, speed: 1.1 },
  Flint: { id: '5', pitch: -2, speed: 0.95 },
  Celeste: { id: '2', pitch: -1, speed: 0.92 },
};

export const HERO_LINES: Record<Talker, Record<HeroMoment, readonly string[]>> = {
  Violet: {
    pick: ['Fine. Let us get this over with.', 'Do not touch my flowers.', 'Oh, good choice.'],
    start: ['Nobody step on the flowers.', 'Try to keep up.', 'Right. Who is first?'],
    knockout: ['Pruned.', 'That was for my flowers.', 'Next!', 'Did you see me? No. You did not.'],
    low: ['This is getting annoying.', 'I could use some help.'],
    win: ['Obviously.', 'Well. That was almost fun.'],
    hurt: ['Hey!', 'Rude!'],
    down: ['Unbelievable!', 'Oh, come on!'],
  },
  Flint: {
    pick: ['Alright then.', 'No need to rush.', 'I am ready when you are.'],
    start: ['Nice and steady.', 'Let us go to work.', 'Pick one and finish it.'],
    knockout: ['That is that.', 'Too slow.', 'One less job to do.', 'Down you go.'],
    low: ['Bit of a tight spot.', 'Could use a hand here.'],
    win: ['Good work, everyone.', 'Back to the forge, then.'],
    hurt: ['Whoa!', 'Easy now!'],
    down: ['Well, shoot!', 'Fair enough!'],
  },
  Celeste: {
    pick: ['I am with you.', 'The morning is ours.', 'Come. There is work to do.'],
    start: ['Walk in my light.', 'Stay close to me.', 'Let us be gracious, and quick.'],
    knockout: ['Sweet dreams.', 'Good night.', 'You may rest now.', 'Do not get up on my account.'],
    low: ['My light is fading.', 'To me, if you would.'],
    win: ['As it was written.', 'Everyone rests well tonight.'],
    hurt: ['How bold!', 'Careful!'],
    down: ['Until morning!', 'I shall return!'],
  },
};

/** The words of a ping, as somebody would say them. */
export const PING_SAID: Record<PingKind, string> = {
  go: 'Go here!', enemy: 'Enemy!', egg: 'Golden egg!', hill: 'To the haystack!', sack: 'Supplies here!', crate: 'Weapon here!',
};
export const ON_MY_WAY = 'On my way!';

/** How many different things a hero can say: their own lines, the quick chat and the pings. */
export function lineCount(id: AnimalId): number {
  let n = PHRASES.size() + 1;
  for (const [,] of pairs(PING_WORDS)) n++;
  if (!talks(id)) {
    for (const [, takes] of pairs(CRIES[id])) n += takes.size();
    return n;
  }
  for (const [, lines] of pairs(HERO_LINES[id])) n += lines.size();
  return n;
}

// ---- clucks, oinks and moos -----------------------------------------------------------------------

/** One note of a cry: its pitch, and the wait until the next. */
export interface Note { pitch: number; wait: number }
type Crier = Exclude<AnimalId, Talker>;
/** How each animal's voice sits: its middle pitch, how long a note lasts, and the most it strings together. */
const THROAT: Record<Crier, { pitch: number; beat: number; most: number }> = {
  Chicken: { pitch: 1.2, beat: 0.17, most: 5 },
  Pig: { pitch: 1.02, beat: 0.26, most: 3 },
  Cow: { pitch: 0.98, beat: 0.62, most: 2 },
};
/** The tune of each moment, as steps from the animal's own pitch. */
type Tune = readonly number[];
const CRIES: Record<Crier, Record<Exclude<HeroMoment, 'hurt' | 'down'>, readonly Tune[]>> = {
  Chicken: {
    pick: [[1, 1.1], [0.95, 1, 1.15], [1.05, 0.95]],
    start: [[1, 1, 1.25], [0.9, 1.05, 1.2, 1.3], [1.1, 1.25]],
    knockout: [[1, 1.2, 1.4], [1.3, 1.3, 1.5], [1.1, 1.35], [1, 1, 1, 1.45]],
    low: [[1.4, 1.3, 1.2], [1.45, 1.45]],
    win: [[1, 1.15, 1.3, 1.5], [1.2, 1.2, 1.4, 1.2, 1.5]],
  },
  Pig: {
    pick: [[1], [0.95, 1.05], [1.1, 1]],
    start: [[1, 1.15], [0.95, 1, 1.2], [1.1]],
    knockout: [[1, 1.2], [1.15, 1.3], [1, 1, 1.25], [1.25]],
    low: [[1.25, 1.1], [1.3]],
    win: [[1, 1.1, 1.3], [1.2, 1.2, 1.35]],
  },
  Cow: {
    pick: [[1], [0.94], [1.04]],
    start: [[1, 1.1], [1.08], [0.95]],
    knockout: [[1.08], [1.12], [1, 1.12], [0.92]],
    low: [[0.88], [0.85]],
    win: [[1, 1.14], [1.1, 1.2]],
  },
};

export function crier(id: AnimalId): id is Crier {
  return !talks(id);
}

function notes(id: Crier, tune: Tune): Note[] {
  const t = THROAT[id];
  return tune.filter((_, i) => i < t.most).map((p) => ({ pitch: t.pitch * p, wait: t.beat / p }));
}

/** A hero's cry for a moment; `pick` chooses between its tunes. */
export function cry(id: Crier, moment: Exclude<HeroMoment, 'hurt' | 'down'>, pick: number): Note[] {
  const tunes = CRIES[id][moment];
  return notes(id, tunes[pick % tunes.size()]);
}

/**
 * A phrase clucked: a note for each beat of the words, rising to the end for a shout and falling away
 * for a plain one, so "Enemy here!" and "Thanks!" don't sound alike.
 */
export function clucked(id: Crier, phrase: string): Note[] {
  let beats = 0;
  let vowel = false;
  const low = phrase.lower();
  // Every letter counts toward where it starts and how it turns, so each phrase has its own tune.
  let sum = 0;
  for (let i = 1; i <= low.size(); i++) {
    sum += (low.byte(i)[0] ?? 0) * i;
    const on = 'aeiouy'.find(low.sub(i, i), 1, true)[0] !== undefined;
    if (on && !vowel) beats++;
    vowel = on;
  }
  const n = math.clamp(beats, 1, THROAT[id].most);
  const up = low.find('!', 1, true)[0] !== undefined;
  const tune: number[] = [];
  for (let i = 0; i < n; i++) tune.push(0.92 + (sum % 7) * 0.03 + (up ? 0.12 : -0.06) * i + (i % 2 === 1 ? ((sum % 5) - 1) * 0.04 : 0));
  return notes(id, tune);
}
