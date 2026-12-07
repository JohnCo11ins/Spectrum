import { WEAPON_NAMES, WEAPONS, type CombatState } from '@spectrum/core';

const el = (tag: string, id: string, parent: HTMLElement = document.body) => {
  const e = document.createElement(tag);
  e.id = id;
  parent.appendChild(e);
  return e;
};

/**
 * Combat HUD: health bar, weapon slots with cooldown, hit marker, damage
 * flash, kill feed and the death screen with the respawn countdown.
 */
export class CombatHud {
  private health = el('div', 'hud-health');
  private healthFill = el('div', 'hud-health-fill', this.health);
  private healthText = el('div', 'hud-health-text', this.health);
  private slots = el('div', 'hud-weapons');
  private slotEls: { root: HTMLElement; cd: HTMLElement }[] = [];
  private hitmark = el('div', 'hud-hitmark');
  private vignette = el('div', 'hud-damage');
  private feed = el('div', 'hud-feed');
  private death = el('div', 'hud-death');
  private grenadeEl = el('div', 'hud-grenades');
  private hitT = 0;
  private dmgT = 0;
  private audio: AudioContext | null = null;

  constructor() {
    this.death.className = 'hidden';
    this.setVisible(false);
  }

  /** Rebuild the weapon slots for a loadout (spawn, station). */
  setLoadout(weapons: readonly number[], grenade: number): void {
    this.slots.innerHTML = '';
    this.slotEls = [];
    this.grenadeName = grenade >= 0 ? (WEAPON_NAMES[grenade] ?? '') : '';
    weapons.forEach((w, i) => {
      const root = document.createElement('div');
      root.className = 'slot';
      root.innerHTML = `<span class="key">${i + 1}</span> ${WEAPON_NAMES[w] ?? '?'}`;
      const cd = document.createElement('div');
      cd.className = 'cd';
      root.appendChild(cd);
      this.slots.appendChild(root);
      this.slotEls.push({ root, cd });
    });
  }
  private grenadeName = '';
  /** Grenades the class carries (empty pips). */
  grenadeMax = 0;

  setVisible(v: boolean): void {
    for (const e of [this.health, this.slots, this.grenadeEl]) e.classList.toggle('hidden', !v);
  }

  /** We hit someone: flash the marker (bigger and red on a kill) and tick. */
  hit(kill: boolean, direct: boolean): void {
    this.hitT = kill ? 0.45 : 0.2;
    this.hitmark.className = kill ? 'kill' : direct ? 'direct' : '';
    this.beep(kill ? 1320 : direct ? 990 : 760, kill ? 0.12 : 0.05);
  }

  damaged(amount: number): void {
    this.dmgT = Math.min(0.6, this.dmgT + amount / 60);
  }

  killFeed(attacker: string, victim: string, weapon: number, midair: boolean, mine: boolean): void {
    const row = document.createElement('div');
    row.className = mine ? 'mine' : '';
    const w = WEAPON_NAMES[weapon] ?? '?';
    row.innerHTML =
      attacker === victim
        ? `<b>${esc(victim)}</b> blew themselves up`
        : `<b>${esc(attacker)}</b> <span class="w">${w}${midair ? ' · MIDAIR' : ''}</span> <b>${esc(victim)}</b>`;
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
    this.hitmark.style.opacity = String(Math.min(1, this.hitT * 6));
    this.vignette.style.opacity = String(this.dmgT);
    if (!c) return;
    const f = Math.max(0, c.health / maxHealth);
    this.healthFill.style.width = `${f * 100}%`;
    this.healthFill.classList.toggle('low', f < 0.3);
    this.healthText.textContent = String(Math.ceil(c.health));
    this.slotEls.forEach((s, i) => {
      const active = i === c.slot;
      s.root.classList.toggle('active', active);
      const def = WEAPONS[c.weapon]!;
      const cd = active
        ? Math.max(c.cooldown / def.refireTicks, c.switchTicks / Math.max(1, def.switchTicks))
        : 0;
      s.cd.style.width = `${Math.min(1, cd) * 100}%`;
    });
    this.grenadeEl.innerHTML = this.grenadeName
      ? `<span class="key">G</span> ${'●'.repeat(c.grenades)}${'○'.repeat(Math.max(0, this.grenadeMax - c.grenades))}`
      : '';
    this.death.classList.toggle('hidden', c.alive);
    if (!c.alive) {
      const secs = Math.max(0, c.respawnTicks / tickRate);
      this.death.innerHTML = `<div class="big">ELIMINATED</div><div>${killer ? `by <b>${esc(killer)}</b> · ` : ''}back in ${secs.toFixed(1)} s</div>`;
    }
  }

  private beep(freq: number, len: number): void {
    try {
      this.audio ??= new AudioContext();
      const a = this.audio;
      const o = a.createOscillator();
      const g = a.createGain();
      o.type = 'triangle';
      o.frequency.value = freq;
      g.gain.setValueAtTime(0.12, a.currentTime);
      g.gain.exponentialRampToValueAtTime(0.001, a.currentTime + len);
      o.connect(g).connect(a.destination);
      o.start();
      o.stop(a.currentTime + len);
    } catch {
      /* audio unavailable */
    }
  }
}

function esc(s: string): string {
  return s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
}
