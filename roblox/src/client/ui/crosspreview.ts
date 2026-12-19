import { WEAPONS } from 'shared/weapons';
import type { PlayerSettings } from 'shared/settings';
import { Crosshair } from '../crosshair';
import { art } from '../showfarm';
import { C, corner, make, stroke, title } from './style';

/**
 * The crosshair as it will look in a match (AAA audit 10.11), over a corner of the farm with both
 * light and dark in it: pale sky and straw on one side, the barn's dark doorway on the other.
 * Two are drawn, one over each, and they follow every change.
 */
export function crossPreview(parent: Instance, x: number, y: number, w: number, h: number): (s: PlayerSettings) => void {
  const box = make('Frame', { Name: 'CrossPreview', BackgroundColor3: Color3.fromRGB(255, 255, 255), BorderSizePixel: 0, ClipsDescendants: true, Position: UDim2.fromOffset(x, y), Size: UDim2.fromOffset(w, h) }, parent);
  corner(box, 10);
  make('UIGradient', { Rotation: 90, Color: new ColorSequence([
    new ColorSequenceKeypoint(0, Color3.fromRGB(150, 190, 226)), new ColorSequenceKeypoint(0.62, Color3.fromRGB(255, 226, 176)),
    new ColorSequenceKeypoint(0.63, Color3.fromRGB(150, 138, 66)), new ColorSequenceKeypoint(1, Color3.fromRGB(112, 104, 48)),
  ]) }, box);
  const vp = make('ViewportFrame', { BackgroundTransparency: 1, Size: UDim2.fromScale(1, 1), Ambient: Color3.fromRGB(150, 132, 112), LightColor: Color3.fromRGB(255, 226, 176), LightDirection: new Vector3(-0.6, -0.8, -0.7) }, box);
  corner(vp, 10);
  const here = new CFrame();
  art(vp, 'homebarn', new CFrame(0, 0, 0).mul(CFrame.Angles(0, math.pi, 0)), undefined, 1, 1, [], here);
  art(vp, 'baleround', new CFrame(-47, 0, 44).mul(CFrame.Angles(0, 0.5, 0)), undefined, 1.6, 1, [], here);
  art(vp, 'balesquare', new CFrame(-34, 0, 54).mul(CFrame.Angles(0, 0.3, 0)), undefined, 1.4, 1, [], here);
  const cam = make('Camera', { FieldOfView: 34, CFrame: CFrame.lookAt(new Vector3(-22, 9, 118), new Vector3(-22, 10, 0)) }, vp);
  vp.CurrentCamera = cam;

  const spots = [0.25, 0.75].map((k) => {
    const point = make('Frame', { BackgroundTransparency: 1, Position: UDim2.fromScale(k, 0.5), Size: UDim2.fromOffset(0, 0), ZIndex: 3 }, box);
    const size = make('UIScale', {}, point);
    return { cross: new Crosshair(point), size };
  });
  const tag = title(box, { Text: 'HOW IT LOOKS', Position: UDim2.fromOffset(8, 6), Size: UDim2.fromOffset(112, 20), TextScaled: false, TextSize: 13, TextColor3: C.light, BackgroundColor3: C.dark, BackgroundTransparency: 0.35, ZIndex: 4 });
  corner(tag, 8);
  stroke(box, C.hay, 1.5, 0.5);
  // The spread of a middling weapon, as it stands at the usual field of view.
  const gap = (WEAPONS.CornPopper.spread * 720) / 70 + 4;
  return (s) => {
    for (const p of spots) {
      p.size.Scale = s.crossSize;
      p.cross.draw(s, { gap, ring: false, ringSize: 26, dim: 0 });
    }
  };
}
