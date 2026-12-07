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

const el = (tag: string, id: string, parent: HTMLElement = document.body) => {
  const e = document.createElement(tag);
  e.id = id;
  parent.appendChild(e);
  return e;
};
const TAU = Math.PI * 2;
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const hex = (team: 0 | 1) => `#${Palette.team[team].getHexString()}`;
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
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
  private bar = el('div', 'match-bar');
  private compass = el('div', 'compass');
  private strip = el('div', 'compass-strip', this.compass);
  private arcs = el('div', 'damage-arcs');
  private toasts = el('div', 'toasts');
  private board = el('div', 'scoreboard');
  private vote = el('div', 'map-vote');
  private prompt = el('div', 'use-prompt');
  private damage: DamageArc[] = [];
  private voteSel = 0;
  private voted = '';
  /** Map id the player voted for (sent by main). */
  onVote: (mapId: string) => void = () => {};

  constructor() {
    this.board.className = 'hidden';
    this.vote.className = 'hidden';
    this.prompt.className = 'hidden';
    this.vote.addEventListener('click', (e) => {
      const m = (e.target as HTMLElement).closest('[data-map]') as HTMLElement | null;
      if (m) this.castVote(m.dataset.map!);
    });
    this.setVisible(false);
  }

  setVisible(v: boolean): void {
    for (const e of [this.bar, this.compass]) e.classList.toggle('hidden', !v);
  }

  /** Top bar: scores, clock, phase, flags and power. */
  updateBar(
    m: MatchMsg | null,
    secondsLeft: number,
    flags: readonly NetFlag[],
    myTeam: 0 | 1,
    names: readonly string[],
  ): void {
    if (!m) {
      this.bar.innerHTML = '';
      return;
    }
    const mm = Math.floor(Math.max(0, secondsLeft) / 60);
    const ss = Math.floor(Math.max(0, secondsLeft) % 60);
    const clock = `${mm}:${String(ss).padStart(2, '0')}`;
    const phase =
      m.phase === 'warmup'
        ? `WARM-UP · ${clock}`
        : m.phase === 'ended'
          ? m.winner === -1 || m.winner === undefined
            ? 'DRAW'
            : `${names[m.winner]!.toUpperCase()} WIN`
          : clock;
    const side = (t: 0 | 1) => {
      const f = flags[t];
      const fs = f ? FLAG_TEXT[f.state] : '';
      const cls = f && f.state !== FlagState.Home ? 'alert' : '';
      return `<div class="mb-team${t === myTeam ? ' mine' : ''}" style="--team:${hex(t)}">
        <div class="mb-name">${names[t]}</div>
        <div class="mb-score">${m.captures[t]}</div>
        <div class="mb-status"><span class="${cls}">⚑ ${fs}</span>
        <span class="${m.power[t] ? '' : 'alert'}">${m.power[t] ? '⚡ power' : '✖ NO POWER'}</span></div>
      </div>`;
    };
    this.bar.innerHTML = `${side(0)}<div class="mb-mid"><div class="mb-clock">${phase}</div>
      <div class="mb-limit">first to ${m.captureLimit}</div></div>${side(1)}`;
  }

  /** Compass strip: ±90° around the view, cardinal points and markers. */
  updateCompass(yaw: number, x: number, z: number, markers: readonly CompassMarker[]): void {
    const W = 460;
    const px = (bearing: number) => W / 2 - (wrap(bearing - yaw) / Math.PI) * W;
    let html = '';
    const cards: [string, number][] = [
      ['N', 0],
      ['NW', TAU / 8],
      ['W', TAU / 4],
      ['SW', (3 * TAU) / 8],
      ['S', Math.PI],
      ['SE', -(3 * TAU) / 8],
      ['E', -TAU / 4],
      ['NE', -TAU / 8],
    ];
    for (const [t, b] of cards) {
      if (Math.abs(wrap(b - yaw)) > Math.PI / 2) continue;
      html += `<span class="cp-card${t.length === 1 ? ' major' : ''}" style="left:${px(b)}px">${t}</span>`;
    }
    for (const m of markers) {
      const b = Math.atan2(-(m.x - x), -(m.z - z));
      const rel = wrap(b - yaw);
      const clamped = Math.max(-Math.PI / 2, Math.min(Math.PI / 2, rel));
      const dist = Math.hypot(m.x - x, m.z - z);
      html += `<span class="cp-mark${clamped !== rel ? ' edge' : ''}" style="left:${px(yaw + clamped)}px;color:${m.color}">${m.glyph}${m.label === false ? '' : `<i>${dist < 1000 ? dist.toFixed(0) : (dist / 1000).toFixed(1) + 'k'}</i>`}</span>`;
    }
    this.strip.innerHTML = html;
  }

  /** Took damage from a world position (or unknown: the whole ring flashes). */
  damagedFrom(bearing: number | null): void {
    const e = document.createElement('div');
    e.className = bearing === null ? 'arc ring' : 'arc';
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
    const t = document.createElement('div');
    t.className = `toast ${cls}`;
    t.innerHTML = html;
    this.toasts.prepend(t);
    while (this.toasts.children.length > 4) this.toasts.lastElementChild!.remove();
    setTimeout(() => t.remove(), 4500);
  }

  /** "E: change loadout" near a station, and similar. Empty hides it. */
  setPrompt(html: string): void {
    this.prompt.classList.toggle('hidden', !html);
    if (html) this.prompt.innerHTML = html;
  }

  showScoreboard(
    show: boolean,
    rows: readonly ScoreRow[],
    roster: ReadonlyMap<number, RosterEntry>,
    me: number,
    names: readonly string[],
    captures: readonly number[],
  ): void {
    this.board.classList.toggle('hidden', !show);
    if (!show) return;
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
        <table><tr><th>Player</th><th>Score</th><th>K/D</th><th>Caps</th><th>Ret</th><th>Rep</th><th>Dest</th><th>Ping</th></tr>${body}</table></div>`;
    });
    this.board.innerHTML = cols.join('');
  }

  /** End of match: map vote (keys 1-n, click, or d-pad + A). */
  showVote(m: MatchMsg | null, pool: readonly string[], mapName: (id: string) => string): void {
    const show = m?.phase === 'ended' && pool.length > 1;
    this.vote.classList.toggle('hidden', !show);
    if (!show) {
      this.voted = '';
      return;
    }
    const votes = m.votes ?? {};
    this.vote.innerHTML =
      `<div class="mv-head">Vote for the next map</div>` +
      pool
        .map(
          (id, i) =>
            `<div class="mv-map${id === this.voted ? ' voted' : ''}${i === this.voteSel ? ' sel' : ''}" data-map="${id}">
            <span class="key">${i + 1}</span> ${esc(mapName(id))} <b>${votes[id] ?? 0}</b></div>`,
        )
        .join('');
  }

  /** Keys while the vote is open; returns true when used. */
  voteKey(code: string, pool: readonly string[]): boolean {
    if (this.vote.classList.contains('hidden')) return false;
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
