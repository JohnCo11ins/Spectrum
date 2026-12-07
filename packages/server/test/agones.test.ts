import { afterEach, describe, expect, it } from 'vitest';
import { createServer, type Server } from 'node:http';
import { BotClient } from '@spectrum/testkit';
import { GameServer } from '../src/index.js';
import { AgonesSdk, publicAddress } from '../src/agones.js';

/** A fake Agones SDK sidecar: records every call. */
async function fakeSidecar() {
  const calls: string[] = [];
  const http: Server = createServer((req, res) => {
    let body = '';
    req.on('data', (d) => (body += d));
    req.on('end', () => {
      calls.push(`${req.method} ${req.url}${body && body !== '{}' ? ` ${body}` : ''}`);
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(
        req.url === '/gameserver'
          ? JSON.stringify({
              object_meta: { name: 'spectrum-eu-west-x7k2p' },
              status: {
                state: 'Scheduled',
                address: '10.0.0.5',
                ports: [{ name: 'default', port: 7301 }],
              },
            })
          : '{}',
      );
    });
  });
  await new Promise<void>((r) => http.listen(0, '127.0.0.1', r));
  const a = http.address();
  return {
    port: typeof a === 'object' && a ? a.port : 0,
    calls,
    close: () => new Promise<void>((r) => http.close(() => r())),
  };
}

const cleanup: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const c of cleanup.splice(0).reverse()) await c();
});

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(cond: () => boolean, ms: number, what: string): Promise<void> {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error(`timed out waiting for: ${what}`);
    await wait(20);
  }
}

describe('Agones lifecycle', () => {
  it('names the server and builds its public address from the sidecar', async () => {
    const side = await fakeSidecar();
    cleanup.push(side.close);
    const sdk = new AgonesSdk({ port: side.port });
    const gs = await sdk.gameServer();
    expect(gs.name).toBe('spectrum-eu-west-x7k2p');
    expect(publicAddress('ws://{address}:{port}', gs, 'eu-west')).toBe('ws://10.0.0.5:7301');
    expect(publicAddress('wss://{region}.play.example.com/gs/{name}', gs, 'eu-west')).toBe(
      'wss://eu-west.play.example.com/gs/spectrum-eu-west-x7k2p',
    );
  });

  it('Ready on start, allocates when someone joins, shuts down after the match empties', async () => {
    const side = await fakeSidecar();
    cleanup.push(side.close);
    let over = false;
    const game = new GameServer({
      port: 0,
      host: '127.0.0.1',
      mapId: 'test_terrain',
      noStructures: true,
      ctf: { warmupSeconds: 0, minPlayersToStart: 1, matchSeconds: 3, endSeconds: 30 },
      agones: new AgonesSdk({ port: side.port }),
      onSessionOver: () => (over = true),
    });
    const port = await game.start();
    cleanup.push(() => game.stop());
    expect(side.calls).toContain('POST /ready');
    await until(() => side.calls.includes('POST /health'), 3000, 'health ping');
    expect(side.calls).not.toContain('POST /allocate');

    const b = new BotClient({ url: `ws://127.0.0.1:${port}`, name: 'First', passive: true });
    cleanup.push(() => b.close());
    await b.connect();
    await until(() => side.calls.includes('POST /allocate'), 3000, 'self-allocation');
    await until(
      () =>
        side.calls.some((c) => c.startsWith('PUT /metadata/label') && c.includes('"value":"1"')),
      3000,
      'player label',
    );
    // The player leaves; the 3 s match ends with nobody there: shut down for a fresh server.
    b.close();
    await until(() => side.calls.includes('POST /shutdown'), 10_000, 'shutdown');
    await until(() => over, 2000, 'session over');
  }, 20_000);

  it('an allocated server left empty shuts down after the idle limit; an unallocated one waits', () => {
    const sdk = new AgonesSdk({
      port: 1,
      idleSeconds: 60,
      fetcher: (async () => new Response('{}')) as typeof fetch,
    });
    expect(sdk.tick(0, true, 0)).toBe(false); // warm, never used: stays Ready
    expect(sdk.tick(3, false, 1000)).toBe(false);
    expect(sdk.allocated).toBe(true);
    expect(sdk.tick(0, false, 2000)).toBe(false);
    expect(sdk.tick(0, false, 61_000)).toBe(false);
    expect(sdk.tick(0, false, 62_001)).toBe(true);
  });
});
