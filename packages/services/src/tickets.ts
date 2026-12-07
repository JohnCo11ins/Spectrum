/**
 * Signed tokens shared by the services and the game servers.
 *
 * - **Session tokens** (`sess`): who a signed-in player is, for the services' own API. HMAC-SHA256
 *   with a secret only the services know.
 * - **Join tickets** (`join`): permission for one account to join one game server, for a minute.
 *   Signed with Ed25519, so any game server, community ones included, verifies them with the
 *   services' public key and no shared secret.
 *
 * Format: `base64url(json payload) . base64url(signature)`.
 */
import {
  createHmac,
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  sign,
  timingSafeEqual,
  verify,
  type KeyObject,
} from 'node:crypto';

export interface SessionClaims {
  typ: 'sess';
  /** Account id. */
  sub: number;
  name: string;
  /** Expiry, seconds since the epoch. */
  exp: number;
}

export interface JoinTicket {
  typ: 'join';
  /** Account id (guests are accounts too). */
  sub: number;
  /** Display name the server must use (the services keep names clean and unique enough). */
  name: string;
  /** The game server this ticket is for. */
  server: string;
  /** Party id: the server keeps a party on one team. 0 when alone. */
  party: number;
  exp: number;
}

const b64 = (b: Buffer | string) => Buffer.from(b).toString('base64url');
const unb64 = (s: string) => Buffer.from(s, 'base64url');

function split(token: string): [string, Buffer, Buffer] | null {
  if (typeof token !== 'string' || token.length > 2048) return null;
  const dot = token.indexOf('.');
  if (dot <= 0 || dot !== token.lastIndexOf('.')) return null;
  const body = token.slice(0, dot);
  return [body, unb64(body), unb64(token.slice(dot + 1))];
}

function parse<T extends { typ: string; exp: number }>(
  raw: Buffer,
  typ: T['typ'],
  nowSec: number,
): T | null {
  try {
    const o = JSON.parse(raw.toString('utf8')) as T;
    if (o.typ !== typ || typeof o.exp !== 'number' || o.exp < nowSec) return null;
    return o;
  } catch {
    return null;
  }
}

export const nowSeconds = () => Math.floor(Date.now() / 1000);

// ---------------------------------------------------------------- sessions (HMAC)

export function signSession(secret: string, claims: Omit<SessionClaims, 'typ'>): string {
  const body = b64(JSON.stringify({ typ: 'sess', ...claims }));
  return `${body}.${b64(createHmac('sha256', secret).update(body).digest())}`;
}

export function verifySession(
  secret: string,
  token: string,
  nowSec = nowSeconds(),
): SessionClaims | null {
  const parts = split(token);
  if (!parts) return null;
  const [body, raw, sig] = parts;
  const want = createHmac('sha256', secret).update(body).digest();
  if (sig.length !== want.length || !timingSafeEqual(sig, want)) return null;
  return parse<SessionClaims>(raw, 'sess', nowSec);
}

// ---------------------------------------------------------------- join tickets (Ed25519)

export interface TicketKeys {
  privateKey: KeyObject;
  publicKey: KeyObject;
  /** The public key as PEM: what game servers fetch from `GET /keys`. */
  publicPem: string;
}

/** Load the signing key from PEM, or make a fresh one (dev and tests). */
export function ticketKeys(privatePem?: string): TicketKeys {
  const privateKey = privatePem
    ? createPrivateKey(privatePem)
    : generateKeyPairSync('ed25519').privateKey;
  const publicKey = createPublicKey(privateKey);
  return {
    privateKey,
    publicKey,
    publicPem: publicKey.export({ type: 'spki', format: 'pem' }).toString(),
  };
}

export function signTicket(keys: TicketKeys, t: Omit<JoinTicket, 'typ'>): string {
  const body = b64(JSON.stringify({ typ: 'join', ...t }));
  return `${body}.${b64(sign(null, Buffer.from(body), keys.privateKey))}`;
}

/**
 * Verify a join ticket for this server. `publicKey` is a PEM string or key object. Returns the
 * ticket, or the reason it was refused.
 */
export function verifyTicket(
  publicKey: string | KeyObject,
  token: string,
  serverId: string,
  nowSec = nowSeconds(),
): JoinTicket | { error: string } {
  const parts = split(token);
  if (!parts) return { error: 'malformed ticket' };
  const [body, raw, sig] = parts;
  const key = typeof publicKey === 'string' ? createPublicKey(publicKey) : publicKey;
  let ok = false;
  try {
    ok = verify(null, Buffer.from(body), key, sig);
  } catch {
    ok = false;
  }
  if (!ok) return { error: 'bad ticket signature' };
  const t = parse<JoinTicket>(raw, 'join', nowSec);
  if (!t) return { error: 'ticket expired' };
  if (t.server !== serverId) return { error: 'ticket is for another server' };
  return t;
}
