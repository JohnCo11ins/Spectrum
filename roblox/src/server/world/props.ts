import { CollectionService, Workspace } from '@rbxts/services';
import { heightAt, type FarmPlan, type Prop } from 'shared/mapgen';
import { TEAM_COLORS } from 'shared/net';

/**
 * Farm buildings and cover built from parts, so the prototype needs no uploaded assets. Each
 * builder works in the prop's local frame (origin on the ground, facing -Z) and is scaled by
 * the plan. Uploaded meshes with SurfaceAppearance replace these piece by piece later; the
 * layout and gameplay sizes stay.
 *
 * Tags: "Spin" (windmill blade models, spun by clients), "HillSite", "EggBase".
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
