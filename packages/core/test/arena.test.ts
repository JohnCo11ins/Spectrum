import { describe, expect, it } from 'vitest';
import {
  ARENA_LOADOUTS,
  ARENA_LOADOUT_NAMES,
  ARENA_MAPS,
  ArenaGame,
  Maps,
  MatchPhase,
  RoundState,
  isArenaMap,
  loadMap,
  validateLoadout,
  worldFromMap,
  type CtfEvent,
  type GamePlayer,
} from '../src/index.js';

const TICK = 60;
const map = loadMap(Maps.arena_kiln!);
const world = worldFromMap(map);

const player = (id: number, team: 0 | 1, alive = true): GamePlayer => ({
  id,
  team,
  alive,
  x: 0,
  y: 0,
  z: 0,
  vx: 0,
  vy: 0,
  vz: 0,
  height: 1.85,
});

const rules = {
  warmupSeconds: 1,
  freezeSeconds: 1,
  roundSeconds: 5,
  postRoundSeconds: 1,
  roundsToWin: 2,
  minPlayersToStart: 2,
};

/** Step until an event of kind `round` with this state appears (or give up). */
function until(g: ArenaGame, ps: GamePlayer[], state: string, max = 20 * TICK): CtfEvent[] {
  for (let i = 0; i < max; i++) {
    const ev = g.step(ps);
    if (ev.some((e) => e.k === 'round' && e.state === state)) return ev;
  }
  throw new Error(`no ${state} within ${max} ticks`);
}

describe('Arena', () => {
  it('ships two arena maps, small and free of base structures', () => {
    expect(ARENA_MAPS).toEqual(['arena_kiln', 'arena_glade']);
    for (const id of ARENA_MAPS) {
      const m = loadMap(Maps[id]!);
      expect(isArenaMap(m)).toBe(true);
      expect(m.structures).toHaveLength(0);
      expect(m.def.terrain.size).toBeLessThanOrEqual(1000);
      // 8v8: at least 8 spawns a side, all on flat ground.
      for (const t of [0, 1])
        expect(m.spawns.filter((s) => s.team === t).length).toBeGreaterThanOrEqual(8);
      for (const s of m.spawns)
        expect(m.terrain.slope(s.position[0], s.position[2])).toBeLessThan(0.35);
    }
  });

  it('rotates legal fixed loadouts, one per round', () => {
    expect(ARENA_LOADOUTS.length).toBe(ARENA_LOADOUT_NAMES.length);
    for (const l of ARENA_LOADOUTS) {
      expect(validateLoadout(l)).toBeNull();
      expect(l.deployable).toBe(0); // no deployables in Arena
    }
    const g = new ArenaGame(map, world, TICK, ARENA_MAPS, rules);
    expect(g.loadoutIndex(1)).toBe(0);
    expect(g.loadoutIndex(2)).toBe(1);
    expect(g.loadoutIndex(ARENA_LOADOUTS.length + 1)).toBe(0);
  });

  it('freezes, goes live, ends a round on elimination and scores it', () => {
    const g = new ArenaGame(map, world, TICK, ARENA_MAPS, rules);
    const ps = [player(1, 0), player(2, 0), player(3, 1), player(4, 1)];
    const start = until(g, ps, 'freeze');
    expect(g.phase).toBe(MatchPhase.Playing);
    expect(start.find((e) => e.k === 'round')).toMatchObject({ round: 1, loadout: 0 });
    // Frozen: nobody can be hurt, nobody respawns, the round's loadout is forced.
    expect(g.damageOn()).toBe(false);
    expect(g.canRespawn()).toBe(false);
    expect(g.forcedLoadout()).toEqual(ARENA_LOADOUTS[0]);
    until(g, ps, 'live');
    expect(g.damageOn()).toBe(true);
    // Team 1 is wiped out: team 0 takes the round; its survivors get the bonus.
    ps[2]!.alive = false;
    ps[3]!.alive = false;
    ps[1]!.alive = false;
    const end = g.step(ps);
    expect(end.find((e) => e.k === 'round')).toMatchObject({ state: 'end', winner: 0 });
    expect(g.captures).toEqual([1, 0]);
    expect(g.roundState).toBe(RoundState.Post);
    const a = g.credit(1);
    const b = g.credit(2);
    expect(a.score).toBe(g.arena.roundWinScore + g.arena.survivorScore);
    expect(b.score).toBe(g.arena.roundWinScore);
    // The next round brings everyone back in the next loadout.
    for (const p of ps) p.alive = true;
    const next = until(g, ps, 'freeze');
    expect(next.find((e) => e.k === 'round')).toMatchObject({ round: 2, loadout: 1 });
  });

  it('gives a timed-out round to the team with more players standing, then ends the match', () => {
    const g = new ArenaGame(map, world, TICK, ARENA_MAPS, rules);
    const ps = [player(1, 0), player(2, 0), player(3, 1), player(4, 1)];
    for (let round = 0; round < 2; round++) {
      until(g, ps, 'live');
      ps[3]!.alive = false; // 2 v 1 when time runs out
      const end = until(g, ps, 'end', 6 * TICK);
      expect(end.find((e) => e.k === 'round')).toMatchObject({ winner: 0 });
      ps[3]!.alive = true;
    }
    for (let i = 0; i < 2 * TICK && g.phase === MatchPhase.Playing; i++) g.step(ps);
    expect(g.phase).toBe(MatchPhase.Ended);
    expect(g.winner()).toBe(0);
    expect(g.canRespawn()).toBe(true);
  });

  it('calls a draw when both teams fall together, and stops after the most rounds possible', () => {
    const g = new ArenaGame(map, world, TICK, ARENA_MAPS, rules);
    const ps = [player(1, 0), player(3, 1)];
    for (let round = 1; round <= 3; round++) {
      until(g, ps, 'live');
      ps[0]!.alive = ps[1]!.alive = false;
      const end = g.step(ps);
      expect(end.find((e) => e.k === 'round')).toMatchObject({ round, winner: -1 });
      ps[0]!.alive = ps[1]!.alive = true;
    }
    for (let i = 0; i < 2 * TICK && g.phase === MatchPhase.Playing; i++) g.step(ps);
    expect(g.captures).toEqual([0, 0]);
    expect(g.phase).toBe(MatchPhase.Ended);
    expect(g.winner()).toBe(-1);
  });
});
