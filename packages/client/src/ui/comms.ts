import type { Camera } from 'three';
import { Vector3 } from 'three';
import { QUICK_CHAT, type MarkKind, type QuickKey } from '@spectrum/core';
import { t } from '../i18n/index.js';
import { h } from './framework.js';

/**
 * Team communication (Sprint 9): quick chat, world pings and the command map. Everything is
 * by key or position, never free text, so it needs no moderation and reads in every language.
 */

/** Quick chat: a numbered list while open; 1-9 and 0 pick a line, the key again or Esc closes. */
export class QuickChat {
  readonly el = h('div', { id: 'quick-chat', class: 'hidden' });
  open = false;
  onSend: (key: QuickKey) => void = () => {};

  constructor() {
    this.el.append(
      h('div', { class: 'qc-title', text: t('chat.quick') }),
      ...QUICK_CHAT.map((k, i) =>
        h(
          'div',
          { class: 'qc-row' },
          h('span', { class: 'key', text: String((i + 1) % 10) }),
          h('span', { text: t(`chat.q.${k}` as const) }),
        ),
      ),
    );
    document.body.appendChild(this.el);
  }

  private selected = 0;

  toggle(on = !this.open): void {
    this.open = on;
    this.el.classList.toggle('hidden', !on);
    if (on) this.highlight(0);
  }

  /** Controller: D-pad up moves down the list, D-pad down sends the highlighted line. */
  next(): void {
    this.highlight((this.selected + 1) % QUICK_CHAT.length);
  }

  sendSelected(): void {
    const k = QUICK_CHAT[this.selected];
    if (k) this.onSend(k);
    this.toggle(false);
  }

  private highlight(i: number): void {
    this.selected = i;
    this.el.querySelectorAll('.qc-row').forEach((r, j) => r.classList.toggle('on', j === i));
  }

  /** A key while open: true when used (the game must not see it). */
  key(code: string): boolean {
    if (!this.open) return false;
    if (code === 'Escape') {
      this.toggle(false);
      return true;
    }
    const m = /^(?:Digit|Numpad)(\d)$/.exec(code);
    if (!m) return false;
    const i = (Number(m[1]) + 9) % 10;
    const k = QUICK_CHAT[i];
    if (k) this.onSend(k);
    this.toggle(false);
    return true;
  }
}

/** The text a quick-chat line shows in chat for the reader's language. */
export const quickLine = (key: QuickKey): string => t(`chat.q.${key}` as const);

interface Mark {
  x: number;
  y: number;
  z: number;
  kind: MarkKind;
  from: string;
  at: number;
  el: HTMLElement;
}

const MARK_GLYPH: Record<MarkKind, string> = { here: '◉', enemy: '⚠', danger: '✖' };
const MARK_SECONDS = 8;

/** World pings: a marker over the spot (on screen, compass and map) for a few seconds. */
export class Pings {
  readonly marks: Mark[] = [];
  private readonly root = h('div', { id: 'pings' });
  private readonly v = new Vector3();

  constructor() {
    document.body.appendChild(this.root);
  }

  add(
    x: number,
    y: number,
    z: number,
    kind: MarkKind,
    from: string,
    now = performance.now(),
  ): void {
    // One live ping per player: a new one replaces theirs.
    const old = this.marks.findIndex((m) => m.from === from);
    if (old >= 0) this.marks.splice(old, 1)[0]!.el.remove();
    const el = h(
      'div',
      { class: `ping ping-${kind}` },
      h('div', { class: 'ping-glyph', text: MARK_GLYPH[kind] }),
      h('div', { class: 'ping-label', text: `${t(`ping.${kind}` as const)} · ${from}` }),
      h('div', { class: 'ping-dist' }),
    );
    this.root.appendChild(el);
    this.marks.push({ x, y, z, kind, from, at: now, el });
  }

  /** Place markers on screen; drop old ones. */
  update(camera: Camera, eye: Vector3, w: number, hgt: number, now = performance.now()): void {
    for (let i = this.marks.length - 1; i >= 0; i--) {
      const m = this.marks[i]!;
      const age = (now - m.at) / 1000;
      if (age > MARK_SECONDS) {
        m.el.remove();
        this.marks.splice(i, 1);
        continue;
      }
      this.v.set(m.x, m.y + 2, m.z).project(camera);
      const behind = this.v.z > 1;
      m.el.style.display = behind ? 'none' : '';
      if (behind) continue;
      const x = Math.min(w - 30, Math.max(30, (this.v.x * 0.5 + 0.5) * w));
      const y = Math.min(hgt - 30, Math.max(30, (-this.v.y * 0.5 + 0.5) * hgt));
      m.el.style.transform = `translate(${x.toFixed(0)}px, ${y.toFixed(0)}px)`;
      m.el.style.opacity = String(Math.min(1, (MARK_SECONDS - age) / 1.5));
      const d = Math.hypot(m.x - eye.x, m.y - eye.y, m.z - eye.z);
      (m.el.lastChild as HTMLElement).textContent = `${d.toFixed(0)} m`;
    }
  }

  /** Compass markers for live pings. */
  compass(): { x: number; z: number; glyph: string; color: string }[] {
    return this.marks.map((m) => ({
      x: m.x,
      z: m.z,
      glyph: MARK_GLYPH[m.kind],
      color: m.kind === 'here' ? '#ffffff' : '#ffd23f',
    }));
  }
}

export interface MapIcon {
  x: number;
  z: number;
  color: string;
  glyph?: string;
  /** Radius in px for a dot (glyph empty). */
  r?: number;
}

/**
 * Command map (M): the terrain from above as a shaded relief, with bases, flags, teammates and
 * pings. Clicking pings the spot for the team.
 */
export class CommandMap {
  readonly el = h('div', { id: 'command-map', class: 'hidden' });
  private readonly canvas = h('canvas', { width: '640', height: '640' });
  private readonly relief = document.createElement('canvas');
  private size = 1;
  open = false;
  /** Click on the map: ping (x, z) in world metres; shift-click marks danger. */
  onPing: (x: number, z: number, danger: boolean) => void = () => {};

  constructor() {
    this.el.append(
      h('div', { class: 'cm-title', text: t('map.title') }),
      this.canvas,
      h('div', { class: 'cm-hint', text: t('map.hint') }),
    );
    this.canvas.addEventListener('click', (e) => {
      const r = this.canvas.getBoundingClientRect();
      const u = (e.clientX - r.left) / r.width;
      const v = (e.clientY - r.top) / r.height;
      this.onPing((u - 0.5) * this.size, (v - 0.5) * this.size, e.shiftKey);
    });
    document.body.appendChild(this.el);
  }

  /** Bake the relief for a map: height bands and hill shading from the north-west. */
  setTerrain(size: number, height: (x: number, z: number) => number): void {
    this.size = size;
    const N = 256;
    this.relief.width = this.relief.height = N;
    const ctx = this.relief.getContext('2d');
    if (!ctx) return;
    const img = ctx.createImageData(N, N);
    const hs: number[] = [];
    let lo = Infinity;
    let hi = -Infinity;
    for (let j = 0; j < N; j++)
      for (let i = 0; i < N; i++) {
        const v = height(((i + 0.5) / N - 0.5) * size, ((j + 0.5) / N - 0.5) * size);
        hs.push(v);
        lo = Math.min(lo, v);
        hi = Math.max(hi, v);
      }
    const cell = size / N;
    for (let j = 0; j < N; j++)
      for (let i = 0; i < N; i++) {
        const v = hs[j * N + i]!;
        const dx =
          (hs[j * N + Math.min(N - 1, i + 1)]! - hs[j * N + Math.max(0, i - 1)]!) / (2 * cell);
        const dz =
          (hs[Math.min(N - 1, j + 1) * N + i]! - hs[Math.max(0, j - 1) * N + i]!) / (2 * cell);
        const shade = Math.max(0.35, Math.min(1.25, 0.85 - (dx + dz) * 0.9));
        const tH = (v - lo) / Math.max(1, hi - lo);
        // Palette ramp: valley teal to snow white (render/palette.ts tones).
        const r = (90 + tH * 150) * shade;
        const g = (150 + tH * 95) * shade;
        const b = (170 + tH * 75) * shade;
        const k = (j * N + i) * 4;
        img.data[k] = r;
        img.data[k + 1] = g;
        img.data[k + 2] = b;
        img.data[k + 3] = 255;
      }
    ctx.putImageData(img, 0, 0);
  }

  toggle(on = !this.open): void {
    this.open = on;
    this.el.classList.toggle('hidden', !on);
  }

  draw(icons: readonly MapIcon[], me: { x: number; z: number; yaw: number } | null): void {
    if (!this.open) return;
    const ctx = this.canvas.getContext('2d');
    if (!ctx) return;
    const W = this.canvas.width;
    const px = (x: number) => (x / this.size + 0.5) * W;
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this.relief, 0, 0, W, W);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '900 22px system-ui, sans-serif';
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(27,31,59,0.8)';
    for (const i of icons) {
      const x = px(i.x);
      const y = px(i.z);
      if (i.glyph) {
        ctx.strokeText(i.glyph, x, y);
        ctx.fillStyle = i.color;
        ctx.fillText(i.glyph, x, y);
      } else {
        ctx.beginPath();
        ctx.arc(x, y, i.r ?? 5, 0, Math.PI * 2);
        ctx.fillStyle = i.color;
        ctx.fill();
        ctx.stroke();
      }
    }
    if (me) {
      // Our arrow: yaw 0 looks down -z (north, up on the map).
      const x = px(me.x);
      const y = px(me.z);
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(-me.yaw);
      ctx.beginPath();
      ctx.moveTo(0, -11);
      ctx.lineTo(8, 9);
      ctx.lineTo(0, 4);
      ctx.lineTo(-8, 9);
      ctx.closePath();
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  }
}
