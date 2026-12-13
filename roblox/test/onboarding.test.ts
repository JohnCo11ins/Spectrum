import { describe, expect, it } from 'vitest';
import { cleanProfile } from '../src/shared/cosmetics';
import { avoidBigModes, isNewPlayer, isTipId, skillVote } from '../src/shared/onboarding';

describe('first-time players', () => {
  it('only a player with no finished match is new', () => {
    expect(isNewPlayer(0)).toBe(true);
    expect(isNewPlayer(1)).toBe(false);
  });

  it('avoids the big modes only when at least half the server is new', () => {
    expect(avoidBigModes([0])).toBe(true);
    expect(avoidBigModes([0, 5])).toBe(true);
    expect(avoidBigModes([0, 5, 9])).toBe(false);
    expect(avoidBigModes([])).toBe(false);
  });

  it('counts a new player who never picked as an Easy vote, and respects a pick', () => {
    expect(skillVote<string>('normal', false, 0, 'easy', 'normal')).toBe('easy');
    expect(skillVote<string>('hard', true, 0, 'easy', 'normal')).toBe('hard');
    expect(skillVote<string>('normal', false, 4, 'easy', 'normal')).toBe('normal');
  });

  it('profiles keep matches and known tips, and older profiles with XP count as played', () => {
    const p = cleanProfile({ xp: 0, matches: 2, tips: ['coach', 'bogus', 'coach'] });
    expect(p.matches).toBe(2);
    expect(p.tips).toEqual(['coach']);
    expect(cleanProfile({ xp: 500 }).matches).toBeGreaterThan(0);
    expect(cleanProfile(undefined).matches).toBe(0);
    expect(isTipId('overheat')).toBe(true);
  });
});
