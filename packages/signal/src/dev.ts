import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { WebSocketServer, type WebSocket } from 'ws';
import { admit, depart, parseRoomUrl, relay, type RelaySocket, type RoomPeers } from './room.js';

interface DevRoom {
  host: WebSocket | null;
  guests: Map<number, WebSocket>;
}

/**
 * The signalling relay on Node, for local dev (`npm run dev:signal`) and tests: the same rules
 * as the Cloudflare Worker, rooms in memory.
 */
export async function startDevSignal(
  port = 8788,
  host = '0.0.0.0',
): Promise<{ port: number; server: Server; close(): Promise<void> }> {
  const rooms = new Map<string, DevRoom>();
  let nextPeer = 1;
  const server = createServer((_req, res) => {
    res.writeHead(200, { 'content-type': 'text/plain' });
    res.end('Spectrum signalling relay (dev)\n');
  });
  const wss = new WebSocketServer({ server, maxPayload: 65536 });
  wss.on('connection', (ws, req) => {
    const at = parseRoomUrl(new URL(req.url ?? '/', 'http://x'));
    if (!at) return ws.close(4000, 'bad room');
    let room = rooms.get(at.code);
    if (!room) rooms.set(at.code, (room = { host: null, guests: new Map() }));
    const r = room;
    const peers: RoomPeers = {
      host: () => r.host,
      guest: (p) => r.guests.get(p) ?? null,
      guestCount: () => r.guests.size,
    };
    const peer = at.role === 'host' ? 0 : nextPeer++;
    const sock: RelaySocket = ws;
    let admitted = false;
    if (at.role === 'host' && !r.host) r.host = ws;
    if (at.role === 'guest') r.guests.set(peer, ws);
    admitted = admit(peers, at.role, sock, peer);
    if (!admitted && at.role === 'guest') r.guests.delete(peer);
    ws.on('message', (data) => {
      if (admitted) relay(peers, at.role, peer, String(data));
    });
    ws.on('close', () => {
      if (!admitted) return;
      if (at.role === 'host') {
        r.host = null;
        depart(peers, 'host', 0, [...r.guests.keys()]);
      } else {
        r.guests.delete(peer);
        depart(peers, 'guest', peer, []);
      }
      if (!r.host && r.guests.size === 0) rooms.delete(at.code);
    });
  });
  await new Promise<void>((resolve) => server.listen(port, host, resolve));
  return {
    port: (server.address() as AddressInfo).port,
    server,
    close: async () => {
      for (const c of wss.clients) c.terminate();
      await new Promise<void>((r) => wss.close(() => r()));
      await new Promise<void>((r) => server.close(() => r()));
    },
  };
}
