import { Players, RunService, Workspace } from '@rbxts/services';
import { pickerStatus } from './pickerStage';
import { inputGate } from './binds';
import { moveStatus } from './controller';
import { TEX } from './weaponfx';

/**
 * A soft ring on the ground straight below while you're high up, so you can tell where you'll come
 * down (AAA audit 3.17). It is drawn on this screen only: nobody else sees where you'll land.
 */
const FROM = 15;
const REACH = 400;

/** Lying on what a ray hit, a little off it. */
function flatOn(hit: RaycastResult, off: number): CFrame {
  const n = hit.Normal;
  const side = math.abs(n.X) > 0.9 ? new Vector3(0, 0, 1) : new Vector3(1, 0, 0);
  return CFrame.fromMatrix(hit.Position.add(n.mul(off)), side.sub(n.mul(side.Dot(n))).Unit, n);
}

export function startLanding(): void {
  const player = Players.LocalPlayer;
  const disc = new Instance('Part');
  disc.Name = 'LandingRing';
  disc.Anchored = true;
  disc.CanCollide = false;
  disc.CanQuery = false;
  disc.CanTouch = false;
  disc.CastShadow = false;
  disc.Transparency = 1;
  disc.Size = new Vector3(6, 0.1, 6);
  // On a SurfaceGui rather than a decal, so it shows at night too.
  const face = new Instance('SurfaceGui');
  face.Face = Enum.NormalId.Top;
  face.LightInfluence = 0;
  face.CanvasSize = new Vector2(256, 256);
  face.Parent = disc;
  const ring = new Instance('ImageLabel');
  ring.Size = UDim2.fromScale(1, 1);
  ring.BackgroundTransparency = 1;
  ring.Image = TEX.ring;
  ring.ImageColor3 = Color3.fromRGB(255, 240, 200);
  ring.ImageTransparency = 1;
  ring.Parent = face;
  // In first person your body is hidden, and its shadow with it: a soft patch stands in, so you
  // can see your feet's place on the ground (3.15).
  const shade = disc.Clone();
  shade.Name = 'OwnShadow';
  shade.ClearAllChildren();
  const dark = new Instance('Decal');
  dark.Face = Enum.NormalId.Top;
  dark.Parent = shade;
  dark.Texture = TEX.smoke;
  dark.Color3 = new Color3(0, 0, 0);
  const params = new RaycastParams();
  params.FilterType = Enum.RaycastFilterType.Exclude;
  params.RespectCanCollide = true;
  let shown = 0;

  RunService.RenderStepped.Connect((dt) => {
    const cam = Workspace.CurrentCamera;
    const character = player.Character;
    const root = character?.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
    const hum = character?.FindFirstChildOfClass('Humanoid');
    let want = 0;
    let dim = 0;
    if (cam && character && root && hum && hum.Health > 0 && cam.CameraType === Enum.CameraType.Custom && !pickerStatus.open && !inputGate.blocked) {
      params.FilterDescendantsInstances = [character, cam];
      const hit = Workspace.Raycast(root.Position, new Vector3(0, -REACH, 0), params);
      const high = hit ? hit.Distance : 0;
      if (hit && moveStatus.firstPerson && high < FROM + 8) {
        // Wider and fainter the higher you are.
        dim = 0.6 * (1 - math.clamp((high - 4) / (FROM + 4), 0, 1));
        const size = 4.5 + high * 0.25;
        shade.Size = new Vector3(size, 0.1, size);
        shade.CFrame = flatOn(hit, 0.12);
      }
      if (hit && high > FROM) {
        want = math.clamp((high - FROM) / 8, 0, 1);
        // Bigger from higher up, so it stays about as easy to see.
        const size = math.clamp(5 + high * 0.06, 6, 22);
        disc.Size = new Vector3(size, 0.1, size);
        disc.CFrame = flatOn(hit, 0.25);
      }
    }
    shown += (want - shown) * math.min(1, dt * 8);
    ring.ImageTransparency = 1 - shown * 0.65;
    disc.Parent = shown > 0.02 ? cam : undefined;
    dark.Transparency = 1 - dim;
    shade.Parent = dim > 0.02 ? cam : undefined;
  });
}
