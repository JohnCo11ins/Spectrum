import { Players, RunService, UserInputService, Workspace } from '@rbxts/services';
import { matchState, remote } from 'shared/net';
import { sideName, sideWords } from 'shared/sides';
import type { AnimalId } from 'shared/animals';
import { cardFrame } from '../cosmetics/cards';
import type { HudContext } from './context';
import { animalIcon, glyphIcon, setSurround } from './icons';
import { jobBadge, trimOf } from './herocard';
import { medallion } from './portrait';
import { setDisabled, C, body, button, confetti, corner, isPhone, make, plate, popIn, ribbon, screen, sideColor, sign, slideIn, stroke, sunburst, matchColor, title, tween, LAYER } from './style';
import { scrollArea, tooltip } from './kit';
import { everyone, isAIId } from 'shared/roster';
import { openReport } from '../ops';
import { blockedIds, inParty } from '../party';
import { drawIcon } from './draw';
import { backToLobby } from './menus';
import { metres } from 'shared/hud';
import { latestProfile, markTip, onboard } from '../onboarding';
import { changeSettings, playerSettings } from '../settings';
import { PICKABLE, isPlaylistId } from 'shared/playlists';
import { resetTimes } from 'shared/cosmetics';
import { MODES, type Objective } from 'shared/modes';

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
  return a === 'Pig' || a === 'Cow' || a === 'Violet' || a === 'Flint' ? a : 'Chicken';
}

/** An award's unit for just one. */
const ONE: Record<string, string> = { knockouts: 'knockout', eggs: 'egg', seconds: 'second', hits: 'hit' };

function objective(): Objective {
  const id = state.GetAttribute('mode');
  return (typeIs(id, 'string') && (MODES as Record<string, { objective: Objective } | undefined>)[id]?.objective) || 'knockouts';
}

/** What a podium pill says: the mode's own goal first (playtest #174, #200). */
function goalLine(p: Player): string {
  const ko = `${numAttr(p, 'Knockouts')} KO`;
  const o = objective();
  if (o === 'hill') return `${math.floor(numAttr(p, 'HillTime'))}s ON HAY · ${ko}`;
  if (o === 'flag') {
    const caps = numAttr(p, 'Captures');
    return caps > 0 ? `${caps} EGG${caps === 1 ? '' : 'S'} · ${ko}` : `${numAttr(p, 'EggPlays')} GRAB${numAttr(p, 'EggPlays') === 1 ? '' : 'S'} · ${ko}`;
  }
  return ko;
}

/** Your team's place in a list of sides: first. */
function sideOrder(team: number, mine: number): number {
  return mine >= 0 ? (team === mine ? 0 : team + 1) : team;
}

function ranked(): Player[] {
  const list = everyone().filter((p) => p.GetAttribute('Spectating') !== true);
  list.sort((a, b) => {
    const pa = numAttr(a, 'Place');
    const pb = numAttr(b, 'Place');
    // At the end the server gives everyone a final Place by the mode's goal (shared/results.ts).
    if (pa > 0 && pb > 0 && pa !== pb) return pa < pb;
    if ((pa > 0) !== (pb > 0)) return pa > 0;
    if (numAttr(a, 'Score') !== numAttr(b, 'Score')) return numAttr(a, 'Score') > numAttr(b, 'Score');
    return numAttr(a, 'Knockouts') > numAttr(b, 'Knockouts');
  });
  return list;
}

/** The number columns: heading, row label, attribute, where, how wide. Ping is last and the first to go when there's no room. */
const COLUMNS = [
  ['KO', 'KO', 'Knockouts', 392, 40],
  ['ASSIST', 'Assists', 'Assists', 440, 56],
  ['FALLS', 'Falls', 'Deaths', 508, 48],
  ['DAMAGE', 'Dealt', 'Damage', 570, 64],
  ['HEALED', 'Healed', 'Healed', 646, 62],
  ['SCORE', 'Score', 'Score', 722, 50],
] as const;
const PING_X = 786;
/** The scoreboard's width with ping and without, in design pixels. */
const WIDE = 890;
const NARROW = 840;

export class Scoreboard {
  private readonly panel: Frame;
  private readonly list: ScrollingFrame;
  private readonly heading: TextLabel;
  private holding = false;
  private readonly rows = new Map<string, Frame>();
  private refresh = 0;
  private phoneButton?: TextButton;
  private readonly pingHead: TextLabel;

  constructor() {
    const canvas = screen('Scoreboard', LAYER.scoreboard);
    // A little below the middle, clear of the score sign and compass (UI audit D33).
    // A dark plate like the rest of the HUD (UI audit D28), its top clear of the score box (D33).
    this.panel = plate(canvas, { AnchorPoint: new Vector2(0.5, 0.5), Position: new UDim2(0.5, 0, 0.5, 40), Size: UDim2.fromOffset(WIDE, 520), Visible: false }, undefined);
    this.heading = title(this.panel, { Position: UDim2.fromOffset(0, 12), Size: new UDim2(1, 0, 0, 34), TextColor3: C.hay });
    const cols = make('Frame', { BackgroundTransparency: 1, Position: UDim2.fromOffset(24, 54), Size: new UDim2(1, -48, 0, 20) }, this.panel);
    const head = (text: string, x: number, w: number) =>
      title(cols, { Name: text, Text: text, Position: UDim2.fromOffset(x, 0), Size: UDim2.fromOffset(w, 18), TextColor3: C.muted, TextXAlignment: Enum.TextXAlignment.Left });
    head('PLAYER', 60, 80);
    for (const [text, , , x, w] of COLUMNS) head(text, x, w);
    head('PING', PING_X, 40);
    this.pingHead = cols.FindFirstChild('PING') as TextLabel;
    this.list = make('ScrollingFrame', { BackgroundTransparency: 1, Position: UDim2.fromOffset(24, 78), Size: new UDim2(1, -48, 1, -96), CanvasSize: UDim2.fromScale(0, 0), AutomaticCanvasSize: Enum.AutomaticSize.Y, ScrollBarThickness: 6, BorderSizePixel: 0 }, this.panel);
    // A MORE BELOW cue when the list runs past the panel (UI audit D34).
    scrollArea(this.list, undefined, true);
    make('UIListLayout', { Padding: new UDim(0, 4), SortOrder: Enum.SortOrder.LayoutOrder }, this.list);
    const open = () => {
      this.holding = true;
      this.refresh = 0;
      this.panel.Visible = true;
      popIn(this.panel);
    };
    UserInputService.InputBegan.Connect((input) => {
      if (input.KeyCode !== Enum.KeyCode.Tab && input.KeyCode !== Enum.KeyCode.ButtonSelect) return;
      // Held, or one press to open and another to close (AAA audit 4.22).
      if (playerSettings().boardToggle && this.holding) this.holding = false;
      else open();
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
      if (input.KeyCode === Enum.KeyCode.Tab || input.KeyCode === Enum.KeyCode.ButtonSelect) {
        if (!playerSettings().boardToggle) this.holding = false;
      }
    });
    // In Studio, the player attribute DevBoard holds it open, to look at it from a script.
    if (RunService.IsStudio())
      player.GetAttributeChangedSignal('DevBoard').Connect(() => (player.GetAttribute('DevBoard') === true ? open() : (this.holding = false)));
  }

  isOpen(): boolean {
    return this.holding;
  }

  /** The arrow keys and the right stick move the list (AAA audit 4.21); the wheel does by itself. */
  private scroll(dt: number): void {
    let by = 0;
    if (UserInputService.IsKeyDown(Enum.KeyCode.Down)) by += 1;
    if (UserInputService.IsKeyDown(Enum.KeyCode.Up)) by -= 1;
    for (const s of UserInputService.GetGamepadState(Enum.UserInputType.Gamepad1))
      if (s.KeyCode === Enum.KeyCode.Thumbstick2 && math.abs(s.Position.Y) > 0.15) by -= s.Position.Y;
    if (by !== 0) this.list.CanvasPosition = this.list.CanvasPosition.add(new Vector2(0, by * 700 * dt));
  }

  step(ctx: HudContext): void {
    if (this.phoneButton) this.phoneButton.Visible = ctx.phase !== 'ended' && player.GetAttribute('InLobby') !== true;
    this.panel.Visible = this.holding;
    if (!this.holding) return;
    this.scroll(ctx.dt);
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
    // Ping only means something for real people: hidden when everyone else is AI (UI audit D32).
    const canvas = this.panel.Parent as Frame;
    const room = canvas.Size.X.Offset >= WIDE + 20;
    const realOthers = room && people.some((p) => p !== player && p.GetAttribute('AI') !== true);
    this.panel.Size = UDim2.fromOffset(realOthers ? WIDE : NARROW, 520);
    this.pingHead.Visible = realOthers;
    // Team modes: a header for each team with its total (UI audit D35).
    if (teams) {
      const scores = ((state.GetAttribute('scores') as string | undefined) ?? '').split(',').map((v) => tonumber(v) ?? 0);
      for (let t = 0; t < (ctx.mode?.teams ?? 2); t++) {
        const key = `team:${t}:${ctx.myTeam}`;
        keep.add(key);
        let head = this.rows.get(key);
        if (!head) {
          head = make('Frame', { Name: key, BackgroundColor3: matchColor(t, ctx.myTeam), BackgroundTransparency: 0.55, BorderSizePixel: 0, Size: new UDim2(1, -10, 0, 30) }, this.list);
          corner(head, 8);
          title(head, { Text: sideName(t, ctx.myTeam).upper(), Position: UDim2.fromOffset(14, 4), Size: UDim2.fromOffset(300, 22), TextXAlignment: Enum.TextXAlignment.Left, TextColor3: C.light });
          title(head, { Name: 'Total', Position: UDim2.fromOffset(722, 4), Size: UDim2.fromOffset(100, 22), TextXAlignment: Enum.TextXAlignment.Left, TextColor3: C.light });
          this.rows.set(key, head);
        }
        head.LayoutOrder = sideOrder(t, ctx.myTeam) * 1000;
        const members = people.filter((p) => numAttr(p, 'Team') === t);
        let total = scores[t] ?? 0;
        if (total === 0) for (const m of members) total += numAttr(m, 'Score');
        (head.FindFirstChild('Total') as TextLabel).Text = `${total}`;
      }
    }
    people.forEach((p, i) => {
      const team = numAttr(p, 'Team');
      const cardId = p.GetAttribute('Cos_card');
      const key = `${p.UserId}:${animalOf(p)}:${teams ? `${team}/${ctx.myTeam}` : 0}:${cardId}`;
      keep.add(key);
      let row = this.rows.get(key);
      if (!row) {
        const me = p === player;
        // Your own row stands out: warm gold glass, a thick gold rim (UI audit D30).
        row = make('Frame', { Name: key, BackgroundColor3: me ? Color3.fromRGB(110, 76, 26) : C.pill, BackgroundTransparency: 0.1, Size: new UDim2(1, -10, 0, 40), BorderSizePixel: 0 }, this.list);
        corner(row, 10);
        stroke(row, C.hay, me ? 3 : 1, me ? 0 : 0.7);
        // Team colour in team modes; in free-for-all a quiet stripe, gold for you (UI audit D29).
        make('Frame', { BackgroundColor3: teams ? matchColor(team, ctx.myTeam) : me ? C.hay : C.muted, BorderSizePixel: 0, Size: new UDim2(0, 6, 1, -8), Position: UDim2.fromOffset(4, 4) }, row);
        const pic = make('ImageLabel', { Name: 'Avatar', BackgroundColor3: Color3.fromRGB(84, 58, 38), Position: UDim2.fromOffset(14, 4), Size: UDim2.fromOffset(32, 32) }, row);
        corner(pic, 16);
        // AI animals have no Roblox avatar: a tag in its place.
        if (p.GetAttribute('AI') === true) title(pic, { Text: 'AI', Size: UDim2.fromScale(1, 1), TextColor3: C.hay, TextStrokeTransparency: 1, TextSize: 14, TextScaled: false });
        const icon = animalIcon(animalOf(p), 32, row, C.dark);
        icon.Position = UDim2.fromOffset(50, 4);
        // Their job, rimmed in the trim they have earned with that hero.
        const job = jobBadge(animalOf(p), 17, row, trimOf(p, animalOf(p)) ?? C.hay);
        job.Position = UDim2.fromOffset(70, 2);
        // Knocked out: a red cross on their animal, not a word squeezed by the numbers (UI audit D31).
        const down = make('Frame', { Name: 'Down', BackgroundColor3: C.bad, BorderSizePixel: 0, AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromOffset(78, 30), Size: UDim2.fromOffset(16, 16), ZIndex: 6 }, row);
        corner(down, 8);
        stroke(down, C.dark, 1.5);
        drawIcon(down, 'cross', 10, C.light).ZIndex = 7;
        // The player's card as a banner behind their name.
        const card = cardFrame(row, typeIs(cardId, 'string') ? cardId : undefined, { Position: UDim2.fromOffset(86, 4), Size: UDim2.fromOffset(236, 32) });
        corner(card, 6);
        // VIP: a drawn gold star before the name (UI audit A28).
        const vip = p.GetAttribute('VIP') === true;
        if (vip) {
          const star = drawIcon(row, 'star', 16, C.hay);
          star.Position = UDim2.fromOffset(102, 20);
          star.ZIndex = 3;
        }
        // Cut short with "..." rather than shrinking (UI audit A31).
        title(row, { Text: p.DisplayName, Position: UDim2.fromOffset(vip ? 114 : 94, 9), Size: UDim2.fromOffset(vip ? 202 : 222, 22), TextScaled: false, TextSize: 19, TextTruncate: Enum.TextTruncate.AtEnd, TextXAlignment: Enum.TextXAlignment.Left, ZIndex: 3 });
        for (const [name, x] of [...COLUMNS.map(([, n, , at]) => [n, at] as const), ['Ping', PING_X] as const])
          title(row, { Name: name, Position: UDim2.fromOffset(x, 8), Size: UDim2.fromOffset(60, 24), TextColor3: C.light, TextStrokeTransparency: 1, TextXAlignment: Enum.TextXAlignment.Left });
        // Report or block another real player (launch phase 9, item 179): click their name, rather
        // than a flag on every row that's easy to hit by accident (UI audit D36).
        // Hover a name for their level and record (UX audit P20).
        const record = () => {
          const lv = p.GetAttribute('Level');
          const rec = p.GetAttribute('Record');
          return `${typeIs(lv, 'number') ? `Level ${lv}` : ''}${typeIs(rec, 'string') ? ` · ${rec}` : ''}`;
        };
        if (!me && p.GetAttribute('AI') !== true) {
          const hit = make('TextButton', { Text: '', BackgroundTransparency: 1, Position: UDim2.fromOffset(86, 4), Size: UDim2.fromOffset(236, 32), ZIndex: 5 }, row);
          tooltip(hit, () => `${p.DisplayName}: ${record()}${record() !== '' ? '. ' : ''}Click to report or block`);
          hit.Activated.Connect(() => openReport(p));
        } else if (me) {
          const hit = make('Frame', { BackgroundTransparency: 1, Position: UDim2.fromOffset(86, 4), Size: UDim2.fromOffset(236, 32), ZIndex: 5 }, row);
          tooltip(hit, () => `You: ${record()}`);
        }
        this.rows.set(key, row);
      }
      row.LayoutOrder = teams ? sideOrder(team, ctx.myTeam) * 1000 + i + 1 : i;
      (row.FindFirstChild('Avatar') as ImageLabel).Image = avatar(p.UserId);
      (row.FindFirstChild('Down') as TextLabel).Visible = (p.Character?.FindFirstChildOfClass('Humanoid')?.Health ?? 0) <= 0;
      for (const [, name, key] of COLUMNS) (row.FindFirstChild(name) as TextLabel).Text = `${math.floor(numAttr(p, key) + 0.5)}`;
      const ping = p.GetAttribute('Ping');
      const pingLabel = row.FindFirstChild('Ping') as TextLabel;
      pingLabel.Visible = realOthers;
      pingLabel.Text = p.GetAttribute('AI') === true ? '' : typeIs(ping, 'number') ? `${ping}` : '';
      pingLabel.TextColor3 = typeIs(ping, 'number') && ping > 200 ? C.bad : C.light;
    });
    for (const [key, row] of this.rows) {
      if (keep.has(key)) continue;
      row.Destroy();
      this.rows.delete(key);
    }
  }
}

/** The victory screen's podium column and side panel widths, in design pixels. */
const COL = 190;
const SIDE_W = 300;

/** When this player last pressed anything: someone away at the end of a match goes back to the lobby (UX audit E4). */
let lastInput = os.clock();
UserInputService.InputBegan.Connect(() => (lastInput = os.clock()));
/** Seconds without a press before the end screen sends you to the lobby instead of the next match. */
const AWAY_SECONDS = 90;
/** The middle of a house plate's dark glass, behind round badges on it. */
const PLATE_MID = C.pill;

export class EndScreen {
  private readonly root: Frame;
  private shown = false;
  /** XP from this match, once the server has sent it. */
  private xp?: number;
  private xpLabel?: TextLabel;
  private nextLabel?: TextLabel;
  private againButton?: TextButton;
  private againFill?: Frame;
  private againFrom = 0;
  /** Asked for the lobby, or went by being away. */
  private leaving = false;
  /** Pressed PLAY AGAIN this time. */
  private pressedAgain = false;
  /** This match's XP parts and where it leaves your level (UX audit E7, E8). */
  private parts: [string, number][] = [];
  private level?: [number, number, number];
  /** Feed sacks from levels and the season road this match (E18). */
  private sacksWon = 0;
  private progressBox?: Frame;
  /** Your knockouts last match, to compare (E11). */
  private lastKnockouts?: number;
  private thisKnockouts = 0;

  constructor() {
    const canvas = screen('EndScreen', LAYER.endScreen);
    this.root = make('Frame', { BackgroundTransparency: 1, Size: UDim2.fromScale(1, 1), Visible: false }, canvas);
    remote('Reward').OnClientEvent.Connect((kind: unknown, parts: unknown, b: unknown, c: unknown, d: unknown) => {
      if ((kind === 'level' || kind === 'tier') && typeIs(c, 'number')) this.sacksWon += c;
      if (kind !== 'round' || !typeIs(parts, 'table')) return;
      let total = 0;
      for (const [, n] of parts as [string, number][]) total += n;
      this.xp = total;
      this.parts = parts as [string, number][];
      if (typeIs(b, 'number') && typeIs(c, 'number') && typeIs(d, 'number')) this.level = [b, c, d];
      if (this.xpLabel) this.xpLabel.Text = `+${total}`;
      this.showProgress();
    });
  }

  /** Your own match (launch phase 4, item 147): knockouts, assists, damage, accuracy and XP. */
  private yourMatch(): void {
    const t = plate(this.root, { AnchorPoint: new Vector2(1, 1), Position: new UDim2(1, -20, 1, -106), Size: UDim2.fromOffset(SIDE_W, 186), ZIndex: 5 }, C.hay);
    title(t, { Text: 'YOUR MATCH', Position: UDim2.fromOffset(22, 10), Size: UDim2.fromOffset(SIDE_W - 40, 22), TextColor3: C.hay, TextXAlignment: Enum.TextXAlignment.Left, ZIndex: 6 });
    const shots = numAttr(player, 'Shots');
    // No shots fired: say so quietly rather than a lone dash (UI audit D47).
    // No shots fired: a dash (playtest #34).
    const accuracy = shots > 0 ? `${math.floor((numAttr(player, 'ShotsHit') / shots) * 100 + 0.5)}%` : '—';
    const healed = math.floor(numAttr(player, 'Healed') + 0.5);
    const cells: [string, string][] = [
      ['KNOCKOUTS', `${numAttr(player, 'Knockouts')}`],
      ['ASSISTS', `${numAttr(player, 'Assists')}`],
      ['DAMAGE', `${math.floor(numAttr(player, 'Damage') + 0.5)}`],
      ['ACCURACY', accuracy],
      // What you did for your team, when you did (AAA audit 6.16).
      healed > 0 ? ['HEALED', `${healed}`] : ['FALLS', `${numAttr(player, 'Deaths')}`],
      ['XP', this.xp !== undefined ? `+${this.xp}` : '...'],
    ];
    const cw = (SIDE_W - 36) / 3;
    cells.forEach(([name, value], i) => {
      const x = 22 + (i % 3) * cw;
      const y = 40 + math.floor(i / 3) * 70;
      const quiet = value === '—';
      const v = title(t, { Text: value, Position: UDim2.fromOffset(x, y), Size: UDim2.fromOffset(cw - 6, 36), TextColor3: name === 'XP' ? C.hay : quiet ? C.muted : C.light, ZIndex: 6 });
      body(t, { Text: name, Position: UDim2.fromOffset(x, y + 36), Size: UDim2.fromOffset(cw - 6, 16), TextColor3: C.muted, ZIndex: 6 });
      if (name === 'XP') this.xpLabel = v;
    });
    task.delay(0.5, () => t.Parent && slideIn(t, 'right'));
    // The XP parts, the way to the next level, a challenge nearly done and sacks earned (UX audit
    // E7, E8, E9, E17, E18): the reasons to play one more, above your match.
    this.progressBox = plate(this.root, { AnchorPoint: new Vector2(1, 1), Position: new UDim2(1, -20, 1, -300), Size: UDim2.fromOffset(SIDE_W, 128), ZIndex: 5 }, C.reward);
    this.showProgress();
    task.delay(0.6, () => this.progressBox?.Parent && slideIn(this.progressBox, 'right'));

    // Play again (item 148): everyone here plays the next match together; when they've all
    // pressed it, it starts sooner.
    const again = button(this.root, { Text: 'PLAY AGAIN', AnchorPoint: new Vector2(1, 1), Position: new UDim2(1, -20, 1, -44), Size: UDim2.fromOffset(SIDE_W - 120, 58), ZIndex: 5 }, C.hay);
    // Or somewhere else: the lobby menu, to change mode or take a break (UX audit E2).
    const lobby = button(this.root, { Text: 'LOBBY', AnchorPoint: new Vector2(1, 1), Position: new UDim2(1, -20 - (SIDE_W - 120) - 8, 1, -44), Size: UDim2.fromOffset(112, 58), ZIndex: 5 }, C.secondary);
    tooltip(lobby, 'Back to the menu, to pick another mode or take a break');
    lobby.Activated.Connect(() => {
      this.leaving = true;
      backToLobby();
    });
    task.delay(0.7, () => lobby.Parent && slideIn(lobby, 'right'));
    make('UIGradient', { Color: new ColorSequence(Color3.fromRGB(255, 236, 150), Color3.fromRGB(240, 170, 50)), Rotation: 90 }, again);
    again.Activated.Connect(() => {
      remote('Ready').FireServer();
      this.pressedAgain = true;
      again.Text = 'READY!';
      again.BackgroundColor3 = C.good;
      popIn(again);
    });
    task.delay(0.7, () => again.Parent && slideIn(again, 'right'));
    this.againButton = again;
    // Time to the next match as a bar along the button's foot (UI audit D48).
    // Just under the button (its padding would push a bar inside it over the words).
    const track = make('Frame', { BackgroundColor3: C.dark, BackgroundTransparency: 0.3, BorderSizePixel: 0, AnchorPoint: new Vector2(1, 1), Position: new UDim2(1, -20, 1, -32), Size: UDim2.fromOffset(SIDE_W, 6), ZIndex: 5 }, this.root);
    corner(track, 3);
    const fill = make('Frame', { BackgroundColor3: C.hay, BorderSizePixel: 0, Size: UDim2.fromScale(1, 1), ZIndex: 6 }, track);
    corner(fill, 3);
    this.againFill = fill;
    this.againFrom = 0;
    this.nextLabel = body(this.root, { AnchorPoint: new Vector2(1, 1), Position: new UDim2(1, -20, 1, -14), Size: UDim2.fromOffset(SIDE_W, 20), TextColor3: C.cream, ZIndex: 5 });
  }

  /** Fills the progress plate; again when the match's XP arrives. */
  private showProgress(): void {
    const plateFrame = this.progressBox;
    if (!plateFrame || !plateFrame.Parent) return;
    // Its own holder: the plate's look (gradient, rim) stays when the lines are redrawn.
    plateFrame.FindFirstChild('Lines')?.Destroy();
    const box = make('Frame', { Name: 'Lines', BackgroundTransparency: 1, Size: UDim2.fromScale(1, 1), ZIndex: 6 }, plateFrame);
    const line = (text: string, y: number, color: Color3, bold = false) =>
      (bold ? title : body)(box, { Text: text, Position: UDim2.fromOffset(22, y), Size: UDim2.fromOffset(SIDE_W - 40, bold ? 20 : 16), TextColor3: color, TextXAlignment: Enum.TextXAlignment.Left, TextTruncate: Enum.TextTruncate.AtEnd, ZIndex: 6 });
    if (this.level) {
      const [lv, into, need] = this.level;
      line(`${need - into} XP TO LEVEL ${lv + 1}`, 8, C.hay, true);
      const track = make('Frame', { BackgroundColor3: C.dark, BackgroundTransparency: 0.3, BorderSizePixel: 0, Position: UDim2.fromOffset(22, 32), Size: UDim2.fromOffset(SIDE_W - 44, 8), ZIndex: 6 }, box);
      corner(track, 4);
      const fill = make('Frame', { BackgroundColor3: C.reward, BorderSizePixel: 0, Size: UDim2.fromScale(0, 1), ZIndex: 7 }, track);
      corner(fill, 4);
      tween(fill, new TweenInfo(0.8, Enum.EasingStyle.Quad, Enum.EasingDirection.Out), { Size: UDim2.fromScale(math.clamp(into / math.max(need, 1), 0, 1), 1) });
    } else line('Adding up your XP...', 8, C.hay, true);
    if (this.parts.size() > 0)
      body(box, { Text: this.parts.map(([k, n]) => `${k} +${n}`).join('  ·  '), Position: UDim2.fromOffset(22, 46), Size: UDim2.fromOffset(SIDE_W - 40, 34), TextScaled: false, TextSize: 16, TextWrapped: true, TextColor3: C.light, TextXAlignment: Enum.TextXAlignment.Left, TextYAlignment: Enum.TextYAlignment.Top, ZIndex: 6 });
    // The nearest unfinished challenge, or when new ones come.
    const v = latestProfile.view;
    let challenge = '';
    if (v) {
      let best: { text: string; progress: number; goal: number } | undefined;
      for (const c of v.challenges)
        if (!c.done && (!best || c.goal - c.progress < best.goal - best.progress)) best = c;
      if (best) challenge = `Challenge: ${best.text} ${best.progress}/${best.goal}`;
      else {
        const hours = math.max(1, math.ceil((resetTimes(os.time()).daily - os.time()) / 3600));
        challenge = `All of today's challenges done! New ones in ${hours}h`;
      }
    }
    if (challenge !== '') line(challenge, 82, C.cream);
    const sacks = this.sacksWon;
    const knock = this.thisKnockouts;
    const before = this.lastKnockouts;
    const extra = sacks > 0
      ? `+${sacks} feed sack${sacks === 1 ? '' : 's'}! Open in the LOCKER`
      : before !== undefined && knock > before ? `${knock - before} more knockouts than last match!` : '';
    const toOpen = v?.profile.sacks ?? 0;
    if (toOpen > 0 && sacks > 0) {
      // Open it right here (UX audit P4), not three steps into the Locker.
      line(`+${sacks} feed sack${sacks === 1 ? '' : 's'}!`, 102, C.hay);
      const go = button(box, { Text: 'OPEN NOW', AnchorPoint: new Vector2(1, 0), Position: new UDim2(1, -16, 0, 96), Size: UDim2.fromOffset(110, 28), TextScaled: false, TextSize: 15, ZIndex: 7 }, C.hay);
      go.Activated.Connect(() => {
        remote('OpenSack').FireServer();
        go.Visible = false;
      });
    } else if (extra !== '') line(extra, 102, sacks > 0 ? C.hay : C.good);
  }

  /**
   * The victory screen (UI overhaul): a celebration. Warm light rays turn behind the winner, a
   * gold ribbon names them, confetti falls, and the top three rise on gold, silver and bronze
   * pedestals as live portraits that cheer and pull their emotes. Your match and the awards sit
   * either side on the house's dark plates, and everything is centred on the screen.
   */
  private milestone(won: boolean): void {
    // Only for players who are new: someone with many matches behind them has had these.
    const m = player.GetAttribute('Matches');
    if (!onboard.known || !typeIs(m, 'number')) return;
    let head: string | undefined;
    let line = '';
    if (won && m <= 5 && !onboard.tips.has('firstwin')) {
      markTip('firstwin');
      head = 'YOUR FIRST WIN!';
      line = 'Wins pay extra XP. See what you have unlocked in the LOCKER, in the lobby.';
    } else if (m <= 1 && !onboard.tips.has('firstmatch')) {
      markTip('firstmatch');
      head = 'FIRST MATCH DONE!';
      line = 'Next: PLAY AGAIN, or try another mode from the LOBBY. Your XP and feed sacks unlock looks in the LOCKER.';
    }
    if (head === undefined) return;
    const card = plate(this.root, { AnchorPoint: new Vector2(0.5, 0), Position: new UDim2(0.5, 0, 0, 132), Size: UDim2.fromOffset(560, 64), ZIndex: 5 }, C.hay);
    title(card, { Text: head, Position: UDim2.fromOffset(18, 6), Size: new UDim2(1, -36, 0, 22), TextColor3: C.hay, ZIndex: 6 });
    body(card, { Text: line, Position: UDim2.fromOffset(18, 30), Size: new UDim2(1, -36, 0, 28), TextColor3: C.light, TextWrapped: true, ZIndex: 6 });
    task.delay(1.2, () => card.Parent && popIn(card));
  }

  private build(): void {
    const myTeam0 = player.GetAttribute('Team');
    // Team games: podium names in friend-or-foe colours, so you see which side each is on (playtest #60).
    const nameTint = (p: Player, rank: number) => {
      const t = p.GetAttribute('Team');
      if (typeIs(myTeam0, 'number') && myTeam0 >= 0 && typeIs(t, 'number') && t >= 0) return sideColor(t === myTeam0).Lerp(C.light, 0.3);
      return rank === 0 ? C.hay : C.light;
    };
    this.root.ClearAllChildren();
    this.xpLabel = undefined;
    this.nextLabel = undefined;
    this.againButton = undefined;
    this.againFill = undefined;
    // A warm wash over the world, darker at the foot so the podium stands out.
    const wash = make('Frame', { BackgroundColor3: new Color3(1, 1, 1), BorderSizePixel: 0, Size: UDim2.fromScale(1, 1), ZIndex: 0 }, this.root);
    make('UIGradient', {
      Rotation: 90,
      Color: new ColorSequence(Color3.fromRGB(120, 60, 20), Color3.fromRGB(30, 14, 8)),
      Transparency: new NumberSequence([new NumberSequenceKeypoint(0, 0.75), new NumberSequenceKeypoint(0.55, 0.6), new NumberSequenceKeypoint(1, 0.2)]),
    }, wash);
    const winner = (state.GetAttribute('winner') as string | undefined) ?? '';
    const top = ranked();
    const mine = top[0] === player;
    // Did *your* side win (playtest #59), and was it a draw (#199)?
    const wTeam = state.GetAttribute('winnerTeam');
    const wPlayer = state.GetAttribute('winnerPlayer');
    const myTeam = player.GetAttribute('Team');
    const teamGame = typeIs(myTeam, 'number') && myTeam >= 0;
    const draw = (!typeIs(wTeam, 'number') || wTeam < 0) && (!typeIs(wPlayer, 'number') || wPlayer < 0);
    const won = teamGame ? wTeam === myTeam : wPlayer === player.UserId || (wPlayer === undefined && mine);
    const head = draw ? 'DRAW' : won ? 'VICTORY!' : teamGame ? 'DEFEAT' : 'MATCH OVER';
    title(this.root, { Text: head, AnchorPoint: new Vector2(0.5, 0), Position: new UDim2(0.5, 0, 0, 14), Size: UDim2.fromOffset(300, 26), TextColor3: C.hay, ZIndex: 5 });
    const banner = ribbon(this.root, { AnchorPoint: new Vector2(0.5, 0), Position: new UDim2(0.5, 0, 0, 44), Size: UDim2.fromOffset(600, 78), ZIndex: 5 }, sideWords(winner, teamGame ? myTeam : -1).upper());
    popIn(banner);
    // A first match finished, or a first win (UX audit O15), and where to go next (O20, O21).
    this.milestone(won && !draw);
    // Rays and confetti only for a result: a draw has nobody to celebrate (playtest #199).
    if (!draw) {
      sunburst(this.root, { AnchorPoint: new Vector2(0.5, 0.5), Position: new UDim2(0.5, 0, 1, -300), Size: UDim2.fromOffset(900, 900), ZIndex: 1 }, C.hay, 16);
      // Confetti falls behind the side panels and the podium (UI audit D45).
      confetti(this.root, 70, 5, 2);
      task.delay(3, () => this.root.Visible && confetti(this.root, 40, 4, 2));
    }

    // Podium in the middle: second, first, third.
    const podium = make('Frame', { BackgroundTransparency: 1, AnchorPoint: new Vector2(0.5, 1), Position: new UDim2(0.5, 0, 1, -18), Size: UDim2.fromOffset(COL * 3, 440), ZIndex: 3 }, this.root);
    const heights = [140, 190, 105];
    const order = [1, 0, 2];
    const METAL: [Color3, Color3][] = [
      [Color3.fromRGB(255, 232, 130), Color3.fromRGB(214, 146, 30)],
      [Color3.fromRGB(240, 244, 250), Color3.fromRGB(150, 162, 182)],
      [Color3.fromRGB(240, 176, 120), Color3.fromRGB(160, 92, 46)],
    ];
    order.forEach((rank, col) => {
      const p = top[rank];
      const x = col * COL + COL / 2;
      const h = heights[col];
      const [hi, lo] = METAL[rank];
      // The pedestal rises from the floor, third first and the winner last.
      const block = make('Frame', { BackgroundColor3: new Color3(1, 1, 1), BorderSizePixel: 0, AnchorPoint: new Vector2(0.5, 1), Position: new UDim2(0, x, 1, 0), Size: UDim2.fromOffset(COL - 14, 0), ZIndex: 4 }, podium);
      corner(block, 14);
      make('UIGradient', { Color: new ColorSequence(hi, lo), Rotation: 90 }, block);
      stroke(block, C.cream, 3, 0.1);
      const gloss = make('Frame', { BackgroundColor3: new Color3(1, 1, 1), BackgroundTransparency: 0.7, BorderSizePixel: 0, Size: new UDim2(1, -16, 0, 10), Position: UDim2.fromOffset(8, 6), ZIndex: 5 }, block);
      corner(gloss, 5);
      title(block, { Text: `${rank + 1}`, AnchorPoint: new Vector2(0.5, 1), Position: new UDim2(0.5, 0, 1, -8), Size: UDim2.fromOffset(80, math.min(76, h - 44)), TextColor3: C.light, TextStrokeColor3: lo.Lerp(new Color3(0, 0, 0), 0.5), TextStrokeTransparency: 0, ZIndex: 6 });
      task.delay(rank === 2 ? 0.2 : rank === 1 ? 0.45 : 0.7, () => tween(block, new TweenInfo(0.55, Enum.EasingStyle.Back, Enum.EasingDirection.Out), { Size: UDim2.fromOffset(COL - 14, h) }));
      if (!p) return;
      // The score on a dark pill at the pedestal's top.
      const score = goalLine(p);
      const pill = plate(block, { AnchorPoint: new Vector2(0.5, 0), Position: new UDim2(0.5, 0, 0, 20), Size: UDim2.fromOffset(COL - 40, 26), ZIndex: 6 }, undefined);
      body(pill, { Text: score, Size: new UDim2(1, -12, 1, -6), Position: UDim2.fromOffset(6, 3), TextColor3: C.light, ZIndex: 7 });
      // The animal as a live portrait in a medallion, its name beneath.
      const size = rank === 0 ? 124 : 96;
      const m = medallion(animalOf(p), size, podium, rank === 0 ? C.hay : hi);
      m.frame.AnchorPoint = new Vector2(0.5, 1);
      // Clear of the name under it, rim included (UI audit D44).
      m.frame.Position = new UDim2(0, x, 1, -h - 44);
      m.frame.ZIndex = 5;
      m.frame.Visible = false;
      title(podium, { Text: p.DisplayName, TextScaled: false, TextSize: 22, TextTruncate: Enum.TextTruncate.AtEnd, AnchorPoint: new Vector2(0.5, 1), Position: new UDim2(0, x, 1, -h - 6), Size: UDim2.fromOffset(COL, 26), TextColor3: nameTint(p, rank), ZIndex: 6 });
      // Click a real player's name to add them as a friend (UX audit S13), or report or block.
      if (p !== player && p.GetAttribute('AI') !== true) {
        const hit = make('TextButton', { Text: '', BackgroundTransparency: 1, AnchorPoint: new Vector2(0.5, 1), Position: new UDim2(0, x, 1, -h - 6), Size: UDim2.fromOffset(COL, 26), ZIndex: 7 }, podium);
        tooltip(hit, `${p.DisplayName}: click to add as a friend, or report`);
        hit.Activated.Connect(() => openReport(p));
      }
      task.delay(rank === 2 ? 0.6 : rank === 1 ? 0.85 : 1.15, () => {
        if (!m.frame.Parent) return;
        m.frame.Visible = true;
        popIn(m.frame);
        // The winner cheers; second and third wave or laugh.
        if (rank === 0) m.portrait?.pick(true);
        else m.portrait?.emote(rank === 1 ? 'em_wave' : 'em_laugh');
      });
    });

    // Level on the mode's goal: say what split them (playtest #36, #149).
    const shown = top.filter((_, i) => i < 3);
    let level = false;
    for (let i = 1; i < shown.size(); i++) if (goalLine(shown[i]) === goalLine(shown[i - 1])) level = true;
    if (level)
      body(this.root, { Text: 'Level scores are split by knockouts, then fewest falls', AnchorPoint: new Vector2(0.5, 0), Position: new UDim2(0.5, 0, 0, 126), Size: UDim2.fromOffset(600, 20), TextColor3: C.cream, ZIndex: 5 });
    // Your own place when it's off the podium (UX audit E12).
    const place = top.indexOf(player);
    if (place >= 3) {
      const pill = plate(podium, { AnchorPoint: new Vector2(0.5, 0), Position: new UDim2(0.5, 0, 1, 2), Size: UDim2.fromOffset(240, 30), ZIndex: 6 }, C.hay);
      title(pill, { Text: `YOU: #${place + 1} OF ${top.size()}`, Size: new UDim2(1, -16, 1, -6), Position: UDim2.fromOffset(8, 3), TextColor3: C.hay, ZIndex: 7 });
      podium.Position = new UDim2(0.5, 0, 1, -50);
    }
    this.thisKnockouts = numAttr(player, 'Knockouts');
    if (player.GetAttribute('InLobby') !== true && player.GetAttribute('Spectating') !== true) this.yourMatch();
    // Vote for what's next from here (UX audit E3): click to go through the playlists.
    const pick = () => {
      const v = player.GetAttribute('MyVote');
      return PICKABLE.find((p) => p.id === v) ?? PICKABLE[0];
    };
    const vote = button(this.root, { Text: '', AnchorPoint: new Vector2(0, 1), Position: new UDim2(0, 20, 1, -8), Size: UDim2.fromOffset(SIDE_W, 30), ZIndex: 5 }, C.secondary);
    const showVote = () => (vote.Text = `NEXT MODE VOTE: ${pick().name.upper()}  ›`);
    showVote();
    tooltip(vote, 'Click to vote for another playlist for the next match');
    vote.Activated.Connect(() => {
      const i = PICKABLE.indexOf(pick());
      const nxt = PICKABLE[(i + 1) % PICKABLE.size()];
      player.SetAttribute('MyVote', nxt.id);
      remote('Vote').FireServer(nxt.id);
      if (isPlaylistId(nxt.id)) changeSettings({ playlist: nxt.id });
      showVote();
      popIn(vote);
    });

    // Awards on the left, on the house's plates.
    const awards = make('Frame', { BackgroundTransparency: 1, AnchorPoint: new Vector2(0, 1), Position: new UDim2(0, 20, 1, -46), Size: UDim2.fromOffset(SIDE_W, 340), ZIndex: 5 }, this.root);
    make('UIListLayout', { Padding: new UDim(0, 10), SortOrder: Enum.SortOrder.LayoutOrder, VerticalAlignment: Enum.VerticalAlignment.Bottom }, awards);
    title(awards, { Text: 'AWARDS', Size: UDim2.fromOffset(SIDE_W, 22), TextColor3: C.hay, TextXAlignment: Enum.TextXAlignment.Left, LayoutOrder: -1, ZIndex: 5 });
    const best = (key: string): [Player | undefined, number] => {
      let who: Player | undefined;
      let n = 0;
      // Ties go to the higher place, so an award never disagrees with the podium (playtest #85).
      for (const p of top) if (numAttr(p, key) > n) [who, n] = [p, numAttr(p, key)];
      return [who, n];
    };
    const AWARDS: [string, string, string, 'crackedEgg' | 'boot' | 'jetpack' | 'crown'][] = [
      // The match's star (UX audit E14), AI animals included.
      objective() === 'hill'
        ? ['MVP: MOST TIME ON THE HAY', 'HillTime', 'seconds', 'crown']
        : objective() === 'flag'
          ? ['MVP: MOST EGGS CAPTURED', 'Captures', 'eggs', 'crown']
          : ['MVP: MOST KNOCKOUTS', 'Knockouts', 'knockouts', 'crown'],
      ['MOST SPLATS', 'Splats', 'hits', 'crackedEgg'],
      ['LONGEST SLIDE', 'LongestSlide', 'm', 'boot'],
      ['HIGHEST JET', 'HighestJet', 'm up', 'jetpack'],
    ];
    AWARDS.forEach(([name, key, unit, glyph], i) => {
      const [best1, raw] = best(key);
      // Lengths are kept in studs and shown in metres (AAA audit 4.10).
      const n = unit === 'm' || unit === 'm up' ? metres(raw) : math.floor(raw);
      const who = n > 0 ? best1 : undefined;
      // An award nobody earned is left out, all but the MVP (playtest #33).
      if (!who && i > 0) return;
      const t = plate(awards, { Size: UDim2.fromOffset(SIDE_W, 64), LayoutOrder: i, ZIndex: 5 }, C.hay);
      const ic = glyphIcon(glyph, 46, t, C.hay);
      ic.Position = UDim2.fromOffset(18, 9);
      ic.ZIndex = 6;
      setSurround(ic, PLATE_MID);
      title(t, { Text: name, Position: UDim2.fromOffset(76, 8), Size: UDim2.fromOffset(SIDE_W - 90, 20), TextColor3: C.hay, TextXAlignment: Enum.TextXAlignment.Left, ZIndex: 6 });
      body(t, { Text: who ? `${who.DisplayName}  ·  ${n} ${n === 1 ? (ONE[unit] ?? unit) : unit}` : 'Nobody this time', Position: UDim2.fromOffset(76, 32), Size: UDim2.fromOffset(SIDE_W - 90, 22), TextColor3: C.light, TextXAlignment: Enum.TextXAlignment.Left, ZIndex: 6 });
      task.delay(0.5 + i * 0.2, () => t.Parent && slideIn(t, 'left'));
    });
    // Teammates worth playing with again (AAA audit 7.12): real ones who aren't with you already.
    const dev = RunService.IsStudio() && Workspace.GetAttribute('DevParty') !== undefined;
    const people = dev ? top : Players.GetPlayers();
    const mates = teamGame ? people.filter((p) => p !== player && p.GetAttribute('Team') === myTeam && !inParty(p)) : [];
    if (mates.size() > 0) {
      const blocked = blockedIds();
      const row = make('Frame', { BackgroundTransparency: 1, AnchorPoint: new Vector2(0.5, 0), Position: new UDim2(0.5, 0, 0, 150), Size: UDim2.fromOffset(620, 40), ZIndex: 5 }, this.root);
      make('UIListLayout', { FillDirection: Enum.FillDirection.Horizontal, HorizontalAlignment: Enum.HorizontalAlignment.Center, VerticalAlignment: Enum.VerticalAlignment.Center, Padding: new UDim(0, 8), SortOrder: Enum.SortOrder.LayoutOrder }, row);
      title(row, { Text: 'INVITE TO PARTY', Size: UDim2.fromOffset(150, 22), TextScaled: false, TextSize: 17, TextColor3: C.hay, ZIndex: 5 });
      mates.filter((p) => !blocked.has(p.UserId)).filter((_, i) => i < 3).forEach((p, i) => {
        const b = button(row, { Text: `+ ${p.DisplayName}`, LayoutOrder: i + 1, Size: UDim2.fromOffset(146, 36), ZIndex: 5 }, C.secondary);
        make('UITextSizeConstraint', { MaxTextSize: 16 }, b);
        tooltip(b, `Ask ${p.DisplayName} to stay with you for the next match`);
        b.Activated.Connect(() => {
          remote('PartyInvite').FireServer('ask', p.UserId);
          b.Text = 'ASKED';
          setDisabled(b, true);
        });
      });
    }
    // Narrow screens (phones): the side panels would cover the podium, so the awards step aside.
    const fit = () => {
      const k = (this.root.Parent?.FindFirstChild('Fit') as UIScale | undefined)?.Scale ?? 1;
      awards.Visible = this.root.AbsoluteSize.X / k >= COL * 3 + SIDE_W * 2 + 60;
    };
    fit();
  }

  /** Returns true while the end screen is up (the game HUD hides for it). */
  step(ctx: HudContext): boolean {
    // Not once you've gone back to the lobby menu (it opens over the end of the match).
    const on = ctx.phase === 'ended' && ((state.GetAttribute('winner') as string | undefined) ?? '') !== '' && player.GetAttribute('InLobby') !== true;
    if (!on) {
      this.leaving = false;
      this.pressedAgain = false;
    }
    // Away for a while: back to the lobby rather than into a match you'd lose (UX audit E4).
    if (on && this.shown && !this.leaving && !this.pressedAgain && ctx.timeLeft < 1.5 && os.clock() - lastInput > AWAY_SECONDS) {
      this.leaving = true;
      backToLobby();
    }
    if (on && !this.shown) task.delay(2.2, () => this.shown && this.build());
    // The next match's XP is its own (it arrives as that match ends).
    if (!on && this.shown) {
      this.xp = undefined;
      this.parts = [];
      this.level = undefined;
      this.sacksWon = 0;
      this.lastKnockouts = this.thisKnockouts;
    }
    if (this.nextLabel) {
      const again = state.GetAttribute('again');
      const left = math.max(0, math.ceil(ctx.timeLeft));
      const slow = state.GetAttribute('againWaiting');
      const waitingFor = typeIs(slow, 'string') && slow !== '' && this.pressedAgain ? `  ·  waiting for ${slow}` : '';
      this.nextLabel.Text = `Next match in ${left}${typeIs(again, 'string') ? `  ·  ${again} ready` : ''}${waitingFor}`;
      if (this.againFill) {
        this.againFrom = math.max(this.againFrom, ctx.timeLeft);
        const k = math.clamp(ctx.timeLeft / math.max(this.againFrom, 1), 0, 1);
        this.againFill.Size = UDim2.fromScale(k, 1);
      }
    }
    this.shown = on;
    this.root.Visible = on;
    return on;
  }
}
