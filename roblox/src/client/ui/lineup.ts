import { Players, RunService } from '@rbxts/services';
import type { AnimalId } from 'shared/animals';
import { matchState } from 'shared/net';
import { sideName } from 'shared/sides';
import { animalIcon } from './icons';
import { C, body, corner, make, screen, sign, stroke, matchColor, mySide, title, tween, LAYER } from './style';
import { emptyState } from './kit';
import { everyone } from 'shared/roster';
import { lobbyStatus } from './lobby';
import { jobBadge, trimOf } from './herocard';

/**
 * The team lineup (plan 10.12): in the last seconds of a team round's countdown both teams slide
 * in from the sides, Red Barn on the left and Blue Barn on the right, every player's animal and
 * name in a row, with a VS between them. It slides away as GO fires, so GO and the doors opening
 * are never behind it (playtest #64, #178). It never takes the mouse.
 */
const state = matchState();
const SHOW = 3.6;
/** The panels hang below the countdown and the mode's rules line (hud.ts), not over them. */
const TOP = 66;

/** os.clock() until which the team intro covers the screen; announcer banners wait for it. */
export const lineupStatus = { until: 0, onShow: undefined as (() => void) | undefined, hidden: false };

function team(parent: Frame, t: number, left: boolean): Frame {
  // Friend or foe, like the names over heads once it starts.
  const mine = mySide();
  const color = matchColor(t, mine);
  const panel = sign(parent, { AnchorPoint: new Vector2(left ? 1 : 0, 0), Position: new UDim2(0.5, left ? -44 : 44, 0.36, TOP), Size: UDim2.fromOffset(400, 306) }, 3);
  make('Frame', { BackgroundColor3: color, BorderSizePixel: 0, Size: new UDim2(1, -24, 0, 8), Position: UDim2.fromOffset(12, 56) }, panel);
  title(panel, { Text: sideName(t, mine).upper(), Position: UDim2.fromOffset(0, 12), Size: new UDim2(1, 0, 0, 40), TextColor3: color.Lerp(C.cream, 0.35) });
  const grid = make('Frame', { BackgroundTransparency: 1, Position: UDim2.fromOffset(16, 76), Size: new UDim2(1, -32, 1, -90) }, panel);
  // Four to a row, so eight make two full rows inside the frame (it was 3, 3 and 2 hanging out, playtest #65).
  make('UIGridLayout', { CellSize: UDim2.fromOffset(84, 104), CellPadding: UDim2.fromOffset(4, 6), HorizontalAlignment: left ? Enum.HorizontalAlignment.Right : Enum.HorizontalAlignment.Left }, grid);
  const people = everyone().filter((p) => p.GetAttribute('Team') === t && p.GetAttribute('Spectating') !== true);
  // Real players first; a big team (Barnyard War) shows seven and how many more.
  const rank = (p: Player) => (p === Players.LocalPlayer ? 0 : p.GetAttribute('AI') === true ? 2 : 1);
  people.sort((a, b) => rank(a) < rank(b));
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
    const icon = animalIcon((a === 'Pig' || a === 'Cow' || a === 'Violet' || a === 'Flint' ? a : 'Chicken') as AnimalId, 70, cell, color);
    icon.AnchorPoint = new Vector2(0.5, 0);
    icon.Position = UDim2.fromScale(0.5, 0);
    // Their job at the corner of the portrait, in the trim they have earned (AAA audit 5.13, 5.19).
    const heroId = (a === 'Pig' || a === 'Cow' || a === 'Violet' || a === 'Flint' ? a : 'Chicken') as AnimalId;
    const job = jobBadge(heroId, 24, cell, trimOf(p, heroId) ?? C.hay);
    job.Position = UDim2.fromOffset(58, 48);
    // A long name shrinks a little before it's cut short (playtest #67), and you are marked (#66).
    const me = p === Players.LocalPlayer;
    const name = body(cell, { Text: me ? 'YOU' : p.DisplayName, Position: UDim2.fromOffset(-4, 78), Size: new UDim2(1, 8, 0, 22), TextColor3: me ? C.hay : C.cream, TextScaled: true, TextTruncate: Enum.TextTruncate.AtEnd });
    make('UITextSizeConstraint', { MaxTextSize: 16, MinTextSize: 11 }, name);
    if (me) {
      const ring = icon.FindFirstChildOfClass('UIStroke') ?? stroke(icon, C.hay, 4);
      ring.Color = C.hay;
      ring.Thickness = 4;
    }
  });
  // Nobody on this side yet: say so plainly, in the middle (UI audit B29).
  if (people.size() === 0) emptyState(panel, { AnchorPoint: new Vector2(0.5, 0), Position: new UDim2(0.5, 0, 0, 110), Size: UDim2.fromOffset(360, 90) }, 'NOBODY YET', 'Players join this side as the match fills.');
  return panel;
}

export function startLineup(): void {
  const canvas = screen('Lineup', LAYER.lineup);
  let shownFor: unknown;
  let leave: (() => void) | undefined;
  let shown: Frame | undefined;
  RunService.RenderStepped.Connect(() => {
    const phase = state.GetAttribute('phase');
    const mode = state.GetAttribute('mode');
    const left = (state.GetAttribute('timeLeft') as number | undefined) ?? 0;
    const teams = mode === 'team_4v4' || mode === 'team_8v8' || mode === 'king_of_the_hill' || mode === 'capture_the_flag' || mode === 'royale_teams';
    // GO (or anything else ending the countdown): away it goes.
    if (phase !== 'countdown') {
      shownFor = undefined;
      if (leave) {
        leave();
        leave = undefined;
      }
      return;
    }
    // Not over the lobby menu or the hero picker: someone still choosing isn't in the match yet.
    if (shownFor === state.GetAttribute('seed') || !teams || left > SHOW || left <= 0.3 || lobbyStatus.open || lineupStatus.hidden) return;
    shownFor = state.GetAttribute('seed');
    // Not ClearAllChildren: that took the canvas's Fit scale with it.
    shown?.Destroy();
    lineupStatus.until = os.clock() + left + 0.4;
    lineupStatus.onShow?.();
    const root = make('Frame', { BackgroundTransparency: 1, Size: UDim2.fromScale(1, 1) }, canvas);
    shown = root;
    // Yours on the left, as beside the score (AAA audit 4.5).
    const first = mySide() === 1 ? 1 : 0;
    const left1 = team(root, first, true);
    const right1 = team(root, 1 - first, false);
    const vs = title(root, { Text: 'VS', AnchorPoint: new Vector2(0.5, 0.5), Position: new UDim2(0.5, 0, 0.36, TOP + 153), Size: UDim2.fromOffset(80, 64), TextColor3: C.hay });
    // In from the sides, out again the same way.
    const homes = new Map<Frame, UDim2>();
    const slideIn = (f: Frame, from: number) => {
      const at = f.Position;
      homes.set(f, at);
      f.Position = new UDim2(at.X.Scale, at.X.Offset + from, at.Y.Scale, at.Y.Offset);
      tween(f, new TweenInfo(0.45, Enum.EasingStyle.Back, Enum.EasingDirection.Out), { Position: at });
    };
    slideIn(left1, -900);
    slideIn(right1, 900);
    vs.TextTransparency = 1;
    tween(vs, new TweenInfo(0.3, Enum.EasingStyle.Back, Enum.EasingDirection.Out), { TextTransparency: 0 });
    leave = () => {
      lineupStatus.until = os.clock() + 0.3;
      const out = new TweenInfo(0.25, Enum.EasingStyle.Quad, Enum.EasingDirection.In);
      for (const [f, at] of homes) tween(f, out, { Position: new UDim2(at.X.Scale, at.X.Offset + (f === left1 ? -900 : 900), at.Y.Scale, at.Y.Offset) });
      tween(vs, new TweenInfo(0.2), { TextTransparency: 1, TextStrokeTransparency: 1 });
      task.delay(0.35, () => root.Destroy());
    };
  });
}
