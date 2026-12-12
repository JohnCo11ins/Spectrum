import { describe, expect, it } from 'vitest';
import { MODES } from '../src/shared/modes';
import { PLAYLISTS, SHORT_TIME, shortened, tally, winningPlaylist } from '../src/shared/playlists';

describe('playlists', () => {
  it('only name real modes', () => {
    for (const p of PLAYLISTS) {
      expect(p.modes.length).toBeGreaterThan(0);
      for (const m of p.modes) expect(MODES[m]).toBeDefined();
    }
  });

  it('picks the most-voted playlist, and everything on a tie or no votes', () => {
    expect(winningPlaylist([])).toBe('everything');
    expect(winningPlaylist(['storm', 'storm', 'teams'])).toBe('storm');
    expect(winningPlaylist(['storm', 'teams'])).toBe('everything');
  });

  it('quick matches halve the score to win and run five minutes', () => {
    const q = shortened(MODES.team_4v4);
    expect(q.scoreLimit).toBe(25);
    expect(q.timeLimit).toBe(SHORT_TIME);
    expect(q.tagline).toContain('25');
    expect(shortened(MODES.free_for_all).scoreLimit).toBe(13);
    expect(MODES.team_4v4.scoreLimit).toBe(50);
    expect(PLAYLISTS.find((p) => p.id === 'quick')!.short).toBe(true);
  });

  it('tallies votes for the lobby', () => {
    expect(tally(['storm', 'storm', 'teams'])).toBe('teams:1,storm:2');
  });
});
