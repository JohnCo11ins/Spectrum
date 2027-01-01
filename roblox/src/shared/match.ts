import type { ModeDef } from './modes';

/**
 * The match framework every mode runs on: players joining and leaving, balanced teams, a
 * countdown, the clock, knockouts, respawns, eliminations and the winner. It knows nothing about
 * Roblox: the server feeds it what happened and broadcasts the events it returns.
 */
export type Phase = 'waiting' | 'countdown' | 'live' | 'ended';

// A look about from where you start, and go (John, Dec 2026). It was 13, to fit a camera flight.
export const COUNTDOWN_SECONDS = 5;

/**
 * Sudden death (launch phase 5, item 51): a scoring match tied for the lead when time runs out
 * goes on for up to this long, and the next point wins it. Still tied after that: a draw.
 */
export const OVERTIME_SECONDS = 120;

/**
 * Spawn protection (item 60): for this long after spawning an animal takes no damage, or until
 * it fires. Attribute on the character: the server time (GetServerTimeNow) it lasts until.
 */
export const SPAWN_SHIELD_SECONDS = 2.5;
/** The mercy rule (UX audit G3): a lead of half the score to win, once a team has 60% of it. */
export const MERCY_LEAD = 0.5;
export const MERCY_SHARE = 0.6;
export const SHIELD_ATTR = 'ShieldUntil';
/**
 * Zombie survival: how many times everyone can be knocked out together and carry on. A team rarely all
 * goes down at once, so it gets one; someone on their own, two (pacing plan phase 2).
 */
export function extractLives(players: number): number {
  return players > 1 ? 1 : 2;
}

/** Team index for every-animal-for-itself modes. */
export const NO_TEAM = -1;

export interface MatchPlayer {
  id: number;
  team: number;
  /** Personal score: knockouts in knockout modes, objective points otherwise. */
  score: number;
  knockouts: number;
  deaths: number;
  alive: boolean;
  /** Seconds until respawn while knocked out (respawning modes). */
  respawnIn: number;
  /** Finishing place in survival modes (1 = winner), 0 while still in. */
  place: number;
}

export type MatchEvent =
  | { kind: 'phase'; phase: Phase }
  | { kind: 'knockout'; attacker: number; victim: number }
  | { kind: 'respawn'; player: number }
  | { kind: 'eliminated'; player: number; place: number }
  | { kind: 'score'; team: number; player: number; total: number }
  | { kind: 'overtime' }
  | { kind: 'end'; winnerTeam: number; winnerPlayer: number };

export class Match {
  phase: Phase = 'waiting';
  /** Seconds left in the countdown or the match. */
  timeLeft = 0;
  readonly teamScores: number[] = [];
  private readonly players = new Map<number, MatchPlayer>();
  /** Players who dropped out mid-match, kept so they can come back to their team and score (UX audit R4). */
  private readonly gone = new Map<number, MatchPlayer>();
  private events: MatchEvent[] = [];
  winnerTeam = NO_TEAM;
  winnerPlayer = -1;
  /** In sudden death: the next point wins. */
  overtime = false;
  /** Ended early on the mercy rule (UX audit G3). */
  mercy = false;
  /** Bad Egg: between two rounds, when people can join and everyone is up again. */
  between = false;
  /** Zombie survival: the chopper got everyone off the hill. */
  rescued = false;
  /**
   * Zombie survival: times the team can all be down at once and still get back up (phase 1's
   * stand-in for revives). Out of them, the next time everyone is down the hill is lost.
   */
  lives = 0;
  /** Seconds until a knocked-out player is back, if not the mode's own (zombie survival: quicker while the chopper waits). */
  backIn?: number;
  /** ...and how many the round began with. */
  startLives = 0;

  constructor(readonly mode: ModeDef) {
    for (let t = 0; t < mode.teams; t++) this.teamScores.push(0);
  }

  playerCount(): number {
    let n = 0;
    for (const _ of this.players) n++;
    return n;
  }

  player(id: number): MatchPlayer | undefined {
    return this.players.get(id);
  }

  /** Every player, in join order. */
  list(): MatchPlayer[] {
    const out: MatchPlayer[] = [];
    for (const [, p] of this.players) out.push(p);
    return out;
  }

  /** Players on `team` (NO_TEAM lists everyone in free-for-all modes). */
  teamCount(team: number): number {
    let n = 0;
    for (const [, p] of this.players) if (p.team === team) n++;
    return n;
  }

  aliveCount(): number {
    let n = 0;
    for (const [, p] of this.players) if (p.alive) n++;
    return n;
  }

  /**
   * Add a player, on the smallest team, or on `prefer` (their friends' team) when that is no
   * bigger than the smallest. Returns undefined when the match is full, or when a survival
   * match has already started (no joining mid-match without respawns).
   */
  join(id: number, prefer?: number): MatchPlayer | undefined {
    const existing = this.players.get(id);
    if (existing) return existing;
    if (this.playerCount() >= this.mode.maxPlayers) return undefined;
    // Back after a drop: the same team (if it has room) and the score they had.
    const back = this.gone.get(id);
    if (back && this.mode.respawnSeconds >= 0) {
      this.gone.delete(id);
      let smallest = 0;
      for (let t = 1; t < this.mode.teams; t++) if (this.teamCount(t) < this.teamCount(smallest)) smallest = t;
      if (back.team >= 0 && this.teamCount(back.team) > this.teamCount(smallest)) back.team = smallest;
      back.alive = this.phase !== 'live';
      back.respawnIn = this.phase === 'live' ? 1 : 0;
      this.players.set(id, back);
      return back;
    }
    const lateToSurvival = this.mode.respawnSeconds < 0 && this.phase === 'live' && !this.between;
    if (lateToSurvival) return undefined;
    let team = NO_TEAM;
    if (this.mode.teams > 0) {
      team = 0;
      for (let t = 1; t < this.mode.teams; t++)
        if (this.teamCount(t) < this.teamCount(team)) team = t;
      if (prefer !== undefined && prefer >= 0 && prefer < this.mode.teams && this.teamCount(prefer) <= this.teamCount(team)) team = prefer;
    }
    const p: MatchPlayer = {
      id,
      team,
      score: 0,
      knockouts: 0,
      deaths: 0,
      alive: this.phase !== 'live' || this.between,
      respawnIn: this.phase === 'live' && !this.between ? 1 : 0,
      place: 0,
    };
    this.players.set(id, p);
    return p;
  }

  leave(id: number): void {
    const p = this.players.get(id);
    if (!p) return;
    this.players.delete(id);
    if (this.phase === 'live' && this.mode.respawnSeconds >= 0) this.gone.set(id, p);
    if (this.phase === 'live' && this.mode.objective === 'survival') this.checkLastStanding();
  }

  /** Advance the clocks by `dt` seconds. Returns the events since the last call. */
  tick(dt: number): MatchEvent[] {
    if (this.phase === 'waiting') {
      if (this.playerCount() >= this.mode.minPlayers) this.setPhase('countdown', this.mode.countdown ?? COUNTDOWN_SECONDS);
    } else if (this.phase === 'countdown') {
      if (this.playerCount() < this.mode.minPlayers) this.setPhase('waiting', 0);
      else {
        this.timeLeft -= dt;
        if (this.timeLeft <= 0) this.goLive();
      }
    } else if (this.phase === 'live') {
      this.timeLeft -= dt;
      if (this.mode.respawnSeconds >= 0) {
        for (const [, p] of this.players) {
          if (p.alive) continue;
          p.respawnIn -= dt;
          if (p.respawnIn <= 0) {
            p.alive = true;
            p.respawnIn = 0;
            this.events.push({ kind: 'respawn', player: p.id });
          }
        }
      }
      if (this.timeLeft <= 0) {
        if (!this.overtime && this.tiedForTheLead()) {
          this.overtime = true;
          this.timeLeft = OVERTIME_SECONDS;
          this.events.push({ kind: 'overtime' });
        } else this.finish();
      }
    }
    return this.drain();
  }

  /** `victim` was knocked out by `attacker` (the same id, or -1, for falls and the twister). */
  knockout(attacker: number, victim: number): MatchEvent[] {
    const v = this.players.get(victim);
    if (this.phase !== 'live' || !v || !v.alive) return this.drain();
    v.alive = false;
    v.deaths++;
    this.events.push({ kind: 'knockout', attacker, victim });
    const a = attacker === victim ? undefined : this.players.get(attacker);
    const teamKill = a !== undefined && this.mode.teams > 0 && a.team === v.team;
    if (a && !teamKill) {
      a.knockouts++;
      if (this.mode.objective === 'knockouts') {
        if (this.mode.teams > 0) this.addTeamScore(a.team, 1, a.id);
        else this.addPlayerScore(a, 1);
      }
    }
    if (this.mode.respawnSeconds >= 0) {
      v.respawnIn = this.comeback();
      // Zombie survival: everyone down at once costs a life, and with none left the hill is lost.
      if (this.mode.objective === 'extract' && this.aliveCount() === 0) {
        if (this.lives > 0) this.lives--;
        else this.finish();
      }
    } else if (this.mode.objective !== 'bomb') {
      // (In Bad Egg the round decides what a knockout means: badegg.ts.)
      v.place = this.aliveCount() + 1;
      this.events.push({ kind: 'eliminated', player: v.id, place: v.place });
      this.checkLastStanding();
    }
    return this.drain();
  }

  /** Bad Egg: a new round. Everyone `playing` is up again, and people can join until it starts. */
  nextRound(playing: (id: number) => boolean): void {
    if (this.phase !== 'live') return;
    this.between = true;
    for (const [, p] of this.players) p.alive = playing(p.id);
  }

  /** Seconds a knockout costs right now. */
  comeback(): number {
    return this.backIn ?? this.mode.respawnSeconds;
  }

  /** Everyone back within `seconds` from now on, those already down too. Returns who that hurried. */
  hurryBack(seconds: number): number[] {
    this.backIn = seconds;
    const out: number[] = [];
    for (const [, p] of this.players)
      if (!p.alive && p.respawnIn > seconds) {
        p.respawnIn = seconds;
        out.push(p.id);
      }
    return out;
  }

  /**
   * Zombie survival is over: `rescued` when the chopper lifts off with the players, false when the
   * Rotters overran the hill.
   */
  endRescue(rescued: boolean): MatchEvent[] {
    if (this.phase === 'live') {
      this.rescued = rescued;
      this.finish();
    }
    return this.drain();
  }

  /** A scoring mode whose top two (teams, or players) are level. */
  tiedForTheLead(): boolean {
    if (this.mode.objective === 'survival') return false;
    const scores: number[] = [];
    if (this.mode.teams > 0) for (const s of this.teamScores) scores.push(s);
    else for (const [, p] of this.players) scores.push(p.score);
    if (scores.size() < 2) return false;
    scores.sort((a, b) => a > b);
    return scores[0] === scores[1];
  }

  /** Objective points for a team (hill time, captures). `by` is the scoring player, or -1. */
  addTeamScore(team: number, points: number, by = -1): void {
    if (this.phase !== 'live' || team < 0 || team >= this.mode.teams) return;
    this.teamScores[team] += points;
    const p = this.players.get(by);
    // (A round of Bad Egg is the team's; planting and defusing earn their own points.)
    if (p && this.mode.objective !== 'bomb') p.score += points;
    this.events.push({ kind: 'score', team, player: by, total: this.teamScores[team] });
    if (this.mode.scoreLimit > 0 && this.teamScores[team] >= this.mode.scoreLimit) this.finish();
    else if (this.mercyLead()) {
      this.mercy = true;
      this.finish();
    }
    else if (this.overtime && !this.tiedForTheLead()) this.finish();
  }

  /** Objective points for one player (every-animal-for-itself modes). */
  addPlayerScore(p: MatchPlayer, points: number): void {
    if (this.phase !== 'live') return;
    p.score += points;
    this.events.push({ kind: 'score', team: NO_TEAM, player: p.id, total: p.score });
    if (this.mode.scoreLimit > 0 && p.score >= this.mode.scoreLimit) this.finish();
    else if (this.overtime && !this.tiedForTheLead()) this.finish();
  }

  /**
   * A blowout (UX audit G3): in a two-team knockout or haystack match, one team leads by half the
   * score to win, and has at least 60% of it. Egg Heists (3 captures) are short enough already.
   */
  mercyLead(): boolean {
    if (this.mode.teams !== 2 || this.mode.scoreLimit < 10 || this.mode.objective === 'flag') return false;
    const [a, b] = [this.teamScores[0], this.teamScores[1]];
    const lead = math.abs(a - b);
    return lead >= this.mode.scoreLimit * MERCY_LEAD && math.max(a, b) >= this.mode.scoreLimit * MERCY_SHARE;
  }

  /** Take the pending events. */
  drain(): MatchEvent[] {
    const out = this.events;
    this.events = [];
    return out;
  }

  private setPhase(phase: Phase, time: number): void {
    this.phase = phase;
    this.timeLeft = time;
    this.events.push({ kind: 'phase', phase });
  }

  private goLive(): void {
    let playing = 0;
    for (const [, p] of this.players) {
      playing++;
      p.alive = true;
      p.respawnIn = 0;
      p.score = 0;
      p.knockouts = 0;
      p.deaths = 0;
      p.place = 0;
    }
    for (let t = 0; t < this.teamScores.size(); t++) this.teamScores[t] = 0;
    this.overtime = false;
    this.mercy = false;
    this.between = false;
    this.rescued = false;
    this.backIn = undefined;
    this.lives = this.mode.objective === 'extract' ? extractLives(playing) : 0;
    this.startLives = this.lives;
    this.setPhase('live', this.mode.timeLimit);
  }

  /** Animals still in on each team. */
  aliveByTeam(): number[] {
    const out: number[] = [];
    for (let t = 0; t < this.mode.teams; t++) out.push(0);
    for (const [, p] of this.players) if (p.alive && p.team >= 0 && p.team < out.size()) out[p.team]++;
    return out;
  }

  /** Teams with an animal still in (survival with teams). */
  aliveTeams(): number {
    let n = 0;
    for (const left of this.aliveByTeam()) if (left > 0) n++;
    return n;
  }

  private checkLastStanding(): void {
    if (this.phase !== 'live') return;
    if (this.mode.teams > 0 ? this.aliveTeams() <= 1 : this.aliveCount() <= 1) this.finish();
  }

  private finish(): void {
    if (this.phase !== 'live') return;
    this.winnerTeam = NO_TEAM;
    this.winnerPlayer = -1;
    if (this.mode.objective === 'extract') {
      this.winnerTeam = this.rescued ? 0 : NO_TEAM;
      if (this.rescued) for (const [, p] of this.players) p.place = 1;
    } else if (this.mode.objective === 'survival' && this.mode.teams > 0) {
      // Last team standing; on time, the team with more animals still in.
      const alive: number[] = [];
      for (let t = 0; t < this.mode.teams; t++) alive.push(0);
      for (const [, p] of this.players) if (p.alive && p.team >= 0) alive[p.team]++;
      let best = 0;
      let tie = false;
      for (let t = 1; t < alive.size(); t++) {
        if (alive[t] > alive[best]) {
          best = t;
          tie = false;
        } else if (alive[t] === alive[best]) tie = true;
      }
      this.winnerTeam = tie || alive[best] === 0 ? NO_TEAM : best;
      for (const [, p] of this.players) if (p.alive && p.team === this.winnerTeam) p.place = 1;
    } else if (this.mode.objective === 'survival') {
      for (const [, p] of this.players)
        if (p.alive) {
          this.winnerPlayer = p.id;
          p.place = 1;
        }
    } else if (this.mode.teams > 0) {
      let best = -1;
      let tie = false;
      for (let t = 0; t < this.teamScores.size(); t++) {
        if (best < 0 || this.teamScores[t] > this.teamScores[best]) {
          best = t;
          tie = false;
        } else if (this.teamScores[t] === this.teamScores[best]) tie = true;
      }
      this.winnerTeam = tie ? NO_TEAM : best;
    } else {
      let top: MatchPlayer | undefined;
      let tie = false;
      for (const [, p] of this.players) {
        if (!top || p.score > top.score) {
          top = p;
          tie = false;
        } else if (p.score === top.score) tie = true;
      }
      this.winnerPlayer = top && !tie ? top.id : -1;
    }
    this.setPhase('ended', 0);
    this.events.push({ kind: 'end', winnerTeam: this.winnerTeam, winnerPlayer: this.winnerPlayer });
  }
}
