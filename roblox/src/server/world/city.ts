import { CollectionService, ReplicatedStorage } from '@rbxts/services';
import { breathe } from './breathe';
import { ovalBall } from './builder';
import { LID, cityHeight, cityPlan, type CityBox, type CityPlan, type Under } from 'shared/city';
import { PUDDLES, onMap, type CityMood } from 'shared/citylife';
import { UNDER, cityLook, type Piece, type Surface } from 'shared/citylook';

/**
 * New Yolk City (Bad Egg). The grey map's blocks (shared/city.ts) are what you walk on, bump into
 * and shoot at, everywhere. Over them goes the look (shared/citylook.ts). Cover without art yet
 * is still plain.
 */
const STAIRS = Color3.fromRGB(172, 164, 148);
const TALL_COVER = Color3.fromRGB(84, 90, 100);
const LOW_COVER = Color3.fromRGB(206, 200, 184);
const PAINT = { A: Color3.fromRGB(236, 150, 40), B: Color3.fromRGB(70, 170, 190) };

function block(parent: Instance, b: CityBox, color: Color3, material: Enum.Material = Enum.Material.Concrete): BasePart {
  const size = new Vector3(b.w, b.y1 - b.y0, b.d);
  const mid = new Vector3(b.x, (b.y0 + b.y1) / 2, b.z);
  let p: BasePart;
  if (b.up) {
    // A wedge is tall at its back (+Z): turn that to the high end.
    const turn = b.up === '+z' ? 0 : b.up === '-z' ? math.pi : b.up === '+x' ? math.pi / 2 : -math.pi / 2;
    p = new Instance('WedgePart');
    p.Size = b.up === '+x' || b.up === '-x' ? new Vector3(size.Z, size.Y, size.X) : size;
    p.CFrame = new CFrame(mid).mul(CFrame.Angles(0, turn, 0));
  } else {
    p = new Instance('Part');
    p.Size = size;
    p.CFrame = new CFrame(mid);
  }
  p.Name = b.name;
  p.Anchored = true;
  p.Color = color;
  p.Material = material;
  p.TopSurface = Enum.SurfaceType.Smooth;
  p.BottomSurface = Enum.SurfaceType.Smooth;
  p.Parent = parent;
  return p;
}

/** Something to look at, not to bump into. */
function paint(parent: Instance, size: Vector3, at: CFrame, color: Color3): Part {
  const p = new Instance('Part');
  p.Anchored = true;
  p.CanCollide = false;
  p.CanQuery = false;
  p.CanTouch = false;
  p.CastShadow = false;
  p.Size = size;
  p.CFrame = at;
  p.Color = color;
  p.Material = Enum.Material.SmoothPlastic;
  p.Parent = parent;
  return p;
}

function write(on: BasePart, face: Enum.NormalId, text: string, color: Color3): void {
  const gui = new Instance('SurfaceGui');
  gui.Face = face;
  gui.SizingMode = Enum.SurfaceGuiSizingMode.PixelsPerStud;
  gui.PixelsPerStud = 20;
  gui.LightInfluence = 0.6;
  const label = new Instance('TextLabel');
  label.BackgroundTransparency = 1;
  label.Size = UDim2.fromScale(1, 1);
  label.Font = Enum.Font.GothamBlack;
  label.TextScaled = true;
  label.TextColor3 = color;
  label.Text = text;
  label.Parent = gui;
  gui.Parent = on;
}

const MATERIAL: Record<Surface, Enum.Material> = {
  plain: Enum.Material.SmoothPlastic, brick: Enum.Material.Brick, stone: Enum.Material.Concrete, plaster: Enum.Material.SmoothPlastic,
  glass: Enum.Material.Glass, metal: Enum.Material.Metal, wood: Enum.Material.WoodPlanks, leaf: Enum.Material.Grass, road: Enum.Material.Asphalt,
  paving: Enum.Material.Pavement, cloth: Enum.Material.Fabric, water: Enum.Material.Glass, glow: Enum.Material.Neon,
};
const IRON = Color3.fromRGB(74, 84, 84);

const rgb = (c: readonly [number, number, number]) => Color3.fromRGB(c[0], c[1], c[2]);

/** Hits each thing takes before it breaks: a shop window cracks first. */
const HEALTH = { glass: 2, fruit: 1, cloth: 2, metal: 1, hydrant: 2 };
/** Floors under the sky: these are wet on a rainy evening. */
const OPEN_AIR = new Set<Under>(['road', 'paving', 'cobble', 'grass', 'dirt', 'yard']);
/** Wet stone: darker, and it shines. */
function soak(p: BasePart): void {
  p.Color = p.Color.Lerp(new Color3(0.1, 0.11, 0.14), 0.16);
  p.Reflectance = 0.14;
}

/** One piece of the look: seen, never felt (but what breaks stops the shot that breaks it). */
function draw(parent: Instance, q: Piece): BasePart {
  let p: BasePart;
  if (q.shape === 'wedge') p = new Instance('WedgePart');
  else {
    const b = new Instance('Part');
    if (q.shape === 'cylinder') b.Shape = Enum.PartType.Cylinder;
    b.Size = new Vector3(q.w, q.h, q.d);
    if (q.shape === 'ball') ovalBall(b, b.Size);
    b.TopSurface = Enum.SurfaceType.Smooth;
    b.BottomSurface = Enum.SurfaceType.Smooth;
    p = b;
  }
  if (q.shape !== 'ball') p.Size = new Vector3(q.w, q.h, q.d);
  p.Name = q.of;
  p.Anchored = true;
  p.CanCollide = false;
  p.CanQuery = false;
  p.CanTouch = false;
  p.CastShadow = q.shadow;
  p.Color = rgb(q.color);
  p.Material = MATERIAL[q.surface];
  p.CFrame = new CFrame(q.x, q.y, q.z).mul(CFrame.fromEulerAnglesYXZ(q.rx, q.ry, q.rz));
  if (q.text !== undefined) write(p, Enum.NormalId.Back, q.text, rgb(q.ink ?? [244, 240, 228]));
  if (q.breaks) {
    p.CanQuery = true;
    p.SetAttribute('Kind', q.breaks);
    p.SetAttribute('Health', HEALTH[q.breaks]);
    // Put back for the next round (server/game/breakables.ts).
    p.SetAttribute('Mends', true);
    if (q.set !== undefined) p.SetAttribute('Set', q.set);
    if (q.set !== undefined) CollectionService.AddTag(p, `BreakSet${q.set}`);
    CollectionService.AddTag(p, 'Breakable');
  }
  if (q.night === 'window') {
    // (A shop window at head height only warms up: nobody should be lost against its glare.)
    if (q.breaks) p.SetAttribute('Soft', true);
    CollectionService.AddTag(p, 'Window');
  } else if (q.night === 'lamp') {
    const light = new Instance('PointLight');
    light.Range = 24;
    light.Brightness = 0.9;
    light.Color = Color3.fromRGB(255, 214, 150);
    light.Enabled = false;
    light.Parent = p;
    CollectionService.AddTag(p, 'Lamp');
  }
  if (q.sway) {
    // It hangs from its top edge: the hinge's own up runs along that.
    p.SetAttribute('Hinge', p.CFrame.mul(new CFrame(0, q.h / 2, 0)).mul(CFrame.Angles(0, 0, math.pi / 2)));
    CollectionService.AddTag(p, 'Flag');
  }
  p.Parent = parent;
  return p;
}

/** Where the lobby's picture of the city is taken from: on Fountain Plaza, looking at Site A. */
const CARD = { from: [112, 150], to: [60, 80], reach: 150, side: 0.75 } as const;

/**
 * A corner of the real city for Bad Egg's card in the lobby (client/ui/modepicture.ts), put in
 * ReplicatedStorage with the heroes' spot at the middle, looking along -Z. Only what the picture
 * can see, and nothing that glows, sways or breaks.
 */
export function publishCityCard(): void {
  const city = cityPlan(1);
  const look = cityLook(city, 1);
  const at = (p: readonly [number, number]) => new Vector3(p[0] - 194, 0, p[1] - 218);
  const spot = at(CARD.from);
  const frame = CFrame.lookAt(spot.add(new Vector3(0, cityHeight(spot.X, spot.Z), 0)), at(CARD.to).add(new Vector3(0, cityHeight(spot.X, spot.Z), 0)));
  const folder = new Instance('Folder');
  folder.Name = 'CityCard';
  const keep = (p: BasePart, big: boolean) => {
    const rel = frame.ToObjectSpace(p.CFrame);
    const r = p.Size.Magnitude / 2;
    // Ahead of the camera and inside what it sees; little things only near by.
    const ahead = -rel.Z + 14;
    if (ahead + r < 4 || ahead - r > CARD.reach || math.abs(rel.X) - r > ahead * CARD.side + 4 || (!big && (ahead > 110 || p.Size.Magnitude < 0.9))) return p.Destroy();
    for (const d of p.GetChildren()) if (d.IsA('Light')) d.Destroy();
    for (const t of CollectionService.GetTags(p)) CollectionService.RemoveTag(p, t);
    p.CFrame = rel;
    p.CastShadow = false;
  };
  for (const b of city.floors) {
    const u = UNDER[b.under ?? 'paving'];
    keep(block(folder, b, rgb(u.color), MATERIAL[u.surface]), true);
  }
  city.buildings.forEach((b, i) => keep(block(folder, b, rgb(look.walls[i].color), MATERIAL[look.walls[i].surface]), true));
  for (const [i, q] of pairs(look.pieces)) {
    if (i % 400 === 0) task.wait();
    keep(draw(folder, q), false);
  }
  folder.Parent = ReplicatedStorage;
}

export function buildCity(city: CityPlan, parent: Instance, seed = 1, mood: CityMood = 'afternoon'): void {
  const wet = mood === 'evening';
  const look = cityLook(city, seed);
  const group = (name: string) => {
    const m = new Instance('Folder');
    m.Name = name;
    m.Parent = parent;
    return m;
  };
  const ground = group('Streets');
  for (const b of city.floors) {
    const u = UNDER[b.under ?? 'paving'];
    const p = block(ground, b, rgb(u.color), MATERIAL[u.surface]);
    if (wet && OPEN_AIR.has(b.under ?? 'paving')) soak(p);
  }
  for (const b of city.ramps) block(ground, b, STAIRS, Enum.Material.Pavement);
  const towers = group('Buildings');
  city.buildings.forEach((b, i) => {
    breathe();
    block(towers, b, rgb(look.walls[i].color), MATERIAL[look.walls[i].surface]);
  });
  const things = group('Cover');
  for (const b of city.cover) {
    const p = block(things, b, b.y1 - b.y0 < 9 ? LOW_COVER : TALL_COVER, Enum.Material.SmoothPlastic);
    if (!look.dressed.includes(b.name)) continue;
    // Its art is drawn over it: this stays to bump into and to stop shots.
    p.Transparency = 1;
    p.CastShadow = false;
  }
  for (const b of [...city.balconies, ...city.rails]) block(things, b, IRON, Enum.Material.Metal);
  const art = group('Look');
  for (const q of look.pieces) {
    breathe();
    const p = draw(art, q);
    if (wet && q.of === 'ground' && (q.surface === 'road' || q.surface === 'paving' || q.surface === 'stone')) soak(p);
  }
  if (wet)
    for (const [px, py, wide] of PUDDLES) {
      const [x, z] = onMap(px, py);
      const p = paint(ground, new Vector3(0.05, wide, wide * 0.7), new CFrame(x, cityHeight(x, z) + 0.1, z).mul(CFrame.Angles(0, px, 0)).mul(CFrame.Angles(0, 0, math.pi / 2)), Color3.fromRGB(120, 140, 168));
      p.Shape = Enum.PartType.Block;
      const round = new Instance('SpecialMesh');
      round.MeshType = Enum.MeshType.Cylinder;
      round.Parent = p;
      p.Name = 'CityPuddle';
      p.Material = Enum.Material.Glass;
      p.Reflectance = 0.35;
      p.Transparency = 0.25;
    }
  const names = group('Names');
  for (const s of city.signs) {
    // Out past the pillars and cornices, so nothing cuts the name in half.
    const at = new Vector3(s.x + s.nx * 1, s.y, s.z + s.nz * 1);
    const p = paint(names, new Vector3(s.w, 5, 0.2), CFrame.lookAt(at, at.add(new Vector3(s.nx, 0, s.nz))), Color3.fromRGB(46, 72, 70));
    write(p, Enum.NormalId.Front, s.text, Color3.fromRGB(244, 240, 228));
  }
  for (const s of city.sites) {
    const [w, d] = [s.x1 - s.x0, s.z1 - s.z0];
    const mid = new Vector3((s.x0 + s.x1) / 2, s.y + 0.06, (s.z0 + s.z1) / 2);
    const color = PAINT[s.id];
    for (const side of [-1, 1]) {
      paint(names, new Vector3(w, 0.1, 1.2), new CFrame(mid.add(new Vector3(0, 0, side * (d / 2 - 0.6)))), color);
      paint(names, new Vector3(1.2, 0.1, d), new CFrame(mid.add(new Vector3(side * (w / 2 - 0.6), 0, 0))), color);
    }
    // The letter on the ground, read by someone coming from the south, clear of the fountain and the bus.
    const at = s.id === 'A' ? mid.add(new Vector3(0, 0, d / 2 - 5)) : mid;
    const p = paint(names, new Vector3(s.id === 'A' ? 7 : 10, 0.1, s.id === 'A' ? 7 : 10), new CFrame(at), color);
    p.Transparency = 1;
    write(p, Enum.NormalId.Top, s.id, color);
  }
  for (const [x, y, z] of city.lamps) {
    const lamp = paint(names, new Vector3(6, 0.4, 2), new CFrame(x, y, z), Color3.fromRGB(255, 244, 220));
    lamp.Material = Enum.Material.Neon;
    const light = new Instance('PointLight');
    light.Range = 34;
    light.Brightness = 0.8;
    light.Color = Color3.fromRGB(255, 238, 210);
    light.Parent = lamp;
  }
  // The lid nobody sees: knocked up high, you come down in the street again. Shots go through it.
  const lid = paint(names, new Vector3(440, 2, 500), new CFrame(0, LID + 1, 0), STAIRS);
  lid.Name = 'Lid';
  lid.Transparency = 1;
  lid.CanCollide = true;
}
