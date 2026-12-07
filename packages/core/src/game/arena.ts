import arenaTable from '../data/DT_Arena.json';
import loadoutTable from '../data/DT_ArenaLoadouts.json';
import { getRow, validateTable, type DataTable } from '../data/tables.js';
import { DEPLOYABLE_NAMES, PACK_NAMES, validateLoadout, type Loadout } from '../combat/armor.js';
import { weaponId } from '../combat/weapons.js';
import type { ArmorClass } from '../movement/params.js';
import type { MoveWorld } from '../movement/world.js';
import type { LoadedMap, TeamId } from '../terrain/map.js';
import { CtfGame, MatchPhase, type CtfEvent, type GamePlayer } from './ctf.js';
import type { CtfRules } from './rules.js';

/** One row of DT_Arena. */
export interface ArenaRules {
  roundsToWin: number;
  roundSeconds: number;
  freezeSeconds: number;
  postRoundSeconds: number;
  warmupSeconds: number;
  minPlayersToStart: number;
  endSeconds: number;
  killScore: number;
  roundWinScore: number;
  survivorScore: number;
  botFill: number;
}

export const ArenaTable = validateTable(arenaTable as DataTable<ArenaRules>, {
  roundsToWin: [1, 15],
  roundSeconds: [15, 900],
  freezeSeconds: [0, 30],
  postRoundSeconds: [1, 30],
  warmupSeconds: [0, 300],
  minPlayersToStart: [1, 16],
  endSeconds: [3, 120],
  killScore: [0, 1000],
  roundWinScore: [0, 1000],
  survivorScore: [0, 1000],
  botFill: [0, 16],
});

export function arenaRules(row = 'Default'): ArenaRules {
  return getRow(ArenaTable, row);
}

interface LoadoutRow {
  armor: string;
  weapons: string[];
  grenade: string;
  pack: string;
}

/** The round loadout rotation (DT_ArenaLoadouts), checked like a client's loadout at load. */
export const ARENA_LOADOUT_NAMES = Object.keys(loadoutTable.rows);
export const ARENA_LOADOUTS: readonly Loadout[] = Object.entries(
  loadoutTable.rows as Record<string, LoadoutRow>,
).map(([name, r]) => {
  const l: Loadout = {
    armor: r.armor as ArmorClass,
    weapons: r.weapons.map(weaponId),
    grenade: weaponId(r.grenade),
    pack: PACK_NAMES.indexOf(r.pack),
    deployable: DEPLOYABLE_NAMES.indexOf('None'),
  };
  const why = validateLoadout(l);
  if (why) throw new Error(`DT_ArenaLoadouts.${name}: ${why}`);
  return l;
});

export const enum RoundState {
  Freeze,
  Live,
  Post,
}

/**
 * Arena: two small teams (4v4 to 8v8) play rounds of elimination. Nobody respawns inside a
 * round; everyone plays the round's fixed loadout; the first team to `roundsToWin` rounds
 * wins. Built on the CTF match (warmup, end screen, vote, scores), with round wins standing
 * in for captures so the protocol and HUD carry them unchanged. Maps have no flags to step.
 */
export class ArenaGame extends CtfGame {
  readonly arena: ArenaRules;
  round = 0;
  roundState = RoundState.Freeze;
  /** Ticks left in the round state. */
  roundTicks = 0;
  /** Teams that had players when the round went live (elimination needs both). */
  private contested = false;

  constructor(
    map: LoadedMap,
    world: MoveWorld,
    tickRate: number,
    mapPool: readonly string[] = [map.def.id],
    rules: Partial<ArenaRules> = {},
    ctf: Partial<CtfRules> = {},
  ) {
    const a = { ...arenaRules(), ...rules };
    super(map, world, tickRate, mapPool, {
      warmupSeconds: a.warmupSeconds,
      minPlayersToStart: a.minPlayersToStart,
      endSeconds: a.endSeconds,
      captureLimit: a.roundsToWin,
      killScore: a.killScore,
      botFill: a.botFill,
      ...ctf,
    });
    this.arena = a;
  }

  /** The DT_ArenaLoadouts row this round plays. */
  loadoutIndex(round = this.round): number {
    return (Math.max(1, round) - 1) % ARENA_LOADOUTS.length;
  }

  override forcedLoadout(): Loadout | null {
    return ARENA_LOADOUTS[this.loadoutIndex()]!;
  }

  override damageOn(): boolean {
    return this.phase !== MatchPhase.Playing || this.roundState === RoundState.Live;
  }

  override canRespawn(): boolean {
    return this.phase !== MatchPhase.Playing;
  }

  override step(players: readonly GamePlayer[]): CtfEvent[] {
    const out: CtfEvent[] = [];
    this.stepClock(players, out);
    return out;
  }

  override startMatch(out: CtfEvent[] = []): CtfEvent[] {
    super.startMatch(out);
    this.round = 0;
    this.beginRound(out);
    return out;
  }

  protected override stepClock(players: readonly GamePlayer[], out: CtfEvent[]): void {
    if (this.phase !== MatchPhase.Playing) {
      super.stepClock(players, out);
      return;
    }
    this.roundTicks--;
    switch (this.roundState) {
      case RoundState.Freeze:
        if (this.roundTicks <= 0) {
          this.roundState = RoundState.Live;
          this.roundTicks = this.secs(this.arena.roundSeconds);
          this.contested = [0, 1].every((t) => players.some((p) => p.team === t));
          out.push(this.roundEvent('live', -1));
        }
        break;
      case RoundState.Live: {
        const alive: [number, number] = [0, 0];
        for (const p of players) if (p.alive) alive[p.team]++;
        if (this.contested && (alive[0] === 0 || alive[1] === 0))
          this.endRound(alive[0] > 0 ? 0 : alive[1] > 0 ? 1 : -1, players, out);
        else if (this.roundTicks <= 0)
          // Time: the team with more players standing takes it.
          this.endRound(alive[0] === alive[1] ? -1 : alive[0] > alive[1] ? 0 : 1, players, out);
        break;
      }
      case RoundState.Post:
        if (this.roundTicks <= 0) {
          const maxRounds = this.arena.roundsToWin * 2 - 1;
          if (this.captures.some((c) => c >= this.arena.roundsToWin) || this.round >= maxRounds)
            this.endMatch(out);
          else this.beginRound(out);
        }
        break;
    }
    this.phaseTicks = Math.max(1, this.roundTicks);
  }

  private beginRound(out: CtfEvent[]): void {
    this.round++;
    this.roundState = RoundState.Freeze;
    this.roundTicks = Math.max(1, this.secs(this.arena.freezeSeconds));
    this.phaseTicks = this.roundTicks;
    out.push(this.roundEvent('freeze', -1));
  }

  private endRound(winner: TeamId | -1, players: readonly GamePlayer[], out: CtfEvent[]): void {
    if (winner >= 0) {
      this.captures[winner as TeamId]++;
      for (const p of players) {
        if (p.team !== winner) continue;
        const s = this.credit(p.id);
        s.captures++;
        s.score += this.arena.roundWinScore + (p.alive ? this.arena.survivorScore : 0);
      }
    }
    this.roundState = RoundState.Post;
    this.roundTicks = this.secs(this.arena.postRoundSeconds);
    out.push(this.roundEvent('end', winner));
  }

  private roundEvent(state: 'freeze' | 'live' | 'end', winner: TeamId | -1): CtfEvent {
    return { k: 'round', round: this.round, state, winner, loadout: this.loadoutIndex() };
  }
}

/** Whether a map plays Arena rules. */
export const isArenaMap = (map: { def: { modes?: readonly string[] } }): boolean =>
  map.def.modes?.includes('arena') ?? false;
