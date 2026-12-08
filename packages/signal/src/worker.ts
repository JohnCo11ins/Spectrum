/**
 * The signalling relay on Cloudflare: a Worker routes `/room/<code>` to one Durable Object per
 * invite code. The object uses WebSocket hibernation, so a host waiting for friends costs
 * nothing while the room is quiet. Deploy: see docs/PLAY_ONLINE.md.
 */
import {
  admit,
  depart,
  parseRoomUrl,
  refuse,
  relay,
  type RelaySocket,
  type Role,
  type RoomPeers,
} from './room.js';

// The few Workers runtime types used here, by hand (the DOM lib types the rest).
interface CfSocket extends RelaySocket {
  accept(): void;
  serializeAttachment(v: unknown): void;
  deserializeAttachment(): unknown;
}
interface CfState {
  acceptWebSocket(ws: CfSocket, tags?: string[]): void;
  getWebSockets(tag?: string): CfSocket[];
}
interface CfNamespace {
  idFromName(name: string): unknown;
  get(id: unknown): { fetch(req: Request): Promise<Response> };
}
interface Env {
  ROOMS: CfNamespace;
}
declare const WebSocketPair: { new (): { 0: CfSocket; 1: CfSocket } };

interface Tag {
  role: Role;
  peer: number;
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname === '/') return new Response('Spectrum signalling relay\n');
    const at = parseRoomUrl(url);
    if (!at) return new Response('not found', { status: 404 });
    if (req.headers.get('upgrade') !== 'websocket')
      return new Response('expected a WebSocket', { status: 426 });
    return env.ROOMS.get(env.ROOMS.idFromName(at.code)).fetch(req);
  },
};

export class Room {
  constructor(private readonly ctx: CfState) {}

  private peers(): RoomPeers {
    const tag = (ws: CfSocket) => ws.deserializeAttachment() as Tag;
    return {
      host: () => this.ctx.getWebSockets('host')[0] ?? null,
      guest: (p) => this.ctx.getWebSockets('guest').find((ws) => tag(ws).peer === p) ?? null,
      guestCount: () => this.ctx.getWebSockets('guest').length,
    };
  }

  async fetch(req: Request): Promise<Response> {
    const at = parseRoomUrl(new URL(req.url))!;
    const pair = new WebSocketPair();
    const [client, server] = [pair[0], pair[1]];
    // A second host is refused before it is counted, so it never replaces the first.
    const taken = at.role === 'host' && this.ctx.getWebSockets('host').length > 0;
    const peer = at.role === 'host' ? 0 : 1 + Math.floor(Math.random() * 0x7ffffffe);
    this.ctx.acceptWebSocket(server, [taken ? 'refused' : at.role]);
    server.serializeAttachment({ role: at.role, peer } satisfies Tag);
    if (taken) refuse(server, 'That invite code is already hosting a match.');
    else if (!admit(this.peers(), at.role, server, peer))
      server.serializeAttachment({ role: 'refused', peer });
    return new Response(null, { status: 101, webSocket: client } as ResponseInit);
  }

  webSocketMessage(ws: CfSocket, msg: string | ArrayBuffer): void {
    const t = ws.deserializeAttachment() as Tag | { role: 'refused' };
    if (t.role === 'refused' || typeof msg !== 'string') return;
    relay(this.peers(), t.role, t.peer, msg);
  }

  webSocketClose(ws: CfSocket): void {
    const t = ws.deserializeAttachment() as Tag | { role: 'refused' };
    if (t.role === 'refused') return;
    const peers = this.peers();
    const guests = this.ctx
      .getWebSockets('guest')
      .filter((g) => g !== ws)
      .map((g) => (g.deserializeAttachment() as Tag).peer);
    if (t.role === 'host') depart(peers, 'host', 0, guests);
    else depart(peers, 'guest', t.peer, []);
  }
}
