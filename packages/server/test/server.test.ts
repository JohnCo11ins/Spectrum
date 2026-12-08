import { afterEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { BotClient } from '@spectrum/testkit';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  Btn,
  DEPLOYABLE_NAMES,
  JUMP_PAD_LAUNCH,
  WEAPONS,
  damageTaken,
  defaultLoadout,
  weaponId,
  FLAG_SELF_SPLASH_PREDICTION,
  Flags,
  Maps,
  PROTOCOL_VERSION,
  armorDef,
  armorMovement,
  PLAYER_PACKED_LENGTH,
  SnapshotDecoder,
  loadMap,
  packPlayer,
  quantizePitch,
  quantizeYaw,
  replayRecording,
  withSlot,
  worldFromMap,
} from '@spectrum/core';
import { GameServer } from '../src/index.js';

let server: GameServer | null = null;
const bots: BotClient[] = [];

async function startServer(net = {}) {
  // Without base structures: turrets near the test spawns would knock players around.
  server = new GameServer({ port: 0, host: '127.0.0.1', net, noStructures: true });
  const port = await server.start();
  return { port, url: `ws://127.0.0.1:${port}` };
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

afterEach(async () => {
  for (const b of bots.splice(0)) b.close();
  await server?.stop();
  server = null;
});

describe('GameServer', () => {
  it('welcomes two clients with matching terrain and lets them see each other', async () => {
    const { url } = await startServer();
    const a = new BotClient({ url, name: 'Alpha' });
    const b = new BotClient({ url, name: 'Bravo' });
    bots.push(a, b);
    await Promise.all([a.connect(), b.connect()]);
    await wait(400);
    for (const bot of [a, b]) {
      expect(bot.stats.checksumOk).toBe(true);
      expect(bot.stats.snapshots).toBeGreaterThan(5);
      expect([...bot.roster.values()].map((p) => p.name).sort()).toEqual(['Alpha', 'Bravo']);
      // Snapshots carry the other player; our own state comes separately, exact.
      expect(bot.lastSnapshot!.players).toHaveLength(1);
      expect(bot.lastSnapshot!.self!.s).toHaveLength(PLAYER_PACKED_LENGTH);
    }
    expect(server!.stats().players).toBe(2);
  });

  it('puts players on alternating teams at their own spawns', async () => {
    const { url } = await startServer();
    const a = new BotClient({ url, name: 'A' });
    const b = new BotClient({ url, name: 'B' });
    bots.push(a, b);
    const [wa, wb] = await Promise.all([a.connect(), b.connect()]);
    expect(Math.sign(wa.spawn[2])).not.toBe(Math.sign(wb.spawn[2]));
  });

  it('rejects a protocol mismatch', async () => {
    const { url } = await startServer();
    const ws = new WebSocket(url);
    const reason = await new Promise<string>((resolve) => {
      ws.on('open', () => ws.send(JSON.stringify({ t: 'hello', protocol: 999, name: 'old' })));
      ws.on('message', (d) => {
        const m = JSON.parse(d.toString());
        if (m.t === 'reject') resolve(m.reason);
      });
    });
    expect(reason).toMatch(/protocol mismatch/);
    ws.close();
  });

  it('kicks malformed and pre-hello messages', async () => {
    const { url } = await startServer();
    const ws = new WebSocket(url);
    const code = await new Promise<number>((resolve) => {
      ws.on('open', () => ws.send('{"t":"pose","seq":1,"pos":[0,0,0],"yaw":0,"pitch":0}'));
      ws.on('close', (c) => resolve(c));
    });
    expect(code).toBe(4000);
    expect(server!.stats().kicked).toBe(1);
  });

  it('kicks a client that floods messages', async () => {
    const { url } = await startServer({ maxMessagesPerSecond: 20 });
    const bot = new BotClient({ url, name: 'Flood' });
    bots.push(bot);
    await bot.connect();
    for (let i = 0; i < 50; i++) bot.sendRaw(JSON.stringify({ t: 'ping', id: i, clientTime: 0 }));
    await wait(200);
    expect(server!.stats().kicked).toBeGreaterThanOrEqual(1);
  });

  it('refuses players beyond maxPlayers', async () => {
    const { url } = await startServer({ maxPlayers: 2 });
    const a = new BotClient({ url, name: 'A' });
    const b = new BotClient({ url, name: 'B' });
    const c = new BotClient({ url, name: 'C' });
    bots.push(a, b, c);
    await a.connect();
    await b.connect();
    await expect(c.connect()).rejects.toThrow(/server full/);
  });

  it('serves health and status endpoints', async () => {
    const { port } = await startServer();
    const health = await (await fetch(`http://127.0.0.1:${port}/healthz`)).json();
    expect(health).toEqual({ ok: true });
    await wait(300);
    const status = await (await fetch(`http://127.0.0.1:${port}/status`)).json();
    expect(status.map).toBe('test_terrain');
    expect(status.tick).toBeGreaterThan(5);
  });

  it('holds the 60 Hz tick', async () => {
    await startServer();
    await wait(2200);
    const s = server!.stats();
    expect(s.achievedTickRate).toBeGreaterThan(55);
    expect(s.achievedTickRate).toBeLessThan(65);
  });
});

describe('keepalive', () => {
  it('snapshot acks alone keep a client connected (background-tab case)', async () => {
    const { url } = await startServer({ clientTimeoutMs: 1000 });
    const ws = new WebSocket(url);
    let snapshots = 0;
    let closed = false;
    const dec = new SnapshotDecoder();
    ws.on('open', () =>
      ws.send(JSON.stringify({ t: 'hello', protocol: PROTOCOL_VERSION, name: 'Tabbed' })),
    );
    ws.on('message', (d, isBinary) => {
      if (!isBinary) return;
      const snap = dec.decode(d as Buffer)!;
      if (++snapshots % 10 === 0) ws.send(JSON.stringify({ t: 'ack', tick: snap.tick }));
    });
    ws.on('close', () => (closed = true));
    await wait(2500);
    expect(closed).toBe(false);
    expect(snapshots).toBeGreaterThan(40);
    expect(server!.stats().kicked).toBe(0);
    ws.close();
  });

  it('a silent client is kicked after the timeout', async () => {
    const { url } = await startServer({ clientTimeoutMs: 1000, loadingTimeoutMs: 1000 });
    const ws = new WebSocket(url);
    ws.on('open', () =>
      ws.send(JSON.stringify({ t: 'hello', protocol: PROTOCOL_VERSION, name: 'Silent' })),
    );
    const code = await new Promise<number>((r) => ws.on('close', (c) => r(c)));
    expect(code).toBe(4000);
  });
});

describe('loading grace', () => {
  it('a client that has sent no input yet (loading the map) gets the longer loading timeout', async () => {
    const { url } = await startServer({ clientTimeoutMs: 600, loadingTimeoutMs: 2500 });
    // Hello, then silence: a page blocked while it builds the map.
    const ws = new WebSocket(url);
    let closedAt = 0;
    const t0 = Date.now();
    ws.on('open', () =>
      ws.send(JSON.stringify({ t: 'hello', protocol: PROTOCOL_VERSION, name: 'Loading' })),
    );
    ws.on('close', () => (closedAt = Date.now()));
    await wait(1500);
    expect(closedAt).toBe(0); // past the 600 ms timeout for players
    await wait(2500);
    expect(closedAt - t0).toBeGreaterThan(2000);
    expect(server!.stats().kicked).toBe(1);
  });
});

describe('authoritative movement', () => {
  it('moves players from their inputs, and loopback prediction matches the server exactly', async () => {
    const { url } = await startServer();
    const a = new BotClient({ url, name: 'Skier', armor: 'Light' });
    bots.push(a);
    const w = await a.connect();
    expect(w.armor).toBe('Light');
    // Count from after start-up: the first snapshot resets prediction (a start-up race on a
    // busy runner can cost one correction that says nothing about determinism).
    await wait(500);
    const corrBefore = a.stats.corrections;
    const idleBefore = server!.player(w.playerId)!.stats.idleStepsAfterInput;
    await wait(2000);
    expect(a.stats.inputsSent).toBeGreaterThan(100);
    expect(a.stats.maxServerSpeed).toBeGreaterThan(5);
    expect(a.stats.predictionChecks).toBeGreaterThan(30);
    // Exact, unless the test process stalled for 200 ms+ (busy CI runner): then the server
    // steps the silent player with an idle input, and each such step costs one correction.
    const idle = server!.player(w.playerId)!.stats.idleStepsAfterInput - idleBefore;
    expect(a.stats.corrections - corrBefore).toBeLessThanOrEqual(idle);
  });

  it('keeps simulating a client that sends no input (no floating players)', async () => {
    const { url } = await startServer();
    const a = new BotClient({ url, name: 'Afk', passive: true });
    bots.push(a);
    const w = await a.connect();
    await wait(1600);
    const me = a.lastSnapshot!.self!;
    expect(me.ack).toBe(-1);
    // Spawns are 1 m up: gravity has put the player on the ground.
    expect(me.s[1]!).toBeLessThan(w.spawn[1]);
  });

  it('rejects a client whose movement table differs', async () => {
    const { url } = await startServer();
    const ws = new WebSocket(url);
    const reason = await new Promise<string>((resolve) => {
      ws.on('open', () =>
        ws.send(
          JSON.stringify({ t: 'hello', protocol: PROTOCOL_VERSION, name: 'x', moveChecksum: 1 }),
        ),
      );
      ws.on('message', (d) => {
        const m = JSON.parse(d.toString());
        if (m.t === 'reject') resolve(m.reason);
      });
    });
    expect(reason).toMatch(/movement data mismatch/);
    ws.close();
  });

  it('kicks malformed binary input', async () => {
    const { url } = await startServer();
    const bot = new BotClient({ url, name: 'Bad', passive: true });
    bots.push(bot);
    await bot.connect();
    bot.sendRaw(new Uint8Array([1, 0, 0, 0]));
    await wait(200);
    expect(server!.stats().kicked).toBe(1);
  });

  it('respawns on request, at most once per cooldown', async () => {
    const { url } = await startServer();
    const bot = new BotClient({ url, name: 'Again' });
    bots.push(bot);
    await bot.connect();
    await wait(300);
    bot.send({ t: 'respawn' });
    bot.send({ t: 'respawn' });
    await wait(300);
    expect(bot.stats.respawns).toBe(1);
  });
});

describe('combat', () => {
  /**
   * A scripted shooter and a passive victim placed 14 m in front of it. The
   * shooter aims at the victim's authoritative position (a test shortcut) and
   * fires the given slot until told to stop.
   */
  async function duel(slot: number, opts: { recordDir?: string } = {}) {
    server = new GameServer({
      port: 0,
      host: '127.0.0.1',
      recordDir: opts.recordDir,
      noStructures: true,
    });
    const port = await server.start();
    const url = `ws://127.0.0.1:${port}`;
    const state = { armed: false, victim: -1 };
    const eye = armorMovement('Medium').eyeHeight;
    const shooter = new BotClient({
      url,
      name: 'Shooter',
      script: (seq, bot) => {
        const v = server!.player(state.victim);
        const me = bot.sim?.move;
        const f = { seq, moveX: 0, moveY: 0, buttons: withSlot(0, slot), yaw: 0, pitch: 0 };
        if (!v || !me) return f;
        const dx = v.state.px - me.px;
        const dy = v.state.py + 1 - (me.py + eye);
        const dz = v.state.pz - me.pz;
        f.yaw = quantizeYaw(Math.atan2(-dx, -dz));
        f.pitch = quantizePitch(Math.atan2(dy, Math.hypot(dx, dz)));
        if (state.armed && v.sim.combat.alive) f.buttons |= Btn.Fire;
        return f;
      },
    });
    const victim = new BotClient({ url, name: 'Victim', armor: 'Light', passive: true });
    bots.push(shooter, victim);
    await shooter.connect();
    const wv = await victim.connect();
    state.victim = wv.playerId;
    await wait(600);
    const me = server.player(shooter.playerId)!.state;
    server.teleport(wv.playerId, me.px, me.py + 0.3, me.pz - 14);
    await wait(400);
    state.armed = true;
    return { shooter, victim, state };
  }

  it('a direct disc hit damages and knocks back; two kill a Light, who respawns after the timer', async () => {
    const { shooter, victim, state } = await duel(0);
    const until = Date.now() + 6000;
    while (Date.now() < until && !victim.events.some((e) => e.k === 'kill')) await wait(50);
    state.armed = false;
    const hits = victim.events.filter((e) => e.k === 'hit' && e.v === victim.playerId);
    expect(hits.length).toBeGreaterThanOrEqual(2);
    expect(hits[0]).toMatchObject({ a: shooter.playerId, w: 0, dmg: 57.5, direct: true });
    expect(victim.events.find((e) => e.k === 'kill')).toMatchObject({
      a: shooter.playerId,
      v: victim.playerId,
    });
    expect(shooter.stats.kills).toBe(1);
    expect(server!.player(victim.playerId)!.sim.combat.alive).toBe(false);
    // Dead players respawn after DT_Armor.respawnTicks (3 s).
    await wait(3400);
    const v = server!.player(victim.playerId)!;
    expect(v.sim.combat.alive).toBe(true);
    expect(v.sim.combat.health).toBe(armorDef('Light').health);
    expect(victim.events.some((e) => e.k === 'spawn' && e.id === victim.playerId)).toBe(true);
    expect(victim.stats.respawns).toBe(1);
  }, 15000);

  it('the hitscan chaingun hits through lag compensation and kills', async () => {
    const { shooter, victim, state } = await duel(1);
    const until = Date.now() + 6000;
    while (Date.now() < until && !victim.events.some((e) => e.k === 'kill')) await wait(50);
    state.armed = false;
    expect(shooter.events.some((e) => e.k === 'trace' && e.a === shooter.playerId)).toBe(true);
    const hits = victim.events.filter((e) => e.k === 'hit' && e.w === 1);
    expect(hits.length).toBeGreaterThanOrEqual(Math.ceil(75 / 7));
    expect(shooter.stats.hitscanHits).toBe(hits.length);
    expect(shooter.stats.kills).toBe(1);
  }, 15000);

  it('records inputs and server changes so a death replays exactly', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'spectrum-rec-'));
    const { victim, state } = await duel(0, { recordDir: dir });
    const until = Date.now() + 6000;
    while (Date.now() < until && !victim.events.some((e) => e.k === 'kill')) await wait(50);
    state.armed = false;
    await wait(3400); // respawn closes the life's recording
    const rec = server!.recordings.find((r) => r.owner === victim.playerId);
    expect(rec).toBeDefined();
    expect(rec!.changes.length).toBeGreaterThanOrEqual(2);
    expect(rec!.changes.some((c) => Math.hypot(c.dvx, c.dvy, c.dvz) > 1)).toBe(true);
    const world = worldFromMap(loadMap(Maps.test_terrain!));
    expect(packPlayer(replayRecording(rec!, world), true)).toEqual(rec!.end);
    expect(readdirSync(dir).some((f) => f.startsWith(`player${victim.playerId}-`))).toBe(true);
    rmSync(dir, { recursive: true, force: true });
  }, 15000);
});

describe('self-splash in the player sim', () => {
  /** A Medium pilot standing still, firing discs at their own feet every half second. */
  async function discJumper(selfSplash: boolean) {
    const flags = new Flags();
    flags.set(FLAG_SELF_SPLASH_PREDICTION.name, selfSplash);
    server = new GameServer({ port: 0, host: '127.0.0.1', noStructures: true, flags });
    const url = `ws://127.0.0.1:${await server.start()}`;
    const bot = new BotClient({
      url,
      name: 'Jumper',
      armor: 'Medium',
      script: (seq) => ({
        seq,
        moveX: 0,
        moveY: 0,
        yaw: quantizeYaw(0),
        pitch: quantizePitch(-1.5),
        // Not on the first inputs: the first snapshot resets prediction (start-up race).
        buttons: seq > 20 && seq % 30 < 2 ? withSlot(Btn.Fire, 0) : 0,
      }),
    });
    bots.push(bot);
    const w = await bot.connect();
    await wait(3000);
    const selfHits = bot.events.filter(
      (e) => e.k === 'hit' && e.a === w.playerId && e.v === w.playerId,
    );
    const idle = server!.player(w.playerId)!.stats.idleStepsAfterInput;
    return { bot, w, selfHits: selfHits.length, idle };
  }

  it('predicts disc jumps exactly: the shooter is pushed and hurt with no correction', async () => {
    const { bot, w, selfHits, idle } = await discJumper(true);
    expect(w.selfSplash).toBe(true);
    expect(selfHits).toBeGreaterThanOrEqual(2);
    expect(bot.stats.predictionChecks).toBeGreaterThan(30);
    expect(bot.stats.corrections).toBeLessThanOrEqual(idle);
  });

  it('with the flag off the server pushes at server time and the shooter corrects', async () => {
    const { bot, w, selfHits } = await discJumper(false);
    expect(w.selfSplash).toBe(false);
    expect(selfHits).toBeGreaterThanOrEqual(2);
    expect(bot.stats.corrections).toBeGreaterThanOrEqual(2);
  });
});

describe('Sprint 6 content over the network', () => {
  it('a deployed jump pad launches its owner, and prediction agrees with the server', async () => {
    const { url } = await startServer();
    const state = { walk: false };
    const bot = new BotClient({
      url,
      name: 'Padder',
      loadout: {
        ...defaultLoadout('Medium'),
        deployable: DEPLOYABLE_NAMES.indexOf('JumpPad'),
      },
      script: (seq) => ({
        seq,
        moveX: 0,
        moveY: state.walk ? 127 : 0,
        yaw: quantizeYaw(0),
        pitch: 0,
        buttons: 0,
      }),
    });
    bots.push(bot);
    const w = await bot.connect();
    await wait(800);
    bot.send({ t: 'deploy' });
    await wait(400);
    expect(bot.results.at(-1)).toMatchObject({ action: 'deploy', ok: true });
    const corrections = bot.stats.corrections;
    state.walk = true;
    let peakVy = 0;
    const until = Date.now() + 3000;
    while (Date.now() < until) {
      peakVy = Math.max(peakVy, server!.player(w.playerId)!.state.vy);
      await wait(16);
    }
    // The pad set vy to the launch speed (gravity takes a little before we sample it).
    expect(peakVy).toBeGreaterThan(JUMP_PAD_LAUNCH * 0.8);
    // The client saw the pad in the snapshot and launched itself the same way.
    expect(bot.stats.corrections - corrections).toBeLessThanOrEqual(1);
  }, 10000);
});

describe('Sprint 6 weapons on the server', () => {
  it('a Longshot shot at half charge deals about half damage', async () => {
    server = new GameServer({ port: 0, host: '127.0.0.1', noStructures: true });
    const url = `ws://127.0.0.1:${await server.start()}`;
    const longshot = weaponId('Longshot');
    const state = { armed: false, victim: -1 };
    const eye = armorMovement('Light').eyeHeight;
    const shooter = new BotClient({
      url,
      name: 'Sniper',
      loadout: { ...defaultLoadout('Light'), weapons: [longshot] },
      script: (seq, bot) => {
        const v = server!.player(state.victim);
        const me = bot.sim?.move;
        const f = { seq, moveX: 0, moveY: 0, buttons: withSlot(0, 0), yaw: 0, pitch: 0 };
        if (!v || !me) return f;
        const dx = v.state.px - me.px;
        const dy = v.state.py + 1 - (me.py + eye);
        const dz = v.state.pz - me.pz;
        f.yaw = quantizeYaw(Math.atan2(-dx, -dz));
        f.pitch = quantizePitch(Math.atan2(dy, Math.hypot(dx, dz)));
        if (state.armed) f.buttons |= Btn.Fire;
        return f;
      },
    });
    const victim = new BotClient({ url, name: 'Target', armor: 'Heavy', passive: true });
    bots.push(shooter, victim);
    await shooter.connect();
    const wv = await victim.connect();
    state.victim = wv.playerId;
    await wait(600);
    const me = server.player(shooter.playerId)!.state;
    server.teleport(wv.playerId, me.px, me.py + 0.3, me.pz - 14);
    await wait(400);
    // Half the shot's energy cost left: the shot drains it all and scales its damage.
    me.energy = WEAPONS[longshot]!.energyCost / 2;
    state.armed = true;
    const until = Date.now() + 3000;
    while (Date.now() < until && !victim.events.some((e) => e.k === 'hit' && e.w === longshot))
      await wait(20);
    state.armed = false;
    const hit = victim.events.find((e) => e.k === 'hit' && e.w === longshot);
    expect(hit).toBeDefined();
    const full = WEAPONS[longshot]!.damage * damageTaken('Heavy', WEAPONS[longshot]!.damageType);
    const dmg = (hit as { dmg: number }).dmg;
    expect(dmg).toBeGreaterThan(full * 0.4);
    expect(dmg).toBeLessThan(full * 0.6);
  }, 10000);
});

describe('weapon kill switches', () => {
  it('a disabled weapon is refused in loadouts and listed in the welcome', async () => {
    const flags = new Flags();
    flags.set('combat.Weapon.Seeker.Enabled', false);
    server = new GameServer({ port: 0, host: '127.0.0.1', noStructures: true, flags });
    const url = `ws://127.0.0.1:${await server.start()}`;
    const seeker = weaponId('Seeker');
    const bot = new BotClient({
      url,
      name: 'Picky',
      passive: true,
      loadout: { ...defaultLoadout('Medium'), weapons: [weaponId('Ringer'), seeker] },
    });
    bots.push(bot);
    const w = await bot.connect();
    expect(w.disabledWeapons).toEqual([seeker]);
    // Asked for at join: the server falls back to the class default.
    expect(w.loadout.weapons).not.toContain(seeker);
    bot.send({
      t: 'loadout',
      loadout: { ...defaultLoadout('Medium'), weapons: [seeker] },
      station: false,
    });
    await wait(300);
    expect(bot.results.at(-1)).toMatchObject({ action: 'loadout', ok: false });
    expect(bot.results.at(-1)!.reason).toContain('Seeker');
  });
});
