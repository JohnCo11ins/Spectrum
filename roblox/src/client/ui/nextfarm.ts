import { matchState } from 'shared/net';
import { MODES, type ModeId } from 'shared/modes';
import { nextTip, tipsFor } from 'first/tips';
import { inputKind, keyLabel } from '../binds';
import { handBack } from '../cinema';
import { preparePoster, showStage } from '../showstage';
import { cinemaStatus } from '../showstatus';
import { C, LAYER, TYPE, body, make, plate, screen, title, tween } from './style';

/**
 * The card between matches (AAA audit 8.1), while the next farm goes up: the game's real heroes
 * ready for it on a corner of the new season's farm (client/showstage.ts), with the mode's name, what
 * wins it, the farm, and one tip.
 */
const state = matchState();
const SEASON: Record<string, string> = { summer: 'SUMMER', autumn: 'AUTUMN', winter: 'WINTER', spring: 'SPRING' };
const OUT = new TweenInfo(0.35, Enum.EasingStyle.Quad, Enum.EasingDirection.Out);

export class NextFarm {
  private readonly canvas = screen('NextFarm', LAYER.nextFarm, true);
  private card?: CanvasGroup;
  private dots?: TextLabel;
  private tip?: string;
  /** The heroes are on the set behind the card. */
  private scene = false;
  private sceneAt = 0;

  up(): boolean {
    return this.card !== undefined;
  }

  /** The heroes have only just come up: a farm built quickly still leaves them a moment. */
  fresh(): boolean {
    return this.scene && os.clock() - this.sceneAt < 2;
  }

  /** On while the farm goes up (held by a DevHold attribute on Workspace, in Studio, to look at it). */
  step(on: boolean): void {
    if (on !== (this.card !== undefined)) {
      cinemaStatus.nextFarm = on;
      if (on) this.build();
      else {
        const c = this.card!;
        this.card = undefined;
        // Straight to the new farm, under the last of the fade.
        if (this.scene) {
          this.scene = false;
          showStage.close();
          handBack();
        }
        tween(c, OUT, { GroupTransparency: 1 });
        task.delay(0.4, () => c.Destroy());
      }
    }
    if (on && this.dots) this.dots.Text = `${typeIs(state.GetAttribute('building'), 'string') ? 'Building the farm' : 'Opening the gate'}${string.rep('.', 1 + (math.floor(os.clock() * 2.5) % 3))}`;
  }

  private build(): void {
    const raw = state.GetAttribute('nextMode');
    const mode = typeIs(raw, 'string') && (MODES as Record<string, unknown>)[raw] !== undefined ? MODES[raw as ModeId] : undefined;
    const biome = state.GetAttribute('nextBiome');
    const season = typeIs(biome, 'string') ? biome : undefined;
    const farm = state.GetAttribute('nextFarm');
    const tagline = state.GetAttribute('nextTagline');
    const card = make('CanvasGroup', { BackgroundTransparency: 1, BorderSizePixel: 0, Size: UDim2.fromScale(1, 1), Active: true }, this.canvas);
    this.card = card;
    // Dark and warm until the heroes are standing on the new farm, then it clears and there they are.
    const cover = make('Frame', { BackgroundColor3: new Color3(1, 1, 1), BorderSizePixel: 0, Size: UDim2.fromScale(1, 1), ZIndex: 0 }, card);
    make('UIGradient', { Rotation: 90, Color: new ColorSequence(Color3.fromRGB(74, 36, 18), Color3.fromRGB(22, 11, 7)) }, cover);
    task.spawn(() => {
      // The podium gives the set back in the same moment.
      task.wait();
      preparePoster(season);
      const mine = showStage.settle(0.8);
      if (!mine || this.card !== card) return;
      showStage.open();
      this.scene = true;
      this.sceneAt = os.clock();
      tween(cover, OUT, { BackgroundTransparency: 1 });
    });
    // Shade at the foot and the top for the words.
    const shade = make('Frame', { BackgroundColor3: new Color3(1, 1, 1), BorderSizePixel: 0, Size: UDim2.fromScale(1, 1), ZIndex: 1 }, card);
    make('UIGradient', {
      Rotation: 90,
      Color: new ColorSequence(Color3.fromRGB(20, 10, 6)),
      Transparency: new NumberSequence([new NumberSequenceKeypoint(0, 0.35), new NumberSequenceKeypoint(0.22, 1), new NumberSequenceKeypoint(0.56, 1), new NumberSequenceKeypoint(0.82, 0.22), new NumberSequenceKeypoint(1, 0.05)]),
    }, shade);

    const left = Enum.TextXAlignment.Left;
    const right = Enum.TextXAlignment.Right;
    const line = (props: Partial<WritableInstanceProperties<TextLabel>>) => title(card, { TextScaled: false, ZIndex: 3, ...props });
    line({ Text: 'NEXT UP', Position: new UDim2(0, 44, 1, -236), Size: UDim2.fromOffset(400, 22), TextSize: TYPE.sub, TextXAlignment: left, TextColor3: C.cream });
    line({ Text: (mode?.name ?? 'The next match').upper(), Position: new UDim2(0, 44, 1, -212), Size: new UDim2(0.62, -44, 0, 60), TextScaled: true, TextXAlignment: left, TextColor3: C.hay, TextStrokeTransparency: 0 });
    line({ Text: typeIs(tagline, 'string') ? tagline : (mode?.tagline ?? ''), Position: new UDim2(0, 44, 1, -146), Size: new UDim2(0.62, -44, 0, 26), TextSize: TYPE.heading, TextXAlignment: left, TextColor3: C.light });
    line({ Text: typeIs(farm, 'string') ? farm : 'The farm', AnchorPoint: new Vector2(1, 0), Position: new UDim2(1, -44, 1, -196), Size: new UDim2(0.36, -44, 0, 34), TextSize: 28, TextXAlignment: right, TextColor3: C.light });
    line({ Text: season !== undefined ? (SEASON[season] ?? '') : '', AnchorPoint: new Vector2(1, 0), Position: new UDim2(1, -44, 1, -222), Size: UDim2.fromOffset(300, 22), TextSize: TYPE.sub, TextXAlignment: right, TextColor3: C.hay });
    this.dots = line({ AnchorPoint: new Vector2(1, 0), Position: new UDim2(1, -44, 1, -146), Size: UDim2.fromOffset(300, 24), TextSize: TYPE.sub, TextXAlignment: right, TextColor3: C.cream });

    const input = inputKind() === 'pad' ? 'pad' : inputKind() === 'touch' ? 'touch' : 'keys';
    // With the player's own keys in it, and not the one they saw last time.
    const all = tipsFor(input, (action) => keyLabel(action as Parameters<typeof keyLabel>[0])).filter((t) => t !== this.tip);
    this.tip = all.size() > 0 ? all[math.random(0, all.size() - 1)] : nextTip(input, this.tip);
    const tip = plate(card, { AnchorPoint: new Vector2(0.5, 1), Position: new UDim2(0.5, 0, 1, -28), Size: new UDim2(1, -88, 0, 68), ZIndex: 3 });
    title(tip, { Text: 'TIP', Position: UDim2.fromOffset(22, 8), Size: UDim2.fromOffset(80, 20), TextXAlignment: Enum.TextXAlignment.Left, TextColor3: C.hay, ZIndex: 4 });
    body(tip, { Text: this.tip, Position: UDim2.fromOffset(22, 30), Size: new UDim2(1, -40, 0, 32), TextScaled: false, TextSize: 17, TextXAlignment: Enum.TextXAlignment.Left, TextYAlignment: Enum.TextYAlignment.Top, ZIndex: 4 });
  }
}
