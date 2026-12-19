import { item } from 'shared/cosmetics';
import { ROAD_LEVELS, gainAt, gains, nextBonus, type Gain } from 'shared/wardrobe';
import { play } from '../sound';
import { prizeTile } from './haul';
import { C, MOTION, TYPE, body, calmUi, corner, make, plate, popIn, ribbon, sunburst, title, tween } from './style';

/**
 * The level-up sign (AAA audit 9.12, 9.13): the new level, and a picture of everything it brought.
 * Levels gained together share one sign, so none of their rewards goes by unseen.
 */

const words = (g: Gain): string => (g.item !== undefined ? (item(g.item)?.name ?? '') : g.sacks !== undefined ? `${g.sacks} feed sack${g.sacks === 1 ? '' : 's'}` : '');

/** The next level that brings something, in words. */
export function nextReward(level: number): string {
  const g = level < ROAD_LEVELS ? gainAt(level + 1) : gainAt(nextBonus(level));
  const what = words(g);
  return what === '' ? '' : `${g.level === level + 1 ? 'Next level' : `Level ${g.level}`}: ${what}`;
}

const SHOWN = 5;

let up: { frame: Frame; from: number; to: number } | undefined;

export function showLevels(canvas: Frame, from: number, to: number): void {
  // More levels while it's still up: one sign for them all.
  if (up && up.frame.Parent) {
    from = math.min(from, up.from);
    to = math.max(to, up.to);
    up.frame.Destroy();
  }
  const got = gains(from, to).filter((g) => g.item !== undefined || g.sacks !== undefined);
  const tiles = math.min(got.size(), SHOWN);
  const size = tiles > 3 ? 104 : 124;
  const w = math.max(460, tiles * (size + 22) + 60);
  const h = 178 + (tiles > 0 ? size + 46 : 0);
  const Z = 30;
  const root = make('Frame', { BackgroundTransparency: 1, AnchorPoint: new Vector2(0.5, 0), Position: new UDim2(0.5, 0, 0, 84), Size: UDim2.fromOffset(w, h), ZIndex: Z }, canvas);
  up = { frame: root, from, to };
  if (!calmUi()) sunburst(root, { AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.5), Size: UDim2.fromOffset(780, 780), ZIndex: Z });
  const p = plate(root, { Size: UDim2.fromScale(1, 1), ZIndex: Z + 1 }, undefined);
  ribbon(root, { AnchorPoint: new Vector2(0.5, 0), Position: UDim2.fromOffset(w / 2, -22), Size: UDim2.fromOffset(330, 52), ZIndex: Z + 3 }, to - from > 1 ? `${to - from} LEVELS UP!` : 'LEVEL UP!');
  // The level as a gold medal.
  const medal = make('Frame', { BackgroundColor3: new Color3(1, 1, 1), BorderSizePixel: 0, AnchorPoint: new Vector2(0.5, 0), Position: new UDim2(0.5, 0, 0, 42), Size: UDim2.fromOffset(84, 84), ZIndex: Z + 2 }, p);
  corner(medal, 42);
  make('UIGradient', { Color: new ColorSequence(Color3.fromRGB(255, 240, 160), Color3.fromRGB(226, 150, 40)), Rotation: 90 }, medal);
  make('UIStroke', { Color: C.cream, Thickness: 3 }, medal);
  title(medal, { Text: `${to}`, AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.5), Size: UDim2.fromOffset(66, 46), TextColor3: C.dark, TextStrokeTransparency: 1, ZIndex: Z + 3 });
  const row = make('Frame', { BackgroundTransparency: 1, AnchorPoint: new Vector2(0.5, 0), Position: new UDim2(0.5, 0, 0, 138), Size: UDim2.fromOffset(w - 30, size + 40), ZIndex: Z + 2 }, p);
  make('UIListLayout', { FillDirection: Enum.FillDirection.Horizontal, HorizontalAlignment: Enum.HorizontalAlignment.Center, Padding: new UDim(0, 22), SortOrder: Enum.SortOrder.LayoutOrder }, row);
  for (let i = 0; i < tiles; i++) {
    const g = got[i];
    const t = prizeTile(row, size, { item: g.item !== undefined ? item(g.item) : undefined, sacks: g.item === undefined ? g.sacks : undefined, sub: to - from > 1 ? `LEVEL ${g.level}` : undefined }, Z + 3);
    t.LayoutOrder = i;
  }
  const more = got.size() - tiles;
  const line = more > 0 ? `and ${more} more, waiting on the season road` : tiles > 0 ? 'Open it on the season road, in the Locker' : nextReward(to);
  body(p, { Text: line, AnchorPoint: new Vector2(0.5, 1), Position: new UDim2(0.5, 0, 1, -10), Size: new UDim2(1, -24, 0, 22), TextScaled: false, TextSize: TYPE.body, TextColor3: C.cream, ZIndex: Z + 2 });
  popIn(root);
  play('levelUp');
  task.delay(3.4 + tiles * 0.5, () => {
    if (!root.Parent) return;
    tween(root, MOTION.FADE, { Position: new UDim2(0.5, 0, 0, 40) });
    const s = make('UIScale', {}, p);
    tween(s, MOTION.FADE, { Scale: 0.9 });
    task.delay(0.2, () => root.Destroy());
  });
}
