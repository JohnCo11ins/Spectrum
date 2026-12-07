/**
 * Test range damage meter (Sprint 8): the last hit, damage over the last five seconds and the
 * total, from the server's hit events. Shown only on range servers (welcome.range).
 */
import { WEAPON_NAMES } from '@spectrum/core';
import { Bound, esc, h } from './framework.js';

const WINDOW_MS = 5000;

export class RangeHud {
  readonly el = new Bound(h('div', { id: 'hud-range', class: 'hidden' }));
  private hits: { at: number; dmg: number }[] = [];
  private total = 0;
  private kills = 0;
  private last = '';
  private on = false;

  show(on: boolean): void {
    this.on = on;
    this.el.show(on);
    if (on) this.render();
  }

  hit(dmg: number, weapon: number, victim: string, direct: boolean, midair: boolean): void {
    if (!this.on) return;
    this.hits.push({ at: performance.now(), dmg });
    this.total += dmg;
    const w = WEAPON_NAMES[weapon] ?? `weapon ${weapon}`;
    const tags = [direct ? 'direct' : 'splash', midair ? 'mid-air' : ''].filter(Boolean).join(', ');
    this.last = `<b>${dmg.toFixed(0)}</b> on ${esc(victim)} · ${esc(w)} (${tags})`;
    this.render();
  }

  kill(): void {
    if (!this.on) return;
    this.kills++;
    this.render();
  }

  reset(): void {
    this.hits = [];
    this.total = 0;
    this.kills = 0;
    this.last = '';
    this.render();
  }

  /** Call a few times a second (the five-second window slides). */
  update(): void {
    if (this.on) this.render();
  }

  private render(): void {
    const now = performance.now();
    this.hits = this.hits.filter((x) => now - x.at < WINDOW_MS);
    const recent = this.hits.reduce((a, x) => a + x.dmg, 0);
    this.el.html(
      `<div class="rg-title">Test range</div>` +
        `<div>Last hit: ${this.last || '—'}</div>` +
        `<div>Last 5 s: <b>${recent.toFixed(0)}</b> (${(recent / 5).toFixed(0)}/s) · total <b>${this.total.toFixed(0)}</b> · kills <b>${this.kills}</b></div>` +
        `<div class="rg-keys"><span class="key">B</span> loadout · Launch Pad for vehicles · <span class="key">F8</span> reset meter</div>`,
    );
  }
}
