import { Players, UserInputService } from '@rbxts/services';
import { matchState, remote } from 'shared/net';
import type { AnimalId } from 'shared/animals';
import { cardFrame } from '../cosmetics/cards';
import type { HudContext } from './context';
import { animalIcon, glyphIcon } from './icons';
import { medallion } from './portrait';
import { C, body, button, corner, isPhone, make, popIn, screen, sign, slideIn, teamColor, ticket, title } from './style';
import { everyone, isAIId } from 'shared/roster';
import { openReport } from '../ops';

/**
 * Boards (plan 9.18, 9.19):
 * - Scoreboard while Tab is held: every player with their avatar, animal, knockouts, falls and
 *   objective score, by team, best first.
 * - End-of-round screen: a podium for the top three, everyone's place, and three awards:
 *   most splats, longest slide and highest jet.
 */
const player = Players.LocalPlayer;
const state = matchState();
const avatars = new Map<number, string>();

function avatar(userId: number): string {
  if (isAIId(userId)) return '';
  const got = avatars.get(userId);
  if (got !== undefined) return got;
  avatars.set(userId, '');
  task.spawn(() => {
    const [ok, url] = pcall(() => Players.GetUserThumbnailAsync(userId, Enum.ThumbnailType.HeadShot, Enum.ThumbnailSize.Size48x48)[0]);
    if (ok && typeIs(url, 'string')) avatars.set(userId, url);
  });
  return '';
}

function numAttr(p: Player, key: string): number {
  const v = p.GetAttribute(key);
  return typeIs(v, 'number') ? v : 0;
}

function animalOf(p: Player): AnimalId {
  const a = p.GetAttribute('Animal');
  return a === 'Pig' || a === 'Cow' ? a : 'Chicken';
}

function ranked(): Player[] {
  const list = everyone().filter((p) => p.GetAttribute('Spectating') !== true);
  list.sort((a, b) => {
    const pa = numAttr(a, 'Place');
    const pb = numAttr(b, 'Place');
    if (pa > 0 && pb > 0 && pa !== pb) return pa < pb;
    if (numAttr(a, 'Score') !== numAttr(b, 'Score')) return numAttr(a, 'Score') > numAttr(b, 'Score');
    return numAttr(a, 'Knockouts') > numAttr(b, 'Knockouts');
  });
  return list;
}

export class Scoreboard {
  private readonly panel: Frame;
  private readonly list: ScrollingFrame;
  private readonly heading: TextLabel;
  private holding = false;
  private readonly rows = new Map<string, Frame>();
  private refresh = 0;
  private phoneButton?: TextButton;

  constructor() {
    const canvas = screen('Scoreboard', 8);
    this.panel = sign(canvas, { AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.5), Size: UDim2.fromOffset(720, 520), Visible: false }, 8);
    this.heading = title(this.panel, { Position: UDim2.fromOffset(0, 12), Size: new UDim2(1, 0, 0, 34), TextColor3: C.hay });
    const cols = make('Frame', { BackgroundTransparency: 1, Position: UDim2.fromOffset(24, 54), Size: new UDim2(1, -48, 0, 20) }, this.panel);
    for (const [text, x, w] of [['PLAYER', 60, 80], ['KO', 392, 34], ['ASSIST', 434, 56], ['FALLS', 500, 48], ['SCORE', 556, 50], ['PING', 616, 44]] as const)
      title(cols, { Text: text, Position: UDim2.fromOffset(x, 0), Size: UDim2.fromOffset(w, 18), TextColor3: C.creamDark, TextXAlignment: Enum.TextXAlignment.Left });
    this.list = make('ScrollingFrame', { BackgroundTransparency: 1, Position: UDim2.fromOffset(24, 78), Size: new UDim2(1, -48, 1, -96), CanvasSize: UDim2.fromScale(0, 0), AutomaticCanvasSize: Enum.AutomaticSize.Y, ScrollBarThickness: 6, BorderSizePixel: 0 }, this.panel);
    make('UIListLayout', { Padding: new UDim(0, 4), SortOrder: Enum.SortOrder.LayoutOrder }, this.list);
    const open = () => {
      this.holding = true;
      this.refresh = 0;
      this.panel.Visible = true;
      popIn(this.panel);
    };
    UserInputService.InputBegan.Connect((input) => {
      if (input.KeyCode === Enum.KeyCode.Tab || input.KeyCode === Enum.KeyCode.ButtonSelect) open();
    });
    // Phones have no Tab: a button by the locker opens it, and a tap anywhere on it closes it
    // (launch phase 4, item 146).
    if (UserInputService.TouchEnabled || isPhone()) {
      this.phoneButton = button(canvas, { Text: 'SCORES', Size: UDim2.fromOffset(96, 40), Position: UDim2.fromOffset(232, 10), TextSize: 16 }, C.wood);
      this.phoneButton.Activated.Connect(() => (this.holding ? (this.holding = false) : open()));
      const shut = make('TextButton', { Text: '', BackgroundTransparency: 1, Size: UDim2.fromScale(1, 1), ZIndex: 20 }, this.panel);
      shut.Activated.Connect(() => (this.holding = false));
    }
    UserInputService.InputEnded.Connect((input) => {
      if (input.KeyCode === Enum.KeyCode.Tab || input.KeyCode === Enum.KeyCode.ButtonSelect) this.holding = false;
    });
  }

  step(ctx: HudContext): void {
    if (this.phoneButton) this.phoneButton.Visible = ctx.phase !== 'ended' && player.GetAttribute('InLobby') !== true;
    this.panel.Visible = this.holding;
    if (!this.holding) return;
    this.refresh -= ctx.dt;
    if (this.refresh > 0) return;
    this.refresh = 0.5;
    this.heading.Text = ctx.mode ? ctx.mode.name.upper() : 'SCOREBOARD';
    const teams = ctx.mode !== undefined && ctx.mode.teams > 0;
    const people = ranked();
    if (teams) people.sort((a, b) => numAttr(a, 'Team') < numAttr(b, 'Team'));
    // Rows are kept between refreshes (their 3D animal icons take a moment to appear) and only
    // rebuilt when a player changes animal or team.
    const keep = new Set<string>();
    people.forEach((p, i) => {
      const team = numAttr(p, 'Team');
      const cardId = p.GetAttribute('Cos_card');
      const key = `${p.UserId}:${animalOf(p)}:${teams ? team : 0}:${cardId}`;
      keep.add(key);
      let row = this.rows.get(key);
      if (!row) {
        const me = p === player;
        row = make('Frame', { Name: key, BackgroundColor3: me ? Color3.fromRGB(255, 226, 140) : C.cream, BackgroundTransparency: me ? 0 : 0.1, Size: new UDim2(1, -10, 0, 40), BorderSizePixel: 0 }, this.list);
        corner(row, 8);
        make('Frame', { BackgroundColor3: teams ? teamColor(team) : C.wood, BorderSizePixel: 0, Size: new UDim2(0, 6, 1, -8), Position: UDim2.fromOffset(4, 4) }, row);
        const pic = make('ImageLabel', { Name: 'Avatar', BackgroundColor3: C.creamDark, Position: UDim2.fromOffset(14, 4), Size: UDim2.fromOffset(32, 32) }, row);
        corner(pic, 16);
        // AI animals have no Roblox avatar: a tag in its place.
        if (p.GetAttribute('AI') === true) title(pic, { Text: 'AI', Size: UDim2.fromScale(1, 1), TextColor3: C.shadow, TextStrokeTransparency: 1, TextSize: 14, TextScaled: false });
        const icon = animalIcon(animalOf(p), 32, row, C.shadow);
        icon.Position = UDim2.fromOffset(50, 4);
        // The player's card as a banner behind their name.
        const card = cardFrame(row, typeIs(cardId, 'string') ? cardId : undefined, { Position: UDim2.fromOffset(86, 4), Size: UDim2.fromOffset(236, 32) });
        corner(card, 6);
        title(row, { Text: `${p.GetAttribute('VIP') === true ? '★ ' : ''}${p.DisplayName}`, Position: UDim2.fromOffset(94, 9), Size: UDim2.fromOffset(222, 22), TextXAlignment: Enum.TextXAlignment.Left, ZIndex: 3 });
        body(row, { Name: 'Down', Text: 'down', Position: UDim2.fromOffset(328, 12), Size: UDim2.fromOffset(60, 16), TextColor3: C.bad });
        for (const [name, x] of [['KO', 392], ['Assists', 434], ['Falls', 500], ['Score', 556], ['Ping', 616]] as const)
          title(row, { Name: name, Position: UDim2.fromOffset(x, 8), Size: UDim2.fromOffset(54, 24), TextColor3: C.shadow, TextStrokeTransparency: 1, TextXAlignment: Enum.TextXAlignment.Left });
        // Report or block another real player (launch phase 9, item 179).
        if (!me && p.GetAttribute('AI') !== true) {
          const flag = button(row, { Text: '⚑', Position: UDim2.fromOffset(634, 8), Size: UDim2.fromOffset(24, 24), TextSize: 14, ZIndex: 4 }, C.creamDark);
          flag.Activated.Connect(() => openReport(p));
        }
        this.rows.set(key, row);
      }
      row.LayoutOrder = i;
      (row.FindFirstChild('Avatar') as ImageLabel).Image = avatar(p.UserId);
      (row.FindFirstChild('Down') as TextLabel).Visible = (p.Character?.FindFirstChildOfClass('Humanoid')?.Health ?? 0) <= 0;
      (row.FindFirstChild('KO') as TextLabel).Text = `${numAttr(p, 'Knockouts')}`;
      (row.FindFirstChild('Falls') as TextLabel).Text = `${numAttr(p, 'Deaths')}`;
      (row.FindFirstChild('Score') as TextLabel).Text = `${numAttr(p, 'Score')}`;
      (row.FindFirstChild('Assists') as TextLabel).Text = `${numAttr(p, 'Assists')}`;
      const ping = p.GetAttribute('Ping');
      const pingLabel = row.FindFirstChild('Ping') as TextLabel;
      pingLabel.Text = p.GetAttribute('AI') === true ? '-' : typeIs(ping, 'number') ? `${ping}` : '...';
      pingLabel.TextColor3 = typeIs(ping, 'number') && ping > 200 ? C.bad : C.shadow;
    });
    for (const [key, row] of this.rows) {
      if (keep.has(key)) continue;
      row.Destroy();
      this.rows.delete(key);
    }
  }
}

export class EndScreen {
  private readonly root: Frame;
  private shown = false;
  /** XP from this match, once the server has sent it. */
  private xp?: number;
  private xpLabel?: TextLabel;
  private nextLabel?: TextLabel;
  private againButton?: TextButton;

  constructor() {
    const canvas = screen('EndScreen', 6);
    this.root = make('Frame', { BackgroundTransparency: 1, Size: UDim2.fromScale(1, 1), Visible: false }, canvas);
    remote('Reward').OnClientEvent.Connect((kind: unknown, parts: unknown) => {
      if (kind !== 'round' || !typeIs(parts, 'table')) return;
      let total = 0;
      for (const [, n] of parts as [string, number][]) total += n;
      this.xp = total;
      if (this.xpLabel) this.xpLabel.Text = `+${total}`;
    });
  }

  /** Your own match (launch phase 4, item 147): knockouts, assists, damage, accuracy and XP. */
  private yourMatch(): void {
    const t = ticket(this.root, { AnchorPoint: new Vector2(1, 0), Position: new UDim2(1, -20, 0, 104), Size: UDim2.fromOffset(330, 190) }, C.hay);
    title(t, { Text: 'YOUR MATCH', Position: UDim2.fromOffset(24, 8), Size: UDim2.fromOffset(280, 24), TextColor3: C.barn, TextStrokeTransparency: 1, TextXAlignment: Enum.TextXAlignment.Left });
    const shots = numAttr(player, 'Shots');
    const accuracy = shots > 0 ? `${math.floor((numAttr(player, 'ShotsHit') / shots) * 100 + 0.5)}%` : '-';
    const cells: [string, string][] = [
      ['KNOCKOUTS', `${numAttr(player, 'Knockouts')}`],
      ['ASSISTS', `${numAttr(player, 'Assists')}`],
      ['DAMAGE', `${math.floor(numAttr(player, 'Damage') + 0.5)}`],
      ['ACCURACY', accuracy],
      ['FALLS', `${numAttr(player, 'Deaths')}`],
      ['XP', this.xp !== undefined ? `+${this.xp}` : '...'],
    ];
    cells.forEach(([name, value], i) => {
      const x = 24 + (i % 3) * 98;
      const y = 40 + math.floor(i / 3) * 72;
      const v = title(t, { Text: value, Position: UDim2.fromOffset(x, y), Size: UDim2.fromOffset(92, 36), TextColor3: C.shadow, TextStrokeTransparency: 1 });
      body(t, { Text: name, Position: UDim2.fromOffset(x, y + 36), Size: UDim2.fromOffset(92, 18), TextColor3: C.barn });
      if (name === 'XP') this.xpLabel = v;
    });
    task.delay(0.2, () => t.Parent && slideIn(t, 'right'));

    // Play again (item 148): everyone here plays the next match together; when they've all
    // pressed it, it starts sooner.
    const again = button(this.root, { Text: 'PLAY AGAIN', AnchorPoint: new Vector2(1, 0), Position: new UDim2(1, -20, 0, 304), Size: UDim2.fromOffset(330, 54) }, C.hay);
    again.Activated.Connect(() => {
      remote('Ready').FireServer();
      again.Text = 'READY!';
      again.BackgroundColor3 = C.good;
      popIn(again);
    });
    this.againButton = again;
    this.nextLabel = body(this.root, { AnchorPoint: new Vector2(1, 0), Position: new UDim2(1, -20, 0, 362), Size: UDim2.fromOffset(330, 20), TextColor3: C.cream });
  }

  private build(): void {
    this.root.ClearAllChildren();
    this.xpLabel = undefined;
    this.nextLabel = undefined;
    this.againButton = undefined;
    if (player.GetAttribute('InLobby') !== true && player.GetAttribute('Spectating') !== true) this.yourMatch();
    const winner = (state.GetAttribute('winner') as string | undefined) ?? '';
    const banner = ticket(this.root, { AnchorPoint: new Vector2(0.5, 0), Position: new UDim2(0.5, 0, 0, 20), Size: UDim2.fromOffset(620, 70) }, C.hay);
    const crown = glyphIcon('crown', 56, banner, C.shadow);
    crown.Position = UDim2.fromOffset(24, 7);
    title(banner, { Text: winner.upper(), Position: UDim2.fromOffset(90, 10), Size: new UDim2(1, -110, 1, -20), TextColor3: C.shadow, TextStrokeTransparency: 1 });
    popIn(banner);

    // Podium: second, first, third.
    const top = ranked();
    const podium = make('Frame', { BackgroundTransparency: 1, AnchorPoint: new Vector2(0.5, 1), Position: new UDim2(0.5, -150, 1, -20), Size: UDim2.fromOffset(480, 250) }, this.root);
    const heights = [150, 200, 110];
    const order = [1, 0, 2];
    order.forEach((rank, col) => {
      const p = top[rank];
      const x = col * 160;
      const h = heights[col];
      const block = sign(podium, { AnchorPoint: new Vector2(0, 1), Position: new UDim2(0, x + 5, 1, 0), Size: UDim2.fromOffset(150, h) }, 2);
      title(block, { Text: `${rank + 1}`, Position: UDim2.fromOffset(0, h - 56), Size: new UDim2(1, 0, 0, 46), TextColor3: rank === 0 ? C.hay : C.cream });
      if (!p) return;
      // The top three as live portraits in medallions; the winner cheers.
      const m = medallion(animalOf(p), rank === 0 ? 76 : 64, podium, rank === 0 ? C.hay : C.cream);
      m.frame.AnchorPoint = new Vector2(0.5, 1);
      m.frame.Position = new UDim2(0, x + 80, 1, -h - 30);
      if (rank === 0) m.portrait?.pick(true);
      title(podium, { Text: p.DisplayName, AnchorPoint: new Vector2(0.5, 1), Position: new UDim2(0, x + 80, 1, -h - 4), Size: UDim2.fromOffset(150, 24) });
      body(block, { Text: numAttr(p, 'Score') > 0 ? `${numAttr(p, 'Knockouts')} KO · ${numAttr(p, 'Score')} pts` : `${numAttr(p, 'Knockouts')} KO`, Position: UDim2.fromOffset(8, 10), Size: new UDim2(1, -16, 0, 20), TextColor3: C.cream });
      slideIn(block, 'bottom');
    });

    // Awards on the right.
    const awards = make('Frame', { BackgroundTransparency: 1, AnchorPoint: new Vector2(1, 1), Position: new UDim2(1, -20, 1, -20), Size: UDim2.fromOffset(330, 260) }, this.root);
    make('UIListLayout', { Padding: new UDim(0, 8), VerticalAlignment: Enum.VerticalAlignment.Bottom }, awards);
    const best = (key: string): [Player | undefined, number] => {
      let who: Player | undefined;
      let n = 0;
      for (const p of everyone()) if (numAttr(p, key) > n) [who, n] = [p, numAttr(p, key)];
      return [who, n];
    };
    const AWARDS: [string, string, string, 'crackedEgg' | 'boot' | 'jetpack'][] = [
      ['MOST SPLATS', 'Splats', 'hits', 'crackedEgg'],
      ['LONGEST SLIDE', 'LongestSlide', 'studs', 'boot'],
      ['HIGHEST JET', 'HighestJet', 'studs up', 'jetpack'],
    ];
    AWARDS.forEach(([name, key, unit, glyph], i) => {
      const [who, n] = best(key);
      const t = ticket(awards, { Size: UDim2.fromOffset(330, 66), LayoutOrder: i }, C.barn);
      const ic = glyphIcon(glyph, 48, t, C.shadow);
      ic.Position = UDim2.fromOffset(22, 9);
      title(t, { Text: name, Position: UDim2.fromOffset(80, 6), Size: UDim2.fromOffset(240, 20), TextColor3: C.barn, TextStrokeTransparency: 1, TextXAlignment: Enum.TextXAlignment.Left });
      body(t, { Text: who ? `${who.DisplayName}  ·  ${n} ${unit}` : 'Nobody this time', Position: UDim2.fromOffset(80, 30), Size: UDim2.fromOffset(240, 24), TextXAlignment: Enum.TextXAlignment.Left });
      task.delay(0.3 + i * 0.25, () => t.Parent && slideIn(t, 'right'));
    });
  }

  /** Returns true while the end screen is up (the game HUD hides for it). */
  step(ctx: HudContext): boolean {
    const on = ctx.phase === 'ended' && ((state.GetAttribute('winner') as string | undefined) ?? '') !== '';
    if (on && !this.shown) task.delay(2.2, () => this.shown && this.build());
    // The next match's XP is its own (it arrives as that match ends).
    if (!on && this.shown) this.xp = undefined;
    if (this.nextLabel) {
      const again = state.GetAttribute('again');
      const left = math.max(0, math.ceil(ctx.timeLeft));
      this.nextLabel.Text = `Next match in ${left}${typeIs(again, 'string') ? `  ·  ${again} ready` : ''}`;
    }
    this.shown = on;
    this.root.Visible = on;
    return on;
  }
}
