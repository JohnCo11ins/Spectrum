import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { startDevSignal } from '../src/dev.js';
import { CODE_RE, parseRoomUrl } from '../src/room.js';

type Msg = {
  t: string;
  peer?: number;
  from?: number;
  to?: number;
  data?: unknown;
  reason?: string;
};

/** A relay client that records what it receives. */
async function member(base: string, code: string, role: 'host' | 'guest') {
  const ws = new WebSocket(`${base}/room/${code}?role=${role}`);
  const got: Msg[] = [];
  let closed = false;
  ws.on('message', (d) => got.push(JSON.parse(String(d)) as Msg));
  ws.on('close', () => (closed = true));
  await new Promise<void>((resolve, reject) => {
    ws.once('open', () => resolve());
    ws.once('error', reject);
  });
  return {
    ws,
    got,
    closed: () => closed,
    send: (m: object) => ws.send(JSON.stringify(m)),
  };
}

const until = async (cond: () => boolean, ms = 3000) => {
  const t0 = Date.now();
  while (!cond()) {
    if (Date.now() - t0 > ms) throw new Error('timed out waiting');
    await new Promise((r) => setTimeout(r, 5));
  }
};

describe('signalling relay', () => {
  let relay: Awaited<ReturnType<typeof startDevSignal>>;
  let base = '';
  beforeEach(async () => {
    relay = await startDevSignal(0, '127.0.0.1');
    base = `ws://127.0.0.1:${relay.port}`;
  });
  afterEach(() => relay.close());

  it('parses room urls and codes', () => {
    expect(parseRoomUrl(new URL('http://x/room/ABC234?role=host'))).toEqual({
      code: 'ABC234',
      role: 'host',
    });
    expect(parseRoomUrl(new URL('http://x/room/ABC234?role=admin'))).toBeNull();
    expect(parseRoomUrl(new URL('http://x/room/abc234?role=guest'))).toBeNull();
    // No 0/O/1/I/L: codes survive being read out loud.
    expect(CODE_RE.test('ABO234')).toBe(false);
  });

  it('introduces a guest to the host and relays signals both ways', async () => {
    const host = await member(base, 'RMQQ22', 'host');
    const guest = await member(base, 'RMQQ22', 'guest');
    await until(() => host.got.some((m) => m.t === 'joined'));
    const peer = host.got.find((m) => m.t === 'joined')!.peer!;
    guest.send({ t: 'signal', data: { sdp: { type: 'offer', sdp: 'o' } } });
    await until(() => host.got.some((m) => m.t === 'signal'));
    expect(host.got.find((m) => m.t === 'signal')).toEqual({
      t: 'signal',
      from: peer,
      data: { sdp: { type: 'offer', sdp: 'o' } },
    });
    host.send({ t: 'signal', to: peer, data: { candidate: { candidate: 'c' } } });
    await until(() => guest.got.length > 0);
    expect(guest.got[0]).toEqual({ t: 'signal', data: { candidate: { candidate: 'c' } } });
    guest.ws.close();
    await until(() => host.got.some((m) => m.t === 'left' && m.peer === peer));
  });

  it('keeps rooms apart and ignores junk', async () => {
    const h1 = await member(base, 'RMAAAA', 'host');
    const h2 = await member(base, 'RMBBBB', 'host');
    const g = await member(base, 'RMAAAA', 'guest');
    g.send({ t: 'signal', data: { sdp: { type: 'offer', sdp: 'x' } } });
    g.ws.send('not json');
    g.send({ t: 'other', data: {} });
    await until(() => h1.got.some((m) => m.t === 'signal'));
    await new Promise((r) => setTimeout(r, 50));
    expect(h1.got.filter((m) => m.t === 'signal')).toHaveLength(1);
    expect(h2.got).toHaveLength(0);
  });

  it('refuses a second host, a guest with no host, and ends the room when the host leaves', async () => {
    const host = await member(base, 'RMCCCC', 'host');
    const second = await member(base, 'RMCCCC', 'host');
    await until(() => second.closed());
    expect(second.got[0]?.t).toBe('error');
    const lost = await member(base, 'NXRMXX', 'guest');
    await until(() => lost.closed());
    expect(lost.got[0]?.reason).toMatch(/No match/);
    const guest = await member(base, 'RMCCCC', 'guest');
    host.ws.close();
    await until(() => guest.closed());
  });
});
