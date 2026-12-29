import type { Item } from 'shared/cosmetics';
import { itemIcon } from '../cosmetics/icons';
import { play } from '../sound';
import { glyphIcon } from './icons';
import { rarityColor, rarityFrame } from './itemcard';
import { sackIcon } from './season';
import { padPopup } from './menus';
import { C, LAYER, TYPE, body, button, calmUi, confetti, corner, make, popIn, ribbon, stroke, sunburst, title } from './style';

/** Several rewards at once, all on one sign: every sack opened, or every step of the road claimed (AAA audit 9.11, 9.15). */

export interface Haul {
  head: string;
  items: Item[];
  sacks?: number;
  xp?: number;
  line?: string;
}

/** One reward as a framed picture with its name under it. */
export function prizeTile(parent: Instance, size: number, what: { item?: Item; sacks?: number; xp?: number; sub?: string }, z: number): Frame {
  const it = what.item;
  const tone = it ? rarityColor(it.rarity) : C.hay;
  const f = make('Frame', { BackgroundTransparency: 1, Size: UDim2.fromOffset(size, size + 40), ZIndex: z }, parent);
  const pic = make('Frame', { BackgroundColor3: new Color3(1, 1, 1), BorderSizePixel: 0, Size: UDim2.fromOffset(size, size), ZIndex: z }, f);
  corner(pic, 12);
  make('UIGradient', { Color: new ColorSequence(tone.Lerp(new Color3(1, 1, 1), 0.5), tone.Lerp(new Color3(0, 0, 0), 0.25)), Rotation: 90 }, pic);
  if (it) {
    rarityFrame(pic, it.rarity);
    itemIcon(pic, it, size - 12);
  } else {
    stroke(pic, tone, 3);
    if (what.sacks !== undefined) {
      const hold = make('Frame', { BackgroundTransparency: 1, AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.5), Size: UDim2.fromOffset(size - 16, size - 16), ZIndex: z + 1 }, pic);
      sackIcon(hold, size - 16, z + 1, what.sacks);
    } else {
      const g = glyphIcon('crown', size * 0.5, pic, C.hay);
      g.AnchorPoint = new Vector2(0.5, 0.5);
      g.Position = UDim2.fromScale(0.5, 0.5);
    }
  }
  for (const d of pic.GetDescendants()) if (d.IsA('GuiObject') && d.ZIndex <= z) d.ZIndex = z + 1;
  const name = it ? it.name : what.sacks !== undefined ? `${what.sacks === 1 ? 'A feed sack' : `${what.sacks} feed sacks`}` : `+${what.xp} XP`;
  body(f, { Text: name, Position: UDim2.fromOffset(-6, size + 4), Size: new UDim2(1, 12, 0, 34), TextYAlignment: Enum.TextYAlignment.Top, TextWrapped: true, TextScaled: false, TextSize: TYPE.small, TextColor3: C.light, ZIndex: z });
  if (what.sub !== undefined) {
    const tag = make('Frame', { BackgroundColor3: C.pill, BorderSizePixel: 0, Position: UDim2.fromOffset(5, 5), Size: UDim2.fromOffset(0, 20), AutomaticSize: Enum.AutomaticSize.X, ZIndex: z + 3 }, pic);
    corner(tag, 10);
    make('UIPadding', { PaddingLeft: new UDim(0, 7), PaddingRight: new UDim(0, 7) }, tag);
    title(tag, { Text: what.sub, AutomaticSize: Enum.AutomaticSize.X, Size: UDim2.fromOffset(0, 20), TextScaled: false, TextSize: TYPE.min + 1, TextColor3: C.hay, ZIndex: z + 4 });
  }
  return f;
}

export function showHaul(canvas: Frame, h: Haul, done?: () => void): void {
  const Z = 60;
  const root = make('Frame', { BackgroundTransparency: 1, Size: UDim2.fromScale(1, 1), ZIndex: Z }, canvas);
  make('TextButton', { Text: '', AutoButtonColor: false, Selectable: false, BackgroundColor3: Color3.fromRGB(12, 8, 18), BackgroundTransparency: 0.2, Size: UDim2.fromScale(4, 4), AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.5), ZIndex: Z }, root);
  if (!calmUi()) {
    const rays = sunburst(root, { AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.5), Size: UDim2.fromOffset(1100, 1100), ZIndex: Z });
    // Rays only: its glowing middle would be a big disc behind the pictures.
    for (const c of rays.GetChildren()) if (c.FindFirstChildWhichIsA('UICorner')) c.Destroy();
  }
  const head = ribbon(root, { AnchorPoint: new Vector2(0.5, 0), Position: new UDim2(0.5, 0, 0, 40), Size: UDim2.fromOffset(520, 64), ZIndex: Z + 2 }, h.head);
  popIn(head);
  if (h.line !== undefined) body(root, { Text: h.line, AnchorPoint: new Vector2(0.5, 0), Position: new UDim2(0.5, 0, 0, 112), Size: UDim2.fromOffset(700, 24), TextScaled: false, TextSize: TYPE.sub, TextColor3: C.cream, ZIndex: Z + 2 });
  const list = make('ScrollingFrame', {
    BackgroundTransparency: 1, BorderSizePixel: 0, AnchorPoint: new Vector2(0.5, 0), Position: new UDim2(0.5, 0, 0, 150), Size: new UDim2(0, 980, 1, -250),
    CanvasSize: new UDim2(), AutomaticCanvasSize: Enum.AutomaticSize.Y, ScrollBarThickness: 6, ScrollBarImageColor3: C.hay, ZIndex: Z + 2,
  }, root);
  const count = h.items.size() + (h.sacks !== undefined && h.sacks > 0 ? 1 : 0) + (h.xp !== undefined && h.xp > 0 ? 1 : 0);
  const size = count <= 6 ? 140 : 112;
  // A list that wraps, not a grid, so a short last row sits in the middle.
  make('UIListLayout', { FillDirection: Enum.FillDirection.Horizontal, Wraps: true, Padding: new UDim(0, 18), HorizontalAlignment: Enum.HorizontalAlignment.Center, VerticalAlignment: count <= 14 ? Enum.VerticalAlignment.Center : Enum.VerticalAlignment.Top, SortOrder: Enum.SortOrder.LayoutOrder }, list);
  make('UIPadding', { PaddingTop: new UDim(0, 8), PaddingBottom: new UDim(0, 8) }, list);
  // The best last, so it builds up.
  const order = [...h.items].sort((a, b) => a.rarity < b.rarity);
  const tiles: (() => Frame)[] = order.map((it) => () => prizeTile(list, size, { item: it }, Z + 3));
  if (h.sacks !== undefined && h.sacks > 0) tiles.push(() => prizeTile(list, size, { sacks: h.sacks }, Z + 3));
  if (h.xp !== undefined && h.xp > 0) tiles.push(() => prizeTile(list, size, { xp: h.xp }, Z + 3));
  const gap = math.min(0.12, 1.6 / math.max(1, tiles.size()));
  task.spawn(() => {
    for (let i = 0; i < tiles.size(); i++) {
      if (!root.Parent) return;
      const t = tiles[i]();
      t.LayoutOrder = i;
      popIn(t);
      play('tally', { pitch: 0.9 + (i / math.max(1, tiles.size())) * 0.6, vol: 0.8 });
      task.wait(gap);
    }
    if (root.Parent && order.size() > 0 && order[order.size() - 1].rarity >= 2) {
      play('reveal');
      play('golden');
      confetti(root, 50, 3, Z + 20);
    }
  });
  const ok = button(root, { Text: 'NICE!', AnchorPoint: new Vector2(0.5, 1), Position: new UDim2(0.5, 0, 1, -34), Size: UDim2.fromOffset(200, 52), ZIndex: Z + 4 }, C.hay);
  ok.SetAttribute('PadFirst', true);
  const shut = () => {
    if (!root.Parent) return;
    root.Destroy();
    done?.();
  };
  ok.Activated.Connect(shut);
  padPopup(root, LAYER.rewards, shut);
}
