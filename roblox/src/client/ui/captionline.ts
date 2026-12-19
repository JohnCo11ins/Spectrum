import type { CaptionBack, UiSize } from 'shared/settings';
import { drawIcon, type DrawnIcon } from './draw';
import { C, corner, make, title } from './style';

const TEXT: Record<UiSize, number> = { normal: 18, large: 23, larger: 29 };
const CLEAR: Record<CaptionBack, number> = { clear: 1, soft: 0.25, solid: 0 };

/**
 * One caption: its words, with an arrow on the side the sound came from (AAA audit 4.11); behind is
 * spelled out as well. Its size and the box behind it are the player's (10.14). Settings shows a
 * sample made by the same code.
 */
export function captionLine(parent: Instance, text: string, way: DrawnIcon | undefined, size: UiSize, back: CaptionBack): Frame {
  const px = TEXT[size];
  const high = px + 12;
  const line = make('Frame', { AutomaticSize: Enum.AutomaticSize.X, Size: UDim2.fromOffset(0, high), BackgroundColor3: C.dark, BackgroundTransparency: CLEAR[back], BorderSizePixel: 0 }, parent);
  make('UIListLayout', { FillDirection: Enum.FillDirection.Horizontal, VerticalAlignment: Enum.VerticalAlignment.Center, Padding: new UDim(0, 8), SortOrder: Enum.SortOrder.LayoutOrder }, line);
  if (way) drawIcon(line, way, px + 2, C.hay).LayoutOrder = way === 'left' ? 0 : 2;
  title(line, {
    Text: way === 'down' ? `${text}, behind you` : text, LayoutOrder: 1, AutomaticSize: Enum.AutomaticSize.X, Size: UDim2.fromOffset(0, high),
    TextScaled: false, TextSize: px, TextColor3: C.light, TextStrokeColor3: C.dark, TextStrokeTransparency: back === 'clear' ? 0 : 1,
  });
  corner(line, 8);
  make('UIPadding', { PaddingLeft: new UDim(0, 12), PaddingRight: new UDim(0, 12) }, line);
  return line;
}
