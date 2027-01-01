import { SackPromise } from './ui/sackpromise';
import { inYard, yardStatus } from './yardStatus';
import { scopeStatus } from './scopeState';
import { Players, RunService, StarterGui, UserInputService, Workspace } from '@rbxts/services';
import type { AnimalId } from 'shared/animals';
import { matchState } from 'shared/net';
import { actionDown, cursorStatus, inputGate, keyLabel, onAction, usingPad } from './binds';
import { cinemaStatus } from './showstatus';
import { handBack } from './cinema';
import { Fade } from './ui/fade';
import { heroOf } from './showstage';
import { spectateStatus } from './killcam';
import { CombatFeedback } from './feedback';
import { playerSettings, settingsStatus } from './settings';
import { lockerStatus } from './ui/locker';
import { backIsForPopup, boardStatus, cornerButtons, padPopup, wheelStatus } from './ui/menus';
import { FullMap, RoundMap } from './ui/farmmap';
import { Sides } from './ui/sides';
import { EndScreen, Scoreboard } from './ui/boards';
import { readContext } from './ui/context';
import { lobbyStatus, startLobby } from './ui/lobby';
import { News } from './ui/news';
import { startSaveNote } from './ui/savenote';
import { Coach } from './ui/coach';
import { Picker } from './ui/picker';
import { C, calmUi, guiOf, make, screen, title, LAYER } from './ui/style';
import { Compass, Markers, ScoreBar } from './ui/top';
import { startTouch } from './ui/touch';
import { startPadNav } from './ui/padnav';
import { startOverlapCheck } from './ui/overlapcheck';
import { Vitals } from './ui/vitals';
import { FadeLayer } from './ui/fadelayer';
import { pointerStatus } from './ui/pointer';
import { weaponStatus } from './weapons';
import { moveStatus } from './controller';
import { onFootNow } from './foot';
import { onboard } from './onboarding';

/**
 * The HUD and menus (plan phase 9), built from the pieces in client/ui on the style in
 * ui/style.ts. This file runs them each frame and decides which screen is up:
 * lobby menu → (hero picker) → game HUD, with the scoreboard on Tab, settings on P, and the
 * end-of-round podium when a round ends.
 *
 * H (or the hero button) opens the hero picker, which also opens itself before the match
 * starts; in the barn start (Golden Egg Heist) it opens as the countdown begins, can be closed
 * to walk about the barn, and closes itself when the doors open.
 */
const player = Players.LocalPlayer;
const state = matchState();

export function startHud(): void {
  // Our own scoreboard replaces Roblox's player list.
  pcall(() => StarterGui.SetCoreGuiEnabled(Enum.CoreGuiType.PlayerList, false));

  const canvas = screen('CluckstormHud', LAYER.hud);
  const gui = guiOf(canvas);
  const feedback = new CombatFeedback(gui);

  // The panels a player can make see-through (AAA audit 10.13). Markers, banners and warnings stay out of them.
  const lowFade = new FadeLayer(canvas);
  const vitals = new Vitals(lowFade.home);
  // The score box and compass sit higher, in the top strip beside Roblox's own buttons (only kept
  // clear of notches), so they cover less of the fight below.
  const top = screen('CluckstormHudTop', LAYER.hudTop, false, 0, Enum.ScreenInsets.DeviceSafeInsets);
  const topGui = guiOf(top);
  const topFade = new FadeLayer(top);
  const scoreBar = new ScoreBar(canvas, topFade.home);
  const compass = new Compass(topFade.home);
  const markers = new Markers(canvas);
  const sides = new Sides(topFade.home);
  const roundMap = new RoundMap(lowFade.home);
  const fullMap = new FullMap();
  // How far the HUD's groups have slid off for a menu: 0 in place, 1 gone (AAA audit 4.14).
  let away = 1;
  const topRest = top.Position;
  const news = new News(canvas);
  const coach = new Coach(canvas);
  const promise = new SackPromise(canvas);
  weaponStatus.onFire = (id) => {
    feedback.fired(id);
  };
  const scoreboard = new Scoreboard();
  const endScreen = new EndScreen();
  const picker = new Picker();
  const fade = new Fade(handBack);
  startTouch();
  startPadNav();
  startOverlapCheck();
  startLobby();
  startSaveNote();

  const big = title(canvas, { AnchorPoint: new Vector2(0.5, 0.5), Position: new UDim2(0.5, 0, 0.36, 0), Size: UDim2.fromOffset(700, 50), Text: '' });
  // Under the big line: the mode's rules on the countdown (UX audit G4), and the goal for someone
  // who joins a match already under way (G5).
  const rules = title(canvas, { AnchorPoint: new Vector2(0.5, 0), Position: new UDim2(0.5, 0, 0.36, 30), Size: UDim2.fromOffset(760, 28), Text: '', TextColor3: C.cream, TextScaled: false, TextSize: 22 });
  // Past the tree line, well below the crosshair (UX audit M18).
  const edge = title(canvas, { AnchorPoint: new Vector2(0.5, 0), Position: UDim2.fromScale(0.5, 0.66), Size: UDim2.fromOffset(760, 28), Text: 'Edge of the farm! Turn back before the ground runs out', TextColor3: C.warn, TextScaled: false, TextSize: 22, Visible: false });
  const bigScale = new Instance('UIScale', big);
  // A big GO! as the match starts (M20).
  let goUntil = 0;
  let goalUntil = 0;
  // Saw this match's countdown (and its rules); someone who didn't joined late.
  let sawStart = false;
  let goalShown = false;
  let badRound: unknown;
  let wasAlive = false;
  const hint = title(canvas, { AnchorPoint: new Vector2(0.5, 1), Position: new UDim2(0.5, 0, 1, -150), Size: UDim2.fromOffset(720, 24), Visible: false, TextColor3: C.cream });

  // The loading veil (playtest #13, #39): while the farm is built and the ground streams in
  // round you, a dark wash under the HUD covers the grey void, with "Building the farm..." on it.
  const veilGui = make('ScreenGui', { Name: 'CluckstormVeil', ResetOnSpawn: false, IgnoreGuiInset: true, ScreenInsets: Enum.ScreenInsets.None, DisplayOrder: LAYER.hud - 1 }, gui.Parent);
  const veil = make('Frame', { BackgroundColor3: C.dark, BorderSizePixel: 0, Size: UDim2.fromScale(1, 1), BackgroundTransparency: 1 }, veilGui);
  const groundRay = new RaycastParams();
  groundRay.FilterType = Enum.RaycastFilterType.Include;
  groundRay.FilterDescendantsInstances = [Workspace.Terrain];
  let builtAt = 0;
  let wasBuilding = false;
  /** The ground under you has streamed in (or it has been long enough to stop waiting). */
  const grounded = (root: BasePart | undefined): boolean => {
    if (os.clock() - builtAt > 4) return true;
    if (!root) return false;
    // The city is blocks, not ground.
    if (onFootNow()) return Workspace.FindFirstChild('Farm')?.FindFirstChild('Streets')?.IsA('Folder') === true;
    return Workspace.Raycast(root.Position.add(new Vector3(0, 4, 0)), new Vector3(0, -300, 0), groundRay) !== undefined;
  };

  /** The farm in front of you has streamed in too, for coming up out of the dark high over it. */
  const aheadThere = (root: BasePart | undefined): boolean => {
    const look = Workspace.CurrentCamera?.CFrame.LookVector;
    const flat = look && new Vector3(look.X, 0, look.Z);
    if (!root || !flat || flat.Magnitude < 0.1 || onFootNow()) return true;
    const half = (state.GetAttribute('farmHalf') as number | undefined) ?? 400;
    const turn = CFrame.lookAt(Vector3.zero, flat);
    for (const way of [-0.6, 0, 0.6]) {
      const to = root.Position.add(turn.mul(CFrame.Angles(0, way, 0)).LookVector.mul(350));
      if (math.max(math.abs(to.X), math.abs(to.Z)) < half && !Workspace.Raycast(new Vector3(to.X, 500, to.Z), new Vector3(0, -900, 0), groundRay)) return false;
    }
    return true;
  };

  let pickerOpen = false;
  let lastPhase: unknown;
  // Mid-fight the full-screen picker would blind you (UX audit M1): it waits until you're knocked
  // out or between matches, and says so.
  let heroNoteUntil = 0;
  onAction('hero', () => {
    const alive = (player.Character?.FindFirstChildOfClass('Humanoid')?.Health ?? 0) > 0;
    if (!pickerOpen && state.GetAttribute('phase') === 'live' && alive && !lobbyStatus.open && state.GetAttribute('badStage') !== 'ready') {
      heroNoteUntil = os.clock() + 3;
      return;
    }
    pickerOpen = !pickerOpen;
  });
  news.onLoadout = () => (pickerOpen = true);
  // The card between lives, once the replay is over: there A skips.
  padPopup(news.respawn, LAYER.hud, undefined, () => news.waiting && !spectateStatus.film);
  let pickerShown = false;
  // Escape or B backs out of the hero and loadout picker (launch phase 4, item 155). Before a
  // match it keeps the hero you have, as if you'd pressed play.
  UserInputService.InputBegan.Connect((input) => {
    if (input.KeyCode !== Enum.KeyCode.Escape && input.KeyCode !== Enum.KeyCode.ButtonB) return;
    if (!pickerShown || settingsStatus.open || lockerStatus.open || backIsForPopup(input, lobbyStatus.open ? LAYER.lobby : LAYER.picker)) return;
    if (picker.practising()) return picker.leavePractice();
    if (lobbyStatus.open) lobbyStatus.loadout = false;
    else {
      pickerOpen = false;
      lobbyStatus.chose = true;
    }
  });

  RunService.RenderStepped.Connect((dt) => {
    const ctx = readContext(dt);
    const phase = ctx.phase;

    // Which screen: the lobby first, then the picker when it's wanted.
    const barnStart = ctx.mode?.id === 'capture_the_flag';
    if (barnStart && phase !== lastPhase) {
      // Only for someone who hasn't chosen a hero yet (UX audit G10).
      if (phase === 'countdown' && !lobbyStatus.chose) pickerOpen = true;
      if (phase === 'live') pickerOpen = false;
    }
    if (phase !== lastPhase && phase === 'live' && lastPhase === 'countdown') goUntil = os.clock() + 1.8;
    if (phase === 'countdown') sawStart = true;
    if (phase === 'ended' || phase === 'waiting') {
      sawStart = false;
      goalShown = false;
    }
    lastPhase = phase;
    // Spawned into a match already under way (and not someone new, who gets the coach): its goal.
    if (ctx.alive && !wasAlive && phase === 'live' && !inYard() && !sawStart && !goalShown && onboard.matches >= 1) {
      goalShown = true;
      goalUntil = os.clock() + 5;
    }
    // Back in after a knockout: a quick dip through dark, so the camera doesn't just snap from
    // the knockout to the new spawn (playtest #23).
    if (ctx.alive && !wasAlive && phase === 'live' && sawStart) veil.BackgroundTransparency = 0.2;
    wasAlive = ctx.alive;
    // The same soft dip as a new round of Bad Egg puts everyone in place: no camera move.
    const round = state.GetAttribute('badRound');
    if (round !== badRound) {
      if (typeIs(round, 'number') && round > 1) veil.BackgroundTransparency = 0.05;
      badRound = round;
    }
    // A hero chosen once is kept from round to round (UX audit E5): the picker only opens by
    // itself for someone who hasn't chosen yet.
    const forced = !barnStart && !lobbyStatus.chose && (phase === 'waiting' || phase === 'countdown');
    const wantPicker = lobbyStatus.open ? lobbyStatus.loadout : phase !== 'ended' && (pickerOpen || forced);
    const stillOpen = picker.step(wantPicker, player.Character?.GetAttribute('Animal') as AnimalId | undefined, ctx.myTeam, ctx.alive && phase === 'live' && state.GetAttribute('badStage') !== 'ready', lobbyStatus.open);
    if (wantPicker && !stillOpen) {
      pickerOpen = false;
      lobbyStatus.loadout = false;
    }
    const pickerUp = wantPicker && stillOpen;
    pickerShown = pickerUp;

    const ending = endScreen.step(ctx);
    const yard = inYard();
    const building = !yard && typeIs(state.GetAttribute('building'), 'string');
    if (wasBuilding && !building) builtAt = os.clock();
    wasBuilding = building;
    const loading = yard ? !yardStatus.on : building || (os.clock() - builtAt < 4 && !grounded(ctx.root));
    // The match HUD only once there is a match to show and an animal of your own in it.
    const ready = !loading && ctx.mode !== undefined && ctx.character?.GetAttribute('Animal') !== undefined;
    // Photo mode (ui/photo.ts) sets the input gate and wants a clear screen.
    const clear = !pickerUp && !lobbyStatus.open && !cinemaStatus.titleCard && !ending && !inputGate.blocked;
    // The lobby and the title card change the whole scene, so the HUD is simply gone; for the rest it slides.
    if (calmUi() || lobbyStatus.open || cinemaStatus.titleCard) away = clear ? 0 : 1;
    else away = math.clamp(away + (clear ? -dt : dt) / 0.15, 0, 1);
    gui.Enabled = away < 1;
    const eased = away * away;
    vitals.slide(eased);
    top.Position = topRest.add(UDim2.fromOffset(0, -eased * 190));
    topGui.Enabled = gui.Enabled && ready && !yard;
    const veilOn = loading && gui.Enabled;
    veil.BackgroundTransparency = math.clamp(veil.BackgroundTransparency + (veilOn ? -dt * 4 : dt * 2), 0.05, 1);
    // One dark fade from the lobby, or from the last match, into your own spot on the new farm.
    fade.step(ctx, building, lobbyStatus.open, dt, () => grounded(ctx.root), () => aheadThere(ctx.root));
    // Out, and watching someone: their health, weapon and ammo in place of yours (8.12).
    const seen = !ctx.alive ? spectateStatus.watching : undefined;
    const body = seen?.Character;
    const hum = body?.FindFirstChildOfClass('Humanoid');
    const watched = seen && body && hum && hum.Health > 0 ? { ...ctx, character: body, hum, root: body.FindFirstChild('HumanoidRootPart') as BasePart | undefined, animal: heroOf(seen), alive: true } : undefined;
    vitals.show(!loading && ctx.mode !== undefined && (watched !== undefined || (ready && ctx.alive)));
    const solid = playerSettings().hudOpacity;
    // Nearly out, out of ammo or overheated: that corner comes back in full. So does the clock at the end.
    const share = ctx.hum ? ctx.hum.Health / math.max(1, ctx.hum.MaxHealth) : 1;
    const urgent = share < 0.35 || moveStatus.overheated || weaponStatus.ammo.get(weaponStatus.current) === 0;
    lowFade.step(urgent ? 1 : solid, dt);
    topFade.step(phase === 'live' && ctx.timeLeft <= 10 ? 1 : solid, dt);
    if (gui.Enabled) {
      vitals.step(watched ?? ctx, spectateStatus.arms, watched !== undefined);
      markers.step(ctx);
      if (!yard) {
        scoreBar.step(ctx);
        compass.step(ctx);
        sides.step(ctx);
      }
      roundMap.step(ctx, ready && !yard, eased);
      news.setQuiet(yard);
      news.step(ctx);
      coach.update(ctx);
      promise.step(ctx, ready && !yard);
      feedback.step(dt, weaponStatus.current, clear && ctx.alive && scopeStatus.lens < 0.3);
    }
    // With the HUD off (lobby, hero picker, end screen) the crosshair and its jet fuel bar go too:
    // they live on their own layer, which used to stay up over the hero on the stage.
    else feedback.step(dt, weaponStatus.current, false);
    scoreboard.step(ctx);
    fullMap.step(ctx, clear && ready && !yard && (phase === 'live' || phase === 'countdown'));
    // The board and the map cover the middle: nothing else may take the wheel or the arrow keys.
    boardStatus.open = scoreboard.isOpen();

    let msg = '';
    if (phase === 'waiting')
    {
      // Item 154: say how many more are needed, not just a count.
      const have = (state.GetAttribute('players') as number | undefined) ?? 0;
      const need = math.max(1, ((state.GetAttribute('minPlayers') as number | undefined) ?? 2) - have);
      // AI players fill the empty places (UX audit R1), so nobody really waits for people.
      msg = state.GetAttribute('customAI') === 'none' && need > 0 ? `Waiting for ${need} more player${need === 1 ? '' : 's'}: this match has no AI players` : have >= 1 ? 'Starting soon. AI players fill the empty places' : `Waiting for ${need} more player${need === 1 ? '' : 's'} to join`;
    }
    // (Bad Egg says which side you are on instead: client/modes/badegg.ts.)
    else if (phase === 'countdown' && ctx.mode?.objective !== 'bomb') msg = `${ctx.mode?.name ?? ''} in ${math.ceil(ctx.timeLeft)}`;
    // The dark over a farm going up has its own words if it takes long (ui/fade.ts).
    if (loading) msg = yard ? 'To the practice yard...' : '';
    const going = phase === 'live' && !yard && os.clock() < goUntil;
    if (going) msg = 'GO!';
    big.Text = msg;
    big.TextColor3 = going ? C.hay : C.light;
    bigScale.Scale = going ? 1.6 - math.max(0, goUntil - os.clock() - 1.5) : 1;
    const goal = phase === 'live' && !yard && os.clock() < goalUntil && ctx.mode !== undefined;
    rules.Text = ctx.mode?.objective === 'bomb' ? '' : phase === 'countdown' && ctx.mode ? ctx.mode.tagline : goal && ctx.mode ? `${ctx.mode.name.upper()}: ${ctx.mode.tagline}` : '';
    edge.Visible = false;
    // Past the tree line the ground soon runs out (UX audit M18): say so before anyone flies off it.
    const half = state.GetAttribute('farmHalf');
    const root = player.Character?.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
    if (phase === 'live' && !yard && typeIs(half, 'number') && root)
      edge.Visible = math.max(math.abs(root.Position.X), math.abs(root.Position.Z)) / half > 1.08;
    const heroNote = os.clock() < heroNoteUntil;
    hint.Visible = (barnStart && phase === 'countdown' && !pickerUp) || heroNote;
    hint.Text = heroNote
      ? 'Change hero when you are knocked out, or between matches'
      : `Doors open in ${math.ceil(math.max(0, ctx.timeLeft))}  ·  ${keyLabel('hero')} for hero select`;

    // Menus need the mouse free, and holding the free-mouse key (Alt) lets it out mid-match, so
    // the Locker and other buttons can be clicked with a mouse.
    // While waiting to respawn the pointer is out too, for the loadout, Locker and animal buttons,
    // and over the results, for PLAY AGAIN, LOBBY and the vote (launch audit 1).
    const freeMouse = pickerUp || wheelStatus.open || settingsStatus.open || lobbyStatus.open || lockerStatus.open || news.waiting || spectateStatus.pointer || cinemaStatus.results || actionDown('cursor');
    cursorStatus.free = freeMouse;
    UserInputService.MouseBehavior = freeMouse ? Enum.MouseBehavior.Default : Enum.MouseBehavior.LockCenter;
    UserInputService.MouseIconEnabled = freeMouse && !pointerStatus.drawn;
    // Menu buttons step aside mid-fight on a computer, and come back with the pointer (UI audit D1).
    // Touch screens have no pointer key, so they keep them; but not for a controller held with a
    // tablet, where the outline stayed on them and A opened photo mode mid-match (launch audit).
    const inFight = phase === 'live' && ctx.alive && !lobbyStatus.open && (!UserInputService.TouchEnabled || usingPad());
    // Not over the results either: it has its own LOBBY button (playtest #37).
    for (const b of cornerButtons) b.Visible = b.GetAttribute('Shut') !== true && (!inFight || freeMouse) && !ending && !cinemaStatus.titleCard;
  });
}
