import { ANIMALS, ANIMAL_IDS, type AnimalId } from './animals';
import { heals } from './kits';

/**
 * Who each hero is, for hero select and the lobby (AAA audit phase 5): their job, what they are
 * good and bad at, their story, the prop and light on their stage, and how far you have come with
 * them. Plain facts and sums, so the words can be checked against shared/animals.ts in the tests.
 */
export type JobId = 'flanker' | 'allRounder' | 'tank' | 'duelist' | 'healer';
export const JOB_NAMES: Record<JobId, string> = { flanker: 'Flanker', allRounder: 'All-rounder', tank: 'Tank', duelist: 'Duelist', healer: 'Healer' };

export type StageProp = 'straw' | 'mud' | 'churns' | 'flowers' | 'anvil';

export interface HeroInfo {
  job: JobId;
  /** Two things they do well, and two to watch for. */
  good: readonly [string, string];
  weak: readonly [string, string];
  tip: string;
  /** Three sentences. */
  story: string;
  likes: string;
  rival: AnimalId;
  prop: StageProp;
  /** The colour of the light behind them on the stage, 0 to 255. */
  light: readonly [number, number, number];
}

export const HEROES: Record<AnimalId, HeroInfo> = {
  Chicken: {
    job: 'flanker',
    good: ['Fastest on foot and in the air', 'Gets out of trouble in a blink'],
    weak: ['Least health of anyone', 'Blasts hurt more and throw further'],
    tip: 'Jet high, strike from above and never stand still.',
    story: 'Eggbert was told that chickens cannot fly. He borrowed a jetpack from the tractor shed and has not come down much since. He still wakes the whole farm at five, now from above.',
    likes: 'Sunrise, and being right',
    rival: 'Cow',
    prop: 'straw',
    light: [255, 214, 120],
  },
  Pig: {
    job: 'allRounder',
    good: ['Slides further than anyone', 'Shrugs off bullets'],
    weak: ['Energy weapons hurt more', 'Best at nothing in the air'],
    tip: 'Slide down hills for speed, then turn and fight.',
    story: 'Hamhock found the steepest hill on the farm and the deepest puddle at the bottom of it. He has been putting the two together every day for years. Nobody has beaten him down it yet.',
    likes: 'Puddles, and anyone who brings lunch',
    rival: 'Flint',
    prop: 'mud',
    light: [255, 170, 190],
  },
  Cow: {
    job: 'tank',
    good: ['Most health by a long way', 'Hardest to knock about'],
    weak: ['Slowest on foot and in the air', 'The biggest target on the farm'],
    tip: 'Hold the middle and soak the hits for your team.',
    story: 'Big Moo has stood in the same gateway since she was a calf, and nothing has moved her yet. When the barn door came off in a storm she simply picked it up. It has been very useful.',
    likes: 'Clover, quiet, and people who close gates',
    rival: 'Chicken',
    prop: 'churns',
    light: [150, 205, 255],
  },
  Violet: {
    job: 'flanker',
    good: ['Nearly as quick as Eggbert', 'Can vanish in the middle of a fight'],
    weak: ['Less health than most', 'Blasts hurt a little more'],
    tip: 'Vanish, get behind them, and strike before the smoke clears.',
    story: 'Violet came for one weekend and has been annoyed about it ever since. She grows prize flowers behind the greenhouse and tells everyone they are weeds. She would like you to stop standing on them.',
    likes: 'Her flowers, though she will not say so',
    rival: 'Flint',
    prop: 'flowers',
    light: [200, 160, 255],
  },
  Flint: {
    job: 'duelist',
    good: ['Steady when he is hit', 'Always has one more shot ready'],
    weak: ['Energy weapons hurt more', 'No quick way out of a bad spot'],
    tip: 'Take your time, pick one target and finish it.',
    story: 'Flint mends the tools on this farm, and he does not like being hurried. He has won every quick draw at the summer fair without seeming to notice there was one. Then he goes back to work.',
    likes: 'A cold morning and a hot forge',
    rival: 'Violet',
    prop: 'anvil',
    light: [255, 150, 90],
  },
  Celeste: {
    job: 'healer',
    good: ['Heals three teammates at once', 'Glides well and turns quickly in the air'],
    weak: ['A light attack on her own', 'Has to keep hitting to keep healing'],
    tip: 'Hit something, then heal someone. Each one charges the other.',
    story: 'Celeste came down with the first light of a midsummer morning and decided that the farm would do. She speaks to the hens as if they were a royal court, and they have begun to behave like one. Nobody has ever seen her hurry.',
    likes: 'The hour before sunrise',
    rival: 'Violet',
    prop: 'flowers',
    light: [255, 226, 150],
  },
};

export function jobOf(id: AnimalId): string {
  return JOB_NAMES[HEROES[id].job];
}

// ---- the four bars -----------------------------------------------------------------------------

export const STAT_NAMES = ['HEALTH', 'SPEED', 'JETPACK', 'TOUGHNESS'] as const;

/** How hard a hero is to knock about and down: weight against the damage it takes. */
export function toughness(id: AnimalId): number {
  const d = ANIMALS[id];
  return (d.mass * 2) / (d.takeBullet + d.takeExplosive);
}

function raw(id: AnimalId): [number, number, number, number] {
  const d = ANIMALS[id];
  return [d.health, d.walkSpeed, d.jetEnergy / d.jetDrain, toughness(id)];
}

const most: [number, number, number, number] = [0, 0, 0, 0];
for (const id of ANIMAL_IDS) raw(id).forEach((v, i) => (most[i] = math.max(most[i], v)));

/** Each bar, 0 to 1 against the best hero at it. */
export function heroShares(id: AnimalId): number[] {
  return raw(id).map((v, i) => v / most[i]);
}

/** The number beside each bar: out of ten, so four different units read the same way. */
export function heroTenths(id: AnimalId): number[] {
  return heroShares(id).map((s) => math.clamp(math.floor(s * 10 + 0.5), 1, 10));
}

/** The exact figures, for the tooltips. */
export function heroExact(id: AnimalId, stat: number): string {
  const v = raw(id)[stat];
  const tenth = (n: number) => math.floor(n * 10 + 0.5) / 10;
  if (stat === 0) return `${v} health (most ${most[0]})`;
  if (stat === 1) return `${v} walking speed (fastest ${most[1]})`;
  if (stat === 2) return `${tenth(v)} seconds of jetpack (most ${tenth(most[2])})`;
  return 'How hard it is to knock about: weight against the damage it takes';
}

// ---- what a team is missing ----------------------------------------------------------------------

/** One gentle hint for a side from what its members have picked, or nothing when it looks fine. */
export function teamHint(team: readonly { hero: AnimalId }[]): string | undefined {
  if (team.size() < 2) return undefined;
  // A healer is whoever carries something that heals in their kit (shared/kits.ts).
  const healer = ANIMAL_IDS.find((id) => heals(id));
  if (healer !== undefined && !team.some((m) => heals(m.hero))) return `No healer yet: ${ANIMALS[healer].displayName} heals teammates`;
  if (!team.some((m) => HEROES[m.hero].job === 'tank')) return 'No tank yet: Big Moo can hold the front';
  const first = team[0].hero;
  if (team.size() >= 3 && team.every((m) => m.hero === first)) return `Everyone is ${ANIMALS[first].displayName}: a mix covers more`;
  return undefined;
}

// ---- getting better with a hero --------------------------------------------------------------------

/** What is kept for each hero: seconds played, matches, wins and knockouts. */
export interface HeroRecord {
  time: number;
  matches: number;
  wins: number;
  kos: number;
}
export const newHeroRecord = (): HeroRecord => ({ time: 0, matches: 0, wins: 0, kos: 0 });

/** Points towards the next level: a point a minute, two a knockout, and some for finishing and winning. */
export function heroPoints(r: HeroRecord): number {
  return math.floor(r.time / 60) + r.kos * 2 + r.matches * 5 + r.wins * 10;
}

/** Points from one level to the next: quick at first. */
export function heroNeed(level: number): number {
  return 20 + math.min(level, 20) * 10;
}

export function heroLevel(points: number): { level: number; into: number; need: number } {
  let level = 1;
  let left = math.max(0, points);
  while (left >= heroNeed(level) && level < 50) {
    left -= heroNeed(level);
    level++;
  }
  return { level, into: math.min(left, heroNeed(level)), need: heroNeed(level) };
}

/** Player attribute holding their level with a hero. */
export function heroLevelAttr(id: AnimalId): string {
  return `HeroLv_${id}`;
}

/** What shows on your hero at set levels: a badge by the name, then the card, then the rim of the portrait too. */
export type Trim = 'none' | 'bronze' | 'silver' | 'gold';
export const TRIM_LEVELS: readonly [Trim, number][] = [['bronze', 5], ['silver', 12], ['gold', 25]];

export function trimAt(level: number): Trim {
  let out: Trim = 'none';
  for (const [t, at] of TRIM_LEVELS) if (level >= at) out = t;
  return out;
}

/** The next trim to earn and its level, or undefined with gold already. */
export function nextTrim(level: number): [Trim, number] | undefined {
  return TRIM_LEVELS.find(([, at]) => level < at) as [Trim, number] | undefined;
}

/** Bonus XP for the first match finished as the day's hero. */
export const SPOTLIGHT_XP = 150;
/** The hero in the spotlight on `day` (days since 1970): each in turn, so nobody waits long for theirs. */
export function spotlight(day: number): AnimalId {
  return ANIMAL_IDS[day % ANIMAL_IDS.size()];
}
