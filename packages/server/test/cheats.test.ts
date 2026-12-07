/**
 * A test cheat client (Sprint 8 exit criterion: "a test cheat client is detected or blocked").
 * The server runs the only simulation that counts, so most cheats have nothing to change; this
 * covers what a modified browser client can still try.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { BotClient } from '@spectrum/testkit';
import { encodeInput, type InputFrame } from '@spectrum/core';
import { GameServer } from '../src/index.js';
import { INPUT_SURPLUS_FLAG, InputWatch } from '../src/fairPlay.js';

let server: GameServer | null = null;
const bots: BotClient[] = [];
afterEach(async () => {
  for (const b of bots.splice(0)) b.close();
  await server?.stop();
  server = null;
});
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface Peek {
  clients: Map<
    number,
    {
      loadout: { armor: string; weapons: number[] };
      move: { state: { px: number; pz: number }; stats: { applied: number; overflow: number } };
    }
  >;
  currentTick: number;
}

async function start() {
  server = new GameServer({
    port: 0,
    host: '127.0.0.1',
    mapId: 'test_terrain',
    noStructures: true,
    ctf: { warmupSeconds: 0, minPlayersToStart: 1 },
  });
  const port = await server.start();
  return `ws://127.0.0.1:${port}`;
}

describe('cheat client', () => {
  it('a speed hack (inputs faster than real time) is blocked and flagged', async () => {
    const url = await start();
    const cheat = new BotClient({ url, name: 'Speedy', passive: true });
    bots.push(cheat);
    await cheat.connect();
    const peek = server as unknown as Peek;
    const me = peek.clients.get(cheat.playerId)!;
    const applied0 = me.move.stats.applied;
    const t0 = performance.now();
    // Three new frames every 16 ms: running the game at three times real speed.
    let seq = 1000;
    const frame = (): InputFrame => ({
      seq: ++seq & 0xffff,
      moveX: 0,
      moveY: 127,
      buttons: 0,
      yaw: 0,
      pitch: 0,
    });
    const timer = setInterval(() => {
      cheat.sendRaw(
        encodeInput({
          clientTime: performance.now(),
          lastSnapshotTick: 0,
          viewTick: 0,
          frames: [frame(), frame(), frame()],
        }),
      );
    }, 16);
    await wait(2500);
    clearInterval(timer);
    const seconds = (performance.now() - t0) / 1000;
    // Blocked: the server stepped the player at real-time speed (plus the burst allowance),
    // not three times as fast.
    const steps = me.move.stats.applied - applied0;
    expect(steps).toBeLessThan(seconds * 60 + 15);
    expect(me.move.stats.overflow).toBeGreaterThan(seconds * 60);
    // Detected: a fair-play flag with the player's name (and a replay when recording is on).
    expect(server!.fairPlayFlags.map((f) => [f.name, f.check])).toContainEqual([
      'Speedy',
      'input surplus',
    ]);
  });

  it('a forged loadout and edited weapon tables change nothing on the server', async () => {
    const url = await start();
    const cheat = new BotClient({ url, name: 'Forger', passive: true });
    bots.push(cheat);
    await cheat.connect();
    // Ask for a Light armor carrying every heavy weapon (not allowed by the loadout table).
    cheat.send({
      t: 'loadout',
      loadout: { armor: 'Light', weapons: [5, 6, 7, 8], pack: 0, grenade: 0, deployable: 0 },
      station: true,
    } as never);
    await new Promise<void>((resolve) => {
      const t = setInterval(() => {
        if (cheat.results.some((r) => r.action === 'loadout')) {
          clearInterval(t);
          resolve();
        }
      }, 20);
    });
    expect(cheat.results.find((r) => r.action === 'loadout')!.ok).toBe(false);
    const me = (server as unknown as Peek).clients.get(cheat.playerId)!;
    expect(me.loadout.weapons).not.toEqual([5, 6, 7, 8]);
    // Edited weapon tables: refused at the door, with the reason.
    const { WebSocket } = await import('ws');
    const raw = new WebSocket(url);
    const reason = await new Promise<string>((resolve) => {
      raw.on('open', () =>
        raw.send(
          JSON.stringify({ t: 'hello', protocol: 8, name: 'Edited', weaponsChecksum: 12345 }),
        ),
      );
      raw.on('message', (d) => {
        const m = JSON.parse(String(d)) as { t: string; reason?: string };
        if (m.t === 'reject') resolve(m.reason ?? '');
      });
      raw.on('close', () => resolve('closed'));
    });
    raw.close();
    expect(reason).toMatch(/weapon data mismatch/);
  });

  it('the input watch ignores catching up after a short freeze', () => {
    const w = new InputWatch();
    expect(w.check(1, 0, 0)).toBe(false);
    expect(w.check(1, 30, 1000)).toBe(false); // half a second of frames dropped once
    expect(w.check(1, 30 + INPUT_SURPLUS_FLAG, 2000)).toBe(true);
    expect(w.check(1, 30 + 2 * INPUT_SURPLUS_FLAG, 3000)).toBe(false); // once a minute
    expect(w.check(1, 30 + 3 * INPUT_SURPLUS_FLAG, 63_000)).toBe(true);
  });
});
