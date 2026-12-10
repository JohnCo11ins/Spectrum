import { describe, expect, it } from 'vitest';
import { MODES } from '../src/shared/modes';
import { PLAYLISTS, tally, winningPlaylist } from '../src/shared/playlists';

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

  it('tallies votes for the lobby', () => {
    expect(tally(['storm', 'storm', 'teams'])).toBe('teams:1,storm:2');
  });
});
