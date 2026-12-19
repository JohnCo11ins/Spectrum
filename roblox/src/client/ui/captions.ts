import { Workspace } from '@rbxts/services';
import { captionHook } from '../sound';
import { playerSettings } from '../settings';
import { captionLine } from './captionline';
import type { DrawnIcon } from './draw';
import { make, screen, LAYER } from './style';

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
  const list = make('Frame', { BackgroundTransparency: 1, AnchorPoint: new Vector2(0.5, 1), Position: new UDim2(0.5, 0, 1, -190), Size: UDim2.fromOffset(820, 150) }, canvas);
  make('UIListLayout', { VerticalAlignment: Enum.VerticalAlignment.Bottom, HorizontalAlignment: Enum.HorizontalAlignment.Center, Padding: new UDim(0, 4), SortOrder: Enum.SortOrder.LayoutOrder }, list);
  const shownAt = new Map<string, number>();
  let order = 0;
  captionHook.fn = (text, at) => {
    if (!playerSettings().captions) return;
    // The same words again within a moment are already on screen.
    if (os.clock() - (shownAt.get(text) ?? -99) < 2.5) return;
    shownAt.set(text, os.clock());
    const cfg = playerSettings();
    const line = captionLine(list, text, at ? side(at) : undefined, cfg.captionSize, cfg.captionBack);
    line.LayoutOrder = order++;
    const kids = list.GetChildren().filter((c): c is Frame => c.IsA('Frame'));
    if (kids.size() > 3) kids.sort((a, b) => a.LayoutOrder < b.LayoutOrder)[0].Destroy();
    task.delay(2.8, () => line.Destroy());
  };
}
