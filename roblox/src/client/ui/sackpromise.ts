import { Players } from '@rbxts/services';
import { matchShare } from 'shared/firstmatches';
import { matchState } from 'shared/net';
import { isNewPlayer } from 'shared/onboarding';
import type { HudContext } from './context';
import { sackIcon } from './season';
import { bar } from './kit';
import { C, isPhone, make, plate, title } from './style';

/**
 * The feed sack promised for a first match (AAA audit 12.18), filling up as the match goes on. Only in
 * a player's very first match; it opens on the results.
 */
const player = Players.LocalPlayer;

export class SackPromise {
  private readonly box: Frame;
  private readonly fill: { set: (k: number) => void };

  constructor(canvas: Frame) {
    this.box = plate(canvas, { AnchorPoint: new Vector2(0, 0.5), Position: new UDim2(0, 16, 0.5, isPhone() ? -70 : 0), Size: UDim2.fromOffset(196, 58), Visible: false }, undefined);
    const pic = make('Frame', { BackgroundTransparency: 1, Position: UDim2.fromOffset(8, 6), Size: UDim2.fromOffset(46, 46) }, this.box);
    sackIcon(pic, 46, 3, 1);
    title(this.box, { Text: 'YOUR FIRST SACK', Position: UDim2.fromOffset(60, 10), Size: UDim2.fromOffset(124, 18), TextXAlignment: Enum.TextXAlignment.Left, TextColor3: C.hay });
    this.fill = bar(this.box, { Position: UDim2.fromOffset(60, 34), Size: UDim2.fromOffset(122, 10) }, C.hay);
  }

  step(ctx: HudContext, on: boolean): void {
    const m = player.GetAttribute('Matches');
    const show = on && ctx.phase === 'live' && ctx.alive && ctx.mode !== undefined && typeIs(m, 'number') && isNewPlayer(m);
    this.box.Visible = show;
    if (!show || !ctx.mode) return;
    let best = 0;
    const scores = matchState().GetAttribute('scores');
    if (typeIs(scores, 'string')) for (const s of scores.split(',')) best = math.max(best, tonumber(s) ?? 0);
    this.fill.set(matchShare(ctx.timeLeft, ctx.mode.timeLimit, best, ctx.mode.scoreLimit));
  }
}
