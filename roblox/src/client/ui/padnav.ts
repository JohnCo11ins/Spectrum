import { GuiService, Players, RunService } from '@rbxts/services';
import { usingPad } from '../binds';
import { pickerStatus } from '../pickerStage';
import { settingsStatus } from '../settings';
import { lobbyStatus } from './lobby';
import { lockerStatus } from './locker';
import { C, make } from './style';

/**
 * Menus with a controller (launch phase 3, item 107). When a menu is open and a controller is
 * in use, a button in it is picked out with a thick hay-coloured outline (its largest one, the
 * main action, to start), the stick and D-pad move between buttons as Roblox does, and A
 * presses. Closing the menu, or picking up the mouse, lets go.
 */
const player = Players.LocalPlayer;

function openMenu(gui: Instance): ScreenGui | undefined {
  const names: [boolean, string][] = [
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

/** The menu's main button: its biggest visible one. */
function firstButton(menu: ScreenGui): GuiButton | undefined {
  let best: GuiButton | undefined;
  let area = 0;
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

  let last = 0;
  RunService.RenderStepped.Connect(() => {
    const now = os.clock();
    if (now - last < 0.15) return;
    last = now;
    const pad = usingPad();
    const menu = pad ? openMenu(gui) : undefined;
    const sel = GuiService.SelectedObject;
    if (!menu) {
      // Our menus only: Roblox's own (its Escape menu) keeps its selection.
      if (sel && sel.IsDescendantOf(gui) && (!pad || !shown(sel))) GuiService.SelectedObject = undefined;
      return;
    }
    if (sel && sel.IsDescendantOf(menu) && shown(sel)) return;
    const first = firstButton(menu);
    if (first) GuiService.SelectedObject = first;
  });
}
