import { Players, RunService, Workspace } from '@rbxts/services';
import { matchState } from 'shared/net';
import { playerById } from 'shared/roster';
import { faceSpawn } from './camera';
import { pickerStatus } from './pickerStage';
import { outcome, ranked } from './ranking';
import { highlight, Replay, takeClip, type ReplayOpts } from './replay';
import { playerSettings } from './settings';
import { podiumBlocks } from './showfarm';
import { podiumCamera, podiumSpots, showStage } from './showstage';
import { cinemaStatus, titleCard } from './showstatus';
import { DARKEN } from './ui/fade';
import { HoldSkip } from './ui/skip';
import { C, LAYER, TYPE, body, corner, guiOf, make, plate, popIn, screen, title } from './ui/style';

/**
 * How a match ends (plan 8.15; AAA audit 8.13 to 8.15): the last blow again in slow motion, the Cluck of the Match, then the winners on
 *   their podium for the results.
 * Skipped by holding one key (ui/skip.ts).
 */
const player = Players.LocalPlayer;
const state = matchState();
const BIND = 'Cinema';
/** Seconds to come up out of black into a replay. */
const DIP = 0.22;
/** The last blow: how long before and after it, and how slow. */
const BLOW_LEAD = 0.75;
const BLOW_TAIL = 0.5;
const BLOW_SPEED = 0.5;

/** The camera back to the player, behind their animal, after a show. */
export function handBack(): void {
  const cam = Workspace.CurrentCamera;
  const hum = player.Character?.FindFirstChildOfClass('Humanoid');
  if (!cam || !hum || hum.Health <= 0) return;
  cam.CameraType = Enum.CameraType.Custom;
  cam.CameraSubject = hum;
  faceSpawn();
}

export function startCinema(): void {
  const canvas = screen('Cinema', LAYER.cinema);
  const black = make('Frame', { BackgroundColor3: new Color3(0, 0, 0), BackgroundTransparency: 1, BorderSizePixel: 0, AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.5), Size: UDim2.fromScale(2, 2), ZIndex: 1 }, canvas);

  // The ending's plate: whose moment it is.
  const star = plate(canvas, { AnchorPoint: new Vector2(0.5, 1), Position: new UDim2(0.5, 0, 1, -40), Size: UDim2.fromOffset(560, 104), Visible: false, ZIndex: 2 }, C.hay);
  const starHead = title(star, { Position: UDim2.fromOffset(20, 10), Size: new UDim2(1, -40, 0, 22), TextColor3: C.hay, ZIndex: 3 });
  const starName = title(star, { Position: UDim2.fromOffset(20, 32), Size: new UDim2(1, -40, 0, 36), ZIndex: 3 });
  const starWords = body(star, { Position: UDim2.fromOffset(20, 72), Size: new UDim2(1, -40, 0, 20), TextColor3: C.cream, ZIndex: 3 });
  const replayMark = make('Frame', { BackgroundColor3: C.pill, BackgroundTransparency: 0.15, BorderSizePixel: 0, Position: UDim2.fromOffset(24, 20), Size: UDim2.fromOffset(124, 36), Visible: false, ZIndex: 2 }, canvas);
  corner(replayMark, 10);
  const dot = make('Frame', { BackgroundColor3: C.bad, BorderSizePixel: 0, Position: UDim2.fromOffset(12, 12), Size: UDim2.fromOffset(12, 12), ZIndex: 3 }, replayMark);
  corner(dot, 6);
  title(replayMark, { Text: 'REPLAY', Position: UDim2.fromOffset(32, 7), Size: UDim2.fromOffset(84, 22), TextXAlignment: Enum.TextXAlignment.Left, ZIndex: 3 });

  let owner: 'none' | 'replay' | 'podium' = 'none';
  let serial = 0;
  let film: Replay | undefined;
  let skipTo: (() => void) | undefined;
  const skip = new HoldSkip(canvas, { AnchorPoint: new Vector2(1, 1), Position: new UDim2(1, -24, 1, -24), ZIndex: 4 }, () => skipTo?.());

  /** Off with whatever is on, without deciding what comes next. */
  const clear = () => {
    serial++;
    skipTo = undefined;
    skip.show(false);
    RunService.UnbindFromRenderStep(BIND);
    film?.destroy();
    film = undefined;
    star.Visible = false;
    replayMark.Visible = false;
    black.BackgroundTransparency = 1;
    if (owner === 'podium') {
      showStage.close();
      cinemaStatus.podium = false;
    }
    if (owner === 'replay') titleCard(false);
    owner = 'none';
  };
  const release = () => {
    const had = owner !== 'none';
    clear();
    if (had) handBack();
  };
  const away = () => pickerStatus.open || player.GetAttribute('InLobby') === true;

  // ---------------------------------------------------------------- the ending

  /** Play a replay with its plate, then go on to `after`. */
  const play = (opts: ReplayOpts, head: string, who: Player | undefined, words: string, after: () => void) => {
    const cam = Workspace.CurrentCamera;
    if (!cam) return after();
    clear();
    const mine = serial;
    owner = 'replay';
    titleCard(true);
    film = new Replay(opts);
    starHead.Text = head;
    starName.Text = who ? (who === player ? 'YOU' : who.DisplayName) : '';
    starWords.Text = words;
    star.Visible = true;
    popIn(star);
    replayMark.Visible = true;
    skipTo = () => {
      clear();
      after();
    };
    skip.show(true);
    let t = 0;
    RunService.BindToRenderStep(BIND, Enum.RenderPriority.Camera.Value + 4, (dt) => {
      if (serial !== mine || !film) return;
      t += dt;
      dot.BackgroundTransparency = math.sin(t * 6) > 0 ? 0 : 0.7;
      black.BackgroundTransparency = math.clamp(t / DIP, 0, 1);
      if (away()) return clear();
      if (film.step(dt, cam)) return;
      clear();
      after();
    });
  };

  /** The winners on their steps, and the results over them (8.15). */
  const podium = () => {
    if (away() || state.GetAttribute('phase') !== 'ended') return;
    clear();
    owner = 'podium';
    const lost = outcome(player, state) === 'lost';
    showStage.prepare(podiumSpots(ranked()), podiumCamera, { calm: lost, extras: podiumBlocks });
    showStage.open();
    cinemaStatus.podium = true;
  };

  const cluck = () => {
    const best = highlight.best;
    if (!best || away() || state.GetAttribute('phase') !== 'ended') return podium();
    play({ clip: best.clip, star: best.who, view: 'chase' }, 'CLUCK OF THE MATCH', playerById(best.who), best.words, podium);
  };

  /** The blow that won it, once more and slowly, unless the best moment ends on it anyway (8.13). */
  const lastBlow = () => {
    if (away() || state.GetAttribute('phase') !== 'ended') return;
    const raw = state.GetAttribute('lastBlow');
    const bits = typeIs(raw, 'string') ? raw.split(',').map((s) => tonumber(s)) : [];
    const [who, victim, at] = [bits[0], bits[1], bits[2]];
    const best = highlight.best;
    if (who === undefined || at === undefined || playerSettings().tilt !== 'full' || (best && best.who === who && best.clip.to > at)) return cluck();
    const clip = takeClip(at - BLOW_LEAD, at + BLOW_TAIL);
    if (!clip.tracks.has(who)) return cluck();
    play({ clip, star: who, with: victim !== undefined && victim >= 0 ? [victim] : [], view: 'orbit', speed: BLOW_SPEED }, victim === -1 ? 'THE WINNING EGG' : 'THE FINAL BLOW', playerById(who), '', cluck);
  };

  let endings = 0;
  state.GetAttributeChangedSignal('phase').Connect(() => {
    const mine = ++endings;
    if (state.GetAttribute('phase') === 'ended')
      // Long enough for the tail of the last blow, and of the best moment, to be recorded.
      task.delay(1.1, () => mine === endings && lastBlow());
    else if (owner === 'podium' || owner === 'replay') release();
  });
  // The next farm is going up: off once the screen is dark (ui/fade.ts).
  state.GetAttributeChangedSignal('building').Connect(() => {
    if (state.GetAttribute('building') !== undefined && (owner === 'podium' || owner === 'replay')) task.delay(DARKEN, release);
  });
  player.GetAttributeChangedSignal('InLobby').Connect(() => {
    if (player.GetAttribute('InLobby') === true) clear();
  });

  if (RunService.IsStudio()) {
    // A DevCinema attribute on Workspace ('cluck' or 'victory') plays one on demand.
    Workspace.GetAttributeChangedSignal('DevCinema').Connect(() => {
      const which = Workspace.GetAttribute('DevCinema');
      if (which === 'cluck') cluck();
      else if (which === 'victory') podium();
    });
    // A DevCam CFrame on Workspace holds the camera there (for checking how things look).
    let held = false;
    RunService.BindToRenderStep('CluckstormDevCam', Enum.RenderPriority.Camera.Value + 10, () => {
      const at = Workspace.GetAttribute('DevCam');
      const cam = Workspace.CurrentCamera;
      if (!cam) return;
      if (typeIs(at, 'CFrame')) {
        held = true;
        cam.CameraType = Enum.CameraType.Scriptable;
        cam.CFrame = at;
      } else if (held) {
        held = false;
        cam.CameraType = Enum.CameraType.Custom;
      }
    });
  }
  guiOf(canvas).Enabled = true;
}
