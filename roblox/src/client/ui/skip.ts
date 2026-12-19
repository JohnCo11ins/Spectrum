import { RunService, UserInputService } from '@rbxts/services';
import { inputKind } from '../binds';
import { C, TYPE, corner, make, title } from './style';
import { keyCap } from './kit';

/**
 * Skipping a show (AAA audit 8.3): one key, held for half a second while a bar fills, so nobody
 * loses the opening to a stray press. Space, A on a controller, or a finger held anywhere.
 */
const HOLD = 0.5;

export class HoldSkip {
  readonly root: Frame;
  private readonly fill: Frame;
  private readonly words: TextLabel;
  private cap?: Frame;
  private capFor = '';
  private held = 0;
  private touching = false;
  private on = false;

  constructor(parent: Instance, props: Partial<WritableInstanceProperties<Frame>>, private readonly onSkip: () => void) {
    this.root = make('Frame', { Name: 'Skip', BackgroundColor3: C.pill, BackgroundTransparency: 0.2, BorderSizePixel: 0, Size: UDim2.fromOffset(212, 42), Visible: false, ...props }, parent);
    corner(this.root, 12);
    this.words = title(this.root, { Position: UDim2.fromOffset(86, 8), Size: UDim2.fromOffset(120, 22), TextScaled: false, TextSize: TYPE.body, TextXAlignment: Enum.TextXAlignment.Left, TextColor3: C.cream, TextStrokeTransparency: 1 });
    const track = make('Frame', { BackgroundColor3: C.dark, BackgroundTransparency: 0.3, BorderSizePixel: 0, AnchorPoint: new Vector2(0, 1), Position: new UDim2(0, 10, 1, -4), Size: new UDim2(1, -20, 0, 4) }, this.root);
    corner(track, 2);
    this.fill = make('Frame', { BackgroundColor3: C.hay, BorderSizePixel: 0, Size: UDim2.fromScale(0, 1) }, track);
    corner(this.fill, 2);
    UserInputService.TouchStarted.Connect(() => (this.touching = true));
    UserInputService.TouchEnded.Connect(() => (this.touching = false));
    RunService.RenderStepped.Connect((dt) => this.step(dt));
  }

  show(on: boolean): void {
    if (on === this.on) return;
    this.on = on;
    this.held = 0;
    // A finger already down when the show began was doing something else.
    this.touching = false;
    this.root.Visible = on;
  }

  private step(dt: number): void {
    if (!this.on) return;
    const kind = inputKind();
    const label = kind === 'pad' ? 'A' : kind === 'touch' ? '' : 'SPACE';
    if (this.capFor !== label || !this.cap) {
      this.capFor = label;
      this.cap?.Destroy();
      this.cap = keyCap(this.root, { Position: UDim2.fromOffset(12, 4), Size: UDim2.fromOffset(64, 28), Visible: label !== '' }, label);
      this.words.Position = UDim2.fromOffset(label === '' ? 46 : 86, 8);
    }
    this.words.Text = 'HOLD TO SKIP';
    const down = UserInputService.IsKeyDown(Enum.KeyCode.Space) || UserInputService.IsGamepadButtonDown(Enum.UserInputType.Gamepad1, Enum.KeyCode.ButtonA) || this.touching;
    this.held = down ? this.held + dt : math.max(0, this.held - dt * 3);
    this.fill.Size = UDim2.fromScale(math.clamp(this.held / HOLD, 0, 1), 1);
    if (this.held < HOLD) return;
    this.held = 0;
    this.onSkip();
  }
}
