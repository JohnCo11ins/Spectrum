import { GuiService, Players, RunService, UserInputService } from '@rbxts/services';
import { usingPad } from '../binds';
import { pickerStatus } from '../pickerStage';
import { settingsStatus } from '../settings';
import { lobbyStatus } from './lobby';
import { lockerStatus } from './locker';
import { confirmStatus } from './kit';
import { padTabs } from './menus';
import { C, make } from './style';

/**
 * Menus with a controller (launch phase 3, item 107). When a menu is open and a controller is
 * in use, a button in it is picked out with a thick hay-coloured outline (its largest one, the
 * main action, to start), the stick and D-pad move between buttons as Roblox does, and A
 * presses. Closing the menu, or picking up the mouse, lets go.
 *
 * The arrow keys do the same for a keyboard, with Enter to press (AAA audit phase 10: everything can be
 * used without a mouse): the first arrow in an open menu starts it, and moving the mouse ends it.
 */
const player = Players.LocalPlayer;

function openMenu(gui: Instance): ScreenGui | undefined {
  const names: [boolean, string][] = [
    [confirmStatus.open, 'Confirm'],
    [settingsStatus.open, 'Settings'],
    [lockerStatus.open, 'Locker'],
    [lobbyStatus.open, 'Lobby'],
    [pickerStatus.open, 'CluckstormPicker'],
  ];
  for (const [open, name] of names) if (open) return gui.FindFirstChild(name) as ScreenGui | undefined;
  return undefined;
}

function shown(g: GuiObject): boolean {
  let x: Instance | undefined = g;
  while (x && x.IsA('GuiObject')) {
    if (!x.Visible) return false;
    x = x.Parent;
  }
  return x === undefined || !x.IsA('ScreenGui') || x.Enabled;
}

/**
 * The menu's main button: the one the screen names with the PadFirst attribute (UI audit E22),
 * otherwise its biggest visible one.
 */
function firstButton(menu: ScreenGui): GuiButton | undefined {
  let best: GuiButton | undefined;
  let area = 0;
  for (const d of menu.GetDescendants())
    if (d.IsA('GuiButton') && d.Selectable && d.GetAttribute('PadFirst') === true && shown(d)) return d;
  for (const d of menu.GetDescendants()) {
    if (!d.IsA('GuiButton') || !d.Selectable || !shown(d)) continue;
    const a = d.AbsoluteSize.X * d.AbsoluteSize.Y;
    if (a > area) {
      area = a;
      best = d;
    }
  }
  return best;
}

export function startPadNav(): void {
  const gui = player.WaitForChild('PlayerGui') as PlayerGui;
  const ring = make('Frame', { Name: 'PadSelection', BackgroundTransparency: 1, Size: UDim2.fromScale(1, 1) });
  make('UIStroke', { Color: C.hay, Thickness: 4, ApplyStrokeMode: Enum.ApplyStrokeMode.Border }, ring);
  make('UICorner', { CornerRadius: new UDim(0, 8) }, ring);
  gui.SelectionImageObject = ring;
  const ringCorner = ring.FindFirstChildOfClass('UICorner')!;
  const ringStroke = ring.FindFirstChildOfClass('UIStroke')!;

  GuiService.GetPropertyChangedSignal('SelectedObject').Connect(() => {
    const sel = GuiService.SelectedObject;
    if (!sel || !sel.IsDescendantOf(gui)) return;
    // The outline takes the shape of what it marks: round for round buttons, card corners for
    // cards, and a thinner line on small things (UI audit E23).
    const c = sel.FindFirstChildOfClass('UICorner');
    ringCorner.CornerRadius = c ? c.CornerRadius : new UDim(0, 4);
    ringStroke.Thickness = math.min(sel.AbsoluteSize.X, sel.AbsoluteSize.Y) < 44 ? 3 : 4;
    // Keep it in view inside a scrolling list (UI audit E25).
    let x: Instance | undefined = sel.Parent;
    while (x && !x.IsA('ScrollingFrame') && !x.IsA('ScreenGui')) x = x.Parent;
    if (x && x.IsA('ScrollingFrame')) {
      const sf = x;
      const top = sel.AbsolutePosition.Y - sf.AbsolutePosition.Y;
      const bottom = top + sel.AbsoluteSize.Y;
      const view = sf.AbsoluteWindowSize.Y;
      const margin = 24;
      if (top < margin) sf.CanvasPosition = new Vector2(sf.CanvasPosition.X, math.max(0, sf.CanvasPosition.Y + top - margin));
      else if (bottom > view - margin) sf.CanvasPosition = new Vector2(sf.CanvasPosition.X, sf.CanvasPosition.Y + bottom - view + margin);
      const left = sel.AbsolutePosition.X - sf.AbsolutePosition.X;
      const right = left + sel.AbsoluteSize.X;
      const wide = sf.AbsoluteWindowSize.X;
      if (left < 0) sf.CanvasPosition = new Vector2(math.max(0, sf.CanvasPosition.X + left - margin), sf.CanvasPosition.Y);
      else if (right > wide) sf.CanvasPosition = new Vector2(sf.CanvasPosition.X + right - wide + margin, sf.CanvasPosition.Y);
    }
  });

  // LB and RB: the open menu's previous and next tab (UI audit E24).
  UserInputService.InputBegan.Connect((input) => {
    if (input.KeyCode !== Enum.KeyCode.ButtonL1 && input.KeyCode !== Enum.KeyCode.ButtonR1) return;
    const menu = openMenu(gui);
    const step = menu ? padTabs.get(menu.Name) : undefined;
    if (!step) return;
    step(input.KeyCode === Enum.KeyCode.ButtonR1 ? 1 : -1);
    // The selection may have gone with the old tab: start again from the new one's first button.
    task.defer(() => {
      const first = menu ? firstButton(menu) : undefined;
      if (first && usingPad()) GuiService.SelectedObject = first;
    });
  });

  let arrows = false;
  const ARROWS: Enum.KeyCode[] = [Enum.KeyCode.Up, Enum.KeyCode.Down, Enum.KeyCode.Left, Enum.KeyCode.Right];
  UserInputService.InputBegan.Connect((input) => {
    if (!arrows && ARROWS.includes(input.KeyCode) && UserInputService.GetFocusedTextBox() === undefined && openMenu(gui)) arrows = true;
    // A page of reading has nothing on it to pick: up and down scroll it.
    const sel = GuiService.SelectedObject;
    if (sel?.IsA('ScrollingFrame') && (input.KeyCode === Enum.KeyCode.Up || input.KeyCode === Enum.KeyCode.Down)) {
      sel.NextSelectionUp = sel;
      sel.NextSelectionDown = sel;
      sel.CanvasPosition = new Vector2(sel.CanvasPosition.X, math.max(0, sel.CanvasPosition.Y + (input.KeyCode === Enum.KeyCode.Down ? 90 : -90)));
    }
  });
  UserInputService.InputChanged.Connect((input) => {
    if (arrows && input.UserInputType === Enum.UserInputType.MouseMovement && input.Delta.Magnitude > 3) arrows = false;
  });

  let last = 0;
  RunService.RenderStepped.Connect(() => {
    const now = os.clock();
    if (now - last < 0.15) return;
    last = now;
    const pad = usingPad() || arrows;
    const menu = pad ? openMenu(gui) : undefined;
    const sel = GuiService.SelectedObject;
    if (!menu) {
      arrows = false;
      // Our menus only: Roblox's own (its Escape menu) keeps its selection.
      if (sel && sel.IsDescendantOf(gui) && (!pad || !shown(sel))) GuiService.SelectedObject = undefined;
      return;
    }
    if (sel && sel.IsDescendantOf(menu) && shown(sel)) return;
    const first = firstButton(menu);
    if (first) GuiService.SelectedObject = first;
  });
}
