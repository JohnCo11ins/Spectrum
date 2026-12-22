import { Players } from '@rbxts/services';
import { ANIMALS, type AnimalId } from 'shared/animals';
import { HEROES, STAT_NAMES, heroExact, heroLevelAttr, heroShares, heroTenths, trimAt, type Trim } from 'shared/heroes';
import { drawIcon } from './draw';
import { bar, tooltip } from './kit';
import { C, TYPE, body, corner, make, stroke, title } from './style';

/**
 * Pieces of a hero's card shared by the lobby, hero select, name tags and the scoreboard (AAA
 * audit phase 5): the four bars with their numbers, the job icon, and the trim earned by level.
 */

export const STAT_COLORS = [C.good, C.sky, C.warn, Color3.fromRGB(205, 110, 200)] as const;

export const TRIM_COLORS: Record<Trim, Color3> = {
  none: C.cream,
  bronze: Color3.fromRGB(214, 138, 78),
  silver: Color3.fromRGB(206, 216, 228),
  gold: Color3.fromRGB(255, 208, 70),
};

/** A player's level with a hero: 1 until they have played as them. */
export function levelWith(p: Player, id: AnimalId): number {
  const v = p.GetAttribute(heroLevelAttr(id));
  return typeIs(v, 'number') ? v : 1;
}

/** The colour a player's hero wears at their level, or undefined before the first trim. */
export function trimOf(p: Player, id: AnimalId): Color3 | undefined {
  const t = trimAt(levelWith(p, id));
  return t === 'none' ? undefined : TRIM_COLORS[t];
}

/** The hero's job as a small round badge. */
export function jobBadge(id: AnimalId, size: number, parent: Instance, color = C.hay): Frame {
  const f = make('Frame', { Name: 'Job', BackgroundColor3: C.dark, BackgroundTransparency: 0.15, BorderSizePixel: 0, Size: UDim2.fromOffset(size, size) }, parent);
  corner(f, size);
  stroke(f, color, 1.5, 0.35);
  if (parent.IsA('GuiObject')) f.ZIndex = parent.ZIndex + 3;
  drawIcon(f, HEROES[id].job, math.floor(size * 0.66), color, C.dark);
  return f;
}

/** The four bars with a number out of ten on each, and the difference from another hero when there is one to compare. */
export class StatBars {
  private readonly rows: { name: TextLabel; fill: Frame; delta: Frame; value: TextLabel; diff: TextLabel }[] = [];
  private id: AnimalId;
  private against?: AnimalId;

  constructor(parent: Instance, x: number, y: number, w: number, pitch: number, start: AnimalId) {
    this.id = start;
    STAT_NAMES.forEach((name, i) => {
      const at = y + i * pitch;
      const label = body(parent, { Text: name, Position: UDim2.fromOffset(x, at), Size: UDim2.fromOffset(96, 18), TextScaled: false, TextSize: TYPE.small, TextColor3: C.light, TextXAlignment: Enum.TextXAlignment.Left });
      const b = bar(parent, { Position: UDim2.fromOffset(x + 100, at + 4), Size: UDim2.fromOffset(w - 178, 10) }, STAT_COLORS[i], 0.5);
      tooltip(b.frame, () => heroExact(this.id, i));
      const delta = make('Frame', { BorderSizePixel: 0, Size: UDim2.fromScale(0, 1), ZIndex: b.frame.ZIndex + 1 }, b.frame);
      corner(delta, 5);
      const value = title(parent, { AnchorPoint: new Vector2(1, 0), Position: UDim2.fromOffset(x + w - 30, at), Size: UDim2.fromOffset(44, 18), TextScaled: false, TextSize: TYPE.small, TextColor3: C.light, TextXAlignment: Enum.TextXAlignment.Right });
      const diff = title(parent, { AnchorPoint: new Vector2(1, 0), Position: UDim2.fromOffset(x + w, at), Size: UDim2.fromOffset(28, 18), TextScaled: false, TextSize: TYPE.small, TextXAlignment: Enum.TextXAlignment.Right });
      this.rows.push({ name: label, fill: b.fill, delta, value, diff });
    });
    this.show(start);
  }

  /** `against`: the hero being played now, to show what would change. */
  show(id: AnimalId, against?: AnimalId): void {
    this.id = id;
    this.against = against === id ? undefined : against;
    const tenths = heroTenths(id);
    const others = this.against ? heroTenths(this.against) : undefined;
    // Some fly without a jetpack.
    this.rows[2].name.Text = ANIMALS[id].wings ? 'WINGS' : STAT_NAMES[2];
    this.rows.forEach((r, i) => {
      r.value.Text = `${tenths[i]}/10`;
      const d = others ? tenths[i] - others[i] : 0;
      r.diff.Text = d > 0 ? `+${d}` : d < 0 ? `${d}` : '';
      r.diff.TextColor3 = d > 0 ? C.good : C.bad;
    });
  }

  /** Every frame while on screen: the bars slide to their place. */
  step(dt: number): void {
    const mine = heroShares(this.id);
    const others = this.against ? heroShares(this.against) : undefined;
    this.rows.forEach((r, i) => {
      const now = r.fill.Size.X.Scale;
      const s = now + (math.clamp(mine[i], 0.08, 1) - now) * math.min(1, dt * 10);
      r.fill.Size = UDim2.fromScale(s, 1);
      // Between the two: bright where this hero has more, red where they would have less.
      const o = others ? math.clamp(others[i], 0.08, 1) : s;
      r.delta.Visible = others !== undefined && math.abs(o - s) > 0.015;
      r.delta.Position = UDim2.fromScale(math.min(s, o), 0);
      r.delta.Size = UDim2.fromScale(math.abs(o - s), 1);
      r.delta.BackgroundColor3 = o < s ? C.light : C.bad;
      r.delta.BackgroundTransparency = o < s ? 0.35 : 0.3;
    });
  }
}

/** Today, counted as the server counts it. */
export function dayNow(): number {
  return math.floor(os.time() / 86400);
}

