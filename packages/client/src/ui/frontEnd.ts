import { QUALITY_TIERS, type QualityTier } from '../render/quality.js';
import { Bound, ScreenStack, h, type Screen } from './framework.js';
import {
  ACTIONS,
  ACTION_LABELS,
  bindingLabel,
  rebind,
  saveBindings,
  DEFAULT_BINDINGS,
  type Action,
  type Bindings,
} from '../input/bindings.js';
import { LOCALES, LOCALE_NAMES, t } from '../i18n/index.js';
import { crosshairSvg } from './crosshair.js';
import {
  COLOR_BLIND_MODES,
  CROSSHAIR_STYLES,
  DEFAULT_CROSSHAIR,
  PUSH_TO_TALK_KEYS,
  SETTING_RANGES,
  cleanName,
  saveSettings,
  type Settings,
} from './settings.js';

/** Time-trial courses on the front end (map id, label). */
export const TRIAL_COURSES: [string, string][] = [
  ['route_timer', 'Frostline Valley'],
  ['trial_canyon', 'Duskreach Canyon'],
];

const QUALITY_LABEL: Record<QualityTier, string> = {
  low: 'Low (integrated graphics)',
  medium: 'Medium',
  high: 'High (recommended)',
  epic: 'Epic',
};

const CONTROLS: [string, string][] = [
  ['Rebind keys', 'Settings → Key bindings'],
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
  readonly trials: Screen;
  readonly store: Screen;
  readonly feedback: Screen;
  private bindings?: Screen;
  private readonly status = new Bound(h('div', { class: 'fe-status' }));
  private readonly error = new Bound(h('div', { class: 'fe-error' }));
  private readonly nameInput: HTMLInputElement;
  private readonly serverInput: HTMLInputElement;
  private readonly pauseLoadout: HTMLButtonElement;
  private readonly pausePlayers: HTMLButtonElement;
  private readonly pauseInfo = new Bound(h('div', { class: 'fe-status' }));
  private readonly restartNote = new Bound(h('div', { class: 'fe-note hidden' }));
  private readonly hostInfo = new Bound(h('div', { class: 'fe-status' }));

  onPlay: () => void = () => {};
  onPractice: () => void = () => {};
  /** Host a match in this browser and invite friends by link (Sprint 10). */
  onHost: () => void = () => {};
  /** Copy the invite link of the match this browser hosts. */
  onInvite: () => void = () => {};
  onResume: () => void = () => {};
  onLoadout: () => void = () => {};
  onMainMenu: () => void = () => {};
  /** A setting changed (already saved). */
  onSetting: (s: Settings, key: keyof Settings) => void = () => {};
  onRestart: () => void = () => {};
  /** Online services are configured: open the online screen. */
  onOnline: () => void = () => {};
  onPlayers: () => void = () => {};
  /** Start the interactive tutorial (offline). */
  onTutorial: () => void = () => {};
  /** Run a time-trial course (a route map id). */
  onTrials: (course: string) => void = () => {};
  /** Send closed-alpha feedback; resolves true when it arrived. */
  onFeedback: (text: string) => Promise<boolean> = async () => false;
  /** Key bindings changed (already saved). */
  onBindings: (b: Bindings) => void = () => {};
  /** Language changed: main.ts reloads so every string is redrawn. */
  onLanguage: (code: string) => void = () => {};

  constructor(
    readonly settings: Settings,
    private readonly ctx: {
      offline: boolean;
      /** The quality tier running now (a change applies after a restart). */
      tier: QualityTier;
      /** Current key bindings (edited in place by the rebind screen). */
      bindings: Bindings;
      /** The tutorial has been finished (or skipped) on this browser. */
      tutorialDone: boolean;
      name: string;
      server: string;
      build: string;
      /** Online services configured (sign-in, browser, quick play). */
      online?: boolean;
      /** This page is the tutorial (?tutorial=1): the menu's job is to start it. */
      tutorial?: boolean;
      /** No server to join (the public site): play means hosting a match or practice. */
      hostOnly?: boolean;
      /** This browser hosts the match: the link friends open to join. */
      invite?: string;
      /** Joining a match a friend's browser hosts: its invite code. */
      joining?: string;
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
        h('div', { class: 'fe-logo', text: 'CLUCKSTORM' }),
        h('div', { class: 'fe-sub', text: 'Barnyard Jetpack Brawl · Capture the Golden Egg' }),
        h(
          'div',
          { class: 'fe-card' },
          h('label', { class: 'fe-field' }, h('span', { text: 'Name' }), this.nameInput),
          ctx.tutorial ? btn('Start tutorial', () => this.play(), 'primary') : null,
          ctx.tutorialDone || ctx.tutorial
            ? null
            : btn(t('menu.tutorial'), () => this.onTutorial(), 'primary'),
          ctx.online
            ? btn(t('menu.playOnline'), () => this.onOnline(), ctx.tutorialDone ? 'primary' : '')
            : null,
          ctx.invite ? this.inviteBox(ctx.invite) : null,
          ctx.joining
            ? h('div', { class: 'fe-note', text: `Joining a friend's match (code ${ctx.joining})` })
            : null,
          ctx.offline || ctx.online || ctx.invite || ctx.joining || ctx.hostOnly
            ? null
            : h('label', { class: 'fe-field' }, h('span', { text: 'Server' }), this.serverInput),
          (ctx.online && !ctx.server && !ctx.invite && !ctx.joining) ||
            (ctx.hostOnly && !ctx.offline) ||
            ctx.tutorial
            ? null
            : btn(
                ctx.offline ? 'Practice' : 'Play',
                () => this.play(),
                ctx.invite || ctx.joining || (!ctx.online && ctx.tutorialDone) ? 'primary' : '',
              ),
          ctx.invite || ctx.joining
            ? null
            : btn('Host a match', () => this.onHost(), ctx.hostOnly ? 'primary' : ''),
          btn(ctx.offline ? 'Play online' : 'Practice offline', () => this.onPractice()),
          h(
            'div',
            { class: 'fe-grid' },
            ctx.tutorialDone && !ctx.tutorial
              ? btn(t('menu.tutorial'), () => this.onTutorial())
              : null,
            btn(t('menu.timeTrials'), () => this.stack.push(this.trials)),
            btn(t('menu.store'), () => this.stack.push(this.store)),
            btn(t('menu.settings'), () => this.stack.push(this.settingsScreen)),
            btn('Controls', () => this.stack.push(this.controls)),
            btn(t('menu.feedback'), () => this.stack.push(this.feedback)),
          ),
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
          ctx.invite ? btn('Copy invite link', () => this.onInvite()) : null,
          btn('Settings', () => this.stack.push(this.settingsScreen)),
          btn('Controls', () => this.stack.push(this.controls)),
          btn(t('menu.feedback'), () => this.stack.push(this.feedback)),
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
            text: "Steal the enemy's golden egg and bring it to your own nest. Destroy their generator to cut power to turrets and stations; repair yours with the Watering Can.",
          }),
          btn('Back', () => this.stack.pop()),
        ),
      ),
    };
    this.trials = {
      name: 'trials',
      root: h(
        'div',
        { class: 'fe-screen' },
        h(
          'div',
          { class: 'fe-card' },
          h('div', { class: 'fe-title', text: t('trials.title') }),
          h('p', {
            class: 'fe-note',
            text: 'Race the developer ghost, then your own. Signed-in best times go on the leaderboard.',
          }),
          ...TRIAL_COURSES.map(([id, label]) => btn(label, () => this.onTrials(id))),
          btn('Back', () => this.stack.pop()),
        ),
      ),
    };
    this.store = {
      name: 'store',
      root: h(
        'div',
        { class: 'fe-screen' },
        h(
          'div',
          { class: 'fe-card' },
          h('div', { class: 'fe-title', text: t('menu.store') }),
          h('p', { class: 'fe-note', text: t('store.soon') }),
          btn('Back', () => this.stack.pop()),
        ),
      ),
    };
    this.feedback = { name: 'feedback', root: this.buildFeedback() };
    this.stack.push(this.main);
  }

  private buildFeedback(): HTMLElement {
    const text = h('textarea', {
      class: 'ui-item ui-input fe-feedback',
      maxlength: '2000',
      rows: '6',
      placeholder: t('feedback.placeholder'),
      'aria-label': t('feedback.title'),
    });
    const note = new Bound(h('div', { class: 'fe-status' }));
    const send = btn(
      t('feedback.send'),
      () => {
        const body = text.value.trim();
        if (body.length < 3) return;
        send.disabled = true;
        void this.onFeedback(body).then((ok) => {
          send.disabled = false;
          if (ok) text.value = '';
          note.text(ok ? t('feedback.thanks') : 'Could not send. Try again in a moment.');
        });
      },
      'primary',
    );
    return h(
      'div',
      { class: 'fe-screen' },
      h(
        'div',
        { class: 'fe-card' },
        h('div', { class: 'fe-title', text: t('feedback.title') }),
        text,
        send,
        note.el,
        btn('Back', () => this.stack.pop()),
      ),
    );
  }

  /** Name the player typed (cleaned). */
  get name(): string {
    return cleanName(this.nameInput.value);
  }

  get server(): string {
    return this.serverInput.value.trim();
  }

  private inviteBox(link: string): HTMLElement {
    return h(
      'div',
      { class: 'fe-invite' },
      h('div', { class: 'fe-note', text: 'You are hosting. Friends join with this link:' }),
      h('input', {
        class: 'ui-item ui-input',
        type: 'text',
        readonly: 'readonly',
        value: link,
        spellcheck: 'false',
        onclick: (e: Event) => (e.target as HTMLInputElement).select(),
      }),
      btn('Copy invite link', () => this.onInvite()),
      this.hostInfo.el,
    );
  }

  /** The hosted match's state, under the invite link. */
  setHostStatus(text: string, bad = false): void {
    this.hostInfo.text(text);
    this.hostInfo.el.classList.toggle('bad', bad);
  }

  private play(): void {
    if (this.nameInput.value && this.name.length < 2) {
      this.error.text('Names need at least 2 letters or digits.');
      return;
    }
    this.error.text('');
    this.settings.name = this.name;
    if (!this.ctx.offline && !this.ctx.invite && !this.ctx.joining)
      this.settings.server = this.server;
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
    type BoolKey =
      | 'invertY'
      | 'hints'
      | 'voice'
      | 'subtitles'
      | 'reducedMotion'
      | 'aimAssist'
      | 'hudKillFeed'
      | 'hudCompass'
      | 'hudSpeed';
    const check = (label: string, key: BoolKey) => {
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
    const select = <K extends 'language' | 'colorBlind'>(
      label: string,
      key: K,
      options: [string, string][],
    ) => {
      const el = h(
        'select',
        { class: 'ui-item ui-select', 'aria-label': label, data: { setting: key } },
        ...options.map(([v, l]) => h('option', { value: v, text: l, selected: v === s[key] })),
      );
      el.addEventListener('change', () => {
        (s as Record<K, string>)[key] = el.value;
        changed(key);
      });
      return h('label', { class: 'fe-row' }, h('span', { text: label }), el);
    };
    const language = select(t('settings.language'), 'language', [
      ['', 'Browser default'],
      ...LOCALES.map((c): [string, string] => [c, LOCALE_NAMES[c]]),
    ]);
    language.querySelector('select')!.addEventListener('change', () => this.onLanguage(s.language));
    return h(
      'div',
      { class: 'fe-screen' },
      h(
        'div',
        { class: 'fe-card wide' },
        h('div', { class: 'fe-title', text: 'Settings' }),
        language,
        h('div', { class: 'fe-section', text: 'Video' }),
        h('label', { class: 'fe-row' }, h('span', { text: 'Quality' }), quality),
        this.restartNote.el,
        slider('Field of view', 'fov', (v) => `${v.toFixed(0)}°`),
        h('div', { class: 'fe-section', text: 'Controls' }),
        slider('Mouse sensitivity', 'sensitivity', (v) => `${v.toFixed(2)}×`),
        check('Invert mouse Y', 'invertY'),
        check(t('settings.aimAssist'), 'aimAssist'),
        btn(t('settings.bindings'), () =>
          this.stack.push((this.bindings ??= this.bindingsScreen())),
        ),
        h('div', { class: 'fe-section', text: 'Accessibility' }),
        select(
          t('settings.colorblind'),
          'colorBlind',
          COLOR_BLIND_MODES.map((m): [string, string] => [
            m,
            t(`settings.colorblind.${m}` as const),
          ]),
        ),
        check(t('settings.subtitles'), 'subtitles'),
        check(t('settings.reducedMotion'), 'reducedMotion'),
        h('div', { class: 'fe-section', text: 'Audio' }),
        slider('Master', 'master', pct),
        slider('Effects', 'sfx', pct),
        slider('Interface', 'ui', pct),
        slider('Wind and ambience', 'ambience', pct),
        slider('Music', 'music', pct),
        slider('Announcer', 'announcer', pct),
        h('div', { class: 'fe-section', text: 'Team voice' }),
        check('Team voice (microphone)', 'voice'),
        h('label', { class: 'fe-row' }, h('span', { text: 'Push to talk' }), ptt),
        slider('Voice volume', 'voiceVolume', pct),
        h('div', { class: 'fe-section', text: 'Interface' }),
        check('Show control hints', 'hints'),
        h('div', { class: 'fe-section', text: t('settings.hud') }),
        slider('HUD scale', 'hudScale', pct),
        slider('HUD opacity', 'hudOpacity', pct),
        check('Kill feed', 'hudKillFeed'),
        check('Compass', 'hudCompass'),
        check('Speedometer', 'hudSpeed'),
        h('div', { class: 'fe-section', text: t('settings.crosshair') }),
        this.crosshairEditor(changed),
        btn('Back', () => this.stack.pop()),
      ),
    );
  }

  private crosshairEditor(changed: (key: keyof Settings) => void): HTMLElement {
    const c = this.settings.crosshair;
    const preview = h('div', { class: 'fe-xhair-preview', 'aria-hidden': 'true' });
    const draw = () => {
      preview.innerHTML = crosshairSvg(c);
      changed('crosshair');
    };
    const style = h(
      'select',
      { class: 'ui-item ui-select', 'aria-label': 'Crosshair style' },
      ...CROSSHAIR_STYLES.map((v) => h('option', { value: v, text: v, selected: v === c.style })),
    );
    style.addEventListener('change', () => {
      c.style = style.value as typeof c.style;
      draw();
    });
    const num = (label: string, key: 'size' | 'gap' | 'thickness', lo: number, hi: number) => {
      const input = h('input', {
        class: 'ui-item ui-range',
        type: 'range',
        min: String(lo),
        max: String(hi),
        step: '1',
        value: String(c[key]),
        'aria-label': label,
      });
      input.addEventListener('input', () => {
        c[key] = Number(input.value);
        draw();
      });
      return h('label', { class: 'fe-row' }, h('span', { text: label }), input);
    };
    const color = h('input', {
      class: 'ui-item',
      type: 'color',
      value: c.color,
      'aria-label': 'Crosshair colour',
    });
    color.addEventListener('input', () => {
      c.color = color.value;
      draw();
    });
    const flag = (label: string, key: 'outline' | 'dot') => {
      const input = h('input', {
        class: 'ui-item ui-check',
        type: 'checkbox',
        checked: c[key],
        'aria-label': label,
      });
      input.addEventListener('change', () => {
        c[key] = input.checked;
        draw();
      });
      return h('label', { class: 'fe-row' }, h('span', { text: label }), input);
    };
    preview.innerHTML = crosshairSvg(c);
    return h(
      'div',
      { class: 'fe-xhair' },
      preview,
      h('label', { class: 'fe-row' }, h('span', { text: 'Style' }), style),
      num('Size', 'size', 1, 30),
      num('Gap', 'gap', 0, 20),
      num('Thickness', 'thickness', 1, 6),
      h('label', { class: 'fe-row' }, h('span', { text: 'Colour' }), color),
      flag('Outline', 'outline'),
      flag('Centre dot', 'dot'),
      btn('Reset crosshair', () => {
        Object.assign(c, DEFAULT_CROSSHAIR);
        style.value = c.style;
        color.value = c.color;
        draw();
      }),
    );
  }

  /** Key bindings: click an action, press a key or mouse button (Esc cancels). */
  private bindingsScreen(): Screen {
    const b = this.ctx.bindings;
    const cells = new Map<Action, HTMLButtonElement>();
    let waiting: Action | null = null;
    const refresh = () => {
      for (const [a, el] of cells)
        el.textContent =
          a === waiting ? t('settings.rebind', { action: ACTION_LABELS[a] }) : bindingLabel(b, a);
    };
    const commit = (code: string) => {
      if (!waiting) return;
      if (code !== 'Escape') {
        rebind(b, waiting, code);
        saveBindings(b);
        this.onBindings(b);
      }
      waiting = null;
      refresh();
    };
    const onKey = (e: KeyboardEvent) => {
      if (!waiting) return;
      e.preventDefault();
      e.stopPropagation();
      commit(e.code);
    };
    const onMouse = (e: MouseEvent) => {
      if (!waiting || (e.target as HTMLElement).dataset.action === waiting) return;
      e.preventDefault();
      commit(`Mouse${e.button}`);
    };
    const rows = ACTIONS.map((a) => {
      const cell = h('button', {
        class: 'ui-item ui-btn small fe-bind',
        data: { action: a },
        on: {
          click: () => {
            waiting = a;
            refresh();
          },
        },
      });
      cells.set(a, cell);
      return h('tr', {}, h('td', { text: ACTION_LABELS[a] }), h('td', {}, cell));
    });
    refresh();
    const screen: Screen = {
      name: 'bindings',
      root: h(
        'div',
        { class: 'fe-screen' },
        h(
          'div',
          { class: 'fe-card wide' },
          h('div', { class: 'fe-title', text: t('settings.bindings') }),
          h('table', { class: 'fe-controls' }, ...rows),
          btn('Reset to defaults', () => {
            for (const a of ACTIONS) b[a] = [...DEFAULT_BINDINGS[a]];
            saveBindings(b);
            this.onBindings(b);
            refresh();
          }),
          btn('Back', () => this.stack.pop()),
        ),
      ),
      // While waiting for a key, the stack must not treat Esc as Back.
      key: () => waiting !== null,
    };
    // Inert unless an action is waiting for its key.
    addEventListener('keydown', onKey, true);
    addEventListener('mousedown', onMouse, true);
    return screen;
  }
}
