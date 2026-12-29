import { ReplicatedStorage, Workspace } from '@rbxts/services';

/**
 * The film set behind the podium and the card between matches: a corner of the real farm, high
 * over the map, made of the same sculpted models, painted ground, living grass and sky the matches
 * have (John, Dec 18: these screens must look as good as the fighting does). Only this screen builds it.
 *
 * Everything is placed in the set's own frame: the heroes stand round the middle and look down +Z at
 * the camera, the barn is behind them. The set is turned so the low sun comes over the camera's left
 * shoulder at the hours the shows use.
 */
export const SET = new CFrame(0, 3400, 0).mul(CFrame.Angles(0, math.rad(-35), 0));

const rgb = Color3.fromRGB;
export type Tints = Record<string, Color3>;

interface Look {
  leaf: Color3[];
  hedge: Color3;
  hill: Color3;
  petals: Color3;
  snow: boolean;
}
/** The farm's own season colours (server/world/scenery.ts) for what stands on the set. */
const LOOKS: Record<string, Look> = {
  summer: { leaf: [rgb(78, 128, 52), rgb(102, 150, 60), rgb(64, 112, 46)], hedge: rgb(58, 104, 44), hill: rgb(91, 131, 63), petals: rgb(240, 120, 180), snow: false },
  spring: { leaf: [rgb(120, 176, 74), rgb(140, 190, 90), rgb(100, 160, 64)], hedge: rgb(80, 136, 56), hill: rgb(91, 131, 63), petals: rgb(255, 160, 200), snow: false },
  autumn: { leaf: [rgb(214, 120, 40), rgb(190, 70, 36), rgb(220, 170, 60)], hedge: rgb(110, 100, 46), hill: rgb(122, 124, 67), petals: rgb(220, 130, 50), snow: false },
  winter: { leaf: [rgb(70, 100, 70), rgb(60, 90, 66), rgb(80, 110, 76)], hedge: rgb(64, 92, 64), hill: rgb(190, 203, 195), petals: rgb(255, 255, 255), snow: true },
};
const lookOf = (season: string): Look => LOOKS[season] ?? LOOKS.summer;

/** A model from the farm's library, in the set's frame. `tall` stretches it upwards only. */
export function art(parent: Instance, name: string, at: CFrame, tints?: Tints, scale = 1, tall = 1, drop: string[] = [], frame = SET): Model | undefined {
  const src = ReplicatedStorage.FindFirstChild('Props')?.FindFirstChild(name);
  if (!src || !src.IsA('Model')) return undefined;
  const m = src.Clone();
  for (const p of m.GetChildren()) {
    if (drop.includes(p.Name)) p.Destroy();
    else if (p.IsA('BasePart')) {
      p.Anchored = true;
      p.CanCollide = false;
      p.CanQuery = false;
      p.CanTouch = false;
      const sa = p.FindFirstChildOfClass('SurfaceAppearance');
      const tint = tints?.[p.Name];
      if (sa && tint) sa.Color = tint;
    }
  }
  if (scale !== 1) m.ScaleTo(scale);
  if (tall !== 1) {
    const pivot = m.GetPivot();
    for (const p of m.GetChildren()) {
      if (!p.IsA('BasePart')) continue;
      const rel = pivot.ToObjectSpace(p.CFrame);
      p.Size = new Vector3(p.Size.X, p.Size.Y * tall, p.Size.Z);
      p.CFrame = pivot.mul(new CFrame(rel.X, rel.Y * tall, rel.Z)).mul(rel.Rotation);
    }
  }
  m.PivotTo(frame.mul(at));
  m.Parent = parent;
  // The fence model is its posts and open gate; the match hangs each rail on its own (kits.ts), so
  // a fence that is only looked at needs them put up too.
  if (name === 'fencerail')
    for (const x of [-12, 4, 12])
      for (const y of [1.8, 3.6]) art(parent, 'raillog', at.mul(new CFrame(x * scale, y * scale, 0)).mul(CFrame.Angles(0, 0, (x / 4 - y) * 0.004)), tints, scale, 1, [], frame);
  return m;
}

/** The golden egg itself, inside its bands and gems: the match builds it the same way (server/game/round.ts). */
export function goldenEgg(parent: Instance, where: CFrame, scale: number, frame = SET): void {
  art(parent, 'goldenegg', where, undefined, scale, 1, [], frame);
  const egg = new Instance('Part');
  egg.Name = 'Egg';
  egg.Shape = Enum.PartType.Ball;
  egg.Size = Vector3.one.mul(3 * scale);
  egg.Anchored = true;
  egg.CanCollide = false;
  egg.CanQuery = false;
  egg.CanTouch = false;
  egg.Material = Enum.Material.Metal;
  egg.Reflectance = 0.35;
  egg.Color = rgb(255, 205, 50);
  const mesh = new Instance('SpecialMesh');
  mesh.MeshType = Enum.MeshType.Sphere;
  mesh.Scale = new Vector3(1, 1.3, 1);
  mesh.Parent = egg;
  egg.CFrame = frame.mul(where);
  egg.Parent = parent;
}

const at = (x: number, y: number, z: number, turn = 0) => new CFrame(x, y, z).mul(CFrame.Angles(0, turn, 0));

export function light(parent: Instance, x: number, y: number, z: number, color: Color3, range: number, brightness: number, frame = SET): void {
  const p = new Instance('Part');
  p.Anchored = true;
  p.CanCollide = false;
  p.CanQuery = false;
  p.CanTouch = false;
  p.CastShadow = false;
  p.Transparency = 1;
  p.Size = Vector3.one;
  p.CFrame = frame.mul(new CFrame(x, y, z));
  const l = new Instance('PointLight');
  l.Color = color;
  l.Range = range;
  l.Brightness = brightness;
  l.Shadows = false;
  l.Parent = p;
  p.Parent = parent;
}

const below = new RaycastParams();
below.FilterType = Enum.RaycastFilterType.Include;
below.FilterDescendantsInstances = [Workspace.Terrain];

/** Is the set's ground there? Streaming, or the server clearing the land for a new farm, can take it away. */
export function groundUp(frame = SET): boolean {
  return Workspace.Raycast(frame.mul(new Vector3(0, 20, 0)), new Vector3(0, -40, 0), below) !== undefined;
}

/** Real terrain, so it wears the farm's painted ground and its grass: a worn yard, a path, and grass round them. */
export function layGround(season: string, frame = SET): void {
  const t = Workspace.Terrain;
  const snow = season === 'winter';
  const grass = snow ? Enum.Material.Snow : Enum.Material.Grass;
  // Roblox draws the surface about two studs over a block's top: these land at the heroes' feet.
  t.FillBlock(frame.mul(new CFrame(0, -8.2, -84)), new Vector3(400, 12, 252), grass);
  t.FillBlock(frame.mul(new CFrame(0, -7.7, 2)), new Vector3(62, 11.4, 76), snow ? Enum.Material.Snow : Enum.Material.Ground);
  t.FillBlock(frame.mul(new CFrame(0, -7.65, -56)), new Vector3(22, 11.4, 92), Enum.Material.Sand);
}

export interface SetOpts {
  season: string;
  /** The two sides' colours, on the banners and the bunting: yours on the left. */
  sides?: [Color3, Color3];
  /** Leave out the far trees and the small things, for a weak device. */
  plain?: boolean;
  /** Somewhere other than the film set: the practice yard (client/yard.ts). */
  frame?: CFrame;
}

/** The farm round the stage: barn, silo, windmill, hay, trees and far hills. */
export function buildSet(opts: SetOpts): Model {
  const frame = opts.frame ?? SET;
  const put = (parent: Instance, name: string, where: CFrame, tints?: Tints, scale = 1, tall = 1, drop: string[] = []) => art(parent, name, where, tints, scale, tall, drop, frame);
  const m = new Instance('Model');
  m.Name = 'ShowStage';
  const look = lookOf(opts.season);
  const w = look.snow ? 'w' : '';
  const gold = rgb(226, 160, 52);
  const [left, right] = opts.sides ?? [gold, gold];
  const tree = (name: string, x: number, z: number, i: number, scale = 1) =>
    put(m, name, at(x, -0.4, z, i * 1.9), { leaves: look.leaf[i % 3], leafcard: look.leaf[(i + 1) % 3], needles: rgb(200, 218, 200) }, scale, 1, look.snow ? [] : ['snow']);

  // The barn, its doors open on lamplight and the golden egg.
  const barn = -128;
  put(m, 'homebarn', at(0, 0, barn, math.pi));
  put(m, 'eggstage', at(0, 0.4, barn + 4, math.pi), { teamcloth: gold });
  goldenEgg(m, at(0, 6, barn + 4), 1.5, frame);
  put(m, 'chandelier', at(0, 19, barn + 14));
  for (const s of [-1, 1]) light(m, s * 14, 13, barn + 10, rgb(255, 176, 92), 46, 1.3, frame);
  light(m, 0, 12, barn - 20, rgb(255, 176, 92), 46, 1.5, frame);
  light(m, 0, 8, barn + 36, rgb(255, 190, 110), 28, 0.7, frame);
  for (const s of [-1, 1]) {
    const cloth = { teamcloth: s < 0 ? left : right };
    put(m, 'barnbanner', at(s * 22, 24, barn + 33.2), cloth, 1.35);
    put(m, 'basepole', at(s * 33, 0, -46), cloth);
    put(m, 'bunting', CFrame.lookAt(new Vector3(s * 33, 19.5, -46), new Vector3(s * 23, 25, barn + 33)).mul(CFrame.Angles(0, math.pi / 2, 0)), cloth, 2.9);
    put(m, 'baleround', at(s * 41, 0, -40, s * 1.2));
    put(m, 'balesquare', at(s * 50, 0, -18, s * 0.5));
    put(m, 'bale', at(s * 33, 1.3, -24, s * 0.6));
    put(m, 'fencerail', at(s * 62, 0, -52, s * 0.1));
    tree(`oaktree${w}`, s * 74, -78, s < 0 ? 0 : 1, 1.15);
    tree('rimpoplar', s * 47, -150, s < 0 ? 2 : 0, 1.2);
    put(m, 'barrel', at(s * 27.5, 2, -36).mul(CFrame.Angles(0, 0, math.pi / 2)));
    put(m, 'milkcans', at(s * 23.5, 0, -38, s));
  }
  put(m, 'silo', at(-50, 0, -142));
  put(m, 'windmill', at(88, 0, -160, math.rad(150)));
  const sails = put(m, 'windmillsails', at(88, 0, -160, math.rad(150)));
  if (look.snow) {
    put(m, 'homebarnsnow', at(0, 0, barn, math.pi));
    put(m, 'silosnow', at(-50, 0, -142));
    put(m, 'windmillsnow', at(88, 0, -160, math.rad(150)));
    put(m, 'tractorsnow', at(-29, 0, -62, 2.5));
  }
  if (sails) {
    sails.Name = 'Sails';
    // Turned about their hub, not the mill's foot.
    sails.WorldPivot = new CFrame(sails.GetBoundingBox()[0].Position).mul(sails.GetPivot().Rotation);
  }
  put(m, 'tractor', at(-29, 0, -62, 2.5), { body: rgb(58, 138, 66), hub: rgb(235, 130, 30) });
  put(m, 'haycart', at(27, 0, -60, -0.7));
  for (const [x, z, s, i] of [[-250, -330, 1, 0], [20, -420, 1.1, 1], [270, -310, 0.95, 2]]) put(m, 'farhill', at(x, -30, z, i * 1.7), { hill: look.hill, farleaves: look.snow ? rgb(90, 96, 90) : look.hedge }, s);
  if (!opts.plain) {
    for (const [x, z, i] of [[-112, -120, 1], [118, -96, 2], [-86, -176, 0], [66, -190, 1], [-128, -60, 2], [134, -40, 0]]) tree(i === 1 ? 'rimpine' : 'rimtree', x, z, i, 1.1);
    for (const s of [-1, 1])
      for (let i = 0; i < 4; i++) {
        const x = s * (35.5 + i * 2.3);
        const z = -30 - (i % 2) * 2.2;
        if (!look.snow) put(m, 'sunflower', at(x, 0, z, -math.pi / 2 + s * 0.2 + i * 0.1), { stem: look.hedge }, 0.85 + (i % 3) * 0.1);
        if (i < 3) put(m, ['bush', 'bush3', 'bush2'][i], at(s * (56 + i * 7), -0.3, -30 - i * 9, i), { leaves: look.leaf[2], leafcard: look.hedge }, 1.3);
        if (!look.snow && i < 3) put(m, opts.season === 'autumn' ? ['pumpkin', 'pumpkin2', 'pumpkin3'][i] : 'flowers', at(s * (30.5 + i * 2.6), 0, -19 + i * 2.2, i * 2), { petals: look.petals, stem: look.hedge }, 1.2);
      }
  }
  return m;
}

/** A row of straw bales to stand on, its tops at `h`. */
export function strawRow(parent: Instance, x: number, z: number, count: number, gap: number, h: number, frame = SET): void {
  const scale = gap / 4.6;
  for (let i = 0; i < count; i++) art(parent, 'bale', at(x + (i - (count - 1) / 2) * gap, h / 2, z, i % 2 === 0 ? 0 : math.pi), undefined, scale, h / (2.7 * scale), [], frame);
}

// ---------------------------------------------------------------- the podium

const CLOTH = [rgb(232, 172, 44), rgb(176, 188, 206), rgb(186, 112, 62)];
const METAL = [rgb(255, 206, 84), rgb(214, 222, 234), rgb(214, 138, 84)];
/** Where the three stand, first to third: across, and how high. */
export const STEPS: [number, number][] = [[0, 5.4], [-8, 4], [8, 3.2]];
const DECK = 1.9;
const DRUM = 0.4;
/** How far in front of its middle a drum's cloth comes. */
const DRUM_R = 4.4;
/** The bandstand's deck in its own model: this many studs up, at scale 1. */
const DECK_UP = 3;

/** The winners' steps: three drums in gold, silver and bronze on the farm's own bandstand (8.15). */
export function podiumBlocks(parent: Instance): void {
  art(parent, 'eggstage', at(0, 0, -1, math.pi), { teamcloth: rgb(150, 40, 34) }, 1.42, DECK / (DECK_UP * 1.42), ['straw', 'iron']);
  STEPS.forEach(([x, h], i) => {
    art(parent, 'eggstage', at(x, DECK - 0.05, 0, math.pi), { teamcloth: CLOTH[i] }, DRUM, (h - DECK) / (DECK_UP * DRUM), ['straw', 'iron']);
    // A cast medal on the front with the place on it.
    const medal = new Instance('Part');
    medal.Shape = Enum.PartType.Cylinder;
    medal.Anchored = true;
    medal.CanCollide = false;
    medal.CanQuery = false;
    medal.CanTouch = false;
    medal.Material = Enum.Material.Metal;
    medal.Color = METAL[i];
    medal.Reflectance = 0.12;
    const d = i === 0 ? 2.1 : 1.7;
    medal.Size = new Vector3(0.3, d, d);
    medal.CFrame = SET.mul(new CFrame(x, h - 0.35 - d / 2, DRUM_R)).mul(CFrame.Angles(0, -math.pi / 2, 0));
    medal.Parent = parent;
    const gui = new Instance('SurfaceGui');
    gui.Face = Enum.NormalId.Right;
    gui.LightInfluence = 0.6;
    gui.SizingMode = Enum.SurfaceGuiSizingMode.PixelsPerStud;
    gui.PixelsPerStud = 80;
    gui.Parent = medal;
    const n = new Instance('TextLabel');
    n.BackgroundTransparency = 1;
    n.Size = UDim2.fromScale(1, 1);
    n.Font = Enum.Font.FredokaOne;
    n.Text = `${i + 1}`;
    n.TextSize = d * 62;
    n.TextColor3 = CLOTH[i].Lerp(new Color3(0, 0, 0), 0.62);
    n.Parent = gui;
  });
  for (const s of [-1, 1]) {
    art(parent, 'bale', at(s * 18.5, 1.3, -5, s * 0.4));
    art(parent, 'hanglantern', at(s * 33, 14, -44));
  }
}
