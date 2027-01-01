import { isAnimalId } from '../animalid';
import { isOpen } from 'shared/firstmatches';
import { sackIcon } from './season';
import { Players, RunService, UserInputService, Workspace } from '@rbxts/services';
import { matchState, remote } from 'shared/net';
import { sideName, sideWords } from 'shared/sides';
import type { AnimalId } from 'shared/animals';
import { cardFrame } from '../cosmetics/cards';
import type { HudContext } from './context';
import { animalIcon, glyphIcon, setSurround, type GlyphId } from './icons';
import { jobBadge, trimOf } from './herocard';
import { setDisabled, C, body, button, confetti, corner, isPhone, phoneMenus, make, plate, popIn, ribbon, calmUi, TYPE, screen, sideColor, sign, slideIn, stroke, sunburst, matchColor, title, tween, LAYER } from './style';
import { bar, scrollArea, toast, tooltip } from './kit';
import { everyone, isAIId, playerById } from 'shared/roster';
import { openReport } from '../ops';
import { blockedIds, inParty } from '../party';
import { drawIcon, type DrawnIcon } from './draw';
import { backToLobby, padPopup, scoresPage } from './menus';
import { metres } from 'shared/hud';
import { latestProfile, markTip, onboard } from '../onboarding';
import { changeSettings, playerSettings } from '../settings';
import { PICKABLE } from 'shared/playlists';
import { PRAISE_XP, item, resetTimes } from 'shared/cosmetics';
import { gainAt } from 'shared/wardrobe';
import { ACCURACY_SHOTS, pickAwards, type AwardId, type AwardRow } from 'shared/awards';
import { xpSteps } from 'shared/xpbar';
import { outcome, ranked } from '../ranking';
import { play } from '../sound';
import { showStage } from '../showstage';
import { cinemaStatus } from '../showstatus';
import { toCanvas } from './context';
import { modePicture } from './modepicture';
import { MODES, type Objective } from 'shared/modes';

/**
 * Boards (plan 9.18, 9.19):
 * - Scoreboard while Tab is held: every player with their avatar, animal, knockouts, falls and
 *   objective score, by team, best first.
 * - End-of-round screen, over the winners on their podium (client/cinema.ts): your match and your XP,
 *   the four best awards (shared/awards.ts), a thumbs up for other players, the vote for the next
 *   mode, and everyone's numbers under DETAILS.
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
  return isAnimalId(a) ? a : 'Chicken';
}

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
  if (o === 'bomb') {
    const eggs = numAttr(p, 'EggPlays');
    return eggs > 0 ? `${eggs} EGG${eggs === 1 ? '' : 'S'} · ${ko}` : ko;
  }
  return ko;
}

/** Your team's place in a list of sides: first. */
function sideOrder(team: number, mine: number): number {
  return mine >= 0 ? (team === mine ? 0 : team + 1) : team;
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
    // Phones have no Tab: a button in the touch controls' drawer opens it (AAA audit 12.9), and a
    // tap anywhere on it closes it (launch phase 4, item 146).
    scoresPage.toggle = () => (this.holding ? (this.holding = false) : open());
    if (UserInputService.TouchEnabled || isPhone()) {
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

/** The results' side panels, and the cards of the vote, in design pixels. */
const SIDE_W = 300;
const VOTE_W = 138;
/** As narrow as a vote card goes before the row moves over to the left instead. */
const VOTE_MIN = 112;
const VOTE_H = 96;
/** Results come up without the podium if the shows before it have not finished by this much time left. */
const LATEST = 12;
/** A match lost is told in blue and silver, not gold (AAA audit 8.16). */
const CALM = Color3.fromRGB(150, 186, 236);

/** The picture beside each award. */
const AWARD_ICON: Record<AwardId, GlyphId | DrawnIcon> = {
  Knockouts: 'crown', HillTime: 'haystack', Captures: 'egg', EggPlays: 'egg', Damage: 'crackedEgg', Healed: 'heart', Saves: 'tank', Assists: 'support',
  LongestShot: 'long', BestStreak: 'star', Accuracy: 'crosshair', HeadHits: 'eye', Splats: 'close', LongestSlide: 'boot', HighestJet: 'jetpack',
};
const GLYPHS: AwardId[] = ['Knockouts', 'HillTime', 'Captures', 'EggPlays', 'Damage', 'Healed', 'LongestSlide', 'HighestJet'];

function accuracyOf(p: Player): number | undefined {
  const shots = numAttr(p, 'Shots');
  return shots > 0 ? math.floor((numAttr(p, 'ShotsHit') / shots) * 100 + 0.5) : undefined;
}

/** The details table's columns: heading, width, and what goes in it (AAA audit 8.20). */
const DETAILS: [string, number, (p: Player) => string][] = [
  ['KO', 50, (p) => `${numAttr(p, 'Knockouts')}`],
  ['ASSISTS', 74, (p) => `${numAttr(p, 'Assists')}`],
  ['FALLS', 60, (p) => `${numAttr(p, 'Deaths')}`],
  ['DAMAGE', 76, (p) => `${math.floor(numAttr(p, 'Damage') + 0.5)}`],
  ['HEALING', 76, (p) => `${math.floor(numAttr(p, 'Healed') + 0.5)}`],
  ['ACCURACY', 82, (p) => (accuracyOf(p) !== undefined ? `${accuracyOf(p)}%` : '—')],
  ['SCORE', 60, (p) => `${numAttr(p, 'Score')}`],
];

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
  /** The XP bar has filled already this match. */
  private filled = false;
  private built = false;
  private builtAt = 0;
  /** Names over the heroes on the podium and scores on their steps, kept on them each frame. */
  private floats: { frame: Frame; at: () => Vector3 | undefined }[] = [];
  private readonly canvas: Frame;
  /** Who you have given a thumbs up (AAA audit 8.18). */
  private readonly praised = new Set<number>();
  private cards = new Map<string, { frame: TextButton; count: TextLabel; rim: UIStroke }>();
  private voteTimer?: TextLabel;
  /** Your knockouts last match, to compare (E11). */
  private lastKnockouts?: number;
  private thisKnockouts = 0;

  constructor() {
    // Bigger on a phone, where its words were 7 pixels high: the awards step aside (see voteRow).
    const canvas = screen('EndScreen', LAYER.endScreen, undefined, undefined, undefined, { x: 940, y: 520 });
    this.canvas = canvas;
    this.root = make('Frame', { BackgroundTransparency: 1, Size: UDim2.fromScale(1, 1), Visible: false }, canvas);
    remote('Reward').OnClientEvent.Connect((kind: unknown, parts: unknown, b: unknown, c: unknown, d: unknown) => {
      if (kind === 'tier' && typeIs(c, 'number')) this.sacksWon += c;
      if (kind === 'bonus' && typeIs(parts, 'number')) this.sacksWon += parts;
      if (kind !== 'round' || !typeIs(parts, 'table')) return;
      let total = 0;
      for (const [, n] of parts as [string, number][]) total += n;
      this.xp = total;
      this.parts = parts as [string, number][];
      if (typeIs(b, 'number') && typeIs(c, 'number') && typeIs(d, 'number')) this.level = [b, c, d];
      if (this.xpLabel) this.xpLabel.Text = `+${total}`;
      this.showProgress();
    });
    remote('Praise').OnClientEvent.Connect((from: unknown, xp: unknown) => {
      const who = typeIs(from, 'number') ? playerById(from) : undefined;
      if (!who) return;
      toast('THUMBS UP!', `${who.DisplayName} says you played well${typeIs(xp, 'number') && xp > 0 ? `. +${xp} XP` : ''}`, C.reward, (f) => drawIcon(f, 'thumb', 34, C.hay));
    });
    // Not until its buttons have slid in (0.7 s after the rest), so the fight's last press picks nothing.
    padPopup(this.root, LAYER.endScreen, undefined, () => this.built && os.clock() - this.builtAt > 1.2);
    state.GetAttributeChangedSignal('votes').Connect(() => this.showVotes());
    player.GetAttributeChangedSignal('MyVote').Connect(() => this.showVotes());
  }

  /** Your own match (launch phase 4, item 147): knockouts, assists, damage, accuracy and XP. */
  private yourMatch(): void {
    const t = plate(this.root, { AnchorPoint: new Vector2(1, 1), Position: new UDim2(1, -20, 1, -106), Size: UDim2.fromOffset(SIDE_W, 186), ZIndex: 5 }, C.hay);
    title(t, { Text: 'YOUR MATCH', Position: UDim2.fromOffset(22, 10), Size: UDim2.fromOffset(SIDE_W - 40, 22), TextColor3: C.hay, TextXAlignment: Enum.TextXAlignment.Left, ZIndex: 6 });
    const aim = accuracyOf(player);
    // No shots fired: a dash (playtest #34).
    const accuracy = aim !== undefined ? `${aim}%` : '—';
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
      body(t, { Text: name, Position: UDim2.fromOffset(x, y + 35), Size: UDim2.fromOffset(cw - 6, phoneMenus() ? 20 : 16), TextColor3: C.muted, ZIndex: 6 });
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
    // Where a controller starts: a stray press is a yes to playing on, not a vote or a way out.
    again.SetAttribute('PadFirst', true);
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
      const head = line('', 8, C.hay, true);
      const b = bar(box, { Position: UDim2.fromOffset(22, 32), Size: UDim2.fromOffset(SIDE_W - 44, 9), ZIndex: 6 }, C.reward);
      const rest = () => {
        head.Text = `${need - into} XP TO LEVEL ${lv + 1}`;
        head.TextColor3 = C.hay;
        b.set(into / math.max(need, 1));
      };
      if (this.filled || calmUi()) rest();
      else {
        // From where you were before the match, stopping at each level to show what it gave (AAA audit 8.21).
        this.filled = true;
        const steps = xpSteps(lv, into, this.xp ?? 0);
        head.Text = `LEVEL ${steps[0].level}`;
        b.set(steps[0].from);
        task.spawn(() => {
          task.wait(0.9);
          for (const s of steps) {
            if (!box.Parent) return;
            head.Text = `LEVEL ${s.level}`;
            head.TextColor3 = C.hay;
            b.set(s.from);
            const secs = 0.35 + (s.to - s.from) * 1.1;
            tween(b.fill, new TweenInfo(secs, Enum.EasingStyle.Quad, Enum.EasingDirection.Out), { Size: UDim2.fromScale(math.clamp(s.to, 0, 1), 1) });
            play('tally');
            task.wait(secs);
            if (!s.up || !box.Parent) continue;
            const got = gainAt(s.level + 1);
            const gift = got.item !== undefined ? (item(got.item)?.name ?? '') : got.sacks !== undefined ? `${got.sacks} feed sack${got.sacks === 1 ? '' : 's'}` : '';
            head.Text = `LEVEL ${s.level + 1}!${gift !== '' ? `  +${gift}` : ''}`;
            head.TextColor3 = C.reward;
            popIn(plateFrame);
            play('levelUp');
            task.wait(1.1);
          }
          if (box.Parent) rest();
        });
      }
    } else line('Adding up your XP...', 8, C.hay, true);
    if (this.parts.size() > 0)
      body(box, { Text: this.parts.map(([k, n]) => `${k} +${n}`).join('  ·  '), Position: UDim2.fromOffset(22, 46), Size: UDim2.fromOffset(SIDE_W - 40, 34), TextScaled: false, TextSize: 16, TextWrapped: true, TextColor3: C.light, TextXAlignment: Enum.TextXAlignment.Left, TextYAlignment: Enum.TextYAlignment.Top, ZIndex: 6 });
    // The nearest unfinished challenge, or when new ones come.
    const v = latestProfile.view;
    let challenge = '';
    if (v && isOpen('challenges', v.profile.matches)) {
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

  /** A first match finished, or a first win. */
  private milestone(won: boolean): void {
    // Only for players who are new: someone with many matches behind them has had these.
    const m = player.GetAttribute('Matches');
    if (!onboard.known || !typeIs(m, 'number')) return;
    let head: string | undefined;
    let line = '';
    // The sack promised in the lobby, to open here and now (AAA audit 12.18).
    const first = m <= 1 && !onboard.tips.has('firstmatch');
    if (first) markTip('firstmatch');
    if (won && m <= 5 && !onboard.tips.has('firstwin')) {
      markTip('firstwin');
      head = 'YOUR FIRST WIN!';
      line = 'Wins pay extra XP.';
    } else if (first) {
      head = 'FIRST MATCH DONE!';
      line = 'The LOCKER is open now, in the lobby.';
    }
    if (head === undefined) return;
    const card = plate(this.root, { AnchorPoint: new Vector2(0.5, 0), Position: new UDim2(0.5, 0, 0, 132), Size: UDim2.fromOffset(560, first ? 84 : 64), ZIndex: 5 }, C.hay);
    const wide = first ? -300 : -36;
    title(card, { Text: head, Position: UDim2.fromOffset(18, first ? 16 : 6), Size: new UDim2(1, wide, 0, 22), TextColor3: C.hay, ZIndex: 6 });
    body(card, { Text: line, Position: UDim2.fromOffset(18, first ? 42 : 30), Size: new UDim2(1, wide, 0, 28), TextColor3: C.light, TextWrapped: true, ZIndex: 6 });
    if (first) {
      const pic = make('Frame', { BackgroundTransparency: 1, AnchorPoint: new Vector2(1, 0.5), Position: new UDim2(1, -216, 0.5, 0), Size: UDim2.fromOffset(62, 62), ZIndex: 6 }, card);
      sackIcon(pic, 62, 7, 1);
      const go = button(card, { Text: 'OPEN YOUR SACK', AnchorPoint: new Vector2(1, 0.5), Position: new UDim2(1, -16, 0.5, 0), Size: UDim2.fromOffset(190, 52), ZIndex: 7 }, C.hay);
      go.SetAttribute('PadFirst', true);
      go.Activated.Connect(() => {
        remote('OpenSack').FireServer();
        go.Visible = false;
        pic.Visible = false;
      });
    }
    task.delay(1.2, () => card.Parent && popIn(card));
  }

  /**
   * The results, over the podium (AAA audit 8.15 to 8.21): the winners' names and scores float on
   * them, your match and the awards sit either side on the house's dark plates, and the vote for
   * what's next runs along the foot.
   */
  private build(): void {
    this.built = true;
    this.builtAt = os.clock();
    this.root.ClearAllChildren();
    this.xpLabel = undefined;
    this.nextLabel = undefined;
    this.againButton = undefined;
    this.againFill = undefined;
    this.progressBox = undefined;
    this.floats = [];
    this.praised.clear();
    const top = ranked();
    // Did *your* side win (playtest #59), and was it a draw (#199)?
    const how = outcome(player, state);
    const lost = how === 'lost';
    const tint = lost ? CALM : C.hay;
    const myTeam = player.GetAttribute('Team');
    const teamGame = typeIs(myTeam, 'number') && myTeam >= 0;
    const winner = sideWords((state.GetAttribute('winner') as string | undefined) ?? '', teamGame ? myTeam : -1).upper();
    // Darker at the foot and the sides, so the panels read; the winners stay in the light.
    const wash = make('Frame', { BackgroundColor3: new Color3(1, 1, 1), BorderSizePixel: 0, AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.5), Size: UDim2.fromScale(1.4, 1.4), ZIndex: 0 }, this.root);
    make('UIGradient', {
      Rotation: 90,
      Color: new ColorSequence(lost ? Color3.fromRGB(24, 36, 70) : Color3.fromRGB(90, 44, 16), lost ? Color3.fromRGB(10, 16, 34) : Color3.fromRGB(26, 12, 8)),
      Transparency: new NumberSequence([new NumberSequenceKeypoint(0, 0.55), new NumberSequenceKeypoint(0.3, 0.92), new NumberSequenceKeypoint(0.68, 0.95), new NumberSequenceKeypoint(0.92, 0.35), new NumberSequenceKeypoint(1, 0.3)]),
    }, wash);

    const head = how === 'draw' ? 'DRAW' : how === 'won' ? 'VICTORY!' : teamGame ? 'DEFEAT' : 'MATCH OVER';
    // On a phone's short screen a line under the banner covers the winner's name: it joins the one above.
    const short = phoneMenus();
    title(this.root, { Text: short && lost ? `${head}  ·  ${winner}` : head, AnchorPoint: new Vector2(0.5, 0), Position: new UDim2(0.5, 0, 0, short ? 4 : 12), Size: UDim2.fromOffset(short ? 460 : 300, 26), TextColor3: tint, ZIndex: 5 });
    const banner = ribbon(this.root, { AnchorPoint: new Vector2(0.5, 0), Position: new UDim2(0.5, 0, 0, short ? 32 : 40), Size: short ? UDim2.fromOffset(440, 54) : UDim2.fromOffset(560, 70), ZIndex: 5 }, lost ? 'GOOD FIGHT' : winner, lost);
    popIn(banner);
    if (lost && !short) title(this.root, { Text: winner, AnchorPoint: new Vector2(0.5, 0), Position: new UDim2(0.5, 0, 0, 114), Size: UDim2.fromOffset(560, 22), TextColor3: C.light, ZIndex: 5 });
    // A first match finished, or a first win (UX audit O15), and where to go next (O20, O21).
    this.milestone(how === 'won');
    // Rays and confetti for the winners alone (AAA audit 8.16).
    if (how === 'won') {
      sunburst(this.root, { AnchorPoint: new Vector2(0.5, 0.5), Position: new UDim2(0.5, 0, 0, 76), Size: UDim2.fromOffset(460, 460), ZIndex: 1 }, C.hay, 16);
      confetti(this.root, 70, 5, 2);
      task.delay(3, () => this.built && this.root.Visible && confetti(this.root, 40, 4, 2));
    }

    this.winners(top, teamGame ? myTeam : -1);
    // Your own place when it's off the podium (UX audit E12).
    const place = top.indexOf(player);
    const footY = -(VOTE_H + 52);
    if (place >= 3) {
      const pill = plate(this.root, { AnchorPoint: new Vector2(0.5, 1), Position: this.middle(footY), Size: UDim2.fromOffset(240, 30), ZIndex: 6, Name: 'Place' }, tint);
      title(pill, { Text: `YOU: #${place + 1} OF ${top.size()}`, Size: new UDim2(1, -16, 1, -6), Position: UDim2.fromOffset(8, 3), TextColor3: tint, ZIndex: 7 });
    }
    this.thisKnockouts = numAttr(player, 'Knockouts');
    if (player.GetAttribute('InLobby') !== true && player.GetAttribute('Spectating') !== true) this.yourMatch();
    this.voteCards();
    const awards = this.awards(top);
    this.wellPlayed(top, teamGame ? myTeam : -1);

    // Everyone's numbers, over the podium, at a press (AAA audit 8.20).
    const details = this.details(top, teamGame ? myTeam : -1);
    const tab = button(this.root, { Text: 'DETAILS', Position: UDim2.fromOffset(20, 20), Size: UDim2.fromOffset(150, 40), ZIndex: 8 }, C.secondary);
    make('UITextSizeConstraint', { MaxTextSize: 18 }, tab);
    // Narrow screens (phones): the awards would cover the podium and the vote, so they step aside.
    const wide = () => !this.voteRow()[2];
    const show = () => {
      tab.Text = details.Visible ? 'PODIUM' : 'DETAILS';
      awards.Visible = !details.Visible && wide();
      for (const f of this.floats) f.frame.Visible = !details.Visible;
      for (const n of ['Place', 'WellPlayed', 'LevelNote']) {
        const f = this.root.FindFirstChild(n);
        if (f && f.IsA('GuiObject')) f.Visible = !details.Visible;
      }
    };
    tab.Activated.Connect(() => {
      details.Visible = !details.Visible;
      show();
      if (details.Visible) popIn(details);
    });
    show();
  }

  /** Names over the three on the podium, with what each did under the name. */
  private winners(top: Player[], mine: number): void {
    top.filter((_, i) => i < 3).forEach((p, rank) => {
      const t = p.GetAttribute('Team');
      // Team games: names in friend-or-foe colours, so you see which side each is on (playtest #60).
      const color = mine >= 0 && typeIs(t, 'number') && t >= 0 ? sideColor(t === mine).Lerp(C.light, 0.3) : rank === 0 ? C.hay : C.light;
      const f = make('Frame', { BackgroundTransparency: 1, AnchorPoint: new Vector2(0.5, 1), Size: UDim2.fromOffset(190, 58), ZIndex: 4 }, this.root);
      title(f, { Text: p === player ? 'YOU' : p.DisplayName, TextScaled: false, TextSize: rank === 0 ? 26 : 21, TextTruncate: Enum.TextTruncate.AtEnd, Size: new UDim2(1, 0, 0, 30), TextColor3: color, TextStrokeTransparency: 0, ZIndex: 4 });
      // Click a real player's name to add them as a friend (UX audit S13), or report or block.
      if (p !== player && p.GetAttribute('AI') !== true) {
        const hit = make('TextButton', { Text: '', BackgroundTransparency: 1, Size: UDim2.fromScale(1, 1), ZIndex: 7 }, f);
        tooltip(hit, `${p.DisplayName}: click to add as a friend, or report`);
        hit.Activated.Connect(() => openReport(p));
      }
      this.floats.push({ frame: f, at: () => showStage.headOf(p) });
      const pill = plate(f, { AnchorPoint: new Vector2(0.5, 0), Position: new UDim2(0.5, 0, 0, 32), Size: UDim2.fromOffset(150, 24), ZIndex: 4 }, undefined);
      body(pill, { Text: goalLine(p), Size: new UDim2(1, -28, 1, -6), Position: UDim2.fromOffset(16, 3), TextColor3: C.light, ZIndex: 5 });
    });
    // Level on the mode's goal: say what split them (playtest #36, #149).
    const shown = top.filter((_, i) => i < 3);
    let level = false;
    for (let i = 1; i < shown.size(); i++) if (goalLine(shown[i]) === goalLine(shown[i - 1])) level = true;
    if (level)
      body(this.root, { Name: 'LevelNote', Text: 'Level scores are split by knockouts, then fewest falls', AnchorPoint: new Vector2(0.5, 1), Position: this.middle(-(VOTE_H + 34)), Size: UDim2.fromOffset(460, phoneMenus() ? 19 : 16), TextColor3: C.cream, ZIndex: 5 });
  }

  /**
   * The width of the vote's row and of one card, and whether they start at the left. The cards narrow
   * to fit between the awards and your match however many modes there are (launch audit 2); on a
   * squarer screen still, the middle would run under LOBBY, so they take the awards' place.
   */
  private voteRow(): [number, number, boolean] {
    const n = PICKABLE.size();
    const gaps = (n - 1) * 8;
    const side = SIDE_W + 32;
    const room = (sides: number) => math.floor((this.canvas.Size.X.Offset - sides - gaps) / n);
    const tight = room(2 * side) < VOTE_MIN;
    const each = math.min(VOTE_W, room(tight ? side + 12 : 2 * side));
    return [n * each + gaps, each, tight];
  }

  /** Over the middle of the vote cards, `y` from the foot. */
  private middle(y: number): UDim2 {
    const [w, , tight] = this.voteRow();
    return tight ? new UDim2(0, 12 + w / 2, 1, y) : new UDim2(0.5, 0, 1, y);
  }

  /** The vote for what's next, as pictures with their votes and the time left (AAA audit 8.19). */
  private voteCards(): void {
    this.cards.clear();
    const [w, each, tight] = this.voteRow();
    const row = make('Frame', { BackgroundTransparency: 1, AnchorPoint: new Vector2(tight ? 0 : 0.5, 1), Position: new UDim2(tight ? 0 : 0.5, tight ? 12 : 0, 1, -12), Size: UDim2.fromOffset(w, VOTE_H + 20), ZIndex: 5 }, this.root);
    this.voteTimer = title(row, { Text: state.GetAttribute('cityRoom') === true ? 'PICK WHAT TO PLAY NEXT' : 'VOTE FOR THE NEXT MODE', Size: new UDim2(1, 0, 0, 16), TextScaled: false, TextSize: TYPE.small, TextColor3: C.hay, ZIndex: 6 });
    PICKABLE.forEach((list, i) => {
      const b = make('TextButton', { Name: `Vote_${list.id}`, Text: '', AutoButtonColor: false, BackgroundColor3: C.pill, BorderSizePixel: 0, Position: UDim2.fromOffset(i * (each + 8), 20), Size: UDim2.fromOffset(each, VOTE_H), ZIndex: 5 }, row);
      corner(b, 10);
      const rim = stroke(b, C.hay, 2, 0.5);
      rim.ApplyStrokeMode = Enum.ApplyStrokeMode.Border;
      corner(modePicture(list.id, b, { Position: UDim2.fromOffset(3, 3), Size: new UDim2(1, -6, 1, -30), ZIndex: 5 }), 8);
      title(b, { Text: list.name, AnchorPoint: new Vector2(0, 1), Position: new UDim2(0, 6, 1, -5), Size: new UDim2(1, -12, 0, 18), TextColor3: C.light, ZIndex: 7 });
      const count = title(b, { AnchorPoint: new Vector2(1, 0), Position: new UDim2(1, -6, 0, 6), Size: UDim2.fromOffset(30, 24), BackgroundColor3: C.dark, BackgroundTransparency: 0.2, TextColor3: C.hay, ZIndex: 8 });
      corner(count, 8);
      tooltip(b, list.blurb);
      b.Activated.Connect(() => {
        player.SetAttribute('MyVote', list.id);
        remote('Vote').FireServer(list.id);
        changeSettings({ playlist: list.id });
        popIn(b);
      });
      this.cards.set(list.id, { frame: b, count, rim });
    });
    this.showVotes();
    slideIn(row, 'bottom');
  }

  private showVotes(): void {
    if (!this.built) return;
    const votes = new Map<string, number>();
    for (const part of ((state.GetAttribute('votes') as string | undefined) ?? '').split(',')) {
      const [id, n] = part.split(':');
      if (id !== undefined) votes.set(id, tonumber(n) ?? 0);
    }
    const mine = player.GetAttribute('MyVote');
    for (const [id, c] of this.cards) {
      if (!c.frame.Parent) continue;
      const n = `${votes.get(id) ?? 0}`;
      if (c.count.Text !== n) {
        c.count.Text = n;
        popIn(c.count);
      }
      const on = id === mine;
      c.rim.Thickness = on ? 4 : 2;
      c.rim.Transparency = on ? 0 : 0.5;
      c.frame.BackgroundColor3 = on ? C.hayDark : C.pill;
    }
  }

  /** The four best awards of the match, on the left (AAA audit 8.17). */
  private awards(top: Player[]): Frame {
    const rows: AwardRow[] = top.map((p) => {
      const stats: Partial<Record<AwardId, number>> = {};
      for (const key of ['Knockouts', 'HillTime', 'Captures', 'EggPlays', 'Damage', 'Healed', 'Saves', 'Assists', 'LongestShot', 'BestStreak', 'HeadHits', 'Splats', 'LongestSlide', 'HighestJet'] as AwardId[]) stats[key] = numAttr(p, key);
      if (numAttr(p, 'Shots') >= ACCURACY_SHOTS) stats.Accuracy = accuracyOf(p) ?? 0;
      return { id: p.UserId, stats };
    });
    const list = pickAwards(rows, objective());
    const awards = make('Frame', { BackgroundTransparency: 1, AnchorPoint: new Vector2(0, 1), Position: new UDim2(0, 20, 1, -20), Size: UDim2.fromOffset(SIDE_W, 340), ZIndex: 5 }, this.root);
    make('UIListLayout', { Padding: new UDim(0, 10), SortOrder: Enum.SortOrder.LayoutOrder, VerticalAlignment: Enum.VerticalAlignment.Bottom }, awards);
    title(awards, { Text: 'AWARDS', Size: UDim2.fromOffset(SIDE_W, 22), TextColor3: C.hay, TextXAlignment: Enum.TextXAlignment.Left, LayoutOrder: -1, ZIndex: 5, Visible: list.size() > 0 });
    list.forEach((a, i) => {
      const who = playerById(a.who);
      // Lengths are kept in studs and shown in metres (AAA audit 4.10).
      const n = a.def.length ? metres(a.n) : math.floor(a.n);
      const t = plate(awards, { Size: UDim2.fromOffset(SIDE_W, 64), LayoutOrder: i, ZIndex: 5 }, who === player ? C.reward : C.hay);
      const icon = AWARD_ICON[a.def.id];
      const holder = make('Frame', { BackgroundTransparency: 1, Position: UDim2.fromOffset(18, 9), Size: UDim2.fromOffset(46, 46), ZIndex: 6 }, t);
      if (GLYPHS.includes(a.def.id)) {
        const ic = glyphIcon(icon as GlyphId, 46, holder, C.hay);
        ic.ZIndex = 6;
        setSurround(ic, PLATE_MID);
      } else {
        corner(holder, 23);
        stroke(holder, C.hay, 2);
        drawIcon(holder, icon as DrawnIcon, 28, C.cream);
      }
      title(t, { Text: i === 0 ? `MVP: ${a.def.name}` : a.def.name, Position: UDim2.fromOffset(76, 8), Size: UDim2.fromOffset(SIDE_W - 90, 20), TextColor3: C.hay, TextXAlignment: Enum.TextXAlignment.Left, ZIndex: 6 });
      const unit = a.def.unit[n === 1 ? 0 : 1];
      body(t, { Text: `${who === player ? 'You' : (who?.DisplayName ?? 'Someone')}  ·  ${n}${unit.sub(1, 1) === '%' ? '' : ' '}${unit}`, Position: UDim2.fromOffset(76, 32), Size: UDim2.fromOffset(SIDE_W - 90, 22), TextColor3: C.light, TextXAlignment: Enum.TextXAlignment.Left, ZIndex: 6 });
      task.delay(0.3 + i * 0.2, () => t.Parent && slideIn(t, 'left'));
    });
    return awards;
  }

  /** A thumbs up: one for each other player a match (AAA audit 8.18). */
  private thumb(p: Player, parent: Instance, at: UDim2, size: number, z: number): TextButton {
    const given = this.praised.has(p.UserId);
    const b = button(parent, { Name: `Thumb_${p.UserId}`, Text: '', Position: at, Size: UDim2.fromOffset(size + 8, size), ZIndex: z }, given ? C.good : C.secondary);
    drawIcon(b, 'thumb', size * 0.72, given ? C.dark : C.hay);
    tooltip(b, () => (this.praised.has(p.UserId) ? `You gave ${p.DisplayName} a thumbs up` : `${p.DisplayName} played well: +${PRAISE_XP} XP for them`));
    b.Activated.Connect(() => {
      if (this.praised.has(p.UserId)) return;
      this.praised.add(p.UserId);
      remote('Praise').FireServer(p.UserId);
      // Wherever else their thumb is on the screen.
      for (const d of this.root.GetDescendants())
        if (d.Name === `Thumb_${p.UserId}` && d.IsA('TextButton')) {
          d.BackgroundColor3 = C.good;
          popIn(d);
        }
    });
    return b;
  }

  /**
   * The real players here: a thumbs up for each, and for teammates who aren't with you already, a
   * party for the next match (AAA audit 7.12, 8.18).
   */
  private wellPlayed(top: Player[], mine: number): void {
    const dev = RunService.IsStudio() && Workspace.GetAttribute('DevParty') !== undefined;
    const blocked = blockedIds();
    const people = top.filter((p) => p !== player && (dev || p.GetAttribute('AI') !== true) && !blocked.has(p.UserId));
    // Teammates first.
    people.sort((a, b) => (mine >= 0 && (a.GetAttribute('Team') === mine) !== (b.GetAttribute('Team') === mine) ? a.GetAttribute('Team') === mine : a.UserId < b.UserId));
    if (people.size() === 0 || player.GetAttribute('Spectating') === true) return;
    const row = make('Frame', { BackgroundTransparency: 1, AnchorPoint: new Vector2(0.5, 0), Position: new UDim2(0.5, 0, 0, 142), Size: UDim2.fromOffset(620, 40), ZIndex: 5, Name: 'WellPlayed' }, this.root);
    make('UIListLayout', { FillDirection: Enum.FillDirection.Horizontal, HorizontalAlignment: Enum.HorizontalAlignment.Center, VerticalAlignment: Enum.VerticalAlignment.Center, Padding: new UDim(0, 8), SortOrder: Enum.SortOrder.LayoutOrder }, row);
    people.filter((_, i) => i < 3).forEach((p, i) => {
      const mate = mine >= 0 && p.GetAttribute('Team') === mine && !inParty(p);
      const chip = plate(row, { LayoutOrder: i, Size: UDim2.fromOffset(mate ? 200 : 158, 40), ZIndex: 5 }, undefined);
      title(chip, { Text: p.DisplayName, Position: UDim2.fromOffset(12, 10), Size: UDim2.fromOffset(98, 20), TextScaled: false, TextSize: TYPE.body, TextTruncate: Enum.TextTruncate.AtEnd, TextXAlignment: Enum.TextXAlignment.Left, ZIndex: 6 });
      this.thumb(p, chip, UDim2.fromOffset(114, 5), 30, 6);
      if (!mate) return;
      const b = button(chip, { Text: '+', Position: UDim2.fromOffset(158, 5), Size: UDim2.fromOffset(34, 30), ZIndex: 6 }, C.secondary);
      tooltip(b, `Ask ${p.DisplayName} to stay with you for the next match`);
      b.Activated.Connect(() => {
        remote('PartyInvite').FireServer('ask', p.UserId);
        b.Text = '✓';
        setDisabled(b, true);
      });
    });
  }

  /** Everyone by team with damage, healing and accuracy (AAA audit 8.20). */
  private details(top: Player[], mine: number): Frame {
    const t = plate(this.root, { Position: UDim2.fromOffset(20, 152), Size: new UDim2(1, -(SIDE_W + 60), 1, -(152 + VOTE_H + 56)), Visible: false, ZIndex: 6 }, undefined);
    make('UISizeConstraint', { MaxSize: new Vector2(920, 900) }, t);
    let wide = 46;
    for (const [, w] of DETAILS) wide += w;
    let x = -wide;
    for (const [name, w] of DETAILS) {
      title(t, { Text: name, Position: new UDim2(1, x - 12, 0, 12), Size: UDim2.fromOffset(w, 16), TextScaled: false, TextSize: TYPE.small, TextColor3: C.muted, ZIndex: 7 });
      x += w;
    }
    const sf = make('ScrollingFrame', { BackgroundTransparency: 1, BorderSizePixel: 0, Position: UDim2.fromOffset(12, 36), Size: new UDim2(1, -24, 1, -46), CanvasSize: new UDim2(), AutomaticCanvasSize: Enum.AutomaticSize.Y, ZIndex: 6 }, t);
    make('UIListLayout', { Padding: new UDim(0, 4), SortOrder: Enum.SortOrder.LayoutOrder }, sf);
    scrollArea(sf);
    let order = 0;
    const addRow = (p: Player) => {
      const me = p === player;
      const r = make('Frame', { LayoutOrder: order++, BackgroundColor3: me ? C.hay : C.dark, BackgroundTransparency: me ? 0.75 : 0.5, BorderSizePixel: 0, Size: new UDim2(1, -10, 0, 34), ZIndex: 6 }, sf);
      corner(r, 8);
      const face = animalIcon(animalOf(p), 26, r);
      face.Position = UDim2.fromOffset(8, 4);
      title(r, { Text: p.DisplayName, Position: UDim2.fromOffset(42, 8), Size: new UDim2(1, -(wide + 46), 0, 18), TextScaled: false, TextSize: TYPE.body, TextTruncate: Enum.TextTruncate.AtEnd, TextXAlignment: Enum.TextXAlignment.Left, TextColor3: me ? C.hay : C.light, ZIndex: 7 });
      let cx = -wide + 10;
      for (const [, w, get] of DETAILS) {
        title(r, { Text: get(p), Position: new UDim2(1, cx - 10, 0, 8), Size: UDim2.fromOffset(w, 18), TextScaled: false, TextSize: TYPE.body, ZIndex: 7 });
        cx += w;
      }
      if (!me && p.GetAttribute('AI') !== true) this.thumb(p, r, new UDim2(1, -38, 0, 4), 26, 7);
    };
    if (mine < 0 && top.every((p) => numAttr(p, 'Team') < 0 || p.GetAttribute('Team') === undefined)) for (const p of top) addRow(p);
    else {
      const teams: number[] = [];
      for (const p of top) {
        const n = p.GetAttribute('Team');
        if (typeIs(n, 'number') && n >= 0 && !teams.includes(n)) teams.push(n);
      }
      teams.sort((a, b) => sideOrder(a, mine) < sideOrder(b, mine));
      for (const n of teams) {
        const bar0 = make('Frame', { LayoutOrder: order++, BackgroundColor3: matchColor(n, mine), BackgroundTransparency: 0.25, BorderSizePixel: 0, Size: new UDim2(1, -10, 0, 26), ZIndex: 6 }, sf);
        corner(bar0, 8);
        title(bar0, { Text: sideName(n, mine).upper(), Position: UDim2.fromOffset(12, 4), Size: UDim2.fromOffset(300, 18), TextXAlignment: Enum.TextXAlignment.Left, ZIndex: 7 });
        for (const p of top) if (p.GetAttribute('Team') === n) addRow(p);
      }
    }
    return t;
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
    // Once the last blow and the Cluck of the Match have been shown (client/cinema.ts), or it's getting late.
    if (on && !this.built && (cinemaStatus.podium || ctx.timeLeft < LATEST)) this.build();
    if (!on && this.built) {
      this.built = false;
      this.floats = [];
      this.cards.clear();
      this.root.ClearAllChildren();
      this.nextLabel = undefined;
      this.progressBox = undefined;
    }
    if (this.built && ctx.cam) {
      for (const f of this.floats) {
        const at = f.at();
        if (!at) {
          f.frame.Position = UDim2.fromOffset(-900, -900);
          continue;
        }
        const [p] = toCanvas(this.canvas, ctx.cam, at);
        f.frame.Position = UDim2.fromOffset(p.X, p.Y);
      }
      if (this.voteTimer) this.voteTimer.Text = `${state.GetAttribute('cityRoom') === true ? 'PICK WHAT TO PLAY NEXT' : 'VOTE FOR THE NEXT MODE'}  ·  ${math.max(0, math.ceil(ctx.timeLeft))}`;
    }
    // The next match's XP is its own (it arrives as that match ends).
    if (!on && this.shown) {
      this.xp = undefined;
      this.parts = [];
      this.level = undefined;
      this.sacksWon = 0;
      this.filled = false;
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
    cinemaStatus.results = on && this.built;
    this.root.Visible = on;
    return on;
  }
}
