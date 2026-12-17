import { CollectionService, Workspace } from '@rbxts/services';
import { heightAt, type FarmPlan } from 'shared/mapgen';
import { TEAM_COLORS } from 'shared/net';
import { hideShell, placeArt, weldArt } from './dress';

/**
 * Team bases (plan 10.11): in the team modes each side's home (its coop, or its home barn in the
 * Golden Egg Heist) is dressed for its team: tall banner poles in a ring round the yard, painted
 * fence boards in the team colour, bunting strung between the poles and coloured lanterns that
 * light up at dusk. Each piece is a ready-made model from art/props/basedress.py when uploaded.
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

/** Weld a piece of cloth's trim to it, so it goes wherever the cloth is moved. */
function weldTo(to: BasePart, p: BasePart): void {
  const w = new Instance('WeldConstraint');
  w.Part0 = to;
  w.Part1 = p;
  w.Parent = p;
  p.Anchored = false;
  p.Massless = true;
}

function banner(parent: Instance, foot: Vector3, facing: number, color: Color3): Vector3 {
  const h = 22;
  const shell: BasePart[] = [];
  shell.push(part(parent, new Vector3(0.7, h, 0.7), new CFrame(foot.add(new Vector3(0, h / 2, 0))), POLE, Enum.Material.Wood));
  const ball = part(parent, new Vector3(1.3, 1.3, 1.3), new CFrame(foot.add(new Vector3(0, h + 0.4, 0))), Color3.fromRGB(240, 200, 70), Enum.Material.Metal);
  ball.Shape = Enum.PartType.Ball;
  shell.push(ball);
  // A hanging banner: a long cloth with a cream stripe and a swallowtail notch.
  const turn = CFrame.Angles(0, facing, 0);
  const top = new CFrame(foot.add(new Vector3(0, h - 1.2, 0))).mul(turn);
  shell.push(part(parent, new Vector3(4.2, 0.35, 0.35), top.mul(new CFrame(2.2, 0, 0)), POLE, Enum.Material.Wood));
  // The cloth's top edge is tucked into the arm, so it hangs from it rather than under it.
  const cloth = part(parent, new Vector3(3.6, 9, 0.15), top.mul(new CFrame(2.3, -4.4, 0)), color, Enum.Material.Fabric);
  cloth.Name = 'Banner';
  const stripe = part(parent, new Vector3(3.62, 0.9, 0.17), top.mul(new CFrame(2.3, -2, 0)), CREAM, Enum.Material.Fabric);
  // The swallowtail points, thinner than the cloth so the overlap never shares a face with it.
  const tails = [-1, 1].map((side) =>
    part(parent, new Vector3(1.4, 1.4, 0.12), top.mul(new CFrame(2.3 + side * 1.1, -9.1, 0)).mul(CFrame.Angles(0, 0, math.rad(45))), color, Enum.Material.Fabric),
  );
  // For clients to swing gently about the arm (the hinge's Y axis runs along it).
  cloth.SetAttribute('Hinge', top.mul(CFrame.Angles(0, 0, math.pi / 2)));
  CollectionService.AddTag(cloth, 'Flag');
  for (const bit of [stripe, ...tails]) weldTo(cloth, bit);
  // The cloth model (folds, crest, fringe) welded on so it swings with the part (plan 2.01);
  // the plain cloth stays as the invisible part the clients swing.
  if (weldArt(cloth, 'basebanner', 1, { teamcloth: color })) {
    cloth.Transparency = 1;
    stripe.Destroy();
    for (const t of tails) t.Destroy();
  }
  // A lantern at head height.
  // A lantern at head height, against the pole; tagged "Lamp" so clients light it at dusk.
  const lamp = part(parent, new Vector3(1, 1.4, 1), new CFrame(foot.add(new Vector3(0, 7, 0))).mul(turn).mul(new CFrame(0.84, 0, 0)), color, Enum.Material.Glass);
  lamp.Name = 'Lantern';
  const light = new Instance('PointLight');
  light.Color = color;
  light.Range = 18;
  light.Brightness = 1.6;
  light.Shadows = false;
  light.Enabled = false;
  light.Parent = lamp;
  CollectionService.AddTag(lamp, 'Lamp');
  shell.push(part(parent, new Vector3(1.3, 0.25, 1.3), new CFrame(foot.add(new Vector3(0, 7.82, 0))).mul(turn).mul(new CFrame(0.84, 0, 0)), POLE, Enum.Material.Metal));
  // The ready-made pole (forged arm, iron bands, lantern cage) over the plain one, once uploaded.
  if (placeArt(parent, 'basepole', new CFrame(foot).mul(turn))) hideShell(shell);
  return foot.add(new Vector3(0, h - 0.5, 0));
}

/** Bunting: little flags hung from a string that dips between two pole tops. */
function bunting(parent: Instance, a: Vector3, b: Vector3, color: Color3): void {
  // The ready-made run (rope and nine cloth pennants, plan 2.02) is 18.7 long along its X:
  // turned to run from a to b and scaled to the gap.
  const span = b.sub(a).Magnitude;
  if (placeArt(parent, 'bunting', CFrame.lookAt(a, b).mul(CFrame.Angles(0, math.pi / 2, 0)), { teamcloth: color }, span / 18.7)) return;
  const n = math.max(4, math.floor(a.sub(b).Magnitude / 3));
  const along = b.sub(a).Unit;
  const at = (t: number) => a.Lerp(b, t).sub(new Vector3(0, math.sin(t * math.pi) * 3, 0));
  for (let i = 0; i < n; i++) {
    // The string, in straight runs between the flags.
    const p0 = at(i / n);
    const p1 = at((i + 1) / n);
    const run = part(parent, new Vector3(0.08, 0.08, p1.sub(p0).Magnitude), CFrame.lookAt(p0.Lerp(p1, 0.5), p1), CREAM, Enum.Material.Fabric);
    run.Name = 'BuntingString';
    if (i === 0) continue;
    // Each flag a diamond hung by its top corner from the string.
    const flag = part(parent, new Vector3(1.1, 1.1, 0.1), CFrame.lookAt(p0, p0.add(along.Cross(new Vector3(0, 1, 0)))).mul(new CFrame(0, -0.78, 0)).mul(CFrame.Angles(0, 0, math.rad(45))), i % 2 === 0 ? color : CREAM, Enum.Material.Fabric);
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
      const cream = part(home, new Vector3(9, 1.2, 0.4), cf.add(new Vector3(0, 1.6, 0)), CREAM, Enum.Material.WoodPlanks);
      cream.CanCollide = true;
      const fence: BasePart[] = [board, cream];
      // A post at each end, behind the boards, down into the ground where it stands.
      for (const e of [-1, 1]) {
        const foot = cf.mul(new CFrame(e * 4.2, 0, 0.45));
        const g = heightAt(plan, foot.X, foot.Z) - 0.6;
        const top = y + 4.2;
        const post = part(home, new Vector3(0.6, top - g, 0.5), new CFrame(foot.X, (top + g) / 2, foot.Z).mul(foot.Rotation), POLE, Enum.Material.Wood);
        post.CanCollide = true;
        fence.push(post);
      }
      // The ready-made section (team board, cream board, capped posts), once uploaded; the plain
      // parts stay as its invisible collisions.
      if (placeArt(home, 'basefence', cf, { teamtrim: color })) hideShell(fence);
    }
  });
}
