import { Workspace } from '@rbxts/services';
import { heightAt, type FarmPlan } from 'shared/mapgen';
import { TEAM_COLORS } from 'shared/net';

/**
 * Team bases (plan 10.11): in the team modes each side's home (its coop, or its home barn in the
 * Golden Egg Heist) is dressed for its team: tall banner poles in a ring round the yard, painted
 * fence boards in the team colour, bunting strung between the poles and coloured lanterns that
 * light up at dusk.
 */
const POLE = Color3.fromRGB(110, 76, 46);
const CREAM = Color3.fromRGB(245, 236, 214);
let folder: Folder | undefined;

function part(parent: Instance, size: Vector3, cf: CFrame, color: Color3, material: Enum.Material = Enum.Material.SmoothPlastic): Part {
  const p = new Instance('Part');
  p.Size = size;
  p.CFrame = cf;
  p.Color = color;
  p.Material = material;
  p.Anchored = true;
  p.CanCollide = false;
  p.CanQuery = false;
  p.CanTouch = false;
  p.TopSurface = Enum.SurfaceType.Smooth;
  p.BottomSurface = Enum.SurfaceType.Smooth;
  p.Parent = parent;
  return p;
}

function banner(parent: Instance, foot: Vector3, facing: number, color: Color3): Vector3 {
  const h = 22;
  part(parent, new Vector3(0.7, h, 0.7), new CFrame(foot.add(new Vector3(0, h / 2, 0))), POLE, Enum.Material.Wood);
  part(parent, new Vector3(1.3, 1.3, 1.3), new CFrame(foot.add(new Vector3(0, h + 0.4, 0))), Color3.fromRGB(240, 200, 70), Enum.Material.Metal).Shape =
    Enum.PartType.Ball;
  // A hanging banner: a long cloth with a cream stripe and a swallowtail notch.
  const turn = CFrame.Angles(0, facing, 0);
  const top = new CFrame(foot.add(new Vector3(0, h - 1.2, 0))).mul(turn);
  part(parent, new Vector3(4.2, 0.35, 0.35), top.mul(new CFrame(2.2, 0, 0)), POLE, Enum.Material.Wood);
  const cloth = part(parent, new Vector3(3.6, 9, 0.15), top.mul(new CFrame(2.3, -4.8, 0)), color, Enum.Material.Fabric);
  cloth.Name = 'Banner';
  part(parent, new Vector3(3.62, 0.9, 0.17), top.mul(new CFrame(2.3, -2.2, 0)), CREAM, Enum.Material.Fabric);
  for (const side of [-1, 1])
    part(parent, new Vector3(1.4, 1.4, 0.16), top.mul(new CFrame(2.3 + side * 1.1, -9.6, 0)).mul(CFrame.Angles(0, 0, math.rad(45))), color, Enum.Material.Fabric);
  // A lantern at head height.
  const lamp = part(parent, new Vector3(1, 1.4, 1), new CFrame(foot.add(new Vector3(0, 7, 0))).mul(turn).mul(new CFrame(0.9, 0, 0)), color, Enum.Material.Neon);
  lamp.Name = 'Lantern';
  const light = new Instance('PointLight');
  light.Color = color;
  light.Range = 18;
  light.Brightness = 1.6;
  light.Shadows = false;
  light.Parent = lamp;
  return foot.add(new Vector3(0, h - 0.5, 0));
}

/** Bunting: little triangular flags hung in a dip between two pole tops. */
function bunting(parent: Instance, a: Vector3, b: Vector3, color: Color3): void {
  const n = math.max(4, math.floor(a.sub(b).Magnitude / 3));
  for (let i = 1; i < n; i++) {
    const t = i / n;
    const sag = math.sin(t * math.pi) * 3;
    const at = a.Lerp(b, t).sub(new Vector3(0, sag, 0));
    const along = b.sub(a).Unit;
    const flag = part(parent, new Vector3(1.1, 1.1, 0.1), CFrame.lookAt(at, at.add(along.Cross(new Vector3(0, 1, 0)))).mul(CFrame.Angles(0, 0, math.rad(45))), i % 2 === 0 ? color : CREAM, Enum.Material.Fabric);
    flag.Name = 'Bunting';
  }
}

export function clearBases(): void {
  folder?.Destroy();
  folder = undefined;
}

/** Dress both teams' homes (call after the farm is built, team modes only). */
export function dressBases(plan: FarmPlan, homeBarns: boolean): void {
  clearBases();
  folder = new Instance('Folder');
  folder.Name = 'TeamBases';
  folder.Parent = Workspace;
  plan.flagBases.forEach((base, team) => {
    // The egg mode's homes are the big team barns, already dressed in the team colour inside:
    // poles and bunting there only clutter the egg's stage.
    if (homeBarns) return;
    const color = TEAM_COLORS[team];
    const home = new Instance('Model');
    home.Name = `Base${team}`;
    home.Parent = folder;
    // Facing the middle of the map, poles in an arc in front and to the sides of the home.
    const toMid = math.atan2(-base.z, -base.x);
    const r = homeBarns ? 42 : 34;
    const tops: Vector3[] = [];
    for (let i = 0; i < 6; i++) {
      const a = toMid + math.rad(-80 + i * 32);
      const x = base.x + math.cos(a) * r;
      const z = base.z + math.sin(a) * r;
      tops.push(banner(home, new Vector3(x, heightAt(plan, x, z) - 0.5, z), -a, color));
    }
    for (let i = 0; i < tops.size() - 1; i++) bunting(home, tops[i], tops[i + 1], color);
    // Painted fence boards between the poles, low enough to jump.
    for (let i = 0; i < 5; i++) {
      const a = toMid + math.rad(-80 + i * 32 + 16);
      const x = base.x + math.cos(a) * r;
      const z = base.z + math.sin(a) * r;
      const y = heightAt(plan, x, z);
      const cf = new CFrame(new Vector3(x, y + 1.6, z)).mul(CFrame.Angles(0, -a + math.pi / 2, 0));
      const board = part(home, new Vector3(9, 1.2, 0.4), cf, color, Enum.Material.WoodPlanks);
      board.CanCollide = true;
      board.Name = 'PaintedFence';
      part(home, new Vector3(9, 1.2, 0.4), cf.add(new Vector3(0, 1.6, 0)), CREAM, Enum.Material.WoodPlanks).CanCollide = true;
    }
  });
}
