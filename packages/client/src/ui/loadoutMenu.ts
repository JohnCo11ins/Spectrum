import {
  ARMOR_CLASSES,
  DEPLOYABLE_NAMES,
  DEPLOYABLES,
  PACK_NAMES,
  PACKS,
  WEAPON_NAMES,
  WEAPONS,
  armorDef,
  carriable,
  classBit,
  defaultLoadout,
  validateLoadout,
  type ArmorClass,
  type Loadout,
} from '@spectrum/core';
import { CLASS_HINT, ITEM_HINT, itemLabel } from './labels.js';

const label = itemLabel;

interface Row {
  title: string;
  options: { id: number; text: string; hint?: string }[];
  get: (l: Loadout) => number;
  set: (l: Loadout, id: number) => Loadout;
}

/**
 * Class and loadout menu (HUD v1). Opens with E at a powered inventory
 * station (applied at once, on the server) or B anywhere (applied at the next
 * respawn). Mouse: click an option. Keyboard: arrows and Enter, Esc closes.
 * Controller: d-pad, A applies, B closes. The server validates every request;
 * the menu only offers what the data tables allow for the chosen class.
 */
export class LoadoutMenu {
  readonly root = document.createElement('div');
  visible = false;
  private draft: Loadout = defaultLoadout();
  private station = false;
  private row = 0;
  private rows: Row[] = [];
  private status = '';
  onApply: (l: Loadout, station: boolean) => void = () => {};
  /** Weapons the server turned off (welcome); never offered. */
  disabled = new Set<number>();
  onClose: () => void = () => {};

  constructor() {
    this.root.id = 'loadout-menu';
    this.root.className = 'hidden';
    document.body.appendChild(this.root);
    this.root.addEventListener('click', (e) => {
      const t = (e.target as HTMLElement).closest('[data-row]') as HTMLElement | null;
      if (!t) return;
      const r = Number(t.dataset.row);
      if (t.dataset.apply) return this.apply();
      if (t.dataset.close) return this.close();
      const row = this.rows[r];
      if (!row) return;
      this.row = r;
      this.draft = row.set(this.draft, Number(t.dataset.opt));
      this.render();
    });
  }

  open(current: Loadout, atStation: boolean): void {
    this.draft = { ...current, weapons: [...current.weapons] };
    this.station = atStation;
    this.row = 0;
    this.status = '';
    this.visible = true;
    this.root.classList.remove('hidden');
    this.render();
  }

  close(): void {
    if (!this.visible) return;
    this.visible = false;
    this.root.classList.add('hidden');
    this.onClose();
  }

  /** Server answer to the last request. */
  result(ok: boolean, text: string): void {
    this.status = ok ? '' : text;
    if (ok) this.close();
    else this.render();
  }

  /** Keyboard and controller navigation; returns true if the key was used. */
  key(code: string): boolean {
    if (!this.visible) return false;
    const n = this.rows.length + 1; // + Apply
    switch (code) {
      case 'ArrowUp':
      case 'Pad12':
        this.row = (this.row + n - 1) % n;
        break;
      case 'ArrowDown':
      case 'Pad13':
        this.row = (this.row + 1) % n;
        break;
      case 'ArrowLeft':
      case 'Pad14':
        this.cycle(-1);
        break;
      case 'ArrowRight':
      case 'Pad15':
        this.cycle(1);
        break;
      case 'Enter':
      case 'Pad0':
        if (this.row === this.rows.length) this.apply();
        else this.cycle(1);
        break;
      case 'Escape':
      case 'KeyB':
      case 'Pad1':
        this.close();
        return true;
      default:
        return false;
    }
    this.render();
    return true;
  }

  private cycle(dir: number): void {
    const row = this.rows[this.row];
    if (!row) return;
    const cur = row.options.findIndex((o) => o.id === row.get(this.draft));
    const next = row.options[(cur + dir + row.options.length) % row.options.length]!;
    this.draft = row.set(this.draft, next.id);
  }

  private apply(): void {
    const reason = validateLoadout(this.draft);
    if (reason) {
      this.status = reason;
      this.render();
      return;
    }
    this.onApply(this.draft, this.station);
    this.status = 'Requesting…';
    this.render();
  }

  private buildRows(): Row[] {
    const armor = this.draft.armor;
    const bit = classBit(armor);
    const rows: Row[] = [
      {
        title: 'Class',
        options: ARMOR_CLASSES.map((a, i) => ({
          id: i,
          text: `${itemLabel(a)} · ${armorDef(a).health} hp`,
          hint: CLASS_HINT[a],
        })),
        get: (l) => ARMOR_CLASSES.indexOf(l.armor),
        // A new class starts from its default loadout (always valid for it).
        set: (_l, id) => defaultLoadout(ARMOR_CLASSES[id] as ArmorClass),
      },
    ];
    const weapons = carriable(armor).filter((w) => !this.disabled.has(w));
    for (let slot = 0; slot < armorDef(armor).weaponSlots; slot++) {
      rows.push({
        title: `Weapon ${slot + 1}`,
        options: weapons.map((w) => ({
          id: w,
          text: label(WEAPON_NAMES[w]!),
          hint: ITEM_HINT[WEAPON_NAMES[w]!],
        })),
        get: (l) => l.weapons[slot] ?? -1,
        set: (l, id) => {
          const ws = [...l.weapons];
          // Picking a weapon another slot holds swaps the two.
          const other = ws.indexOf(id);
          if (other >= 0 && other !== slot) ws[other] = ws[slot] ?? ws[other]!;
          ws[slot] = id;
          return { ...l, weapons: ws.filter((w) => w !== undefined) };
        },
      });
    }
    const grenades = WEAPONS.flatMap((w, i) =>
      w.category === 1 && w.classes & bit && !this.disabled.has(i) ? [i] : [],
    );
    rows.push({
      title: 'Grenade',
      options: [
        { id: -1, text: 'None' },
        ...grenades.map((g) => ({
          id: g,
          text: label(WEAPON_NAMES[g]!),
          hint: ITEM_HINT[WEAPON_NAMES[g]!],
        })),
      ],
      get: (l) => l.grenade,
      set: (l, id) => ({ ...l, grenade: id }),
    });
    rows.push({
      title: 'Pack',
      options: PACKS.flatMap((p, i) =>
        p.classes & bit
          ? [{ id: i, text: label(PACK_NAMES[i]!), hint: ITEM_HINT[PACK_NAMES[i]!] }]
          : [],
      ),
      get: (l) => l.pack,
      set: (l, id) => ({ ...l, pack: id }),
    });
    rows.push({
      title: 'Deployable',
      options: DEPLOYABLES.flatMap((d, i) =>
        d.classes & bit
          ? [{ id: i, text: label(DEPLOYABLE_NAMES[i]!), hint: ITEM_HINT[DEPLOYABLE_NAMES[i]!] }]
          : [],
      ),
      get: (l) => l.deployable,
      set: (l, id) => ({ ...l, deployable: id }),
    });
    return rows;
  }

  private render(): void {
    this.rows = this.buildRows();
    const where = this.station
      ? 'Inventory station · applies now'
      : 'Applies when you next respawn (or at a station)';
    let html = `<div class="lm-head"><b>LOADOUT</b><span>${where}</span></div>`;
    this.rows.forEach((r, i) => {
      const cur = r.get(this.draft);
      html += `<div class="lm-row${i === this.row ? ' sel' : ''}"><div class="lm-title">${r.title}</div><div class="lm-opts">`;
      for (const o of r.options)
        html += `<span class="lm-opt${o.id === cur ? ' on' : ''}" data-row="${i}" data-opt="${o.id}">${o.text}</span>`;
      html += '</div>';
      const hint = r.options.find((o) => o.id === cur)?.hint;
      if (i === this.row && hint) html += `<div class="lm-desc">${hint}</div>`;
      html += '</div>';
    });
    const applySel = this.row === this.rows.length ? ' sel' : '';
    html += `<div class="lm-foot"><span class="lm-btn${applySel}" data-row="-1" data-apply="1">Apply</span>
      <span class="lm-btn" data-row="-1" data-close="1">Close</span>
      <span class="lm-hint">Arrows / d-pad · Enter / A · Esc / B</span></div>`;
    if (this.status) html += `<div class="lm-status">${this.status}</div>`;
    this.root.innerHTML = html;
  }
}
