import { describe, expect, it } from 'vitest';
import { BADGES, NEWS, REPORT_REASONS } from '../src/shared/live';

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
});
