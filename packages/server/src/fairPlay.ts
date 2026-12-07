/**
 * Fair play on the game server (Sprint 8). The server is authoritative for movement and hits, so
 * speed and teleport cheats can't work; what's left is people. This module holds the pieces that
 * need state: chat limits, kick votes and the server's short bans. Reports go to the services with
 * a replay (gameServer.ts); moderators act on them there.
 */
import { CHAT_MAX } from '@spectrum/core';

// ---------------------------------------------------------------- chat

/** Control characters and bidi overrides out, whitespace collapsed, length capped. */
export function cleanChat(raw: string): string {
  return (
    raw
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u001f\u007f-\u009f‎‏‪-‮⁦-⁩]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, CHAT_MAX)
  );
}

/**
 * Per-player chat limit: a burst of 4, then one message every 1.5 s; the same text three times
 * in 20 s is dropped. Returns the reason when a message is refused.
 */
export class ChatGate {
  private tokens = 4;
  private at = 0;
  private recent: { text: string; at: number }[] = [];

  allow(text: string, nowMs: number): string | null {
    this.tokens = Math.min(4, this.tokens + (nowMs - this.at) / 1500);
    this.at = nowMs;
    if (this.tokens < 1) return 'slow down';
    this.recent = this.recent.filter((r) => nowMs - r.at < 20_000);
    const lower = text.toLowerCase();
    if (this.recent.filter((r) => r.text === lower).length >= 2) return 'no repeats';
    this.tokens -= 1;
    this.recent.push({ text: lower, at: nowMs });
    return null;
  }
}

// ---------------------------------------------------------------- kick votes

export interface KickVote {
  team: 0 | 1;
  target: number;
  by: number;
  yes: Set<number>;
  no: Set<number>;
  endsAt: number;
}

export const KICK_VOTE_MS = 45_000;
/** A vote needs this many people on the team (fewer: report instead). */
export const KICK_MIN_TEAM = 3;
/** Played at least this long before starting a vote (no join-and-kick). */
export const KICK_MIN_PLAYED_MS = 60_000;
/** How long a vote-kicked player is kept off this server. */
export const KICK_BAN_MS = 15 * 60_000;
/** After a failed vote, the starter waits this long before another. */
export const KICK_COOLDOWN_MS = 120_000;

/** Yes votes needed: more than half the team's people, the target not counted. */
export function kickVotesNeeded(teamHumans: number): number {
  return Math.floor((teamHumans - 1) / 2) + 1;
}

export class KickVotes {
  /** One open vote per team. */
  readonly open = new Map<0 | 1, KickVote>();
  private cooldown = new Map<number, number>();

  start(
    team: 0 | 1,
    by: number,
    target: number,
    teamHumans: number,
    playedMs: number,
    nowMs: number,
  ): KickVote | string {
    if (this.open.has(team)) return 'a vote is already open';
    if (by === target) return 'you cannot vote yourself out';
    if (teamHumans < KICK_MIN_TEAM)
      return `needs ${KICK_MIN_TEAM} people on the team: report instead`;
    if (playedMs < KICK_MIN_PLAYED_MS) return 'play a minute before starting a vote';
    if ((this.cooldown.get(by) ?? 0) > nowMs) return 'wait before starting another vote';
    const v: KickVote = {
      team,
      target,
      by,
      yes: new Set([by]),
      no: new Set(),
      endsAt: nowMs + KICK_VOTE_MS,
    };
    this.open.set(team, v);
    return v;
  }

  cast(team: 0 | 1, voter: number, yes: boolean): KickVote | null {
    const v = this.open.get(team);
    if (!v || voter === v.target) return null;
    (yes ? v.yes : v.no).add(voter);
    (yes ? v.no : v.yes).delete(voter);
    return v;
  }

  /** Resolve a vote: 'pass', 'fail' or null while it runs. */
  check(team: 0 | 1, teamHumans: number, nowMs: number): 'pass' | 'fail' | null {
    const v = this.open.get(team);
    if (!v) return null;
    const needed = kickVotesNeeded(teamHumans);
    if (v.yes.size >= needed) {
      this.open.delete(team);
      return 'pass';
    }
    const couldStill = teamHumans - 1 - v.no.size;
    if (nowMs >= v.endsAt || couldStill < needed) {
      this.open.delete(team);
      this.cooldown.set(v.by, nowMs + KICK_COOLDOWN_MS);
      return 'fail';
    }
    return null;
  }

  /** Someone left: drop their votes; a vote on them ends. */
  left(id: number): void {
    for (const [team, v] of this.open) {
      if (v.target === id) this.open.delete(team);
      v.yes.delete(id);
      v.no.delete(id);
    }
  }
}

// ---------------------------------------------------------------- short server bans

/** Vote-kicked players stay off this server for a while, by account and by address. */
export class TempBans {
  private until = new Map<string, number>();

  add(keys: string[], ms: number, nowMs: number): void {
    for (const k of keys) if (k) this.until.set(k, nowMs + ms);
  }

  /** Seconds left on a ban for any of these keys, or 0. */
  left(keys: string[], nowMs: number): number {
    let worst = 0;
    for (const k of keys) {
      const u = this.until.get(k);
      if (u === undefined) continue;
      if (u <= nowMs) this.until.delete(k);
      else worst = Math.max(worst, u - nowMs);
    }
    return Math.ceil(worst / 1000);
  }
}

// ---------------------------------------------------------------- reports

/** Per reporter: one report per target per match, five per match. */
export class ReportLimits {
  private made = new Map<number, Set<number>>();

  allow(reporter: number, target: number): string | null {
    const s = this.made.get(reporter) ?? new Set<number>();
    if (s.has(target)) return 'already reported this match';
    if (s.size >= 5) return 'report limit for this match';
    s.add(target);
    this.made.set(reporter, s);
    return null;
  }

  newMatch(): void {
    this.made.clear();
  }
}

// ---------------------------------------------------------------- flags (server-side cheat checks)

/**
 * Input surplus: the server steps each player at most once per tick (a token bucket in
 * core/net/authority.ts), so a speed hack that sends inputs faster than real time only fills
 * the queue, which drops the extra frames. Dropping is the block; this check is the detection.
 * More than INPUT_SURPLUS_FLAG dropped frames in one second (twice the tick rate, which a
 * frozen tab catching up does not reach) flags the player once a minute at most.
 */
export const INPUT_SURPLUS_FLAG = 60;
export const FLAG_COOLDOWN_MS = 60_000;

export class InputWatch {
  private last = new Map<number, { overflow: number; flaggedAt: number }>();

  /** Called once a second per player with their dropped-frame count; true raises a flag. */
  check(id: number, overflow: number, nowMs: number): boolean {
    const w = this.last.get(id) ?? { overflow, flaggedAt: -Infinity };
    const surplus = overflow - w.overflow;
    w.overflow = overflow;
    this.last.set(id, w);
    if (surplus < INPUT_SURPLUS_FLAG || nowMs - w.flaggedAt < FLAG_COOLDOWN_MS) return false;
    w.flaggedAt = nowMs;
    return true;
  }

  forget(id: number): void {
    this.last.delete(id);
  }
}
