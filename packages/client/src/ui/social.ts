/**
 * Social HUD and menus (Sprint 8): the chat feed and input, the vote-kick banner, the voice
 * speaking strip and the Players screen (mute, report, vote kick). main.ts sends the messages.
 */
import {
  CHAT_MAX,
  REPORT_REASONS,
  type ChatOutMsg,
  type ReportReason,
  type RosterEntry,
  type VoteKickStateMsg,
} from '@spectrum/core';
import { Bound, esc, h, type Screen } from './framework.js';

const FEED_LINES = 7;
const FEED_SECONDS = 12;

const REASON_LABEL: Record<ReportReason, string> = {
  cheating: 'Cheating',
  abuse: 'Abusive chat or voice',
  griefing: 'Griefing the team',
  name: 'Offensive name',
};

/** Who's who, from the roster (the chat feed and the Players screen read names from here). */
export interface SocialPeople {
  me(): number;
  roster(): ReadonlyMap<number, RosterEntry>;
}

/** Players this player has muted, for chat and voice (kept for the session). */
export class Mutes {
  private readonly ids = new Set<number>();
  onChange: (id: number, muted: boolean) => void = () => {};
  has(id: number): boolean {
    return this.ids.has(id);
  }
  toggle(id: number): void {
    const on = !this.ids.has(id);
    if (on) this.ids.add(id);
    else this.ids.delete(id);
    this.onChange(id, on);
  }
}

export class ChatBox {
  readonly root = h('div', { id: 'hud-chat' });
  private readonly feed = h('div', { class: 'chat-feed' });
  private readonly input: HTMLInputElement;
  private readonly label = new Bound(h('span', { class: 'chat-label' }));
  private readonly row = h('div', { class: 'chat-row hidden' });
  private team = false;
  /** Lines received, newest last (the feed shows the recent ones). */
  readonly lines: { at: number; html: string }[] = [];
  onSend: (text: string, team: boolean) => void = () => {};
  /** The input closed (main.ts takes the mouse back). */
  onClose: () => void = () => {};

  constructor(
    private readonly people: SocialPeople,
    private readonly mutes: Mutes,
  ) {
    this.input = h('input', {
      class: 'chat-input',
      type: 'text',
      maxlength: String(CHAT_MAX),
      spellcheck: 'false',
      autocomplete: 'off',
    });
    this.input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.code === 'Enter' || e.code === 'NumpadEnter') {
        const text = this.input.value.trim();
        if (text) this.onSend(text, this.team);
        this.close();
        e.preventDefault();
      } else if (e.code === 'Escape') {
        this.close();
        e.preventDefault();
      }
    });
    this.input.addEventListener('blur', () => this.close());
    this.row.append(this.label.el, this.input);
    this.root.append(this.feed, this.row);
  }

  get typing(): boolean {
    return !this.row.classList.contains('hidden');
  }

  open(team: boolean): void {
    this.team = team;
    this.label.text(team ? 'Team:' : 'All:');
    this.row.classList.toggle('team', team);
    this.row.classList.remove('hidden');
    this.input.value = '';
    this.input.focus();
    this.root.classList.add('active');
  }

  close(): void {
    if (!this.typing) return;
    this.row.classList.add('hidden');
    this.root.classList.remove('active');
    this.input.blur();
    this.onClose();
  }

  add(m: ChatOutMsg): void {
    if (m.from >= 0 && this.mutes.has(m.from)) return;
    const who = this.people.roster().get(m.from);
    // from -1: the server admin.
    const name = m.from < 0 ? 'Server' : (who?.name ?? `#${m.from}`);
    const cls = who ? `team${who.team}` : '';
    this.note(
      `${m.team ? '<i>(team)</i> ' : ''}<b class="${cls}">${esc(name)}</b>: ${esc(m.text)}`,
    );
  }

  /** A system line (votes, refusals). */
  note(html: string): void {
    this.lines.push({ at: performance.now(), html });
    if (this.lines.length > 50) this.lines.shift();
    this.render();
  }

  private shown = '';
  /** Call a few times a second: old lines fade out unless the input is open. */
  update(): void {
    this.render();
  }

  private render(): void {
    const now = performance.now();
    const recent = this.lines
      .slice(-FEED_LINES)
      .filter((l) => this.typing || now - l.at < FEED_SECONDS * 1000);
    const html = recent.map((l) => `<div>${l.html}</div>`).join('');
    if (html !== this.shown) {
      this.feed.innerHTML = html;
      this.shown = html;
    }
  }
}

/** The vote-kick banner: who, the count, time left and the keys. */
export class VoteBanner {
  readonly el = new Bound(h('div', { id: 'hud-vote', class: 'hidden' }));
  private state: VoteKickStateMsg | null = null;
  private endsAt = 0;
  voted = false;

  constructor(private readonly people: SocialPeople) {}

  get open(): VoteKickStateMsg | null {
    return this.state;
  }

  set(m: VoteKickStateMsg): void {
    if (m.target < 0) {
      this.state = null;
      this.voted = false;
      this.el.show(false);
      return;
    }
    if (this.state?.target !== m.target) this.voted = m.by === this.people.me();
    this.state = m;
    this.endsAt = performance.now() + m.left * 1000;
    this.update();
  }

  update(): void {
    const s = this.state;
    if (!s) return;
    const left = Math.max(0, Math.ceil((this.endsAt - performance.now()) / 1000));
    const target = s.target === this.people.me();
    const name = this.people.roster().get(s.target)?.name ?? `#${s.target}`;
    this.el
      .html(
        target
          ? `Your team is voting to remove you · ${s.yes}/${s.needed} · ${left} s`
          : `Remove <b>${esc(name)}</b>? ${s.yes}/${s.needed} yes · ${left} s` +
              (this.voted
                ? ' · voted'
                : ' · <span class="key">F9</span> yes <span class="key">F10</span> no'),
      )
      .show(true);
  }
}

/** Who on the team is talking right now. */
export class SpeakingStrip {
  readonly el = new Bound(h('div', { id: 'hud-speaking' }));
  constructor(private readonly people: SocialPeople) {}
  update(ids: ReadonlySet<number>, meTalking: boolean): void {
    const names = [...ids].map((id) => this.people.roster().get(id)?.name ?? `#${id}`);
    if (meTalking) names.unshift('You');
    this.el.html(names.map((n) => `<div>🔊 ${esc(n)}</div>`).join(''));
  }
}

/** Pause → Players: everyone in the match, with mute, report and vote kick. */
export class PlayersScreen {
  readonly screen: Screen;
  private readonly list = h('div', { class: 'pl-list' });
  private readonly msg = new Bound(h('div', { class: 'fe-status' }));
  onReport: (id: number, reason: ReportReason) => void = () => {};
  onVoteKick: (id: number) => void = () => {};
  onBack: () => void = () => {};

  constructor(
    private readonly people: SocialPeople,
    private readonly mutes: Mutes,
  ) {
    this.screen = {
      name: 'players',
      root: h(
        'div',
        { class: 'fe-screen' },
        h(
          'div',
          { class: 'fe-card wide' },
          h('div', { class: 'fe-title', text: 'Players' }),
          h('p', {
            class: 'fe-note',
            text: 'Mute hides chat and voice from a player. Reports go to moderators with a replay of the match. A vote kick needs most of your team and keeps the player off this server for 15 minutes.',
          }),
          this.list,
          this.msg.el,
          h('button', {
            class: 'ui-item ui-btn',
            text: 'Back',
            on: { click: () => this.onBack() },
          }),
        ),
      ),
      onShow: () => this.render(),
    };
  }

  note(text: string, bad = false): void {
    this.msg.text(text).cls('bad', bad);
  }

  render(): void {
    const me = this.people.me();
    const roster = this.people.roster();
    const myTeam = roster.get(me)?.team;
    const rows = [...roster.values()]
      .filter((p) => p.id !== me && !p.bot)
      .sort((a, b) => a.team - b.team || a.name.localeCompare(b.name));
    this.list.replaceChildren(
      ...(rows.length
        ? rows.map((p) => this.row(p, p.team === myTeam))
        : [h('div', { class: 'ol-dim', text: 'No other people in this match yet.' })]),
    );
  }

  private row(p: RosterEntry, mate: boolean): HTMLElement {
    const reason = h(
      'select',
      { class: 'ui-item ui-select', 'aria-label': `Report ${p.name}` },
      h('option', { value: '', text: 'Report…' }),
      ...REPORT_REASONS.map((r) => h('option', { value: r, text: REASON_LABEL[r] })),
    );
    reason.addEventListener('change', () => {
      if (!reason.value) return;
      this.onReport(p.id, reason.value as ReportReason);
      reason.value = '';
      reason.disabled = true;
    });
    const mute = h('button', {
      class: 'ui-item ui-btn small',
      text: this.mutes.has(p.id) ? 'Unmute' : 'Mute',
      on: {
        click: () => {
          this.mutes.toggle(p.id);
          mute.textContent = this.mutes.has(p.id) ? 'Unmute' : 'Mute';
        },
      },
    });
    return h(
      'div',
      { class: `pl-row team${p.team}`, data: { player: String(p.id) } },
      h('span', { class: 'pl-name', text: p.name }),
      mute,
      reason,
      mate
        ? h('button', {
            class: 'ui-item ui-btn small',
            text: 'Vote kick',
            on: { click: () => this.onVoteKick(p.id) },
          })
        : null,
    );
  }
}
