/**
 * UI framework (Sprint 5): the small layer every HUD widget and menu screen is
 * built on.
 *
 * - `h()` builds DOM once, with typed attributes and children.
 * - `Bound` wraps an element and caches what it last wrote, so per-frame HUD
 *   updates touch the DOM only when a value changes (no innerHTML per frame,
 *   no layout thrash).
 * - `Pool` keeps a set of reusable child elements (compass marks, rows).
 * - `ScreenStack` runs full-screen menus (main menu, settings, pause): one is
 *   on top, it takes the keyboard and controller, Back pops it.
 */

type Attrs = {
  id?: string;
  class?: string;
  text?: string;
  html?: string;
  title?: string;
  style?: Partial<Record<string, string>>;
  data?: Record<string, string>;
  on?: Partial<{ [K in keyof HTMLElementEventMap]: (e: HTMLElementEventMap[K]) => void }>;
  [attr: string]: unknown;
};
type Child = Node | string | null | undefined | false;

/** Create an element with attributes and children. */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Attrs = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') e.className = String(v);
    else if (k === 'text') e.textContent = String(v);
    else if (k === 'html') e.innerHTML = String(v);
    else if (k === 'style') Object.assign(e.style, v);
    else if (k === 'data') Object.assign(e.dataset, v);
    else if (k === 'on')
      for (const [ev, fn] of Object.entries(v as Record<string, EventListener>))
        e.addEventListener(ev, fn);
    else if (k in e && typeof v !== 'string') (e as unknown as Record<string, unknown>)[k] = v;
    else e.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of children) if (c) e.append(c);
  return e;
}

/** An element with cached writes: each setter is a no-op when the value is unchanged. */
export class Bound<E extends HTMLElement = HTMLElement> {
  private lastText: string | null = null;
  private lastHtml: string | null = null;
  private readonly styles = new Map<string, string>();
  private readonly classes = new Map<string, boolean>();
  private shown: boolean | null = null;
  /** DOM writes made (tests check the HUD settles to zero when nothing changes). */
  static writes = 0;

  constructor(readonly el: E) {}

  text(v: string | number): this {
    const s = String(v);
    if (s !== this.lastText) {
      this.el.textContent = s;
      this.lastText = s;
      this.lastHtml = null;
      Bound.writes++;
    }
    return this;
  }

  /** Trusted markup only (escape user text with `esc`). */
  html(v: string): this {
    if (v !== this.lastHtml) {
      this.el.innerHTML = v;
      this.lastHtml = v;
      this.lastText = null;
      Bound.writes++;
    }
    return this;
  }

  style(prop: string, v: string): this {
    if (this.styles.get(prop) !== v) {
      this.el.style.setProperty(prop, v);
      this.styles.set(prop, v);
      Bound.writes++;
    }
    return this;
  }

  cls(name: string, on: boolean): this {
    if (this.classes.get(name) !== on) {
      this.el.classList.toggle(name, on);
      this.classes.set(name, on);
      Bound.writes++;
    }
    return this;
  }

  show(on: boolean): this {
    if (this.shown !== on) {
      this.el.classList.toggle('hidden', !on);
      this.shown = on;
      Bound.writes++;
    }
    return this;
  }

  get visible(): boolean {
    return this.shown ?? !this.el.classList.contains('hidden');
  }
}

/** Bind an existing or new element. */
export const bind = <E extends HTMLElement>(el: E) => new Bound(el);

/** Reusable children of one parent: `use(n)` shows n items, hides the rest, creates as needed. */
export class Pool<T> {
  private readonly items: { root: Bound; data: T }[] = [];

  constructor(
    private readonly parent: HTMLElement,
    private readonly make: () => { root: HTMLElement; data: T },
  ) {}

  use(n: number): { root: Bound; data: T }[] {
    while (this.items.length < n) {
      const m = this.make();
      this.parent.appendChild(m.root);
      this.items.push({ root: new Bound(m.root), data: m.data });
    }
    this.items.forEach((it, i) => it.root.show(i < n));
    return this.items.slice(0, n);
  }
}

export const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

/** Navigation codes from keyboard and controller (Controls reports pad buttons as PadN). */
export const NAV = {
  up: ['ArrowUp', 'Pad12', 'KeyW'],
  down: ['ArrowDown', 'Pad13', 'KeyS'],
  left: ['ArrowLeft', 'Pad14', 'KeyA'],
  right: ['ArrowRight', 'Pad15', 'KeyD'],
  ok: ['Enter', 'Pad0', 'Space'],
  back: ['Escape', 'Pad1', 'Backspace'],
};

export interface Screen {
  readonly name: string;
  readonly root: HTMLElement;
  /** Called when the screen becomes the top one. */
  onShow?(): void;
  /** A key or pad code; return true when handled. Unhandled Back pops the screen. */
  key?(code: string): boolean;
}

/**
 * A stack of full-screen menus over the game. Focusable items in the top
 * screen (buttons, inputs, sliders with `.ui-item`) are walked with up/down;
 * left/right adjust sliders and selects; OK activates; Back pops.
 */
export class ScreenStack {
  private readonly stack: Screen[] = [];
  readonly root = h('div', { id: 'screens', class: 'hidden' });
  /** Fires after every push or pop (pointer lock, input routing, debug). */
  onChange: (top: Screen | null) => void = () => {};
  /** A UI sound hook (clicks, moves). */
  onSound: (kind: 'move' | 'ok' | 'back') => void = () => {};

  constructor(parent: HTMLElement = document.body) {
    parent.appendChild(this.root);
    // Mouse users get the same hover focus as keyboard users.
    this.root.addEventListener('mouseover', (e) => {
      const it = (e.target as HTMLElement).closest('.ui-item') as HTMLElement | null;
      if (it && document.activeElement !== it && it.tagName !== 'INPUT') it.focus();
    });
    // The keyboard comes straight here (game input ignores keys typed into fields);
    // controllers arrive through key() from the game loop as PadN codes.
    addEventListener('keydown', (e) => {
      if (!this.open || e.repeat) return;
      if (this.key(e.code)) e.preventDefault();
    });
  }

  get top(): Screen | null {
    return this.stack[this.stack.length - 1] ?? null;
  }

  get open(): boolean {
    return this.stack.length > 0;
  }

  has(name: string): boolean {
    return this.stack.some((s) => s.name === name);
  }

  push(s: Screen): void {
    if (this.top === s) return;
    if (!s.root.parentElement) this.root.appendChild(s.root);
    this.stack.push(s);
    this.refresh();
  }

  pop(): void {
    this.stack.pop();
    this.refresh();
  }

  /** Close every screen. */
  clear(): void {
    this.stack.length = 0;
    this.refresh();
  }

  /** Replace the whole stack with one screen. */
  reset(s: Screen): void {
    this.stack.length = 0;
    this.push(s);
  }

  private refresh(): void {
    const top = this.top;
    for (const c of Array.from(this.root.children) as HTMLElement[])
      c.classList.toggle('hidden', c !== top?.root);
    this.root.classList.toggle('hidden', !top);
    if (top) {
      top.onShow?.();
      if (!top.root.contains(document.activeElement)) {
        const items = this.items();
        (items.find((e) => e.classList.contains('primary')) ?? items[0])?.focus();
      }
    }
    this.onChange(top);
  }

  private items(): HTMLElement[] {
    const top = this.top;
    if (!top) return [];
    return (Array.from(top.root.querySelectorAll('.ui-item')) as HTMLElement[]).filter(
      (e) => e.offsetParent !== null || e === document.activeElement,
    );
  }

  /** Route one input code to the top screen. Returns true when the menus used it. */
  key(code: string): boolean {
    const top = this.top;
    if (!top) return false;
    const active = document.activeElement as HTMLElement | null;
    // Typing in a text field: only Enter, Escape and arrows navigate.
    const typing = active?.tagName === 'INPUT' && (active as HTMLInputElement).type === 'text';
    if (
      typing &&
      !['Enter', 'Escape', 'ArrowUp', 'ArrowDown', 'Pad12', 'Pad13', 'Pad0', 'Pad1'].includes(code)
    )
      return false;
    if (top.key?.(code)) return true;
    const items = this.items();
    const i = active ? items.indexOf(active) : -1;
    const move = (d: number) => {
      if (!items.length) return;
      items[(i + d + items.length) % items.length]!.focus();
      this.onSound('move');
    };
    if (NAV.up.includes(code) && !(typing && code === 'KeyW')) move(-1);
    else if (NAV.down.includes(code) && !(typing && code === 'KeyS')) move(1);
    else if (NAV.left.includes(code) || NAV.right.includes(code)) {
      const d = NAV.left.includes(code) ? -1 : 1;
      if (active instanceof HTMLInputElement && active.type === 'range') {
        const step = Number(active.step) || 1;
        active.value = String(Number(active.value) + d * step);
        active.dispatchEvent(new Event('input', { bubbles: true }));
        this.onSound('move');
      } else if (active instanceof HTMLSelectElement) {
        const n = active.options.length;
        active.selectedIndex = (active.selectedIndex + d + n) % n;
        active.dispatchEvent(new Event('change', { bubbles: true }));
        this.onSound('move');
      } else if (active instanceof HTMLInputElement && active.type === 'checkbox') {
        active.click();
      } else move(d);
    } else if (NAV.ok.includes(code) && !(typing && code === 'Space')) {
      if (active && items.includes(active)) {
        // Enter in a text field submits: the screen's primary button.
        if (active instanceof HTMLInputElement && active.type === 'text')
          (top.root.querySelector('.primary') as HTMLElement | null)?.click();
        else active.click();
        this.onSound('ok');
      }
    } else if (NAV.back.includes(code) && !(typing && code === 'Backspace')) {
      this.pop();
      this.onSound('back');
    } else return false;
    return true;
  }
}
