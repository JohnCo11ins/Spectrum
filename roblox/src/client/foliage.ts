import { CollectionService, Players, RunService, Workspace } from '@rbxts/services';
import { fxScale } from './fxbudget';
import { perf } from './perf';

/**
 * Crops and leaves that move (plan 5.07, 5.10). The server tags crop rows "Crop" and tree
 * canopies "Leaves", each with a "Root" attribute: the point it bends at. Here, near the
 * camera, crops sway with the wind and lean away from any animal pushing through them, and
 * leaves rock gently. Everything is moved locally with one BulkMoveTo per frame.
 */
interface Plant {
  part: BasePart;
  base: CFrame;
  root: Vector3;
  lean: Vector3;
  crop: boolean;
  moved: boolean;
}

const PUSH = 7;

export function startFoliage(): void {
  // Short grass, so it doesn't hide feet and pickups (plan 5.04).
  pcall(() => (Workspace.Terrain.GrassLength = 0.35));
  const plants = new Map<BasePart, Plant>();
  const add = (inst: Instance, crop: boolean) => {
    if (!inst.IsA('BasePart')) return;
    const root = inst.GetAttribute('Root');
    if (!typeIs(root, 'Vector3')) return;
    plants.set(inst, { part: inst, base: inst.CFrame, root, lean: Vector3.zero, crop, moved: false });
  };
  for (const [tag, crop] of [['Crop', true], ['Leaves', false]] as const) {
    for (const p of CollectionService.GetTagged(tag)) add(p, crop);
    CollectionService.GetInstanceAddedSignal(tag).Connect((p) => add(p, crop));
    CollectionService.GetInstanceRemovedSignal(tag).Connect((p) => {
      if (p.IsA('BasePart')) plants.delete(p);
    });
  }

  // Only plants near the camera move. Which ones are near is worked out a few times a second,
  // not every frame, so a farm with thousands of crop rows costs little (12.01).
  let clock = 0;
  let near: Plant[] = [];
  let sorted = -1;
  RunService.RenderStepped.Connect((dt) => {
    clock += dt;
    const cam = Workspace.CurrentCamera;
    if (!cam || fxScale() < 0.4) return;
    const eye = cam.CFrame.Position;
    const parts: BasePart[] = [];
    const frames: CFrame[] = [];
    if (clock - sorted > 0.4) {
      sorted = clock;
      const range = perf().sway;
      near = [];
      for (const [, p] of plants) {
        const off = p.root.sub(eye);
        if (off.X * off.X + off.Z * off.Z <= range * range) near.push(p);
        else if (p.moved) {
          // Out of range: put it back upright once.
          parts.push(p.part);
          frames.push(p.base);
          p.moved = false;
          p.lean = Vector3.zero;
        }
      }
    }
    const wind = Workspace.GlobalWind;
    const flatWind = new Vector3(wind.X, 0, wind.Z);
    const windDir = flatWind.Magnitude > 0.1 ? flatWind.Unit : new Vector3(1, 0, 0);
    const strength = math.clamp(flatWind.Magnitude / 16, 0.4, 1.8);
    const pushers: Vector3[] = [];
    for (const pl of Players.GetPlayers()) {
      const r = pl.Character?.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
      if (r) pushers.push(r.Position);
    }
    const k = math.min(1, dt * 7);
    for (const p of near) {
      if (!p.part.Parent) continue;
      // Wind: a gusting lean downwind, rolling across the field in waves.
      const wave = math.sin(clock * 1.7 - (p.root.X * windDir.X + p.root.Z * windDir.Z) * 0.06);
      let target = windDir.mul((p.crop ? 0.05 + wave * 0.06 : 0.008 + wave * 0.012) * strength);
      if (p.crop)
        for (const at of pushers) {
          const dx = p.root.X - at.X;
          const dz = p.root.Z - at.Z;
          const d = math.sqrt(dx * dx + dz * dz);
          if (d < PUSH && d > 0.01 && math.abs(at.Y - p.root.Y) < 12)
            target = target.add(new Vector3(dx / d, 0, dz / d).mul((1 - d / PUSH) * 0.9));
        }
      p.lean = p.lean.add(target.sub(p.lean).mul(k));
      const angle = p.lean.Magnitude;
      if (angle < 1e-4) continue;
      const axis = new Vector3(0, 1, 0).Cross(p.lean.div(angle));
      const pivot = new CFrame(p.root);
      parts.push(p.part);
      frames.push(pivot.mul(CFrame.fromAxisAngle(axis, angle)).mul(pivot.Inverse().mul(p.base)));
      p.moved = true;
    }
    if (parts.size() > 0) Workspace.BulkMoveTo(parts, frames, Enum.BulkMoveMode.FireCFrameChanged);
  });
}
