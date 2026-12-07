/**
 * The browser's side of the online services (Sprint 8): session, sign-in, profile, server
 * browser, quick play, parties. The session token lives in localStorage; join tickets are fetched
 * just before connecting and never stored.
 */
export interface Account {
  id: number;
  name: string;
  guest: boolean;
}

export interface Stats {
  matches: number;
  wins: number;
  losses: number;
  kills: number;
  deaths: number;
  captures: number;
  flagTakes: number;
  midairKills: number;
  playSeconds: number;
}

export interface ServerRow {
  id: string;
  name: string;
  address: string;
  region: string;
  map: string;
  protocol: number;
  humans: number;
  bots: number;
  maxPlayers: number;
  room: number;
  phase: string;
  secondsLeft: number;
  community: boolean;
  owner: string;
  passworded: boolean;
}

export interface PartyView {
  code: string;
  leader: number;
  members: { account: number; name: string }[];
  max: number;
  match: { server: string; address: string; ticket: string | null; at: number } | null;
}

export interface Placement {
  server: string;
  address: string;
  ticket: string;
}

const TOKEN_KEY = 'spectrum.session';
/** The server picked in the browser or by quick play, for the page that connects to it. */
const JOIN_KEY = 'spectrum.join';

export class ServicesApi {
  token = '';

  constructor(readonly base: string) {
    try {
      this.token = localStorage.getItem(TOKEN_KEY) ?? '';
    } catch {
      /* storage blocked */
    }
  }

  get signedIn(): boolean {
    return !!this.token;
  }

  private setToken(t: string): void {
    this.token = t;
    try {
      if (t) localStorage.setItem(TOKEN_KEY, t);
      else localStorage.removeItem(TOKEN_KEY);
    } catch {
      /* storage blocked */
    }
  }

  signOut(): void {
    this.setToken('');
  }

  private async call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const r = await fetch(this.base.replace(/\/$/, '') + path, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(this.token ? { authorization: `Bearer ${this.token}` } : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    const j = (await r.json().catch(() => ({}))) as T & { error?: string };
    if (r.status === 401) this.setToken('');
    if (!r.ok) throw new Error(j.error ?? `services: ${r.status}`);
    return j;
  }

  /**
   * After a provider sign-in the services send the browser back with the session in the URL
   * fragment. Take it (and clear the fragment so it isn't bookmarked or shared).
   * Returns an error message when sign-in failed.
   */
  takeRedirect(): string | null {
    const h = location.hash;
    if (!h.startsWith('#spectrum_')) return null;
    history.replaceState(null, '', location.pathname + location.search);
    const p = new URLSearchParams(h.slice(1));
    const s = p.get('spectrum_session');
    if (s) {
      this.setToken(s);
      return null;
    }
    return p.get('spectrum_error') ?? 'sign-in failed';
  }

  config() {
    return this.call<{ providers: { id: string; label: string }[]; regions: string[] }>(
      'GET',
      '/config',
    );
  }

  async guest(name: string): Promise<Account> {
    const r = await this.call<{ token: string; account: Account }>('POST', '/auth/guest', { name });
    this.setToken(r.token);
    return r.account;
  }

  /** Go to the provider's sign-in page (links the guest account when signed in as one). */
  async signInWith(provider: string): Promise<void> {
    const r = await this.call<{ url: string }>('POST', `/auth/${provider}/start`, {
      return: location.origin + location.pathname,
    });
    location.href = r.url;
  }

  async me(): Promise<{ account: Account; stats: Stats; party: PartyView | null }> {
    const r = await this.call<{
      account: Account;
      stats: Stats;
      party: PartyView | null;
      token: string;
    }>('GET', '/me');
    this.setToken(r.token);
    return r;
  }

  async rename(name: string): Promise<Account> {
    const r = await this.call<{ account: Account; token: string }>('PATCH', '/me', { name });
    this.setToken(r.token);
    return r.account;
  }

  servers(region = ''): Promise<{ servers: ServerRow[] }> {
    return this.call('GET', `/servers${region ? `?region=${encodeURIComponent(region)}` : ''}`);
  }

  join(server: string): Promise<Placement> {
    return this.call('POST', '/join', { server });
  }

  /** `controller`: match in the controller pool (the only one where aim assist works). */
  quickPlay(protocol: number, region: string, controller = false): Promise<Placement> {
    return this.call('POST', '/matchmaking/quickplay', {
      protocol,
      ...(region ? { region } : {}),
      ...(controller ? { input: 'controller' } : {}),
    });
  }

  createParty(): Promise<PartyView> {
    return this.call('POST', '/parties');
  }

  joinParty(code: string): Promise<PartyView> {
    return this.call('POST', '/parties/join', { code });
  }

  leaveParty(): Promise<unknown> {
    return this.call('POST', '/parties/leave');
  }

  /** A key for hosting a community server (shown once; accounts only, not guests). */
  communityKey(label: string): Promise<{ key: string }> {
    return this.call('POST', '/community/keys', { label });
  }

  party(): Promise<{ party: PartyView | null }> {
    return this.call('GET', '/parties/mine');
  }

  /** Time-trial leaderboard (fastest verified run per player). */
  trialBoard(course: string): Promise<{ rows: TrialRow[] }> {
    return this.call('GET', `/trials/${encodeURIComponent(course)}`);
  }

  /** Post a run; the services replay it and rank it. Full accounts only. */
  submitTrial(
    course: string,
    ghost: unknown,
  ): Promise<{ timeSec: number; route: string; best: number; improved: boolean; rank: number }> {
    return this.call('POST', `/trials/${encodeURIComponent(course)}`, { ghost });
  }

  trialGhost(course: string, id: number): Promise<{ ghost: unknown }> {
    return this.call('GET', `/trials/${encodeURIComponent(course)}/${id}`);
  }
}

export interface TrialRow {
  id: number;
  name: string;
  route: string;
  armor: string;
  timeSec: number;
}

/** Remember where to connect after the page reloads onto that server. */
export function rememberJoin(p: { server: string; address: string }): void {
  try {
    sessionStorage.setItem(JOIN_KEY, JSON.stringify(p));
  } catch {
    /* storage blocked */
  }
}

export function pendingJoin(): { server: string; address: string } | null {
  try {
    const raw = sessionStorage.getItem(JOIN_KEY);
    return raw ? (JSON.parse(raw) as { server: string; address: string }) : null;
  } catch {
    return null;
  }
}

export function forgetJoin(): void {
  try {
    sessionStorage.removeItem(JOIN_KEY);
  } catch {
    /* storage blocked */
  }
}
