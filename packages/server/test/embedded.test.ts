import { afterEach, describe, expect, it } from 'vitest';
import {
  PROTOCOL_VERSION,
  armorMovement,
  decodeServer,
  defaultLoadout,
  encode,
  loadoutTablesChecksum,
  movementChecksum,
  weaponsChecksum,
  type ServerMsg,
} from '@spectrum/core';
import { GameServer, type PlayerSocket } from '../src/index.js';

/** A player socket in memory, the way a browser-hosted match hands players to the server. */
function memorySocket() {
  const got: ServerMsg[] = [];
  let binary = 0;
  let closed: { code?: number; reason?: string } | null = null;
  const sock: PlayerSocket = {
    get open() {
      return closed === null;
    },
    send(d) {
      if (typeof d === 'string') {
        const m = decodeServer(d);
        if (m) got.push(m);
      } else binary++;
    },
    close(code, reason) {
      closed = { code, reason };
    },
  };
  return { sock, got, binaryCount: () => binary, closed: () => closed };
}

const hello = (name: string) =>
  encode({
    t: 'hello',
    protocol: PROTOCOL_VERSION,
    name,
    armor: 'Medium',
    moveChecksum: movementChecksum(armorMovement('Medium')),
    weaponsChecksum: weaponsChecksum(),
    loadoutChecksum: loadoutTablesChecksum(),
    loadout: defaultLoadout('Medium'),
  });

const until = async (cond: () => boolean, ms = 5000) => {
  const t0 = Date.now();
  while (!cond()) {
    if (Date.now() - t0 > ms) throw new Error('timed out waiting');
    await new Promise((r) => setTimeout(r, 10));
  }
};

describe('embedded server (browser-hosted matches)', () => {
  let server: GameServer | null = null;
  afterEach(async () => {
    await server?.stop();
    server = null;
  });

  it('runs without listening and admits players over any transport', async () => {
    server = new GameServer({ mapId: 'test_terrain' });
    await server.startEmbedded();
    const a = memorySocket();
    const link = server.connect(a.sock, 'peer-1')!;
    expect(link).not.toBeNull();
    link.message(hello('Friend'));
    await until(() => a.got.some((m) => m.t === 'welcome'));
    // Snapshots follow as binary frames.
    await until(() => a.binaryCount() > 3);
    expect(server.stats().players).toBe(1);
    link.close();
    expect(server.stats().players).toBe(0);
  });

  it('kicks a transport that sends garbage, through its close()', async () => {
    server = new GameServer({ mapId: 'test_terrain' });
    await server.startEmbedded();
    const a = memorySocket();
    const link = server.connect(a.sock)!;
    link.message('{not json');
    expect(a.closed()).not.toBeNull();
    // Binary before hello is refused too.
    const b = memorySocket();
    server.connect(b.sock)!.message(new Uint8Array([1, 2, 3]));
    expect(b.closed()?.reason).toMatch(/hello/);
  });
});
