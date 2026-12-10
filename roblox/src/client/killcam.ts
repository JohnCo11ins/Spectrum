import { Players, RunService, UserInputService, Workspace } from '@rbxts/services';
import { TEAM_COLORS } from 'shared/net';
import { cheer } from './animals';
import { setCinematic } from './sky';

/**
 * Kill cam and spectating.
 *
 * Knocked out by another player: a moment on your own fall, then the camera swoops in to a
 * close-up of the animal that got you, circling slowly while it cheers, with their name.
 * Knocked out with nobody to blame, or still waiting after the kill cam (eliminated in survival,
 * or a long respawn), you spectate the players still in: the camera follows one, and a click,
 * tap or controller button moves to the next. Everything ends when you respawn.
 */

const player = Players.LocalPlayer;
const FONT = Enum.Font.FredokaOne;
/** Seconds watching your own knockout before the kill cam. */
const FALL_SECONDS = 1.1;
/** Seconds of kill cam before switching to spectating, if you haven't respawned. */
const KILLCAM_SECONDS = 4;
const SWOOP_SECONDS = 0.7;
const BIND = 'KillCam';

type Mode = 'off' | 'kill' | 'spectate';

function alive(c: Model | undefined): c is Model {
  const h = c?.FindFirstChildOfClass('Humanoid');
  return c !== undefined && c.Parent !== undefined && h !== undefined && h.Health > 0;
}

function text(parent: Instance, size: UDim2, pos: UDim2, textSize: number): TextLabel {
  const l = new Instance('TextLabel');
  l.BackgroundTransparency = 1;
  l.Font = FONT;
  l.TextColor3 = new Color3(1, 1, 1);
  l.TextStrokeTransparency = 0.4;
  l.TextSize = textSize;
  l.Size = size;
  l.Position = pos;
  l.AnchorPoint = new Vector2(0.5, 0);
  l.Parent = parent;
  return l;
}

export function startKillCam(): void {
  const gui = new Instance('ScreenGui');
  gui.Name = 'KillCam';
  gui.ResetOnSpawn = false;
  gui.IgnoreGuiInset = true;
  gui.Enabled = false;
  gui.Parent = player.WaitForChild('PlayerGui');
  // A dark band across the bottom, like a film strip, with the attacker's name on it.
  const band = new Instance('Frame');
  band.BackgroundColor3 = new Color3(0, 0, 0);
  band.BackgroundTransparency = 0.45;
  band.BorderSizePixel = 0;
  band.Size = new UDim2(1, 0, 0, 120);
  band.Position = new UDim2(0, 0, 1, -120);
  band.Parent = gui;
  const top = text(band, new UDim2(1, 0, 0, 28), new UDim2(0.5, 0, 0, 14), 22);
  const name = text(band, new UDim2(1, 0, 0, 44), new UDim2(0.5, 0, 0, 40), 40);
  const hint = text(band, new UDim2(1, 0, 0, 22), new UDim2(0.5, 0, 0, 88), 18);
  hint.TextColor3 = Color3.fromRGB(220, 220, 220);

  let mode: Mode = 'off';
  let session = 0;
  let watching: Player | undefined;
  let savedMode: Enum.CameraMode = Enum.CameraMode.Classic;

  const show = (heading: string, who: Player, sub: string) => {
    top.Text = heading;
    name.Text = who.DisplayName;
    const team = who.GetAttribute('Team');
    const color = who.GetAttribute('Color');
    name.TextColor3 = typeIs(team, 'number') && team >= 0 && team < TEAM_COLORS.size()
      ? TEAM_COLORS[team]
      : typeIs(color, 'Color3') ? color : new Color3(1, 1, 1);
    hint.Text = sub;
    gui.Enabled = true;
  };

  const stop = () => {
    session++;
    RunService.UnbindFromRenderStep(BIND);
    gui.Enabled = false;
    watching = undefined;
    if (mode !== 'off') {
      const cam = Workspace.CurrentCamera;
      if (cam) {
        cam.CameraType = Enum.CameraType.Custom;
        const h = player.Character?.FindFirstChildOfClass('Humanoid');
        if (h) cam.CameraSubject = h;
      }
      player.CameraMode = savedMode;
    }
    mode = 'off';
    setCinematic(false);
  };

  const takeCamera = () => {
    if (mode === 'off') savedMode = player.CameraMode;
    // Spectating from inside someone else's head is no fun: always watch from outside.
    player.CameraMode = Enum.CameraMode.Classic;
  };

  const others = () => Players.GetPlayers().filter((p) => p !== player && alive(p.Character));

  const spectate = (advance: boolean) => {
    const list = others();
    if (list.size() === 0) {
      watching = undefined;
      gui.Enabled = false;
      return;
    }
    const i = watching ? list.indexOf(watching) : -1;
    watching = list[advance ? (i + 1) % list.size() : math.max(i, 0)];
    const cam = Workspace.CurrentCamera;
    const h = watching.Character?.FindFirstChildOfClass('Humanoid');
    if (cam && h) {
      RunService.UnbindFromRenderStep(BIND);
      cam.CameraType = Enum.CameraType.Custom;
      cam.CameraSubject = h;
    }
    show('SPECTATING', watching, list.size() > 1 ? 'Click or tap to watch someone else' : '');
  };

  const startSpectating = () => {
    takeCamera();
    mode = 'spectate';
    watching = undefined;
    spectate(false);
  };

  const killCam = (killer: Player, mine: number) => {
    const target = killer.Character;
    const root = target?.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
    const cam = Workspace.CurrentCamera;
    if (!target || !root || !cam) return startSpectating();
    takeCamera();
    mode = 'kill';
    setCinematic(true);
    show('KNOCKED OUT BY', killer, '');
    cheer(target);
    // Frame the animal's body (the whole model also holds tall things like the pennant).
    const body = target.FindFirstChild('AnimalPart', true);
    const height = body && body.IsA('BasePart') ? body.Size.Y : 6;
    const from = cam.CFrame;
    let t = 0;
    cam.CameraType = Enum.CameraType.Scriptable;
    RunService.BindToRenderStep(BIND, Enum.RenderPriority.Camera.Value + 2, (dt) => {
      if (session !== mine || !root.Parent) return;
      t += dt;
      // Circle slowly round the front of the animal, a little below its eye line.
      const look = new Vector3(root.CFrame.LookVector.X, 0, root.CFrame.LookVector.Z);
      const face = look.Magnitude > 1e-3 ? look.Unit : new Vector3(0, 0, -1);
      const around = CFrame.Angles(0, math.rad(-30 + t * 14), 0).VectorToWorldSpace(face);
      const focus = root.Position.add(new Vector3(0, height * 0.12, 0));
      const want = CFrame.lookAt(focus.add(around.mul(height * 1.25 + 3)).add(new Vector3(0, height * 0.1, 0)), focus);
      const k = math.clamp(t / SWOOP_SECONDS, 0, 1);
      const ease = 1 - (1 - k) ** 3;
      cam.CFrame = from.Lerp(want, ease);
    });
    task.delay(KILLCAM_SECONDS, () => {
      if (session === mine && mode === 'kill') startSpectating();
    });
  };

  const onDied = (character: Model) => {
    stop();
    const mine = session;
    task.delay(FALL_SECONDS, () => {
      if (session !== mine || alive(player.Character) && player.Character !== character) return;
      const by = player.GetAttribute('KnockedOutBy');
      const killer = typeIs(by, 'number') ? Players.GetPlayerByUserId(by) : undefined;
      if (killer && killer !== player && alive(killer.Character)) killCam(killer, mine);
      else startSpectating();
    });
  };

  const watchCharacter = (character: Model) => {
    stop();
    const h = character.WaitForChild('Humanoid', 10) as Humanoid | undefined;
    h?.Died.Connect(() => onDied(character));
  };
  player.CharacterAdded.Connect(watchCharacter);
  if (player.Character) task.spawn(watchCharacter, player.Character);

  // Survival: joining or being eliminated with no character to come back to.
  player.CharacterRemoving.Connect(() => {
    task.delay(FALL_SECONDS + 0.5, () => {
      if (mode === 'off' && !alive(player.Character)) startSpectating();
    });
  });

  UserInputService.InputBegan.Connect((input, processed) => {
    if (processed || mode !== 'spectate') return;
    const t = input.UserInputType;
    if (
      t === Enum.UserInputType.MouseButton1 ||
      t === Enum.UserInputType.Touch ||
      input.KeyCode === Enum.KeyCode.ButtonR1 ||
      input.KeyCode === Enum.KeyCode.ButtonA
    )
      spectate(true);
  });

  // Keep spectating sensible: if the animal being watched goes down, move on.
  RunService.Heartbeat.Connect(() => {
    if (mode === 'spectate' && (!watching || !alive(watching.Character))) spectate(true);
  });
}
