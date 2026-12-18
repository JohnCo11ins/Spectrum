import { MOTION, calmUi, make, title, tween } from './style';

type LabelProps = Partial<WritableInstanceProperties<TextLabel>>;

/** A number that rolls to its next value (AAA audit 4.6): the old one leaves upwards as the new one comes up from below. */
export class RollNumber {
  readonly holder: Frame;
  private label: TextLabel;
  private shown?: string;

  constructor(parent: Instance, place: Partial<WritableInstanceProperties<Frame>>, private readonly look: LabelProps) {
    this.holder = make('Frame', { BackgroundTransparency: 1, ClipsDescendants: true, ...place }, parent);
    this.label = title(this.holder, { Size: UDim2.fromScale(1, 1), ...look });
  }

  set(text: string, color: Color3): void {
    this.label.TextColor3 = color;
    if (text === this.shown) return;
    const first = this.shown === undefined;
    this.shown = text;
    if (first || calmUi()) {
      this.label.Text = text;
      return;
    }
    const old = this.label;
    tween(old, MOTION.FADE, { Position: UDim2.fromScale(0, -1) });
    task.delay(MOTION.FADE.Time, () => old.Destroy());
    this.label = title(this.holder, { Size: UDim2.fromScale(1, 1), ...this.look, Text: text, TextColor3: color, Position: UDim2.fromScale(0, 1) });
    tween(this.label, MOTION.FADE, { Position: UDim2.fromScale(0, 0) });
  }
}
