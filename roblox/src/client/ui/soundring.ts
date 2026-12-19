import { Players, RunService, Workspace } from '@rbxts/services';
import { playerSettings } from '../settings';
import { heardHook, type HeardKind } from '../sound';
import { drawIcon, type DrawnIcon } from './draw';
import { C, corner, make, stroke } from './style';

/**
 * Sounds as marks round the crosshair (AAA audit 10.15), for players who can't hear them: feet, shots
 * and jetpacks, each on the side it came from. It is told only about sounds the game really played
 * from where you stand (client/sound.ts), so it shows nothing a player with sound couldn't hear.
 */
const RADIUS = 165;
const LIFE = 1.1;
const MOST = 8;
/** Two of a kind this close together (radians) are one mark. */
const SAME = math.rad(22);
const ICONS: Record<HeardKind, DrawnIcon> = { steps: 'steps', shot: 'crosshair', jet: 'jet' };
/** Sounds this close are your own: at your feet, on your back, at the end of your gun. */
const OWN: Record<HeardKind, number> = { steps: 5, shot: 9, jet: 5 };

interface Mark {
  kind: HeardKind;
  at: Vector3;
  t: number;
  /** 1 right beside you, 0 at the edge of hearing. */
  near: number;
  holder: Frame;
  scale: UIScale;
  fade: CanvasGroup;
}

function bearing(cam: CFrame, at: Vector3): number {
  const rel = cam.VectorToObjectSpace(at.sub(cam.Position));
  return math.atan2(rel.X, -rel.Z);
}

export function startSoundRing(): void {
  const player = Players.LocalPlayer;
  const gui = make('ScreenGui', { Name: 'CluckstormSoundRing', ResetOnSpawn: false, IgnoreGuiInset: true, ScreenInsets: Enum.ScreenInsets.None, DisplayOrder: 1 }, player.WaitForChild('PlayerGui'));
  const centre = make('Frame', { BackgroundTransparency: 1, Position: UDim2.fromScale(0.5, 0.5), Size: UDim2.fromOffset(0, 0) }, gui);
  const marks: Mark[] = [];

  heardHook.fn = (kind, at, near) => {
    if (!playerSettings().soundRing) return;
    const cam = Workspace.CurrentCamera;
    const root = player.Character?.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
    const hum = player.Character?.FindFirstChildOfClass('Humanoid');
    if (!cam || !root || !hum || hum.Health <= 0 || root.Position.sub(at).Magnitude < OWN[kind]) return;
    const way = bearing(cam.CFrame, at);
    const same = marks.find((m) => {
      const gap = math.abs(bearing(cam.CFrame, m.at) - way) % (math.pi * 2);
      return m.kind === kind && math.min(gap, math.pi * 2 - gap) < SAME;
    });
    if (same) {
      same.at = at;
      same.t = 0;
      same.near = math.max(same.near * 0.8, near);
      return;
    }
    if (marks.size() >= MOST) marks.shift()?.holder.Destroy();
    const holder = make('Frame', { BackgroundTransparency: 1, AnchorPoint: new Vector2(0.5, 0.5), Size: UDim2.fromOffset(40, 40) }, centre);
    const scale = make('UIScale', {}, holder);
    const fade = make('CanvasGroup', { BackgroundTransparency: 1, Size: UDim2.fromScale(1, 1) }, holder);
    const disc = make('Frame', { BackgroundColor3: C.dark, BackgroundTransparency: 0.2, BorderSizePixel: 0, AnchorPoint: new Vector2(0.5, 0.5), Position: UDim2.fromScale(0.5, 0.5), Size: UDim2.fromOffset(34, 34) }, fade);
    corner(disc, 17);
    stroke(disc, kind === 'shot' ? C.warn : C.hay, 2);
    drawIcon(disc, ICONS[kind], 22, C.light, C.dark);
    marks.push({ kind, at, t: 0, near, holder, scale, fade });
  };

  RunService.RenderStepped.Connect((dt) => {
    const cam = Workspace.CurrentCamera;
    for (let i = marks.size() - 1; i >= 0; i--) {
      const m = marks[i];
      m.t += dt;
      if (m.t >= LIFE || !cam) {
        m.holder.Destroy();
        marks.remove(i);
        continue;
      }
      const a = bearing(cam.CFrame, m.at);
      m.holder.Position = UDim2.fromOffset(math.sin(a) * RADIUS, -math.cos(a) * RADIUS);
      m.scale.Scale = 0.75 + m.near * 0.4;
      const k = m.t / LIFE;
      m.fade.GroupTransparency = 1 - (0.45 + m.near * 0.55) * (1 - k * k);
    }
  });
}
