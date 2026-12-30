import { heightAt, CLUTTER, type FarmPlan } from 'shared/mapgen';
import { TOP_Y, type CampPiece, type Stump } from 'shared/mountain';
import { Builder, C, UP } from '../world/builder';
import { dress } from '../world/dress';
import { clutter } from '../world/kits';

/**
 * Dressing for Chopper Hill (remediation phase 3): the camp on the hilltop (3.05) and the stumps
 * and felled logs in the kill zone (3.03). Laid out by planMountain (shared/mountain.ts), so every
 * server builds the same hill from the seed. The parts are what you bump into and climb; the finished
 * models (art/props/hilltop.py) are drawn over them, as with the farm's props (dress.ts).
 */

const BARK = Color3.fromRGB(78, 60, 44);
const CUT = Color3.fromRGB(198, 162, 114);
const OLIVE = Color3.fromRGB(86, 96, 62);
const STEEL = Color3.fromRGB(70, 72, 74);
const BAGS = [Color3.fromRGB(176, 152, 108), Color3.fromRGB(160, 138, 98), Color3.fromRGB(186, 164, 120)];

function holder(parent: Instance, name: string): Model {
  const m = new Instance('Model');
  m.Name = name;
  m.Parent = parent;
  return m;
}

/** A lookout tower: four legs, cross braces, a railed platform with a roof, a ladder up the back. */
function tower(b: Builder): void {
  const H = 20;
  b.shell = true;
  for (const x of [-4, 4])
    for (const z of [-4, 4]) b.part(new Vector3(1, H + 8, 1), new CFrame(x, (H + 8) / 2, z), C.darkWood, Enum.Material.Wood);
  // X braces on each side, at two heights.
  const len = math.sqrt(8 * 8 + 9 * 9);
  const tilt = math.atan2(9, 8);
  for (const y of [5, 14.5])
    for (const side of [0, 1, 2, 3]) {
      const face = CFrame.Angles(0, (side * math.pi) / 2, 0).mul(new CFrame(0, y, 4));
      for (const s of [1, -1]) b.part(new Vector3(len, 0.45, 0.35), face.mul(CFrame.Angles(0, 0, s * tilt)), C.wood, Enum.Material.Wood);
    }
  // The platform, its rails (open at the back for the ladder) and the roof.
  b.part(new Vector3(10, 0.8, 10), new CFrame(0, H, 0), C.wood, Enum.Material.WoodPlanks);
  for (const [size, at] of [
    [new Vector3(9, 0.4, 0.4), new CFrame(0, H + 3.4, -4.2)],
    [new Vector3(0.4, 0.4, 9), new CFrame(-4.2, H + 3.4, 0)],
    [new Vector3(0.4, 0.4, 9), new CFrame(4.2, H + 3.4, 0)],
    [new Vector3(9, 0.4, 0.4), new CFrame(0, H + 1.8, -4.2)],
    [new Vector3(0.4, 0.4, 9), new CFrame(-4.2, H + 1.8, 0)],
    [new Vector3(0.4, 0.4, 9), new CFrame(4.2, H + 1.8, 0)],
    [new Vector3(3, 0.4, 0.4), new CFrame(-3, H + 3.4, 4.2)],
    [new Vector3(3, 0.4, 0.4), new CFrame(3, H + 3.4, 4.2)],
  ] as [Vector3, CFrame][])
    b.part(size, at, C.wood, Enum.Material.Wood);
  b.part(new Vector3(11.5, 0.4, 11.5), new CFrame(0, H + 8.2, 0.4).mul(CFrame.Angles(math.rad(6), 0, 0)), STEEL, Enum.Material.CorrodedMetal);
  // A ladder anyone can climb (a truss), up the back to the gap in the rail.
  const truss = new Instance('TrussPart');
  truss.Size = new Vector3(2, H, 2);
  truss.CFrame = b.origin.mul(new CFrame(0, H / 2, 5.1));
  truss.Anchored = true;
  truss.Color = C.darkWood;
  truss.Material = Enum.Material.Wood;
  truss.Parent = b.model;
  // A searchlight on the front rail, aimed out and down over the fence.
  b.shell = false;
  const lamp = b.part(new Vector3(1.6, 1.2, 1.4), new CFrame(0, H + 4.4, -4.2).mul(CFrame.Angles(math.rad(-22), 0, 0)), Color3.fromRGB(255, 246, 220), Enum.Material.Neon);
  lamp.CanCollide = false;
  lamp.CanQuery = false;
  // Goes out with the floodlights in a power cut (client/modes/laststand.ts).
  lamp.Name = 'TowerLamp';
  const beam = new Instance('SpotLight');
  beam.Face = Enum.NormalId.Front;
  beam.Angle = 40;
  beam.Range = 110;
  beam.Brightness = 3;
  beam.Color = Color3.fromRGB(255, 244, 220);
  beam.Shadows = false;
  beam.Parent = lamp;
  b.shell = true;
  b.part(new Vector3(1.4, 1.6, 1.6), new CFrame(0, H + 4.4, -3.4).mul(UP), STEEL, Enum.Material.Metal, 'Cylinder');
  b.shell = false;
  if (!dress(b.model, 'lookout', b.origin)) return;
  // The model has its own ladder and lamp housing: the climbable truss is hidden, and only a round glass glows.
  truss.Transparency = 1;
  lamp.Transparency = 1;
  const glass = b.part(new Vector3(0.12, 1.96, 1.96), new CFrame(0, H + 4.4, -4.2).mul(CFrame.Angles(math.rad(-22), 0, 0)).mul(new CFrame(0, 0, -0.55)).mul(CFrame.Angles(0, math.pi / 2, 0)), Color3.fromRGB(255, 246, 220), Enum.Material.Neon, 'Cylinder');
  glass.Name = 'TowerLamp';
  glass.CanCollide = false;
  glass.CanQuery = false;
}

/** A diesel generator on a skid, with fuel cans and a smoking exhaust. */
function generator(b: Builder): void {
  b.shell = true;
  b.part(new Vector3(6.4, 0.6, 3.6), new CFrame(0, 0.3, 0), STEEL, Enum.Material.DiamondPlate);
  b.part(new Vector3(5.4, 3.2, 3), new CFrame(0, 2.2, 0), OLIVE, Enum.Material.Metal);
  for (const x of [-1.6, -0.6, 0.4, 1.4]) b.part(new Vector3(0.5, 0.15, 2.4), new CFrame(x, 3.85, 0), STEEL, Enum.Material.Metal);
  // Control panel facing the pad, with a green running light.
  b.part(new Vector3(1.8, 1.4, 0.3), new CFrame(-1.4, 2.4, -1.6), STEEL, Enum.Material.Metal);
  b.shell = false;
  const run = b.part(new Vector3(0.3, 0.3, 0.2), new CFrame(-1.8, 2.8, -1.8), Color3.fromRGB(90, 255, 110), Enum.Material.Neon);
  run.CanCollide = false;
  const glow = new Instance('PointLight');
  glow.Range = 6;
  glow.Brightness = 0.8;
  glow.Color = Color3.fromRGB(90, 255, 110);
  glow.Parent = run;
  // The exhaust, puffing.
  b.shell = true;
  const pipe = b.part(new Vector3(4, 0.5, 0.5), new CFrame(2.3, 5.5, 1.1).mul(UP), Color3.fromRGB(96, 70, 52), Enum.Material.CorrodedMetal, 'Cylinder');
  const smoke = new Instance('ParticleEmitter');
  smoke.Texture = 'rbxassetid://95699298649893'; // painted puff, as the farmhouse chimney (kits.ts)
  smoke.Rate = 9;
  smoke.Lifetime = new NumberRange(2, 3.5);
  smoke.Speed = new NumberRange(2, 3);
  smoke.SpreadAngle = new Vector2(12, 12);
  smoke.EmissionDirection = Enum.NormalId.Right;
  smoke.Size = new NumberSequence([new NumberSequenceKeypoint(0, 0.6), new NumberSequenceKeypoint(1, 3.2)]);
  smoke.Transparency = new NumberSequence([new NumberSequenceKeypoint(0, 0.3), new NumberSequenceKeypoint(1, 1)]);
  smoke.Color = new ColorSequence(Color3.fromRGB(120, 120, 124));
  smoke.LightEmission = 0;
  smoke.Parent = pipe;
  // Fuel cans, and the cable running off across the ground.
  for (const [x, z, yaw] of [[3.9, -0.8, 0.2], [4.1, 0.9, -0.15]] as const)
    b.part(new Vector3(1, 1.4, 1.7), new CFrame(x, 0.7, z).mul(CFrame.Angles(0, yaw, 0)), Color3.fromRGB(176, 40, 32), Enum.Material.Metal);
  for (let k = 0; k < 4; k++) {
    const c = b.part(new Vector3(0.2, 0.2, 2.6), new CFrame(-3.4 - k * 0.3, 0.1, 1.6 + k * 2.4).mul(CFrame.Angles(0, 0.15 * (k % 2 === 0 ? 1 : -1), 0)), Color3.fromRGB(20, 20, 20), Enum.Material.Rubber);
    c.CanCollide = false;
  }
  b.shell = false;
  dress(b.model, 'generator', b.origin, 1, { body: Color3.fromRGB(124, 136, 88), hub: Color3.fromRGB(190, 44, 34), paint: Color3.fromRGB(236, 178, 48) });
  // The radio beacon it powers: a mast behind it with a lamp on top, seen from anywhere on the hilltop.
  // Each client colours the lamp by how the beacon is doing (client/modes/laststand.ts).
  const mast = (size: Vector3, at: CFrame) => {
    const p = b.part(size, at, STEEL, Enum.Material.Metal);
    p.CanCollide = false;
    p.CanQuery = false;
  };
  mast(new Vector3(0.45, 15, 0.45), new CFrame(-1.2, 7.5, 2));
  for (const [y, w] of [[9.5, 3.4], [11.5, 2.6], [13.2, 1.8]] as const) mast(new Vector3(w, 0.18, 0.18), new CFrame(-1.2, y, 2));
  const lamp = b.part(new Vector3(1.5, 1.5, 1.5), new CFrame(-1.2, 15.6, 2), Color3.fromRGB(90, 255, 110), Enum.Material.Neon, 'Ball');
  lamp.Name = 'BeaconLamp';
  lamp.CanCollide = false;
  lamp.CanQuery = false;
  const shine = new Instance('PointLight');
  shine.Range = 26;
  shine.Brightness = 1.6;
  shine.Color = lamp.Color;
  shine.Parent = lamp;
}

/** A curved wall of sandbags, three rows high, facing out (-Z). */
function sandbags(b: Builder, seed: number): void {
  // The modelled wall (art/props/hillfence.py) lies on these same bags, which then only stop shots and feet.
  b.shell = true;
  const R = 11;
  const rows: [number, number][] = [[8, 0], [7, 0.5], [5, 1.5]];
  let k = seed;
  rows.forEach(([n, shift], row) => {
    for (let i = 0; i < n; i++) {
      k = (k * 1103515245 + 12345) % 2147483648;
      const jitter = (k / 2147483648 - 0.5) * 0.18;
      const phi = (i - (n - 1) / 2) * 0.23 + shift * 0;
      const x = math.sin(phi) * R;
      const z = R - math.cos(phi) * R;
      // Plump, rounded bags, sitting up out of the grass: each is drawn as a stretched ball but stays
      // a solid block to shots and feet (a Ball part would be a small round one, with gaps between).
      const bag = b.part(
        new Vector3(2.7, 1.05, 1.5),
        new CFrame(x, 0.75 + row * 0.88, z).mul(CFrame.Angles(jitter * 0.4, -phi + jitter, jitter * 0.3)),
        BAGS[(i + row) % BAGS.size()],
        Enum.Material.Fabric,
      );
      const round = new Instance('SpecialMesh');
      round.MeshType = Enum.MeshType.Sphere;
      round.Parent = bag;
    }
  });
  b.shell = false;
  dress(b.model, 'sandbags', b.origin);
}

export function buildCamp(folder: Instance, plan: FarmPlan): void {
  const camp = plan.mountain?.camp;
  if (!camp) return;
  const root = holder(folder, 'Camp');
  camp.forEach((p: CampPiece, i) => {
    const m = holder(root, p.kind);
    const b = new Builder(m, new CFrame(p.x, TOP_Y, p.z).mul(CFrame.Angles(0, p.yaw, 0)), 1);
    if (p.kind === 'tower') tower(b);
    else if (p.kind === 'generator') generator(b);
    else if (p.kind === 'sandbags') sandbags(b, plan.seed + i);
    // Supplies: the farm's own breakable crates and barrels (dressed with their models).
    else if (p.kind === 'crates') clutter(b, CLUTTER.crates);
    else if (p.kind === 'barrels') clutter(b, CLUTTER.barrels);
  });
}

/** One stump, or a stump with its felled trunk lying beside it. */
function stump(parent: Instance, plan: FarmPlan, s: Stump): void {
  const m = holder(parent, s.log ? 'Log' : 'Stump');
  const y = heightAt(plan, s.x, s.z);
  const b = new Builder(m, new CFrame(s.x, y - 0.4, s.z).mul(CFrame.Angles(0, s.yaw, 0)), s.scale);
  const tall = 1.4 + (s.yaw % 1) * 0.8;
  b.part(new Vector3(tall, 2.2, 2.2), new CFrame(0, tall / 2, 0).mul(UP), BARK, Enum.Material.Wood, 'Cylinder');
  b.part(new Vector3(0.14, 2.0, 2.0), new CFrame(0, tall + 0.02, 0).mul(UP), CUT, Enum.Material.WoodPlanks, 'Cylinder');
  // Root flares gripping the ground.
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * math.pi * 2 + 0.4;
    b.part(new Vector3(0.7, 0.6, 1.6), CFrame.Angles(0, a, 0).mul(new CFrame(0, 0.3, -1.3)).mul(CFrame.Angles(math.rad(-25), 0, 0)), BARK, Enum.Material.Wood);
  }
  if (!s.log) return;
  // The trunk, lying along the slope beside the stump.
  const L = 13 * s.scale;
  const dir = new Vector3(math.cos(s.yaw + 1.2), 0, math.sin(s.yaw + 1.2));
  const mid = new Vector3(s.x, 0, s.z).add(new Vector3(dir.Z, 0, -dir.X).mul(3 * s.scale)).add(dir.mul(L * 0.3));
  const a = mid.sub(dir.mul(L / 2));
  const e = mid.add(dir.mul(L / 2));
  const r = 0.85 * s.scale;
  const pa = new Vector3(a.X, heightAt(plan, a.X, a.Z) + r - 0.3, a.Z);
  const pe = new Vector3(e.X, heightAt(plan, e.X, e.Z) + r - 0.3, e.Z);
  const along = CFrame.lookAt(pa.add(pe).div(2), pe).mul(CFrame.Angles(0, math.pi / 2, 0));
  const trunk = new Instance('Part');
  trunk.Shape = Enum.PartType.Cylinder;
  trunk.Size = new Vector3(pe.sub(pa).Magnitude, r * 2, r * 2);
  trunk.CFrame = along;
  trunk.Color = BARK;
  trunk.Material = Enum.Material.Wood;
  trunk.Anchored = true;
  trunk.Parent = m;
  for (const side of [-1, 1]) {
    const cap = new Instance('Part');
    cap.Shape = Enum.PartType.Cylinder;
    cap.Size = new Vector3(0.12, r * 1.85, r * 1.85);
    cap.CFrame = along.mul(new CFrame((side * trunk.Size.X) / 2, 0, 0));
    cap.Color = CUT;
    cap.Material = Enum.Material.WoodPlanks;
    cap.Anchored = true;
    cap.CanCollide = false;
    cap.Parent = m;
  }
}

export function buildStumps(folder: Instance, plan: FarmPlan): void {
  const stumps = plan.mountain?.stumps;
  if (!stumps) return;
  const root = holder(folder, 'Stumps');
  for (const s of stumps) stump(root, plan, s);
}
