import { Players, RunService, UserInputService, Workspace } from '@rbxts/services';
import { matchState } from 'shared/net';
import { victoryPose } from './animals';
import { pickerStatus } from './pickerStage';
import { currentWeather, setCinematic } from './sky';
import { everyone } from 'shared/roster';
import { faceSpawn } from './camera';

/**
 * The round's camera moments (plan 8.14, 8.15):
 * - Intro: when a new farm is built, a slow flyover of it with its name, season, weather and
 *   time of day. Any click or key skips it, and it gives way to the hero picker.
 * - Victory: when the round ends, the camera circles the winners while they cheer.
 */
const player = Players.LocalPlayer;
const state = matchState();
const BIND = 'Cinema';
const FONT = Enum.Font.FredokaOne;
const INTRO_SECONDS = 6.5;

/** True while the intro's title card is up (the HUD hides for it). */
export const cinemaStatus = { titleCard: false };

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

function label(parent: Instance, size: number, y: number): TextLabel {
  const l = new Instance('TextLabel');
  l.BackgroundTransparency = 1;
  l.Font = FONT;
  l.TextColor3 = Color3.fromRGB(255, 250, 240);
  l.TextStrokeColor3 = Color3.fromRGB(40, 30, 20);
  l.TextStrokeTransparency = 0.3;
  l.TextSize = size;
  l.AnchorPoint = new Vector2(0.5, 0);
  l.Size = new UDim2(1, 0, 0, size + 8);
  l.Position = new UDim2(0.5, 0, 0, y);
  l.Parent = parent;
  return l;
}

export function startCinema(): void {
  const gui = new Instance('ScreenGui');
  gui.Name = 'Cinema';
  gui.ResetOnSpawn = false;
  gui.IgnoreGuiInset = true;
  gui.DisplayOrder = 5;
  gui.Enabled = false;
  gui.Parent = player.WaitForChild('PlayerGui');
  const card = new Instance('Frame');
  card.BackgroundTransparency = 1;
  card.AnchorPoint = new Vector2(0.5, 0);
  card.Position = new UDim2(0.5, 0, 0.62, 0);
  card.Size = new UDim2(1, 0, 0, 140);
  card.Parent = gui;
  const title = label(card, 56, 0);
  const sub = label(card, 26, 70);
  const mode = label(card, 22, 104);
  mode.TextColor3 = Color3.fromRGB(255, 214, 110);

  let owner: 'none' | 'intro' | 'victory' = 'none';
  // The flyover is a title card: the HUD and settings cog step aside for it.
  const hideHud = (on: boolean) => {
    cinemaStatus.titleCard = on;
    for (const n of ['Settings']) {
      const g = player.FindFirstChild('PlayerGui')?.FindFirstChild(n);
      if (g && g.IsA('ScreenGui')) g.Enabled = !on;
    }
  };
  let serial = 0;

  const posed: Model[] = [];
  const release = () => {
    serial++;
    for (const c of posed) victoryPose(c, undefined);
    posed.clear();
    RunService.UnbindFromRenderStep(BIND);
    gui.Enabled = false;
    if (owner === 'intro') hideHud(false);
    if (owner !== 'none') {
      const cam = Workspace.CurrentCamera;
      const hum = player.Character?.FindFirstChildOfClass('Humanoid');
      if (cam && hum && hum.Health > 0) {
        cam.CameraType = Enum.CameraType.Custom;
        cam.CameraSubject = hum;
        if (owner === 'intro') faceSpawn();
      }
      setCinematic(false);
    }
    owner = 'none';
  };

  const intro = () => {
    release();
    const cam = Workspace.CurrentCamera;
    const half = state.GetAttribute('farmHalf');
    if (!cam || !typeIs(half, 'number') || pickerStatus.open) return;
    const mine = serial;
    owner = 'intro';
    title.Text = (state.GetAttribute('farm') as string | undefined) ?? 'The Farm';
    const clock = (state.GetAttribute('clock') as number | undefined) ?? 13;
    sub.Text = `${SEASON[(state.GetAttribute('biome') as string) ?? 'summer'] ?? 'Summer'}  ·  ${WEATHER[currentWeather()] ?? ''}  ·  ${timeOfDay(clock)}`;
    mode.Text = (state.GetAttribute('modeName') as string | undefined) ?? '';
    gui.Enabled = true;
    hideHud(true);
    cam.CameraType = Enum.CameraType.Scriptable;
    setCinematic(true);
    const start = math.random() * math.pi * 2;
    let t = 0;
    RunService.BindToRenderStep(BIND, Enum.RenderPriority.Camera.Value + 4, (dt) => {
      if (serial !== mine) return;
      t += dt;
      if (t >= INTRO_SECONDS || pickerStatus.open) return release();
      const k = t / INTRO_SECONDS;
      const e = k * k * (3 - 2 * k);
      // Sweep a third of the way round the farm, sinking from high above toward the yard.
      const a = start + e * 2.1;
      const r = half * (0.7 - 0.3 * e);
      const h = half * (0.28 - 0.15 * e) + 25;
      const pos = new Vector3(math.cos(a) * r, h, math.sin(a) * r);
      cam.CFrame = CFrame.lookAt(pos, new Vector3(0, 8, 0));
      card.Position = new UDim2(0.5, 0, 0.62, 0);
      const fade = math.clamp(math.min(t / 0.6, (INTRO_SECONDS - t) / 0.8), 0, 1);
      for (const l of [title, sub, mode]) {
        l.TextTransparency = 1 - fade;
        l.TextStrokeTransparency = 1 - fade * 0.7;
      }
    });
  };

  const place = (p: Player) => {
    const v = p.GetAttribute('Place');
    return typeIs(v, 'number') && v > 0 ? v : 999;
  };

  /**
   * The winners to frame: the best placed one and whoever stands near them. A whole team spread
   * over the farm put the camera hundreds of studs up, so the results showed an empty landscape
   * (playtest #61, #148).
   */
  const winners = (): Player[] => {
    const all = winnersAll();
    all.sort((a, b) => place(a) < place(b));
    const lead = all[0]?.Character?.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
    if (!lead) return [];
    return all.filter((p) => {
      const r = p.Character?.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
      return r !== undefined && r.Position.sub(lead.Position).Magnitude < 20;
    }).filter((_, i) => i < 4);
  };

  const winnersAll = (): Player[] => {
    const list = winnersAlive();
    if (list.size() > 0) return list;
    // Nobody on the winning side still up (a team royale won by the last one falling, a
    // draw): the best placed animals still standing, so the results never sit on an empty
    // sky (playtest #61, #148).
    const up = everyone().filter((p) => {
      const hum = p.Character?.FindFirstChildOfClass('Humanoid');
      return hum !== undefined && hum.Health > 0;
    });
    return up;
  };

  const winnersAlive = (): Player[] => {
    const team = state.GetAttribute('winnerTeam');
    const who = state.GetAttribute('winnerPlayer');
    return everyone().filter((p) => {
      const c = p.Character;
      const hum = c?.FindFirstChildOfClass('Humanoid');
      if (!hum || hum.Health <= 0) return false;
      if (typeIs(team, 'number') && team >= 0) return p.GetAttribute('Team') === team;
      if (RunService.IsStudio() && Workspace.GetAttribute('DevCinema') === 'victory') return p === player;
      return typeIs(who, 'number') && p.UserId === who;
    });
  };

  const victory = () => {
    release();
    const cam = Workspace.CurrentCamera;
    const list = winners();
    if (!cam || list.size() === 0) return;
    const mine = serial;
    owner = 'victory';
    cam.CameraType = Enum.CameraType.Scriptable;
    setCinematic(true);
    // Each winner strikes the victory pose they chose in the locker.
    for (const p of list) {
      const c = p.Character;
      const id = p.GetAttribute('Cos_pose');
      // No pose chosen: each animal has its own (launch phase 7, item 129).
      const animal = p.GetAttribute('Animal');
      const fallback = animal === 'Cow' ? 'po_flex' : animal === 'Pig' ? 'po_hips' : animal === 'Violet' ? 'po_vi_smug' : animal === 'Flint' ? 'po_fl_back' : 'po_cheer';
      if (c) victoryPose(c, typeIs(id, 'string') ? id : fallback);
      if (c) posed.push(c);
    }
    const from = cam.CFrame;
    let t = 0;
    const lead = list[0].Character?.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
    const face = lead ? lead.CFrame.LookVector : new Vector3(0, 0, -1);
    const startAngle = math.atan2(face.Z, face.X);
    RunService.BindToRenderStep(BIND, Enum.RenderPriority.Camera.Value + 4, (dt) => {
      if (serial !== mine) return;
      t += dt;
      const roots: Vector3[] = [];
      for (const p of list) {
        const root = p.Character?.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
        if (root && root.Parent) roots.push(root.Position);
      }
      if (roots.size() === 0) return;
      let mid = Vector3.zero;
      let far = 0;
      for (const r of roots) mid = mid.add(r);
      mid = mid.div(roots.size());
      for (const r of roots) far = math.max(far, r.sub(mid).Magnitude);
      // Start in front of the winners and swing slowly round them.
      const a = startAngle + t * 0.4;
      // Further back, and aimed below them so they stand in the clear band between the title and
      // the podium, not cut off and blurred behind it (playtest #31, #124).
      const r = math.max(13, far * 1.4 + 10);
      const want = CFrame.lookAt(mid.add(new Vector3(math.cos(a) * r, r * 0.25 + 1.5, math.sin(a) * r)), mid.add(new Vector3(0, 1.2 - r * 0.32, 0)));
      const k = math.clamp(t / 1, 0, 1);
      cam.CFrame = from.Lerp(want, 1 - (1 - k) ** 3);
    });
  };

  // A new farm: fly over it. The round's end: the winners.
  let seed = state.GetAttribute('seed');
  state.GetAttributeChangedSignal('seed').Connect(() => {
    if (state.GetAttribute('seed') === seed) return;
    seed = state.GetAttribute('seed');
    // Wait a moment for the farm to arrive before showing it off.
    task.delay(1.5, intro);
  });
  state.GetAttributeChangedSignal('phase').Connect(() => {
    const phase = state.GetAttribute('phase');
    if (phase === 'ended') task.delay(0.6, () => state.GetAttribute('phase') === 'ended' && victory());
    else if (owner === 'victory') release();
  });
  // Skipping the intro.
  UserInputService.InputBegan.Connect((input) => {
    if (owner !== 'intro') return;
    const t = input.UserInputType;
    if (t === Enum.UserInputType.MouseButton1 || t === Enum.UserInputType.Keyboard || t === Enum.UserInputType.Touch || t === Enum.UserInputType.Gamepad1)
      release();
  });
  // Respawning always hands the camera back.
  player.CharacterAdded.Connect(() => {
    if (owner === 'victory') release();
  });
  // Studio: a DevCinema attribute on Workspace ('intro' or 'victory') plays one on demand.
  if (RunService.IsStudio())
    Workspace.GetAttributeChangedSignal('DevCinema').Connect(() => {
      const which = Workspace.GetAttribute('DevCinema');
      if (which === 'intro') intro();
      else if (which === 'victory') victory();
    });
  // Studio: a DevCam CFrame on Workspace holds the camera there (for checking how things look).
  if (RunService.IsStudio()) {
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
  // Joining partway through a round: show the farm too.
  if (typeIs(seed, 'number')) task.delay(2, intro);
}
