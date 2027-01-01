import { planCourse } from 'shared/course';
import { mapOf } from 'shared/farmmap';
import { CollectionService, HttpService, Workspace } from '@rbxts/services';
import { breathe } from './breathe';
import { buildCity } from './city';
import { contactShadow } from './ground';
import { BALE, HOME_BARN, TREE, heightAt, homeBarnFloor, homeBarnPoint, type FarmPlan, type Prop } from 'shared/mapgen';
import { TEAM_COLORS } from 'shared/net';
import { barnInterior } from './barnInterior';
import { Builder, C, UP } from './builder';
import { dress, setWinter } from './dress';
import { ARROWS, arch, bales, boardRoof, braced, cupola, framedWindow, gableFill, lamp, rakeTrim, snowRoofs, barn, type P2, beehive, clutter, combine, coop, farLod, farmhouse, farmhouseWall, fence, greenhouse, hillMound, scarecrow, scarecrowShirt, silo, SHUTTER_BLUE, K, tractor, tractorColor, truck, truckColor, windmill } from './kits';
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
  // The walls, trim, roof, windows, cupola and timber frame are the shell a ready-made barn
  // replaces (dress.ts); the footing, floor, banner, swinging doors, ramp and inside stay.
  b.shell = true;
  // Walls: sides and back whole, the front around the doorway.
  for (const side of [-1, 1])
    b.part(new Vector3(t, h, d), new CFrame(side * (hw + t / 2), h / 2, mid), C.barnRed, Enum.Material.WoodPlanks);
  b.part(new Vector3(w + t * 2, h, t), new CFrame(0, h / 2, back + t / 2), C.barnRed, Enum.Material.WoodPlanks);
  // The front runs right out to the side walls' outer faces, so the corners are closed.
  const jamb = (w + t * 2 - door) / 2;
  for (const side of [-1, 1])
    b.part(new Vector3(jamb, h, t), new CFrame(side * (door / 2 + jamb / 2), h / 2, front - t / 2), C.barnRed, Enum.Material.WoodPlanks);
  b.part(new Vector3(door, h - doorHeight, t), new CFrame(0, doorHeight + (h - doorHeight) / 2, front - t / 2), C.barnRed, Enum.Material.WoodPlanks);
  // White trim round the corners and the doorway.
  for (const x of [-hw - t, hw + t])
    for (const z of [front - t, back + t]) b.part(new Vector3(1.4, h, 1.4), new CFrame(x, h / 2, z), C.trim);
  b.part(new Vector3(door + 2, 1.4, 1.4), new CFrame(0, doorHeight + 0.7, front - t - 0.3), C.trim);
  // A team banner over the doors.
  b.shell = false;
  const banner = b.part(new Vector3(door - 4, 4, 0.4), new CFrame(0, doorHeight + 3.4, front - t - 0.4), col, Enum.Material.Fabric);
  banner.CanCollide = false;
  b.shell = true;
  // The gambrel roof: boards over the walls, overhanging the eaves and both gables, over gable
  // walls in the wall planes built up to the same profile, with white rake boards.
  const ridge = h + 24;
  const half: P2[] = [[hw + t, h], [20, h + 15], [0, ridge]];
  const profile: P2[] = [[hw + t, h], [20, h + 15], [0, ridge], [-20, h + 15], [-hw - t, h]];
  boardRoof(b, new CFrame(), profile, front - t, back + t, 1.2, 2.2, 2.5, C.roof, Enum.Material.Slate, C.trim, C.roof.Lerp(C.tyre, 0.4));
  for (const face of [-1, 1]) {
    const wallZ = face < 0 ? front - t / 2 : back + t / 2;
    const outer = face < 0 ? front - t : back + t;
    gableFill(b, new CFrame(), half, wallZ, t, C.barnRed);
    rakeTrim(b, new CFrame(), profile, outer + face * 0.2, 1.4, 0.4);
    // A white band where the gable meets the walls below.
    b.part(new Vector3(w + t * 2 + 1, 1.2, 1), new CFrame(0, h + 0.6, outer + face * 0.5), C.trim);
    // A round hay-loft window at the front, a loft door with a hoist beam at the back.
    const out = outer + face * 0.25;
    if (face < 0) {
      b.part(new Vector3(0.5, 9, 9), new CFrame(0, h + 8, out).mul(CFrame.Angles(0, math.pi / 2, 0)), C.trim, Enum.Material.SmoothPlastic, 'Cylinder');
      b.part(new Vector3(0.6, 7.4, 7.4), new CFrame(0, h + 8, out + face * 0.1).mul(CFrame.Angles(0, math.pi / 2, 0)), C.darkWood, Enum.Material.Wood, 'Cylinder');
      // Four spokes across the round window.
      for (const a of [0, math.pi / 4, math.pi / 2, (3 * math.pi) / 4])
        b.part(new Vector3(0.4, 7.4, 0.3), new CFrame(0, h + 8, out + face * 0.45).mul(CFrame.Angles(0, 0, a)), C.trim).CanCollide = false;
    } else {
      b.part(new Vector3(8, 8, 0.4), new CFrame(0, h + 6.5, out), C.darkWood, Enum.Material.WoodPlanks);
      braced(b, new CFrame(0, h + 6.5, out + face * 0.3), 8, 8, 1, 0.7, 0.3);
      b.part(new Vector3(1, 1, 5), new CFrame(0, h + 12, out + face * 2.3), C.darkWood, Enum.Material.Wood);
    }
  }
  // Windows down both sides.
  for (const side of [-1, 1])
    for (const z of [front + 14, mid + 4, back - 10]) framedWindow(b, new CFrame(side * (hw + t + 0.12), h * 0.62, z).mul(CFrame.Angles(0, math.pi / 2, 0)), 4.4, 5.4, false);
  // A white frieze under the eaves along both sides.
  for (const side of [-1, 1]) b.part(new Vector3(0.6, 1.4, d + 4), new CFrame(side * (hw + t + 0.3), h - 1, mid), C.trim);
  // Cupola on the ridge with a rooster weathervane.
  cupola(b, ridge, mid, 8, C.barnRed);
  // The timber frame inside: posts against the walls and beams across under the roof.
  for (const z of [front + 10, front + 25, front + 40, front + 55]) {
    for (const side of [-1, 1]) b.part(new Vector3(1.4, h, 1.4), new CFrame(side * (hw - 0.7), h / 2, z), C.darkWood, Enum.Material.Wood);
    b.part(new Vector3(w, 1.6, 1.4), new CFrame(0, h - 0.8, z), C.darkWood, Enum.Material.Wood);
    // Knee braces where each beam meets its posts.
    for (const side of [-1, 1])
      b.part(new Vector3(0.8, 5, 0.8), new CFrame(side * (hw - 2.4), h - 3.2, z).mul(CFrame.Angles(0, 0, side * 0.7)), C.darkWood, Enum.Material.Wood).CanCollide = false;
  }
  b.part(new Vector3(1.4, 1.6, d), new CFrame(0, h - 0.8, mid), C.darkWood, Enum.Material.Wood);
  b.shell = false;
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
  // Everything inside: floor, walls, bales, lights, banners and the egg stage (barnInterior.ts).
  barnInterior(b, team);
}

/** Build every prop in the plan into Workspace.Farm (replacing the last farm). */
export function buildProps(plan: FarmPlan): Folder {
  Workspace.FindFirstChild('Farm')?.Destroy();
  clearBaseplate();
  const season = seasonOf(plan);
  setWinter(season.snow);
  // The weathering moss at the foot of the big buildings (map objects 8.03): green, or snowed over.
  const moss = season.snow ? Color3.fromRGB(236, 240, 244) : K.moss;
  const folder = new Instance('Folder');
  folder.Name = 'Farm';
  // The farm from above, for each player's maps (AAA audit 4.7, 4.8).
  folder.SetAttribute('Map', HttpService.JSONEncode(mapOf(plan)));
  // In the world from the start, so the farm streams to players piece by piece as it is built.
  folder.Parent = Workspace;
  if (plan.city) {
    buildCity(plan.city, folder, plan.seed, plan.mood);
    return folder;
  }
  let coopTeam = 0;
  let index = 0;
  for (const p of plan.props) {
    breathe();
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
    const vehicle = VEHICLE_FOOT[p.kind];
    const b = new Builder(
      model,
      vehicle
        ? slopeFit(plan, p, vehicle[0] * p.scale, vehicle[1] * p.scale)
        : new CFrame(p.x, ground - 0.5, p.z).mul(CFrame.Angles(0, p.yaw, 0)),
      hill ? 1 : p.scale,
    );
    const v = p.variant ?? 0;
    clearInside(p, b.origin);
    if (p.kind === 'barn') {
      const size = p.scale < 0.98 ? 0 : p.scale < 1.1 ? 1 : 2;
      barn(new Builder(model, b.origin, 1), size, index);
      dress(model, `barn${size}`, b.origin, 1, { moss });
      farLod(model);
    } else if (p.kind === 'silo') {
      silo(b, index);
      dress(model, 'silo', b.origin, b.s, { moss });
      farLod(model);
    } else if (p.kind === 'coop') {
      coop(b, coopTeam);
      dress(model, 'coop', b.origin, b.s, { team: TEAM_COLORS[coopTeam] ?? C.barnRed });
      model.SetAttribute('Team', coopTeam);
      coopTeam++;
    } else if (p.kind === 'haystack') {
      if (hill) {
        hillMound(b);
        dress(model, 'hill', b.origin, b.s, { teamcloth: C.gold });
        model.Name = 'HillSite';
        CollectionService.AddTag(model, 'HillSite');
      } else {
        bales(b, v === BALE.square);
        dress(model, v === BALE.square ? 'balesquare' : 'baleround', b.origin, b.s);
      }
    } else if (p.kind === 'windmill') {
      windmill(b);
      dress(model, 'windmill', b.origin, b.s, { moss });
      farLod(model);
    } else if (p.kind === 'tree') {
      tree(b, p.variant ?? TREE.apple, index, season);
      // Chopper Hill's forest is hundreds of pines: far ones stream out as simple shapes (plan 3.02).
      if (plan.mountain) farLod(model);
    }
    else if (p.kind === 'fence') {
      fence(b, v);
      dress(model, ['fencerail', 'fencepicket', 'fencewire'][v] ?? 'fencerail', b.origin, b.s);
    }
    else if (p.kind === 'tractor') {
      tractor(b, index);
      dress(model, 'tractor', b.origin, b.s, { body: tractorColor(index), hub: K.orange });
    }
    else if (p.kind === 'combine') {
      combine(b);
      dress(model, 'combine', b.origin, b.s, { body: K.combine });
    }
    else if (p.kind === 'truck') {
      truck(b, index);
      dress(model, 'truck', b.origin, b.s, { body: truckColor(index) });
    }
    else if (p.kind === 'farmhouse') {
      farmhouse(new Builder(model, b.origin, 1), plan.seed);
      dress(model, 'farmhouse', b.origin, 1, { walls: farmhouseWall(plan.seed), paint: SHUTTER_BLUE, moss });
      farLod(model);
    } else if (p.kind === 'greenhouse') {
      greenhouse(new Builder(model, b.origin, 1));
      dress(model, 'greenhouse', b.origin, 1, { moss });
    }
    else if (p.kind === 'scarecrow') {
      // Scarecrows stand in the crop, on the ground where they are rather than the lowest corner.
      const at = new CFrame(p.x, surfaceY(plan, p.x, p.z) - 0.6, p.z).mul(CFrame.Angles(0, p.yaw, 0));
      scarecrow(new Builder(model, at, 1), v, index);
      dress(model, `scarecrow${v % 4}`, at, 1, { shirt: scarecrowShirt(index), pants: K.blue });
    } else if (p.kind === 'beehive') {
      beehive(new Builder(model, b.origin, 1));
      dress(model, 'beehive', b.origin, 1, { paint: K.cream });
    }
    else if (p.kind === 'arch') {
      arch(new Builder(model, b.origin, 1), plan.name, signWords(plan, b.origin));
      dress(model, 'arch', b.origin);
    }
    else if (p.kind === 'clutter') {
      clutter(new Builder(model, b.origin, 1), v);
      const whole = ['trough', 'watertank', undefined, undefined, 'wheelbarrow', 'milkcans', 'toolrack', 'bucketstool', 'cratestack', 'farmsign', 'haycart', 'waterpump'][v];
      if (whole !== undefined) dress(model, whole, b.origin, 1, { body: Color3.fromRGB(60, 110, 70) });
    }
    // Pivot on the prop's own ground point and facing, not its bounding box.
    model.WorldPivot = b.origin;
    model.Parent = folder;
    groundProp(model, p, b, season.snow);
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
  // The farm run's hoops (AAA audit 3.20), for each player's own screen to draw. The count goes last: it says they're all there.
  const hoops = planCourse(plan);
  hoops.forEach((h, i) => folder.SetAttribute(`Hoop${i + 1}`, new CFrame(h.x, h.y, h.z).mul(CFrame.Angles(0, h.yaw, 0))));
  folder.SetAttribute('Hoops', hoops.size());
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
    // (well under it: terrain is cut in 4-stud cells, and grass blades grow up from what's left)
    origin.mul(new CFrame(0, HOME_BARN.wall / 2 - 4, mid)),
    new Vector3(HOME_BARN.halfWidth * 2 + 4, HOME_BARN.wall + 8, HOME_BARN.back - HOME_BARN.front + 4),
    Enum.Material.Air,
  );
  // And a cutting in front of the doors, so a rise outside can't block them.
  Workspace.Terrain.FillBlock(
    origin.mul(new CFrame(0, HOME_BARN.doorHeight / 2 + 0.5, HOME_BARN.front - 14)),
    new Vector3(HOME_BARN.door + 10, HOME_BARN.doorHeight, 24),
    Enum.Material.Air,
  );
  homeBarn(new Builder(model, origin, 1), team, floor - low, step);
  dress(model, 'homebarn', origin);
  model.WorldPivot = origin;
  model.SetAttribute('Team', team);
}

/** What each arrow on the gate's signpost says: the nearest thing it really points at (launch audit). */
const SIGNS: Partial<Record<Prop['kind'], string>> = { barn: 'BARN', homeBarn: 'BARN', silo: 'SILO', windmill: 'WINDMILL', farmhouse: 'HOUSE', greenhouse: 'GREENHOUSE', coop: 'COOP', pond: 'POND' };
function signWords(plan: FarmPlan, origin: CFrame): string[] {
  const said = new Set<string>();
  const post = origin.mul(new Vector3(-15, 0, -2));
  return ARROWS.map((turn) => {
    const way = origin.mul(CFrame.Angles(0, turn, 0)).RightVector;
    let word: string | undefined;
    let near = math.huge;
    for (const p of plan.props) {
      const w = SIGNS[p.kind];
      const to = new Vector3(p.x - post.X, 0, p.z - post.Z);
      if (w === undefined || said.has(w) || to.Magnitude >= near || to.Magnitude < 1 || to.Unit.Dot(way) < 0.86) continue;
      word = w;
      near = to.Magnitude;
    }
    if (word !== undefined) said.add(word);
    return word ?? 'FIELDS';
  });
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

/** Half the wheelbase (across, along) of the vehicles, which sit tilted with the slope (10). */
const VEHICLE_FOOT: Partial<Record<string, [number, number]>> = { tractor: [3, 4.5], combine: [5, 7], truck: [3.5, 6] };

/**
 * A vehicle's frame: pitched and rolled with the ground under its wheels (up to about 20
 * degrees) at their average height, so it neither sinks into the uphill side nor floats.
 */
function slopeFit(plan: FarmPlan, p: Prop, halfW: number, halfL: number): CFrame {
  const yaw = CFrame.Angles(0, p.yaw, 0);
  const at = (x: number, z: number) => {
    const q = new CFrame(p.x, 0, p.z).mul(yaw).mul(new Vector3(x, 0, z));
    return surfaceY(plan, q.X, q.Z);
  };
  const front = at(0, -halfL);
  const back = at(0, halfL);
  const left = at(-halfW, 0);
  const right = at(halfW, 0);
  // At most about 12 degrees: tilted 20 to 30 degrees they looked about to slide off, with a
  // wheel in the air on the downhill side (playtest #56, #131, #167). On a steeper spot the
  // frame sits lower, so its downhill wheels meet the ground and the uphill ones sink a little.
  const pitch = math.clamp(math.atan2(front - back, halfL * 2), -0.21, 0.21);
  const roll = math.clamp(math.atan2(right - left, halfW * 2), -0.21, 0.21);
  const spread = math.max(front, back, left, right) - math.min(front, back, left, right);
  const y = (front + back + left + right) / 4 - 0.35 - math.max(0, spread - 2) * 0.3;
  return new CFrame(p.x, y, p.z).mul(yaw).mul(CFrame.Angles(pitch, 0, roll));
}

/** Kinds that get no contact shadow: buildings meet the ground on a foundation; fences are long and thin. */
const NO_CONTACT = new Set(['barn', 'farmhouse', 'greenhouse', 'arch', 'fence']);

/** A contact shadow under a finished prop, sized from its footprint (trees: round the trunk's foot). */
function groundProp(model: Model, p: Prop, b: Builder, snow: boolean): void {
  if (NO_CONTACT.has(p.kind) || (p.kind === 'haystack' && p.scale > 2)) return;
  const tint = snow ? Color3.fromRGB(150, 165, 190) : undefined;
  const dark = snow ? 0.45 : 0.8;
  if (p.kind === 'tree') {
    contactShadow(model, b.origin, 9 * b.s, 9 * b.s, dark * 0.9, tint);
    return;
  }
  const [cf, size] = model.GetBoundingBox();
  const flat = new CFrame(cf.Position.X, b.origin.Y + 0.5, cf.Position.Z).mul(CFrame.Angles(0, p.yaw, 0));
  const rel = b.origin.Rotation.Inverse().mul(cf.Rotation);
  // The box's footprint along the prop's own axes (the box may come back turned a quarter).
  const sx = math.abs(rel.RightVector.X) * size.X + math.abs(rel.UpVector.X) * size.Y + math.abs(rel.LookVector.X) * size.Z;
  const sz = math.abs(rel.RightVector.Z) * size.X + math.abs(rel.UpVector.Z) * size.Y + math.abs(rel.LookVector.Z) * size.Z;
  contactShadow(model, flat, sx * 1.2 + 1.5, sz * 1.2 + 1.5, dark, tint);
}

const surfaceRay = new RaycastParams();
surfaceRay.FilterType = Enum.RaycastFilterType.Include;
surfaceRay.FilterDescendantsInstances = [Workspace.Terrain];
surfaceRay.IgnoreWater = true;

/**
 * The height of the ground Roblox actually draws at (x, z). The terrain is written before the
 * props, so it can be asked directly; its voxels follow the plan's height field only to within a
 * fraction of a stud between the 4-stud columns, and small props sitting on the plan's numbers
 * sank into it or hovered.
 */
function surfaceY(plan: FarmPlan, x: number, z: number): number {
  const guess = heightAt(plan, x, z);
  const hit = Workspace.Raycast(new Vector3(x, guess + 40, z), new Vector3(0, -80, 0), surfaceRay);
  return hit ? hit.Position.Y : guess;
}

/** Small things that stand where they are, on the ground at their middle. */
const SMALL = new Set<Prop['kind']>(['tree', 'fence', 'beehive', 'clutter']);

/**
 * The ground a prop stands on. Small props: the ground at their middle. Buildings: the lowest
 * corner of their footprint, so they never float on a slope (their sites are levelled in the
 * plan, so that is the level ground). Returned half a stud higher than the old rule's for small
 * props, since the origin goes half a stud under it.
 */
function lowestGround(plan: FarmPlan, p: Prop): number {
  if (SMALL.has(p.kind) || (p.kind === 'haystack' && p.scale <= 2)) return surfaceY(plan, p.x, p.z) + 0.3;
  // The big haystacks stand on a pad levelled for them: looking further out than it reached sank
  // three in four of them over two studs into the ground (launch audit).
  if (p.kind === 'haystack') return surfaceY(plan, p.x, p.z);
  const r =
    (p.kind === 'barn' ? 28 : p.kind === 'farmhouse' ? 16 : p.kind === 'greenhouse' ? 12 : 10) * p.scale;
  let low = surfaceY(plan, p.x, p.z);
  for (const [dx, dz] of [
    [r, r],
    [-r, r],
    [r, -r],
    [-r, -r],
  ])
    low = math.min(low, surfaceY(plan, p.x + dx, p.z + dz));
  return low;
}
