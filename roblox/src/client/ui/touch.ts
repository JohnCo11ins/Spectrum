import { Players, UserInputService } from '@rbxts/services';
import type { BindAction } from 'shared/settings';
import { setHeld } from '../binds';
import { setTrigger } from '../weapons';
import { C, corner, make, screen, stroke, title } from './style';

/**
 * Touch controls for phones and tablets (plan 9.22), in the game's style and placed for thumbs:
 * a big fire button on the right with jet above it and slide beside it, reload and weapon swap
 * close by, and first/third person and hero up top. Roblox's move stick stays on the left; its
 * jump button is hidden because the jet button does that job.
 */
const player = Players.LocalPlayer;

function roundButton(parent: Instance, at: UDim2, size: number, label: string, color: Color3): ImageButton {
  const b = make('ImageButton', { AnchorPoint: new Vector2(0.5, 0.5), Position: at, Size: UDim2.fromOffset(size, size), BackgroundColor3: color, BackgroundTransparency: 0.15, AutoButtonColor: false, Image: '' }, parent);
  // Game controls (fire, jet, slide): no menu click under every press.
  b.SetAttribute('Quiet', true);
  corner(b, size);
  stroke(b, C.cream, 3, 0.2);
  title(b, { Text: label, AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.5), Size: UDim2.fromScale(0.8, 0.34) });
  return b;
}

/** Wire a button to a held action (or to the trigger). */
function hold(b: ImageButton, on: (down: boolean) => void): void {
  b.InputBegan.Connect((input) => {
    if (input.UserInputType !== Enum.UserInputType.Touch) return;
    on(true);
    b.BackgroundTransparency = 0;
    const done = input.GetPropertyChangedSignal('UserInputState').Connect(() => {
      if (input.UserInputState === Enum.UserInputState.End || input.UserInputState === Enum.UserInputState.Cancel) {
        done.Disconnect();
        on(false);
        b.BackgroundTransparency = 0.15;
      }
    });
  });
}

export function startTouch(): void {
  if (!UserInputService.TouchEnabled) return;
  const canvas = screen('TouchControls', 2);
  const pad = make('Frame', { BackgroundTransparency: 1, AnchorPoint: new Vector2(1, 1), Position: new UDim2(1, -10, 1, -10), Size: UDim2.fromOffset(330, 330) }, canvas);
  const fire = roundButton(pad, UDim2.fromOffset(250, 250), 120, 'FIRE', C.barn);
  hold(fire, (d) => setTrigger(d));
  const action = (b: ImageButton, a: BindAction) => hold(b, (d) => setHeld(a, d));
  action(roundButton(pad, UDim2.fromOffset(250, 130), 84, 'JET', C.warn), 'jet');
  action(roundButton(pad, UDim2.fromOffset(130, 270), 84, 'SLIDE', C.sky), 'slide');
  action(roundButton(pad, UDim2.fromOffset(150, 170), 60, 'RELOAD', C.wood), 'reload');
  action(roundButton(pad, UDim2.fromOffset(60, 230), 60, 'SWAP', C.wood), 'cycle');
  const top = make('Frame', { BackgroundTransparency: 1, AnchorPoint: new Vector2(1, 0), Position: new UDim2(1, -360, 0, 10), Size: UDim2.fromOffset(150, 60) }, canvas);
  action(roundButton(top, UDim2.fromOffset(40, 30), 54, 'VIEW', C.wood), 'view');
  action(roundButton(top, UDim2.fromOffset(110, 30), 54, 'HERO', C.wood), 'hero');

  // Hide Roblox's jump button: jet takes off from the ground too.
  task.spawn(() => {
    const touchGui = player.WaitForChild('PlayerGui').WaitForChild('TouchGui', 30);
    const jump = touchGui?.FindFirstChild('JumpButton', true);
    if (jump && jump.IsA('GuiObject')) jump.Visible = false;
  });
}
