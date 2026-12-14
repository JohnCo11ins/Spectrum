import { describe, expect, it } from 'vitest';
import { COUNTDOWN_SECONDS, Match, NO_TEAM, OVERTIME_SECONDS } from '../src/shared/match';
import { MODE_IDS, MODES } from '../src/shared/modes';

function live(mode: (typeof MODE_IDS)[number], players: number): Match {
  const m = new Match(MODES[mode]);
  for (let i = 1; i <= players; i++) m.join(i);
  m.tick(0);
  m.tick((MODES[mode].countdown ?? COUNTDOWN_SECONDS) + 0.01);
  expect(m.phase).toBe('live');
  return m;
}

describe('modes', () => {
  it('has all seven modes with sane limits', () => {
    expect(MODE_IDS.length).toBe(7);
    for (const id of MODE_IDS) {
      const d = MODES[id];
      expect(d.id).toBe(id);
      expect(d.maxPlayers).toBeGreaterThanOrEqual(d.minPlayers);
      if (d.teams > 0) expect(d.maxPlayers).toBe(d.teams * d.teamSize);
    }
    expect(MODES.team_4v4.teamSize).toBe(4);
    expect(MODES.team_8v8.teamSize).toBe(8);
  });
});

describe('Barnyard War (32 against 32)', () => {
  it('splits 64 animals into two even teams', () => {
    const m = live('royale_teams', 64);
    expect(m.teamCount(0)).toBe(32);
    expect(m.teamCount(1)).toBe(32);
    expect(m.join(65)).toBeUndefined();
  });

  it('ends when one team has nobody left, and that team wins', () => {
    const m = live('royale_teams', 6);
    const blue = m.list().filter((p) => p.team === 1);
    const red = m.list().filter((p) => p.team === 0);
    m.knockout(red[0].id, blue[0].id);
    m.knockout(red[0].id, blue[1].id);
    expect(m.phase).toBe('live');
    expect(m.aliveByTeam()).toEqual([3, 1]);
    const events = m.knockout(red[1].id, blue[2].id);
    expect(m.phase).toBe('ended');
    expect(m.winnerTeam).toBe(0);
    expect(events.some((e) => e.kind === 'end' && e.winnerTeam === 0)).toBe(true);
    // Everyone left on the winning team shares first place.
    for (const p of red) expect(m.player(p.id)?.place).toBe(1);
  });

  it('on time, the team with more animals left wins', () => {
    const m = live('royale_teams', 6);
    const blue = m.list().filter((p) => p.team === 1);
    m.knockout(-1, blue[0].id);
    m.tick(MODES.royale_teams.timeLimit + 1);
    expect(m.phase).toBe('ended');
    expect(m.winnerTeam).toBe(0);
  });
});

describe('barn start', () => {
  it('gives capture the flag a 15 second countdown and others the usual', () => {
    const m = new Match(MODES.capture_the_flag);
    m.join(1);
    m.join(2);
    m.tick(0);
    m.tick(COUNTDOWN_SECONDS + 0.01);
    expect(m.phase).toBe('countdown');
    m.tick(15 - COUNTDOWN_SECONDS);
    expect(m.phase).toBe('live');
  });
});

describe('match', () => {
  it('waits, counts down, goes live, and falls back to waiting if players leave', () => {
    const m = new Match(MODES.team_4v4);
    m.join(1);
    expect(m.tick(1).length).toBe(0);
    m.join(2);
    expect(m.tick(0)).toEqual([{ kind: 'phase', phase: 'countdown' }]);
    m.leave(2);
    m.tick(1);
    expect(m.phase).toBe('waiting');
  });

  it('balances teams and refuses players past the limit', () => {
    const m = new Match(MODES.team_4v4);
    for (let i = 1; i <= 8; i++) m.join(i);
    expect(m.teamCount(0)).toBe(4);
    expect(m.teamCount(1)).toBe(4);
    expect(m.join(9)).toBeUndefined();
  });

  it('team knockouts score for the team, not for team kills, and end at the limit', () => {
    const m = live('team_4v4', 8);
    const a = m.list().find((p) => p.team === 0)!;
    const mate = m.list().find((p) => p.team === 0 && p.id !== a.id)!;
    const foe = m.list().find((p) => p.team === 1)!;
    m.knockout(a.id, mate.id);
    expect(m.teamScores[0]).toBe(0);
    for (let i = 0; i < MODES.team_4v4.scoreLimit; i++) {
      m.knockout(a.id, foe.id);
      m.tick(MODES.team_4v4.respawnSeconds + 0.01);
    }
    expect(m.phase).toBe('ended');
    expect(m.winnerTeam).toBe(0);
  });

  it('respawns knocked-out animals after the delay', () => {
    const m = live('free_for_all', 3);
    const ev = m.knockout(1, 2);
    expect(ev[0]).toEqual({ kind: 'knockout', attacker: 1, victim: 2 });
    expect(m.player(2)!.alive).toBe(false);
    m.tick(MODES.free_for_all.respawnSeconds - 0.5);
    expect(m.player(2)!.alive).toBe(false);
    expect(m.tick(1)).toContainEqual({ kind: 'respawn', player: 2 });
    expect(m.player(1)!.score).toBe(1);
  });

  it('free-for-all ends with the top scorer, or a draw on a tie at time', () => {
    const m = live('free_for_all', 3);
    m.knockout(1, 2);
    m.tick(MODES.free_for_all.timeLimit);
    expect(m.phase).toBe('ended');
    expect(m.winnerPlayer).toBe(1);
    const d = live('free_for_all', 2);
    d.tick(MODES.free_for_all.timeLimit);
    // Tied at time: sudden death first, then a draw if nobody scores.
    expect(d.phase).toBe('live');
    expect(d.overtime).toBe(true);
    d.tick(OVERTIME_SECONDS);
    expect(d.phase).toBe('ended');
    expect(d.winnerPlayer).toBe(-1);
    expect(d.winnerTeam).toBe(NO_TEAM);
  });

  it('a tie at time goes to sudden death, and the next point wins', () => {
    const m = live('capture_the_flag', 4);
    m.addTeamScore(0, 1, 1);
    m.addTeamScore(1, 1, 2);
    const ev = m.tick(MODES.capture_the_flag.timeLimit);
    expect(ev).toContainEqual({ kind: 'overtime' });
    expect(m.phase).toBe('live');
    expect(m.timeLeft).toBe(OVERTIME_SECONDS);
    m.addTeamScore(1, 1, 2);
    expect(m.phase).toBe('ended');
    expect(m.winnerTeam).toBe(1);
    // Not tied at time: no sudden death.
    const n = live('team_4v4', 8);
    n.addTeamScore(0, 1);
    n.tick(MODES.team_4v4.timeLimit);
    expect(n.phase).toBe('ended');
    // Survival modes never go to sudden death.
    const r = live('battle_royale', 3);
    r.tick(MODES.battle_royale.timeLimit);
    expect(r.phase).toBe('ended');
  });

  it('the mercy rule ends a blowout early, but not a close match', () => {
    const m = live('team_4v4', 8);
    // 50 to win: 29 to 0 is not yet 60% of the target.
    m.addTeamScore(0, 29, 1);
    expect(m.phase).toBe('live');
    m.addTeamScore(0, 1, 1);
    expect(m.phase).toBe('ended');
    expect(m.mercy).toBe(true);
    expect(m.winnerTeam).toBe(0);
    const close = live('team_4v4', 8);
    close.addTeamScore(1, 20, 2);
    close.addTeamScore(0, 40, 1);
    expect(close.phase).toBe('live');
    // Egg heists have no mercy rule.
    const egg = live('capture_the_flag', 4);
    egg.addTeamScore(0, 2, 1);
    expect(egg.phase).toBe('live');
  });

  it('battle royale eliminates, places, and crowns the last animal standing', () => {
    const m = live('battle_royale', 4);
    expect(m.join(99)).toBeUndefined();
    m.knockout(-1, 3);
    expect(m.player(3)!.place).toBe(4);
    m.knockout(1, 4);
    expect(m.player(4)!.place).toBe(3);
    m.tick(30);
    expect(m.player(4)!.alive).toBe(false);
    const ev = m.knockout(2, 1);
    expect(m.player(1)!.place).toBe(2);
    expect(ev).toContainEqual({ kind: 'end', winnerTeam: NO_TEAM, winnerPlayer: 2 });
    expect(m.player(2)!.place).toBe(1);
  });

  it('battle royale ends when the second-last animal leaves', () => {
    const m = live('battle_royale', 2);
    m.leave(1);
    expect(m.phase).toBe('ended');
    expect(m.winnerPlayer).toBe(2);
  });

  it('objective points end team modes at the score limit', () => {
    const m = live('capture_the_flag', 4);
    m.addTeamScore(1, 1, 2);
    m.addTeamScore(1, 1, 2);
    expect(m.phase).toBe('live');
    m.addTeamScore(1, 1, 2);
    expect(m.phase).toBe('ended');
    expect(m.winnerTeam).toBe(1);
  });
});

describe('friends together (launch phase 8)', () => {
  it('joins the preferred team only when it is not the bigger one', () => {
    const m = new Match(MODES.team_4v4);
    m.join(1);
    m.join(2);
    expect(m.player(1)!.team).not.toBe(m.player(2)!.team);
    const friendTeam = m.player(1)!.team;
    // Even teams: the friend's team is fine.
    expect(m.join(3, friendTeam)!.team).toBe(friendTeam);
    // Now that team is bigger: the newcomer evens things out instead.
    expect(m.join(4, friendTeam)!.team).not.toBe(friendTeam);
  });
});

describe('coming back after a drop (UX audit R4)', () => {
  it('keeps the team and score of a player who drops out mid-match', () => {
    const m = live('team_4v4', 4);
    const p = m.player(1)!;
    p.score = 3;
    p.knockouts = 3;
    const team = p.team;
    m.leave(1);
    expect(m.player(1)).toBeUndefined();
    const back = m.join(1)!;
    expect(back.score).toBe(3);
    expect(back.knockouts).toBe(3);
    expect(back.team).toBe(team);
  });

  it('starts fresh when the drop was before the match began', () => {
    const m = new Match(MODES.team_4v4);
    m.join(1);
    m.player(1)!.score = 2;
    m.leave(1);
    expect(m.join(1)!.score).toBe(0);
  });
});
