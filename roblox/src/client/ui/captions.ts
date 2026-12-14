import { Workspace } from '@rbxts/services';
import { captionHook } from '../sound';
import { playerSettings } from '../settings';
import { C, corner, make, screen, title, LAYER } from './style';

/**
 * Captions for warning sounds (UX audit C7): when the player turns them on (Settings →
 * Accessibility), each warning that plays as sound also shows as a short line above the HUD,
 * with an arrow to where it came from when it came from somewhere.
 */
/** Which way a sound came from: left, right, behind or ahead. */
function side(at: Vector3): string {
  const cam = Workspace.CurrentCamera;
  if (!cam) return '';
  const d = at.sub(cam.CFrame.Position);
  if (d.Magnitude < 12) return '';
  const rel = cam.CFrame.VectorToObjectSpace(d.Unit);
  if (rel.Z > 0.5) return '  (behind)';
  if (rel.X < -0.35) return '  ◀';
  if (rel.X > 0.35) return '  ▶';
  return '';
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
    const line = title(list, {
      Text: `[ ${text}${at ? side(at) : ''} ]`, LayoutOrder: order++, AutomaticSize: Enum.AutomaticSize.X, Size: UDim2.fromOffset(0, 30),
      BackgroundColor3: C.dark, BackgroundTransparency: 0.25, TextScaled: false, TextSize: 18, TextColor3: C.light, TextStrokeTransparency: 1,
    });
    corner(line, 8);
    make('UIPadding', { PaddingLeft: new UDim(0, 12), PaddingRight: new UDim(0, 12) }, line);
    const kids = list.GetChildren().filter((c) => c.IsA('TextLabel'));
    if (kids.size() > 3) kids.sort((a, b) => (a as TextLabel).LayoutOrder < (b as TextLabel).LayoutOrder)[0].Destroy();
    task.delay(2.8, () => line.Destroy());
  };
}
