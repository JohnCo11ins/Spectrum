import { CollectionService, Workspace } from '@rbxts/services';
import { HOME_BARN, heightAt, homeBarnFloor, homeBarnPoint, type FarmPlan, type Prop } from 'shared/mapgen';
import { TEAM_COLORS } from 'shared/net';

/**
 * Farm buildings and cover built from parts, so the prototype needs no uploaded assets. Each
 * builder works in the prop's local frame (origin on the ground, facing -Z) and is scaled by
 * the plan. Uploaded meshes with SurfaceAppearance replace these piece by piece later; the
 * layout and gameplay sizes stay.
 *
 * Tags: "Spin" (windmill blade models, spun by clients), "HillSite", "EggBase", "BarnDoor"
 * (the two leaves of each home barn's doors, swung open by round.ts when the match starts).
 */
const C = {
  barnRed: Color3.fromRGB(168, 44, 36),
  trim: Color3.fromRGB(240, 236, 226),
  roof: Color3.fromRGB(70, 62, 58),
  wood: Color3.fromRGB(140, 100, 64),
  darkWood: Color3.fromRGB(96, 66, 42),
  hay: Color3.fromRGB(226, 186, 92),
  metal: Color3.fromRGB(190, 196, 200),
  leaf: Color3.fromRGB(78, 128, 52),
  leaf2: Color3.fromRGB(102, 150, 60),
  apple: Color3.fromRGB(200, 40, 40),
  tractor: Color3.fromRGB(50, 140, 60),
  tyre: Color3.fromRGB(30, 30, 30),
  gold: Color3.fromRGB(255, 200, 40),
};

class Builder {
  constructor(
    readonly model: Model,
    readonly origin: CFrame,
    readonly s: number,
  ) {}

  part(
    size: Vector3,
    offset: CFrame,
    color: Color3,
    material: Enum.Material = Enum.Material.SmoothPlastic,
    kind: 'Block' | 'Wedge' | 'Cylinder' | 'Ball' = 'Block',
  ): BasePart {
    let p: BasePart;
    if (kind === 'Wedge') p = new Instance('WedgePart');
    else {
      const b = new Instance('Part');
      b.Shape =
        kind === 'Cylinder'
          ? Enum.PartType.Cylinder
          : kind === 'Ball'
            ? Enum.PartType.Ball
            : Enum.PartType.Block;
      p = b;
    }
    p.Anchored = true;
    p.Size = size.mul(this.s);
    const scaled = new CFrame(offset.Position.mul(this.s)).mul(offset.Rotation);
    p.CFrame = this.origin.mul(scaled);
    p.Color = color;
    p.Material = material;
    p.TopSurface = Enum.SurfaceType.Smooth;
    p.BottomSurface = Enum.SurfaceType.Smooth;
    p.Parent = this.model;
    return p;
  }
}

const UP = CFrame.Angles(0, 0, math.pi / 2); // cylinders run along X; this stands them up

function barn(b: Builder): void {
  const w = 40;
  const d = 56;
  const h = 26;
  b.part(new Vector3(w, h, d), new CFrame(0, h / 2, 0), C.barnRed, Enum.Material.WoodPlanks);
  // Gambrel roof: two wedges per side.
  for (const side of [-1, 1]) {
    b.part(
      new Vector3(d + 2, 10, w / 4 + 1),
      new CFrame(side * (w / 2 - w / 8), h + 5, 0).mul(CFrame.Angles(0, (side * math.pi) / 2, 0)),
      C.roof,
      Enum.Material.Slate,
      'Wedge',
    );
    b.part(
      new Vector3(d + 2, 8, w / 4 + 1),
      new CFrame(side * (w / 8), h + 14, 0).mul(CFrame.Angles(0, (side * math.pi) / 2, 0)),
      C.roof,
      Enum.Material.Slate,
      'Wedge',
    );
  }
  b.part(new Vector3(w / 2, 10, d + 2), new CFrame(0, h + 5, 0), C.roof, Enum.Material.Slate);
  // Big doors with the white X trim, front and back; the doorway is open so animals can fight inside.
  for (const face of [-1, 1]) {
    const z = (face * d) / 2;
    b.part(
      new Vector3(16, 18, 1),
      new CFrame(-9, 9, z + face * 0.6),
      C.barnRed,
      Enum.Material.WoodPlanks,
    );
    b.part(
      new Vector3(1.2, 22, 1.2),
      new CFrame(-9, 9, z + face * 1.2).mul(CFrame.Angles(0, 0, 0.72)),
      C.trim,
    );
    b.part(
      new Vector3(1.2, 22, 1.2),
      new CFrame(-9, 9, z + face * 1.2).mul(CFrame.Angles(0, 0, -0.72)),
      C.trim,
    );
    b.part(new Vector3(w + 0.4, 1.2, 1.2), new CFrame(0, h, z + face * 0.8), C.trim);
    b.part(new Vector3(6, 6, 1), new CFrame(0, h + 6, z + face * 0.8), C.darkWood);
  }
  // A hayloft inside to fight on and around.
  b.part(new Vector3(w - 2, 1, d / 3), new CFrame(0, 14, d / 3), C.wood, Enum.Material.WoodPlanks);
  for (let i = 0; i < 4; i++)
    b.part(new Vector3(8, 6, 6), new CFrame(-12 + i * 8, 17.5, d / 3), C.hay, Enum.Material.Fabric);
}

/**
 * A team's home barn for capture the flag: a big red barn with the golden egg on a decorated
 * hay-bale stage inside, where the team waits for the start. Origin at the egg on the floor,
 * the doors at the front (-Z). `drop` is how far the floor sits above the lowest ground under
 * it, and `step` how far above the ground just outside the doors.
 */
function homeBarn(b: Builder, team: number, drop: number, step: number): void {
  const { halfWidth: hw, front, back, wall: h, door, doorHeight } = HOME_BARN;
  const col = team >= 0 ? TEAM_COLORS[team] : C.barnRed;
  const w = hw * 2;
  const d = back - front;
  const mid = (front + back) / 2;
  const t = 2; // wall thickness
  // Stone footing down to the ground, and the plank floor.
  b.part(new Vector3(w + 4, drop + 3, d + 4), new CFrame(0, -(drop + 3) / 2, mid), Color3.fromRGB(120, 116, 110), Enum.Material.Cobblestone);
  b.part(new Vector3(w, 0.4, d), new CFrame(0, 0.2, mid), C.wood, Enum.Material.WoodPlanks);
  // Walls: sides and back whole, the front around the doorway.
  for (const side of [-1, 1])
    b.part(new Vector3(t, h, d), new CFrame(side * (hw + t / 2), h / 2, mid), C.barnRed, Enum.Material.WoodPlanks);
  b.part(new Vector3(w + t * 2, h, t), new CFrame(0, h / 2, back + t / 2), C.barnRed, Enum.Material.WoodPlanks);
  const jamb = (w - door) / 2;
  for (const side of [-1, 1])
    b.part(new Vector3(jamb, h, t), new CFrame(side * (door / 2 + jamb / 2), h / 2, front - t / 2), C.barnRed, Enum.Material.WoodPlanks);
  b.part(new Vector3(door, h - doorHeight, t), new CFrame(0, doorHeight + (h - doorHeight) / 2, front - t / 2), C.barnRed, Enum.Material.WoodPlanks);
  // White trim round the corners, the eaves and the doorway.
  for (const x of [-hw - t, hw + t])
    for (const z of [front - t, back + t]) b.part(new Vector3(1.4, h, 1.4), new CFrame(x, h / 2, z), C.trim);
  b.part(new Vector3(door + 2, 1.4, 1.4), new CFrame(0, doorHeight + 0.7, front - t - 0.3), C.trim);
  b.part(new Vector3(w + t * 2 + 1, 1.4, 1.4), new CFrame(0, h, front - t - 0.3), C.trim);
  // A team banner over the doors, and a round hay-loft window.
  const banner = b.part(new Vector3(door - 4, 4, 0.4), new CFrame(0, doorHeight + 3.4, front - t - 0.4), col, Enum.Material.Fabric);
  banner.CanCollide = false;
  b.part(new Vector3(0.6, 7, 7), new CFrame(0, h + 6, front - t - 0.2).mul(CFrame.Angles(0, math.pi / 2, 0)).mul(UP), C.darkWood, Enum.Material.Wood, 'Cylinder');
  // Gambrel roof, front and back gables closed.
  for (const side of [-1, 1]) {
    b.part(new Vector3(d + 6, 12, w / 4 + 2), new CFrame(side * (w / 2 - w / 8 + 1), h + 6, mid).mul(CFrame.Angles(0, (side * math.pi) / 2, 0)), C.roof, Enum.Material.Slate, 'Wedge');
    b.part(new Vector3(d + 6, 10, w / 4 + 1), new CFrame(side * (w / 8), h + 17, mid).mul(CFrame.Angles(0, (-side * math.pi) / 2, 0)), C.roof, Enum.Material.Slate, 'Wedge');
  }
  b.part(new Vector3(w / 2, 12, d + 6), new CFrame(0, h + 6, mid), C.roof, Enum.Material.Slate);
  // The doors: two big leaves with the white X, hinged at the sides of the doorway.
  const leaf = door / 2;
  for (const side of [-1, 1]) {
    const x = side * (leaf / 2);
    const z = front - t - 0.6;
    const panel = b.part(new Vector3(leaf, doorHeight, 1), new CFrame(x, doorHeight / 2, z), C.barnRed, Enum.Material.WoodPlanks);
    panel.Name = side < 0 ? 'DoorLeft' : 'DoorRight';
    panel.SetAttribute('Side', side);
    panel.SetAttribute('Closed', panel.CFrame);
    // Where it swings from: the outer edge.
    panel.SetAttribute('Hinge', b.origin.mul(new CFrame(side * leaf * b.s, 0, z * b.s)));
    CollectionService.AddTag(panel, 'BarnDoor');
    for (const tilt of [0.83, -0.83]) {
      const bar = b.part(new Vector3(1, doorHeight * 1.12, 0.4), new CFrame(x, doorHeight / 2, z - 0.7).mul(CFrame.Angles(0, 0, tilt)), C.trim);
      bar.CanCollide = false;
      const weld = new Instance('WeldConstraint');
      weld.Part0 = panel;
      weld.Part1 = bar;
      weld.Parent = bar;
      bar.Anchored = false;
      bar.Massless = true;
    }
  }
  // A ramp down to the yard if the floor sits above it.
  if (step > 0.6)
    b.part(new Vector3(door + 4, step, 14), new CFrame(0, -step / 2, front - t - 1 - 7), C.wood, Enum.Material.WoodPlanks, 'Wedge');
  // Warm lanterns hanging from the beams.
  for (const [lx, lz] of [[-14, front + 12], [14, front + 12], [-14, back - 14], [14, back - 14]]) {
    const lamp = b.part(new Vector3(1.2, 1.6, 1.2), new CFrame(lx, h - 6, lz), Color3.fromRGB(255, 210, 120), Enum.Material.Neon);
    lamp.CanCollide = false;
    const light = new Instance('PointLight');
    light.Color = Color3.fromRGB(255, 200, 130);
    light.Range = 30;
    light.Brightness = 0.9;
    light.Parent = lamp;
    b.part(new Vector3(0.2, 5, 0.2), new CFrame(lx, h - 2.6, lz), C.darkWood).CanCollide = false;
  }
  // Hay bales stacked along the walls: cover, and something to climb.
  for (const side of [-1, 1])
    for (let i = 0; i < 4; i++) {
      const z = front + 8 + i * 15;
      b.part(new Vector3(6, 4, 8), new CFrame(side * (hw - 4), 2, z), C.hay, Enum.Material.Fabric);
      if (i % 2 === 0) b.part(new Vector3(6, 4, 8), new CFrame(side * (hw - 4), 6, z), C.hay, Enum.Material.Fabric);
    }
  // A team-coloured runner from the doors to the stage.
  const runner = b.part(new Vector3(8, 0.1, -front - 8), new CFrame(0, 0.45, front / 2 - 4), col, Enum.Material.Fabric);
  runner.CanCollide = false;

  // The egg stage: a round plank stage on a ring of hay bales, a gold rim, a glowing pad,
  // four posts with the team's pennants strung between them.
  const stage = HOME_BARN.stage;
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * math.pi * 2;
    b.part(new Vector3(4, stage, 5), new CFrame(math.cos(a) * 9, stage / 2, math.sin(a) * 9).mul(CFrame.Angles(0, -a, 0)), C.hay, Enum.Material.Fabric);
  }
  b.part(new Vector3(stage, 18, 18), new CFrame(0, stage / 2 + 0.2, 0).mul(UP), C.wood, Enum.Material.WoodPlanks, 'Cylinder');
  b.part(new Vector3(0.6, 18.6, 18.6), new CFrame(0, stage + 0.1, 0).mul(UP), C.gold, Enum.Material.Metal, 'Cylinder');
  const pad = b.part(new Vector3(0.3, 9, 9), new CFrame(0, stage + 0.45, 0).mul(UP), C.gold, Enum.Material.Neon, 'Cylinder');
  pad.Transparency = 0.3;
  CollectionService.AddTag(pad, 'EggBase');
  const posts: Vector3[] = [];
  for (const [px, pz] of [[-8, -8], [8, -8], [8, 8], [-8, 8]]) {
    b.part(new Vector3(0.8, 12, 0.8), new CFrame(px, stage + 6, pz), C.darkWood, Enum.Material.Wood);
    b.part(new Vector3(1.4, 1.4, 1.4), new CFrame(px, stage + 12.4, pz), C.gold, Enum.Material.Metal, 'Ball');
    posts.push(new Vector3(px, stage + 11.5, pz));
  }
  for (let i = 0; i < 4; i++) {
    const a = posts[i];
    const c = posts[(i + 1) % 4];
    for (let k = 1; k <= 5; k++) {
      const at = a.Lerp(c, k / 6).sub(new Vector3(0, math.sin((k / 6) * math.pi) * 1.5, 0));
      const flag = b.part(new Vector3(0.1, 1.4, 1.1), new CFrame(at).mul(CFrame.lookAt(Vector3.zero, c.sub(a)).Rotation).mul(CFrame.Angles(0, math.pi / 2, 0)), k % 2 === 0 ? C.trim : col, Enum.Material.Fabric, 'Wedge');
      flag.CanCollide = false;
    }
  }
}

function silo(b: Builder): void {
  b.part(
    new Vector3(48, 18, 18),
    new CFrame(0, 24, 0).mul(UP),
    C.metal,
    Enum.Material.CorrodedMetal,
    'Cylinder',
  );
  b.part(new Vector3(18, 18, 18), new CFrame(0, 48, 0), C.metal, Enum.Material.Metal, 'Ball');
  for (let i = 0; i < 6; i++)
    b.part(
      new Vector3(0.6, 18.4, 18.4),
      new CFrame(0, 4 + i * 8, 0).mul(UP),
      C.darkWood,
      Enum.Material.Metal,
      'Cylinder',
    );
  // Ladder up the side: a jetpack shortcut and a sniper perch.
  b.part(new Vector3(1, 50, 3), new CFrame(0, 25, 9.4), C.darkWood, Enum.Material.Metal);
}

function coop(b: Builder, team: number): void {
  const col = team >= 0 ? TEAM_COLORS[team] : C.barnRed;
  b.part(new Vector3(22, 12, 16), new CFrame(0, 7, 16), col, Enum.Material.WoodPlanks);
  for (const side of [-1, 1])
    b.part(
      new Vector3(16.5, 6, 11.5),
      new CFrame(side * 5.5, 16, 16).mul(CFrame.Angles(0, (side * math.pi) / 2, 0)),
      C.roof,
      Enum.Material.Slate,
      'Wedge',
    );
  for (const x of [-9, 9])
    for (const z of [9, 23]) b.part(new Vector3(1.5, 2, 1.5), new CFrame(x, 0.5, z), C.darkWood);
  // Ramp and nest box.
  b.part(
    new Vector3(4, 0.6, 10),
    new CFrame(0, 2.4, 6).mul(CFrame.Angles(0.35, 0, 0)),
    C.wood,
    Enum.Material.WoodPlanks,
  );
  // The golden egg's pad, at the plan's flag base in front of the coop; the egg is the match's (round.ts).
  const pad = b.part(
    new Vector3(1.2, 14, 14),
    new CFrame(0, 0.6, 0).mul(UP),
    C.gold,
    Enum.Material.Neon,
    'Cylinder',
  );
  pad.Transparency = 0.35;
  CollectionService.AddTag(pad, 'EggBase');
}

function haystack(b: Builder, big: boolean): void {
  if (big) {
    // The King of the Haystack hill: a stacked pyramid of round bales with a flat top.
    for (let ring = 0; ring < 3; ring++) {
      const n = 7 - ring * 2;
      const r = 10 - ring * 4;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * math.pi * 2;
        b.part(
          new Vector3(6, 7, 7),
          new CFrame(math.cos(a) * r, 3.5 + ring * 6, math.sin(a) * r).mul(CFrame.Angles(0, -a, 0)),
          C.hay,
          Enum.Material.Fabric,
          'Cylinder',
        );
      }
    }
    b.part(new Vector3(9, 2, 9), new CFrame(0, 18.5, 0), C.hay, Enum.Material.Fabric);
    return;
  }
  b.part(new Vector3(7, 7, 7), new CFrame(0, 3.5, 0), C.hay, Enum.Material.Fabric, 'Cylinder');
  b.part(new Vector3(7, 7, 7), new CFrame(0, 3.5, 7.2), C.hay, Enum.Material.Fabric, 'Cylinder');
  b.part(new Vector3(7, 7, 7), new CFrame(0, 9.5, 3.6), C.hay, Enum.Material.Fabric, 'Cylinder');
}

function windmill(b: Builder): void {
  for (let i = 0; i < 5; i++) {
    const w = 14 - i * 1.8;
    b.part(
      new Vector3(w, 9, w),
      new CFrame(0, 4.5 + i * 9, 0),
      i % 2 === 0 ? C.trim : C.wood,
      Enum.Material.WoodPlanks,
    );
  }
  b.part(new Vector3(6, 6, 6), new CFrame(0, 48, 0), C.roof, Enum.Material.Slate, 'Ball');
  // Blades and hub form their own model, pivoting on the hub; clients spin it (tag "Spin").
  const blades = new Instance('Model');
  blades.Name = 'Blades';
  const hub = b.part(
    new Vector3(2, 3, 3),
    new CFrame(0, 44, -5).mul(CFrame.Angles(0, math.pi / 2, 0)),
    C.darkWood,
    Enum.Material.Wood,
    'Cylinder',
  );
  hub.Parent = blades;
  for (let i = 0; i < 4; i++) {
    const blade = b.part(
      new Vector3(3.5, 22, 0.4),
      new CFrame(0, 44, -6).mul(CFrame.Angles(0, 0, (i * math.pi) / 2)).mul(new CFrame(0, 11, 0)),
      C.trim,
      Enum.Material.Fabric,
    );
    blade.CanCollide = false;
    blade.Parent = blades;
  }
  blades.PrimaryPart = hub;
  blades.Parent = b.model;
  CollectionService.AddTag(blades, 'Spin');
}

function tree(b: Builder, seed: number): void {
  b.part(
    new Vector3(12, 2.2, 2.2),
    new CFrame(0, 6, 0).mul(UP),
    C.darkWood,
    Enum.Material.Wood,
    'Cylinder',
  );
  b.part(
    new Vector3(13, 13, 13),
    new CFrame(0, 15, 0),
    seed % 2 === 0 ? C.leaf : C.leaf2,
    Enum.Material.Grass,
    'Ball',
  );
  b.part(new Vector3(9, 9, 9), new CFrame(3, 18, 2), C.leaf2, Enum.Material.Grass, 'Ball');
  for (let i = 0; i < 4; i++) {
    const a = seed + i * 1.7;
    const apple = b.part(
      new Vector3(1, 1, 1),
      new CFrame(math.cos(a) * 6, 13 + (i % 2) * 3, math.sin(a) * 6),
      C.apple,
      Enum.Material.SmoothPlastic,
      'Ball',
    );
    apple.CanCollide = false;
  }
}

function fence(b: Builder): void {
  for (let i = 0; i < 5; i++)
    b.part(new Vector3(1, 5, 1), new CFrame(-16 + i * 8, 2.5, 0), C.wood, Enum.Material.Wood);
  for (const y of [2, 4])
    b.part(new Vector3(33, 0.7, 0.4), new CFrame(0, y, 0), C.wood, Enum.Material.WoodPlanks);
}

function tractor(b: Builder): void {
  b.part(new Vector3(6, 4, 10), new CFrame(0, 4, -1), C.tractor, Enum.Material.Metal);
  b.part(
    new Vector3(5, 5, 5),
    new CFrame(0, 7.5, 2.5),
    C.tractor,
    Enum.Material.Glass,
  ).Transparency = 0.3;
  b.part(new Vector3(5.5, 0.5, 5.5), new CFrame(0, 10.2, 2.5), C.tractor, Enum.Material.Metal);
  b.part(new Vector3(0.6, 4, 0.6), new CFrame(1.5, 8, -4), C.tyre, Enum.Material.Metal);
  for (const x of [-3.6, 3.6]) {
    b.part(new Vector3(1.6, 7, 7), new CFrame(x, 3.5, 3), C.tyre, Enum.Material.Rubber, 'Cylinder');
    b.part(new Vector3(1.2, 4, 4), new CFrame(x, 2, -5), C.tyre, Enum.Material.Rubber, 'Cylinder');
  }
}

/** Build every prop in the plan into Workspace.Farm (replacing the last farm). */
export function buildProps(plan: FarmPlan): Folder {
  Workspace.FindFirstChild('Farm')?.Destroy();
  const folder = new Instance('Folder');
  folder.Name = 'Farm';
  let coopTeam = 0;
  let index = 0;
  for (const p of plan.props) {
    if (p.kind === 'pond') continue;
    const model = new Instance('Model');
    model.Name = p.kind;
    if (p.kind === 'homeBarn') {
      buildHomeBarn(plan, p, coopTeam, model);
      coopTeam++;
      model.Parent = folder;
      index++;
      continue;
    }
    const ground = lowestGround(plan, p);
    // Hill haystacks are flagged by a scale over 2 in the plan but built at a fixed gameplay size.
    const hill = p.kind === 'haystack' && p.scale > 2;
    const b = new Builder(
      model,
      new CFrame(p.x, ground - 0.5, p.z).mul(CFrame.Angles(0, p.yaw, 0)),
      hill ? 1 : p.scale,
    );
    if (p.kind === 'barn') barn(b);
    else if (p.kind === 'silo') silo(b);
    else if (p.kind === 'coop') {
      coop(b, coopTeam);
      model.SetAttribute('Team', coopTeam);
      coopTeam++;
    } else if (p.kind === 'haystack') {
      haystack(b, hill);
      if (hill) {
        model.Name = 'HillSite';
        CollectionService.AddTag(model, 'HillSite');
      }
    } else if (p.kind === 'windmill') windmill(b);
    else if (p.kind === 'tree') tree(b, index);
    else if (p.kind === 'fence') fence(b);
    else if (p.kind === 'tractor') tractor(b);
    model.Parent = folder;
    index++;
  }
  folder.Parent = Workspace;
  return folder;
}

/** A home barn, its floor level with the highest ground under it, and the hill cleared out of it. */
function buildHomeBarn(plan: FarmPlan, p: Prop, team: number, model: Model): void {
  const base = { x: p.x, z: p.z };
  const floor = homeBarnFloor(plan, base, p.yaw);
  let low = floor;
  for (let lx = -HOME_BARN.halfWidth; lx <= HOME_BARN.halfWidth; lx += 10)
    for (let lz = HOME_BARN.front; lz <= HOME_BARN.back; lz += 10) {
      const w = homeBarnPoint(base, p.yaw, lx, lz);
      low = math.min(low, heightAt(plan, w.x, w.z));
    }
  const out = homeBarnPoint(base, p.yaw, 0, HOME_BARN.front - 10);
  const step = floor - heightAt(plan, out.x, out.z);
  const origin = new CFrame(p.x, floor, p.z).mul(CFrame.Angles(0, p.yaw, 0));
  // Clear any hill out of the inside before building.
  const mid = (HOME_BARN.front + HOME_BARN.back) / 2;
  Workspace.Terrain.FillBlock(
    // From a little under the floor, so no grass grows up through the planks.
    origin.mul(new CFrame(0, HOME_BARN.wall / 2 - 1.5, mid)),
    new Vector3(HOME_BARN.halfWidth * 2, HOME_BARN.wall + 4, HOME_BARN.back - HOME_BARN.front),
    Enum.Material.Air,
  );
  // And a cutting in front of the doors, so a rise outside can't block them.
  Workspace.Terrain.FillBlock(
    origin.mul(new CFrame(0, HOME_BARN.doorHeight / 2 + 0.5, HOME_BARN.front - 14)),
    new Vector3(HOME_BARN.door + 10, HOME_BARN.doorHeight, 24),
    Enum.Material.Air,
  );
  homeBarn(new Builder(model, origin, 1), team, floor - low, step);
  model.SetAttribute('Team', team);
}

/** Sit buildings on the lowest corner of their footprint so they never float on a slope. */
function lowestGround(plan: FarmPlan, p: Prop): number {
  const r = (p.kind === 'barn' ? 28 : p.kind === 'tree' || p.kind === 'fence' ? 2 : 10) * p.scale;
  let low = heightAt(plan, p.x, p.z);
  for (const [dx, dz] of [
    [r, r],
    [-r, r],
    [r, -r],
    [-r, -r],
  ])
    low = math.min(low, heightAt(plan, p.x + dx, p.z + dz));
  return low;
}
