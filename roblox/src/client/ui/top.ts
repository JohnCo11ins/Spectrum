import { Players, Workspace } from '@rbxts/services';
import { matchState } from 'shared/net';
import { clockText, toCanvas, type HudContext } from './context';
import { glyphIcon, modeIcon } from './icons';
import { REQUIRE_OWN_EGG } from 'shared/flag';
import { C, corner, make, matchColor, sideColor, stroke, teamColor, plate, title } from './style';
import { everyone, playerById } from 'shared/roster';
import { LAST_NOUN } from 'shared/results';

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
function raceBar(parent: Instance, y: number): [Frame, Frame, TextLabel, TextLabel] {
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
      Name: name, AnchorPoint: new Vector2(side, 0.5), Position: new UDim2(side, side === 0 ? 8 : -8, 0.5, 0), Size: UDim2.fromOffset(80, 16),
      TextXAlignment: side === 0 ? Enum.TextXAlignment.Left : Enum.TextXAlignment.Right, TextColor3: C.light, ZIndex: 3, Text: '',
    });
  make('Frame', { AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.5), Size: new UDim2(0, 3, 1, 6), BackgroundColor3: C.cream, BorderSizePixel: 0 }, back);
  const la = title(parent, { AnchorPoint: new Vector2(1, 0), Position: new UDim2(0.5, -158, 0, y - 8), Size: UDim2.fromOffset(60, 30), TextXAlignment: Enum.TextXAlignment.Right });
  const lb = title(parent, { Position: new UDim2(0.5, 158, 0, y - 8), Size: UDim2.fromOffset(60, 30), TextXAlignment: Enum.TextXAlignment.Left });
  return [a, b, la, lb];
}

export class ScoreBar {
  private readonly board: Frame;
  private readonly time: TextLabel;
  private readonly modeName: TextLabel;
  private readonly objective: TextLabel;
  private readonly icon: Frame;
  private iconMode?: string;
  private readonly race: [Frame, Frame, TextLabel, TextLabel];
  private readonly eggs: Frame;
  private readonly eggIcons: Frame[] = [];
  private readonly eggText: TextLabel[] = [];
  private readonly left: Frame;
  private readonly leftText: TextLabel;
  private readonly place: TextLabel;
  /** Golden Egg Heist: what to do with the egg you're carrying. */
  private readonly carryTip: TextLabel;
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
      const holder = make('Frame', { BackgroundTransparency: 1, AnchorPoint: new Vector2(i === 0 ? 1 : 0, 0), Position: new UDim2(0.5, i === 0 ? -20 : 20, 0, 0), Size: UDim2.fromOffset(160, 30) }, this.eggs);
      const ic = glyphIcon('egg', 28, holder, teamColor(i));
      ic.AnchorPoint = new Vector2(i === 0 ? 1 : 0, 0);
      ic.Position = UDim2.fromScale(i === 0 ? 1 : 0, 0);
      this.eggIcons.push(ic);
      this.eggText.push(title(holder, { Position: UDim2.fromOffset(i === 0 ? 0 : 34, 4), Size: UDim2.fromOffset(124, 22), TextXAlignment: i === 0 ? Enum.TextXAlignment.Right : Enum.TextXAlignment.Left }));
    }
    this.left = make('Frame', { BackgroundTransparency: 1, Size: new UDim2(1, 0, 0, 30), Position: UDim2.fromOffset(0, 52), Visible: false }, this.board);
    const crack = glyphIcon('crackedEgg', 28, this.left, C.dark);
    crack.AnchorPoint = new Vector2(1, 0);
    crack.Position = new UDim2(0.5, -6, 0, 0);
    this.leftText = title(this.left, { Position: new UDim2(0.5, 4, 0, 3), Size: UDim2.fromOffset(180, 24), TextXAlignment: Enum.TextXAlignment.Left });
    // Just under the compass, in the top strip's own column (UI audit D9).
    this.carryTip = title(top, { AnchorPoint: new Vector2(0.5, 0), Position: new UDim2(0.5, 0, 0, TOP_Y + 126), Size: UDim2.fromOffset(620, 30), TextColor3: C.hay, Visible: false });
    // On a dark pill, so it reads against bright barn walls and sky.
    this.carryTip.BackgroundColor3 = C.dark;
    this.carryTip.BackgroundTransparency = 0.25;
    corner(this.carryTip, 10);
    // On its own dark pill and above the markers, which were drawn over the number (playtest #114).
    this.place = title(canvas, { AnchorPoint: new Vector2(0.5, 0), Position: new UDim2(0.5, 0, 0, 200), Size: UDim2.fromOffset(520, 60), TextColor3: C.hay, Visible: false, BackgroundColor3: C.dark, BackgroundTransparency: 0.2, ZIndex: 30 });
    corner(this.place, 14);
    make('UIPadding', { PaddingTop: new UDim(0, 8), PaddingBottom: new UDim(0, 8) }, this.place);
  }

  step(ctx: HudContext): void {
    const mode = ctx.mode;
    this.board.Visible = mode !== undefined;
    if (!mode) return;
    if (this.iconMode !== mode.id) {
      this.iconMode = mode.id;
      this.icon.ClearAllChildren();
      modeIcon(mode.id, 42, this.icon, C.cream);
    }
    this.modeName.Text = mode.name;
    this.time.Text = clockText(ctx.timeLeft);
    this.time.TextColor3 = ctx.phase === 'live' && ctx.timeLeft < 30 ? C.bad : C.light;
    // The last minute, seen as well as heard (UX audit M21): the clock flashes gold and swells for 3 s.
    const lastMinute = ctx.phase === 'live' && ctx.timeLeft <= 60 && ctx.timeLeft > 57 && state.GetAttribute('overtime') !== true;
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
    const showRace = mode.objective === 'knockouts' || mode.objective === 'hill' || teamWar;
    for (const g of [a.Parent as Frame, la, lb]) g.Visible = showRace;
    this.eggs.Visible = mode.objective === 'flag';
    this.left.Visible = mode.objective === 'survival' && mode.teams === 0;
    this.place.Visible = false;
    if (mode.objective !== 'flag') this.carryTip.Visible = false;
    // Which end of the race is your team (playtest #47).
    if (mode.teams > 0 && showRace && ctx.myTeam >= 0) (ctx.myTeam === 0 ? sideA : sideB).Text = 'YOU';

    let obj = '';
    // Something to act on now: the line turns gold.
    let urgent = false;
    if (mode.objective === 'knockouts' && mode.teams > 0) {
      const limit = math.max(1, mode.scoreLimit);
      a.Size = UDim2.fromScale(math.clamp(scores[0] / limit, 0, 1) * 0.5, 1);
      b.Size = UDim2.fromScale(math.clamp(scores[1] / limit, 0, 1) * 0.5, 1);
      a.BackgroundColor3 = matchColor(0, ctx.myTeam);
      b.BackgroundColor3 = matchColor(1, ctx.myTeam);
      la.Text = `${scores[0]}`;
      lb.Text = `${scores[1]}`;
      la.TextColor3 = matchColor(0, ctx.myTeam);
      lb.TextColor3 = matchColor(1, ctx.myTeam);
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
      const limit = math.max(1, mode.scoreLimit);
      a.Size = UDim2.fromScale(math.clamp(me / limit, 0, 1) * 0.5, 1);
      b.Size = UDim2.fromScale(math.clamp(best / limit, 0, 1) * 0.5, 1);
      a.BackgroundColor3 = C.hay;
      b.BackgroundColor3 = C.creamDark;
      la.Text = `${me}`;
      lb.Text = `${best}`;
      la.TextColor3 = C.hay;
      lb.TextColor3 = C.cream;
      sideA.Text = 'YOU';
      sideB.Text = 'LEADER';
      const place = ordinal(placeAmong(everyone()));
      // Nobody leads at 0 to 0, and level isn't leading (playtest #16).
      obj = me === 0 && best === 0 ? `First to ${mode.scoreLimit}` : me === best ? `Tied for the lead · first to ${mode.scoreLimit}` : me > best ? `You lead · first to ${mode.scoreLimit}` : `You: ${place} · leader has ${best} · first to ${mode.scoreLimit}`;
    } else if (mode.objective === 'hill') {
      const limit = math.max(1, mode.scoreLimit);
      a.Size = UDim2.fromScale(math.clamp(scores[0] / limit, 0, 1) * 0.5, 1);
      b.Size = UDim2.fromScale(math.clamp(scores[1] / limit, 0, 1) * 0.5, 1);
      a.BackgroundColor3 = matchColor(0, ctx.myTeam);
      b.BackgroundColor3 = matchColor(1, ctx.myTeam);
      la.Text = `${scores[0]}`;
      lb.Text = `${scores[1]}`;
      la.TextColor3 = matchColor(0, ctx.myTeam);
      lb.TextColor3 = matchColor(1, ctx.myTeam);
      const h = num('hillHolder', -1);
      urgent = h !== -1;
      // Says what the numbers are: points for holding it, not knockouts (playtest #158).
      obj = h >= 0 ? (h === ctx.myTeam ? `Your team holds it: scoring! · first to ${limit}` : 'They hold the haystack!') : h === -2 ? 'Haystack contested!' : `Hold the haystack to score · first to ${limit}`;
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
      if (h === 0) a.BackgroundColor3 = matchColor(0, ctx.myTeam).Lerp(C.light, beat * 0.35);
      if (h === 1) b.BackgroundColor3 = matchColor(1, ctx.myTeam).Lerp(C.light, beat * 0.35);
    } else if (mode.objective === 'flag') {
      for (let i = 0; i < 2; i++) {
        const status = (state.GetAttribute(`egg${i}`) as string | undefined) ?? 'home';
        const caps = scores[i] ?? 0;
        const pipsText = string.rep('●', caps) + string.rep('○', math.max(0, mode.scoreLimit - caps));
        // Whose egg, not HOME and HOME (playtest #181).
        const whose = ctx.myTeam < 0 ? '' : i === ctx.myTeam ? 'OURS ' : 'THEIRS ';
        this.eggText[i].Text = i === 0 ? `${whose}${status.upper()}  ${pipsText}` : `${pipsText}  ${whose}${status.upper()}`;
        this.eggText[i].TextColor3 = matchColor(i, ctx.myTeam);
        const ring = this.eggIcons[i].FindFirstChildOfClass('UIStroke');
        if (ring) ring.Color = matchColor(i, ctx.myTeam);
        const away = status !== 'home';
        this.eggIcons[i].BackgroundColor3 = away ? C.bad.Lerp(C.cream, (math.sin(os.clock() * 8) + 1) / 4) : C.cream;
      }
      const mine = (state.GetAttribute(`egg${ctx.myTeam}`) as string | undefined) ?? 'home';
      // Dropped in the field: touching it sends it home, which nobody knew (UX audit G9).
      // Who has it, by name (playtest #189).
      const thief = playerById(state.GetAttribute(`egg${ctx.myTeam}Carrier`))?.DisplayName;
      const runner = playerById(state.GetAttribute(`egg${1 - ctx.myTeam}Carrier`));
      obj = mine === 'dropped' ? 'Your egg is on the ground! Touch it to send it home'
        : mine !== 'home' ? (thief !== undefined ? `${thief} has your egg! Get it back!` : 'Your egg is gone! Get it back!')
        : runner !== undefined && runner !== player ? `${runner.DisplayName} has their egg! Cover them home`
        : 'Steal their egg and bring it home';
      urgent = mine !== 'home' || (runner !== undefined && runner !== player);
      // Carrying their egg: say plainly what scores it, and (if REQUIRE_OWN_EGG is on) that your
      // own egg must be home too, which was easy to miss when it had been taken as well.
      const enemy = 1 - ctx.myTeam;
      const carrying = ctx.myTeam >= 0 && state.GetAttribute(`egg${enemy}Carrier`) === player.UserId && ctx.phase === 'live';
      this.carryTip.Visible = carrying;
      if (carrying) {
        const away = REQUIRE_OWN_EGG && mine !== 'home';
        this.carryTip.Text = away
          ? 'They have your egg! It must be home before you can score'
          : 'You have their egg! Take it to the stage in your barn. You run faster with it';
        this.carryTip.TextColor3 = away ? C.bad.Lerp(C.cream, 0.35 + (math.sin(os.clock() * 6) + 1) / 6) : C.hay;
      }
    } else if (teamWar) {
      // Barnyard War: how many each team still has in, out of a full side.
      const left = ((state.GetAttribute('teamAlive') as string | undefined) ?? '').split(',').map((s) => tonumber(s) ?? 0);
      const side = math.max(1, mode.teamSize);
      a.Size = UDim2.fromScale(math.clamp((left[0] ?? 0) / side, 0, 1) * 0.5, 1);
      b.Size = UDim2.fromScale(math.clamp((left[1] ?? 0) / side, 0, 1) * 0.5, 1);
      a.BackgroundColor3 = matchColor(0, ctx.myTeam);
      b.BackgroundColor3 = matchColor(1, ctx.myTeam);
      la.Text = `${left[0] ?? 0}`;
      lb.Text = `${left[1] ?? 0}`;
      la.TextColor3 = matchColor(0, ctx.myTeam);
      lb.TextColor3 = matchColor(1, ctx.myTeam);
      // The numbers are animals still in, not points (playtest #130).
      obj = ctx.myTeam >= 0 ? `Last team standing wins · ${left[ctx.myTeam] ?? 0} of yours still in` : 'Last team standing wins';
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
      obj = `SUDDEN DEATH! The next ${mode.objective === 'flag' ? 'capture' : mode.objective === 'hill' ? 'point' : 'knockout'} wins`;
      this.time.TextColor3 = C.bad;
    }
    if (ctx.phase === 'countdown') obj = mode.tagline;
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
      return [`OUTSIDE THE TWISTER! ${math.floor(d)} studs to safety${lasts}`, true];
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
interface Target {
  key: string;
  at: Vector3;
  glyph: 'haystack' | 'egg' | 'twister';
  color: Color3;
  /** Markers only (the compass shows teammates too). */
  marker: boolean;
  /** A word before the distance ("NEXT", "OURS", "SAFE"), so same-looking markers can be told apart. */
  label?: string;
  /** Smaller and fainter: a marker for later, not now (the next haystack). */
  dim?: boolean;
}

function targets(ctx: HudContext): Target[] {
  const out: Target[] = [];
  if (ctx.phase !== 'live' || !ctx.mode) return out;
  const hx = state.GetAttribute('hillX');
  if (typeIs(hx, 'number')) {
    const h = num('hillHolder', -1);
    out.push({ key: 'hill', at: new Vector3(hx, num('hillY', 50), num('hillZ')), glyph: 'haystack', color: h >= 0 ? matchColor(h, ctx.myTeam) : C.hay, marker: true });
    // Where it goes next, for its last 10 seconds here (launch phase 5, item 48).
    if (num('hillMoveIn', 99) <= 20)
      out.push({ key: 'hillNext', at: new Vector3(num('hillNextX'), num('hillY', 50), num('hillNextZ')), glyph: 'haystack', color: C.creamDark, marker: true, label: 'NEXT', dim: true });
  }
  for (let i = 0; i < 2; i++) {
    const pos = state.GetAttribute(`egg${i}Pos`);
    // Ours or theirs, in friend-or-foe colours and words: two gold eggs looked the same (playtest #182, #198).
    const mate = i === ctx.myTeam;
    if (typeIs(pos, 'Vector3'))
      out.push({ key: `egg${i}`, at: pos.add(new Vector3(0, 6, 0)), glyph: 'egg', color: matchColor(i, ctx.myTeam), marker: true, label: ctx.myTeam >= 0 ? (mate ? 'OURS' : 'THEIRS') : undefined });
  }
  if (ctx.mode.objective === 'survival')
    out.push({ key: 'zone', at: new Vector3(num('zoneX'), 0, num('zoneZ')), glyph: 'twister', color: C.sky, marker: false });
  // Where the next safe area is, once it's about to close or closing (UX audit G11).
  const zoneAt = state.GetAttribute('zoneAt');
  if (ctx.mode.objective === 'survival' && typeIs(zoneAt, 'number') && state.GetAttribute('zoneFinal') !== true && (state.GetAttribute('zoneClosing') === true || zoneAt - Workspace.GetServerTimeNow() < 20))
    out.push({ key: 'zoneNext', at: new Vector3(num('zoneNextX'), 40, num('zoneNextZ')), glyph: 'twister', color: C.sky, marker: true, label: 'SAFE' });
  return out;
}

export class Markers {
  private readonly marks = new Map<string, Mark>();

  constructor(private readonly canvas: Frame) {}

  private mark(t: Target): Mark {
    let m = this.marks.get(t.key);
    if (m) return m;
    const holder = make('Frame', { BackgroundTransparency: 1, AnchorPoint: new Vector2(0.5, 0.5), Size: UDim2.fromOffset(60, 64) }, this.canvas);
    const icon = glyphIcon(t.glyph, 38, holder, t.color);
    icon.AnchorPoint = new Vector2(0.5, 0);
    icon.Position = UDim2.fromScale(0.5, 0);
    // The distance on a dark pill, so it reads over snow and sky (UI audit D8).
    // The next haystack is smaller and says NEXT, so it can't pass for the live one (playtest #161).
    if (t.dim) make('UIScale', { Scale: 0.75 }, holder);
    // A word before the number says what it is (the twister's "191" had no label, playtest #109).
    const dist = title(holder, { AnchorPoint: new Vector2(0.5, 0), Position: new UDim2(0.5, 0, 0, 40), Size: UDim2.fromOffset(t.label !== undefined ? 96 : 52, 20), BackgroundColor3: C.pill, BackgroundTransparency: 0.2, TextScaled: false, TextSize: 15 });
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
      const margin = 48;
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
      const d = ctx.root ? math.floor(t.at.sub(ctx.root.Position).Magnitude) : 0;
      m.dist.Text = t.label !== undefined ? `${t.label} ${d}` : `${d}`;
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
      const l = title(this.strip, { AnchorPoint: new Vector2(0.5, 0.5), Size: UDim2.fromOffset(28, i % 2 === 0 ? 20 : 14), TextColor3: i === 0 ? C.hay : C.cream, TextStrokeTransparency: 1, Text: name });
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
    const dot = (key: string, at: Vector3, color: Color3, size: number) => {
      seen.add(key);
      let f = this.dots.get(key);
      if (!f) {
        f = make('Frame', { AnchorPoint: new Vector2(0.5, 0.5), Size: UDim2.fromOffset(size, size), BorderSizePixel: 0, ZIndex: 3 }, this.strip);
        corner(f, size);
        stroke(f, C.dark, 1.5);
        this.dots.set(key, f);
      }
      f.BackgroundColor3 = color;
      const d = at.sub(here);
      this.place(f, (math.deg(math.atan2(d.X, -d.Z)) + 360) % 360, heading);
    };
    // Objectives as their own pictures, bigger than the letters (UI audit D7).
    for (const t of targets(ctx)) {
      seen.add(t.key);
      let g = this.dots.get(t.key);
      if (!g) {
        g = glyphIcon(t.glyph, 22, this.strip, t.color);
        g.AnchorPoint = new Vector2(0.5, 0.5);
        g.ZIndex = 4;
        this.dots.set(t.key, g);
      }
      const ring = g.FindFirstChildOfClass('UIStroke');
      if (ring) ring.Color = t.color;
      const d = t.at.sub(here);
      this.place(g, (math.deg(math.atan2(d.X, -d.Z)) + 360) % 360, heading);
    }
    // Only the six nearest teammates: a big team piled a heap of dots round N (playtest #129, #144).
    if (ctx.mode && ctx.mode.teams > 0) {
      const mates: [number, Player, Vector3][] = [];
      for (const p of everyone()) {
        if (p === player || p.GetAttribute('Team') !== ctx.myTeam) continue;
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
