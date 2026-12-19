import { make } from './style';

/**
 * A part of the HUD the player can make see-through (AAA audit 10.13). What goes in it is drawn as
 * one picture and faded together, so overlapping pieces don't show through each other. At full
 * strength it's an ordinary frame, as sharp and as cheap as before.
 */
export class FadeLayer {
  /** Build in here: the same size and scale as the canvas. */
  readonly home: Frame;
  private readonly group: CanvasGroup;
  private level = 1;

  constructor(private readonly canvas: Frame) {
    this.home = make('Frame', { Name: 'Solid', BackgroundTransparency: 1, Size: UDim2.fromScale(1, 1) }, canvas);
    this.group = make('CanvasGroup', { Name: 'Faded', BackgroundTransparency: 1, Size: UDim2.fromScale(1, 1), Visible: false }, canvas);
  }

  /** Ease to `opacity`, 0 to 1. Anything urgent asks for 1. */
  step(opacity: number, dt: number): void {
    const gap = opacity - this.level;
    this.level = math.abs(gap) < 0.01 ? opacity : this.level + gap * math.min(1, dt * 10);
    const solid = this.level >= 0.995;
    this.group.GroupTransparency = 1 - this.level;
    if (solid === this.group.Visible) {
      this.group.Visible = !solid;
      this.home.Parent = solid ? this.canvas : this.group;
    }
  }
}
