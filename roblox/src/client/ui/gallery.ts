import { Players, RunService } from '@rbxts/services';
import { C, LAYER, TYPE, body, button, plate, screen, setDisabled, setSelected, title } from './style';
import {
  badge, bar, closeButton, confirm, countdown, emptyState, keyCap, scrollArea, setBusy, slider, tabBar, toast, toggleSwitch, tooltip,
} from './kit';

/**
 * The parts gallery (UI audit phase 3): every shared part in every state on one screen, to check
 * them by eye in Studio. Set the player attribute DevKit to true to show it, nil to hide it.
 * Studio only; players never see it.
 */
export function startGallery(): void {
  if (!RunService.IsStudio()) return;
  const player = Players.LocalPlayer;
  let canvas: Frame | undefined;
  const show = () => {
    canvas?.Parent?.Destroy();
    canvas = undefined;
    if (player.GetAttribute('DevKit') !== true) return;
    canvas = screen('Gallery', LAYER.rewards - 1);
    const p = plate(canvas, { AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.5), Size: UDim2.fromOffset(1180, 640) }, undefined);
    title(p, { Text: 'PARTS GALLERY', Position: UDim2.fromOffset(24, 14), Size: UDim2.fromOffset(400, 34), TextXAlignment: Enum.TextXAlignment.Left, TextColor3: C.hay });
    closeButton(p, { Position: new UDim2(1, -14, 0, 14) }, () => player.SetAttribute('DevKit', undefined));
    const label = (text: string, x: number, y: number) =>
      body(p, { Text: text, Position: UDim2.fromOffset(x, y), Size: UDim2.fromOffset(200, 16), TextScaled: false, TextSize: TYPE.min, TextColor3: C.muted, TextXAlignment: Enum.TextXAlignment.Left });

    // Buttons: main, quiet, selected, disabled, busy, with a badge.
    label('BUTTONS: main, quiet, picked, off, busy, badge', 24, 62);
    button(p, { Text: 'PLAY', Position: UDim2.fromOffset(24, 82), Size: UDim2.fromOffset(120, 44) }, C.hay);
    button(p, { Text: 'QUIET', Position: UDim2.fromOffset(154, 82), Size: UDim2.fromOffset(120, 44) }, C.secondary);
    const picked = button(p, { Text: 'PICKED', Position: UDim2.fromOffset(284, 82), Size: UDim2.fromOffset(120, 44) }, C.secondary);
    setSelected(picked, true);
    const off = button(p, { Text: 'OFF', Position: UDim2.fromOffset(414, 82), Size: UDim2.fromOffset(120, 44) }, C.hay);
    setDisabled(off, true);
    const busy = button(p, { Text: 'SEND', Position: UDim2.fromOffset(544, 82), Size: UDim2.fromOffset(120, 44) }, C.hay);
    setBusy(busy, true);
    const withBadge = button(p, { Text: 'LOCKER', Position: UDim2.fromOffset(684, 82), Size: UDim2.fromOffset(120, 44), TextColor3: C.light }, C.wood);
    badge(withBadge, '3');
    const danger = button(p, { Text: 'ASK FIRST', Position: UDim2.fromOffset(830, 82), Size: UDim2.fromOffset(150, 44), TextColor3: C.light }, C.bad);
    danger.Activated.Connect(() => confirm('ARE YOU SURE?', 'This is the "are you sure?" question every risky button asks.', 'YES', () => toast('DONE', 'You said yes.', C.reward)));

    // Tabs.
    label('TABS', 24, 140);
    const tabs = tabBar(p, UDim2.fromOffset(24, 160), [
      { key: 'a', label: 'LOCKER', width: 100 }, { key: 'b', label: 'SEASON', width: 100 }, { key: 'c', label: 'STORE', width: 100 },
    ], 40, (k) => tabs.select(k));
    tabs.select('a');

    // Switches and sliders.
    label('SWITCHES AND SLIDERS', 24, 214);
    toggleSwitch(p, { Position: UDim2.fromOffset(24, 236) }, true, () => undefined);
    toggleSwitch(p, { Position: UDim2.fromOffset(100, 236) }, false, () => undefined);
    slider(p, { Position: UDim2.fromOffset(180, 236), Size: UDim2.fromOffset(260, 32) }, 0, 1, 0.05, 0.6, (v) => `${math.floor(v * 100 + 0.5)}%`, () => undefined);

    // Bars.
    label('BARS: empty, part, full', 24, 286);
    bar(p, { Position: UDim2.fromOffset(24, 308), Size: UDim2.fromOffset(200, 12) }, C.hay, 0);
    bar(p, { Position: UDim2.fromOffset(24, 328), Size: UDim2.fromOffset(200, 12) }, C.sky, 0.45);
    bar(p, { Position: UDim2.fromOffset(24, 348), Size: UDim2.fromOffset(200, 12) }, C.reward, 1);

    // Tooltip, key caps, countdown.
    label('TOOLTIP (rest the mouse on it), KEY CAPS', 24, 378);
    const tip = button(p, { Text: 'HOVER ME', Position: UDim2.fromOffset(24, 398), Size: UDim2.fromOffset(150, 40) }, C.secondary);
    tooltip(tip, 'A tooltip says what something does or how to get it.');
    keyCap(p, { Position: UDim2.fromOffset(190, 403) }, 'E');
    keyCap(p, { Position: UDim2.fromOffset(232, 403) }, 'Shift');
    keyCap(p, { Position: UDim2.fromOffset(314, 403) }, 'Space');
    label('COUNTDOWN', 24, 452);
    const cd = countdown(p, { Position: UDim2.fromOffset(24, 470), Size: UDim2.fromOffset(120, 80) });
    task.spawn(() => {
      for (let n = 3; n >= 0 && cd.label.Parent; n--) {
        cd.set(n);
        task.wait(1);
      }
    });

    // Empty state and a scroll area.
    label('EMPTY STATE', 520, 140);
    emptyState(p, { Position: UDim2.fromOffset(520, 162) }, 'NOTHING HERE YET', 'Play a match and this fills in.');
    label('SCROLL AREA (fades show more)', 520, 270);
    const list = new Instance('ScrollingFrame');
    list.BackgroundColor3 = C.pill;
    list.BackgroundTransparency = 0.2;
    list.BorderSizePixel = 0;
    list.Position = UDim2.fromOffset(520, 292);
    list.Size = UDim2.fromOffset(420, 200);
    list.AutomaticCanvasSize = Enum.AutomaticSize.Y;
    list.CanvasSize = UDim2.fromOffset(0, 0);
    list.Parent = p;
    const layout = new Instance('UIListLayout');
    layout.Padding = new UDim(0, 6);
    layout.Parent = list;
    for (let i = 1; i <= 12; i++) body(list, { Text: `Row ${i}`, Size: new UDim2(1, -16, 0, 28), TextScaled: false, TextSize: TYPE.body, TextXAlignment: Enum.TextXAlignment.Left });
    scrollArea(list, C.pill);

    const t = button(p, { Text: 'SHOW TOASTS', Position: UDim2.fromOffset(990, 560), Size: UDim2.fromOffset(170, 44) }, C.secondary);
    t.Activated.Connect(() => {
      for (let i = 1; i <= 5; i++) toast(`TOAST ${i}`, i <= 3 ? 'Three show at once.' : 'This one waited its turn.', i % 2 === 0 ? C.reward : C.hay);
    });
  };
  player.GetAttributeChangedSignal('DevKit').Connect(show);
  show();
}
