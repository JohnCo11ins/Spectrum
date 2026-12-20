import { Players, RunService, Workspace } from '@rbxts/services';
import { matchState } from 'shared/net';
import { MODES, type ModeDef } from 'shared/modes';
import { playerById } from 'shared/roster';
import { faceSpawn } from './camera';
import { pickerStatus } from './pickerStage';
import { outcome, ranked } from './ranking';
import { highlight, Replay, takeClip, type ReplayOpts } from './replay';
import { playerSettings } from './settings';
import { podiumBlocks } from './showfarm';
import { podiumCamera, podiumSpots, showStage } from './showstage';
import { cinemaStatus, titleCard } from './showstatus';
import { currentWeather } from './sky';
import { HoldSkip } from './ui/skip';
import { C, LAYER, TYPE, body, corner, guiOf, make, plate, popIn, screen, title } from './ui/style';

/**
 * The round's camera moments (plan 8.14, 8.15; AAA audit 8.2 to 8.4, 8.13 to 8.15):
 * - The opening: when a new farm is built, three short shots: your barn, what the match is about, and
 *   down to where you start, with the farm's name over them. It gives way to the hero picker and
 *   leaves the last seconds of the countdown to the player.
 * - The ending: the last blow again in slow motion, the Cluck of the Match, then the winners on
 *   their podium for the results.
 * Both are skipped by holding one key (ui/skip.ts).
 */
const player = Players.LocalPlayer;
const state = matchState();
const BIND = 'Cinema';
/** Seconds for each shot of the opening, and the dip to black between them. */
const SHOT = 2;
const DIP = 0.22;
/** Countdown left when the opening must be off the screen: the rest is for finding your feet. */
const INTRO_OUT = 5;
/** The last blow: how long before and after it, and how slow. */
const BLOW_LEAD = 0.75;
const BLOW_TAIL = 0.5;
const BLOW_SPEED = 0.5;

const SEASON: Record<string, string> = { summer: 'Summer', autumn: 'Autumn', winter: 'Winter', spring: 'Spring' };
const WEATHER: Record<string, string> = { clear: 'Clear skies', hazy: 'Hazy', overcast: 'Overcast', drizzle: 'Drizzle', storm: 'Storm' };

function timeOfDay(clock: number): string {
  const c = clock % 24;
  if (c < 5) return 'Night';
  if (c < 7) return 'Dawn';
  if (c < 11) return 'Morning';
  if (c < 15) return 'Midday';
  if (c < 18.5) return 'Afternoon';
  if (c < 20.5) return 'Dusk';
  return 'Night';
}

/** The camera back to the player, behind their animal, after a show. */
export function handBack(): void {
  const cam = Workspace.CurrentCamera;
  const hum = player.Character?.FindFirstChildOfClass('Humanoid');
  if (!cam || !hum || hum.Health <= 0) return;
  cam.CameraType = Enum.CameraType.Custom;
  cam.CameraSubject = hum;
  faceSpawn();
}

interface Shot {
  words: string;
  from: CFrame;
  to: CFrame;
}

const ground = new RaycastParams();
ground.FilterType = Enum.RaycastFilterType.Include;
ground.FilterDescendantsInstances = [Workspace.Terrain];

/** The ground there, or a guess where it hasn't streamed in. */
function groundAt(x: number, z: number): number {
  return Workspace.Raycast(new Vector3(x, 500, z), new Vector3(0, -900, 0), ground)?.Position.Y ?? 8;
}

/** A shot from `away` studs off along `dir`, `up` over the ground, sliding sideways as it closes in. */
function shotOf(words: string, at: Vector3, dir: Vector3, away: number, up: number): Shot {
  const side = dir.Cross(new Vector3(0, 1, 0));
  const place = (d: number, s: number, u: number) => {
    const p = at.add(dir.mul(d)).add(side.mul(s));
    return CFrame.lookAt(new Vector3(p.X, math.max(at.Y, groundAt(p.X, p.Z)) + u, p.Z), at.add(new Vector3(0, 7, 0)));
  };
  return { words, from: place(away, -away * 0.28, up), to: place(away * 0.72, away * 0.16, up * 0.72) };
}

const flat = (v: Vector3) => new Vector3(v.X, 0, v.Z);

/** What this mode's opening shows: your side, the objective, and where you start (8.2). */
function shotsFor(mode: ModeDef | undefined, half: number): Shot[] {
  const num = (k: string) => {
    const v = state.GetAttribute(k);
    return typeIs(v, 'number') ? v : undefined;
  };
  const spot = (kx: string, kz: string) => {
    const x = num(kx);
    const z = num(kz);
    return x !== undefined && z !== undefined ? new Vector3(x, groundAt(x, z), z) : undefined;
  };
  const toward = (a: Vector3, b: Vector3) => {
    const d = flat(b.sub(a));
    return d.Magnitude > 1 ? d.Unit : new Vector3(0, 0, 1);
  };
  const middle = new Vector3(0, groundAt(0, 0), 0);
  const out: Shot[] = [];
  const team = player.GetAttribute('Team');
  const mine = typeIs(team, 'number') && team >= 0 ? team : 0;
  const home = mode && mode.teams > 0 ? spot(`base${mine}X`, `base${mine}Z`) : undefined;
  const goal = mode?.objective === 'hill' ? spot('hillX', 'hillZ') : mode?.objective === 'flag' ? spot(`base${1 - mine}X`, `base${1 - mine}Z`) : undefined;
  // Your barn from the farm's side, so its doors are in the picture.
  if (home) out.push(shotOf('YOUR BARN', home, toward(home, middle), 92, 30));
  else out.push(shotOf('THE WHOLE FARM', middle, new Vector3(math.sin(0.7), 0, math.cos(0.7)), half * 0.62, half * 0.26 + 20));
  const words = mode?.objective === 'hill' ? 'HOLD THIS HAYSTACK' : mode?.objective === 'flag' ? 'STEAL THEIR GOLDEN EGG' : mode?.objective === 'survival' ? 'THE CIRCLE CLOSES IN' : 'THE FIGHT IS HERE';
  out.push(shotOf(words, goal ?? middle, goal ? toward(goal, home ?? middle) : home ? toward(middle, home) : new Vector3(0, 0, 1), goal ? 84 : 120, goal ? 32 : 46));
  const root = player.Character?.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
  if (root) {
    const look = player.Character?.GetAttribute('SpawnLook');
    const f = flat(typeIs(look, 'Vector3') ? look : root.CFrame.LookVector);
    const dir = f.Magnitude > 0.1 ? f.Unit : new Vector3(0, 0, -1);
    const focus = root.Position.add(new Vector3(0, 2, 0));
    // Ends where the game's own camera takes over (client/camera.ts faceSpawn).
    out.push({
      words: 'YOU START HERE',
      from: CFrame.lookAt(focus.sub(dir.mul(46)).add(new Vector3(0, 30, 0)), focus.add(dir.mul(8))),
      to: CFrame.lookAt(focus.sub(dir.mul(12)).add(new Vector3(0, 3, 0)), focus.add(dir.mul(20))),
    });
  }
  return out;
}

export function startCinema(): void {
  const canvas = screen('Cinema', LAYER.cinema);
  const black = make('Frame', { BackgroundColor3: new Color3(0, 0, 0), BackgroundTransparency: 1, BorderSizePixel: 0, AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.5), Size: UDim2.fromScale(2, 2), ZIndex: 1 }, canvas);

  // The opening's words, in the game's own type and scaled to the screen (8.4).
  const card = make('CanvasGroup', { BackgroundTransparency: 1, AnchorPoint: new Vector2(0.5, 1), Position: new UDim2(0.5, 0, 1, -64), Size: UDim2.fromOffset(900, 176), Visible: false, ZIndex: 2 }, canvas);
  const what = title(card, { AnchorPoint: new Vector2(0.5, 0), Position: UDim2.fromScale(0.5, 0), Size: UDim2.fromOffset(700, 28), TextScaled: false, TextSize: TYPE.heading, TextColor3: C.hay });
  const name = title(card, { AnchorPoint: new Vector2(0.5, 0), Position: new UDim2(0.5, 0, 0, 34), Size: UDim2.fromOffset(880, 60), TextScaled: false, TextSize: 54 });
  const sky = title(card, { AnchorPoint: new Vector2(0.5, 0), Position: new UDim2(0.5, 0, 0, 98), Size: UDim2.fromOffset(700, 24), TextScaled: false, TextSize: TYPE.sub, TextColor3: C.cream });
  const rule = title(card, { AnchorPoint: new Vector2(0.5, 0), Position: new UDim2(0.5, 0, 0, 130), Size: UDim2.fromOffset(880, 26), TextScaled: false, TextSize: TYPE.sub, TextColor3: C.light });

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

  let owner: 'none' | 'intro' | 'replay' | 'podium' = 'none';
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
    card.Visible = false;
    star.Visible = false;
    replayMark.Visible = false;
    black.BackgroundTransparency = 1;
    if (owner === 'podium') {
      showStage.close();
      cinemaStatus.podium = false;
    }
    if (owner === 'intro' || owner === 'replay') titleCard(false);
    owner = 'none';
  };
  const release = () => {
    const had = owner !== 'none';
    clear();
    if (had) handBack();
  };
  const away = () => pickerStatus.open || player.GetAttribute('InLobby') === true;

  const intro = (force = false) => {
    const cam = Workspace.CurrentCamera;
    const half = state.GetAttribute('farmHalf');
    if (!cam || !typeIs(half, 'number') || away() || showStage.isOpen()) return;
    const phase = state.GetAttribute('phase');
    const left = state.GetAttribute('timeLeft');
    // Too little countdown left to say anything.
    if (!force && (phase === 'ended' || (phase === 'countdown' && typeIs(left, 'number') && left < INTRO_OUT + 1.5))) return;
    // Joined a match under way and already playing: no show.
    if (!force && phase === 'live' && player.GetAttribute('Spectating') !== true && (player.Character?.FindFirstChildOfClass('Humanoid')?.Health ?? 0) > 0) return;
    clear();
    const mine = serial;
    owner = 'intro';
    const id = state.GetAttribute('mode');
    const mode = typeIs(id, 'string') ? (MODES as Record<string, ModeDef | undefined>)[id] : undefined;
    const shots = shotsFor(mode, half);
    name.Text = (state.GetAttribute('farm') as string | undefined) ?? 'The Farm';
    const clock = (state.GetAttribute('clock') as number | undefined) ?? 13;
    sky.Text = `${SEASON[(state.GetAttribute('biome') as string) ?? 'summer'] ?? 'Summer'}  ·  ${WEATHER[currentWeather()] ?? ''}  ·  ${timeOfDay(clock)}`;
    rule.Text = `${((state.GetAttribute('modeName') as string | undefined) ?? '').upper()}:  ${(state.GetAttribute('tagline') as string | undefined) ?? ''}`;
    card.Visible = true;
    card.GroupTransparency = 1;
    titleCard(true);
    cam.CameraType = Enum.CameraType.Scriptable;
    skipTo = release;
    skip.show(true);
    // Reduced motion: each shot is one still picture (UX audit C22).
    const still = playerSettings().tilt !== 'full';
    const total = shots.size() * SHOT;
    let t = 0;
    RunService.BindToRenderStep(BIND, Enum.RenderPriority.Camera.Value + 4, (dt) => {
      if (serial !== mine) return;
      t += dt;
      const now = state.GetAttribute('timeLeft');
      if (t >= total || away() || (state.GetAttribute('phase') === 'countdown' && typeIs(now, 'number') && now <= INTRO_OUT)) return release();
      const i = math.min(shots.size() - 1, math.floor(t / SHOT));
      const s = shots[i];
      const u = (t - i * SHOT) / SHOT;
      cam.CFrame = still ? s.to : s.from.Lerp(s.to, i === shots.size() - 1 ? u * u * (3 - 2 * u) : u);
      what.Text = s.words;
      const into = (t - i * SHOT) / DIP;
      const out = (SHOT * (i + 1) - t) / DIP;
      // Through black between shots, and not at the very end, which runs straight into the game.
      black.BackgroundTransparency = math.clamp(i === shots.size() - 1 ? into : math.min(into, out), 0, 1);
      card.GroupTransparency = 1 - math.clamp(math.min(t / 0.5, (total - t) / 0.4), 0, 1);
    });
  };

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

  let seed = state.GetAttribute('seed');
  state.GetAttributeChangedSignal('seed').Connect(() => {
    if (state.GetAttribute('seed') === seed) return;
    seed = state.GetAttribute('seed');
    // Wait a moment for the farm to arrive before showing it off.
    task.delay(1.2, () => intro());
  });
  let endings = 0;
  state.GetAttributeChangedSignal('phase').Connect(() => {
    const mine = ++endings;
    if (state.GetAttribute('phase') === 'ended')
      // Long enough for the tail of the last blow, and of the best moment, to be recorded.
      task.delay(1.1, () => mine === endings && lastBlow());
    else if (owner === 'podium' || owner === 'replay') release();
  });
  // The next farm is going up: its own picture takes the set (ui/nextfarm.ts).
  state.GetAttributeChangedSignal('building').Connect(() => {
    if (state.GetAttribute('building') !== undefined && (owner === 'podium' || owner === 'replay')) clear();
  });
  player.GetAttributeChangedSignal('InLobby').Connect(() => {
    if (player.GetAttribute('InLobby') === true) clear();
    // In from the lobby with the countdown running: once your animal has landed, what there is of the opening.
    else if (owner === 'none') task.delay(0.6, () => owner === 'none' && intro());
  });

  if (RunService.IsStudio()) {
    // A DevCinema attribute on Workspace ('intro', 'cluck' or 'victory') plays one on demand.
    Workspace.GetAttributeChangedSignal('DevCinema').Connect(() => {
      const which = Workspace.GetAttribute('DevCinema');
      if (which === 'intro') intro(true);
      else if (which === 'cluck') cluck();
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
  // Joining partway through a round: show the farm too.
  if (typeIs(seed, 'number')) task.delay(2, () => intro());
}
