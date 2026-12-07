/**
 * What a game server uses to talk to the services: register, heartbeat (with the accounts on it,
 * so bans reach running matches), match results, in-game reports, and join-ticket checks. Used by
 * `@spectrum/server` when `SERVICES_URL` is set; official servers use the fleet key, community
 * servers a community key.
 */
import type { MatchLine } from './db.js';
import type { ServerStatus } from './lobby.js';
import { verifyTicket, type JoinTicket } from './tickets.js';

export interface ServicesLinkOptions {
  url: string;
  /** Fleet key (official) or community key (`csk_...`). */
  key: string;
  /** Preferred id (official servers: the Agones GameServer name). */
  id?: string;
  status: () => ServerStatus;
  /** Accounts on the server now, sent with each heartbeat. */
  accounts: () => number[];
  /** The services say this account is banned: remove it. */
  onKick?: (account: number, reason: string) => void;
  log?: (msg: string, data?: Record<string, unknown>) => void;
  fetcher?: typeof fetch;
}

export class ServicesLink {
  id = '';
  private publicKey = '';
  private timer: ReturnType<typeof setInterval> | null = null;
  private heartbeatMs = 5000;
  private failures = 0;
  private readonly fetcher: typeof fetch;

  constructor(private readonly o: ServicesLinkOptions) {
    this.fetcher = o.fetcher ?? fetch;
  }

  get registered(): boolean {
    return !!this.id;
  }

  private async call(method: string, path: string, body?: unknown): Promise<unknown> {
    const r = await this.fetcher(`${this.o.url.replace(/\/$/, '')}${path}`, {
      method,
      headers: { authorization: `Bearer ${this.o.key}`, 'content-type': 'application/json' },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(5000),
    });
    const j = (await r.json().catch(() => ({}))) as Record<string, unknown>;
    if (!r.ok) throw Object.assign(new Error(String(j.error ?? r.status)), { status: r.status });
    return j;
  }

  /** Register and start heartbeats. Retries in the background if the services are down. */
  async start(): Promise<void> {
    await this.register().catch((e) =>
      this.o.log?.('services register failed', { error: String(e) }),
    );
    this.timer = setInterval(() => void this.beat(), this.heartbeatMs);
  }

  private async register(): Promise<void> {
    const r = (await this.call('POST', '/servers/register', {
      ...(this.id || this.o.id ? { id: this.id || this.o.id } : {}),
      status: this.o.status(),
    })) as { id: string; heartbeatSec: number; ticketPublicKey: string };
    this.id = r.id;
    this.publicKey = r.ticketPublicKey;
    this.o.log?.('registered with services', { id: r.id });
  }

  private async beat(): Promise<void> {
    try {
      if (!this.id) return await this.register();
      const r = (await this.call('POST', `/servers/${this.id}/heartbeat`, {
        status: this.o.status(),
        accounts: this.o.accounts(),
      })) as { kick?: { account: number; reason: string }[] };
      this.failures = 0;
      for (const k of r.kick ?? []) this.o.onKick?.(k.account, k.reason);
    } catch (e) {
      // 404: the services restarted and forgot us. Register again.
      if ((e as { status?: number }).status === 404) this.id = '';
      if (++this.failures % 12 === 1)
        this.o.log?.('services heartbeat failed', { error: String(e), failures: this.failures });
    }
  }

  /** Check a join ticket. Without a registration (services down) nothing can be verified. */
  verify(ticket: string): JoinTicket | { error: string } {
    if (!this.publicKey || !this.id) return { error: 'server not registered with services' };
    return verifyTicket(this.publicKey, ticket, this.id);
  }

  async results(map: string, winner: number, lines: MatchLine[]): Promise<void> {
    if (!this.id) return;
    await this.call('POST', `/servers/${this.id}/results`, { map, winner, lines }).catch((e) =>
      this.o.log?.('results upload failed', { error: String(e) }),
    );
  }

  async report(r: {
    reporter: number;
    target: number;
    reason: string;
    details?: string;
    replay?: string;
  }): Promise<boolean> {
    if (!this.id) return false;
    try {
      const j = (await this.call('POST', `/servers/${this.id}/reports`, r)) as { ok: boolean };
      return j.ok;
    } catch {
      return false;
    }
  }

  async stop(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    if (this.id) await this.call('DELETE', `/servers/${this.id}`).catch(() => undefined);
  }
}
