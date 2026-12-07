/**
 * Online front end (Sprint 8): sign in, profile, quick play, server browser and party, as one
 * screen on the ScreenStack. main.ts decides what joining means (reload onto the server).
 */
import { PROTOCOL_VERSION } from '@spectrum/core';
import type {
  Placement,
  ServerRow,
  ServicesApi,
  Stats,
  PartyView,
  Account,
} from '../online/services.js';
import { Bound, esc, h, type Screen } from './framework.js';

const btn = (text: string, onclick: () => void, cls = '') =>
  h('button', { class: `ui-item ui-btn ${cls}`, text, on: { click: onclick } });

const REGION_LABEL: Record<string, string> = {
  'us-east': 'US East',
  'us-west': 'US West',
  'eu-west': 'EU West',
  'eu-central': 'EU Central',
};

function hours(sec: number): string {
  return sec < 3600 ? `${Math.round(sec / 60)} min` : `${(sec / 3600).toFixed(1)} h`;
}

export class OnlineMenu {
  readonly screen: Screen;
  /** A server to join was chosen (browser, quick play, or the party leader's pick). */
  onJoin: (p: { server: string; address: string }) => void = () => {};
  /** Playing with a controller: quick play asks for the controller pool. */
  usingPad: () => boolean = () => false;

  private account: Account | null = null;
  private party: PartyView | null = null;
  private lastPartyMatch = 0;
  private servers: ServerRow[] = [];
  private regions: string[] = [];
  private providers: { id: string; label: string }[] = [];
  private poll: ReturnType<typeof setInterval> | null = null;

  private readonly who = new Bound(h('div', { class: 'ol-who' }));
  private readonly stats = new Bound(h('div', { class: 'ol-stats' }));
  private readonly signIn = h('div', { class: 'ol-signin' });
  private readonly signedIn = h('div', { class: 'ol-signed hidden' });
  private readonly nameInput: HTMLInputElement;
  private readonly codeInput: HTMLInputElement;
  private readonly regionSelect: HTMLSelectElement;
  private readonly list = new Bound(h('div', { class: 'ol-list' }));
  private readonly partyBox = new Bound(h('div', { class: 'ol-party' }));
  private readonly msg = new Bound(h('div', { class: 'fe-status' }));
  private readonly host = new Bound(h('div', { class: 'ol-host' }));

  constructor(
    private readonly api: ServicesApi,
    defaultName: string,
  ) {
    this.nameInput = h('input', {
      class: 'ui-item ui-input',
      type: 'text',
      maxlength: '16',
      placeholder: 'Name',
      value: defaultName,
      spellcheck: 'false',
    });
    this.codeInput = h('input', {
      class: 'ui-item ui-input ol-code',
      type: 'text',
      maxlength: '6',
      placeholder: 'Party code',
      spellcheck: 'false',
    });
    this.regionSelect = h('select', {
      class: 'ui-item ui-input',
      on: { change: () => void this.refresh() },
    });
    const providerRow = h('div', { class: 'ol-providers' });
    this.signIn.append(
      h('div', { class: 'ol-head', text: 'Sign in to play online' }),
      h('label', { class: 'fe-field' }, h('span', { text: 'Name' }), this.nameInput),
      btn('Play as guest', () => void this.guest(), 'primary'),
      providerRow,
    );
    this.signedIn.append(
      this.who.el,
      this.stats.el,
      h(
        'div',
        { class: 'ol-row' },
        h('label', { class: 'fe-field' }, h('span', { text: 'Region' }), this.regionSelect),
        btn('Quick play', () => void this.quickPlay(), 'primary'),
      ),
      h('div', { class: 'ol-head', text: 'Servers' }),
      this.list.el,
      btn('Refresh', () => void this.refresh()),
      h('div', { class: 'ol-head', text: 'Party' }),
      this.partyBox.el,
      h(
        'div',
        { class: 'ol-row' },
        btn('New party', () => void this.act(() => this.api.createParty())),
        this.codeInput,
        btn(
          'Join party',
          () => void this.act(() => this.api.joinParty(this.codeInput.value.trim())),
        ),
        btn('Leave', () => void this.act(() => this.api.leaveParty())),
      ),
      h('div', { class: 'ol-head', text: 'Host a server' }),
      this.host.el,
      btn('Sign out', () => {
        this.api.signOut();
        this.account = null;
        this.render();
      }),
    );
    this.list.el.addEventListener('click', (e) => {
      const row = (e.target as HTMLElement).closest('[data-server]') as HTMLElement | null;
      if (row) void this.joinServer(row.dataset.server!);
    });

    this.screen = {
      name: 'online',
      root: h(
        'div',
        { class: 'fe-screen fe-online' },
        h('div', { class: 'fe-title', text: 'Play online' }),
        h('div', { class: 'fe-card ol-card' }, this.signIn, this.signedIn, this.msg.el),
      ),
      onShow: () => void this.show(providerRow),
    };
  }

  private note(text: string, bad = false): void {
    this.msg.html(text ? `<span class="${bad ? 'bad' : ''}">${esc(text)}</span>` : '');
  }

  private async show(providerRow: HTMLElement): Promise<void> {
    try {
      const cfg = await this.api.config();
      this.regions = cfg.regions;
      this.providers = cfg.providers;
      providerRow.replaceChildren(
        ...this.providers.map((p) =>
          btn(`Sign in with ${p.label}`, () => void this.provider(p.id)),
        ),
      );
      this.regionSelect.replaceChildren(
        h('option', { value: '', text: 'Any region' }),
        ...this.regions.map((r) => h('option', { value: r, text: REGION_LABEL[r] ?? r })),
      );
    } catch {
      this.note('The online services are not reachable right now.', true);
      return;
    }
    if (this.api.signedIn) await this.loadMe();
    this.render();
    if (this.account) await this.refresh();
    // While this screen is up: the server list and the party (members follow the leader).
    if (this.poll) clearInterval(this.poll);
    this.poll = setInterval(() => {
      if (!this.screen.root.isConnected || this.screen.root.offsetParent === null) {
        clearInterval(this.poll!);
        this.poll = null;
        return;
      }
      if (this.account) void this.pollParty();
    }, 3000);
  }

  private async loadMe(): Promise<void> {
    try {
      const me = await this.api.me();
      this.account = me.account;
      this.party = me.party;
      this.lastPartyMatch = me.party?.match?.at ?? 0;
      this.showStats(me.stats);
    } catch (e) {
      this.account = null;
      this.note(e instanceof Error ? e.message : 'sign-in expired', true);
    }
  }

  private showStats(s: Stats): void {
    const kd = s.deaths ? (s.kills / s.deaths).toFixed(2) : String(s.kills);
    this.stats.html(
      `<span><b>${s.matches}</b> matches</span><span><b>${s.wins}</b> wins</span>` +
        `<span><b>${kd}</b> K/D</span><span><b>${s.captures}</b> caps</span>` +
        `<span><b>${s.midairKills}</b> mid-airs</span><span><b>${hours(s.playSeconds)}</b> played</span>`,
    );
  }

  private render(): void {
    const on = !!this.account;
    this.signIn.classList.toggle('hidden', on);
    this.signedIn.classList.toggle('hidden', !on);
    if (!this.account) return;
    const a = this.account;
    const link =
      a.guest && this.providers.length ? ' · sign in with an account to keep your stats' : '';
    this.who.html(
      `Signed in as <b>${esc(a.name)}</b>${a.guest ? ' <i>guest</i>' : ''}${esc(link)}`,
    );
    this.host.el.replaceChildren(
      a.guest
        ? h('span', {
            class: 'ol-dim',
            text: 'Sign in with an account to host a community server.',
          })
        : btn('Get a server key', () => void this.hostKey()),
    );
    this.renderParty();
  }

  private renderParty(): void {
    const p = this.party;
    if (!p) {
      this.partyBox.html(
        '<span class="ol-dim">Not in a party. Create one and share the code.</span>',
      );
      return;
    }
    const lead = p.leader === this.account?.id;
    this.partyBox.html(
      `Code <b class="ol-codeShow">${esc(p.code)}</b> · ${p.members.length}/${p.max}<br>` +
        p.members.map((m) => `${m.account === p.leader ? '★ ' : ''}${esc(m.name)}`).join(', ') +
        `<br><span class="ol-dim">${lead ? 'You lead: quick play or a server takes the whole party.' : 'The leader picks the match; you follow.'}</span>`,
    );
  }

  private async refresh(): Promise<void> {
    try {
      const r = await this.api.servers(this.regionSelect.value);
      this.servers = r.servers.filter((s) => s.protocol === PROTOCOL_VERSION);
      const old = r.servers.length - this.servers.length;
      this.list.html(
        this.servers.length
          ? `<table><tr><th>Server</th><th>Region</th><th>Map</th><th>Players</th><th></th></tr>` +
              this.servers
                .map(
                  (s) =>
                    `<tr class="ui-item" tabindex="0" data-server="${esc(s.id)}"><td>${esc(s.name)}${s.community ? ` <i>community · ${esc(s.owner)}</i>` : ''}</td>` +
                    `<td>${esc(REGION_LABEL[s.region] ?? s.region)}</td><td>${esc(s.map)}</td>` +
                    `<td>${s.humans}/${s.maxPlayers}${s.bots ? ` <i>+${s.bots} bots</i>` : ''}</td>` +
                    `<td>${s.room > 0 ? 'Join' : 'Full'}</td></tr>`,
                )
                .join('') +
              `</table>`
          : `<span class="ol-dim">No servers listed${old ? ` for this version (${old} on other versions)` : ''}. Quick play starts one.</span>`,
      );
    } catch (e) {
      this.list.html(`<span class="bad">${esc(e instanceof Error ? e.message : 'failed')}</span>`);
    }
  }

  private async pollParty(): Promise<void> {
    try {
      const r = await this.api.party();
      this.party = r.party;
      this.renderParty();
      const m = r.party?.match;
      // The leader started a match: follow (once per placement).
      if (m && m.at > this.lastPartyMatch && r.party!.leader !== this.account?.id) {
        this.lastPartyMatch = m.at;
        this.onJoin({ server: m.server, address: m.address });
      }
    } catch {
      /* next poll */
    }
  }

  private async act(f: () => Promise<unknown>): Promise<void> {
    try {
      await f();
      await this.pollParty();
      this.note('');
    } catch (e) {
      this.note(e instanceof Error ? e.message : 'failed', true);
    }
  }

  private async guest(): Promise<void> {
    try {
      this.account = await this.api.guest(this.nameInput.value.trim());
      await this.loadMe();
      this.render();
      await this.refresh();
    } catch (e) {
      this.note(e instanceof Error ? e.message : 'sign-in failed', true);
    }
  }

  private async provider(id: string): Promise<void> {
    try {
      await this.api.signInWith(id);
    } catch (e) {
      this.note(e instanceof Error ? e.message : 'sign-in failed', true);
    }
  }

  /** A community server key, shown once with the settings that use it. */
  private async hostKey(): Promise<void> {
    try {
      const { key } = await this.api.communityKey(`${this.account?.name ?? 'my'} server`);
      this.host.html(
        `<span class="ol-dim">Shown once: keep it secret. Run the server with these (docs/COMMUNITY_SERVER.md):</span>` +
          `<pre class="ol-key">SERVICES_URL=${esc(this.api.base)}\nSERVICES_KEY=${esc(key)}</pre>`,
      );
    } catch (e) {
      this.note(e instanceof Error ? e.message : 'no key', true);
    }
  }

  private place(p: Placement): void {
    this.lastPartyMatch = Date.now();
    this.onJoin({ server: p.server, address: p.address });
  }

  private async quickPlay(): Promise<void> {
    this.note('Finding a match…');
    try {
      this.place(
        await this.api.quickPlay(PROTOCOL_VERSION, this.regionSelect.value, this.usingPad()),
      );
    } catch (e) {
      this.note(e instanceof Error ? e.message : 'no match', true);
    }
  }

  private async joinServer(id: string): Promise<void> {
    const s = this.servers.find((x) => x.id === id);
    if (!s || s.room <= 0) return this.note('That server is full.', true);
    // A party leader takes the party along through quick play's placement; a plain join is
    // for this player (the party still lands on one team through its tickets).
    this.onJoin({ server: s.id, address: s.address });
  }
}
