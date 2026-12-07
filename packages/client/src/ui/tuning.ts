import {
  ARMOR_CLASSES,
  ArmorMovementSchema,
  armorMovement,
  movementChecksum,
  sanitizeMovement,
  toHex,
  type ArmorClass,
  type ArmorMovement,
} from '@spectrum/core';

const PRESETS_KEY = 'spectrum.tuning.presets';

interface Preset {
  armor: ArmorClass;
  params: ArmorMovement;
}

/**
 * Live movement tuning console (offline only: the server runs the data table,
 * so online tweaks would only cause mispredictions). Every DT_ArmorMovement
 * field gets a slider over its schema range. Presets save to localStorage and
 * export/import as JSON so designers can hand values to engineering, who copy
 * them into the data table through a normal PR.
 */
export class TuningConsole {
  readonly el: HTMLDivElement;
  armor: ArmorClass;
  params: ArmorMovement;
  private inputs = new Map<
    keyof ArmorMovement,
    { range: HTMLInputElement; num: HTMLInputElement }
  >();
  private presetSelect!: HTMLSelectElement;
  private sumEl!: HTMLSpanElement;

  constructor(
    armor: ArmorClass,
    private readonly onChange: (armor: ArmorClass, p: ArmorMovement) => void,
  ) {
    this.armor = armor;
    this.params = armorMovement(armor);
    this.el = document.createElement('div');
    this.el.id = 'tuning';
    this.el.className = 'hidden';
    this.build();
    document.body.appendChild(this.el);
  }

  get visible(): boolean {
    return !this.el.classList.contains('hidden');
  }

  toggle(force?: boolean): void {
    this.el.classList.toggle('hidden', force === undefined ? this.visible : !force);
  }

  setArmor(armor: ArmorClass): void {
    this.armor = armor;
    this.params = armorMovement(armor);
    this.sync();
    this.emit();
  }

  private build(): void {
    const head = document.createElement('div');
    head.className = 'tuning-head';
    head.innerHTML = '<b>Movement tuning</b> <span class="muted">offline · T to close</span>';
    const armorSel = document.createElement('select');
    for (const a of ARMOR_CLASSES)
      armorSel.add(new Option(a, a, a === this.armor, a === this.armor));
    armorSel.onchange = () => this.setArmor(armorSel.value as ArmorClass);
    this.sumEl = document.createElement('span');
    this.sumEl.className = 'muted';
    head.append(document.createElement('br'), armorSel, ' ', this.sumEl);
    this.el.appendChild(head);

    const grid = document.createElement('div');
    grid.className = 'tuning-grid';
    for (const key of Object.keys(ArmorMovementSchema) as (keyof ArmorMovement)[]) {
      const [lo, hi] = ArmorMovementSchema[key];
      const label = document.createElement('label');
      label.textContent = key;
      const range = document.createElement('input');
      range.type = 'range';
      range.min = String(lo);
      range.max = String(hi);
      range.step = String((hi - lo) / 1000);
      const num = document.createElement('input');
      num.type = 'number';
      num.step = 'any';
      const set = (v: number) => {
        if (!Number.isFinite(v)) return;
        this.params = sanitizeMovement({ ...this.params, [key]: v });
        this.sync();
        this.emit();
      };
      range.oninput = () => set(Number(range.value));
      num.onchange = () => set(Number(num.value));
      grid.append(label, range, num);
      this.inputs.set(key, { range, num });
    }
    this.el.appendChild(grid);

    const row = document.createElement('div');
    row.className = 'tuning-row';
    this.presetSelect = document.createElement('select');
    const btn = (text: string, fn: () => void) => {
      const b = document.createElement('button');
      b.textContent = text;
      b.onclick = fn;
      return b;
    };
    row.append(
      btn('Reset to table', () => this.setArmor(this.armor)),
      this.presetSelect,
      btn('Load', () => this.loadPreset(this.presetSelect.value)),
      btn('Save as…', () => {
        const name = prompt('Preset name', `${this.armor} tweak`);
        if (name) this.savePreset(name);
      }),
      btn('Delete', () => this.deletePreset(this.presetSelect.value)),
      btn('Export JSON', () => this.exportJson()),
      btn('Import JSON', () => this.importJson()),
    );
    this.el.appendChild(row);
    this.refreshPresets();
    this.sync();
  }

  private sync(): void {
    for (const [key, { range, num }] of this.inputs) {
      const v = this.params[key];
      range.value = String(v);
      num.value = String(Number(v.toPrecision(6)));
    }
    const table = movementChecksum(armorMovement(this.armor));
    const now = movementChecksum(this.params);
    this.sumEl.textContent = now === table ? 'matches table' : `modified (${toHex(now)})`;
  }

  private emit(): void {
    this.onChange(this.armor, this.params);
  }

  private presets(): Record<string, Preset> {
    try {
      return JSON.parse(localStorage.getItem(PRESETS_KEY) ?? '{}') as Record<string, Preset>;
    } catch {
      return {};
    }
  }

  private refreshPresets(): void {
    this.presetSelect.innerHTML = '';
    for (const name of Object.keys(this.presets()).sort())
      this.presetSelect.add(new Option(name, name));
  }

  private savePreset(name: string): void {
    const all = this.presets();
    all[name] = { armor: this.armor, params: this.params };
    localStorage.setItem(PRESETS_KEY, JSON.stringify(all));
    this.refreshPresets();
    this.presetSelect.value = name;
  }

  private loadPreset(name: string): void {
    const p = this.presets()[name];
    if (p) this.apply(p);
  }

  private deletePreset(name: string): void {
    const all = this.presets();
    delete all[name];
    localStorage.setItem(PRESETS_KEY, JSON.stringify(all));
    this.refreshPresets();
  }

  private apply(p: Preset): void {
    if (!ARMOR_CLASSES.includes(p.armor)) return;
    this.armor = p.armor;
    // Unknown or missing fields fall back to the table row; sanitize clamps the rest.
    this.params = sanitizeMovement({ ...armorMovement(p.armor), ...p.params });
    (this.el.querySelector('select') as HTMLSelectElement).value = p.armor;
    this.sync();
    this.emit();
  }

  private exportJson(): void {
    const text = JSON.stringify({ armor: this.armor, params: this.params }, null, 2);
    void navigator.clipboard?.writeText(text).catch(() => {});
    download(`movement-${this.armor.toLowerCase()}.json`, text);
  }

  private importJson(): void {
    const text = prompt('Paste a movement preset (JSON)');
    if (!text) return;
    try {
      this.apply(JSON.parse(text) as Preset);
    } catch (e) {
      alert(`Not a valid preset: ${String(e)}`);
    }
  }
}

export function download(filename: string, text: string, type = 'application/json'): void {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
