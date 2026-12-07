import {
  GhostPlayer,
  GhostRecorder,
  RouteTimer,
  loadDevGhosts,
  type ArmorClass,
  type ArmorMovement,
  type Ghost,
  type InputFrame,
  type LoadedMap,
  type MoveState,
  type MoveWorld,
  type RouteResult,
} from '@spectrum/core';
import { download } from './tuning.js';
import type { ServicesApi, TrialRow } from '../online/services.js';

interface RunRow extends RouteResult {
  armor: ArmorClass;
  at: string;
  tuned: boolean;
}

/**
 * Route timer, run history and ghosts for maps with route checkpoints.
 *
 * A run is recorded from the moment the player spawns (R) to the finish.
 * The best run per line and armor is kept as a ghost (9 bytes per tick) in
 * localStorage, and races you on your next attempt from the same spawn.
 * History exports as CSV for the tuning sheet; ghosts export/import as JSON.
 */
export class RoutePanel {
  readonly timer: RouteTimer;
  readonly el: HTMLDivElement;
  ghostEnabled = true;
  ghost: GhostPlayer | null = null;
  private recorder: GhostRecorder | null = null;
  private runs: RunRow[];
  private readonly key: string;
  private readonly clockEl: HTMLDivElement;
  private readonly listEl: HTMLDivElement;
  private flash = 0;
  /** Developer ghosts for this course: raced until you have a ghost of your own. */
  private devGhosts: Ghost[] = [];
  /** Online leaderboard (when the services are configured). */
  services: ServicesApi | null = null;
  private board: TrialRow[] = [];
  private boardNote = '';

  constructor(
    private readonly map: LoadedMap,
    private readonly world: MoveWorld,
    private readonly tickRate: number,
  ) {
    this.timer = new RouteTimer(map.def, tickRate);
    this.key = `spectrum.runs.${map.def.id}`;
    this.runs = this.load<RunRow[]>(this.key, []);
    this.el = document.createElement('div');
    this.el.id = 'route';
    this.clockEl = document.createElement('div');
    this.clockEl.className = 'route-clock';
    this.listEl = document.createElement('div');
    this.listEl.className = 'route-list';
    const row = document.createElement('div');
    row.className = 'route-buttons';
    const btn = (t: string, fn: () => void) => {
      const b = document.createElement('button');
      b.textContent = t;
      b.onclick = fn;
      row.appendChild(b);
    };
    btn('Export CSV', () => this.exportCsv());
    btn('Export best ghost', () => this.exportGhost());
    btn('Import ghost', () => this.importGhost());
    btn('Clear', () => {
      this.runs = [];
      localStorage.removeItem(this.key);
      for (const k of Object.keys(localStorage))
        if (k.startsWith(`${this.key}.ghost.`)) localStorage.removeItem(k);
      this.render();
    });
    this.el.append(this.clockEl, this.listEl, row);
    document.body.appendChild(this.el);
    void loadDevGhosts(map.def.id).then((g) => (this.devGhosts = g));
    this.render();
  }

  /** Start a fresh attempt from a spawn state (respawn). */
  begin(armor: ArmorClass, params: ArmorMovement, start: MoveState): void {
    this.timer.reset();
    this.recorder = new GhostRecorder(this.map.def.id, armor, params, this.tickRate, start);
    const best = this.ghostEnabled ? (this.bestGhost(armor) ?? this.devGhost()) : null;
    this.ghost = best ? new GhostPlayer(best, this.world) : null;
  }

  /** The fastest developer ghost (any line; a ghost carries its own movement). */
  private devGhost(): Ghost | null {
    let best: Ghost | null = null;
    for (const g of this.devGhosts)
      if (!best || (g.timeSec ?? Infinity) < (best.timeSec ?? Infinity)) best = g;
    return best;
  }

  /** Fetch the online leaderboard (call when the course loads and after posting a run). */
  refreshBoard(): void {
    const svc = this.services;
    if (!svc) return;
    svc
      .trialBoard(this.map.def.id)
      .then((b) => {
        this.board = b.rows;
        this.render();
      })
      .catch(() => {});
  }

  private submit(g: Ghost): void {
    const svc = this.services;
    if (!svc?.signedIn) return;
    svc
      .submitTrial(this.map.def.id, g)
      .then((r) => {
        this.boardNote = r.improved
          ? `New best ${r.best.toFixed(2)} s · #${r.rank} on the leaderboard`
          : `Best stays ${r.best.toFixed(2)} s · #${r.rank}`;
        this.refreshBoard();
      })
      .catch((e: Error) => {
        this.boardNote = e.message;
        this.render();
      });
  }

  /** Per simulation tick, after the player stepped. */
  tick(input: InputFrame, s: MoveState, speed: number, armor: ArmorClass, tuned: boolean): void {
    this.recorder?.push(input);
    this.ghost?.step();
    const r = this.timer.update(s.px, s.pz, speed);
    if (r) this.finish(r, armor, tuned);
  }

  private finish(r: RouteResult, armor: ArmorClass, tuned: boolean): void {
    const row: RunRow = { ...r, armor, at: new Date().toISOString(), tuned };
    this.runs.push(row);
    localStorage.setItem(this.key, JSON.stringify(this.runs.slice(-200)));
    if (this.recorder && !tuned && r.route !== 'mixed' && r.route !== 'unknown') {
      const prev = this.bestGhostFor(armor, r.route);
      if (!prev || (prev.timeSec ?? Infinity) > r.timeSec) {
        const g = this.recorder.finish({ label: `${r.route} ${armor}`, timeSec: r.timeSec });
        localStorage.setItem(this.ghostKey(armor, r.route), JSON.stringify(g));
        this.submit(g);
      }
    }
    this.recorder = null;
    this.flash = 3;
    this.render();
  }

  /** Per frame. */
  update(dt: number): void {
    this.flash = Math.max(0, this.flash - dt);
    const t = this.timer;
    let text: string;
    if (t.phase === 'ready') text = 'Leave the start ring to begin · R restarts';
    else if (t.phase === 'running')
      text = `${t.elapsedSec.toFixed(2)} s${t.gates.length ? ' · ' + t.gates.join(' › ') : ''}`;
    else text = `${t.result!.route}: ${t.result!.timeSec.toFixed(2)} s · R to go again`;
    this.clockEl.textContent = text;
    this.clockEl.classList.toggle('flash', this.flash > 0);
  }

  private render(): void {
    const best = new Map<string, RunRow>();
    for (const r of this.runs) {
      if (r.tuned) continue;
      const k = `${r.route}/${r.armor}`;
      if (!best.has(k) || best.get(k)!.timeSec > r.timeSec) best.set(k, r);
    }
    const last = this.runs.slice(-5).reverse();
    this.listEl.innerHTML =
      '<b>Best</b><br>' +
      ([...best.values()]
        .sort((a, b) => a.timeSec - b.timeSec)
        .map(
          (r) =>
            `${r.route} · ${r.armor} · ${r.timeSec.toFixed(2)} s · ${(r.maxSpeed * 3.6).toFixed(0)} km/h`,
        )
        .join('<br>') || '<span class="muted">no runs yet</span>') +
      (last.length
        ? '<br><b>Recent</b><br>' +
          last
            .map(
              (r) =>
                `${r.route} · ${r.armor} · ${r.timeSec.toFixed(2)} s${r.tuned ? ' (tuned)' : ''}`,
            )
            .join('<br>')
        : '') +
      (this.services
        ? '<br><b>Leaderboard</b><br>' +
          (this.board
            .slice(0, 5)
            .map(
              (r, i) =>
                `${i + 1}. ${esc(r.name)} · ${r.route} · ${r.armor} · ${r.timeSec.toFixed(2)} s`,
            )
            .join('<br>') || '<span class="muted">no times yet</span>') +
          (this.boardNote ? `<br><i>${esc(this.boardNote)}</i>` : '') +
          (this.services.signedIn ? '' : '<br><span class="muted">sign in to post times</span>')
        : '');
  }

  private ghostKey(armor: ArmorClass, route: string): string {
    return `${this.key}.ghost.${route}.${armor}`;
  }

  private bestGhostFor(armor: ArmorClass, route: string): Ghost | null {
    return this.load<Ghost | null>(this.ghostKey(armor, route), null);
  }

  /** Fastest stored ghost for this armor on any line. */
  bestGhost(armor: ArmorClass): Ghost | null {
    let best: Ghost | null = null;
    for (const r of this.map.def.routes ?? []) {
      const g = this.bestGhostFor(armor, r.name);
      if (g && (!best || (g.timeSec ?? Infinity) < (best.timeSec ?? Infinity))) best = g;
    }
    return best;
  }

  private exportCsv(): void {
    const head = 'at,armor,route,time_s,ticks,max_kmh,gates,tuned';
    const rows = this.runs.map(
      (r) =>
        `${r.at},${r.armor},${r.route},${r.timeSec.toFixed(3)},${r.ticks},${(r.maxSpeed * 3.6).toFixed(1)},${r.gates.join('|')},${r.tuned}`,
    );
    download(`route-times-${this.map.def.id}.csv`, [head, ...rows].join('\n') + '\n', 'text/csv');
  }

  private exportGhost(): void {
    let best: Ghost | null = null;
    for (const a of ['Light', 'Medium', 'Heavy'] as const) {
      const g = this.bestGhost(a);
      if (g && (!best || (g.timeSec ?? Infinity) < (best.timeSec ?? Infinity))) best = g;
    }
    if (!best) return alert('No ghost recorded yet: finish a run first.');
    download(
      `ghost-${best.mapId}-${(best.label ?? 'run').replace(/\s+/g, '-')}.json`,
      JSON.stringify(best),
    );
  }

  private importGhost(): void {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'application/json,.json';
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return;
      try {
        const g = JSON.parse(await file.text()) as Ghost;
        if (g.version !== 1 || g.mapId !== this.map.def.id)
          throw new Error('ghost is for another map or version');
        new GhostPlayer(g, this.world); // validates the input stream
        const route = (g.label ?? '').split(' ')[0] || 'Imported';
        localStorage.setItem(this.ghostKey(g.armor, route), JSON.stringify(g));
        alert(
          `Ghost loaded: ${g.label ?? route} (${g.timeSec?.toFixed(2) ?? '?'} s). Respawn with R to race it.`,
        );
      } catch (e) {
        alert(`Could not load ghost: ${String(e)}`);
      }
    };
    input.click();
  }

  private load<T>(key: string, fallback: T): T {
    try {
      const v = localStorage.getItem(key);
      return v ? (JSON.parse(v) as T) : fallback;
    } catch {
      return fallback;
    }
  }
}

const esc = (t: string) =>
  t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
