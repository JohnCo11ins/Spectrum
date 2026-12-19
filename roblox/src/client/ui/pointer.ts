import { GuiService, Players, RunService, UserInputService } from '@rbxts/services';
import type { Pointer } from 'shared/settings';
import { cursorStatus } from '../binds';
import { inputKind } from '../holding';
import { playerSettings } from '../settings';
import { C, make } from './style';

/**
 * The farm's own mouse pointer (AAA audit 10.20): a gold arrow with a dark edge, in three sizes, so it
 * stands out on the menus. Settings can go back to the computer's own.
 */
const SIZE: Record<Pointer, number> = { small: 0.9, medium: 1.25, large: 1.9, system: 0 };
/** The arrow's corners in pixels, from its tip. */
const SHAPE = [[0, 0], [0, 17], [4, 13.4], [6.9, 20], [9.9, 18.7], [7, 12.2], [12.4, 12.2]];
const STEP = 0.5;
/** Drawn this many times over size and shrunk, since offsets are whole pixels. */
const FINE = 4;

/** True while ours is drawn, so the computer's is hidden. Read by hud.ts. */
export const pointerStatus = { drawn: false };

/** The stretches of one row that are inside the arrow. */
function spans(y: number): [number, number][] {
  const xs: number[] = [];
  SHAPE.forEach(([x1, y1], i) => {
    const [x2, y2] = SHAPE[(i + 1) % SHAPE.size()];
    if (y1 <= y !== y2 <= y) xs.push(x1 + ((y - y1) / (y2 - y1)) * (x2 - x1));
  });
  xs.sort((p, q) => p < q);
  const out: [number, number][] = [];
  for (let i = 0; i + 1 < xs.size(); i += 2) out.push([xs[i], xs[i + 1]]);
  return out;
}

/** Filled in thin rows. `grow` fattens it, for the edge behind. */
function arrow(parent: Instance, color: Color3, grow: number, z: number): void {
  const bar = (x: number, y: number, w: number, h: number) => make('Frame', { BackgroundColor3: color, BorderSizePixel: 0, Position: UDim2.fromOffset(x * FINE, y * FINE), Size: UDim2.fromOffset(w * FINE, h * FINE), ZIndex: z }, parent);
  for (let i = 0; i < 20 / STEP; i++) {
    const y = i * STEP;
    for (const [from, to] of spans(y + STEP / 2)) bar(from - grow, y - grow, to - from + grow * 2, STEP + 0.3 + grow * 2);
  }
}

export function startPointer(): void {
  const gui = make('ScreenGui', { Name: 'CluckstormPointer', ResetOnSpawn: false, IgnoreGuiInset: true, ScreenInsets: Enum.ScreenInsets.None, DisplayOrder: 1000, Enabled: false }, Players.LocalPlayer.WaitForChild('PlayerGui'));
  const holder = make('Frame', { BackgroundTransparency: 1, Size: UDim2.fromOffset(0, 0) }, gui);
  const scale = make('UIScale', {}, holder);
  arrow(holder, C.dark, 1.6, 1);
  arrow(holder, C.hay, 0, 2);
  let focused = true;
  UserInputService.WindowFocusReleased.Connect(() => (focused = false));
  UserInputService.WindowFocused.Connect(() => (focused = true));
  // After the camera and the menus have moved, so it never trails the hand.
  RunService.BindToRenderStep('CluckPointer', Enum.RenderPriority.Last.Value, () => {
    const pick = playerSettings().pointer;
    const on = pick !== 'system' && cursorStatus.free && focused && UserInputService.MouseEnabled && inputKind() === 'keys' && !GuiService.MenuIsOpen;
    pointerStatus.drawn = on;
    gui.Enabled = on;
    if (!on) return;
    const at = UserInputService.GetMouseLocation();
    holder.Position = UDim2.fromOffset(at.X, at.Y);
    scale.Scale = SIZE[pick] / FINE;
  });
}
