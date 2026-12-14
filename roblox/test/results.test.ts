import { describe, expect, it } from 'vitest';
import { rankResults, type ResultRow } from '../src/shared/results';

const row = (id: number, over: Partial<ResultRow> = {}): ResultRow => ({
  id, team: -1, alive: false, out: 0, knockouts: 0, deaths: 0, splats: 0, hill: 0, captures: 0, plays: 0, ...over,
});

describe('match results order', () => {
  it('puts the last hen standing first, then the latest out, whatever the knockouts', () => {
    const rows = [row(1, { out: 4, knockouts: 5 }), row(2, { alive: true, knockouts: 0 }), row(3, { out: 2, knockouts: 1 }), row(4, { out: 3 })];
    expect(rankResults('survival', rows, -1)).toEqual([2, 3, 4, 1]);
  });

  it('ranks the haystack by time on it and the heist by captures, then grabs and returns', () => {
    const hill = [row(1, { hill: 10, knockouts: 9 }), row(2, { hill: 40 }), row(3, { hill: 25 })];
    expect(rankResults('hill', hill, -1)).toEqual([2, 3, 1]);
    const heist = [row(1, { knockouts: 8 }), row(2, { captures: 1 }), row(3, { plays: 3 }), row(4, { captures: 1, plays: 1 })];
    expect(rankResults('flag', heist, -1)).toEqual([4, 2, 3, 1]);
  });

  it('puts the winning team first and breaks ties the same way every time', () => {
    const rows = [row(1, { team: 0, knockouts: 6 }), row(2, { team: 1, knockouts: 2 }), row(3, { team: 1, knockouts: 2, deaths: 1 }), row(4, { team: 1, knockouts: 2 })];
    expect(rankResults('knockouts', rows, 1)).toEqual([2, 4, 3, 1]);
    expect(rankResults('knockouts', [...rows].reverse(), 1)).toEqual([2, 4, 3, 1]);
  });
});

describe('the named winner', () => {
  it('stands on top even when another animal was still in with more knockouts', () => {
    const rows = [row(1, { alive: true, knockouts: 5 }), row(2, { alive: true, knockouts: 1 }), row(3, { out: 3, knockouts: 9 })];
    expect(rankResults('survival', rows, -1, 2)).toEqual([2, 1, 3]);
  });
});
