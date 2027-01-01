import { Players } from '@rbxts/services';
import { CUSTOM_AI, CUSTOM_TIMES, DEFAULT_CUSTOM, TIME_WORDS, cleanCode, type CustomMatch } from 'shared/custom';
import { CITY_TESTER, mayChoose } from 'shared/citygate';
import { MODES, MODE_IDS } from 'shared/modes';
import { matchState, remote } from 'shared/net';
import { closeButton } from './kit';
import { customStatus, padPopup } from './menus';
import { BODY, C, DISPLAY, LAYER, TYPE, body, button, corner, make, plate, popIn, screen, setDisabled, setSelected, stroke, title } from './style';

/**
 * Custom matches (AAA audit 7.20): make one for your friends, or join one with its code. The
 * server does the work (server/game/custom.ts); this is the card for it, opened from the lobby.
 */
export { customStatus };

const want: CustomMatch = { ...DEFAULT_CUSTOM };
let shut: (() => void) | undefined;

function chooser<T extends string>(parent: Instance, y: number, label: string, ids: readonly T[], word: (id: T) => string, get: () => T, set: (id: T) => void): void {
  title(parent, { Text: label, Position: UDim2.fromOffset(24, y + 9), Size: UDim2.fromOffset(110, 20), TextScaled: false, TextSize: TYPE.small + 2, TextColor3: C.light, TextXAlignment: Enum.TextXAlignment.Left });
  const w = (412 - (ids.size() - 1) * 6) / ids.size();
  const all = ids.map((id, i) => {
    const b = button(parent, { Text: word(id), Position: UDim2.fromOffset(140 + i * (w + 6), y), Size: UDim2.fromOffset(w, 38) }, C.secondary);
    make('UITextSizeConstraint', { MaxTextSize: 16 }, b);
    return b;
  });
  const show = () => all.forEach((b, i) => setSelected(b, ids[i] === get()));
  all.forEach((b, i) => b.Activated.Connect(() => {
    set(ids[i]);
    show();
  }));
  show();
}

/** The words for a custom match's options, for the lobby's panel. */
export function customWords(): { code: string; host: string; mode: string; ai: string; time: string } | undefined {
  const s = matchState();
  const code = s.GetAttribute('customCode');
  if (!typeIs(code, 'string')) return undefined;
  const mode = s.GetAttribute('customMode');
  const ai = s.GetAttribute('customAI');
  const time = CUSTOM_TIMES.find((t) => t === s.GetAttribute('customTime')) ?? 'any';
  return {
    code, host: `${s.GetAttribute('customHost') ?? ''}`, mode: MODES[MODE_IDS.find((m) => m === mode) ?? DEFAULT_CUSTOM.mode].name,
    ai: ai === 'none' ? 'None' : `${ai ?? 'normal'}`.gsub('^%l', (c) => c.upper())[0], time: TIME_WORDS[time],
  };
}

export function closeCustom(): void {
  shut?.();
}

let canvas: Frame | undefined;

export function openCustom(): void {
  if (customStatus.open) return;
  customStatus.open = true;
  canvas ??= make('Frame', { BackgroundTransparency: 1, Size: UDim2.fromScale(1, 1) }, screen('Custom', LAYER.locker, false, 0, undefined, { x: 600, y: 464 }));
  const root = canvas;
  root.ClearAllChildren();
  make('Frame', { BackgroundColor3: new Color3(0, 0, 0), BackgroundTransparency: 0.45, Active: true, Position: UDim2.fromScale(-1, -1), Size: UDim2.fromScale(3, 3) }, root);
  const card = plate(root, { AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.5), Size: UDim2.fromOffset(580, 452), ZIndex: 2 }, undefined);
  title(card, { Text: 'CUSTOM MATCH', Position: UDim2.fromOffset(24, 14), Size: UDim2.fromOffset(400, 32), TextColor3: C.hay, TextXAlignment: Enum.TextXAlignment.Left });
  body(card, { Text: 'For friends with the code. Half XP, and wins and challenges don’t count.', Position: UDim2.fromOffset(24, 50), Size: UDim2.fromOffset(530, 20), TextScaled: false, TextSize: TYPE.small + 1, TextColor3: C.muted, TextXAlignment: Enum.TextXAlignment.Left });

  // The mode, one at a time.
  title(card, { Text: 'MODE', Position: UDim2.fromOffset(24, 95), Size: UDim2.fromOffset(110, 20), TextScaled: false, TextSize: TYPE.small + 2, TextColor3: C.light, TextXAlignment: Enum.TextXAlignment.Left });
  const modeName = title(card, { Text: '', Position: UDim2.fromOffset(190, 86), Size: UDim2.fromOffset(312, 38), TextScaled: false, TextSize: 20, TextColor3: C.hay });
  const step = (by: number) => {
    const open = MODE_IDS.filter((m) => mayChoose(m, Players.LocalPlayer.GetAttribute(CITY_TESTER) === true));
    want.mode = open[(math.max(0, open.indexOf(want.mode)) + by + open.size()) % open.size()];
    modeName.Text = MODES[want.mode].name.upper();
  };
  button(card, { Text: '<', Position: UDim2.fromOffset(140, 86), Size: UDim2.fromOffset(44, 38) }, C.secondary).Activated.Connect(() => step(-1));
  button(card, { Text: '>', Position: UDim2.fromOffset(508, 86), Size: UDim2.fromOffset(44, 38) }, C.secondary).Activated.Connect(() => step(1));
  step(0);
  chooser(card, 134, 'AI PLAYERS', CUSTOM_AI, (a) => a.upper(), () => want.ai, (a) => (want.ai = a));
  chooser(card, 182, 'TIME OF DAY', CUSTOM_TIMES, (t) => TIME_WORDS[t], () => want.time, (t) => (want.time = t));
  const create = button(card, { Text: 'GET A CODE', Position: UDim2.fromOffset(140, 234), Size: UDim2.fromOffset(412, 48) }, C.hay);
  create.SetAttribute('PadFirst', true);

  make('Frame', { BackgroundColor3: C.cream, BackgroundTransparency: 0.8, BorderSizePixel: 0, Position: UDim2.fromOffset(24, 300), Size: UDim2.fromOffset(530, 1) }, card);
  title(card, { Text: 'HAVE A CODE?', Position: UDim2.fromOffset(24, 327), Size: UDim2.fromOffset(112, 20), TextScaled: false, TextSize: TYPE.small + 2, TextColor3: C.light, TextXAlignment: Enum.TextXAlignment.Left });
  const entry = make('TextBox', {
    BackgroundColor3: C.pill, BorderSizePixel: 0, Position: UDim2.fromOffset(140, 314), Size: UDim2.fromOffset(250, 46), Font: DISPLAY, TextSize: 24,
    TextColor3: C.light, PlaceholderText: '6 LETTERS', PlaceholderColor3: C.muted, Text: '', ClearTextOnFocus: false,
  }, card);
  corner(entry, 10);
  stroke(entry, C.cream, 2, 0.6);
  const join = button(card, { Text: 'JOIN', Position: UDim2.fromOffset(402, 314), Size: UDim2.fromOffset(150, 46) }, C.good);
  const note = make('TextLabel', { BackgroundTransparency: 1, Font: BODY, TextSize: TYPE.body, TextColor3: C.cream, TextWrapped: true, TextXAlignment: Enum.TextXAlignment.Left, TextYAlignment: Enum.TextYAlignment.Top, Position: UDim2.fromOffset(24, 378), Size: UDim2.fromOffset(530, 60), Text: '' }, card);

  let made: string | undefined;
  const busy = (on: boolean) => {
    setDisabled(create, on);
    setDisabled(join, on);
  };
  const go = () => {
    const code = cleanCode(entry.Text);
    if (code === undefined) {
      note.Text = 'A code is six letters and numbers. Check it and try again.';
      return;
    }
    busy(true);
    note.Text = 'Finding that match…';
    remote('Custom').FireServer('join', code);
    // No answer (pressed too quickly, say): let them try again.
    task.delay(12, () => {
      if (!card.Parent || note.Text !== 'Finding that match…') return;
      busy(false);
      note.Text = 'That took too long. Try again in a moment.';
    });
  };
  create.Activated.Connect(() => {
    busy(true);
    note.Text = 'Getting a server ready…';
    remote('Custom').FireServer('make', { ...want });
    // The server didn't answer (asked for too quickly, say): let them try again.
    task.delay(12, () => {
      if (card.Parent && made === undefined && note.Text === 'Getting a server ready…') {
        busy(false);
        note.Text = 'That took too long. Try again in a moment.';
      }
    });
  });
  join.Activated.Connect(go);
  entry.FocusLost.Connect((enter) => enter && go());
  const conn = remote('Custom').OnClientEvent.Connect((what: unknown, arg: unknown) => {
    if (what === 'fail') {
      busy(false);
      note.Text = typeIs(arg, 'string') ? arg : 'That didn’t work. Try again in a moment.';
    } else if (what === 'going') {
      note.Text = 'Going there now…';
      task.delay(25, () => card.Parent && busy(false));
    } else if (what === 'made' && typeIs(arg, 'string')) {
      made = arg;
      // Studio puts the options on this server: nothing to travel to.
      if (matchState().GetAttribute('customCode') === arg) return closeCustom();
      busy(false);
      entry.Text = arg;
      note.Text = `Your code is ${arg}. Give it to your friends, then press JOIN. It works for three hours.`;
      popIn(join);
    }
  });
  closeButton(card, { AnchorPoint: new Vector2(1, 0), Position: new UDim2(1, -12, 0, 12), Size: UDim2.fromOffset(40, 40) }, closeCustom);
  shut = () => {
    conn.Disconnect();
    root.ClearAllChildren();
    customStatus.open = false;
    shut = undefined;
  };
  padPopup(card, LAYER.locker, closeCustom);
  popIn(card);
}
