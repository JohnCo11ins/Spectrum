import { afterEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { BotClient } from '@spectrum/testkit';
import { PROTOCOL_VERSION } from '@spectrum/core';
import { GameServer } from '../src/index.js';

let server: GameServer | null = null;
const bots: BotClient[] = [];

async function startServer(net = {}) {
  server = new GameServer({ port: 0, host: '127.0.0.1', net });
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
      expect(bot.lastSnapshot!.players.map((p) => p.name).sort()).toEqual(['Alpha', 'Bravo']);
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
    ws.on('open', () =>
      ws.send(JSON.stringify({ t: 'hello', protocol: PROTOCOL_VERSION, name: 'Tabbed' })),
    );
    ws.on('message', (d) => {
      const m = JSON.parse(d.toString());
      if (m.t === 'snapshot' && ++snapshots % 10 === 0)
        ws.send(JSON.stringify({ t: 'ack', tick: m.tick }));
    });
    ws.on('close', () => (closed = true));
    await wait(2500);
    expect(closed).toBe(false);
    expect(server!.stats().kicked).toBe(0);
    ws.close();
  });

  it('a silent client is kicked after the timeout', async () => {
    const { url } = await startServer({ clientTimeoutMs: 1000 });
    const ws = new WebSocket(url);
    ws.on('open', () =>
      ws.send(JSON.stringify({ t: 'hello', protocol: PROTOCOL_VERSION, name: 'Silent' })),
    );
    const code = await new Promise<number>((r) => ws.on('close', (c) => r(c)));
    expect(code).toBe(4000);
  });
});

describe('authoritative movement', () => {
  it('moves players from their inputs, and loopback prediction matches the server exactly', async () => {
    const { url } = await startServer();
    const a = new BotClient({ url, name: 'Skier', armor: 'Light' });
    bots.push(a);
    const w = await a.connect();
    expect(w.armor).toBe('Light');
    await wait(2500);
    expect(a.stats.inputsSent).toBeGreaterThan(100);
    expect(a.stats.maxServerSpeed).toBeGreaterThan(5);
    expect(a.stats.predictionChecks).toBeGreaterThan(30);
    expect(a.stats.corrections).toBe(0);
  });

  it('keeps simulating a client that sends no input (no floating players)', async () => {
    const { url } = await startServer();
    const a = new BotClient({ url, name: 'Afk', passive: true });
    bots.push(a);
    const w = await a.connect();
    await wait(1600);
    const me = a.lastSnapshot!.players.find((p) => p.id === w.playerId)!;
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

  it('kicks malformed input frames', async () => {
    const { url } = await startServer();
    const bot = new BotClient({ url, name: 'Bad', passive: true });
    bots.push(bot);
    await bot.connect();
    bot.sendRaw(JSON.stringify({ t: 'input', f: 'not base64!' }));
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
