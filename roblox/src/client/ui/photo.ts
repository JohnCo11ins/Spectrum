import { PHONE_ROOM } from 'shared/uifit';
import { cornerButtons, customStatus, lockerStatus, settingsStatus } from './menus';
import { CaptureService, ContextActionService, Players, RunService, StarterGui, UserInputService, Workspace } from '@rbxts/services';
import { inputGate, keyLabel, onAction } from '../binds';
import { onFootNow } from '../foot';
import { animTime } from '../animals';
import { BODY, C, DISPLAY, button, corner, make, screen, stroke, guiOf, LAYER } from './style';
import { drawIcon } from './draw';
import { keyCap, tooltip } from './kit';

/**
 * Photo mode (plan 13.11). The photo key (K by default) hides every screen and button and frees
 * the camera to fly around your animal: WASD to move, Q and E for down and up, the right mouse
 * button (or a finger) to look, the wheel to zoom, Shift to go slowly, F to freeze every animal
 * mid-motion, Enter to take a picture you can save to your Roblox captures, H to hide the help.
 * Press the key again, Escape or DONE to go back. On a phone, the camera button by the locker
 * opens it; drag to look, pinch to zoom, and the FREEZE, PICTURE and DONE buttons do the rest.
 *
 * Your animal stays where it is and can still be hit, and the camera can't go more than a short
 * way from it, or through walls and the ground, so photo mode can't be used to scout in a fight.
 */
export const photoStatus = { open: false };
// While open, inputGate (binds.ts) is set too: game keys are ignored and the camera code leaves the field of view alone.

const REACH = 45;
const blockers = new RaycastParams();
blockers.FilterType = Enum.RaycastFilterType.Exclude;
const SPEED = 22;

/** Keys photo mode takes from the animal, so moving the camera doesn't walk, jet or slide. */
const SUNK = [
  Enum.KeyCode.W, Enum.KeyCode.A, Enum.KeyCode.S, Enum.KeyCode.D, Enum.KeyCode.Q, Enum.KeyCode.E,
  Enum.KeyCode.Space, Enum.KeyCode.LeftShift, Enum.KeyCode.Up, Enum.KeyCode.Down, Enum.KeyCode.Left, Enum.KeyCode.Right,
  Enum.KeyCode.Thumbstick1, Enum.KeyCode.ButtonA,
];

export function startPhoto(): void {
  const canvas = screen('Photo', LAYER.photo);
  const gui = guiOf(canvas);
  gui.Enabled = false;
  const hint = make('Frame', {
    BackgroundColor3: C.dark, BackgroundTransparency: 0.35, AnchorPoint: new Vector2(0.5, 1),
    Position: new UDim2(0.5, 0, 1, -24), Size: UDim2.fromOffset(860, 44),
  }, canvas);
  corner(hint, 14);
  stroke(hint, C.hay, 2, 0.4);
  make('TextLabel', {
    BackgroundTransparency: 1, Font: DISPLAY, TextSize: 22, TextColor3: C.hay, Text: 'PHOTO MODE',
    Size: UDim2.fromOffset(200, 26), Position: UDim2.fromOffset(16, 9), TextXAlignment: Enum.TextXAlignment.Left,
  }, hint);
  // One line for messages (touch help, "pictures not available"), under the bar.
  const help = make('TextLabel', {
    BackgroundTransparency: 1, Font: BODY, TextSize: 16, TextColor3: C.cream, TextStrokeTransparency: 0.4,
    Size: new UDim2(1, -20, 0, 22), Position: new UDim2(0, 10, 1, 6),
  }, hint);
  // The keys as a short list of caps on the left, rather than one long line at the bottom; it
  // tucks itself away after a few seconds and H brings it back (UI audit E28).
  const keyList = make('Frame', {
    BackgroundColor3: C.dark, BackgroundTransparency: 0.3, AnchorPoint: new Vector2(0, 0.5), Position: new UDim2(0, 20, 0.5, 0),
    Size: UDim2.fromOffset(270, 0), AutomaticSize: Enum.AutomaticSize.Y, Visible: false,
  }, canvas);
  corner(keyList, 12);
  stroke(keyList, C.hay, 1.5, 0.5);
  make('UIPadding', { PaddingTop: new UDim(0, 10), PaddingBottom: new UDim(0, 10), PaddingLeft: new UDim(0, 12), PaddingRight: new UDim(0, 12) }, keyList);
  make('UIListLayout', { Padding: new UDim(0, 6), SortOrder: Enum.SortOrder.LayoutOrder }, keyList);
  let keyListAt = 0;
  // Buttons, for touch screens and anyone who prefers clicking.
  const btn = (text: string, x: number) => {
    const b = button(hint, { Text: text, Size: UDim2.fromOffset(104, 30), Position: new UDim2(1, x, 0, 7), TextSize: 15 }, C.cream);
    return b;
  };
  const freezeBtn = btn('FREEZE', -340);
  const snapBtn = btn('PICTURE', -228);
  const doneBtn = btn('DONE', -116);
  const flash = make('Frame', {
    BackgroundColor3: new Color3(1, 1, 1), BackgroundTransparency: 1, Size: UDim2.fromScale(1, 1), ZIndex: 10,
  }, canvas);

  // The shareable frame (launch phase 8, item 166): a cream border with the game's name, on by
  // default, drawn into every picture. G (or the FRAME button) turns it off and on.
  const frame = make('Frame', { BackgroundTransparency: 1, Size: UDim2.fromScale(1, 1), ZIndex: 2 }, canvas);
  const border = make('Frame', { BackgroundTransparency: 1, Size: new UDim2(1, -28, 1, -28), Position: UDim2.fromOffset(14, 14), ZIndex: 2 }, frame);
  corner(border, 18);
  stroke(border, C.cream, 10, 0);
  // The gold logo from the lobby, on a dark plate, so it reads on red barn walls too (UI audit E33).
  const plate = make('Frame', { BackgroundColor3: C.dark, BackgroundTransparency: 0.1, AnchorPoint: new Vector2(1, 1), Position: new UDim2(1, -26, 1, -26), Size: UDim2.fromOffset(250, 54), ZIndex: 3 }, frame);
  corner(plate, 12);
  stroke(plate, C.cream, 2, 0.2);
  const mark = make('TextLabel', {
    BackgroundTransparency: 1, Font: DISPLAY, TextSize: 36, TextColor3: new Color3(1, 1, 1), Text: 'CLUCKSTORM', ZIndex: 4,
    Size: UDim2.fromScale(1, 1),
  }, plate);
  make('UIGradient', { Color: new ColorSequence([new ColorSequenceKeypoint(0, Color3.fromRGB(255, 248, 200)), new ColorSequenceKeypoint(0.55, C.hay), new ColorSequenceKeypoint(1, Color3.fromRGB(230, 130, 30))]), Rotation: 90 }, mark);
  make('UIStroke', { Color: Color3.fromRGB(46, 28, 18), Thickness: 2.5 }, mark);
  const frameBtn = button(hint, { Text: 'FRAME', Size: UDim2.fromOffset(104, 30), Position: new UDim2(1, -452, 0, 7), TextSize: 15 }, C.cream);
  const toggleFrame = () => {
    frame.Visible = !frame.Visible;
  };
  frameBtn.Activated.Connect(toggleFrame);

  const touch = UserInputService.TouchEnabled && !UserInputService.KeyboardEnabled;
  const KEYS: [string, string][] = [
    ['WASD', 'Move'], ['Q / E', 'Down / up'], ['Right mouse', 'Look'], ['Wheel', 'Zoom'], ['Shift', 'Slow'],
    ['F', 'Freeze'], ['G', 'Frame'], ['Enter', 'Picture'], ['H', 'Show these keys'],
  ];
  const fillKeys = () => {
    for (const c of keyList.GetChildren()) if (c.IsA('Frame')) c.Destroy();
    [...KEYS, [keyLabel('photo'), 'Leave'] as [string, string]].forEach(([key, what], i) => {
      const row = make('Frame', { BackgroundTransparency: 1, LayoutOrder: i, Size: new UDim2(1, 0, 0, 30) }, keyList);
      keyCap(row, { Position: UDim2.fromOffset(0, 0) }, key);
      make('TextLabel', {
        BackgroundTransparency: 1, Font: BODY, TextSize: 16, TextColor3: C.cream, Text: what, TextXAlignment: Enum.TextXAlignment.Left,
        Position: UDim2.fromOffset(134, 0), Size: new UDim2(1, -134, 1, 0),
      }, row);
    });
  };
  const showKeys = (on: boolean) => {
    keyList.Visible = on && !touch;
    if (on) {
      const at = ++keyListAt;
      task.delay(6, () => at === keyListAt && (keyList.Visible = false));
    }
  };
  const setHelp = (frozen: boolean) => {
    help.Text = touch ? 'Drag to look around · pinch to zoom' : '';
    freezeBtn.Text = frozen ? 'UNFREEZE' : 'FREEZE';
  };

  let cf = new CFrame();
  let yaw = 0;
  let pitch = 0;
  let fov = 70;
  let frozen = false;
  let hidden: ScreenGui[] = [];

  const anchor = () => {
    const root = Players.LocalPlayer.Character?.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
    return root?.Position ?? cf.Position;
  };

  const leave = () => {
    if (!photoStatus.open) return;
    photoStatus.open = false;
    inputGate.blocked = false;
    RunService.UnbindFromRenderStep('PhotoMode');
    gui.Enabled = false;
    for (const g of hidden) if (g.Parent) g.Enabled = true;
    hidden = [];
    pcall(() => StarterGui.SetCoreGuiEnabled(Enum.CoreGuiType.Chat, true));
    if (frozen) animTime.scale = 1;
    frozen = false;
    ContextActionService.UnbindAction('PhotoMode');
    UserInputService.MouseBehavior = Enum.MouseBehavior.Default;
    const cam = Workspace.CurrentCamera;
    if (cam) cam.CameraType = Enum.CameraType.Custom;
  };

  const enter = () => {
    const cam = Workspace.CurrentCamera;
    if (!cam || photoStatus.open || cam.CameraType !== Enum.CameraType.Custom) return;
    photoStatus.open = true;
    inputGate.blocked = true;
    cf = cam.CFrame;
    const [, y] = cf.ToOrientation();
    yaw = y;
    pitch = math.asin(math.clamp(cf.LookVector.Y, -1, 1));
    fov = cam.FieldOfView;
    cam.CameraType = Enum.CameraType.Scriptable;
    // Hide every screen of the game, and Roblox's chat, so nothing covers the picture.
    for (const g of Players.LocalPlayer.WaitForChild('PlayerGui').GetChildren())
      if (g.IsA('ScreenGui') && g !== gui && g.Enabled) {
        g.Enabled = false;
        hidden.push(g);
      }
    pcall(() => StarterGui.SetCoreGuiEnabled(Enum.CoreGuiType.Chat, false));
    ContextActionService.BindActionAtPriority('PhotoMode', () => Enum.ContextActionResult.Sink, false, 3000, ...SUNK);
    hint.Visible = true;
    setHelp(false);
    fillKeys();
    showKeys(true);
    gui.Enabled = true;

    // Runs last each frame: the HUD switches itself back on every frame, so it's switched off after.
    const pg = Players.LocalPlayer.WaitForChild('PlayerGui');
    RunService.BindToRenderStep('PhotoMode', Enum.RenderPriority.Last.Value + 10, (dt) => {
      for (const g of pg.GetChildren()) if (g.IsA('ScreenGui') && g !== gui && g.Enabled) g.Enabled = false;
      const c = Workspace.CurrentCamera;
      if (!c) return;
      const alive = (Players.LocalPlayer.Character?.FindFirstChildOfClass('Humanoid')?.Health ?? 0) > 0;
      if (!alive) return leave();
      const look = UserInputService.IsMouseButtonPressed(Enum.UserInputType.MouseButton2);
      UserInputService.MouseBehavior = look ? Enum.MouseBehavior.LockCurrentPosition : Enum.MouseBehavior.Default;
      if (look) {
        const d = UserInputService.GetMouseDelta();
        yaw -= d.X * 0.004;
        pitch = math.clamp(pitch - d.Y * 0.004, -1.45, 1.45);
      }
      const rot = CFrame.fromOrientation(pitch, yaw, 0);
      const key = (k: Enum.KeyCode) => (UserInputService.IsKeyDown(k) ? 1 : 0);
      const move = new Vector3(key(Enum.KeyCode.D) - key(Enum.KeyCode.A), key(Enum.KeyCode.E) - key(Enum.KeyCode.Q), key(Enum.KeyCode.S) - key(Enum.KeyCode.W));
      const slow = UserInputService.IsKeyDown(Enum.KeyCode.LeftShift) ? 0.3 : 1;
      let at = cf.Position.add(rot.VectorToWorldSpace(move).mul(SPEED * slow * dt));
      // Stay near your animal.
      const home = anchor();
      const off = at.sub(home);
      if (off.Magnitude > REACH) at = home.add(off.Unit.mul(REACH));
      // Not through the ground or walls: the camera stops where a line from your animal meets one.
      blockers.FilterDescendantsInstances = [Players.LocalPlayer.Character!];
      const hit = Workspace.Raycast(home, at.sub(home), blockers);
      if (hit) at = hit.Position.add(hit.Normal.mul(0.6));
      cf = new CFrame(at).mul(rot);
      c.CFrame = cf;
      c.FieldOfView = fov;
    });
  };

  const snap = () => {
    if (!photoStatus.open) return;
    const wasHint = hint.Visible;
    const wasKeys = keyList.Visible;
    hint.Visible = false;
    keyList.Visible = false;
    task.wait();
    const [ok] = pcall(() =>
      CaptureService.CaptureScreenshot((id) => {
        pcall(() => CaptureService.PromptSaveCapturesToGallery([id], () => {}));
      }),
    );
    flash.BackgroundTransparency = 0.2;
    for (let i = 1; i <= 10; i++) {
      task.wait(0.02);
      flash.BackgroundTransparency = 0.2 + i * 0.08;
    }
    hint.Visible = wasHint;
    keyList.Visible = wasKeys;
    if (!ok) help.Text = 'Pictures are not available here. Use your device’s screenshot instead.';
  };

  const toggleFreeze = () => {
    frozen = !frozen;
    animTime.scale = frozen ? 0 : 1;
    setHelp(frozen);
  };

  // Not mid-match in Bad Egg, where a camera round the corner is worth a round.
  onAction('photo', () => (photoStatus.open ? leave() : onFootNow() ? undefined : enter()));
  // Studio: changing the LocalPlayer attribute DevPhoto toggles it (for scripted store-art captures).
  if (RunService.IsStudio())
    Players.LocalPlayer.GetAttributeChangedSignal('DevPhoto').Connect(() => (photoStatus.open ? leave() : enter()));
  UserInputService.InputBegan.Connect((input, used) => {
    if (!photoStatus.open) return;
    const k = input.KeyCode;
    if (k === Enum.KeyCode.Escape || k === Enum.KeyCode.ButtonB) return leave();
    if (used) return;
    if (k === Enum.KeyCode.F) toggleFreeze();
    else if (k === Enum.KeyCode.G) toggleFrame();
    else if (k === Enum.KeyCode.H) {
      // H shows the keys; pressed while they're up, it hides the bar too.
      if (keyList.Visible) {
        keyList.Visible = false;
        hint.Visible = !hint.Visible;
      } else {
        hint.Visible = true;
        showKeys(true);
      }
    }
    else if (k === Enum.KeyCode.Return) task.spawn(snap);
  });
  UserInputService.InputChanged.Connect((input) => {
    if (photoStatus.open && input.UserInputType === Enum.UserInputType.MouseWheel)
      fov = math.clamp(fov - input.Position.Z * 4, 15, 100);
  });
  // Touch: dragging looks around (the pan gives the total drag so far, so take the change).
  let lastPan = Vector2.zero;
  UserInputService.TouchPan.Connect((_, total, _v, state) => {
    if (!photoStatus.open) return;
    if (state === Enum.UserInputState.Begin) lastPan = Vector2.zero;
    const d = total.sub(lastPan);
    lastPan = total;
    yaw -= d.X * 0.006;
    pitch = math.clamp(pitch - d.Y * 0.006, -1.45, 1.45);
  });
  let pinchFov = fov;
  UserInputService.TouchPinch.Connect((_, scale, _v, state) => {
    if (!photoStatus.open) return;
    if (state === Enum.UserInputState.Begin) pinchFov = fov;
    else fov = math.clamp(pinchFov / math.max(scale, 0.1), 15, 100);
  });
  freezeBtn.Activated.Connect(toggleFreeze);
  snapBtn.Activated.Connect(() => task.spawn(snap));
  doneBtn.Activated.Connect(leave);

  // A camera button by the locker, to get into photo mode without a keyboard.
  const outside = screen('PhotoButton', LAYER.photoButton, false, 0, undefined, PHONE_ROOM);
  // A drawn camera (UI audit E29): an emoji camera looked different on every device.
  const home = make('Frame', { BackgroundTransparency: 1, Size: UDim2.fromScale(1, 1) }, outside);
  const open = button(home, { Text: '', Size: UDim2.fromOffset(44, 40), Position: UDim2.fromOffset(180, 10) }, C.wood);
  drawIcon(open, 'camera', 24, C.light, C.wood);
  cornerButtons.push(open);
  // Never over the Locker's own tabs, or Settings.
  RunService.Heartbeat.Connect(() => (home.Visible = !lockerStatus.open && !settingsStatus.open && !customStatus.open));
  tooltip(open, () => `Photo mode (${keyLabel('photo')})`);
  open.Activated.Connect(enter);
}
