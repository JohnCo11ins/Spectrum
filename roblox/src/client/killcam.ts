import { Players, RunService, UserInputService, Workspace } from '@rbxts/services';
import { matchState, remote, TEAM_COLORS } from 'shared/net';
import type { FightRow } from 'shared/fights';
import { cheer } from './animals';
import { setCinematic } from './sky';
import { everyone, playerById } from 'shared/roster';
import { isWeaponId, WEAPONS, type WeaponId } from 'shared/weapons';
import { C, LAYER, TYPE, body, button, corner, guiOf, healthColor, make, plate, screen, sideColor, slideIn, title } from './ui/style';
import { bar } from './ui/kit';
import { drawIcon } from './ui/draw';
import { animalIcon, weaponSilhouette } from './ui/icons';
import { heroPortrait } from './ui/portrait';
import type { WatchedArms } from './ui/vitals';
import { cardFrame } from './cosmetics/cards';
import { Replay, takeClip } from './replay';
import { heroOf } from './showstage';
import { backToLobby } from './ui/menus';
import { openReport } from './ops';
import { inputKind, usingPad } from './binds';
import { playerSettings } from './settings';
import { onFootNow } from './foot';

/** Spectating with a view that wants the mouse pointer out, for its lobby button (hud.ts reads it). */
/** `film`: the kill cam's replay or close-up has the screen, and A skips it. */
export const spectateStatus: { pointer: boolean; film: boolean; watching?: Player; arms?: WatchedArms } = { pointer: false, film: false };

/**
 * Kill cam and spectating.
 *
 * Knocked out by another player: a moment on your own fall, then a replay of the last moments
 * through the attacker's eyes with their shots (client/replay.ts; only the final shot where you're
 * back in a few seconds), then the camera swoops in to a close-up of the animal that got you,
 * circling slowly while it cheers. Who it was is on a plate at the foot, and everything that hurt
 * you on a card at the side.
 * Knocked out with nobody to blame, or still waiting after the kill cam (eliminated in survival,
 * or a long respawn), you spectate the players still in. Three views, swapped with F or Y:
 * follow one player (next and previous on the mouse buttons, the shoulders or a swipe, or anyone from
 * the list; their health and ammo are on the match screen as if they were yours), free fly (WASD,
 * mouse, E up, Q down) and top-down over the player being watched. Everything ends when you
 * respawn.
 */

const player = Players.LocalPlayer;
/** Seconds watching your own knockout before a close-up, when there is no replay. */
const FALL_SECONDS = 1.1;
/** Seconds of replay, in full and where you're back too soon for that, and how much of it is after the knockout. */
const REPLAY_SECONDS = 3.4;
const SHORT_SECONDS = 2;
const REPLAY_TAIL = 0.45;
/** Seconds of kill cam before switching to spectating, if you haven't respawned. */
const KILLCAM_SECONDS = 4;
const PLATE_W = 560;
const SIDE_W = 310;
const ROLL_W = 220;
const ROLL_ROWS = 8;
const SWOOP_SECONDS = 0.7;
const BIND = 'KillCam';

type Mode = 'off' | 'replay' | 'kill' | 'spectate';
type View = 'follow' | 'free' | 'top';
const VIEWS: View[] = ['follow', 'free', 'top'];
const VIEW_NAME: Record<View, string> = { follow: 'FOLLOW VIEW', free: 'FREE FLY', top: 'TOP-DOWN VIEW' };
/** The views on offer: free fly needs keys or a stick, so a touch screen goes without it. */
const viewsNow = (): View[] => (onFootNow() ? ['follow'] : inputKind() === 'touch' ? ['follow', 'top'] : VIEWS);
const viewAfter = (v: View): View => {
  const list = viewsNow();
  return list[(list.indexOf(v) + 1) % list.size()];
};
/** How to use a view, in the words of what the player is holding. */
function viewHint(v: View): string {
  const kind = inputKind();
  // A touch screen has the button for the next view, and no key to name.
  const nextUp = kind === 'touch' || onFootNow() ? '' : `  ·  ${kind === 'pad' ? 'Y' : 'F'} for ${viewAfter(v) === 'free' ? 'free fly' : viewAfter(v) === 'top' ? 'top-down' : 'follow view'}`;
  if (v === 'free') return `${kind === 'pad' ? 'Sticks to fly and look' : 'WASD to fly, E up, Q down'}${nextUp}`;
  return `${kind === 'touch' ? 'Tap or swipe for someone else' : kind === 'pad' ? 'RB and LB for next and back' : 'Click for the next, right click to go back'}${nextUp}`;
}

function alive(c: Model | undefined): c is Model {
  const h = c?.FindFirstChildOfClass('Humanoid');
  return c !== undefined && c.Parent !== undefined && h !== undefined && h.Health > 0;
}

/** The weapon that did it, in words: one of ours, or a bonk or a charge. */
function weaponWords(w: unknown): string {
  return isWeaponId(w) ? WEAPONS[w].displayName : w === 'Melee' ? 'Bonk' : w === 'MudRush' ? 'Mud Rush' : '';
}

export function startKillCam(): void {
  const state = matchState();
  const canvas = screen('KillCam', LAYER.killcam);
  const gui = guiOf(canvas);
  gui.Enabled = false;
  // Who it is, on one of the house's dark plates (AAA audit 8.9): their hero's face, their name on
  // the card they chose, the weapon, and what they had left.
  const band = plate(canvas, { AnchorPoint: new Vector2(0.5, 1), Position: new UDim2(0.5, 0, 1, -18), Size: UDim2.fromOffset(PLATE_W, 124) }, C.hay);
  const faceAt = make('Frame', { BackgroundTransparency: 1, Position: UDim2.fromOffset(18, 16), Size: UDim2.fromOffset(92, 92), ZIndex: 3 }, band);
  const top = title(band, { Position: UDim2.fromOffset(122, 10), Size: UDim2.fromOffset(PLATE_W - 140, 20), TextColor3: C.hay, TextXAlignment: Enum.TextXAlignment.Left, ZIndex: 3 });
  const cardAt = make('Frame', { BackgroundTransparency: 1, Position: UDim2.fromOffset(122, 34), Size: UDim2.fromOffset(260, 42), ZIndex: 3 }, band);
  const name = title(band, { Position: UDim2.fromOffset(134, 41), Size: UDim2.fromOffset(236, 28), TextXAlignment: Enum.TextXAlignment.Left, TextStrokeTransparency: 0, ZIndex: 6 });
  const armsAt = make('Frame', { BackgroundTransparency: 1, Position: UDim2.fromOffset(394, 30), Size: UDim2.fromOffset(PLATE_W - 410, 48), ZIndex: 3 }, band);
  const hint = body(band, { Position: UDim2.fromOffset(122, 96), Size: UDim2.fromOffset(PLATE_W - 140, 18), TextColor3: C.muted, TextXAlignment: Enum.TextXAlignment.Left, ZIndex: 3 });
  // The attacker's health left, as a small bar: the line that helps you next time (UI audit D41).
  const hpRow = make('Frame', { BackgroundTransparency: 1, Position: UDim2.fromOffset(122, 80), Size: UDim2.fromOffset(PLATE_W - 140, 14), Visible: false, ZIndex: 3 }, band);
  const hpLabel = title(hpRow, { Size: UDim2.fromOffset(134, 14), TextXAlignment: Enum.TextXAlignment.Left, ZIndex: 3 });
  const hpBar = bar(hpRow, { Position: UDim2.fromOffset(140, 2), Size: new UDim2(1, -140, 0, 10), ZIndex: 3 });
  // "REPLAY" with a red light, up in the corner, so nobody takes it for the live match.
  const mark = make('Frame', { BackgroundColor3: C.pill, BackgroundTransparency: 0.15, BorderSizePixel: 0, AnchorPoint: new Vector2(0.5, 0), Position: new UDim2(0.5, 0, 0, 92), Size: UDim2.fromOffset(124, 36), Visible: false }, canvas);
  corner(mark, 10);
  const light = make('Frame', { BackgroundColor3: C.bad, BorderSizePixel: 0, Position: UDim2.fromOffset(12, 12), Size: UDim2.fromOffset(12, 12) }, mark);
  corner(light, 6);
  title(mark, { Text: 'REPLAY', Position: UDim2.fromOffset(32, 7), Size: UDim2.fromOffset(84, 22), TextXAlignment: Enum.TextXAlignment.Left });
  // Where they were aiming: a crosshair in the middle of the whole view (8.8).
  const whole = make('ScreenGui', { Name: 'KillCamAim', ResetOnSpawn: false, IgnoreGuiInset: true, ScreenInsets: Enum.ScreenInsets.None, DisplayOrder: LAYER.killcam, Enabled: false }, gui.Parent);
  const aim = make('Frame', { BackgroundTransparency: 1, AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.5), Size: UDim2.fromOffset(40, 40) }, whole);
  drawIcon(aim, 'crosshair', 36, C.light);

  // Out for good, or waiting a while: back to the lobby menu rather than watching to the end
  // (UX audit K2). On a controller the view (back) button does it.
  const row = make('Frame', { BackgroundTransparency: 1, AnchorPoint: new Vector2(0.5, 1), Position: new UDim2(0.5, 0, 1, -150), Size: UDim2.fromOffset(PLATE_W, 38) }, canvas);
  make('UIListLayout', { FillDirection: Enum.FillDirection.Horizontal, HorizontalAlignment: Enum.HorizontalAlignment.Center, Padding: new UDim(0, 8), SortOrder: Enum.SortOrder.LayoutOrder }, row);
  const small = (text: string, width: number, order: number) => {
    const b = button(row, { Text: text, LayoutOrder: order, Size: UDim2.fromOffset(width, 38), Visible: false }, C.secondary);
    make('UITextSizeConstraint', { MaxTextSize: 17 }, b);
    return b;
  };
  const leave = small('BACK TO LOBBY', 170, 1);
  leave.Activated.Connect(() => backToLobby());
  // Either way through the players still in (AAA audit 8.11).
  const prevButton = small('‹  BACK', 92, 2);
  const nextButton = small('NEXT  ›', 92, 3);
  prevButton.Activated.Connect(() => spectate(-1));
  nextButton.Activated.Connect(() => spectate(1));
  // The views as a button, not only a key in small print (UX audit K10).
  const viewButton = small('CHANGE VIEW', 180, 4);
  viewButton.Activated.Connect(() => nextView());
  // Report the animal you're watching (UX audit K19): real players only.
  const report = small('REPORT', 96, 5);
  report.Activated.Connect(() => {
    if (watching && watching.GetAttribute('AI') !== true && watching !== player) openReport(watching);
  });

  // Who hurt you and what you did back (AAA audit 8.10), until you're up again or watching someone.
  const recap = plate(canvas, { AnchorPoint: new Vector2(1, 0.5), Position: new UDim2(1, -16, 0.5, -20), Size: UDim2.fromOffset(SIDE_W, 120), Visible: false }, C.bad);
  let recapRows: FightRow[] = [];
  let recapAt = 0;
  let rollAt = 0;
  remote('Recap').OnClientEvent.Connect((rows: unknown) => {
    if (!typeIs(rows, 'table')) return;
    recapRows = rows as FightRow[];
    if (mode === 'off' || mode === 'spectate') return;
    showRecap();
  });
  const showRecap = () => {
    for (const c of recap.GetChildren()) if (c.Name === 'Line') c.Destroy();
    recap.Visible = recapRows.size() > 0;
    if (!recap.Visible) return;
    recap.Size = UDim2.fromOffset(SIDE_W, 46 + recapRows.size() * 58);
    title(recap, { Name: 'Line', Text: 'WHAT GOT YOU', Position: UDim2.fromOffset(18, 10), Size: UDim2.fromOffset(SIDE_W - 36, 22), TextColor3: C.hay, TextXAlignment: Enum.TextXAlignment.Left, ZIndex: 3 });
    recapRows.forEach((r, i) => {
      const who = playerById(r.who);
      const f = make('Frame', { Name: 'Line', BackgroundColor3: C.dark, BackgroundTransparency: 0.55, BorderSizePixel: 0, Position: UDim2.fromOffset(14, 38 + i * 58), Size: UDim2.fromOffset(SIDE_W - 26, 52), ZIndex: 3 }, recap);
      corner(f, 9);
      const face = animalIcon(who ? heroOf(who) : 'Chicken', 38, f, who ? nameTint(who) : C.creamDark);
      face.Position = UDim2.fromOffset(7, 7);
      title(f, { Text: who ? who.DisplayName : 'Someone', Position: UDim2.fromOffset(54, 6), Size: UDim2.fromOffset(SIDE_W - 160, 18), TextScaled: false, TextSize: TYPE.body, TextTruncate: Enum.TextTruncate.AtEnd, TextXAlignment: Enum.TextXAlignment.Left, TextColor3: who ? nameTint(who) : C.light, ZIndex: 4 });
      const main = weaponWords(r.weapon);
      const how = main !== '' && r.kinds > 1 ? `${main} + ${r.kinds - 1}` : main;
      body(f, { Text: `${how !== '' ? `${how}  ·  ` : ''}${r.hits} hit${r.hits === 1 ? '' : 's'}`, Position: UDim2.fromOffset(54, 27), Size: UDim2.fromOffset(SIDE_W - 150, 17), TextScaled: false, TextSize: TYPE.small, TextTruncate: Enum.TextTruncate.AtEnd, TextXAlignment: Enum.TextXAlignment.Left, TextColor3: C.cream, ZIndex: 4 });
      title(f, { Text: `-${r.damage}`, AnchorPoint: new Vector2(1, 0), Position: new UDim2(1, -10, 0, 5), Size: UDim2.fromOffset(80, 20), TextXAlignment: Enum.TextXAlignment.Right, TextColor3: C.bad.Lerp(C.light, 0.3), ZIndex: 4 });
      body(f, { Text: r.back > 0 ? `you did ${r.back}` : 'you did none', AnchorPoint: new Vector2(1, 0), Position: new UDim2(1, -10, 0, 28), Size: UDim2.fromOffset(90, 16), TextScaled: false, TextSize: TYPE.small, TextXAlignment: Enum.TextXAlignment.Right, TextColor3: r.back > 0 ? C.good : C.muted, ZIndex: 4 });
    });
    recapAt = os.clock();
    slideIn(recap, 'right');
  };

  // Everyone still in, to watch any of them with one press (AAA audit 8.11).
  const roll = plate(canvas, { AnchorPoint: new Vector2(1, 0.5), Position: new UDim2(1, -16, 0.5, -20), Size: UDim2.fromOffset(ROLL_W, 100), Visible: false }, undefined);
  let rollKey = '';
  const showRoll = () => {
    const on = mode === 'spectate' && view !== 'free' && !recap.Visible;
    const list = on ? others() : [];
    roll.Visible = on && list.size() > 1;
    if (!roll.Visible) return;
    const at = watching ? math.max(0, list.indexOf(watching)) : 0;
    const from = math.clamp(at - 3, 0, math.max(0, list.size() - ROLL_ROWS));
    const shown = list.filter((_, i) => i >= from && i < from + ROLL_ROWS);
    const key = `${shown.map((p) => p.UserId).join(',')}|${watching?.UserId}|${list.size()}`;
    if (key === rollKey) return;
    rollKey = key;
    for (const c of roll.GetChildren()) if (c.Name === 'Line') c.Destroy();
    roll.Size = UDim2.fromOffset(ROLL_W, 46 + shown.size() * 34);
    title(roll, { Name: 'Line', Text: `STILL IN: ${list.size()}`, Position: UDim2.fromOffset(16, 10), Size: UDim2.fromOffset(ROLL_W - 32, 20), TextColor3: C.hay, TextXAlignment: Enum.TextXAlignment.Left, ZIndex: 3 });
    shown.forEach((p, i) => {
      const now = p === watching;
      const b = make('TextButton', { Name: 'Line', Text: '', AutoButtonColor: true, BackgroundColor3: now ? C.hay : C.dark, BackgroundTransparency: now ? 0.1 : 0.55, BorderSizePixel: 0, Position: UDim2.fromOffset(12, 38 + i * 34), Size: UDim2.fromOffset(ROLL_W - 24, 30), ZIndex: 3 }, roll);
      corner(b, 8);
      const face = animalIcon(heroOf(p), 24, b);
      face.Position = UDim2.fromOffset(4, 3);
      title(b, { Text: p.DisplayName, Position: UDim2.fromOffset(34, 6), Size: new UDim2(1, -42, 0, 18), TextScaled: false, TextSize: TYPE.body, TextTruncate: Enum.TextTruncate.AtEnd, TextXAlignment: Enum.TextXAlignment.Left, TextColor3: now ? C.dark : nameTint(p), TextStrokeTransparency: now ? 1 : 0.3, ZIndex: 4 });
      b.Activated.Connect(() => {
        watching = p;
        applyView();
      });
    });
  };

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
  let mode: Mode = 'off';
  let session = 0;
  let watching: Player | undefined;
  let savedMode: Enum.CameraMode = Enum.CameraMode.Classic;
  let view: View = 'follow';
  let film: Replay | undefined;
  let flyAt: CFrame | undefined;
  /** Who the server is telling us about. */
  let told = 0;
  const watchRemote = remote('Watch');
  const tell = () => {
    const id = mode === 'spectate' && view !== 'free' && watching ? watching.UserId : 0;
    spectateStatus.watching = id !== 0 ? watching : undefined;
    if (id === told) return;
    told = id;
    spectateStatus.arms = undefined;
    watchRemote.FireServer(id);
  };
  // What they carry and have left, for the match screen to draw as if it were yours (8.12).
  watchRemote.OnClientEvent.Connect((id: unknown, slots: unknown, left: unknown, reloading: unknown) => {
    if (id !== told || !typeIs(slots, 'table') || !typeIs(left, 'table')) return;
    const ammo = new Map<WeaponId, number>();
    (slots as WeaponId[]).forEach((w, i) => ammo.set(w, (left as number[])[i] ?? 0));
    const was = spectateStatus.arms;
    const busy = isWeaponId(reloading) ? reloading : undefined;
    spectateStatus.arms = {
      slots: slots as WeaponId[], ammo, reloading: busy,
      reloadAt: busy !== undefined && was?.reloading === busy ? was.reloadAt : os.clock(),
    };
  });

  // Friend or foe, as on name tags and markers: the barn colour made a Blue Barn enemy blue
  // for a Red Barn player (playtest #186, seen again in the knockout caption).
  const nameTint = (who: Player): Color3 => {
    const team = who.GetAttribute('Team');
    const color = who.GetAttribute('Color');
    const mine = player.GetAttribute('Team');
    if (typeIs(team, 'number') && team >= 0 && team < TEAM_COLORS.size()) return (typeIs(mine, 'number') && mine >= 0 ? sideColor(team === mine) : TEAM_COLORS[team]).Lerp(C.light, 0.25);
    return typeIs(color, 'Color3') ? color.Lerp(C.light, 0.25) : C.light;
  };

  let shownFor = '';
  const show = (heading: string, who: Player, sub: string, arms: unknown) => {
    top.Text = heading;
    name.Text = who.DisplayName;
    name.TextColor3 = nameTint(who);
    hint.Text = sub;
    const down = mode !== 'spectate';
    const key = `${who.UserId}:${heroOf(who)}:${down ? tostring(arms) : ''}`;
    if (key !== shownFor) {
      shownFor = key;
      faceAt.ClearAllChildren();
      heroPortrait(heroOf(who), 92, faceAt, nameTint(who), true);
      cardAt.ClearAllChildren();
      const card = who.GetAttribute('Cos_card');
      corner(cardFrame(cardAt, typeIs(card, 'string') ? card : undefined, { Size: UDim2.fromScale(1, 1), ZIndex: 4 }), 8);
      armsAt.ClearAllChildren();
      const words = down ? weaponWords(arms) : '';
      if (down && isWeaponId(arms)) weaponSilhouette(arms, 110, 32, armsAt, C.cream);
      if (words !== '') title(armsAt, { Text: words, Position: UDim2.fromOffset(0, 32), Size: new UDim2(1, 0, 0, 16), TextScaled: false, TextSize: TYPE.small, TextXAlignment: Enum.TextXAlignment.Left, TextColor3: C.cream, ZIndex: 4 });
    }
    // Their health bar, for the knockout itself (while spectating the match screen shows it).
    const hp = player.GetAttribute('KnockedOutHealth');
    const max = who.Character?.FindFirstChildOfClass('Humanoid')?.MaxHealth ?? 100;
    hpRow.Visible = down && typeIs(hp, 'number');
    if (typeIs(hp, 'number')) {
      const k = math.clamp(hp / math.max(1, max), 0, 1);
      hpBar.set(k);
      hpBar.fill.BackgroundColor3 = healthColor(k);
      hpLabel.Text = hp > 0 ? `${math.ceil(hp)} HEALTH LEFT` : 'WENT DOWN TOO';
    }
    gui.Enabled = true;
  };

  /** The line under the name, with how to skip (UX audit K3). */
  const withSkip = (line: string) => {
    const skip = UserInputService.TouchEnabled && !UserInputService.KeyboardEnabled ? 'Tap to skip' : usingPad() ? 'A to skip' : 'Space or click to skip';
    return line !== '' ? `${line}  ·  ${skip}` : skip;
  };
  const endFilm = () => {
    film?.destroy();
    film = undefined;
    mark.Visible = false;
    whole.Enabled = false;
  };

  const stop = () => {
    session++;
    leave.Visible = false;
    spectateStatus.pointer = false;
    RunService.UnbindFromRenderStep(BIND);
    gui.Enabled = false;
    watching = undefined;
    endFilm();
    recap.Visible = false;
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
    tell();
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
    // One life a round: nobody watches the other side and tells.
    if (onFootNow()) return mates;
    const pool = mates.size() > 0 ? mates : list;
    // Friends at the front, so a fresh spectate starts on one.
    return [...pool.filter((p) => isFriend(p)), ...pool.filter((p) => !isFriend(p))];
  };

  /** Watch someone: 1 the next one along, -1 the one before, 0 whoever it was. */
  const spectate = (by: number) => {
    const list = others();
    if (list.size() === 0) {
      watching = undefined;
      tell();
      gui.Enabled = false;
      return;
    }
    const i = watching ? list.indexOf(watching) : -1;
    const n = list.size();
    watching = list[i < 0 ? 0 : (i + by + n) % n];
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
    tell();
    cardAt.Visible = view !== 'free';
    faceAt.Visible = view !== 'free';
    if (view === 'free') {
      gui.Enabled = true;
      hpRow.Visible = false;
      top.Text = `SPECTATING  ·  ${VIEW_NAME.free}`;
      name.Text = 'Free fly';
      name.TextColor3 = new Color3(1, 1, 1);
      hint.Text = viewHint('free');
      // Which view is on, and the key that changes it, said plainly (UI audit D42).
    // The count is in the top bar already (playtest #116).
    } else if (watching) show(`SPECTATING  ·  ${VIEW_NAME[view]}${isFriend(watching) ? '  ·  FRIEND' : ''}`, watching, viewHint(view), undefined);
  };

  const startSpectating = () => {
    // The match is over: the end screen and victory camera take over, so no spectating. Nor in
    // the lobby menu.
    if (state.GetAttribute('phase') === 'ended' || player.GetAttribute('InLobby') === true) return;
    takeCamera();
    mode = 'spectate';
    watching = undefined;
    if (onFootNow()) {
      view = 'follow';
      // Out of their own eyes, or the camera sits inside the teammate's head.
      player.CameraMinZoomDistance = 12;
      task.defer(() => (player.CameraMinZoomDistance = 0.5));
    }
    // The close-up's soft focus is not for watching a fight.
    setCinematic(false);
    endFilm();
    spectate(0);
    // No replay in Bad Egg, so the card of who got you comes up over your teammate's view.
    if (onFootNow() && recapRows.size() > 0) showRecap();
    // Only when you're out for a while: in modes that respawn you're back in a few seconds.
    const back = player.GetAttribute('RespawnAt');
    const wait = typeIs(back, 'number') ? back - Workspace.GetServerTimeNow() : -1;
    leave.Visible = !(wait > 0 && wait <= 8);
    leave.Text = usingPad() ? 'BACK TO LOBBY (VIEW)' : 'BACK TO LOBBY';
  };

  /** Seconds until you're back, or a long time if you aren't coming back. */
  const untilBack = () => {
    const back = player.GetAttribute('RespawnAt');
    const left = typeIs(back, 'number') ? back - Workspace.GetServerTimeNow() : -1;
    return left > 0 ? left : math.huge;
  };

  /**
   * The last moments through the attacker's eyes, with their shots (AAA audit 8.8), then the
   * close-up. In modes that bring you back in three or four seconds it is the final shot only (8.7),
   * and it never holds you up: being back ends it.
   */
  const replay = (killer: Player, mine: number, died: number) => {
    const cam = Workspace.CurrentCamera;
    const room = untilBack() - 0.2;
    const length = room >= REPLAY_SECONDS + 1 ? REPLAY_SECONDS : math.min(SHORT_SECONDS, room);
    if (!cam || length < 1.1) return false;
    const clip = takeClip(died + REPLAY_TAIL - length, died + REPLAY_TAIL);
    if (!clip.tracks.has(killer.UserId)) return false;
    takeCamera();
    mode = 'replay';
    show('KNOCKED OUT BY', killer, withSkip(''), player.GetAttribute('KnockedOutWeapon'));
    showRecap();
    mark.Visible = true;
    whole.Enabled = true;
    const reel = new Replay({ clip, star: killer.UserId, with: [player.UserId], view: 'eyes' });
    film = reel;
    RunService.BindToRenderStep(BIND, Enum.RenderPriority.Camera.Value + 2, (dt) => {
      if (session !== mine || film !== reel) return;
      light.BackgroundTransparency = math.sin(os.clock() * 6) > 0 ? 0 : 0.7;
      if (reel.step(dt, cam)) return;
      RunService.UnbindFromRenderStep(BIND);
      endFilm();
      // Nearly back: no time for a close-up worth looking at, so stay where they were.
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
    show('KNOCKED OUT BY', killer, withSkip(''), player.GetAttribute('KnockedOutWeapon'));
    if (!recap.Visible) showRecap();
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
      const calm = playerSettings().tilt !== 'full';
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
    recapRows = [];
    const mine = session;
    const died = Workspace.GetServerTimeNow();
    // Once the fall itself has been recorded.
    task.delay(REPLAY_TAIL + 0.1, () => {
      if (session !== mine || (alive(player.Character) && player.Character !== character)) return;
      if (state.GetAttribute('phase') === 'ended') return;
      const by = player.GetAttribute('KnockedOutBy');
      const killer = typeIs(by, 'number') ? playerById(by) : undefined;
      const foot = onFootNow();
      if (!foot && killer && killer !== player && replay(killer, mine, died)) return;
      task.delay(FALL_SECONDS - REPLAY_TAIL, () => {
        if (session !== mine) return;
        if (!foot && killer && killer !== player && alive(killer.Character)) killCam(killer, mine);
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
        session++;
        RunService.UnbindFromRenderStep(BIND);
        endFilm();
        setCinematic(false);
        startSpectating();
      }
      return;
    }
    if (mode === 'spectate' && input.KeyCode === Enum.KeyCode.ButtonSelect) return backToLobby();
    if (processed || mode !== 'spectate') return;
    if (input.KeyCode === Enum.KeyCode.F || input.KeyCode === Enum.KeyCode.ButtonY) {
      if (!onFootNow()) nextView();
      return;
    }
    if (view === 'free') return;
    const t = input.UserInputType;
    const key = input.KeyCode;
    // Forward and back: both mouse buttons, both shoulders, A (AAA audit 8.11).
    if (t === Enum.UserInputType.MouseButton1 || key === Enum.KeyCode.ButtonR1 || key === Enum.KeyCode.ButtonA) spectate(1);
    else if (t === Enum.UserInputType.MouseButton2 || key === Enum.KeyCode.ButtonL1) spectate(-1);
    else if (t === Enum.UserInputType.Touch) swipeFrom = input.Position;
  });
  // A tap or a swipe left goes on to the next one; a swipe right goes back.
  let swipeFrom: Vector3 | undefined;
  UserInputService.InputEnded.Connect((input) => {
    if (input.UserInputType !== Enum.UserInputType.Touch || !swipeFrom) return;
    const by = input.Position.X - swipeFrom.X;
    swipeFrom = undefined;
    if (mode === 'spectate' && view !== 'free') spectate(by > 60 ? -1 : 1);
  });

  // Keep spectating sensible: if the animal being watched goes down, move on.
  RunService.Heartbeat.Connect(() => {
    // The pointer is out while spectating (for the lobby button), except in free fly, which looks with the mouse.
    spectateStatus.pointer = mode === 'spectate' && view !== 'free' && leave.Visible;
    spectateStatus.film = mode === 'replay' || mode === 'kill';
    report.Visible = mode === 'spectate' && view !== 'free' && watching !== undefined && watching.GetAttribute('AI') !== true;
    viewButton.Visible = mode === 'spectate' && !onFootNow();
    const many = mode === 'spectate' && view !== 'free' && others().size() > 1;
    prevButton.Visible = many;
    nextButton.Visible = many;
    // The damage summary stays until you're back, or a while into watching someone else.
    if (recap.Visible && mode === 'spectate' && untilBack() > 10 && os.clock() - recapAt > 7) recap.Visible = false;
    if (os.clock() >= rollAt) {
      rollAt = os.clock() + 0.25;
      showRoll();
    }
    const kind = inputKind();
    if (viewButton.Visible) viewButton.Text = `${VIEW_NAME[viewAfter(view)]}${kind === 'touch' ? '' : kind === 'pad' ? ' (Y)' : ' (F)'}`;
    // Picked up a controller, or put it down: the hint follows.
    if (kind !== hintKind) {
      hintKind = kind;
      if (mode === 'spectate') hint.Text = viewHint(view);
    }
    if (mode === 'spectate' && view !== 'free' && (!watching || !alive(watching.Character))) spectate(1);
  });
}
