import type { PredictionStats } from '@spectrum/core';
import type { Connection } from '../net/connection.js';

/**
 * Network debug overlay (F6, flag debug.Net.Overlay): ping, corrections per
 * minute, loss in both directions, server tick time and bandwidth, plus a
 * 60-second correction sparkline so rubber-banding is visible at a glance.
 */
export class NetOverlay {
  readonly el: HTMLDivElement;
  private history: { t: number; corrections: number }[] = [];
  private spark: number[] = new Array<number>(60).fill(0);
  private lastSec = 0;
  private lastCorrections = 0;

  constructor() {
    this.el = document.createElement('div');
    this.el.id = 'net-overlay';
    this.el.className = 'hidden';
    document.body.appendChild(this.el);
  }

  setVisible(v: boolean): void {
    this.el.classList.toggle('hidden', !v);
  }

  /** Corrections over the last 60 s. */
  correctionsPerMin(stats: PredictionStats | null): number {
    if (!stats) return 0;
    const now = performance.now();
    this.history.push({ t: now, corrections: stats.corrections });
    while (this.history.length > 2 && now - this.history[0]!.t > 60000) this.history.shift();
    const first = this.history[0]!;
    const span = Math.max(1000, now - first.t);
    return ((stats.corrections - first.corrections) * 60000) / span;
  }

  update(
    conn: Connection | null,
    stats: PredictionStats | null,
    extra: { interpTicks: number; projectiles: number; smoothing: boolean; emulated: string },
  ): void {
    const perMin = this.correctionsPerMin(stats);
    const now = performance.now();
    if (stats && now - this.lastSec >= 1000) {
      this.lastSec = now;
      this.spark.push(stats.corrections - this.lastCorrections);
      this.spark.shift();
      this.lastCorrections = stats.corrections;
    }
    if (this.el.classList.contains('hidden')) return;
    if (!conn) {
      this.el.innerHTML = '<b>NET</b> offline';
      return;
    }
    const c = conn.counters;
    const bars = this.spark.map((n) => (n === 0 ? '▁' : n === 1 ? '▄' : '█')).join('');
    const tone = (v: number, warn: number, bad: number) =>
      v >= bad ? 'bad' : v >= warn ? 'warn' : 'ok';
    this.el.innerHTML = `
      <b>NET</b> <span class="muted">F6</span>
      <table>
        <tr><td>ping</td><td class="${tone(conn.rttMs, 120, 200)}">${conn.rttMs.toFixed(0)} ms</td><td class="muted">server sees ${conn.serverRttMs.toFixed(0)}</td></tr>
        <tr><td>corrections</td><td class="${tone(perMin, 3, 10)}">${perMin.toFixed(1)}/min</td><td class="muted">${stats?.corrections ?? 0} total · ${stats?.combatResyncs ?? 0} combat</td></tr>
        <tr><td></td><td colspan="2" class="spark">${bars}</td></tr>
        <tr><td>loss in</td><td class="${tone(c.snapshotLossPct, 2, 5)}">${c.snapshotLossPct.toFixed(1)}%</td><td class="muted">${c.snapshotsPerSec} snapshots/s</td></tr>
        <tr><td>loss out</td><td class="${tone(conn.inputLossPermille / 10, 2, 5)}">${(conn.inputLossPermille / 10).toFixed(1)}%</td><td class="muted">inputs, measured by server</td></tr>
        <tr><td>server tick</td><td class="${tone(conn.serverTickMs, 4, 8)}">${conn.serverTickMs.toFixed(2)} ms</td><td class="muted">p99 · tick ${conn.lastServerTick}</td></tr>
        <tr><td>bandwidth</td><td>${c.kbitInPerSec.toFixed(0)} kbit/s</td><td class="muted">up ${c.kbitOutPerSec.toFixed(0)}</td></tr>
        <tr><td>interp</td><td>${extra.interpTicks.toFixed(1)} ticks</td><td class="muted">${extra.projectiles} projectiles · smoothing ${extra.smoothing ? 'on' : 'off'}</td></tr>
      </table>
      ${extra.emulated ? `<div class="muted">emulating ${extra.emulated}</div>` : ''}`;
  }
}
