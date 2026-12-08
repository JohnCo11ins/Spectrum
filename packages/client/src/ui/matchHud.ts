import { t as tr } from '../i18n/index.js';
import {
  FlagState,
  StructureKind,
  type MatchMsg,
  type NetFlag,
  type NetStructure,
  type RosterEntry,
  type ScoreRow,
} from '@spectrum/core';
import { Palette } from '../render/palette.js';
import { Bound, Pool, bind, esc, h } from './framework.js';

const el = (id: string, parent: HTMLElement = document.body) => {
  const e = h('div', { id });
  parent.appendChild(e);
  return e;
};
const TAU = Math.PI * 2;
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const hex = (team: 0 | 1) => `#${Palette.team[team].getHexString()}`;
const FLAG_TEXT = ['home', 'TAKEN', 'dropped'];

export interface CompassMarker {
  x: number;
  z: number;
  /** Short glyph and CSS colour. */
  glyph: string;
  color: string;
  /** Show the distance under the glyph (default true). */
  label?: boolean;
}

/** One team's side of the match bar, bound once. */
class TeamSide {
  readonly root: HTMLElement;
  readonly name = bind(h('div', { class: 'mb-name' }));
  readonly score = bind(h('div', { class: 'mb-score' }));
  readonly flag = bind(h('span'));
  readonly power = bind(h('span'));
  readonly bound: Bound;

  constructor(team: 0 | 1) {
    this.root = h(
      'div',
      { class: 'mb-team', style: { '--team': hex(team) } },
      this.name.el,
      this.score.el,
      h('div', { class: 'mb-status' }, this.flag.el, ' ', this.power.el),
    );
    this.root.style.setProperty('--team', hex(team));
    this.bound = bind(this.root);
  }
}

const CARDINALS: [string, number][] = [
  ['N', 0],
  ['NW', TAU / 8],
  ['W', TAU / 4],
  ['SW', (3 * TAU) / 8],
  ['S', Math.PI],
  ['SE', -(3 * TAU) / 8],
  ['E', -TAU / 4],
  ['NE', -TAU / 8],
];

interface DamageArc {
  el: HTMLElement;
  bearing: number;
  t: number;
}

/**
 * Match HUD (HUD v1, with combatHud for health and weapons): team scores,
 * match clock and phase, flag and generator status per team, a compass with
 * flag and base markers, damage direction arcs, event toasts, the scoreboard
 * (Tab / controller Back) and the end-of-match map vote.
 */
export class MatchHud {
  private barEl = el('match-bar');
  private bar = bind(this.barEl);
  private sides = [new TeamSide(0), new TeamSide(1)] as const;
  private clock = bind(h('div', { class: 'mb-clock' }));
  private limit = bind(h('div', { class: 'mb-limit' }));
  private compassEl = el('compass');
  private compass = bind(this.compassEl);
  private strip = el('compass-strip', this.compassEl);
  private cards = CARDINALS.map(([t]) => {
    const e = h('span', { class: `cp-card${t.length === 1 ? ' major' : ''}`, text: t });
    this.strip.appendChild(e);
    return bind(e);
  });
  private marks = new Pool(this.strip, () => {
    const glyph = h('span');
    const dist = h('i');
    return {
      root: h('span', { class: 'cp-mark' }, glyph, dist),
      data: { glyph: bind(glyph), dist: bind(dist) },
    };
  });
  private arcs = el('damage-arcs');
  private toasts = el('toasts');
  /** Arena: the current round and its state (null on CTF maps). */
  arena: { round: number; state: 'freeze' | 'live' | 'end' } | null = null;
  private board = bind(el('scoreboard'));
  private boardT = 0;
  private vote = bind(el('map-vote'));
  private prompt = bind(el('use-prompt'));
  private damage: DamageArc[] = [];
  private voteSel = 0;
  private voted = '';
  /** Map id the player voted for (sent by main). */
  onVote: (mapId: string) => void = () => {};

  constructor() {
    this.barEl.append(
      this.sides[0].root,
      h('div', { class: 'mb-mid' }, this.clock.el, this.limit.el),
      this.sides[1].root,
    );
    this.board.show(false);
    this.vote.show(false);
    this.prompt.show(false);
    this.vote.el.addEventListener('click', (e) => {
      const m = (e.target as HTMLElement).closest('[data-map]') as HTMLElement | null;
      if (m) this.castVote(m.dataset.map!);
    });
    this.setVisible(false);
  }

  setVisible(v: boolean): void {
    this.bar.show(v);
    this.compass.show(v);
  }

  /** Top bar: scores, clock, phase, flags and power. */
  updateBar(
    m: MatchMsg | null,
    secondsLeft: number,
    flags: readonly NetFlag[],
    myTeam: 0 | 1,
    names: readonly string[],
  ): void {
    this.bar.cls('empty', !m);
    if (!m) return;
    const mm = Math.floor(Math.max(0, secondsLeft) / 60);
    const ss = Math.floor(Math.max(0, secondsLeft) % 60);
    const clock = `${mm}:${String(ss).padStart(2, '0')}`;
    this.clock.text(
      m.phase === 'warmup'
        ? `WARM-UP · ${clock}`
        : m.phase === 'ended'
          ? m.winner === -1 || m.winner === undefined
            ? 'DRAW'
            : `${names[m.winner]!.toUpperCase()} WIN`
          : this.arena && this.arena.round > 0
            ? `R${this.arena.round}${this.arena.state === 'freeze' ? ` · ${tr('arena.getReady')}` : ''} · ${clock}`
            : clock,
    );
    this.limit.text(`first to ${m.captureLimit}${this.arena ? ' rounds' : ''}`);
    for (const t of [0, 1] as const) {
      const side = this.sides[t];
      const f = flags[t];
      side.bound.cls('mine', t === myTeam);
      side.name.text(names[t] ?? '');
      side.score.text(m.captures[t] ?? 0);
      if (this.arena) {
        // No flags or generators in Arena.
        side.flag.text('').cls('alert', false);
        side.power.text('').cls('alert', false);
        continue;
      }
      side.flag
        .text(`🥚 ${f ? FLAG_TEXT[f.state] : ''}`)
        .cls('alert', !!f && f.state !== FlagState.Home);
      side.power.text(m.power[t] ? '⚡ power' : '✖ NO POWER').cls('alert', !m.power[t]);
    }
  }

  /** Compass strip: ±90° around the view, cardinal points and markers. */
  updateCompass(yaw: number, x: number, z: number, markers: readonly CompassMarker[]): void {
    const W = 460;
    const px = (bearing: number) => W / 2 - (wrap(bearing - yaw) / Math.PI) * W;
    CARDINALS.forEach(([, b], i) => {
      const on = Math.abs(wrap(b - yaw)) <= Math.PI / 2;
      this.cards[i]!.show(on);
      if (on) this.cards[i]!.style('left', `${px(b).toFixed(0)}px`);
    });
    const items = this.marks.use(markers.length);
    markers.forEach((m, i) => {
      const { root, data } = items[i]!;
      const b = Math.atan2(-(m.x - x), -(m.z - z));
      const rel = wrap(b - yaw);
      const clamped = Math.max(-Math.PI / 2, Math.min(Math.PI / 2, rel));
      const dist = Math.hypot(m.x - x, m.z - z);
      root
        .cls('edge', clamped !== rel)
        .style('left', `${px(yaw + clamped).toFixed(0)}px`)
        .style('color', m.color);
      data.glyph.text(m.glyph);
      data.dist.text(
        m.label === false ? '' : dist < 1000 ? dist.toFixed(0) : `${(dist / 1000).toFixed(1)}k`,
      );
    });
  }

  /** Took damage from a world position (or unknown: the whole ring flashes). */
  damagedFrom(bearing: number | null): void {
    const e = h('div', { class: bearing === null ? 'arc ring' : 'arc' });
    this.arcs.appendChild(e);
    this.damage.push({ el: e, bearing: bearing ?? 0, t: 1 });
    while (this.damage.length > 6) this.damage.shift()!.el.remove();
  }

  updateDamage(dt: number, yaw: number): void {
    for (let i = this.damage.length - 1; i >= 0; i--) {
      const d = this.damage[i]!;
      d.t -= dt * 0.9;
      if (d.t <= 0) {
        d.el.remove();
        this.damage.splice(i, 1);
        continue;
      }
      // 0 = straight ahead; positive = clockwise on screen.
      const rel = -wrap(d.bearing - yaw);
      d.el.style.transform = `translate(-50%, -50%) rotate(${rel}rad)`;
      d.el.style.opacity = String(Math.min(1, d.t * 1.5));
    }
  }

  toast(html: string, cls = ''): void {
    const t = h('div', { class: `toast ${cls}`, html });
    this.toasts.prepend(t);
    while (this.toasts.children.length > 4) this.toasts.lastElementChild!.remove();
    setTimeout(() => t.remove(), 4500);
  }

  /** "E: change loadout" near a station, and similar. Empty hides it. */
  setPrompt(html: string): void {
    this.prompt.show(!!html);
    if (html) this.prompt.html(html);
  }

  showScoreboard(
    show: boolean,
    rows: readonly ScoreRow[],
    roster: ReadonlyMap<number, RosterEntry>,
    me: number,
    names: readonly string[],
    captures: readonly number[],
  ): void {
    this.board.show(show);
    if (!show) {
      this.boardT = 0;
      return;
    }
    // The table changes a few times a second at most: rebuild at 4 Hz.
    const now = performance.now();
    if (now - this.boardT < 250) return;
    this.boardT = now;
    const cols = ([0, 1] as const).map((t) => {
      const mine = rows
        .filter((r) => roster.get(r.id)?.team === t)
        .sort((a, b) => b.score - a.score);
      const body = mine
        .map(
          (r) =>
            `<tr class="${r.id === me ? 'me' : ''}"><td>${esc(roster.get(r.id)?.name ?? `#${r.id}`)}${r.bot ? ' <i>bot</i>' : ''}</td>
            <td>${r.score}</td><td>${r.kills}/${r.deaths}</td><td>${r.captures}</td><td>${r.returns}</td>
            <td>${r.repairs}</td><td>${r.destroys}</td><td>${r.bot ? '-' : r.ping}</td></tr>`,
        )
        .join('');
      return `<div class="sb-team" style="--team:${hex(t)}"><div class="sb-head">${names[t]} <b>${captures[t] ?? 0}</b></div>
        <table><tr><th>Player</th><th>Score</th><th>K/D</th><th>${this.arena ? tr('arena.rounds') : 'Caps'}</th><th>Ret</th><th>Rep</th><th>Dest</th><th>Ping</th></tr>${body}</table></div>`;
    });
    this.board.html(cols.join(''));
  }

  /** End of match: map vote (keys 1-n, click, or d-pad + A). */
  showVote(m: MatchMsg | null, pool: readonly string[], mapName: (id: string) => string): void {
    const show = m?.phase === 'ended' && pool.length > 1;
    this.vote.show(show);
    if (!show) {
      this.voted = '';
      return;
    }
    const votes = m.votes ?? {};
    this.vote.html(
      `<div class="mv-head">Vote for the next map</div>` +
        pool
          .map(
            (id, i) =>
              `<div class="mv-map${id === this.voted ? ' voted' : ''}${i === this.voteSel ? ' sel' : ''}" data-map="${id}">
            <span class="key">${i + 1}</span> ${esc(mapName(id))} <b>${votes[id] ?? 0}</b></div>`,
          )
          .join(''),
    );
  }

  /** Keys while the vote is open; returns true when used. */
  voteKey(code: string, pool: readonly string[]): boolean {
    if (!this.vote.visible) return false;
    const n = /^Digit(\d)$/.exec(code);
    if (n) {
      const id = pool[Number(n[1]) - 1];
      if (id) this.castVote(id);
      return !!id;
    }
    if (code === 'Pad12' || code === 'ArrowUp')
      this.voteSel = (this.voteSel + pool.length - 1) % pool.length;
    else if (code === 'Pad13' || code === 'ArrowDown')
      this.voteSel = (this.voteSel + 1) % pool.length;
    else if (code === 'Pad0' || code === 'Enter') this.castVote(pool[this.voteSel]!);
    else return false;
    return true;
  }

  private castVote(id: string): void {
    this.voted = id;
    this.onVote(id);
  }

  /** Markers for the compass from the flags and our generator. */
  static markers(
    flags: readonly NetFlag[],
    structures: readonly NetStructure[],
    myTeam: 0 | 1,
  ): CompassMarker[] {
    const out: CompassMarker[] = [];
    for (const f of flags) {
      out.push({
        x: f.x,
        z: f.z,
        glyph: f.team === myTeam ? '⚑' : '⚐',
        color: hex(f.team),
      });
    }
    for (const s of structures) {
      if (s.kind !== StructureKind.Generator) continue;
      out.push({
        x: s.x,
        z: s.z,
        glyph: s.online ? '◆' : '◇',
        color: s.team === myTeam ? hex(s.team) : '#ffffff',
        label: false,
      });
    }
    return out;
  }
}
