import { WEAPON_NAMES, WEAPONS, type CombatState } from '@spectrum/core';
import { itemLabel } from './labels.js';
import { Bound, bind, esc, h } from './framework.js';

/**
 * Combat HUD: health bar, weapon slots with cooldown, grenades, hit marker,
 * damage flash, kill feed and the death screen with the respawn countdown.
 * Built once; per-frame updates go through cached bindings.
 */
export class CombatHud {
  private healthFill = bind(h('div', { id: 'hud-health-fill' }));
  private healthText = bind(h('div', { id: 'hud-health-text' }));
  private health = bind(h('div', { id: 'hud-health' }, this.healthFill.el, this.healthText.el));
  private slots = bind(h('div', { id: 'hud-weapons' }));
  private slotEls: { root: Bound; cd: Bound }[] = [];
  private hitmark = bind(h('div', { id: 'hud-hitmark' }));
  private vignette = bind(h('div', { id: 'hud-damage' }));
  private feed = h('div', { id: 'hud-feed' });
  private deathBig = bind(h('div', { class: 'big', text: 'ELIMINATED' }));
  private deathLine = bind(h('div'));
  private death = bind(h('div', { id: 'hud-death' }, this.deathBig.el, this.deathLine.el));
  private grenadePips = bind(h('span'));
  private grenadeEl = bind(
    h(
      'div',
      { id: 'hud-grenades' },
      h('span', { class: 'key', text: 'G' }),
      ' ',
      this.grenadePips.el,
    ),
  );
  private hitT = 0;
  private dmgT = 0;
  private grenadeName = '';
  private visible = false;
  /** Grenades the class carries (empty pips). */
  grenadeMax = 0;

  constructor(parent: HTMLElement = document.body) {
    parent.append(
      this.health.el,
      this.slots.el,
      this.hitmark.el,
      this.vignette.el,
      this.feed,
      this.death.el,
      this.grenadeEl.el,
    );
    this.death.show(false);
    this.setVisible(false);
  }

  /** Rebuild the weapon slots for a loadout (spawn, station). */
  setLoadout(weapons: readonly number[], grenade: number): void {
    this.slots.el.replaceChildren();
    this.slotEls = [];
    this.grenadeName = grenade >= 0 ? itemLabel(WEAPON_NAMES[grenade] ?? '') : '';
    weapons.forEach((w, i) => {
      const cd = h('div', { class: 'cd' });
      const root = h(
        'div',
        { class: 'slot' },
        h('span', { class: 'key', text: String(i + 1) }),
        ` ${itemLabel(WEAPON_NAMES[w] ?? '?')}`,
        cd,
      );
      this.slots.el.appendChild(root);
      this.slotEls.push({ root: bind(root), cd: bind(cd) });
    });
  }

  setVisible(v: boolean): void {
    this.visible = v;
    this.health.show(v);
    this.slots.show(v && !this.seated);
    this.grenadeEl.show(v && !this.seated && !!this.grenadeName);
  }

  /** In a vehicle the weapons are holstered: the slots give way to the vehicle HUD. */
  setSeated(on: boolean): void {
    if (on === this.seated) return;
    this.seated = on;
    this.setVisible(this.visible);
  }
  private seated = false;

  /** We hit someone: flash the marker (bigger and red on a kill). */
  hit(kill: boolean, direct: boolean): void {
    this.hitT = kill ? 0.45 : 0.2;
    this.hitmark.el.className = kill ? 'kill' : direct ? 'direct' : '';
  }

  /**
   * A damage number rising from where we hit someone (screen pixels). Direct hits are gold,
   * the killing blow red and larger.
   */
  damageNumber(dmg: number, x: number, y: number, direct: boolean, kill: boolean): void {
    if (!this.visible || dmg < 1) return;
    const el = h('div', {
      class: `hud-dmg${kill ? ' kill' : direct ? ' direct' : ''}`,
      text: String(Math.round(dmg)),
      style: { left: `${x.toFixed(0)}px`, top: `${y.toFixed(0)}px` },
    });
    document.body.append(el);
    setTimeout(() => el.remove(), 900);
  }

  damaged(amount: number): void {
    this.dmgT = Math.min(0.6, this.dmgT + amount / 60);
  }

  killFeed(attacker: string, victim: string, weapon: number, midair: boolean, mine: boolean): void {
    const w = itemLabel(WEAPON_NAMES[weapon] ?? '?');
    const row = h('div', {
      class: mine ? 'mine' : '',
      html:
        attacker === victim
          ? `<b>${esc(victim)}</b> blew themselves up`
          : `<b>${esc(attacker)}</b> <span class="w">${w}${midair ? ' · MIDAIR' : ''}</span> <b>${esc(victim)}</b>`,
    });
    this.feed.prepend(row);
    while (this.feed.children.length > 5) this.feed.lastElementChild!.remove();
    setTimeout(() => row.remove(), 6000);
  }

  update(
    dt: number,
    c: CombatState | null,
    maxHealth: number,
    tickRate: number,
    killer: string,
  ): void {
    this.hitT = Math.max(0, this.hitT - dt);
    this.dmgT = Math.max(0, this.dmgT - dt * 1.4);
    this.hitmark.style('opacity', Math.min(1, this.hitT * 6).toFixed(2));
    this.vignette.style('opacity', this.dmgT.toFixed(2));
    if (!c) return;
    const f = Math.max(0, c.health / maxHealth);
    this.healthFill.style('width', `${(f * 100).toFixed(1)}%`).cls('low', f < 0.3);
    this.healthText.text(Math.ceil(c.health));
    const def = WEAPONS[c.weapon]!;
    this.slotEls.forEach((s, i) => {
      const active = i === c.slot;
      s.root.cls('active', active);
      const cd = active
        ? Math.max(c.cooldown / def.refireTicks, c.switchTicks / Math.max(1, def.switchTicks))
        : 0;
      s.cd.style('width', `${(Math.min(1, cd) * 100).toFixed(0)}%`);
    });
    this.grenadeEl.show(this.visible && !!this.grenadeName);
    this.grenadePips.text(
      '●'.repeat(c.grenades) + '○'.repeat(Math.max(0, this.grenadeMax - c.grenades)),
    );
    this.death.show(!c.alive);
    if (!c.alive) {
      const secs = Math.max(0, c.respawnTicks / tickRate);
      this.deathLine.html(
        `${killer ? `by <b>${esc(killer)}</b> · ` : ''}back in ${secs.toFixed(1)} s`,
      );
    }
  }
}
