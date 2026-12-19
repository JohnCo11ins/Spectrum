/**
 * Picking the Cluck of the Match (AAA audit 8.14): knockouts, teammates saved, eggs brought home and
 * the winning blow each score points, and the animal with the most in one short stretch has the
 * moment. Every time a stretch beats the best so far the caller is told, so screens can keep that
 * piece of their recording.
 */
export type MomentKind = 'ko' | 'head' | 'save' | 'capture' | 'return' | 'win';

export const MOMENT_POINTS: Record<MomentKind, number> = { ko: 10, head: 3, save: 6, capture: 22, return: 6, win: 8 };
/** The longest stretch, in seconds, and what is kept before and after it. */
export const MOMENT_SPAN = 5;
export const MOMENT_LEAD = 1.6;
export const MOMENT_TAIL = 0.9;
/** Less than this is nothing to show. */
export const MOMENT_LEAST = 18;

export interface Moment {
  who: number;
  from: number;
  to: number;
  score: number;
  kos: number;
  kinds: MomentKind[];
}

interface Beat {
  t: number;
  kind: MomentKind;
}

export class MomentLog {
  private readonly beats = new Map<number, Beat[]>();
  best?: Moment;

  /** Returns the moment if this makes it the best yet. */
  note(who: number, kind: MomentKind, t: number): Moment | undefined {
    const list: Beat[] = [];
    for (const b of this.beats.get(who) ?? []) if (t - b.t <= MOMENT_SPAN) list.push(b);
    list.push({ t, kind });
    this.beats.set(who, list);
    let score = 0;
    let kos = 0;
    const kinds: MomentKind[] = [];
    for (const b of list) {
      score += MOMENT_POINTS[b.kind];
      if (b.kind === 'ko') {
        kos++;
        // Each knockout on top of another is worth more than the last.
        score += (kos - 1) * 6;
      }
      if (!kinds.includes(b.kind)) kinds.push(b.kind);
    }
    if (score < MOMENT_LEAST || score <= (this.best?.score ?? 0)) return undefined;
    this.best = { who, from: list[0].t, to: t, score, kos, kinds };
    return this.best;
  }

  clear(): void {
    this.beats.clear();
    this.best = undefined;
  }
}

/** What the moment was, in a few words. */
export function momentWords(kos: number, kinds: string[]): string {
  const bits: string[] = [];
  if (kinds.includes('capture')) bits.push('GOLDEN EGG BROUGHT HOME');
  if (kos >= 2) bits.push(`${kos} KNOCKOUTS IN A ROW`);
  else if (kos === 1) bits.push(kinds.includes('head') ? 'KNOCKOUT TO THE HEAD' : 'KNOCKOUT');
  if (kinds.includes('save')) bits.push('TEAMMATE SAVED');
  if (kinds.includes('return')) bits.push('EGG SENT HOME');
  while (bits.size() > 2) bits.pop();
  return bits.join('  ·  ');
}
