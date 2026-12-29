import { describe, expect, it } from 'vitest';
import { ANIMAL_IDS } from '../src/shared/animals';
import { BADGES, NEWS, REPORT_REASONS } from '../src/shared/live';
import { PACKS, PASSES } from '../src/shared/store';

describe('live game settings (launch phase 9)', () => {
  it('has news, report reasons and badges that are filled in or switched off', () => {
    expect(NEWS.length).toBeGreaterThan(0);
    for (const n of NEWS) expect(n.lines.length).toBeGreaterThan(0);
    expect(REPORT_REASONS.length).toBeGreaterThanOrEqual(3);
    for (const b of Object.values(BADGES)) {
      expect(Number.isInteger(b.id)).toBe(true);
      expect(b.name.length).toBeGreaterThan(0);
    }
  });

  // The card said five heroes with six in the game, and promised a store that is still hidden (launch audit).
  it('says nothing in the newest news that is not true', () => {
    const words = NEWS[0].lines.join(' ').toLowerCase();
    const count = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'][ANIMAL_IDS.length];
    const said = /(\w+) heroes/.exec(words);
    if (said) expect(said[1]).toBe(count);
    if (![...PASSES, ...PACKS].some((p) => p.id !== 0)) expect(words).not.toContain('store');
  });
});
