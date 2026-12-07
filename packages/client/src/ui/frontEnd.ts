import { QUALITY_TIERS, type QualityTier } from '../render/quality.js';
import { Bound, ScreenStack, h, type Screen } from './framework.js';
import {
  PUSH_TO_TALK_KEYS,
  SETTING_RANGES,
  cleanName,
  saveSettings,
  type Settings,
} from './settings.js';

const QUALITY_LABEL: Record<QualityTier, string> = {
  low: 'Low (integrated graphics)',
  medium: 'Medium',
  high: 'High (recommended)',
  epic: 'Epic',
};

const CONTROLS: [string, string][] = [
  ['Look', 'Mouse · right stick'],
  ['Move', 'WASD · left stick'],
  ['Ski (hold)', 'Space · A'],
  ['Jet', 'Right mouse / Left Shift · LT'],
  ['Jump', 'C · B'],
  ['Fire', 'Left mouse · RT'],
  ['Weapon', '1-4 / wheel · Y'],
  ['Grenade', 'G / middle mouse · RB'],
  ['Deploy turret or sensor', 'Q · LB'],
  ['Use station', 'E · X'],
  ['Class and loadout', 'B anywhere · Start'],
  ['Scores', 'Tab · Back'],
  ['Respawn', 'R'],
  ['First / third person', 'V'],
  ['Pause', 'Esc'],
  ['Free camera', 'F4'],
  ['Slope bands · net stats · movement debug · network', 'F1 · F2 · F3 · F6'],
  ['Chat · team chat (online)', 'Enter · Y'],
  ['Push to talk (team voice on)', 'X (Settings)'],
  ['Vote yes · no (vote kick)', 'F9 · F10'],
  ['Mute, report, vote kick', 'Esc → Players'],
  ['Tuning console (practice)', 'T'],
  ['Race your ghost (route map)', 'G'],
];

const btn = (text: string, onclick: () => void, cls = '') =>
  h('button', { class: `ui-item ui-btn ${cls}`, text, on: { click: onclick } });

/**
 * Front end: main menu, settings, controls and pause, on the ScreenStack.
 * main.ts owns what the buttons do through the hooks.
 */
export class FrontEnd {
  readonly stack = new ScreenStack();
  readonly main: Screen;
  readonly pause: Screen;
  readonly settingsScreen: Screen;
  readonly controls: Screen;
  private readonly status = new Bound(h('div', { class: 'fe-status' }));
  private readonly error = new Bound(h('div', { class: 'fe-error' }));
  private readonly nameInput: HTMLInputElement;
  private readonly serverInput: HTMLInputElement;
  private readonly pauseLoadout: HTMLButtonElement;
  private readonly pausePlayers: HTMLButtonElement;
  private readonly pauseInfo = new Bound(h('div', { class: 'fe-status' }));
  private readonly restartNote = new Bound(h('div', { class: 'fe-note hidden' }));

  onPlay: () => void = () => {};
  onPractice: () => void = () => {};
  onResume: () => void = () => {};
  onLoadout: () => void = () => {};
  onMainMenu: () => void = () => {};
  /** A setting changed (already saved). */
  onSetting: (s: Settings, key: keyof Settings) => void = () => {};
  onRestart: () => void = () => {};
  /** Online services are configured: open the online screen. */
  onOnline: () => void = () => {};
  onPlayers: () => void = () => {};

  constructor(
    readonly settings: Settings,
    private readonly ctx: {
      offline: boolean;
      /** The quality tier running now (a change applies after a restart). */
      tier: QualityTier;
      name: string;
      server: string;
      build: string;
      /** Online services configured (sign-in, browser, quick play). */
      online?: boolean;
    },
  ) {
    this.nameInput = h('input', {
      class: 'ui-item ui-input',
      type: 'text',
      maxlength: '20',
      placeholder: 'Pilot name',
      value: ctx.name,
      spellcheck: 'false',
    });
    this.serverInput = h('input', {
      class: 'ui-item ui-input',
      type: 'text',
      placeholder: 'ws://host:7777',
      value: ctx.server,
      spellcheck: 'false',
    });

    this.main = {
      name: 'main',
      root: h(
        'div',
        { class: 'fe-screen fe-main' },
        h('div', { class: 'fe-logo', text: 'SPECTRUM' }),
        h('div', { class: 'fe-sub', text: 'Jetpack Capture the Flag' }),
        h(
          'div',
          { class: 'fe-card' },
          h('label', { class: 'fe-field' }, h('span', { text: 'Name' }), this.nameInput),
          ctx.online ? btn('Play online', () => this.onOnline(), 'primary') : null,
          ctx.offline || ctx.online
            ? null
            : h('label', { class: 'fe-field' }, h('span', { text: 'Server' }), this.serverInput),
          ctx.online && !ctx.server
            ? null
            : btn(
                ctx.offline ? 'Practice' : 'Play',
                () => this.play(),
                ctx.online ? '' : 'primary',
              ),
          btn(ctx.offline ? 'Play online' : 'Practice offline', () => this.onPractice()),
          btn('Settings', () => this.stack.push(this.settingsScreen)),
          btn('Controls', () => this.stack.push(this.controls)),
          this.status.el,
          this.error.el,
        ),
        h('div', { class: 'fe-build', text: ctx.build }),
      ),
      // Back does nothing on the main menu.
      key: (code) => code === 'Escape' || code === 'Pad1' || code === 'Backspace',
    };

    this.pauseLoadout = btn('Class and loadout', () => this.onLoadout());
    this.pausePlayers = btn('Players', () => this.onPlayers());
    this.pause = {
      name: 'pause',
      root: h(
        'div',
        { class: 'fe-screen fe-pause' },
        h(
          'div',
          { class: 'fe-card' },
          h('div', { class: 'fe-title', text: 'Paused' }),
          this.pauseInfo.el,
          btn('Resume', () => this.onResume(), 'primary'),
          this.pauseLoadout,
          this.pausePlayers,
          btn('Settings', () => this.stack.push(this.settingsScreen)),
          btn('Controls', () => this.stack.push(this.controls)),
          btn('Main menu', () => this.onMainMenu()),
        ),
      ),
      // Esc on the pause screen: resuming needs a click (pointer lock wants a gesture),
      // a controller resumes at once.
      key: (code) => {
        if (code === 'Pad1' || code === 'Pad9') {
          this.onResume();
          return true;
        }
        return code === 'Escape' || code === 'Backspace';
      },
    };

    this.settingsScreen = { name: 'settings', root: this.buildSettings() };
    this.controls = {
      name: 'controls',
      root: h(
        'div',
        { class: 'fe-screen' },
        h(
          'div',
          { class: 'fe-card wide' },
          h('div', { class: 'fe-title', text: 'Controls' }),
          h(
            'table',
            { class: 'fe-controls' },
            ...CONTROLS.map(([a, k]) => h('tr', {}, h('td', { text: a }), h('td', { text: k }))),
          ),
          h('p', {
            class: 'fe-note',
            text: 'Take the enemy flag to your own flag stand. Destroy their generator to cut power to turrets and stations; repair yours with the Patch Beam.',
          }),
          btn('Back', () => this.stack.pop()),
        ),
      ),
    };
    this.stack.push(this.main);
  }

  /** Name the player typed (cleaned). */
  get name(): string {
    return cleanName(this.nameInput.value);
  }

  get server(): string {
    return this.serverInput.value.trim();
  }

  private play(): void {
    if (this.nameInput.value && this.name.length < 2) {
      this.error.text('Names need at least 2 letters or digits.');
      return;
    }
    this.error.text('');
    this.settings.name = this.name;
    if (!this.ctx.offline) this.settings.server = this.server;
    saveSettings(this.settings);
    this.onPlay();
  }

  setStatus(text: string, bad = false): void {
    this.status.text(text).cls('bad', bad);
  }

  setError(text: string): void {
    this.error.text(text);
  }

  showPause(info: string, canLoadout: boolean): void {
    this.pauseInfo.html(info);
    this.pauseLoadout.classList.toggle('hidden', !canLoadout);
    this.pausePlayers.classList.toggle('hidden', !canLoadout || this.ctx.offline);
    if (!this.stack.has('pause')) this.stack.reset(this.pause);
  }

  showMain(): void {
    this.stack.reset(this.main);
  }

  private buildSettings(): HTMLElement {
    const s = this.settings;
    const changed = (key: keyof Settings) => {
      saveSettings(s);
      this.onSetting(s, key);
    };
    const slider = (
      label: string,
      key: keyof typeof SETTING_RANGES,
      fmt: (v: number) => string,
    ) => {
      const [lo, hi, step] = SETTING_RANGES[key];
      const out = new Bound(h('span', { class: 'fe-val', text: fmt(s[key]) }));
      const input = h('input', {
        class: 'ui-item ui-range',
        type: 'range',
        min: String(lo),
        max: String(hi),
        step: String(step),
        value: String(s[key]),
        'aria-label': label,
        data: { setting: key },
      });
      input.addEventListener('input', () => {
        s[key] = Math.min(hi, Math.max(lo, Number(input.value)));
        out.text(fmt(s[key]));
        changed(key);
      });
      return h('label', { class: 'fe-row' }, h('span', { text: label }), input, out.el);
    };
    const pct = (v: number) => `${Math.round(v * 100)}%`;
    const quality = h(
      'select',
      { class: 'ui-item ui-select', 'aria-label': 'Quality', data: { setting: 'quality' } },
      ...QUALITY_TIERS.map((t) =>
        h('option', { value: t, text: QUALITY_LABEL[t], selected: t === this.ctx.tier }),
      ),
    );
    quality.addEventListener('change', () => {
      s.quality = quality.value as QualityTier;
      changed('quality');
      this.restartNote.show(s.quality !== this.ctx.tier);
    });
    this.restartNote.html('');
    this.restartNote.el.append(
      h('span', { text: 'Quality changes apply after a restart. ' }),
      h('button', {
        class: 'ui-item ui-btn small',
        text: 'Restart now',
        on: { click: () => this.onRestart() },
      }),
    );
    const check = (label: string, key: 'invertY' | 'hints' | 'voice') => {
      const input = h('input', {
        class: 'ui-item ui-check',
        type: 'checkbox',
        checked: s[key],
        'aria-label': label,
        data: { setting: key },
      });
      input.addEventListener('change', () => {
        s[key] = input.checked;
        changed(key);
      });
      return h('label', { class: 'fe-row' }, h('span', { text: label }), input);
    };
    const ptt = h(
      'select',
      { class: 'ui-item ui-select', 'aria-label': 'Push to talk', data: { setting: 'pushToTalk' } },
      ...PUSH_TO_TALK_KEYS.map(([code, label]) =>
        h('option', { value: code, text: label, selected: code === s.pushToTalk }),
      ),
    );
    ptt.addEventListener('change', () => {
      s.pushToTalk = ptt.value;
      changed('pushToTalk');
    });
    return h(
      'div',
      { class: 'fe-screen' },
      h(
        'div',
        { class: 'fe-card wide' },
        h('div', { class: 'fe-title', text: 'Settings' }),
        h('div', { class: 'fe-section', text: 'Video' }),
        h('label', { class: 'fe-row' }, h('span', { text: 'Quality' }), quality),
        this.restartNote.el,
        slider('Field of view', 'fov', (v) => `${v.toFixed(0)}°`),
        h('div', { class: 'fe-section', text: 'Controls' }),
        slider('Mouse sensitivity', 'sensitivity', (v) => `${v.toFixed(2)}×`),
        check('Invert mouse Y', 'invertY'),
        h('div', { class: 'fe-section', text: 'Audio' }),
        slider('Master', 'master', pct),
        slider('Effects', 'sfx', pct),
        slider('Interface', 'ui', pct),
        slider('Wind and ambience', 'ambience', pct),
        h('div', { class: 'fe-section', text: 'Team voice' }),
        check('Team voice (microphone)', 'voice'),
        h('label', { class: 'fe-row' }, h('span', { text: 'Push to talk' }), ptt),
        slider('Voice volume', 'voiceVolume', pct),
        h('div', { class: 'fe-section', text: 'Interface' }),
        check('Show control hints', 'hints'),
        btn('Back', () => this.stack.pop()),
      ),
    );
  }
}
