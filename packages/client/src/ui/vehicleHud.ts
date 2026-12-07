import { SEATS, SeatRole, VEHICLES, VEHICLE_NAMES, type NetVehicle } from '@spectrum/core';
import { Bound, bind, esc, h } from './framework.js';

const ROLE = ['Pilot', 'Gunner', 'Passenger'];
/** What each vehicle is for (Launch Pad menu). */
const BLURB: Record<string, string> = {
  Skimmer: 'Fast hover bike. One open seat.',
  Swift: 'Light fighter with nose guns and flares.',
  Ferry: 'Transport: pilot, belly gunner, three benches.',
};

/**
 * Vehicle HUD (Sprint 7): health, boost energy, speed, flares, the seat list
 * with who sits where, and the missile-lock warning. Also the Launch Pad
 * menu: pick a vehicle with 1-3 or a click while standing on your pad.
 */
export class VehicleHud {
  private title = bind(h('div', { class: 'title' }));
  private healthFill = bind(h('div', { class: 'fill' }));
  private energyFill = bind(h('div', { class: 'fill energy' }));
  private flares = bind(h('div', { class: 'flares' }));
  private seats = bind(h('div', { class: 'seats' }));
  private hint = bind(h('div', { class: 'hint' }));
  private panel = bind(
    h(
      'div',
      { id: 'hud-vehicle' },
      this.title.el,
      h('div', { class: 'bar' }, this.healthFill.el),
      h('div', { class: 'bar thin' }, this.energyFill.el),
      this.flares.el,
      this.seats.el,
      this.hint.el,
    ),
  );
  private lock = bind(h('div', { id: 'hud-lock', text: 'MISSILE LOCK' }));
  private menuList = h('div', { class: 'list' });
  private menuNote = bind(h('div', { class: 'note' }));
  private menu = bind(
    h(
      'div',
      { id: 'vehicle-menu', class: 'hidden' },
      h('div', { class: 'title', text: 'LAUNCH PAD' }),
      this.menuList,
      this.menuNote.el,
      h('div', {
        class: 'note',
        html: '<span class="key">1</span>-<span class="key">3</span> launch · <span class="key">Esc</span> close',
      }),
    ),
  );
  private buttons: { el: HTMLButtonElement; b: Bound<HTMLButtonElement> }[] = [];
  private lockT = 0;
  private beepT = 0;

  constructor(
    parent: HTMLElement,
    /** A vehicle was picked in the Launch Pad menu. */
    private readonly onPick: (kind: number) => void,
    /** Plays the lock beep. */
    private readonly beep: () => void,
  ) {
    parent.append(this.panel.el, this.lock.el, this.menu.el);
    this.panel.show(false);
    this.lock.show(false);
    VEHICLE_NAMES.forEach((name, kind) => {
      const el = h(
        'button',
        { on: { click: () => this.onPick(kind) } },
        h('span', { class: 'key', text: String(kind + 1) }),
        ` ${name}`,
        h('small', { text: BLURB[name] ?? '' }),
      );
      this.menuList.append(el);
      this.buttons.push({ el, b: bind(el) });
    });
  }

  get menuOpen(): boolean {
    return this.menu.visible;
  }

  /** Open or close the Launch Pad menu; `disabled` vehicles are greyed out. */
  showMenu(on: boolean, disabled: readonly string[] = [], counts: readonly number[] = []): void {
    this.menu.show(on);
    if (!on) return;
    this.buttons.forEach(({ b }, kind) => {
      const name = VEHICLE_NAMES[kind]!;
      const off = disabled.includes(name);
      const full = (counts[kind] ?? 0) >= VEHICLES[kind]!.teamLimit;
      b.el.disabled = off || full;
      b.cls('off', off || full);
    });
    this.menuNote.text('');
  }

  /** A refusal or confirmation from the server, shown in the open menu. */
  note(text: string): void {
    this.menuNote.text(text);
  }

  /**
   * Per frame while seated (null on foot). `energy` is our predicted boost
   * energy when driving (riders see none), `speed` in m/s.
   */
  update(
    dt: number,
    v: NetVehicle | null,
    mySlot: number,
    myId: number,
    names: (id: number) => string,
    driving: { energy: number; health: number; flares: number } | null,
    speed: number,
    locked: boolean,
  ): void {
    // The lock warning shows on foot too: missiles chase infantry as well.
    this.lockT = locked ? 0.4 : Math.max(0, this.lockT - dt);
    this.lock.show(this.lockT > 0);
    if (locked) {
      this.beepT -= dt;
      if (this.beepT <= 0) {
        this.beepT = 0.25;
        this.beep();
      }
    } else this.beepT = 0;
    this.panel.show(!!v);
    if (!v) return;
    const def = VEHICLES[v.kind]!;
    const name = VEHICLE_NAMES[v.kind] ?? '';
    this.title.html(`${esc(name)} <span class="speed">${(speed * 3.6).toFixed(0)} km/h</span>`);
    const health = driving ? driving.health / def.health : v.health;
    this.healthFill
      .style('width', `${Math.max(0, health * 100).toFixed(1)}%`)
      .cls('low', health < 0.3);
    const energy = driving ? driving.energy / def.energyMax : 0;
    this.energyFill.style('width', `${(energy * 100).toFixed(1)}%`).cls('low', energy < 0.2);
    this.energyFill.el.parentElement!.classList.toggle('hidden', !driving);
    this.flares.text(
      def.flares > 0 && driving
        ? `Flares ${'◆'.repeat(driving.flares)}${'◇'.repeat(def.flares - driving.flares)}`
        : '',
    );
    const rows = SEATS[v.kind]!.map((s, i) => {
      const who = v.seats[i] ?? -1;
      const me = who === myId;
      const label = who < 0 ? '<i>empty</i>' : esc(me ? 'You' : names(who));
      return `<div class="${me ? 'me' : ''}"><span class="key">${i + 1}</span> ${ROLE[s.role] ?? ''}: ${label}</div>`;
    });
    this.seats.html(rows.join(''));
    const role = SEATS[v.kind]![mySlot]?.role;
    this.hint.html(
      role === SeatRole.Driver
        ? `<span class="key">Shift</span> boost${def.flares > 0 ? ' · <span class="key">RMB</span> flare' : ''}` +
            `${v.kind === 2 ? ' · <span class="key">Space</span>/<span class="key">C</span> up/down' : ''}` +
            ` · <span class="key">E</span> exit`
        : `${role === SeatRole.Gunner ? '<span class="key">LMB</span> fire · ' : ''}<span class="key">E</span> exit · <span class="key">1</span>-<span class="key">${SEATS[v.kind]!.length}</span> change seat`,
    );
  }
}
