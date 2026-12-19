import { xpToNext } from './cosmetics';

/**
 * The XP bar on the results screen (AAA audit 8.21): it starts where you were before the match,
 * fills, and stops at each level on the way to show what it gave.
 */
export interface XpStep {
  level: number;
  /** Shares of the bar, 0 to 1. */
  from: number;
  to: number;
  /** The bar fills to the end here: a level gained. */
  up: boolean;
}

/** Back from where the match left you (`level`, `into` it) by the `gained` XP. */
export function xpSteps(level: number, into: number, gained: number): XpStep[] {
  const out: XpStep[] = [];
  let lv = level;
  let top = into;
  let left = math.max(0, gained);
  for (;;) {
    const need = xpToNext(lv);
    const from = math.max(0, top - left);
    out.unshift({ level: lv, from: from / need, to: top / need, up: lv !== level });
    left -= top - from;
    if (left <= 0 || lv <= 1) break;
    lv--;
    top = xpToNext(lv);
  }
  return out;
}
