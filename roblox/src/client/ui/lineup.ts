import { Players, RunService } from '@rbxts/services';
import type { AnimalId } from 'shared/animals';
import { matchState, TEAM_NAMES } from 'shared/net';
import { animalIcon } from './icons';
import { C, body, corner, make, screen, sign, stroke, teamColor, title, tween, LAYER } from './style';
import { emptyState } from './kit';
import { everyone } from 'shared/roster';
import { lobbyStatus } from './lobby';

/**
 * The team lineup (plan 10.12): as a team round starts, both teams slide in from the sides,
 * Red Barn on the left and Blue Barn on the right, every player's animal and name in a row,
 * with a VS between them. It stays for a few seconds and never takes the mouse.
 */
const state = matchState();
const SHOW = 3.6;

/** os.clock() until which the team intro covers the screen; announcer banners wait for it. */
export const lineupStatus = { until: 0, onShow: undefined as (() => void) | undefined };

function team(parent: Frame, t: number, left: boolean): Frame {
  const color = teamColor(t);
  const panel = sign(parent, { AnchorPoint: new Vector2(left ? 1 : 0, 0.5), Position: new UDim2(0.5, left ? -44 : 44, 0.5, 0), Size: UDim2.fromOffset(400, 290) }, 3);
  make('Frame', { BackgroundColor3: color, BorderSizePixel: 0, Size: new UDim2(1, -24, 0, 8), Position: UDim2.fromOffset(12, 56) }, panel);
  title(panel, { Text: TEAM_NAMES[t].upper(), Position: UDim2.fromOffset(0, 12), Size: new UDim2(1, 0, 0, 40), TextColor3: color.Lerp(C.cream, 0.35) });
  const grid = make('Frame', { BackgroundTransparency: 1, Position: UDim2.fromOffset(16, 76), Size: new UDim2(1, -32, 1, -90) }, panel);
  make('UIGridLayout', { CellSize: UDim2.fromOffset(88, 104), CellPadding: UDim2.fromOffset(6, 6), HorizontalAlignment: left ? Enum.HorizontalAlignment.Right : Enum.HorizontalAlignment.Left }, grid);
  const people = everyone().filter((p) => p.GetAttribute('Team') === t && p.GetAttribute('Spectating') !== true);
  // Real players first; a big team (Barnyard War) shows seven and how many more.
  people.sort((a, b) => (a.GetAttribute('AI') === true ? 1 : 0) < (b.GetAttribute('AI') === true ? 1 : 0));
  const more = people.size() > 8 ? people.size() - 7 : 0;
  if (more > 0) {
    // The rest as a team-coloured disc the size of the faces, so the row looks finished (UI audit D50).
    const cell = make('Frame', { BackgroundTransparency: 1, LayoutOrder: 99 }, grid);
    const disc = make('Frame', { BackgroundColor3: color.Lerp(C.dark, 0.45), BorderSizePixel: 0, AnchorPoint: new Vector2(0.5, 0), Position: UDim2.fromScale(0.5, 0), Size: UDim2.fromOffset(70, 70) }, cell);
    corner(disc, 35);
    stroke(disc, color, 3);
    title(disc, { Text: `+${more}`, Size: UDim2.fromScale(1, 1), TextScaled: false, TextSize: 28, TextColor3: C.light });
    body(cell, { Text: 'MORE', Position: UDim2.fromOffset(0, 78), Size: new UDim2(1, 0, 0, 22), TextScaled: false, TextSize: 16, TextColor3: C.muted });
  }
  people.forEach((p, i) => {
    if (i >= (more > 0 ? 7 : 8)) return;
    const cell = make('Frame', { BackgroundTransparency: 1, LayoutOrder: i }, grid);
    const a = p.GetAttribute('Animal');
    const icon = animalIcon((a === 'Pig' || a === 'Cow' ? a : 'Chicken') as AnimalId, 70, cell, color);
    icon.AnchorPoint = new Vector2(0.5, 0);
    icon.Position = UDim2.fromScale(0.5, 0);
    // Every name one size, cut short with "..." when long (UI audit D49).
    body(cell, { Text: p.DisplayName, Position: UDim2.fromOffset(0, 78), Size: new UDim2(1, 0, 0, 22), TextColor3: C.cream, TextScaled: false, TextSize: 16, TextTruncate: Enum.TextTruncate.AtEnd });
  });
  // Nobody on this side yet: say so plainly, in the middle (UI audit B29).
  if (people.size() === 0) emptyState(panel, { AnchorPoint: new Vector2(0.5, 0), Position: new UDim2(0.5, 0, 0, 110), Size: UDim2.fromOffset(360, 90) }, 'NOBODY YET', 'Animals join this side as the match fills.');
  return panel;
}

export function startLineup(): void {
  const canvas = screen('Lineup', LAYER.lineup);
  let lastPhase: unknown;
  RunService.RenderStepped.Connect(() => {
    const phase = state.GetAttribute('phase');
    const mode = state.GetAttribute('mode');
    const teams = mode === 'team_4v4' || mode === 'team_8v8' || mode === 'king_of_the_hill' || mode === 'capture_the_flag' || mode === 'royale_teams';
    if (phase === lastPhase) return;
    const starting = phase === 'live' && lastPhase === 'countdown';
    lastPhase = phase;
    // Not over the lobby menu: someone still choosing there isn't in the match yet.
    if (!starting || !teams || lobbyStatus.open) return;
    canvas.ClearAllChildren();
    lineupStatus.until = os.clock() + SHOW + 0.4;
    lineupStatus.onShow?.();
    const root = make('Frame', { BackgroundTransparency: 1, Size: UDim2.fromScale(1, 1) }, canvas);
    const red = team(root, 0, true);
    const blue = team(root, 1, false);
    const vs = title(root, { Text: 'VS', AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.5), Size: UDim2.fromOffset(80, 64), TextColor3: C.hay });
    // In from the sides, out again the same way.
    const slide = (f: Frame, from: number, to: number) => {
      const at = f.Position;
      f.Position = new UDim2(at.X.Scale, at.X.Offset + from, at.Y.Scale, at.Y.Offset);
      tween(f, new TweenInfo(0.45, Enum.EasingStyle.Back, Enum.EasingDirection.Out), { Position: at });
      task.delay(SHOW, () => tween(f, new TweenInfo(0.35, Enum.EasingStyle.Quad, Enum.EasingDirection.In), { Position: new UDim2(at.X.Scale, at.X.Offset + to, at.Y.Scale, at.Y.Offset) }));
    };
    slide(red, -900, -900);
    slide(blue, 900, 900);
    vs.TextTransparency = 1;
    tween(vs, new TweenInfo(0.3, Enum.EasingStyle.Back, Enum.EasingDirection.Out), { TextTransparency: 0 });
    task.delay(SHOW, () => tween(vs, new TweenInfo(0.3), { TextTransparency: 1, TextStrokeTransparency: 1 }));
    task.delay(SHOW + 0.5, () => root.Destroy());
  });
}
