import { Players, RunService, UserInputService, Workspace } from '@rbxts/services';
import { matchState, TEAM_COLORS } from 'shared/net';
import { cheer } from './animals';
import { setCinematic } from './sky';
import { everyone, playerById } from 'shared/roster';
import { isWeaponId, WEAPONS } from 'shared/weapons';
import { C, button, sideColor } from './ui/style';
import { backToLobby } from './ui/menus';
import { openReport } from './ops';
import { inputKind, usingPad } from './binds';
import { playerSettings } from './settings';

/** Spectating with a view that wants the mouse pointer out, for its lobby button (hud.ts reads it). */
export const spectateStatus = { pointer: false };

/**
 * Kill cam and spectating.
 *
 * Knocked out by another player: a moment on your own fall, then a 3-second replay of the last
 * moments through the attacker's eyes (their recorded view, with a ghost of you where you
 * were), then the camera swoops in to a close-up of the animal that got you, circling slowly
 * while it cheers, with their name.
 * Knocked out with nobody to blame, or still waiting after the kill cam (eliminated in survival,
 * or a long respawn), you spectate the players still in. Three views, swapped with F or Y:
 * follow one player (a click, tap or controller button moves to the next), free fly (WASD,
 * mouse, E up, Q down) and top-down over the player being watched. Everything ends when you
 * respawn.
 */

const player = Players.LocalPlayer;
const FONT = Enum.Font.FredokaOne;
/** Seconds watching your own knockout before the kill cam. */
const FALL_SECONDS = 1.1;
/** Seconds of your own fall before the replay starts. */
const REPLAY_AFTER = 0.5;
/** Seconds of replay through the attacker's eyes, and how often views are recorded for it. */
const REPLAY_SECONDS = 3;
const SAMPLE_HZ = 30;
/** Seconds of kill cam before switching to spectating, if you haven't respawned. */
const KILLCAM_SECONDS = 4;
const SWOOP_SECONDS = 0.7;
const BIND = 'KillCam';

type Mode = 'off' | 'replay' | 'kill' | 'spectate';
type View = 'follow' | 'free' | 'top';
const VIEWS: View[] = ['follow', 'free', 'top'];
const VIEW_NAME: Record<View, string> = { follow: 'FOLLOW VIEW', free: 'FREE FLY', top: 'TOP-DOWN VIEW' };
/** The views on offer: free fly needs keys or a stick, so a touch screen goes without it. */
const viewsNow = (): View[] => (inputKind() === 'touch' ? ['follow', 'top'] : VIEWS);
const viewAfter = (v: View): View => {
  const list = viewsNow();
  return list[(list.indexOf(v) + 1) % list.size()];
};
/** How to use a view, in the words of what the player is holding. */
function viewHint(v: View): string {
  const kind = inputKind();
  // A touch screen has the button for the next view, and no key to name.
  const nextUp = kind === 'touch' ? '' : `  ·  ${kind === 'pad' ? 'Y' : 'F'} for ${viewAfter(v) === 'free' ? 'free fly' : viewAfter(v) === 'top' ? 'top-down' : 'follow view'}`;
  if (v === 'free') return `${kind === 'pad' ? 'Sticks to fly and look' : 'WASD to fly, E up, Q down'}${nextUp}`;
  return `${kind === 'touch' ? 'Tap' : kind === 'pad' ? 'A' : 'Click'} to watch someone else${nextUp}`;
}

/** A recorded moment: where an animal's eyes were and where it looked. */
interface Sample {
  t: number;
  eye: Vector3;
  look: Vector3;
  root: CFrame;
}

/** The last few seconds of every animal, so the kill cam can replay them. */
const history = new Map<Player, Sample[]>();

function record(): void {
  const now = os.clock();
  for (const p of everyone()) {
    const c = p.Character;
    const root = c?.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
    if (!c || !root || !alive(c)) continue;
    let look: Vector3;
    const cam = Workspace.CurrentCamera;
    if (p === player && cam) look = cam.CFrame.LookVector;
    else {
      const pitch = (c.GetAttribute('AimPitch') as number | undefined) ?? 0;
      const flat = new Vector3(root.CFrame.LookVector.X, 0, root.CFrame.LookVector.Z);
      const f = flat.Magnitude > 1e-3 ? flat.Unit : new Vector3(0, 0, -1);
      look = f.mul(math.cos(pitch)).add(new Vector3(0, math.sin(pitch), 0));
    }
    const body = c.FindFirstChild('AnimalPart', true);
    const height = body && body.IsA('BasePart') ? body.Size.Y : 4;
    let list = history.get(p);
    if (!list) {
      list = [];
      history.set(p, list);
    }
    list.push({ t: now, eye: root.Position.add(new Vector3(0, height * 0.3 + 0.6, 0)), look, root: root.CFrame });
    while (list.size() > 0 && list[0].t < now - REPLAY_SECONDS - 1.5) list.shift();
  }
  for (const [p] of history) if (p.Parent === undefined) history.delete(p);
}

/** The recorded sample at a time, blended between the two around it. */
function sampleAt(list: Sample[], t: number): Sample | undefined {
  if (list.size() === 0) return undefined;
  if (t <= list[0].t) return list[0];
  for (let i = 1; i < list.size(); i++) {
    const b = list[i];
    if (b.t >= t) {
      const a = list[i - 1];
      const k = (t - a.t) / math.max(b.t - a.t, 1e-3);
      return { t, eye: a.eye.Lerp(b.eye, k), look: a.look.Lerp(b.look, k).Unit, root: a.root.Lerp(b.root, k) };
    }
  }
  return list[list.size() - 1];
}

/** A still, see-through copy of a body, to stand in for it in the replay. */
function ghostOf(character: Model): Model | undefined {
  const was = character.Archivable;
  character.Archivable = true;
  const copy = character.Clone();
  character.Archivable = was;
  if (!copy) return undefined;
  for (const d of copy.GetDescendants()) {
    if (d.IsA('BasePart')) {
      d.Anchored = true;
      d.CanCollide = false;
      d.CanQuery = false;
      d.CanTouch = false;
      d.LocalTransparencyModifier = 0;
    } else if (!d.IsA('DataModelMesh') && !d.IsA('Decal') && !d.IsA('SurfaceAppearance') && !d.IsA('Attachment'))
      d.Destroy();
  }
  const root = copy.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
  if (root) copy.PrimaryPart = root;
  const glow = new Instance('Highlight');
  glow.FillColor = Color3.fromRGB(255, 240, 200);
  glow.FillTransparency = 0.6;
  glow.OutlineColor = Color3.fromRGB(255, 255, 255);
  glow.DepthMode = Enum.HighlightDepthMode.AlwaysOnTop;
  glow.Parent = copy;
  return copy;
}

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
  const state = matchState();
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
  band.Size = new UDim2(1, 0, 0, 134);
  band.Position = new UDim2(0, 0, 1, -134);
  band.Parent = gui;
  const top = text(band, new UDim2(1, 0, 0, 28), new UDim2(0.5, 0, 0, 14), 22);
  const name = text(band, new UDim2(1, 0, 0, 44), new UDim2(0.5, 0, 0, 40), 40);
  const hint = text(band, new UDim2(1, 0, 0, 22), new UDim2(0.5, 0, 0, 84), 18);
  hint.TextColor3 = Color3.fromRGB(220, 220, 220);
  // The attacker's health left, as a small bar: the line that helps you next time (UI audit D41).
  const hpRow = new Instance('Frame');
  hpRow.BackgroundTransparency = 1;
  hpRow.AnchorPoint = new Vector2(0.5, 0);
  hpRow.Position = new UDim2(0.5, 0, 0, 110);
  hpRow.Size = UDim2.fromOffset(340, 14);
  hpRow.Visible = false;
  hpRow.Parent = band;
  const hpLabel = text(hpRow, UDim2.fromOffset(140, 14), UDim2.fromOffset(70, 0), 14);
  const hpTrack = new Instance('Frame');
  hpTrack.BackgroundColor3 = Color3.fromRGB(40, 30, 24);
  hpTrack.BorderSizePixel = 0;
  hpTrack.Position = UDim2.fromOffset(146, 2);
  hpTrack.Size = UDim2.fromOffset(190, 10);
  hpTrack.Parent = hpRow;
  new Instance('UICorner', hpTrack).CornerRadius = new UDim(0, 5);
  const hpFill = new Instance('Frame');
  hpFill.BorderSizePixel = 0;
  hpFill.Parent = hpTrack;
  new Instance('UICorner', hpFill).CornerRadius = new UDim(0, 5);

  // Out for good, or waiting a while: back to the lobby menu rather than watching to the end
  // (UX audit K2). On a controller the view (back) button does it.
  const leave = button(band, { Text: 'BACK TO LOBBY', Position: UDim2.fromOffset(24, 16), Size: UDim2.fromOffset(190, 38), Visible: false }, C.secondary);
  new Instance('UITextSizeConstraint', leave).MaxTextSize = 18;
  leave.Activated.Connect(() => backToLobby());
  // Report the animal you're watching (UX audit K19): real players only.
  const report = button(band, { Text: 'REPORT', Position: UDim2.fromOffset(224, 16), Size: UDim2.fromOffset(110, 38), Visible: false }, C.secondary);
  new Instance('UITextSizeConstraint', report).MaxTextSize = 18;
  // The views as a button, not only a key in small print (UX audit K10).
  const viewButton = button(band, { Text: 'CHANGE VIEW', Position: new UDim2(1, -244, 0, 16), Size: UDim2.fromOffset(220, 38), Visible: false }, C.secondary);
  new Instance('UITextSizeConstraint', viewButton).MaxTextSize = 18;
  viewButton.Activated.Connect(() => nextView());
  report.Activated.Connect(() => {
    if (watching && watching.GetAttribute('AI') !== true && watching !== player) openReport(watching);
  });
  // Friends are watched first (UX audit S12).
  const friendly = new Map<number, boolean>();
  const isFriend = (p: Player) => {
    if (!friendly.has(p.UserId)) {
      friendly.set(p.UserId, false);
      if (p.GetAttribute('AI') !== true)
        task.spawn(() => {
          const [ok, yes] = pcall(() => player.IsFriendsWithAsync(p.UserId as unknown as User));
          friendly.set(p.UserId, ok && yes === true);
        });
    }
    return friendly.get(p.UserId) === true;
  };
  /** How many are still in, for the spectator's header (UX audit K12). */
  const stillIn = () => {
    const n = everyone().filter((p) => alive(p.Character)).size();
    return n > 0 ? `  ·  ${n} LEFT` : '';
  };

  let mode: Mode = 'off';
  let session = 0;
  let watching: Player | undefined;
  let savedMode: Enum.CameraMode = Enum.CameraMode.Classic;
  let view: View = 'follow';
  let ghost: Model | undefined;
  let flyAt: CFrame | undefined;

  let sampleClock = 0;
  RunService.Heartbeat.Connect((dt) => {
    sampleClock += dt;
    if (sampleClock < 1 / SAMPLE_HZ) return;
    sampleClock = 0;
    record();
  });

  /** What got you and how much health the attacker had left (launch phase 4, item 77). */
  const how = () => {
    const w = player.GetAttribute('KnockedOutWeapon');
    const hp = player.GetAttribute('KnockedOutHealth');
    const bits: string[] = [];
    if (isWeaponId(w)) bits.push(`with the ${WEAPONS[w].displayName}`);
    else if (w === 'Melee') bits.push('with a bonk');
    else if (w === 'MudRush') bits.push('with a Mud Rush');
    if (typeIs(hp, 'number') && hp <= 0) bits.push('they went down too');
    return bits.join('  ·  ');
  };

  const show = (heading: string, who: Player, sub: string) => {
    top.Text = heading;
    name.Text = who.DisplayName;
    const team = who.GetAttribute('Team');
    const color = who.GetAttribute('Color');
    // Friend or foe, as on name tags and markers: the barn colour made a Blue Barn enemy blue
    // for a Red Barn player (playtest #186, seen again in the knockout caption).
    const mine = player.GetAttribute('Team');
    name.TextColor3 = typeIs(team, 'number') && team >= 0 && team < TEAM_COLORS.size()
      ? (typeIs(mine, 'number') && mine >= 0 ? sideColor(team === mine) : TEAM_COLORS[team])
      : typeIs(color, 'Color3') ? color : new Color3(1, 1, 1);
    hint.Text = sub;
    // Their health bar, for the knockout itself (not while spectating).
    const hp = player.GetAttribute('KnockedOutHealth');
    const max = who.Character?.FindFirstChildOfClass('Humanoid')?.MaxHealth ?? 100;
    hpRow.Visible = heading.find('KNOCKED OUT')[0] !== undefined && typeIs(hp, 'number') && hp > 0;
    if (typeIs(hp, 'number')) {
      const k = math.clamp(hp / math.max(1, max), 0, 1);
      hpFill.Size = UDim2.fromScale(k, 1);
      hpFill.BackgroundColor3 = k > 0.6 ? Color3.fromRGB(120, 200, 90) : k > 0.35 ? Color3.fromRGB(240, 190, 70) : Color3.fromRGB(220, 70, 50);
      hpLabel.Text = `THEIR HEALTH  ${hp}`;
    }
    gui.Enabled = true;
  };

  /** The line under the name, with how to skip (UX audit K3). */
  const withSkip = (line: string) => {
    const skip = UserInputService.TouchEnabled && !UserInputService.KeyboardEnabled ? 'Tap to skip' : usingPad() ? 'A to skip' : 'Space or click to skip';
    return line !== '' ? `${line}  ·  ${skip}` : skip;
  };

  const stop = () => {
    session++;
    leave.Visible = false;
    spectateStatus.pointer = false;
    RunService.UnbindFromRenderStep(BIND);
    gui.Enabled = false;
    watching = undefined;
    ghost?.Destroy();
    ghost = undefined;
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

  // Teammates first (launch phase 5, item 55): a side wiped out early watches its own still in.
  const others = () => {
    const mine = player.GetAttribute('Team');
    const list = everyone().filter((p) => p !== player && alive(p.Character));
    if (!typeIs(mine, 'number') || mine < 0) return list;
    const mates = list.filter((p) => p.GetAttribute('Team') === mine);
    const pool = mates.size() > 0 ? mates : list;
    // Friends at the front, so a fresh spectate starts on one.
    return [...pool.filter((p) => isFriend(p)), ...pool.filter((p) => !isFriend(p))];
  };

  const spectate = (advance: boolean) => {
    const list = others();
    if (list.size() === 0) {
      watching = undefined;
      gui.Enabled = false;
      return;
    }
    const i = watching ? list.indexOf(watching) : -1;
    watching = list[advance ? (i + 1) % list.size() : math.max(i, 0)];
    applyView();
  };

  /** Point the camera for the chosen spectator view. */
  let hintKind = inputKind();
  const nextView = () => {
    view = viewAfter(view);
    applyView();
  };
  const applyView = () => {
    const cam = Workspace.CurrentCamera;
    if (!cam) return;
    RunService.UnbindFromRenderStep(BIND);
    if (view === 'follow') {
      const h = watching?.Character?.FindFirstChildOfClass('Humanoid');
      cam.CameraType = Enum.CameraType.Custom;
      if (h) cam.CameraSubject = h;
    } else {
      cam.CameraType = Enum.CameraType.Scriptable;
      flyAt = cam.CFrame;
      let yaw = math.atan2(-cam.CFrame.LookVector.X, -cam.CFrame.LookVector.Z);
      let pitch = math.asin(math.clamp(cam.CFrame.LookVector.Y, -1, 1));
      RunService.BindToRenderStep(BIND, Enum.RenderPriority.Camera.Value + 2, (dt) => {
        if (view === 'free') {
          const d = UserInputService.GetMouseDelta();
          yaw -= d.X * 0.004;
          pitch = math.clamp(pitch - d.Y * 0.004, -1.4, 1.4);
          const rot = CFrame.fromOrientation(pitch, yaw, 0);
          const key = (k: Enum.KeyCode) => (UserInputService.IsKeyDown(k) ? 1 : 0);
          let move = rot.LookVector.mul(key(Enum.KeyCode.W) - key(Enum.KeyCode.S))
            .add(rot.RightVector.mul(key(Enum.KeyCode.D) - key(Enum.KeyCode.A)))
            .add(new Vector3(0, key(Enum.KeyCode.E) - key(Enum.KeyCode.Q), 0));
          // The left stick flies too.
          for (const s of UserInputService.GetGamepadState(Enum.UserInputType.Gamepad1)) {
            if (s.KeyCode === Enum.KeyCode.Thumbstick1 && s.Position.Magnitude > 0.15)
              move = move.add(rot.LookVector.mul(s.Position.Y)).add(rot.RightVector.mul(s.Position.X));
            if (s.KeyCode === Enum.KeyCode.Thumbstick2 && s.Position.Magnitude > 0.15) {
              yaw -= s.Position.X * dt * 2.5;
              pitch = math.clamp(pitch + s.Position.Y * dt * 2, -1.4, 1.4);
            }
          }
          const pos = (flyAt ?? cam.CFrame).Position.add(move.mul(60 * dt));
          flyAt = new CFrame(pos).mul(rot);
          cam.CFrame = flyAt;
        } else {
          const root = watching?.Character?.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
          const at = root ? root.Position : (flyAt ?? cam.CFrame).Position;
          const want = CFrame.lookAt(at.add(new Vector3(0, 150, 0.01)), at, new Vector3(0, 0, -1));
          cam.CFrame = cam.CFrame.Lerp(want, math.min(1, dt * 3));
        }
      });
    }
    if (view === 'free') {
      gui.Enabled = true;
      hpRow.Visible = false;
      top.Text = `SPECTATING  ·  ${VIEW_NAME.free}`;
      name.Text = 'Free fly';
      name.TextColor3 = new Color3(1, 1, 1);
      hint.Text = viewHint('free');
      // Which view is on, and the key that changes it, said plainly (UI audit D42).
    // The count is in the top bar already (playtest #116).
    } else if (watching) show(`SPECTATING  ·  ${VIEW_NAME[view]}${isFriend(watching) ? '  ·  FRIEND' : ''}`, watching, viewHint(view));
  };

  const startSpectating = () => {
    // The match is over: the end screen and victory camera take over, so no spectating. Nor in
    // the lobby menu.
    if (state.GetAttribute('phase') === 'ended' || player.GetAttribute('InLobby') === true) return;
    takeCamera();
    mode = 'spectate';
    watching = undefined;
    spectate(false);
    // Only when you're out for a while: in modes that respawn you're back in a few seconds.
    const back = player.GetAttribute('RespawnAt');
    const wait = typeIs(back, 'number') ? back - Workspace.GetServerTimeNow() : -1;
    leave.Visible = !(wait > 0 && wait <= 8);
    leave.Text = usingPad() ? 'BACK TO LOBBY (VIEW)' : 'BACK TO LOBBY';
  };

  /** The last moments through the attacker's eyes, then the close-up. */
  const replay = (killer: Player, mine: number, died: number) => {
    const cam = Workspace.CurrentCamera;
    const theirs = history.get(killer);
    if (!cam || !theirs || theirs.size() < 2) return false;
    // Coming back too soon to see it through: straight to the close-up instead (UX audit K4).
    const back = player.GetAttribute('RespawnAt');
    if (typeIs(back, 'number') && back - Workspace.GetServerTimeNow() < REPLAY_SECONDS + 1.5) return false;
    const mineList = history.get(player) ?? [];
    takeCamera();
    mode = 'replay';
    setCinematic(true);
    show('REPLAY  ·  KNOCKED OUT BY', killer, withSkip(how()));
    cam.CameraType = Enum.CameraType.Scriptable;
    const start = died - REPLAY_SECONDS;
    let t = 0;
    RunService.BindToRenderStep(BIND, Enum.RenderPriority.Camera.Value + 2, (dt) => {
      if (session !== mine) return;
      t = math.min(t + dt, REPLAY_SECONDS);
      const s = sampleAt(theirs, start + t);
      if (s) cam.CFrame = CFrame.lookAt(s.eye, s.eye.add(s.look));
      const me = sampleAt(mineList, start + t);
      if (ghost && me && ghost.PrimaryPart) ghost.PivotTo(me.root);
    });
    task.delay(REPLAY_SECONDS, () => {
      if (session !== mine || mode !== 'replay') return;
      ghost?.Destroy();
      ghost = undefined;
      if (alive(killer.Character)) killCam(killer, mine);
      else startSpectating();
    });
    return true;
  };

  const killCam = (killer: Player, mine: number) => {
    const target = killer.Character;
    const root = target?.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
    const cam = Workspace.CurrentCamera;
    if (!target || !root || !cam) return startSpectating();
    takeCamera();
    mode = 'kill';
    setCinematic(true);
    show('KNOCKED OUT BY', killer, withSkip(how()));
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
      // Reduced motion: a cut to a still close-up, no swoop or circling (UX audit C22).
      const calm = playerSettings().motion !== 'full';
      if (calm) {
        const still = CFrame.Angles(0, math.rad(-30), 0).VectorToWorldSpace(face);
        cam.CFrame = CFrame.lookAt(focus.add(still.mul(height * 1.25 + 3)).add(new Vector3(0, height * 0.1, 0)), focus);
        return;
      }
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
    const died = os.clock();
    // Copy the body now, before it falls apart, to stand in for you in the replay.
    const copy = ghostOf(character);
    task.delay(REPLAY_AFTER, () => {
      if (session !== mine || (alive(player.Character) && player.Character !== character)) {
        copy?.Destroy();
        return;
      }
      const by = player.GetAttribute('KnockedOutBy');
      const killer = typeIs(by, 'number') ? playerById(by) : undefined;
      if (killer && killer !== player) {
        ghost = copy;
        if (ghost) ghost.Parent = Workspace.CurrentCamera;
        if (replay(killer, mine, died)) return;
        ghost?.Destroy();
        ghost = undefined;
      } else copy?.Destroy();
      task.delay(FALL_SECONDS - REPLAY_AFTER, () => {
        if (session !== mine) return;
        if (killer && killer !== player && alive(killer.Character)) killCam(killer, mine);
        else startSpectating();
      });
    });
  };

  const watchCharacter = (character: Model) => {
    stop();
    const h = character.WaitForChild('Humanoid', 10) as Humanoid | undefined;
    h?.Died.Connect(() => onDied(character));
  };
  player.CharacterAdded.Connect(watchCharacter);
  // A match ending while you're out: drop the spectate view and its banner, so they don't show
  // through the winners podium (found in QA, Dec 2026).
  state.GetAttributeChangedSignal('phase').Connect(() => {
    if (state.GetAttribute('phase') === 'ended' && mode !== 'off') stop();
  });
  if (player.Character) task.spawn(watchCharacter, player.Character);

  // Survival: joining or being eliminated with no character to come back to.
  player.CharacterRemoving.Connect(() => {
    task.delay(FALL_SECONDS + 0.5, () => {
      if (mode === 'off' && !alive(player.Character)) startSpectating();
    });
  });

  // Back in the lobby menu: no more kill cam or spectating.
  player.GetAttributeChangedSignal('InLobby').Connect(() => {
    if (player.GetAttribute('InLobby') === true) {
      if (mode !== 'off') stop();
      return;
    }
    // Pressed WATCH on a battle royale under way: nothing to spawn as, so watch it (UX audit L19).
    task.delay(2, () => {
      if (mode === 'off' && !alive(player.Character) && state.GetAttribute('phase') === 'live' && player.GetAttribute('InLobby') !== true) startSpectating();
    });
  });

  UserInputService.InputBegan.Connect((input, processed) => {
    // Skip the replay or close-up (UX audit K3).
    if (!processed && (mode === 'replay' || mode === 'kill')) {
      const t = input.UserInputType;
      if (input.KeyCode === Enum.KeyCode.Space || input.KeyCode === Enum.KeyCode.Return || input.KeyCode === Enum.KeyCode.ButtonA || t === Enum.UserInputType.MouseButton1 || t === Enum.UserInputType.Touch) {
        ghost?.Destroy();
        ghost = undefined;
        session++;
        RunService.UnbindFromRenderStep(BIND);
        setCinematic(false);
        startSpectating();
      }
      return;
    }
    if (mode === 'spectate' && input.KeyCode === Enum.KeyCode.ButtonSelect) return backToLobby();
    if (processed || mode !== 'spectate') return;
    if (input.KeyCode === Enum.KeyCode.F || input.KeyCode === Enum.KeyCode.ButtonY) {
      nextView();
      return;
    }
    if (view === 'free') return;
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
    // The pointer is out while spectating (for the lobby button), except in free fly, which looks with the mouse.
    spectateStatus.pointer = mode === 'spectate' && view !== 'free' && leave.Visible;
    report.Visible = mode === 'spectate' && view !== 'free' && watching !== undefined && watching.GetAttribute('AI') !== true;
    viewButton.Visible = mode === 'spectate';
    const kind = inputKind();
    if (viewButton.Visible) viewButton.Text = `${VIEW_NAME[viewAfter(view)]}${kind === 'touch' ? '' : kind === 'pad' ? ' (Y)' : ' (F)'}`;
    // Picked up a controller, or put it down: the hint follows.
    if (kind !== hintKind) {
      hintKind = kind;
      if (mode === 'spectate') hint.Text = viewHint(view);
    }
    if (mode === 'spectate' && view !== 'free' && (!watching || !alive(watching.Character))) spectate(true);
  });
}
