import { Workspace } from '@rbxts/services';
import { captionHook } from '../sound';
import { playerSettings } from '../settings';
import { drawIcon, type DrawnIcon } from './draw';
import { C, corner, make, screen, title, LAYER } from './style';

/**
 * Captions for warning sounds (UX audit C7): when the player turns them on (Settings →
 * Accessibility), each warning that plays as sound also shows as a short line above the HUD,
 * with an arrow to where it came from when it came from somewhere.
 */
/** Which way a sound came from, as an arrow: left, right or behind. Nothing for ahead. */
function side(at: Vector3): DrawnIcon | undefined {
  const cam = Workspace.CurrentCamera;
  if (!cam) return undefined;
  const d = at.sub(cam.CFrame.Position);
  if (d.Magnitude < 12) return undefined;
  const rel = cam.CFrame.VectorToObjectSpace(d.Unit);
  if (rel.Z > 0.5) return 'down';
  if (rel.X < -0.35) return 'left';
  if (rel.X > 0.35) return 'right';
  return undefined;
}

export function startCaptions(): void {
  const canvas = screen('Captions', LAYER.captions);
  const list = make('Frame', { BackgroundTransparency: 1, AnchorPoint: new Vector2(0.5, 1), Position: new UDim2(0.5, 0, 1, -190), Size: UDim2.fromOffset(520, 120) }, canvas);
  make('UIListLayout', { VerticalAlignment: Enum.VerticalAlignment.Bottom, HorizontalAlignment: Enum.HorizontalAlignment.Center, Padding: new UDim(0, 4), SortOrder: Enum.SortOrder.LayoutOrder }, list);
  const shownAt = new Map<string, number>();
  let order = 0;
  captionHook.fn = (text, at) => {
    if (!playerSettings().captions) return;
    // The same words again within a moment are already on screen.
    if (os.clock() - (shownAt.get(text) ?? -99) < 2.5) return;
    shownAt.set(text, os.clock());
    const line = make('Frame', { LayoutOrder: order++, AutomaticSize: Enum.AutomaticSize.X, Size: UDim2.fromOffset(0, 30), BackgroundColor3: C.dark, BackgroundTransparency: 0.25, BorderSizePixel: 0 }, list);
    make('UIListLayout', { FillDirection: Enum.FillDirection.Horizontal, VerticalAlignment: Enum.VerticalAlignment.Center, Padding: new UDim(0, 8), SortOrder: Enum.SortOrder.LayoutOrder }, line);
    const way = at ? side(at) : undefined;
    const words = (t: string, i: number) =>
      title(line, { Text: t, LayoutOrder: i, AutomaticSize: Enum.AutomaticSize.X, Size: UDim2.fromOffset(0, 30), TextScaled: false, TextSize: 18, TextColor3: C.light, TextStrokeTransparency: 1 });
    // A drawn arrow (AAA audit 4.11), on the side it points to; behind is spelled out as well.
    if (way) drawIcon(line, way, 20, C.hay).LayoutOrder = way === 'left' ? 0 : 2;
    words(way === 'down' ? `${text}, behind you` : text, 1);
    corner(line, 8);
    make('UIPadding', { PaddingLeft: new UDim(0, 12), PaddingRight: new UDim(0, 12) }, line);
    const kids = list.GetChildren().filter((c): c is Frame => c.IsA('Frame'));
    if (kids.size() > 3) kids.sort((a, b) => a.LayoutOrder < b.LayoutOrder)[0].Destroy();
    task.delay(2.8, () => line.Destroy());
  };
}
