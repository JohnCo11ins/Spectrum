import { CollectionService, Workspace } from '@rbxts/services';
import { BALE, HOME_BARN, TREE, heightAt, homeBarnFloor, homeBarnPoint, type FarmPlan, type Prop } from 'shared/mapgen';
import { TEAM_COLORS } from 'shared/net';
import { Builder, C, UP } from './builder';
import { arch, bales, braced, framedWindow, lamp, snowRoofs, barn, beehive, clutter, combine, coop, farLod, farmhouse, fence, greenhouse, hillMound, scarecrow, silo, tractor, truck, windmill } from './kits';
import { buildScenery, clearBaseplate, seasonOf, tree } from './scenery';

/**
 * Builds the plan's farm into Workspace.Farm: buildings and cover from the kits (kits.ts), the
 * home barns for capture the flag here, and the living scenery (scenery.ts).
 *
 * Tags: "HillSite", "EggBase", "BarnDoor" (the two leaves of each home barn's doors, swung open
 * by round.ts when the match starts), "Pasture" (where clients put grazing animals); the kits
 * add their own.
 */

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
  // Gable ends, flush with the roof's overhang so its ends are hidden: plank walls with a white
  // edge, a round loft window at the front and a loft door at the back.
  for (const face of [-1, 1]) {
    const gz = (face < 0 ? front : back) + face * 3.35;
    b.part(new Vector3(w / 2, 12, 0.7), new CFrame(0, h + 6, gz), C.barnRed, Enum.Material.WoodPlanks);
    for (const side of [-1, 1]) {
      const turn = CFrame.Angles(0, (-side * math.pi) / 2, 0);
      b.part(new Vector3(0.7, 11.6, w / 4 + 1.6), new CFrame(side * ((3 * w) / 8 + 1), h + 5.8, gz).mul(turn), C.barnRed, Enum.Material.WoodPlanks, 'Wedge');
      b.part(new Vector3(0.7, 9.6, w / 4 + 0.8), new CFrame(side * (w / 8), h + 16.8, gz).mul(turn), C.barnRed, Enum.Material.WoodPlanks, 'Wedge');
    }
    // A white band where the gable meets the walls below.
    b.part(new Vector3(w + 5, 1.2, 1), new CFrame(0, h + 0.6, gz + face * 0.3), C.trim);
    const out = gz + face * 0.5;
    if (face < 0) {
      b.part(new Vector3(0.5, 9, 9), new CFrame(0, h + 8, out).mul(CFrame.Angles(0, math.pi / 2, 0)), C.trim, Enum.Material.SmoothPlastic, 'Cylinder');
      b.part(new Vector3(0.6, 7.4, 7.4), new CFrame(0, h + 8, out + face * 0.1).mul(CFrame.Angles(0, math.pi / 2, 0)), C.darkWood, Enum.Material.Wood, 'Cylinder');
      // Four spokes across the round window.
      for (const a of [0, math.pi / 4, math.pi / 2, (3 * math.pi) / 4])
        b.part(new Vector3(0.4, 7.4, 0.3), new CFrame(0, h + 8, out + face * 0.45).mul(CFrame.Angles(0, 0, a)), C.trim).CanCollide = false;
    } else {
      b.part(new Vector3(8, 8, 0.4), new CFrame(0, h + 6.5, out), C.darkWood, Enum.Material.WoodPlanks);
      braced(b, new CFrame(0, h + 6.5, out + face * 0.3), 8, 8, 1, 0.7, 0.3);
      // The hay hoist beam above the loft door.
      b.part(new Vector3(1, 1, 5), new CFrame(0, h + 12, out + face * 2.3), C.darkWood, Enum.Material.Wood);
    }
  }
  // Windows down both sides.
  for (const side of [-1, 1])
    for (const z of [front + 14, mid + 4, back - 10]) framedWindow(b, new CFrame(side * (hw + t + 0.12), h * 0.62, z).mul(CFrame.Angles(0, math.pi / 2, 0)), 4.4, 5.4, false);
  // A white band at the eaves along both sides, and the sill line of the stone footing.
  for (const side of [-1, 1]) b.part(new Vector3(1, 1.4, d + 4), new CFrame(side * (hw + t + 0.3), h, mid), C.trim);
  // Cupola on the ridge with a rooster weathervane.
  const ridge = h + 22;
  b.part(new Vector3(8, 6, 8), new CFrame(0, ridge + 2, mid), C.barnRed, Enum.Material.WoodPlanks);
  for (const x of [-1, 1]) for (const z of [-1, 1]) b.part(new Vector3(0.8, 6, 0.8), new CFrame(x * 4, ridge + 2, mid + z * 4), C.trim);
  for (const a of [0, math.pi / 2]) {
    const louvre = b.part(new Vector3(5, 3.4, 8.3), new CFrame(0, ridge + 2.6, mid).mul(CFrame.Angles(0, a, 0)), C.trim);
    louvre.CanCollide = false;
  }
  b.part(new Vector3(9.6, 3, 4.8), new CFrame(0, ridge + 6.5, mid + 2.4).mul(CFrame.Angles(0, math.pi, 0)), C.roof, Enum.Material.Slate, 'Wedge');
  b.part(new Vector3(9.6, 3, 4.8), new CFrame(0, ridge + 6.5, mid - 2.4), C.roof, Enum.Material.Slate, 'Wedge');
  for (const [size, cf] of [
    [new Vector3(0.3, 5, 0.3), new CFrame(0, ridge + 10.5, mid)],
    [new Vector3(0.3, 0.3, 3.2), new CFrame(0, ridge + 11.5, mid)],
    [new Vector3(0.3, 3.2, 0.3), new CFrame(0, ridge + 11.5, mid)],
    [new Vector3(0.3, 1.8, 2.6), new CFrame(0, ridge + 13.4, mid)],
    [new Vector3(0.3, 2.6, 1), new CFrame(0, ridge + 13.9, mid + 1.2).mul(CFrame.Angles(0.5, 0, 0))],
  ] as const)
    b.part(size, cf, C.darkWood, Enum.Material.Metal).CanCollide = false;
  // The timber frame inside: posts against the walls and beams across under the roof.
  for (const z of [front + 10, front + 25, front + 40, front + 55]) {
    for (const side of [-1, 1]) b.part(new Vector3(1.4, h, 1.4), new CFrame(side * (hw - 0.7), h / 2, z), C.darkWood, Enum.Material.Wood);
    b.part(new Vector3(w, 1.6, 1.4), new CFrame(0, h - 0.8, z), C.darkWood, Enum.Material.Wood);
    // Knee braces where each beam meets its posts.
    for (const side of [-1, 1])
      b.part(new Vector3(0.8, 5, 0.8), new CFrame(side * (hw - 2.4), h - 3.2, z).mul(CFrame.Angles(0, 0, side * 0.7)), C.darkWood, Enum.Material.Wood).CanCollide = false;
  }
  b.part(new Vector3(1.4, 1.6, d), new CFrame(0, h - 0.8, mid), C.darkWood, Enum.Material.Wood);
  // Lanterns inside, lit all day so the barn isn't pitch black (7.17).
  for (const z of [mid - d / 4, mid + d / 4]) lamp(b, new CFrame(0, h - 3, z), 36).SetAttribute('Indoor', true);
  // Gambrel roof, front and back gables closed.
  for (const side of [-1, 1]) {
    b.part(new Vector3(d + 6, 12, w / 4 + 2), new CFrame(side * (w / 2 - w / 8 + 1), h + 6, mid).mul(CFrame.Angles(0, (-side * math.pi) / 2, 0)), C.roof, Enum.Material.Slate, 'Wedge');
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
    // A white frame with an X in each of its two panels, fitted inside the leaf, and iron
    // hinges and a pull: welded on so they swing with it.
    const trim = braced(b, new CFrame(x, doorHeight / 2, z - 0.65), leaf, doorHeight, 2, 1.1, 0.4);
    for (const dy of [3, doorHeight / 2, doorHeight - 3])
      trim.push(b.part(new Vector3(2.6, 0.7, 0.3), new CFrame(side * (leaf - 2.2), dy, z - 0.95), C.darkWood, Enum.Material.Metal));
    trim.push(b.part(new Vector3(0.45, 3.2, 0.45), new CFrame(side * 1.8, doorHeight / 2, z - 1.05), C.darkWood, Enum.Material.Metal));
    for (const bar of trim) {
      bar.CanCollide = false;
      bar.CanQuery = false;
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

/** Build every prop in the plan into Workspace.Farm (replacing the last farm). */
export function buildProps(plan: FarmPlan): Folder {
  Workspace.FindFirstChild('Farm')?.Destroy();
  clearBaseplate();
  const season = seasonOf(plan);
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
    const v = p.variant ?? 0;
    clearInside(p, b.origin);
    if (p.kind === 'barn') {
      barn(new Builder(model, b.origin, 1), p.scale < 0.98 ? 0 : p.scale < 1.1 ? 1 : 2, index);
      farLod(model);
    } else if (p.kind === 'silo') {
      silo(b, index);
      farLod(model);
    } else if (p.kind === 'coop') {
      coop(b, coopTeam);
      model.SetAttribute('Team', coopTeam);
      coopTeam++;
    } else if (p.kind === 'haystack') {
      if (hill) {
        hillMound(b);
        model.Name = 'HillSite';
        CollectionService.AddTag(model, 'HillSite');
      } else bales(b, v === BALE.square);
    } else if (p.kind === 'windmill') {
      windmill(b);
      farLod(model);
    } else if (p.kind === 'tree') tree(b, p.variant ?? TREE.apple, index, season);
    else if (p.kind === 'fence') fence(b, v);
    else if (p.kind === 'tractor') tractor(b, index);
    else if (p.kind === 'combine') combine(b);
    else if (p.kind === 'truck') truck(b, index);
    else if (p.kind === 'farmhouse') {
      farmhouse(new Builder(model, b.origin, 1), plan.seed);
      farLod(model);
    } else if (p.kind === 'greenhouse') greenhouse(new Builder(model, b.origin, 1));
    else if (p.kind === 'scarecrow') {
      // Scarecrows stand in the crop, on the ground where they are rather than the lowest corner.
      scarecrow(new Builder(model, new CFrame(p.x, heightAt(plan, p.x, p.z) - 0.6, p.z).mul(CFrame.Angles(0, p.yaw, 0)), 1), v, index);
    } else if (p.kind === 'beehive') beehive(new Builder(model, b.origin, 1));
    else if (p.kind === 'arch') arch(new Builder(model, b.origin, 1), plan.name);
    else if (p.kind === 'clutter') clutter(new Builder(model, b.origin, 1), v);
    // Pivot on the prop's own ground point and facing, not its bounding box.
    model.WorldPivot = b.origin;
    model.Parent = folder;
    index++;
  }
  buildScenery(plan, folder);
  if (plan.biome === 'winter') snowRoofs(folder);
  // Where the background sheep, goats and ducks graze (clients bring them to life).
  const pastures = new Instance('Folder');
  pastures.Name = 'Pastures';
  for (const pa of plan.pastures) {
    const m = new Instance('Part');
    m.Anchored = true;
    m.CanCollide = false;
    m.CanQuery = false;
    m.CanTouch = false;
    m.Transparency = 1;
    m.Size = new Vector3(1, 1, 1);
    m.Position = new Vector3(pa.x, heightAt(plan, pa.x, pa.z) + 1, pa.z);
    m.SetAttribute('Kind', pa.kind);
    CollectionService.AddTag(m, 'Pasture');
    m.Parent = pastures;
  }
  pastures.Parent = folder;
  folder.SetAttribute('FarmName', plan.name);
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
  model.WorldPivot = origin;
  model.SetAttribute('Team', team);
}

/** Hollow buildings get the hillside cleared out of them, so no slope or grass shows indoors. */
function clearInside(p: Prop, origin: CFrame): void {
  const room: Partial<Record<Prop['kind'], [Vector3, Vector3]>> = {
    barn: [new Vector3(0, 13, 0), new Vector3(38, 25, p.scale < 0.98 ? 42 : p.scale < 1.1 ? 54 : 66)],
    greenhouse: [new Vector3(0, 5.5, 0), new Vector3(18, 10, 30)],
    farmhouse: [new Vector3(0, 6, -8), new Vector3(32, 10, 40)],
    coop: [new Vector3(0, 9, 14), new Vector3(30, 18, 26)],
  };
  const r = room[p.kind];
  if (!r) return;
  // From well under the floor (terrain is cut in 4-stud cells), so no ground or grass shows
  // through the boards.
  Workspace.Terrain.FillBlock(origin.mul(new CFrame(r[0].add(new Vector3(0, -2, 0)))), r[1].add(new Vector3(0, 3, 0)), Enum.Material.Air);
}

/** Sit buildings on the lowest corner of their footprint so they never float on a slope. */
function lowestGround(plan: FarmPlan, p: Prop): number {
  const r =
    (p.kind === 'barn' ? 28 : p.kind === 'farmhouse' ? 16 : p.kind === 'greenhouse' ? 12 : p.kind === 'tree' || p.kind === 'fence' || p.kind === 'beehive' || p.kind === 'clutter' ? 2 : 10) * p.scale;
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
