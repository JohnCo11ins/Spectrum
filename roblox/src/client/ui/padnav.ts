import { GuiService, Players, RunService, UserInputService } from '@rbxts/services';
import { cursorStatus, usingPad } from '../binds';
import { pickerStatus } from '../pickerStage';
import { settingsStatus } from '../settings';
import { lobbyStatus } from './lobby';
import { lockerStatus } from './locker';
import { confirmStatus } from './kit';
import { onScreen, padTabs, startPadBack, topPopup } from './menus';
import { topLayer } from 'shared/padstack';
import { C, LAYER, make } from './style';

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

/** The full-screen menus, and how high each draws; the pop-ups add themselves (padPopup in ui/menus.ts). */
const MENUS: { name: string; order: number; open: () => boolean }[] = [
  { name: 'CluckstormPicker', order: LAYER.picker, open: () => pickerStatus.open },
  // Behind hero select it is still open, but has nothing on screen.
  { name: 'Lobby', order: LAYER.lobby, open: () => lobbyStatus.open && !lobbyStatus.loadout },
  { name: 'Locker', order: LAYER.locker, open: () => lockerStatus.open },
  { name: 'Settings', order: LAYER.settings, open: () => settingsStatus.open },
  { name: 'Confirm', order: LAYER.confirm, open: () => confirmStatus.open },
];
/** The lobby's own buttons that live on screens of their own: the cog, LOCKER, the camera and the friends list. */
const LOBBY_TOO = ['Settings', 'Locker', 'PhotoButton', 'Social'];

/** What has the controller: the highest menu or pop-up that is up. */
function openMenu(gui: Instance): Instance | undefined {
  const i = topLayer(MENUS.map((m) => ({ order: m.order, open: m.open() })));
  const pop = topPopup();
  if (pop && (i < 0 || pop.order >= MENUS[i].order)) return pop.root;
  return i >= 0 ? gui.FindFirstChild(MENUS[i].name) : undefined;
}

/** May the outline be here, with `menu` on top? */
function belongs(sel: GuiObject, menu: Instance): boolean {
  if (!sel.Selectable || !onScreen(sel)) return false;
  if (sel.IsDescendantOf(menu)) return true;
  return menu.Name === 'Lobby' && LOBBY_TOO.includes(sel.FindFirstAncestorWhichIsA('ScreenGui')?.Name ?? '');
}

/**
 * The menu's main button: the one the screen names with the PadFirst attribute (UI audit E22),
 * otherwise its biggest visible one.
 */
function firstButton(menu: Instance): GuiButton | undefined {
  let best: GuiButton | undefined;
  let area = 0;
  for (const d of menu.GetDescendants())
    if (d.IsA('GuiButton') && d.Selectable && d.GetAttribute('PadFirst') === true && onScreen(d)) return d;
  for (const d of menu.GetDescendants()) {
    if (!d.IsA('GuiButton') || !d.Selectable || !onScreen(d)) continue;
    const a = d.AbsoluteSize.X * d.AbsoluteSize.Y;
    if (a > area) {
      area = a;
      best = d;
    }
  }
  return best;
}

/** Is all of this button inside the screen? */
function arrived(b: GuiObject): boolean {
  const room = b.FindFirstAncestorWhichIsA('ScreenGui')?.AbsoluteSize;
  if (!room) return false;
  const at = b.AbsolutePosition;
  const to = at.add(b.AbsoluteSize);
  // Up and down is looser: positions are counted from under Roblox's top bar.
  return at.X >= 0 && to.X <= room.X && to.Y > 0 && at.Y < room.Y;
}

export function startPadNav(): void {
  startPadBack();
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

  /** The menu that had the controller last time, and where the outline was in each. */
  let current: Instance | undefined;
  let since = 0;
  /** It has only just come up: the outline isn't in it yet. */
  let fresh = false;
  const places = new Map<Instance, GuiObject>();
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
      current = undefined;
      places.clear();
      // Our menus only: Roblox's own (its Escape menu) keeps its selection.
      // In a fight nothing keeps it: Roblox hops it from the lobby's buttons on to the map or the
      // like, and A, the jump button, would press that (launch audit).
      if (sel && sel.IsDescendantOf(gui) && (!pad || !onScreen(sel) || !cursorStatus.free)) GuiService.SelectedObject = undefined;
      return;
    }
    // Another menu came up, or the one on top closed: back to where you were in this one, not to
    // whatever was nearest to the button that went (Roblox's own pick).
    const moved = menu !== current;
    if (moved) {
      since = now;
      fresh = true;
    }
    current = menu;
    if (!fresh && sel && belongs(sel, menu)) {
      places.set(menu, sel);
      return;
    }
    for (const [m] of places) if (!m.IsDescendantOf(gui)) places.delete(m);
    const was = fresh ? places.get(menu) : undefined;
    const first = was && belongs(was, menu) ? was : firstButton(menu);
    // Still sliding in: Roblox moves the outline off a button that isn't on the screen yet, on to
    // any that is. Wait for it (not for long: it may just be further down a list).
    if (first && now - since < 0.8 && !arrived(first)) {
      if (sel && sel.IsDescendantOf(gui)) GuiService.SelectedObject = undefined;
      return;
    }
    fresh = false;
    if (first) GuiService.SelectedObject = first;
    // Nothing to press yet (a sack still shaking): let go, so A can't press what's behind it.
    else if (sel && sel.IsDescendantOf(gui)) GuiService.SelectedObject = undefined;
  });
}
