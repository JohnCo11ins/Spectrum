import type { Objective } from './modes';

/**
 * The four awards on the results screen (AAA audit 8.17), picked from a dozen so each match is
 * remembered for what really happened in it. The first is always the mode's own star; the other
 * three are whichever were most remarkable, going to different animals when they can.
 */
export type AwardId =
  | 'Knockouts' | 'HillTime' | 'Captures' | 'Damage' | 'Healed' | 'Saves' | 'Assists' | 'LongestShot'
  | 'EggPlays' | 'BestStreak' | 'Accuracy' | 'HeadHits' | 'Splats' | 'LongestSlide' | 'HighestJet';

export interface AwardDef {
  id: AwardId;
  name: string;
  /** After the number: one, and more than one. Lengths are in studs and shown in metres. */
  unit: [string, string];
  length?: boolean;
  /** A number this big is worth an award; twice it is worth it twice as much. */
  good: number;
}

export const AWARDS: readonly AwardDef[] = [
  { id: 'Knockouts', name: 'MOST KNOCKOUTS', unit: ['knockout', 'knockouts'], good: 8 },
  { id: 'HillTime', name: 'MOST TIME ON THE HAY', unit: ['second', 'seconds'], good: 45 },
  { id: 'Captures', name: 'MOST EGGS CAPTURED', unit: ['egg', 'eggs'], good: 1 },
  { id: 'EggPlays', name: 'GOOD EGG', unit: ['egg play', 'egg plays'], good: 2 },
  { id: 'Damage', name: 'MOST DAMAGE', unit: ['damage', 'damage'], good: 900 },
  { id: 'Healed', name: 'MOST HEALING', unit: ['health given', 'health given'], good: 150 },
  { id: 'Saves', name: 'GUARDIAN', unit: ['teammate saved', 'teammates saved'], good: 2 },
  { id: 'Assists', name: 'MOST ASSISTS', unit: ['assist', 'assists'], good: 5 },
  { id: 'LongestShot', name: 'LONGEST SHOT', unit: ['m', 'm'], length: true, good: 320 },
  { id: 'BestStreak', name: 'UNSTOPPABLE', unit: ['in a row', 'in a row'], good: 4 },
  { id: 'Accuracy', name: 'SHARPEST AIM', unit: ['% of shots hit', '% of shots hit'], good: 45 },
  { id: 'HeadHits', name: 'MOST HEAD HITS', unit: ['head hit', 'head hits'], good: 8 },
  { id: 'Splats', name: 'MOST HITS', unit: ['hit', 'hits'], good: 70 },
  { id: 'LongestSlide', name: 'LONGEST SLIDE', unit: ['m', 'm'], length: true, good: 300 },
  { id: 'HighestJet', name: 'HIGHEST JET', unit: ['m up', 'm up'], length: true, good: 220 },
];

/** Fewer shots than this and an accuracy says nothing. */
export const ACCURACY_SHOTS = 25;

export interface AwardRow {
  id: number;
  stats: Partial<Record<AwardId, number>>;
}

export interface Award {
  def: AwardDef;
  who: number;
  n: number;
}

/** The mode's own star. */
export function starOf(objective: Objective): AwardId {
  return objective === 'hill' ? 'HillTime' : objective === 'flag' ? 'Captures' : 'Knockouts';
}

/** `rows` best placed first: ties go to the higher place, so an award never argues with the podium. */
export function pickAwards(rows: AwardRow[], objective: Objective, most = 4): Award[] {
  const all: Award[] = [];
  for (const def of AWARDS) {
    let best: Award | undefined;
    for (const r of rows) {
      const n = r.stats[def.id] ?? 0;
      if (n > (best?.n ?? 0)) best = { def, who: r.id, n };
    }
    if (best) all.push(best);
  }
  const out: Award[] = [];
  const star = all.find((a) => a.def.id === starOf(objective));
  if (star) out.push(star);
  while (out.size() < most) {
    let pick: Award | undefined;
    let top = 0;
    for (const a of all) {
      if (out.includes(a)) continue;
      // Someone who has one already needs to have been half as good again for another.
      let had = 0;
      for (const o of out) if (o.who === a.who) had++;
      const worth = a.n / a.def.good / (1 + had * 0.5);
      if (worth > top) {
        pick = a;
        top = worth;
      }
    }
    if (!pick) break;
    out.push(pick);
  }
  return out;
}
