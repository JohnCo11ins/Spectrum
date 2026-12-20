import { PAD_ACTIONS, type BindAction } from 'shared/settings';
import { padName } from '../padnames';
import { C, corner, make, stroke, title } from './style';

/**
 * A drawing of a controller with what each button does beside it (AAA audit 10.8), from the player's
 * own bindings. Drawn afresh whenever they change.
 */
const SHORT: Record<BindAction, string> = {
  fire: 'Shoot', aim: 'Aim', slot1: 'First weapon', slot2: 'Second weapon', jet: 'Jump, jetpack', slide: 'Slide', ability: 'Hero ability', reload: 'Reload',
  cycle: 'Swap weapon', melee: 'Bonk', view: 'First or third person', shoulder: 'Swap shoulder', hero: 'Hero and loadout', emote: 'Emote', settings: 'Settings',
  photo: 'Photo mode', locker: 'Locker', cursor: 'Mouse pointer', ping: 'Ping', chat: 'Quick chat', map: 'Farm map', inspect: 'Look over weapon',
  flare: 'Throw flare',
};
export const PAD_PICTURE_H = 264;
const W = 598;
/** The middle of the drawing. */
const CX = W / 2;
const CY = 136;

interface Spot {
  button: string;
  /** Where it is on the drawing, from the middle. */
  x: number;
  y: number;
  /** Which row of labels, and what it says if it isn't an action's. */
  row: number;
  fixed?: string;
}
const LEFT: Spot[] = [
  { button: 'ButtonL2', x: -66, y: -86, row: 0 }, { button: 'ButtonL1', x: -70, y: -66, row: 1 }, { button: 'ButtonL3', x: -78, y: -20, row: 2 },
  { button: 'DPadUp', x: -38, y: 16, row: 3 }, { button: 'DPadLeft', x: -54, y: 32, row: 4 }, { button: 'DPadRight', x: -22, y: 32, row: 5 }, { button: 'DPadDown', x: -38, y: 48, row: 6 },
];
const RIGHT: Spot[] = [
  { button: 'ButtonR2', x: 66, y: -86, row: 0 }, { button: 'ButtonR1', x: 70, y: -66, row: 1 }, { button: 'ButtonY', x: 78, y: -40, row: 2 }, { button: 'ButtonB', x: 98, y: -20, row: 3, fixed: 'Back, in menus' },
  { button: 'ButtonX', x: 58, y: -20, row: 4 }, { button: 'ButtonA', x: 78, y: 0, row: 5 }, { button: 'ButtonR3', x: 38, y: 32, row: 6 },
];

export function drawPad(parent: Frame, pad: Record<string, string>): void {
  parent.ClearAllChildren();
  const box = make('Frame', { BackgroundTransparency: 1, Size: UDim2.fromOffset(W, PAD_PICTURE_H) }, parent);
  const part = (x: number, y: number, w: number, h: number, color: Color3, round: number, z: number, turn = 0) => {
    const f = make('Frame', { BackgroundColor3: color, BorderSizePixel: 0, AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromOffset(CX + x, CY + y), Size: UDim2.fromOffset(w, h), Rotation: turn, ZIndex: z }, box);
    corner(f, round);
    return f;
  };
  const shell = Color3.fromRGB(92, 60, 38);
  const edge = Color3.fromRGB(58, 36, 23);
  // Triggers and shoulders behind, then the grips and the face of it.
  for (const s of [-1, 1]) {
    part(s * 66, -84, 48, 28, C.wood, 9, 2);
    part(s * 70, -66, 76, 20, C.wood, 9, 3);
    part(s * 100, 38, 66, 130, edge, 33, 2, s * -16);
    part(s * 100, 34, 58, 122, shell, 29, 4, s * -16);
  }
  part(0, -8, 246, 104, edge, 44, 3);
  part(0, -10, 238, 98, shell, 42, 5);
  part(0, 30, 130, 52, shell, 24, 5);
  for (const [x, y] of [[-78, -20], [38, 32]]) {
    stroke(part(x, y, 42, 42, edge, 21, 6), C.dark, 2, 0.4);
    part(x, y, 28, 28, C.secondary, 14, 7);
    part(x, y, 18, 18, shell, 9, 8);
  }
  part(-38, 32, 14, 44, C.dark, 4, 6);
  part(-38, 32, 44, 14, C.dark, 4, 6);
  for (const [x, y, color] of [[78, -40, C.hay], [98, -20, C.bad], [58, -20, C.sky], [78, 0, C.good]] as [number, number, Color3][]) stroke(part(x, y, 18, 18, color, 9, 6), C.dark, 1.5, 0.4);
  for (const x of [-12, 12]) part(x, -24, 12, 7, C.dark, 4, 6);

  const label = (s: Spot, side: -1 | 1) => {
    const y = 14 + s.row * 37;
    const does = s.fixed ?? PAD_ACTIONS.filter((a) => pad[a] === s.button).map((a) => SHORT[a]).join(', ');
    const on = does !== '';
    const from = new Vector2(side < 0 ? 182 : W - 182, y);
    const to = new Vector2(CX + s.x, CY + s.y);
    const d = to.sub(from);
    const line = make('Frame', { BackgroundColor3: on ? C.hay : C.muted, BackgroundTransparency: on ? 0.35 : 0.75, BorderSizePixel: 0, AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromOffset((from.X + to.X) / 2, (from.Y + to.Y) / 2), Size: UDim2.fromOffset(d.Magnitude, 1.5), Rotation: math.deg(math.atan2(d.Y, d.X)), ZIndex: 9 }, box);
    line.Name = 'Lead';
    corner(make('Frame', { BackgroundColor3: on ? C.hay : C.muted, BackgroundTransparency: on ? 0 : 0.5, BorderSizePixel: 0, AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromOffset(to.X, to.Y), Size: UDim2.fromOffset(6, 6), ZIndex: 10 }, box), 3);
    const pill = make('Frame', { BackgroundColor3: C.pill, BorderSizePixel: 0, AnchorPoint: new Vector2(side < 0 ? 0 : 1, 0.5), Position: UDim2.fromOffset(side < 0 ? 0 : W, y), Size: UDim2.fromOffset(182, 30), ZIndex: 10 }, box);
    corner(pill, 8);
    const name = padName(s.button).gsub('Left stick click', 'L stick')[0].gsub('Right stick click', 'R stick')[0].gsub('D%-pad', 'Pad')[0];
    title(pill, { Text: name, Position: UDim2.fromOffset(8, 0), Size: new UDim2(0, 58, 1, 0), TextScaled: false, TextSize: 13, TextColor3: C.hay, TextXAlignment: Enum.TextXAlignment.Left, ZIndex: 11 });
    title(pill, { Text: on ? does : 'Nothing', Position: UDim2.fromOffset(68, 0), Size: new UDim2(1, -74, 1, 0), TextScaled: false, TextSize: 13, TextColor3: on ? C.light : C.muted, TextXAlignment: Enum.TextXAlignment.Left, TextTruncate: Enum.TextTruncate.AtEnd, ZIndex: 11 });
  };
  for (const s of LEFT) label(s, -1);
  for (const s of RIGHT) label(s, 1);
}
