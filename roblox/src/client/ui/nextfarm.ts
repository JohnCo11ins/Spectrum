import { matchState } from 'shared/net';
import { PLAYLISTS, type PlaylistId } from 'shared/playlists';
import { MODES, type ModeId } from 'shared/modes';
import { nextTip, tipsFor } from 'first/tips';
import { inputKind, keyLabel } from '../binds';
import { modePicture } from './modepicture';
import { C, LAYER, TYPE, body, corner, make, plate, screen, stroke, sunburst, title, tween } from './style';

/**
 * The card between matches (AAA audit 8.1), while the next farm goes up: the game's first loading
 * screen over again (a farm sunrise with turning rays), with a picture of the mode in the new farm's
 * season, its name, what wins it, and one tip.
 */
const state = matchState();
const SEASON: Record<string, string> = { summer: 'SUMMER', autumn: 'AUTUMN', winter: 'WINTER', spring: 'SPRING' };
const OUT = new TweenInfo(0.35, Enum.EasingStyle.Quad, Enum.EasingDirection.Out);

/** The playlist whose picture suits a mode. */
function pictureOf(mode: ModeId): PlaylistId {
  if (mode === 'royale_teams') return 'war';
  if (mode === 'battle_royale' || mode === 'free_for_all') return 'solo';
  if (mode === 'capture_the_flag' || mode === 'king_of_the_hill') return 'heist';
  return PLAYLISTS.find((p) => p.modes.includes(mode))?.id ?? 'teams';
}

export class NextFarm {
  private readonly canvas = screen('NextFarm', LAYER.nextFarm, true);
  private card?: CanvasGroup;
  private dots?: TextLabel;
  private tip?: string;

  step(on: boolean): void {
    if (on !== (this.card !== undefined)) {
      if (on) this.build();
      else {
        const c = this.card!;
        this.card = undefined;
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
    const card = make('CanvasGroup', { BackgroundColor3: new Color3(1, 1, 1), BorderSizePixel: 0, Size: UDim2.fromScale(1, 1), Active: true }, this.canvas);
    this.card = card;
    // The sunrise on a sheet of its own: a gradient on the card itself would tint all that's on it.
    const sky = make('Frame', { BackgroundColor3: new Color3(1, 1, 1), BorderSizePixel: 0, Size: UDim2.fromScale(1, 1), ZIndex: 0 }, card);
    make('UIGradient', {
      Rotation: 90,
      Color: new ColorSequence([
        new ColorSequenceKeypoint(0, Color3.fromRGB(255, 206, 110)),
        new ColorSequenceKeypoint(0.45, Color3.fromRGB(240, 120, 56)),
        new ColorSequenceKeypoint(1, Color3.fromRGB(96, 34, 22)),
      ]),
    }, sky);
    sunburst(card, { AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.42), Size: UDim2.fromOffset(1500, 1500) }, Color3.fromRGB(255, 240, 190), 18);

    title(card, { Text: 'NEXT UP', AnchorPoint: new Vector2(0.5, 0), Position: new UDim2(0.5, 0, 0.5, -320), Size: UDim2.fromOffset(400, 26), TextColor3: C.cream, ZIndex: 3 });
    title(card, { Text: (mode?.name ?? 'The next match').upper(), AnchorPoint: new Vector2(0.5, 0), Position: new UDim2(0.5, 0, 0.5, -292), Size: UDim2.fromOffset(900, 56), TextColor3: C.hay, TextStrokeTransparency: 0, ZIndex: 3 });
    const frame = plate(card, { AnchorPoint: new Vector2(0.5, 0), Position: new UDim2(0.5, 0, 0.5, -222), Size: UDim2.fromOffset(640, 330), ZIndex: 3 });
    const pic = modePicture(mode ? pictureOf(mode.id) : 'teams', frame, { Position: UDim2.fromOffset(14, 12), Size: new UDim2(1, -26, 1, -24), ZIndex: 4 }, season);
    corner(pic, 9);
    stroke(pic, C.hay, 1.5, 0.4);
    // The farm's own name and season on the picture's foot.
    const foot = make('Frame', { BackgroundColor3: C.panelBottom, BackgroundTransparency: 0.2, BorderSizePixel: 0, AnchorPoint: new Vector2(0, 1), Position: new UDim2(0, 14, 1, -12), Size: new UDim2(1, -26, 0, 42), ZIndex: 6 }, frame);
    corner(foot, 9);
    title(foot, { Text: typeIs(farm, 'string') ? farm : 'The farm', Position: UDim2.fromOffset(16, 8), Size: new UDim2(1, -180, 0, 26), TextXAlignment: Enum.TextXAlignment.Left, TextColor3: C.light, ZIndex: 7 });
    title(foot, { Text: season !== undefined ? (SEASON[season] ?? '') : '', AnchorPoint: new Vector2(1, 0), Position: new UDim2(1, -16, 0, 10), Size: UDim2.fromOffset(140, 22), TextXAlignment: Enum.TextXAlignment.Right, TextColor3: C.hay, ZIndex: 7 });

    title(card, { Text: typeIs(tagline, 'string') ? tagline : (mode?.tagline ?? ''), AnchorPoint: new Vector2(0.5, 0), Position: new UDim2(0.5, 0, 0.5, 122), Size: UDim2.fromOffset(860, 28), TextScaled: false, TextSize: TYPE.heading, TextColor3: C.light, TextStrokeTransparency: 0.1, ZIndex: 3 });
    this.dots = title(card, { AnchorPoint: new Vector2(0.5, 0), Position: new UDim2(0.5, 0, 0.5, 158), Size: UDim2.fromOffset(500, 22), TextScaled: false, TextSize: TYPE.body, TextColor3: C.cream, ZIndex: 3 });

    const input = inputKind() === 'pad' ? 'pad' : inputKind() === 'touch' ? 'touch' : 'keys';
    // With the player's own keys in it, and not the one they saw last time.
    const all = tipsFor(input, (action) => keyLabel(action as Parameters<typeof keyLabel>[0])).filter((t) => t !== this.tip);
    this.tip = all.size() > 0 ? all[math.random(0, all.size() - 1)] : nextTip(input, this.tip);
    const tip = plate(card, { AnchorPoint: new Vector2(0.5, 0), Position: new UDim2(0.5, 0, 0.5, 196), Size: UDim2.fromOffset(720, 68), ZIndex: 3 });
    title(tip, { Text: 'TIP', Position: UDim2.fromOffset(22, 8), Size: UDim2.fromOffset(80, 20), TextXAlignment: Enum.TextXAlignment.Left, TextColor3: C.hay, ZIndex: 4 });
    body(tip, { Text: this.tip, Position: UDim2.fromOffset(22, 30), Size: new UDim2(1, -40, 0, 32), TextScaled: false, TextSize: 17, TextXAlignment: Enum.TextXAlignment.Left, TextYAlignment: Enum.TextYAlignment.Top, ZIndex: 4 });
  }
}
