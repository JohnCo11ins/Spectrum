/**
 * Agones integration (Sprint 8): the game server talks to the Agones SDK sidecar over its local
 * REST API (https://agones.dev/site/docs/guides/client-sdks/rest/). Lifecycle of one match server:
 *
 * 1. Starts, loads the map, calls **Ready**: the fleet counts it as warm and the services list it.
 * 2. The first person joins (quick play or the browser): it **self-allocates**, so the fleet will
 *    never scale it down with players on it. (Quick play's allocator call does the same thing
 *    when it picks a fresh server.)
 * 3. **Health** every second while the loop runs; a stuck loop stops the pings and Agones restarts it.
 * 4. A match ends and nobody is left, or an allocated server stays empty for the idle limit:
 *    **Shutdown**. The fleet replaces it with a fresh Ready server, so leaks and drift never
 *    outlive one session.
 */

export interface AgonesGameServer {
  name: string;
  state: string;
  address: string;
  ports: { name: string; port: number }[];
}

export interface AgonesOptions {
  /** The SDK sidecar's HTTP port (AGONES_SDK_HTTP_PORT, default 9358). */
  port: number;
  /** An allocated server with nobody on it for this long shuts down (seconds). */
  idleSeconds?: number;
  fetcher?: typeof fetch;
  log?: (msg: string, data?: Record<string, unknown>) => void;
}

export class AgonesSdk {
  private readonly base: string;
  private readonly fetcher: typeof fetch;
  allocated = false;
  shuttingDown = false;
  private lastLabel = -1;
  private emptySince = 0;

  constructor(private readonly o: AgonesOptions) {
    this.base = `http://127.0.0.1:${o.port}`;
    this.fetcher = o.fetcher ?? fetch;
  }

  private async call(method: string, path: string, body: unknown = {}): Promise<unknown> {
    const r = await this.fetcher(this.base + path, {
      method,
      headers: { 'content-type': 'application/json' },
      ...(method === 'GET' ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(3000),
    });
    if (!r.ok) throw new Error(`agones ${path}: ${r.status}`);
    return r.json().catch(() => ({}));
  }

  /** This GameServer's name, state, node address and ports. */
  async gameServer(): Promise<AgonesGameServer> {
    const g = (await this.call('GET', '/gameserver')) as {
      object_meta?: { name?: string };
      status?: { state?: string; address?: string; ports?: { name: string; port: number }[] };
    };
    return {
      name: g.object_meta?.name ?? '',
      state: g.status?.state ?? '',
      address: g.status?.address ?? '',
      ports: g.status?.ports ?? [],
    };
  }

  ready(): Promise<unknown> {
    return this.call('POST', '/ready');
  }

  health(): void {
    void this.call('POST', '/health').catch(() => undefined);
  }

  async allocate(): Promise<void> {
    if (this.allocated) return;
    this.allocated = true;
    await this.call('POST', '/allocate').catch((e) => {
      this.allocated = false;
      this.o.log?.('agones allocate failed', { error: String(e) });
    });
  }

  async shutdown(): Promise<void> {
    if (this.shuttingDown) return;
    this.shuttingDown = true;
    await this.call('POST', '/shutdown').catch((e) =>
      this.o.log?.('agones shutdown failed', { error: String(e) }),
    );
  }

  /** Player count as a label (dashboards, kubectl get gs -L players). */
  private label(humans: number): void {
    if (humans === this.lastLabel) return;
    this.lastLabel = humans;
    void this.call('PUT', '/metadata/label', { key: 'players', value: String(humans) }).catch(
      () => undefined,
    );
  }

  /**
   * Once a second from the game loop. Returns true when the server should shut down now.
   * `matchOver`: the match just ended (the end screen is up).
   */
  tick(humans: number, matchOver: boolean, nowMs = Date.now()): boolean {
    this.health();
    this.label(humans);
    if (humans > 0) {
      this.emptySince = 0;
      if (!this.allocated) void this.allocate();
      return false;
    }
    if (!this.allocated || this.shuttingDown) return false;
    if (matchOver) return true;
    if (!this.emptySince) this.emptySince = nowMs;
    return nowMs - this.emptySince >= (this.o.idleSeconds ?? 120) * 1000;
  }
}

/** Fill a public address template: `{address}`, `{port}`, `{name}`, `{region}`. */
export function publicAddress(template: string, gs: AgonesGameServer, region: string): string {
  const port = gs.ports.find((p) => p.name === 'default')?.port ?? gs.ports[0]?.port ?? 7777;
  return template
    .replace('{address}', gs.address)
    .replace('{port}', String(port))
    .replace('{name}', gs.name)
    .replace('{region}', region);
}
