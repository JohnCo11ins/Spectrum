import { afterEach, describe, expect, it } from 'vitest';
import { ARENA_LOADOUTS, ARENA_MAPS, type GameEvent, type Loadout } from '@spectrum/core';
import { GameServer } from '../src/index.js';

let server: GameServer | null = null;
afterEach(async () => {
  await server?.stop();
  server = null;
});

const TICKS_PER_SEC = 60;

interface ClientView {
  team: number;
  loadout: Loadout;
  move?: { sim: { combat: { alive: boolean } } };
}

describe('Arena on Kiln (in-process bots, simulated time)', () => {
  it('plays rounds of elimination: fixed loadouts, no respawns mid-round, round wins scored', () => {
    const events: GameEvent[] = [];
    server = new GameServer({
      port: 0,
      mapId: 'arena_kiln',
      net: { maxPlayers: 16 },
      bots: 8,
      arena: { warmupSeconds: 1, freezeSeconds: 2, roundSeconds: 45, postRoundSeconds: 2 },
      onEvent: (e) => events.push(e),
    });
    const clients = (server as unknown as { clients: Map<number, ClientView> }).clients;
    expect(server.stats().map).toBe('arena_kiln');

    let respawnedLive = 0;
    let live = false;
    const aliveBefore = new Map<number, boolean>();
    for (let t = 0; t < 4 * 60 * TICKS_PER_SEC; t++) {
      const n = events.length;
      server.simulate(1);
      for (const e of events.slice(n)) {
        if (e.k === 'round') {
          live = e.state === 'live';
          if (e.state === 'freeze') {
            // Everyone is in this round's loadout.
            for (const c of clients.values()) expect(c.loadout).toEqual(ARENA_LOADOUTS[e.loadout]);
          }
        }
      }
      if (live)
        for (const [id, c] of clients) {
          const alive = c.move?.sim.combat.alive ?? false;
          if (alive && aliveBefore.get(id) === false) respawnedLive++;
          aliveBefore.set(id, alive);
        }
      else aliveBefore.clear();
    }
    const rounds = events.filter((e) => e.k === 'round' && e.state === 'end');
    expect(rounds.length).toBeGreaterThanOrEqual(2);
    expect(events.some((e) => e.k === 'kill')).toBe(true);
    expect(respawnedLive).toBe(0);
    // Bots fight to a result: at least one round is won outright, not drawn.
    expect(rounds.filter((e) => e.k === 'round' && e.winner >= 0).length).toBeGreaterThan(0);
    expect(ARENA_MAPS).toContain('arena_kiln');
  }, 120000);

  it('refuses loadout changes during Arena', () => {
    server = new GameServer({ port: 0, mapId: 'arena_glade', bots: 2 });
    const g = (server as unknown as { game: { forcedLoadout(): Loadout | null } }).game;
    expect(g.forcedLoadout()).not.toBeNull();
  });
});
