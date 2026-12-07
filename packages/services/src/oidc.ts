/**
 * Sign-in with OpenID Connect providers (Google, Discord through an OIDC bridge, Microsoft, a
 * self-hosted Keycloak...): authorization code flow with PKCE, ID tokens verified against the
 * provider's published keys. Providers come from configuration, so adding one is a config change.
 */
import { createHash, createPublicKey, randomBytes, verify, type JsonWebKey } from 'node:crypto';

export interface OidcProviderConfig {
  /** Our short name: the URL segment in /auth/:id/... */
  id: string;
  /** Shown on the sign-in button. */
  label: string;
  issuer: string;
  clientId: string;
  clientSecret: string;
  scope?: string;
}

interface Discovery {
  issuer: string;
  authorization_endpoint: string;
  token_endpoint: string;
  jwks_uri: string;
}

interface Pending {
  provider: string;
  verifier: string;
  nonce: string;
  returnTo: string;
  /** Link the identity to this (guest) account instead of signing in fresh. */
  link: number;
  expires: number;
}

export interface OidcIdentity {
  subject: string;
  name: string;
  /** For linking a guest account. */
  link: number;
  returnTo: string;
}

const b64url = (b: Buffer) => b.toString('base64url');
const PENDING_MS = 10 * 60_000;

export class Oidc {
  private discovery = new Map<string, Promise<Discovery>>();
  private keys = new Map<string, { at: number; keys: JsonWebKey[] }>();
  private pending = new Map<string, Pending>();

  constructor(
    readonly providers: OidcProviderConfig[],
    /** Our own public base URL: the redirect URI is `${base}/auth/:id/callback`. */
    private readonly base: string,
    private readonly fetcher: typeof fetch = fetch,
  ) {}

  provider(id: string): OidcProviderConfig | undefined {
    return this.providers.find((p) => p.id === id);
  }

  redirectUri(id: string): string {
    return `${this.base}/auth/${id}/callback`;
  }

  private discover(p: OidcProviderConfig): Promise<Discovery> {
    let d = this.discovery.get(p.id);
    if (!d) {
      d = this.fetcher(`${p.issuer.replace(/\/$/, '')}/.well-known/openid-configuration`).then(
        async (r) => {
          if (!r.ok) throw new Error(`discovery failed: ${r.status}`);
          return (await r.json()) as Discovery;
        },
      );
      d.catch(() => this.discovery.delete(p.id));
      this.discovery.set(p.id, d);
    }
    return d;
  }

  /** Step 1: the URL to send the browser to. */
  async start(id: string, returnTo: string, link = 0): Promise<string> {
    const p = this.provider(id);
    if (!p) throw new Error('unknown provider');
    const d = await this.discover(p);
    const state = b64url(randomBytes(18));
    const verifier = b64url(randomBytes(32));
    const nonce = b64url(randomBytes(16));
    const now = Date.now();
    for (const [k, v] of this.pending) if (v.expires < now) this.pending.delete(k);
    this.pending.set(state, {
      provider: id,
      verifier,
      nonce,
      returnTo,
      link,
      expires: now + PENDING_MS,
    });
    const u = new URL(d.authorization_endpoint);
    u.searchParams.set('response_type', 'code');
    u.searchParams.set('client_id', p.clientId);
    u.searchParams.set('redirect_uri', this.redirectUri(id));
    u.searchParams.set('scope', p.scope ?? 'openid profile');
    u.searchParams.set('state', state);
    u.searchParams.set('nonce', nonce);
    u.searchParams.set('code_challenge', b64url(createHash('sha256').update(verifier).digest()));
    u.searchParams.set('code_challenge_method', 'S256');
    return u.toString();
  }

  /** Step 2: the provider sent the browser back with a code. Exchange it and check the ID token. */
  async finish(id: string, code: string, state: string): Promise<OidcIdentity> {
    const pend = this.pending.get(state);
    this.pending.delete(state);
    if (!pend || pend.provider !== id || pend.expires < Date.now())
      throw new Error('sign-in expired or not started here');
    const p = this.provider(id)!;
    const d = await this.discover(p);
    const res = await this.fetcher(d.token_endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        redirect_uri: this.redirectUri(id),
        client_id: p.clientId,
        client_secret: p.clientSecret,
        code_verifier: pend.verifier,
      }).toString(),
    });
    if (!res.ok) throw new Error(`token exchange failed: ${res.status}`);
    const tok = (await res.json()) as { id_token?: string };
    if (!tok.id_token) throw new Error('no id_token');
    const claims = await this.verifyIdToken(p, d, tok.id_token);
    if (claims.nonce !== pend.nonce) throw new Error('nonce mismatch');
    const name =
      (claims.preferred_username as string) ||
      (claims.name as string) ||
      (claims.given_name as string) ||
      'Player';
    return { subject: String(claims.sub), name, link: pend.link, returnTo: pend.returnTo };
  }

  private async jwks(p: OidcProviderConfig, d: Discovery, refresh: boolean): Promise<JsonWebKey[]> {
    const c = this.keys.get(p.id);
    if (c && !refresh && Date.now() - c.at < 3600_000) return c.keys;
    const r = await this.fetcher(d.jwks_uri);
    if (!r.ok) throw new Error(`jwks failed: ${r.status}`);
    const keys = ((await r.json()) as { keys: JsonWebKey[] }).keys;
    this.keys.set(p.id, { at: Date.now(), keys });
    return keys;
  }

  private async verifyIdToken(
    p: OidcProviderConfig,
    d: Discovery,
    jwt: string,
  ): Promise<Record<string, unknown>> {
    const parts = jwt.split('.');
    if (parts.length !== 3) throw new Error('malformed id_token');
    const [h, b, s] = parts as [string, string, string];
    const header = JSON.parse(Buffer.from(h, 'base64url').toString()) as {
      alg: string;
      kid?: string;
    };
    const algs: Record<string, string> = { RS256: 'sha256', ES256: 'sha256', EdDSA: '' };
    if (!(header.alg in algs)) throw new Error(`unsupported alg ${header.alg}`);
    let keys = await this.jwks(p, d, false);
    let jwk = keys.find((k) => !header.kid || k.kid === header.kid);
    if (!jwk) {
      keys = await this.jwks(p, d, true); // key rotation
      jwk = keys.find((k) => !header.kid || k.kid === header.kid);
    }
    if (!jwk) throw new Error('signing key not found');
    const key = createPublicKey({ key: jwk, format: 'jwk' });
    const data = Buffer.from(`${h}.${b}`);
    const sig = Buffer.from(s, 'base64url');
    const ok =
      header.alg === 'ES256'
        ? verify('sha256', data, { key, dsaEncoding: 'ieee-p1363' }, sig)
        : verify(algs[header.alg] || null, data, key, sig);
    if (!ok) throw new Error('bad id_token signature');
    const c = JSON.parse(Buffer.from(b, 'base64url').toString()) as Record<string, unknown>;
    const now = Math.floor(Date.now() / 1000);
    const aud = Array.isArray(c.aud) ? c.aud : [c.aud];
    if (c.iss !== d.issuer) throw new Error('wrong issuer');
    if (!aud.includes(p.clientId)) throw new Error('wrong audience');
    if (typeof c.exp !== 'number' || c.exp < now - 60) throw new Error('id_token expired');
    if (!c.sub) throw new Error('no subject');
    return c;
  }
}
