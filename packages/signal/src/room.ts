/**
 * The signalling relay's rules, shared by the Cloudflare Durable Object (worker.ts) and the
 * Node copy for local dev and tests (dev.ts). One room per invite code: the host's browser
 * holds the room open; each guest is introduced to it and they swap WebRTC descriptions and
 * candidates through here. No game traffic passes through the relay.
 *
 * Wire: JSON text frames. Host receives {t:'joined'|'left', peer}, {t:'signal', from, data}
 * and sends {t:'signal', to, data}. A guest sends and receives {t:'signal', data}. Either may
 * receive {t:'error', reason} just before the relay closes it.
 */
export type Role = 'host' | 'guest';

export interface RelaySocket {
  send(text: string): void;
  close(code?: number, reason?: string): void;
}

/** Where a room finds its sockets (the Durable Object keeps them across hibernation). */
export interface RoomPeers {
  host(): RelaySocket | null;
  guest(peer: number): RelaySocket | null;
  guestCount(): number;
}

export const CODE_RE = /^[A-HJKMNP-Z2-9]{6}$/;
/** WebRTC descriptions run to a few kB; anything far bigger is not signalling. */
export const MAX_MESSAGE_BYTES = 16384;
export const MAX_GUESTS = 64;

/** `/room/ABC234?role=host` → its code and role, or null. */
export function parseRoomUrl(url: URL): { code: string; role: Role } | null {
  const m = /^\/room\/([^/]+)$/.exec(url.pathname);
  const role = url.searchParams.get('role');
  if (!m || !CODE_RE.test(m[1]!) || (role !== 'host' && role !== 'guest')) return null;
  return { code: m[1]!, role };
}

/** Tell the socket why, then close it. */
export function refuse(sock: RelaySocket, reason: string): false {
  sock.send(JSON.stringify({ t: 'error', reason }));
  sock.close(4000, reason.slice(0, 100));
  return false;
}

/**
 * A socket arrived (already counted among `peers`). False: it was refused and closed.
 * `peer` is the guest's id (unused for the host).
 */
export function admit(peers: RoomPeers, role: Role, sock: RelaySocket, peer: number): boolean {
  const host = peers.host();
  if (role === 'host') {
    if (host && host !== sock) return refuse(sock, 'That invite code is already hosting a match.');
    return true;
  }
  if (!host) return refuse(sock, 'No match with that invite code (the host may have left).');
  if (peers.guestCount() > MAX_GUESTS) return refuse(sock, 'Too many players are joining at once.');
  host.send(JSON.stringify({ t: 'joined', peer }));
  return true;
}

/** A text frame from a member of the room. */
export function relay(peers: RoomPeers, role: Role, peer: number, text: string): void {
  if (text.length > MAX_MESSAGE_BYTES) return;
  let m: { t?: unknown; to?: unknown; data?: unknown };
  try {
    m = JSON.parse(text) as typeof m;
  } catch {
    return;
  }
  if (m.t !== 'signal' || typeof m.data !== 'object' || m.data === null) return;
  if (role === 'guest') {
    peers.host()?.send(JSON.stringify({ t: 'signal', from: peer, data: m.data }));
  } else if (typeof m.to === 'number') {
    peers.guest(m.to)?.send(JSON.stringify({ t: 'signal', data: m.data }));
  }
}

/** A member left (already gone from `peers`). The host leaving ends the room. */
export function depart(peers: RoomPeers, role: Role, peer: number, guests: number[]): void {
  if (role === 'guest') {
    peers.host()?.send(JSON.stringify({ t: 'left', peer }));
    return;
  }
  for (const g of guests) peers.guest(g)?.close(4001, 'host left');
}
