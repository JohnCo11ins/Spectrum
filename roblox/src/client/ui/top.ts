import { inYard, yardStatus } from '../yardStatus';
import { boarComing, eyeSpots, honkerShown, nightNow, sideShown, sides } from '../modes/mood';
import { onPad } from '../modes/rotters';
import { Players, Workspace } from '@rbxts/services';
import { matchState } from 'shared/net';
import { clockText, toCanvas, type HudContext } from './context';
import { glyphIcon, modeIcon } from './icons';
import { REQUIRE_OWN_EGG } from 'shared/flag';
import { C, MOTION, calmUi, corner, make, matchColor, sideColor, stroke, teamColor, plate, title, tween, isPhone } from './style';
import { isVanished } from '../vanish';
import { everyone, playerById } from 'shared/roster';
import { LAST_NOUN } from 'shared/results';
import { goalNow } from 'shared/goal';
import { nightGoal } from 'shared/hordeEvents';
import { beaconBand } from 'shared/horde';
import { TOP_Y as PAD_Y } from 'shared/mountain';
import { distanceText, markFade } from 'shared/hud';
import { livePings } from '../pings';
import { SITES, attacking, eggFacts, eggSpot, eggStage, rootAt, wearer } from '../modes/eggwatch';
import { RollNumber } from './roll';

/**
 * Top of the HUD (plan 9.07, 9.09, 9.10, 9.14):
 * - A wood sign with the clock, the mode's icon and a score bar that suits the mode: a
 *   race-to bar for knockout limits, a capture meter for the haystack, egg status and
 *   captures for the heist, animals left (and your place once out) for battle royale.
 * - A compass strip under it: north, east, south and west, plus teammates, the haystack, the
 *   eggs and the twister's centre.
 * - Objective markers in the world that slide to the screen's edge, with an arrow and the
 *   distance, when they are behind you or off to the side.
 */
const player = Players.LocalPlayer;
const state = matchState();
/** Top of the score box in its strip, level with the top of Roblox's own buttons. */
const TOP_Y = 10;

/** 1st, 2nd, 3rd, 4th… */
function ordinal(n: number): string {
  const tens = n % 100;
  const suffix = tens >= 11 && tens <= 13 ? 'th' : n % 10 === 1 ? 'st' : n % 10 === 2 ? 'nd' : n % 10 === 3 ? 'rd' : 'th';
  return `${n}${suffix}`;
}

/** Your place by score among `others` (UX audit M15). */
function placeAmong(others: Player[]): number {
  const me = (player.GetAttribute('Score') as number | undefined) ?? 0;
  let ahead = 0;
  for (const p of others) if (p !== player && ((p.GetAttribute('Score') as number | undefined) ?? 0) > me) ahead++;
  return ahead + 1;
}

function num(key: string, fallback = 0): number {
  const v = state.GetAttribute(key);
  return typeIs(v, 'number') ? v : fallback;
}

/** A two-sided bar: each side's fill grows from the middle toward its end. */
function raceBar(parent: Instance, y: number): [Frame, Frame, RollNumber, RollNumber] {
  // A thicker bar with an outlined track, so it reads even near zero (UI audit D4).
  const back = make('Frame', { AnchorPoint: new Vector2(0.5, 0), Position: new UDim2(0.5, 0, 0, y), Size: UDim2.fromOffset(300, 20), BackgroundColor3: C.dark, BackgroundTransparency: 0.1, BorderSizePixel: 0 }, parent);
  corner(back, 10);
  stroke(back, C.cream, 1.5, 0.55);
  const a = make('Frame', { AnchorPoint: new Vector2(1, 0), Position: UDim2.fromScale(0.5, 0), Size: UDim2.fromScale(0, 1), BorderSizePixel: 0 }, back);
  corner(a, 10);
  const b = make('Frame', { Position: UDim2.fromScale(0.5, 0), Size: UDim2.fromScale(0, 1), BorderSizePixel: 0 }, back);
  corner(b, 10);
  // Who each end is, inside the track (free-for-all: YOU and LEADER, UI audit D5).
  for (const [side, name] of [[0, 'SideA'], [1, 'SideB']] as const)
    title(back, {
      Name: name, AnchorPoint: new Vector2(side, 0.5), Position: new UDim2(side, side === 0 ? 8 : -8, 0.5, 0), Size: UDim2.fromOffset(84, isPhone() ? 19 : 16),
      TextXAlignment: side === 0 ? Enum.TextXAlignment.Left : Enum.TextXAlignment.Right, TextColor3: C.light, ZIndex: 3, Text: '',
    });
  make('Frame', { AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.5), Size: new UDim2(0, 3, 1, 6), BackgroundColor3: C.cream, BorderSizePixel: 0 }, back);
  const la = new RollNumber(parent, { AnchorPoint: new Vector2(1, 0), Position: new UDim2(0.5, -158, 0, y - 8), Size: UDim2.fromOffset(60, 30) }, { TextXAlignment: Enum.TextXAlignment.Right });
  const lb = new RollNumber(parent, { Position: new UDim2(0.5, 158, 0, y - 8), Size: UDim2.fromOffset(60, 30) }, { TextXAlignment: Enum.TextXAlignment.Left });
  return [a, b, la, lb];
}

export class ScoreBar {
  private readonly board: Frame;
  private readonly time: TextLabel;
  private readonly modeName: TextLabel;
  private readonly objective: TextLabel;
  private readonly icon: Frame;
  private iconMode?: string;
  private readonly race: [Frame, Frame, RollNumber, RollNumber];
  /** Captures so far for each side, as drawn dots (AAA audit 4.11). */
  private readonly pips: Frame[][] = [[], []];
  private readonly pipRows: Frame[] = [];
  /** The last scores shown, left and right, to notice a new point; and what they were the scores of. */
  private had: [number, number] = [0, 0];
  private hadFor = '';
  private readonly eggs: Frame;
  private readonly eggIcons: Frame[] = [];
  private readonly eggText: TextLabel[] = [];
  /** Zombie survival: the radio beacon's health, in place of the clock (pacing plan phase 2). */
  private readonly beacon: Frame;
  private readonly beaconFill: Frame;
  private readonly left: Frame;
  private readonly leftText: TextLabel;
  private readonly place: TextLabel;
  /** One short thing to do now, under the score (AAA audit 4.16). It steps back once read (4.15). */
  private readonly goal: TextLabel;
  private goalText = '';
  private goalAt = 0;
  private readonly timeScale: UIScale;

  constructor(canvas: Frame, top = canvas) {
    // A dark plate like every other panel now, not the last wood sign in the HUD (UI audit D2).
    this.board = plate(top, { AnchorPoint: new Vector2(0.5, 0), Position: new UDim2(0.5, 0, 0, TOP_Y), Size: UDim2.fromOffset(440, 86) }, undefined);
    this.icon = make('Frame', { BackgroundTransparency: 1, Position: UDim2.fromOffset(16, 8), Size: UDim2.fromOffset(42, 42) }, this.board);
    // The mode and the objective line big enough to read mid-fight (UI audit D3).
    this.modeName = title(this.board, { Position: UDim2.fromOffset(64, 6), Size: UDim2.fromOffset(240, 20), TextColor3: C.hay, TextXAlignment: Enum.TextXAlignment.Left, TextScaled: false, TextSize: 18, TextTruncate: Enum.TextTruncate.AtEnd });
    this.time = title(this.board, { AnchorPoint: new Vector2(1, 0), Position: new UDim2(1, -16, 0, 6), Size: UDim2.fromOffset(100, 38), TextXAlignment: Enum.TextXAlignment.Right });
    this.timeScale = make('UIScale', {}, this.time);
    this.objective = title(this.board, { Position: UDim2.fromOffset(64, 27), Size: UDim2.fromOffset(270, 22), TextXAlignment: Enum.TextXAlignment.Left, TextColor3: C.cream, TextScaled: true, TextTruncate: Enum.TextTruncate.AtEnd });
    // A long line shrinks to fit rather than losing its end ("Follow the...", playtest #90, #163, #197).
    make('UITextSizeConstraint', { MaxTextSize: 18, MinTextSize: 11 }, this.objective);
    this.race = raceBar(this.board, 58);

    this.eggs = make('Frame', { BackgroundTransparency: 1, Size: new UDim2(1, 0, 0, 30), Position: UDim2.fromOffset(0, 52), Visible: false }, this.board);
    for (let i = 0; i < 2; i++) {
      const holder = make('Frame', { BackgroundTransparency: 1, AnchorPoint: new Vector2(i === 0 ? 1 : 0, 0), Position: new UDim2(0.5, i === 0 ? -14 : 14, 0, 0), Size: UDim2.fromOffset(146, 30) }, this.eggs);
      const ic = glyphIcon('egg', 28, holder, teamColor(i));
      ic.AnchorPoint = new Vector2(i === 0 ? 1 : 0, 0);
      ic.Position = UDim2.fromScale(i === 0 ? 1 : 0, 0);
      this.eggIcons.push(ic);
      this.eggText.push(title(holder, { Position: UDim2.fromOffset(i === 0 ? 0 : 34, 4), Size: UDim2.fromOffset(110, 22), TextXAlignment: i === 0 ? Enum.TextXAlignment.Right : Enum.TextXAlignment.Left }));
      const row = make('Frame', { BackgroundTransparency: 1, AnchorPoint: new Vector2(i === 0 ? 1 : 0, 0.5), Position: new UDim2(i === 0 ? 0 : 1, i === 0 ? -8 : 8, 0.5, 0), Size: UDim2.fromOffset(40, 14) }, holder);
      make('UIListLayout', { FillDirection: Enum.FillDirection.Horizontal, HorizontalAlignment: i === 0 ? Enum.HorizontalAlignment.Right : Enum.HorizontalAlignment.Left, VerticalAlignment: Enum.VerticalAlignment.Center, Padding: new UDim(0, 4) }, row);
      this.pipRows.push(row);
    }
    this.beacon = make('Frame', { BackgroundColor3: C.dark, BackgroundTransparency: 0.2, BorderSizePixel: 0, Position: UDim2.fromOffset(18, 56), Size: new UDim2(1, -36, 0, 16), Visible: false }, this.board);
    corner(this.beacon, 8);
    stroke(this.beacon, C.dark, 1.5, 0.3);
    this.beaconFill = make('Frame', { BackgroundColor3: C.good, BorderSizePixel: 0, Size: UDim2.fromScale(1, 1), ZIndex: 2 }, this.beacon);
    corner(this.beaconFill, 8);
    this.left = make('Frame', { BackgroundTransparency: 1, Size: new UDim2(1, 0, 0, 30), Position: UDim2.fromOffset(0, 52), Visible: false }, this.board);
    const crack = glyphIcon('crackedEgg', 28, this.left, C.dark);
    crack.AnchorPoint = new Vector2(1, 0);
    crack.Position = new UDim2(0.5, -6, 0, 0);
    this.leftText = title(this.left, { Position: new UDim2(0.5, 4, 0, 3), Size: UDim2.fromOffset(180, 24), TextXAlignment: Enum.TextXAlignment.Left });
    // Just under the compass, in the top strip's own column (UI audit D9).
    this.goal = title(top, { AnchorPoint: new Vector2(0.5, 0), Position: new UDim2(0.5, 0, 0, TOP_Y + 124), Size: UDim2.fromOffset(0, 28), AutomaticSize: Enum.AutomaticSize.X, TextScaled: false, TextSize: 18, TextColor3: C.hay, Visible: false });
    make('UIPadding', { PaddingLeft: new UDim(0, 14), PaddingRight: new UDim(0, 14) }, this.goal);
    // On a dark pill, so it reads against bright barn walls and sky.
    this.goal.BackgroundColor3 = C.dark;
    this.goal.BackgroundTransparency = 0.25;
    corner(this.goal, 10);
    // On its own dark pill and above the markers, which were drawn over the number (playtest #114).
    this.place = title(canvas, { AnchorPoint: new Vector2(0.5, 0), Position: new UDim2(0.5, 0, 0, 200), Size: UDim2.fromOffset(520, 60), TextColor3: C.hay, Visible: false, BackgroundColor3: C.dark, BackgroundTransparency: 0.2, ZIndex: 30 });
    corner(this.place, 14);
    make('UIPadding', { PaddingTop: new UDim(0, 8), PaddingBottom: new UDim(0, 8) }, this.place);
  }

  /** The two sides' ends of the race: how far along, the number, and a flash and "+1" when it goes up (AAA audit 4.6). */
  private showRace(ctx: HudContext, l: number, r: number, full: number, cl: Color3, cr: Color3, plus = true): void {
    const [a, b, la, lb] = this.race;
    a.Size = UDim2.fromScale(math.clamp(l / full, 0, 1) * 0.5, 1);
    b.Size = UDim2.fromScale(math.clamp(r / full, 0, 1) * 0.5, 1);
    a.BackgroundColor3 = cl;
    b.BackgroundColor3 = cr;
    la.set(`${l}`, cl);
    lb.set(`${r}`, cr);
    if (plus) this.scored(ctx, l, r, cl, cr, (s) => (s === 0 ? la.holder : lb.holder));
  }

  private scored(ctx: HudContext, l: number, r: number, cl: Color3, cr: Color3, by: (side: number) => GuiObject): void {
    const key = `${ctx.mode?.id}/${ctx.myTeam}/${ctx.phase}`;
    if (this.hadFor === key)
      [l, r].forEach((n, s) => {
        const more = n - this.had[s];
        if (more <= 0) return;
        const color = s === 0 ? cl : cr;
        const flash = make('Frame', { BackgroundColor3: color, BackgroundTransparency: 0.45, BorderSizePixel: 0, Position: UDim2.fromScale(s * 0.5, 0), Size: UDim2.fromScale(0.5, 1), ZIndex: 0 }, this.board);
        corner(flash, 12);
        tween(flash, new TweenInfo(0.45), { BackgroundTransparency: 1 });
        task.delay(0.5, () => flash.Destroy());
        if (calmUi()) return;
        const spot = by(s);
        const up = title(spot.Parent as GuiObject, { Text: `+${more}`, AnchorPoint: spot.AnchorPoint, Position: spot.Position.add(UDim2.fromOffset(0, 26)), Size: UDim2.fromOffset(60, 24), TextColor3: color.Lerp(C.light, 0.4), TextXAlignment: s === 0 ? Enum.TextXAlignment.Right : Enum.TextXAlignment.Left, ZIndex: 5 });
        tween(up, new TweenInfo(0.7, Enum.EasingStyle.Quad, Enum.EasingDirection.Out), { Position: up.Position.add(UDim2.fromOffset(0, -20)), TextTransparency: 1, TextStrokeTransparency: 1 });
        task.delay(0.75, () => up.Destroy());
      });
    this.hadFor = key;
    this.had = [l, r];
  }

  /** The line under the score: what to do now. */
  private showGoal(ctx: HudContext, mine: number): void {
    const mode = ctx.mode!;
    const on = ctx.phase === 'live' && ctx.alive && (mode.teams === 0 || ctx.myTeam >= 0);
    // (Nothing to do between rounds of Bad Egg.)
    const stage = mode.objective === 'bomb' ? eggStage() : 'live';
    this.goal.Visible = on && (stage === 'live' || stage === 'planted');
    if (!this.goal.Visible) {
      this.goalText = '';
      return;
    }
    const them = 1 - ctx.myTeam;
    const carrier = playerById(state.GetAttribute(`egg${them}Carrier`));
    const p = ctx.root?.Position;
    const out = p ? new Vector2(p.X - num('zoneX'), p.Z - num('zoneZ')).Magnitude > num('zoneR', 1e6) : false;
    const night = mode.objective === 'extract' ? nightNow() : undefined;
    const [text, urgent] = goalNow({
      bad: mode.objective === 'bomb' ? eggFacts() : undefined,
      objective: mode.objective, teams: mode.teams, overtime: state.GetAttribute('overtime') === true, myTeam: ctx.myTeam, mine, limit: mode.scoreLimit,
      holder: num('hillHolder', -1), moveIn: num('hillMoveIn', 99),
      ownEgg: (state.GetAttribute(`egg${ctx.myTeam}`) as string | undefined) ?? 'home', carrying: carrier === player, needOwnEgg: REQUIRE_OWN_EGG,
      runner: carrier !== undefined && carrier !== player ? carrier.DisplayName : undefined,
      outside: out, closing: state.GetAttribute('zoneClosing') === true,
      rescue: state.GetAttribute('hordePhase') as string | undefined,
      onPad: mode.objective === 'extract' && onPad(),
      beacon: state.GetAttribute('beaconHp') as number | undefined,
      beaconHit: state.GetAttribute('beaconHit') === true,
      // (While the lights are only failing, the warning says enough.)
      night: night && !(night.kind === 'power' && night.warning) ? nightGoal(night.kind, night.side) : undefined,
      mending: player.GetAttribute('Mending') as number | undefined,
      boss: typeIs(state.GetAttribute('bossHp'), 'number'),
      damaged: mode.objective === 'extract' && tostring(state.GetAttribute('fenceLooks') ?? '').find('[12]')[0] !== undefined,
    });
    if (text !== this.goalText) {
      this.goalText = text;
      this.goalAt = os.clock();
      this.goal.Text = text;
    }
    this.goal.TextColor3 = urgent ? C.hay : C.cream;
    const faint = urgent ? 0 : math.clamp((os.clock() - this.goalAt - 6) / 0.6, 0, 1);
    this.goal.TextTransparency = faint * 0.45;
    this.goal.TextStrokeTransparency = 0.4 + faint * 0.6;
    this.goal.BackgroundTransparency = 0.25 + faint * 0.45;
  }

  step(ctx: HudContext): void {
    const mode = ctx.mode;
    this.board.Visible = mode !== undefined;
    if (!mode) {
      this.goal.Visible = false;
      return;
    }
    // Your team is always on the left, whichever it is (AAA audit 4.5).
    const first = ctx.myTeam === 1 ? 1 : 0;
    const second = 1 - first;
    const ours = matchColor(first, ctx.myTeam);
    const theirs = matchColor(second, ctx.myTeam);
    if (this.iconMode !== mode.id) {
      this.iconMode = mode.id;
      this.icon.ClearAllChildren();
      modeIcon(mode.id, 42, this.icon, C.cream);
    }
    this.modeName.Text = mode.name;
    // Last Chopper Out ends with the chopper: its clock is only a backstop, and read as a 20-minute wait.
    this.time.Visible = mode.objective !== 'extract';
    this.time.Text = clockText(ctx.timeLeft);
    this.time.TextColor3 = ctx.phase === 'live' && ctx.timeLeft < 30 ? C.bad : C.light;
    // The last minute, seen as well as heard (UX audit M21): the clock flashes gold and swells for 3 s.
    const lastMinute = mode.objective !== 'bomb' && ctx.phase === 'live' && ctx.timeLeft <= 60 && ctx.timeLeft > 57 && state.GetAttribute('overtime') !== true;
    if (lastMinute) this.time.TextColor3 = C.hay.Lerp(C.light, (math.sin(os.clock() * 14) + 1) / 2);
    // The last 10 seconds: the clock thumps once a second, in time with the tick (UI audit D6).
    if (ctx.phase === 'live' && ctx.timeLeft <= 10 && ctx.timeLeft > 0) {
      const into = ctx.timeLeft % 1;
      this.timeScale.Scale = 1 + math.max(0, into - 0.7) * 0.6;
    } else this.timeScale.Scale = lastMinute ? 1.25 : 1;
    const scores = ((state.GetAttribute('scores') as string | undefined) ?? '').split(',').map((s) => tonumber(s) ?? 0);
    const [a, b, la, lb] = this.race;
    const sideA = a.Parent!.FindFirstChild('SideA') as TextLabel;
    const sideB = a.Parent!.FindFirstChild('SideB') as TextLabel;
    sideA.Text = '';
    sideB.Text = '';
    const teamWar = mode.objective === 'survival' && mode.teams > 0;
    const showRace = mode.objective === 'bomb' || mode.objective === 'knockouts' || mode.objective === 'hill' || teamWar;
    for (const g of [a.Parent as Frame, la.holder, lb.holder]) g.Visible = showRace;
    this.eggs.Visible = mode.objective === 'flag';
    this.left.Visible = mode.objective === 'survival' && mode.teams === 0;
    this.place.Visible = false;
    const beacon = mode.objective === 'extract' && ctx.phase === 'live' ? state.GetAttribute('beaconHp') : undefined;
    this.beacon.Visible = typeIs(beacon, 'number');
    const own = mode.teams > 0 ? (scores[first] ?? 0) : ((player.GetAttribute('Score') as number | undefined) ?? 0);
    this.showGoal(ctx, own);
    // Which end of the race is your team (playtest #47).
    if (mode.teams > 0 && showRace && ctx.myTeam >= 0) sideA.Text = 'YOU';

    let obj = '';
    // Something to act on now: the line turns gold.
    let urgent = false;
    if (typeIs(beacon, 'number')) {
      const band = beaconBand(beacon);
      const hit = state.GetAttribute('beaconHit') === true;
      this.beaconFill.Size = UDim2.fromScale(math.clamp(beacon, 0, 1), 1);
      const colour = band === 0 ? C.good : band === 1 ? C.warn : C.bad;
      // Brightens while it's being hit, slowly enough not to strobe.
      this.beaconFill.BackgroundColor3 = hit && !calmUi() ? colour.Lerp(C.light, (math.sin(os.clock() * 5) + 1) * 0.2) : colour;
      obj = beacon <= 0 ? 'Radio beacon: gone dark' : `Radio beacon: ${math.ceil(beacon * 100)}%${hit ? ', under attack!' : ''}`;
      urgent = hit || band >= 2;
    } else if (mode.objective === 'bomb') {
      this.showRace(ctx, scores[first] ?? 0, scores[second] ?? 0, math.max(1, mode.scoreLimit), ours, theirs);
      const stage = eggStage();
      urgent = stage === 'planted';
      obj = urgent ? `EGG SET AT ${tostring(state.GetAttribute('badSite'))}!`
        : ctx.myTeam < 0 ? `Round ${num('badRound', 1)}  ·  First to ${mode.scoreLimit}`
        : `Round ${num('badRound', 1)}  ·  You ${attacking() ? 'attack' : 'defend'}  ·  First to ${mode.scoreLimit}`;
    } else if (mode.objective === 'knockouts' && mode.teams > 0) {
      const limit = math.max(1, mode.scoreLimit);
      this.showRace(ctx, scores[first] ?? 0, scores[second] ?? 0, limit, ours, theirs);
      // Your place on your team, without opening the scoreboard (UX audit M15).
      const mates = everyone().filter((p) => p.GetAttribute('Team') === ctx.myTeam);
      // Only once you have a knockout: at 0 the place was a meaningless tie that kept changing (playtest #46, #50, #84).
      const mine = (player.GetAttribute('Score') as number | undefined) ?? 0;
      obj = ctx.myTeam >= 0 && mates.size() > 1 && mine > 0 ? `First to ${mode.scoreLimit}  ·  You: ${ordinal(placeAmong(mates))} on your team` : `First to ${mode.scoreLimit}`;
    } else if (mode.objective === 'knockouts') {
      // Free-for-all: you on the left, the leader on the right.
      const me = (player.GetAttribute('Score') as number | undefined) ?? 0;
      let best = 0;
      for (const p of everyone()) if (p !== player) best = math.max(best, (p.GetAttribute('Score') as number | undefined) ?? 0);
      this.showRace(ctx, me, best, math.max(1, mode.scoreLimit), C.hay, C.creamDark);
      sideA.Text = 'YOU';
      sideB.Text = 'LEADER';
      const place = ordinal(placeAmong(everyone()));
      // Nobody leads at 0 to 0, and level isn't leading (playtest #16).
      obj = me === 0 && best === 0 ? `First to ${mode.scoreLimit}` : me === best ? `Tied for the lead · first to ${mode.scoreLimit}` : me > best ? `You lead · first to ${mode.scoreLimit}` : `You: ${place} · leader has ${best} · first to ${mode.scoreLimit}`;
    } else if (mode.objective === 'hill') {
      const limit = math.max(1, mode.scoreLimit);
      this.showRace(ctx, scores[first] ?? 0, scores[second] ?? 0, limit, ours, theirs);
      const h = num('hillHolder', -1);
      urgent = h !== -1;
      // Says what the numbers are: points for holding it, not knockouts (playtest #158).
      obj = h >= 0 ? (h === ctx.myTeam ? `Your team holds it: scoring! · first to ${limit}` : 'They hold the haystack!') : h === -2 ? 'Haystack contested!' : `Holding it alone scores · first to ${limit}`;
      // The last 10 seconds before it moves (launch phase 5, item 47); the marker for where it
      // goes shows at the same time (targets(), item 48).
      const moveIn = num('hillMoveIn', 99);
      // From 20 seconds out, so a team can get there first (UX audit G7).
      if (moveIn <= 20 && ctx.phase === 'live') {
        urgent = true;
        obj = `Haystack moves in ${clockText(math.max(1, math.ceil(moveIn)))}! Follow the grey marker`;
      }
      // Pulse the holder's side.
      const beat = (math.sin(os.clock() * 6) + 1) / 2;
      if (h === first) a.BackgroundColor3 = ours.Lerp(C.light, beat * 0.35);
      if (h === second) b.BackgroundColor3 = theirs.Lerp(C.light, beat * 0.35);
    } else if (mode.objective === 'flag') {
      for (const side of [0, 1]) {
        const i = side === 0 ? first : second;
        const color = side === 0 ? ours : theirs;
        const status = (state.GetAttribute(`egg${i}`) as string | undefined) ?? 'home';
        // Whose egg, not HOME and HOME (playtest #181).
        const whose = ctx.myTeam < 0 ? '' : side === 0 ? 'OURS ' : 'THEIRS ';
        this.eggText[side].Text = `${whose}${status.upper()}`;
        this.eggText[side].TextColor3 = color;
        const pips = this.pips[side];
        while (pips.size() < mode.scoreLimit) {
          const pip = make('Frame', { Size: UDim2.fromOffset(9, 9), BorderSizePixel: 0 }, this.pipRows[side]);
          corner(pip, 6);
          stroke(pip, color, 1.5);
          pips.push(pip);
        }
        const caps = scores[i] ?? 0;
        pips.forEach((pip, n) => {
          // Filled from the middle outwards on both sides.
          const got = side === 0 ? mode.scoreLimit - 1 - n < caps : n < caps;
          pip.Visible = n < mode.scoreLimit;
          pip.BackgroundColor3 = color;
          pip.BackgroundTransparency = got ? 0 : 1;
          (pip.FindFirstChildOfClass('UIStroke') as UIStroke).Color = color;
        });
        const ring = this.eggIcons[side].FindFirstChildOfClass('UIStroke');
        if (ring) ring.Color = color;
        const away = status !== 'home';
        this.eggIcons[side].BackgroundColor3 = away ? C.bad.Lerp(C.cream, (math.sin(os.clock() * 8) + 1) / 4) : C.cream;
      }
      this.scored(ctx, scores[first] ?? 0, scores[second] ?? 0, ours, theirs, (s) => this.pipRows[s]);
      const mine = (state.GetAttribute(`egg${ctx.myTeam}`) as string | undefined) ?? 'home';
      // What has happened; what to do about it is on the line below (showGoal). Who has it, by name (playtest #189).
      const thief = playerById(state.GetAttribute(`egg${ctx.myTeam}Carrier`))?.DisplayName;
      const runner = playerById(state.GetAttribute(`egg${1 - ctx.myTeam}Carrier`));
      obj = mine === 'dropped' ? 'Your egg is on the ground!'
        : mine !== 'home' ? (thief !== undefined ? `${thief} has your egg!` : 'Your egg is gone!')
        : runner === player ? 'You have their egg! You run faster with it'
        : runner !== undefined ? `${runner.DisplayName} has their egg!`
        : `First to ${mode.scoreLimit} captures`;
      urgent = mine !== 'home' || runner !== undefined;
    } else if (teamWar) {
      // Barnyard War: how many each team still has in, out of a full side.
      const left = ((state.GetAttribute('teamAlive') as string | undefined) ?? '').split(',').map((s) => tonumber(s) ?? 0);
      const side = math.max(1, mode.teamSize);
      this.showRace(ctx, left[first] ?? 0, left[second] ?? 0, side, ours, theirs, false);
      // The numbers are animals still in, not points (playtest #130).
      obj = ctx.myTeam >= 0 ? `${left[ctx.myTeam] ?? 0} of yours still in` : 'Last team standing wins';
      [obj, urgent] = twisterLine(ctx, obj);
    } else if (mode.objective === 'survival') {
      const alive = num('alive');
      const total = math.max(alive, num('players'));
      this.leftText.Text = `${alive} OF ${total} LEFT`;
      const p = player.GetAttribute('Place');
      if (typeIs(p, 'number') && !ctx.alive) {
        this.place.Visible = true;
        // A cow or pig isn't a hen (playtest #123).
        const noun = LAST_NOUN[tostring(player.Character?.GetAttribute('Animal') ?? '')] ?? 'one';
        this.place.Text = p === 1 ? `LAST ${noun.upper()} STANDING!` : `YOU PLACED #${p} OF ${total}`;
      }
      obj = 'Outlast the twister';
      [obj, urgent] = twisterLine(ctx, obj);
    }
    // Tied at time (item 51): the next point wins.
    if (ctx.phase === 'live' && state.GetAttribute('overtime') === true) {
      urgent = true;
      // Short, so "wins" isn't cut off on a phone. The big banner has said SUDDEN DEATH!
      obj = `TIED! Next ${mode.objective === 'flag' ? 'capture' : mode.objective === 'hill' ? 'point' : 'knockout'} wins`;
      this.time.TextColor3 = C.bad;
    }
    // The goal is in the middle of the screen with the countdown (hud.ts): not twice.
    if (ctx.phase === 'countdown') obj = '';
    this.objective.Text = obj;
    this.objective.TextColor3 = urgent && ctx.phase === 'live' ? C.hay : C.cream;
  }
}

/**
 * The twister in words (UX audit G11, G12): when it next closes, and outside it, how far to
 * safety against how long your health lasts at its damage. Also whether it's urgent.
 */
function twisterLine(ctx: HudContext, otherwise: string): [string, boolean] {
  if (ctx.phase !== 'live') return [otherwise, false];
  if (ctx.root) {
    const d = new Vector2(ctx.root.Position.X - num('zoneX'), ctx.root.Position.Z - num('zoneZ')).Magnitude - num('zoneR', 1e6);
    if (d > 0) {
      const dps = num('zoneDps', 0);
      const hp = ctx.hum?.Health ?? 0;
      const lasts = dps > 0 ? `  ·  health lasts ${math.max(1, math.floor(hp / dps))}s` : '';
      return [`OUTSIDE THE TWISTER! ${distanceText(d)} to safety${lasts}`, true];
    }
  }
  const at = state.GetAttribute('zoneAt');
  if (!typeIs(at, 'number')) return [otherwise, false];
  const left = math.max(0, math.ceil(at - Workspace.GetServerTimeNow()));
  // Short enough for the line: the goal most of the time, the twister's timing when it matters.
  if (state.GetAttribute('zoneClosing') === true) return [`Twister closing! ${clockText(left)}`, true];
  return [state.GetAttribute('zoneFinal') === true || left > 30 ? otherwise : `Twister closes in ${clockText(left)}`, false];
}

interface Mark {
  icon: Frame;
  dist: TextLabel;
  arrow: Frame;
  holder: Frame;
}

/** Things worth finding: where they are in the world and how they look. */
export interface Target {
  key: string;
  at: Vector3;
  glyph: 'haystack' | 'egg' | 'twister' | 'here' | 'crate';
  /** A letter in place of the picture: Bad Egg's sites. */
  letter?: string;
  color: Color3;
  /** Markers only (the compass shows teammates too). */
  marker: boolean;
  /** A word before the distance ("NEXT", "OURS", "SAFE"), so same-looking markers can be told apart. */
  label?: string;
  /** Smaller and fainter: a marker for later, not now (the next haystack). */
  dim?: boolean;
}

export function targets(ctx: HudContext): Target[] {
  const out: Target[] = [];
  // Where the coach is sending you (AAA audit 12.14).
  if (yardStatus.light) out.push({ key: 'coach', at: yardStatus.light.add(new Vector3(0, 7, 0)), glyph: 'here', color: C.hay, marker: true, label: 'HERE' });
  if (inYard()) return out;
  if (ctx.phase !== 'live' || !ctx.mode) return out;
  const hx = state.GetAttribute('hillX');
  if (typeIs(hx, 'number')) {
    const h = num('hillHolder', -1);
    out.push({ key: 'hill', at: new Vector3(hx, num('hillY', 50), num('hillZ')), glyph: 'haystack', color: h >= 0 ? matchColor(h, ctx.myTeam) : C.hay, marker: true });
    // Where it goes next, for its last 10 seconds here (launch phase 5, item 48).
    if (num('hillMoveIn', 99) <= 20)
      out.push({ key: 'hillNext', at: new Vector3(num('hillNextX'), num('hillY', 50), num('hillNextZ')), glyph: 'haystack', color: C.creamDark, marker: true, label: 'NEXT', dim: true });
  }
  if (ctx.mode.objective === 'bomb') {
    const stage = eggStage();
    const site = state.GetAttribute('badSite');
    for (const s of SITES)
      if (stage !== 'planted' || site !== s.id)
        out.push({ key: `site${s.id}`, at: new Vector3((s.x0 + s.x1) / 2, s.y + 9, (s.z0 + s.z1) / 2), glyph: 'here', letter: s.id, color: stage === 'planted' ? C.creamDark : s.id === 'A' ? C.hay : C.sky, marker: true, label: '', dim: stage === 'planted' });
    const egg = eggSpot();
    // Everyone knows where a set egg is; a dropped or worn one is for its own team to know.
    if (stage === 'planted' && egg) out.push({ key: 'badEgg', at: egg.add(new Vector3(0, 5, 0)), glyph: 'egg', color: C.bad, marker: true, label: `EGG ${typeIs(site, 'string') ? site : ''}` });
    else if (stage === 'live' && attacking()) {
      const has = wearer();
      const at = has ? (has !== player ? rootAt(has)?.add(new Vector3(0, 7, 0)) : undefined) : state.GetAttribute('badEgg') === 'dropped' ? egg?.add(new Vector3(0, 4, 0)) : undefined;
      if (at) out.push({ key: 'badEgg', at, glyph: 'egg', color: has ? C.good : C.warn, marker: true, label: 'EGG' });
    }
  }
  for (let i = 0; i < 2; i++) {
    const pos = state.GetAttribute(`egg${i}Pos`);
    // Ours or theirs, in friend-or-foe colours and words: two gold eggs looked the same (playtest #182, #198).
    const mate = i === ctx.myTeam;
    if (typeIs(pos, 'Vector3'))
      out.push({ key: `egg${i}`, at: pos.add(new Vector3(0, 6, 0)), glyph: 'egg', color: matchColor(i, ctx.myTeam), marker: true, label: ctx.myTeam >= 0 ? (mate ? 'OURS' : 'THEIRS') : undefined });
  }
  if (ctx.mode.objective === 'extract') {
    // Which way the next wave comes from. With every side coming, words say it better than four arrows.
    const from = sides();
    if (from.size() < 4 && sideShown())
      eyeSpots().forEach((s, i) => out.push({ key: `side${i}`, at: s[0].add(new Vector3(0, 18, 0)), glyph: 'here', color: C.warn, marker: true, label: (from[i] ?? '').upper() }));
    // An event's place: the section the Brutes are after, or the supplies.
    const night = nightNow();
    if (night?.at && night.kind === 'weak') out.push({ key: 'weak', at: night.at.add(new Vector3(0, 12, 0)), glyph: 'here', color: C.bad, marker: true, label: 'BRUTES' });
    if (night?.at && night.kind === 'drop') out.push({ key: 'drop', at: night.at.add(new Vector3(0, 9, 0)), glyph: 'crate', color: C.hay, marker: true, label: 'SUPPLIES' });
    const heard = honkerShown();
    if (heard) out.push({ key: 'honker', at: heard.add(new Vector3(0, 14, 0)), glyph: 'here', color: C.bad, marker: true, label: 'HONKER' });
    const boar = boarComing();
    if (boar) out.push({ key: 'boar', at: boar.add(new Vector3(0, 26, 0)), glyph: 'here', color: C.bad, marker: true, label: 'OLD BOAR' });
    // The pad once the chopper is down, for whoever isn't on it; the beacon while Rotters are at it.
    const at = state.GetAttribute('beaconAt');
    if (state.GetAttribute('hordePhase') === 'landed') {
      if (!onPad()) out.push({ key: 'pad', at: new Vector3(0, PAD_Y + 5, 0), glyph: 'here', color: C.hay, marker: true, label: 'CHOPPER' });
    } else if (typeIs(at, 'Vector3') && state.GetAttribute('beaconHit') === true) out.push({ key: 'beacon', at: at.add(new Vector3(0, 9, 0)), glyph: 'here', color: C.bad, marker: true, label: 'BEACON' });
  }
  if (ctx.mode.objective === 'survival')
    out.push({ key: 'zone', at: new Vector3(num('zoneX'), 0, num('zoneZ')), glyph: 'twister', color: C.sky, marker: false });
  // Where the next safe area is, once it's about to close or closing (UX audit G11).
  const zoneAt = state.GetAttribute('zoneAt');
  if (ctx.mode.objective === 'survival' && typeIs(zoneAt, 'number') && state.GetAttribute('zoneFinal') !== true && (state.GetAttribute('zoneClosing') === true || zoneAt - Workspace.GetServerTimeNow() < 20))
    out.push({ key: 'zoneNext', at: new Vector3(num('zoneNextX'), 40, num('zoneNextZ')), glyph: 'twister', color: C.sky, marker: true, label: 'SAFE' });
  return out;
}

/** A target's picture, or its letter in the same round badge: sites are told apart by more than colour. */
export function markIcon(t: Pick<Target, 'glyph' | 'letter' | 'color'>, size: number, parent: Instance): Frame {
  const f = glyphIcon(t.glyph, size, parent, t.color);
  if (t.letter === undefined) return f;
  for (const c of f.GetChildren()) if (c.IsA('GuiObject')) c.Destroy();
  title(f, { Name: 'Letter', Text: t.letter, Size: UDim2.fromScale(1, 1), TextColor3: C.light, ZIndex: f.ZIndex + 1 });
  return f;
}

export class Markers {
  private readonly marks = new Map<string, Mark>();

  constructor(private readonly canvas: Frame) {}

  private mark(t: Target): Mark {
    let m = this.marks.get(t.key);
    if (m) return m;
    const holder = make('Frame', { BackgroundTransparency: 1, AnchorPoint: new Vector2(0.5, 0.5), Size: UDim2.fromOffset(60, 64) }, this.canvas);
    const icon = markIcon(t, 38, holder);
    icon.AnchorPoint = new Vector2(0.5, 0);
    icon.Position = UDim2.fromScale(0.5, 0);
    // The distance on a dark pill, so it reads over snow and sky (UI audit D8).
    // The next haystack is smaller and says NEXT, so it can't pass for the live one (playtest #161).
    if (t.dim) make('UIScale', { Scale: 0.75 }, holder);
    // A word before the number says what it is (the twister's "191" had no label, playtest #109).
    const dist = title(holder, { AnchorPoint: new Vector2(0.5, 0), Position: new UDim2(0.5, 0, 0, 40), Size: UDim2.fromOffset(t.label !== undefined && t.label !== '' ? 116 : 62, 20), BackgroundColor3: C.pill, BackgroundTransparency: 0.2, TextScaled: false, TextSize: 15 });
    corner(dist, 10);
    const arrow = make('Frame', { AnchorPoint: new Vector2(0.5, 0.5), Position: new UDim2(0.5, 0, 0, 19), Size: UDim2.fromOffset(12, 12), Rotation: 45, BackgroundColor3: t.color, BorderSizePixel: 0, ZIndex: 0 }, holder);
    stroke(arrow, C.dark, 1.5);
    m = { icon, dist, arrow, holder };
    this.marks.set(t.key, m);
    return m;
  }

  step(ctx: HudContext): void {
    const list = targets(ctx).filter((t) => t.marker);
    const seen = new Set<string>();
    const size = this.canvas.AbsoluteSize.div((this.canvas.FindFirstChild('Fit') as UIScale | undefined)?.Scale ?? 1);
    for (const t of list) {
      seen.add(t.key);
      const m = this.mark(t);
      (m.icon.FindFirstChildOfClass('UIStroke') as UIStroke).Color = t.color;
      m.arrow.BackgroundColor3 = t.color;
      if (!ctx.cam) continue;
      const [p, inFront] = toCanvas(this.canvas, ctx.cam, t.at);
      const margin = 60;
      const centre = size.div(2);
      let at = p;
      const edge = !inFront || p.X < margin || p.X > size.X - margin || p.Y < margin + 90 || p.Y > size.Y - margin - 120;
      if (edge) {
        // Push it onto an ellipse just inside the screen, pointing the way to turn.
        let d = p.sub(centre);
        if (!inFront) d = d.mul(-1);
        if (d.Magnitude < 1) d = new Vector2(0, 1);
        const rx = centre.X - margin;
        const ry = centre.Y - margin - 60;
        const k = 1 / math.sqrt((d.X / rx) ** 2 + (d.Y / ry) ** 2);
        at = centre.add(d.mul(k));
        m.arrow.Visible = true;
        const angle = math.deg(math.atan2(d.Y, d.X));
        m.arrow.Position = UDim2.fromOffset(30 + (math.cos(math.rad(angle)) * 26), 19 + math.sin(math.rad(angle)) * 26);
      } else m.arrow.Visible = false;
      // Never on the score box and compass (playtest #53).
      if (math.abs(at.X - centre.X) < 260 && at.Y < TOP_Y + 160) at = new Vector2(at.X, TOP_Y + 160);
      m.holder.Position = UDim2.fromOffset(at.X, at.Y);
      m.holder.Visible = true;
      // (Watching a teammate: from where they are.)
      const from = ctx.alive && ctx.root ? ctx.root.Position : ctx.cam.CFrame.Position;
      const d = math.floor(t.at.sub(from).Magnitude);
      m.dist.Text = t.label !== undefined && t.label !== '' ? `${t.label} ${distanceText(d)}` : distanceText(d);
      // Close up, the marker fades so it doesn't sit on top of the thing itself.
      const fade = edge ? 0 : math.clamp((40 - d) / 25, 0, 0.8);
      m.icon.BackgroundTransparency = t.dim ? math.max(fade, 0.45) : fade;
      m.dist.TextTransparency = fade;
      m.dist.BackgroundTransparency = 0.2 + fade;
    }
    for (const [k, m] of this.marks)
      if (!seen.has(k)) {
        m.holder.Destroy();
        this.marks.delete(k);
      }
  }
}

/** The compass strip under the score sign. */
export class Compass {
  private readonly strip: Frame;
  private readonly ticks: TextLabel[] = [];
  private readonly dots = new Map<string, Frame>();
  private static readonly WIDTH = 380;
  /** Degrees of heading the strip shows from edge to edge. */
  private static readonly SPAN = 160;

  constructor(canvas: Frame) {
    this.strip = plate(canvas, { AnchorPoint: new Vector2(0.5, 0), Position: new UDim2(0.5, 0, 0, TOP_Y + 92), Size: UDim2.fromOffset(Compass.WIDTH, 26), BackgroundTransparency: 0.15, ClipsDescendants: true }, undefined);
    ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'].forEach((name, i) => {
      const l = title(this.strip, { AnchorPoint: new Vector2(0.5, 0.5), Size: UDim2.fromOffset(28, i % 2 === 0 ? 20 : isPhone() ? 18 : 14), TextColor3: i === 0 ? C.hay : C.cream, TextStrokeTransparency: 1, Text: name });
      l.SetAttribute('Heading', i * 45);
      this.ticks.push(l);
    });
    make('Frame', { AnchorPoint: new Vector2(0.5, 0), Position: UDim2.fromScale(0.5, 0), Size: new UDim2(0, 2, 0, 6), BackgroundColor3: C.hay, BorderSizePixel: 0 }, this.strip);
  }

  private place(g: GuiObject, heading: number, camHeading: number): void {
    let d = (heading - camHeading + 540) % 360 - 180;
    g.Visible = math.abs(d) < Compass.SPAN / 2;
    d = math.clamp(d, -Compass.SPAN / 2, Compass.SPAN / 2);
    g.Position = new UDim2(0.5, (d / Compass.SPAN) * Compass.WIDTH, 0.5, 0);
  }

  step(ctx: HudContext): void {
    this.strip.Visible = ctx.phase === 'live' && ctx.cam !== undefined && ctx.mode !== undefined;
    if (!ctx.cam || !this.strip.Visible) return;
    const look = ctx.cam.CFrame.LookVector;
    // Heading in degrees clockwise from north (-Z).
    const heading = (math.deg(math.atan2(look.X, -look.Z)) + 360) % 360;
    for (const t of this.ticks) this.place(t, t.GetAttribute('Heading') as number, heading);
    const here = ctx.root?.Position ?? ctx.cam.CFrame.Position;
    const seen = new Set<string>();
    const dot = (key: string, at: Vector3, color: Color3, size: number, fade = 0) => {
      seen.add(key);
      let f = this.dots.get(key);
      if (!f) {
        f = make('Frame', { AnchorPoint: new Vector2(0.5, 0.5), Size: UDim2.fromOffset(size, size), BorderSizePixel: 0, ZIndex: 3 }, this.strip);
        corner(f, size);
        stroke(f, C.dark, 1.5);
        this.dots.set(key, f);
      }
      f.BackgroundColor3 = color;
      f.BackgroundTransparency = fade;
      (f.FindFirstChildOfClass('UIStroke') as UIStroke).Transparency = fade;
      const d = at.sub(here);
      this.place(f, (math.deg(math.atan2(d.X, -d.Z)) + 360) % 360, heading);
    };
    // Objectives as their own pictures, bigger than the letters (UI audit D7).
    for (const t of targets(ctx)) {
      seen.add(t.key);
      let g = this.dots.get(t.key);
      if (!g) {
        g = markIcon(t, 22, this.strip);
        g.AnchorPoint = new Vector2(0.5, 0.5);
        g.ZIndex = 4;
        this.dots.set(t.key, g);
      }
      const ring = g.FindFirstChildOfClass('UIStroke');
      if (ring) ring.Color = t.color;
      const d = t.at.sub(here);
      this.place(g, (math.deg(math.atan2(d.X, -d.Z)) + 360) % 360, heading);
    }
    // Pings in their sender's colour, for as long as the marker stands (AAA audit 4.9).
    for (const p of livePings()) dot(p.key, p.at, p.color, 12, 1 - markFade(p.until - os.clock()));
    // Only the six nearest teammates: a big team piled a heap of dots round N (playtest #129, #144).
    if (ctx.mode && ctx.mode.teams > 0) {
      const mates: [number, Player, Vector3][] = [];
      for (const p of everyone()) {
        if (p === player || p.GetAttribute('Team') !== ctx.myTeam || isVanished(p.Character)) continue;
        const r = p.Character?.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
        if (r) mates.push([r.Position.sub(here).Magnitude, p, r.Position]);
      }
      mates.sort((a, b) => a[0] < b[0]);
      for (let i = 0; i < math.min(6, mates.size()); i++) dot(`p${mates[i][1].UserId}`, mates[i][2], sideColor(true).Lerp(C.light, 0.3), 7);
    }
    for (const [k, f] of this.dots)
      if (!seen.has(k)) {
        f.Destroy();
        this.dots.delete(k);
      }
  }
}
