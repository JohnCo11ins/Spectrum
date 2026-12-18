import { Players, RunService, Workspace } from '@rbxts/services';
import { pickerStatus } from './pickerStage';
import { inputGate } from './binds';
import { TEX } from './weaponfx';

/**
 * A soft ring on the ground straight below while you're high up, so you can tell where you'll come
 * down (AAA audit 3.17). It is drawn on this screen only: nobody else sees where you'll land.
 */
const FROM = 15;
const REACH = 400;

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
  const ring = new Instance('Decal');
  ring.Face = Enum.NormalId.Top;
  ring.Texture = TEX.ring;
  ring.Color3 = Color3.fromRGB(255, 240, 200);
  ring.Transparency = 1;
  ring.Parent = disc;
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
    if (cam && character && root && hum && hum.Health > 0 && cam.CameraType === Enum.CameraType.Custom && !pickerStatus.open && !inputGate.blocked && hum.FloorMaterial === Enum.Material.Air) {
      params.FilterDescendantsInstances = [character, cam];
      const hit = Workspace.Raycast(root.Position, new Vector3(0, -REACH, 0), params);
      const high = hit ? hit.Distance : 0;
      if (hit && high > FROM) {
        want = math.clamp((high - FROM) / 8, 0, 1);
        // Bigger from higher up, so it stays about as easy to see.
        const size = math.clamp(5 + high * 0.06, 6, 22);
        disc.Size = new Vector3(size, 0.1, size);
        const n = hit.Normal;
        const side = math.abs(n.X) > 0.9 ? new Vector3(0, 0, 1) : new Vector3(1, 0, 0);
        disc.CFrame = CFrame.fromMatrix(hit.Position.add(n.mul(0.25)), side.sub(n.mul(side.Dot(n))).Unit, n);
      }
    }
    shown += (want - shown) * math.min(1, dt * 8);
    ring.Transparency = 1 - shown * 0.65;
    disc.Parent = shown > 0.02 ? cam : undefined;
  });
}
