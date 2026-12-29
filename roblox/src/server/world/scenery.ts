import { CollectionService, ReplicatedStorage, Workspace } from '@rbxts/services';
import { breathe } from './breathe';
import { TREE, fieldPoint, heightAt, waterLevel, type Biome, type FarmPlan, type Field, type Prop } from 'shared/mapgen';
import { Rng } from 'shared/rng';
import { Builder, C, UP, ovalBall } from './builder';
import { breakable } from './kits';
import { groundSpread } from 'shared/mountain';
import { contactShadow } from './ground';
import { ROOF_SNOW, artFit, dress, hideShell, placeArt, weldArt } from './dress';
import { terrainExtent } from './terrain';
import { EDGE_WALL, FAR_HILL } from 'shared/faroff';
import { propGap } from 'shared/footprint';

/**
 * The living farm round the buildings (plan 5.06 to 5.13, 5.18): crop rows, trees, hedges and
 * stone walls, rocks, flowers, the pond's dock and boat, creek bridges, the tree line on the
 * hills and the far backdrop. Built from parts like the rest; colours follow the season.
 *
 * Tags for the client (foliage.ts): "Crop" parts sway in the wind and lean away from animals
 * running through; "Leaves" sway gently. Both carry a "Root" attribute, the point they bend at.
 */
interface Season {
  leaf: Color3[];
  wheat: Color3;
  wheatHeight: number;
  corn: Color3;
  tassel: Color3;
  hedge: Color3;
  flowers: Color3[];
  blossom?: Color3;
  snow: boolean;
}

const SEASONS: Record<Biome, Season> = {
  summer: {
    leaf: [Color3.fromRGB(78, 128, 52), Color3.fromRGB(102, 150, 60), Color3.fromRGB(64, 112, 46)],
    wheat: Color3.fromRGB(226, 190, 92),
    wheatHeight: 3.4,
    corn: Color3.fromRGB(88, 140, 50),
    tassel: Color3.fromRGB(230, 200, 110),
    hedge: Color3.fromRGB(58, 104, 44),
    flowers: [Color3.fromRGB(250, 240, 120), Color3.fromRGB(240, 120, 180), Color3.fromRGB(255, 255, 250), Color3.fromRGB(170, 140, 240)],
    snow: false,
  },
  spring: {
    leaf: [Color3.fromRGB(120, 176, 74), Color3.fromRGB(140, 190, 90), Color3.fromRGB(100, 160, 64)],
    wheat: Color3.fromRGB(150, 196, 84),
    wheatHeight: 2.4,
    corn: Color3.fromRGB(110, 170, 70),
    tassel: Color3.fromRGB(170, 200, 110),
    hedge: Color3.fromRGB(80, 136, 56),
    flowers: [Color3.fromRGB(255, 220, 90), Color3.fromRGB(255, 160, 200), Color3.fromRGB(255, 255, 255), Color3.fromRGB(150, 180, 255)],
    blossom: Color3.fromRGB(255, 190, 210),
    snow: false,
  },
  autumn: {
    leaf: [Color3.fromRGB(214, 120, 40), Color3.fromRGB(190, 70, 36), Color3.fromRGB(220, 170, 60)],
    wheat: Color3.fromRGB(200, 170, 100),
    wheatHeight: 1.2,
    corn: Color3.fromRGB(170, 150, 90),
    tassel: Color3.fromRGB(200, 170, 110),
    hedge: Color3.fromRGB(110, 100, 46),
    flowers: [Color3.fromRGB(210, 110, 40), Color3.fromRGB(180, 70, 30), Color3.fromRGB(220, 170, 60)],
    snow: false,
  },
  winter: {
    leaf: [Color3.fromRGB(70, 100, 70), Color3.fromRGB(60, 90, 66), Color3.fromRGB(80, 110, 76)],
    wheat: Color3.fromRGB(236, 240, 246),
    wheatHeight: 1,
    corn: Color3.fromRGB(150, 140, 110),
    tassel: Color3.fromRGB(236, 240, 246),
    hedge: Color3.fromRGB(64, 92, 64),
    flowers: [],
    snow: true,
  },
};
const SNOW = Color3.fromRGB(238, 243, 248);
/** Tree variant for the far tree line. */
const RIM = 9;
/** Far tree silhouettes (art/props/trees.py): round broadleaf, layered pine, tall poplar. */
const RIMS = ['rimtree', 'rimpine', 'rimpoplar'];
/** Bush shapes (art/props/hedges.py): round, low and spreading, upright. */
const BUSHES = ['bush', 'bush2', 'bush3'];
/** Pumpkin shapes (art/props/smallplants.py): round, tall, squat. */
const PUMPKINS = ['pumpkin', 'pumpkin2', 'pumpkin3'];

function plain(p: BasePart): BasePart {
  p.CanCollide = false;
  p.CanQuery = false;
  p.CanTouch = false;
  p.CastShadow = false;
  return p;
}

function sway(p: BasePart, root: Vector3, tag: 'Crop' | 'Leaves'): void {
  p.SetAttribute('Root', root);
  CollectionService.AddTag(p, tag);
}

function model(parent: Instance, name: string): Model {
  const m = new Instance('Model');
  m.Name = name;
  m.Parent = parent;
  return m;
}

// ---------------------------------------------------------------- trees

/**
 * A tree: apple (orchard, with fruit), oak (big, round) or willow (drooping, by water). The kit's
 * parts stay as the invisible collision under a ready-made model (dress.ts): a leafy one, or a
 * bare one with snow on its branches in winter. Its crown (and fruit) sway as the kit's did.
 */
export function tree(b: Builder, variant: number, seed: number, season: Season): void {
  b.shell = true;
  treeParts(b, variant, seed, season);
  b.shell = false;
  const leaf = season.leaf[seed % season.leaf.size()];
  const leaf2 = season.leaf[(seed + 1) % season.leaf.size()];
  const blossom = variant === TREE.apple && season.blossom && seed % 3 !== 0 ? season.blossom : undefined;
  const evergreen = variant === TREE.spruce || variant === TREE.pine;
  const name =
    variant === RIM
      ? RIMS[seed % RIMS.size()]
      : (variant === TREE.oak ? 'oaktree' : variant === TREE.willow ? 'willowtree' : variant === TREE.spruce ? 'spruce' : variant === TREE.pine ? 'tallpine' : 'appletree') +
        (season.snow ? 'w' : '');
  // A bare winter tree has no crown to stop shots, so neither do its hidden leaf balls
  // (evergreens keep their needles, so theirs still do).
  if (season.snow && variant !== RIM && !evergreen && ReplicatedStorage.FindFirstChild('Props')?.FindFirstChild(name))
    for (const p of b.model.GetDescendants())
      if (p.IsA('BasePart') && CollectionService.HasTag(p, 'Leaves')) {
        p.CanCollide = false;
        p.CanQuery = false;
      }
  // Needles stay dark green whatever the season (a little lighter or bluer from tree to tree).
  const needles = Color3.fromRGB(196 + (seed % 3) * 12, 214 + (seed % 2) * 10, 196 + (seed % 4) * 8);
  if (!dress(b.model, name, b.origin, b.s, { leaves: blossom ?? leaf, leafcard: leaf2, needles })) return;
  const art = b.model.FindFirstChild('Art');
  if (!art) return;
  // The same cool white as the roofs: the picture alone came out pink beside them (launch audit).
  if (season.snow)
    for (const p of art.GetChildren()) {
      const sa = p.Name === 'snow' ? p.FindFirstChildOfClass('SurfaceAppearance') : undefined;
      if (sa) sa.Color = ROOF_SNOW;
    }
  const ground = b.origin.Position;
  for (const p of b.model.GetDescendants()) if (p.IsA('BasePart') && p.Transparency >= 1) CollectionService.RemoveTag(p, 'Leaves');
  // Grass round the foot of the trunk (and toadstools under some oaks), so it doesn't just
  // stand on the ground.
  if (variant !== RIM && !season.snow) {
    placeArt(b.model, 'tuft', b.origin.mul(CFrame.Angles(0, seed, 0)), { stem: season.hedge }, b.s);
    if (variant === TREE.oak && seed % 3 === 0) placeArt(b.model, 'mushrooms', b.origin.mul(new CFrame(2.4, 0, 1.2)), undefined, b.s);
    // Fallen leaves round the trunk in autumn, in the crown's colours.
    if (season === SEASONS.autumn && !evergreen) placeArt(b.model, 'leaflitter', b.origin.mul(CFrame.Angles(0, seed * 0.7, 0)), { leafcard: seed % 2 === 0 ? leaf : leaf2 }, b.s);
  }
  for (const p of art.GetChildren()) {
    if (!p.IsA('BasePart')) continue;
    if ((p.Name === 'snow' && !season.snow) || (p.Name === 'apple' && (season.snow || season.blossom))) p.Destroy();
    else if (variant !== RIM && (p.Name === 'leaves' || p.Name === 'leafcard' || p.Name === 'apple' || p.Name === 'needles')) sway(p, ground, 'Leaves');
  }
}

function treeParts(b: Builder, variant: number, seed: number, season: Season): void {
  const leaf = season.leaf[seed % season.leaf.size()];
  const ground = b.origin.Position;
  const leaves = (size: Vector3, at: CFrame, color: Color3) => {
    const p = b.part(size, at, color, Enum.Material.Grass, 'Ball');
    sway(p, ground, 'Leaves');
    if (season.snow) {
      // A snow dome on top: the crown's own shape, a little smaller and raised, so only its top
      // shows above the leaves.
      const cap = b.part(size.mul(0.9), at.mul(new CFrame(0, size.Y * 0.08, 0)), SNOW, Enum.Material.Snow, 'Ball');
      plain(cap);
      sway(cap, ground, 'Leaves');
    }
    return p;
  };
  if (variant === RIM) {
    // Far trees on the hills: fewer parts and no swaying.
    b.part(new Vector3(14, 3, 3), new CFrame(0, 7, 0).mul(UP), C.darkWood, Enum.Material.Wood, 'Cylinder');
    b.part(new Vector3(20, 16, 20), new CFrame(0, 20, 0), leaf, Enum.Material.Grass, 'Ball');
    b.part(new Vector3(13, 11, 13), new CFrame(5, 16, 3), season.leaf[(seed + 1) % season.leaf.size()], Enum.Material.Grass, 'Ball');
    if (season.snow) plain(b.part(new Vector3(18, 14.4, 18), new CFrame(0, 21.3, 0), SNOW, Enum.Material.Snow, 'Ball'));
    return;
  }
  if (variant === TREE.oak) {
    b.part(new Vector3(16, 3.4, 3.4), new CFrame(0, 8, 0).mul(UP), C.darkWood, Enum.Material.Wood, 'Cylinder');
    b.part(new Vector3(7, 1.6, 1.6), new CFrame(2.5, 13, 0).mul(CFrame.Angles(0, 0, 0.9)), C.darkWood, Enum.Material.Wood, 'Cylinder');
    leaves(new Vector3(20, 15, 20), new CFrame(0, 21, 0), leaf);
    leaves(new Vector3(13, 11, 13), new CFrame(6, 18, 3), season.leaf[(seed + 1) % season.leaf.size()]);
    leaves(new Vector3(12, 10, 12), new CFrame(-5, 19, -4), leaf);
    return;
  }
  if (variant === TREE.spruce) {
    // A tall cone: trunk, then three stacked balls narrowing upward (hidden under the model).
    b.part(new Vector3(48, 2.6, 2.6), new CFrame(0, 24, 0).mul(UP), C.darkWood, Enum.Material.Wood, 'Cylinder');
    leaves(new Vector3(20, 14, 20), new CFrame(0, 15, 0), leaf);
    leaves(new Vector3(14, 13, 14), new CFrame(0, 27, 0), leaf);
    leaves(new Vector3(8, 12, 8), new CFrame(0, 39, 0), leaf);
    return;
  }
  if (variant === TREE.pine) {
    b.part(new Vector3(42, 2.4, 2.4), new CFrame(1, 21, 0.3).mul(UP), C.darkWood, Enum.Material.Wood, 'Cylinder');
    leaves(new Vector3(20, 10, 18), new CFrame(1, 38, 0), leaf);
    return;
  }
  if (variant === TREE.willow) {
    b.part(new Vector3(12, 2.8, 2.8), new CFrame(0, 6, 0).mul(UP), C.darkWood, Enum.Material.Wood, 'Cylinder');
    const top = leaves(new Vector3(18, 9, 18), new CFrame(0, 14, 0), leaf);
    top.Material = Enum.Material.LeafyGrass;
    // Hanging strands round the edge, swaying more than the crown.
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * math.pi * 2 + seed;
      const r = 7.5 + (i % 2) * 1.2;
      const len = 9 + (i % 3) * 2;
      const strand = b.part(new Vector3(1.4, len, 1.4), new CFrame(math.cos(a) * r, 14 - len / 2, math.sin(a) * r), season.leaf[(seed + i) % season.leaf.size()], Enum.Material.LeafyGrass);
      plain(strand);
      sway(strand, ground.add(new Vector3(math.cos(a) * r, 14 * b.s, math.sin(a) * r)), 'Leaves');
    }
    return;
  }
  // Apple tree.
  b.part(new Vector3(12, 2.2, 2.2), new CFrame(0, 6, 0).mul(UP), C.darkWood, Enum.Material.Wood, 'Cylinder');
  const crown = season.blossom && seed % 3 !== 0 ? season.blossom : leaf;
  leaves(new Vector3(13, 12, 13), new CFrame(0, 15, 0), crown);
  leaves(new Vector3(9, 8, 9), new CFrame(3, 18, 2), season.leaf[(seed + 1) % season.leaf.size()]);
  if (!season.snow && !season.blossom)
    for (let i = 0; i < 5; i++) {
      const a = seed + i * 1.3;
      // Half out of the crown's surface (wider higher up, where the crown is wider), and swaying
      // with it so they stay put on the leaves.
      const r = i % 2 === 0 ? 6.1 : 6.5;
      const apple = b.part(new Vector3(1, 1, 1), new CFrame(math.cos(a) * r, 12.5 + (i % 2) * 3, math.sin(a) * r), C.apple, Enum.Material.SmoothPlastic, 'Ball');
      plain(apple);
      sway(apple, ground, 'Leaves');
    }
}

// ---------------------------------------------------------------- fields

function buildField(parent: Instance, plan: FarmPlan, f: Field, season: Season, index: number): void {
  const m = model(parent, `Field_${f.crop}`);
  const yawCf = CFrame.Angles(0, f.yaw, 0);
  const at = (lx: number, lz: number, up: number) => {
    const p = fieldPoint(f, lx, lz);
    return new Vector3(p.x, heightAt(plan, p.x, p.z) + up, p.z);
  };
  if (f.crop === 'wheat' || f.crop === 'corn') {
    const corn = f.crop === 'corn';
    const gap = corn ? 4.5 : 3.4;
    const seg = corn ? 6 : 8;
    const tall = corn ? (season.snow ? 3 : 9) : season.wheatHeight;
    for (let lx = -f.w / 2 + gap / 2; lx < f.w / 2; lx += gap)
      for (let lz = -f.d / 2 + seg / 2; lz < f.d / 2; lz += seg) {
        const root = at(lx, lz, -0.4);
        const cf = new CFrame(root.add(new Vector3(0, tall / 2, 0))).mul(yawCf);
        const row = new Instance('Part');
        row.Size = new Vector3(corn ? 1.3 : 1.8, tall, seg - 0.4);
        row.CFrame = cf;
        row.Color = corn ? season.corn : season.wheat;
        row.Material = season.snow && !corn ? Enum.Material.Snow : corn ? Enum.Material.Grass : Enum.Material.Fabric;
        row.Anchored = true;
        plain(row);
        // The painted wheat or corn row (crops.py) takes the plain row's place where it's uploaded.
        const art = artFit(m, corn ? 'cornrow' : 'wheatrow', cf, new Vector3(corn ? 1.3 : 1.8, tall, seg - 0.4), {
          wheat: season.wheat,
          corn: season.corn,
          // Corn's tassels, or wheat's ears (which take the wheat's own colour).
          tassel: corn ? season.tassel : season.wheat,
          cob: season.snow ? season.corn : Color3.fromRGB(240, 205, 90),
        });
        if (art.size() > 0) {
          row.Destroy();
          for (const p of art) sway(p, root, 'Crop');
          continue;
        }
        row.Parent = m;
        sway(row, root, 'Crop');
        if (corn && !season.snow) {
          const tassel = new Instance('Part');
          tassel.Size = new Vector3(1.6, 1, seg - 1);
          tassel.CFrame = cf.mul(new CFrame(0, tall / 2 + 0.5, 0));
          tassel.Color = season.tassel;
          tassel.Material = Enum.Material.Fabric;
          tassel.Anchored = true;
          plain(tassel);
          tassel.Parent = m;
          sway(tassel, root, 'Crop');
        }
      }
    return;
  }
  if (f.crop === 'sunflower') {
    for (let lx = -f.w / 2 + 2.5; lx < f.w / 2; lx += 5)
      for (let lz = -f.d / 2 + 2; lz < f.d / 2; lz += 4) {
        const root = at(lx + ((lz * 7) % 1.5), lz, -0.3);
        const h = 7 + ((lx * 13 + lz * 7) % 2.5);
        const stalk = new Instance('Part');
        stalk.Size = new Vector3(0.5, h, 0.5);
        stalk.CFrame = new CFrame(root.add(new Vector3(0, h / 2, 0)));
        stalk.Color = season.leaf[0];
        stalk.Material = Enum.Material.Grass;
        stalk.Anchored = true;
        plain(stalk);
        const flower = placeArt(m, 'sunflower', new CFrame(root).mul(CFrame.Angles(0, index + 0.5 - math.pi / 2, 0)), {
          sunstalk: season.leaf[0],
          petals: season.snow ? C.darkWood : Color3.fromRGB(250, 205, 40),
          seedhead: season.snow ? C.darkWood : Color3.fromRGB(110, 70, 35),
        }, h / 8);
        if (flower) {
          stalk.Destroy();
          for (const p of flower.GetChildren()) if (p.IsA('BasePart')) sway(p, root, 'Crop');
          continue;
        }
        stalk.Parent = m;
        sway(stalk, root, 'Crop');
        // Heads all face the same way: the morning sun.
        const head = new Instance('Part');
        head.Shape = Enum.PartType.Cylinder;
        head.Size = new Vector3(0.7, 3.2, 3.2);
        head.CFrame = new CFrame(root.add(new Vector3(0, h + 0.6, 0))).mul(CFrame.Angles(0, index + 0.5, -0.35));
        head.Color = season.snow ? C.darkWood : Color3.fromRGB(250, 205, 40);
        head.Material = Enum.Material.SmoothPlastic;
        head.Anchored = true;
        plain(head);
        head.Parent = m;
        sway(head, root, 'Crop');
      }
    return;
  }
  // Pumpkins: vine rows with pumpkins sitting along them. Solid: a little low cover.
  for (let lx = -f.w / 2 + 2.5; lx < f.w / 2; lx += 5) {
    const a = at(lx, 0, 0.2);
    const vine = new Instance('Part');
    vine.Size = new Vector3(1.4, 0.5, f.d - 2);
    vine.CFrame = new CFrame(a).mul(yawCf);
    vine.Color = season.snow ? SNOW : Color3.fromRGB(70, 110, 46);
    vine.Material = season.snow ? Enum.Material.Snow : Enum.Material.Grass;
    vine.Anchored = true;
    plain(vine);
    vine.Parent = m;
    // Leafy vine models in short lengths along the row, in place of the plain strip.
    const len = f.d - 2;
    const segs = math.max(1, math.floor(len / 8 + 0.5));
    let leafy = false;
    for (let i = 0; i < segs; i++) {
      const at0 = new CFrame(a).mul(yawCf).mul(new CFrame(0, 0.35, -len / 2 + (i + 0.5) * (len / segs)));
      const vineArt = artFit(m, 'vine', at0, new Vector3(1.4, 1.2, len / segs), { vine: season.snow ? SNOW : Color3.fromRGB(80, 125, 52), petals: Color3.fromRGB(250, 200, 50) });
      if (vineArt.size() > 0) leafy = true;
      // No flowers on the vines in autumn or winter.
      if (season === SEASONS.autumn || season.snow) for (const a of vineArt) if (a.Name === 'petals') a.Destroy();
    }
    if (leafy) vine.Destroy();
    for (let lz = -f.d / 2 + 3; lz < f.d / 2 - 2; lz += 4.5) {
      if ((lx * 3 + lz * 5) % 3 < 1) continue;
      const size = 2.2 + ((lx * 7 + lz * 3) % 1.6);
      const p = new Instance('Part');
      ovalBall(p, new Vector3(size * 1.15, size * 0.85, size * 1.15));
      p.CFrame = new CFrame(at(lx + ((lz * 11) % 1.2) - 0.6, lz, size * 0.35));
      p.Color = Color3.fromRGB(235, 125 + ((lz * 13) % 20), 30);
      p.Material = Enum.Material.SmoothPlastic;
      p.Anchored = true;
      p.CastShadow = true;
      breakable(p, 'pumpkin');
      p.Parent = m;
      // A ribbed pumpkin model welded to the ball, so it breaks with it.
      // Three shapes (round, tall, squat), picked by where it sits.
      if (weldArt(p, PUMPKINS[math.floor(math.abs(lx * 3 + lz * 7)) % PUMPKINS.size()], size / 2.2, { vine: Color3.fromRGB(110, 140, 70) })) {
        p.Transparency = 1;
        continue;
      }
      const stem = new Instance('Part');
      stem.Size = new Vector3(0.3, 0.6, 0.3);
      stem.CFrame = p.CFrame.mul(new CFrame(0, size * 0.45, 0));
      stem.Color = C.darkWood;
      stem.Anchored = true;
      plain(stem);
      stem.Parent = m;
    }
  }
}

// ---------------------------------------------------------------- borders, rocks, flowers

function buildBorder(parent: Instance, plan: FarmPlan, x1: number, z1: number, x2: number, z2: number, hedge: boolean, season: Season): void {
  const m = model(parent, hedge ? 'Hedge' : 'StoneWall');
  const dx = x2 - x1;
  const dz = z2 - z1;
  const len = math.sqrt(dx * dx + dz * dz);
  const yaw = math.atan2(dx, dz);
  const seg = hedge ? 7 : 5;
  const n = math.max(1, math.floor(len / seg));
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n;
    const x = x1 + dx * t;
    const z = z1 + dz * t;
    const g = heightAt(plan, x, z);
    const k = (i * 37 + math.floor(x)) % 5;
    if (hedge) {
      const h = 5 + k * 0.3;
      const p = new Instance('Part');
      p.Size = new Vector3(3.6, h, len / n + 0.6);
      p.CFrame = new CFrame(x, g + h / 2 - 0.4, z).mul(CFrame.Angles(0, yaw, 0));
      p.Color = season.hedge;
      p.Material = Enum.Material.Grass;
      p.Anchored = true;
      p.Parent = m;
      // A leafy hedge model over the block, which stays as the (now invisible) cover.
      const hedgeArt = artFit(m, 'hedge', p.CFrame, p.Size, { leaves: season.hedge, leafcard: season.hedge });
      for (const a of hedgeArt) if (a.Name === 'snow' && !season.snow) a.Destroy();
      const leafy = hedgeArt.size() > 0;
      // Rounded ends where the run starts and stops, so it doesn't end in a cut-off block.
      if (leafy && (i === 0 || i === n - 1)) {
        const ex = i === 0 ? x1 : x2;
        const ez = i === 0 ? z1 : z2;
        const endCap = placeArt(m, 'hedgeend', new CFrame(ex, heightAt(plan, ex, ez) - 0.4, ez).mul(CFrame.Angles(0, yaw, 0)), {
          leaves: season.hedge,
          leafcard: season.hedge,
        }, (5 + k * 0.3) / 5.4);
        if (endCap && !season.snow) endCap.FindFirstChild('snow')?.Destroy();
      }
      if (leafy) p.Transparency = 1;
      if (season.snow && !leafy) {
        const cap = new Instance('Part');
        cap.Size = new Vector3(3.8, 0.6, len / n + 0.6);
        cap.CFrame = p.CFrame.mul(new CFrame(0, h / 2, 0));
        cap.Color = SNOW;
        cap.Material = Enum.Material.Snow;
        cap.Anchored = true;
        plain(cap).Parent = m;
      }
      // A rounded top every other block.
      if (k % 2 === 0) {
        const bump = new Instance('Part');
        bump.Shape = Enum.PartType.Ball;
        bump.Size = new Vector3(4.2, 4.2, 4.2);
        bump.CFrame = p.CFrame.mul(new CFrame(0, h / 2 - 0.6, 0));
        bump.Color = season.hedge;
        bump.Material = Enum.Material.Grass;
        bump.Anchored = true;
        if (leafy) bump.Transparency = 1;
        bump.Parent = m;
      }
    } else {
      // Dry stone: two courses of slightly jumbled stones, under a stone wall model.
      const wallCf = new CFrame(x, g + 1.25, z).mul(CFrame.Angles(0, yaw, 0));
      const stones =
        artFit(m, 'stonewall', wallCf, new Vector3(2.8, 3.1, len / n + 0.4), {
          rock: Color3.fromRGB(214 - k * 6, 208 - k * 6, 196 - k * 5),
          moss: season.snow ? SNOW : season.hedge,
        }).size() > 0;
      for (let c = 0; c < 2; c++) {
        const p = new Instance('Part');
        p.Size = new Vector3(2.8 - c * 0.5, 1.6, len / n + 0.4 - c * 0.3);
        p.CFrame = new CFrame(x, g + 0.5 + c * 1.5, z)
          .mul(CFrame.Angles(0, yaw + (k - 2) * 0.03, (k - 2) * 0.02 * (c === 0 ? 1 : -1)));
        p.Color = Color3.fromRGB(150 - k * 6, 146 - k * 6, 138 - k * 5);
        p.Material = Enum.Material.Slate;
        p.Anchored = true;
        if (stones) p.Transparency = 1;
        p.Parent = m;
      }
      // The stone model has its own snow (its moss turns white); the slab is only for the blocks.
      if (season.snow && !stones) {
        const cap = new Instance('Part');
        cap.Size = new Vector3(2.4, 0.4, len / n + 0.4);
        cap.CFrame = new CFrame(x, g + 2.9, z).mul(CFrame.Angles(0, yaw, 0));
        cap.Color = SNOW;
        cap.Material = Enum.Material.Snow;
        cap.Anchored = true;
        plain(cap).Parent = m;
      }
    }
  }
}

/** The rock shapes in the props library (art/props/rocks.py). */
const BOULDERS = ['boulder', 'boulder2', 'boulder3', 'boulder4'];
const PEBBLES = ['pebbles', 'pebbles2', 'pebbles3'];
const SHORE = ['shorestones', 'shorestones2', 'shorestones3'];

function buildRock(parent: Instance, plan: FarmPlan, x: number, z: number, size: number, yaw: number, season: Season): void {
  const g = heightAt(plan, x, z);
  const base = size === 1 ? 2.6 : size === 2 ? 6 : 12;
  contactShadow(parent, new CFrame(x, g, z).mul(CFrame.Angles(0, yaw, 0)), base * 2, base * 1.8, season.snow ? 0.4 : 0.75, season.snow ? Color3.fromRGB(150, 165, 190) : undefined);
  const pieces = size;
  for (let i = 0; i < pieces; i++) {
    const s = base * (1 - i * 0.25);
    const off = new Vector3(math.cos(yaw + i * 2.1) * base * 0.35 * i, 0, math.sin(yaw + i * 2.1) * base * 0.35 * i);
    let under = g;
    // On Chopper Hill's ledges each stone of a cluster sits on its own ground, and one that would
    // land on a sheer rock face is left out, so none hangs over the drop.
    if (plan.mountain && i > 0) {
      const m = plan.mountain;
      if (groundSpread(plan.seed, m.ridge, m.crags, x + off.X, z + off.Z, 3) > 4) continue;
      under = heightAt(plan, x + off.X, z + off.Z);
    }
    const p = new Instance('Part');
    p.Size = new Vector3(s * 1.3, s * 0.8, s);
    p.CFrame = new CFrame(new Vector3(x, under + s * 0.25, z).add(off)).mul(CFrame.Angles(0.2 * i, yaw + i, 0.15));
    p.Color = Color3.fromRGB(128 - i * 8, 126 - i * 8, 120 - i * 6);
    p.Material = i % 2 === 0 ? Enum.Material.Rock : Enum.Material.Slate;
    p.Anchored = true;
    p.Parent = parent;
    // The chiselled, mossy boulder, stretched over the block; the block stays as its collision.
    const stone = Color3.fromRGB(205 - i * 10, 200 - i * 10, 190 - i * 8);
    // Four shapes (rounded, bedded, split, slab), picked by where the rock stands so a cluster mixes them.
    const kind = BOULDERS[(i + math.floor(math.abs(x * 0.37 + z * 0.61))) % BOULDERS.size()];
    if (artFit(parent, kind, p.CFrame, p.Size.mul(1.08), { rock: stone, moss: season.snow ? SNOW : season.hedge }).size() > 0) {
      p.Transparency = 1;
      if (i === 0) placeArt(parent, PEBBLES[math.floor(math.abs(x + z)) % PEBBLES.size()], new CFrame(x, g, z).mul(CFrame.Angles(0, yaw * 2, 0)), { rock: stone }, base / 5);
      continue;
    }
    if (season.snow && i === 0) {
      const cap = new Instance('Part');
      ovalBall(cap, new Vector3(s * 1.1, s * 0.3, s * 0.9));
      cap.CFrame = new CFrame(p.Position.add(new Vector3(0, s * 0.38, 0)));
      cap.Color = SNOW;
      cap.Material = Enum.Material.Snow;
      cap.Anchored = true;
      plain(cap).Parent = parent;
    }
  }
}

function buildFlowers(parent: Instance, plan: FarmPlan, x: number, z: number, i: number, season: Season): void {
  if (season.flowers.size() === 0) return;
  const color = season.flowers[i % season.flowers.size()];
  const g = heightAt(plan, x, z);
  // Now and then a low bush or a ring of toadstools instead, for variety along the edges.
  if (i % 6 === 0) {
    // Flowers in spring and summer, berries in autumn (there are no bushes in winter).
    const bush = placeArt(parent, BUSHES[math.floor(i / 6) % BUSHES.size()], new CFrame(x, g - 0.3, z).mul(CFrame.Angles(0, i, 0)), {
      leaves: season.hedge,
      leafcard: season.hedge,
      petals: color,
    });
    if (bush) {
      bush.FindFirstChild(season === SEASONS.autumn ? 'petals' : 'apple')?.Destroy();
      return;
    }
  }
  if (i % 9 === 4 && placeArt(parent, 'mushrooms', new CFrame(x, g - 0.05, z).mul(CFrame.Angles(0, i, 0)))) return;
  // In autumn every other clump is a drift of fallen leaves.
  if (season === SEASONS.autumn && i % 2 === 0 && placeArt(parent, 'leaflitter', new CFrame(x, g, z).mul(CFrame.Angles(0, i * 1.7, 0)), { leafcard: color })) return;
  if (placeArt(parent, 'flowers', new CFrame(x, g - 0.1, z).mul(CFrame.Angles(0, i * 1.7, 0)), { petals: color, stem: season.hedge })) return;
  for (let k = 0; k < 4; k++) {
    const a = i * 1.7 + k * 1.9;
    const r = 0.8 + (k % 2) * 1.1;
    const fx = x + math.cos(a) * r;
    const fz = z + math.sin(a) * r;
    const p = new Instance('Part');
    const s = season === SEASONS.autumn ? 1.6 : 0.8;
    ovalBall(p, season === SEASONS.autumn ? new Vector3(s, 0.4, s) : new Vector3(s, s, s));
    p.CFrame = new CFrame(fx, heightAt(plan, fx, fz) + (season === SEASONS.autumn ? 0.1 : 0.9), fz);
    p.Color = k === 3 ? season.flowers[(i + 1) % season.flowers.size()] : color;
    p.Material = Enum.Material.SmoothPlastic;
    p.Anchored = true;
    plain(p).Parent = parent;
  }
}

// ---------------------------------------------------------------- water

function buildPond(parent: Instance, plan: FarmPlan, season: Season): void {
  const pond = plan.pond;
  if (!pond) return;
  const m = model(parent, 'PondDressing');
  // The terrain fills water in whole 4-stud voxels, so the surface you see is the next multiple of 4 up.
  const level = math.ceil((pond.ground - 1.5) / 4) * 4;
  const flat = (size: Vector3, cf: CFrame, color: Color3, material: Enum.Material) => {
    const p = new Instance('Part');
    p.Size = size;
    p.CFrame = cf;
    p.Color = color;
    p.Material = material;
    p.Anchored = true;
    p.Parent = m;
    return p;
  };
  // Lily pads (not on ice).
  if (!season.snow)
    for (let i = 0; i < 14; i++) {
      const a = i * 2.39996;
      const r = pond.r * (0.3 + ((i * 0.37) % 0.55));
      const spot = new CFrame(pond.x + math.cos(a) * r, level + 0.1, pond.z + math.sin(a) * r);
      if (placeArt(m, 'lilypad', spot.mul(CFrame.Angles(0, a * 3, 0)), { lily: Color3.fromRGB(80, 140, 56) })) {
        if (i % 4 === 0) placeArt(m, 'lilyflower', spot.mul(new CFrame(0.4, 0, 0.2)), { petals: Color3.fromRGB(255, 190, 215) });
        continue;
      }
      const pad = flat(new Vector3(0.15, 3, 3), spot.mul(UP), Color3.fromRGB(70, 130, 50), Enum.Material.SmoothPlastic);
      pad.Shape = Enum.PartType.Cylinder;
      plain(pad);
      if (i % 4 === 0) plain(flat(new Vector3(0.8, 0.6, 0.8), pad.CFrame.mul(new CFrame(0.4, 0, 0)), Color3.fromRGB(255, 180, 210), Enum.Material.SmoothPlastic));
    }
  // Reeds round the edge.
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * math.pi * 2 + 0.3;
    const r = pond.r + 1.5 + (i % 3);
    const x = pond.x + math.cos(a) * r;
    const z = pond.z + math.sin(a) * r;
    if (i % 5 === 0) continue;
    const ground = new Vector3(x, heightAt(plan, x, z), z);
    const clump = placeArt(m, 'reeds', new CFrame(ground.sub(new Vector3(0, 0.4, 0))).mul(CFrame.Angles(0, i * 2.1, 0)), {
      reed: season.snow ? Color3.fromRGB(170, 150, 110) : Color3.fromRGB(110, 140, 60),
      cattail: C.darkWood,
    });
    if (clump) {
      for (const p of clump.GetChildren()) if (p.IsA('BasePart')) sway(p, ground, 'Crop');
      continue;
    }
    for (let k = 0; k < 3; k++) {
      const h = 4 + ((i + k) % 3);
      const reed = flat(new Vector3(0.3, h, 0.3), new CFrame(x + k * 0.6 - 0.6, heightAt(plan, x, z) + h / 2 - 0.5, z + ((k * 7) % 3) * 0.3).mul(CFrame.Angles(0.08 * (k - 1), 0, 0.06 * (k - 1))), season.snow ? Color3.fromRGB(170, 150, 110) : Color3.fromRGB(110, 140, 60), Enum.Material.Grass);
      plain(reed);
      sway(reed, new Vector3(x, heightAt(plan, x, z), z), 'Crop');
      if (k === 1) plain(flat(new Vector3(0.6, 1.4, 0.6), reed.CFrame.mul(new CFrame(0, h / 2, 0)), C.darkWood, Enum.Material.SmoothPlastic));
    }
  }
  // Flat stones half sunk at the water's edge, so the bank isn't a clean cut into the water.
  const shoreRay = new RaycastParams();
  shoreRay.FilterType = Enum.RaycastFilterType.Include;
  shoreRay.FilterDescendantsInstances = [Workspace.Terrain];
  shoreRay.IgnoreWater = false;
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * math.pi * 2 + 0.05;
    // Walk out from the middle until the terrain (already written) is no longer water: the
    // waterline, which the voxels put a few studs inside the plan's radius.
    let r = pond.r * 0.3;
    for (; r < pond.r + 4; r += 1) {
      const hit = Workspace.Raycast(new Vector3(pond.x + math.cos(a) * r, level + 20, pond.z + math.sin(a) * r), new Vector3(0, -40, 0), shoreRay);
      if (hit && hit.Material !== Enum.Material.Water && hit.Material !== Enum.Material.Glacier) break;
    }
    r -= 0.5;
    const x = pond.x + math.cos(a) * r;
    const z = pond.z + math.sin(a) * r;
    const y = level - 0.5;
    placeArt(m, SHORE[i % SHORE.size()], CFrame.lookAt(new Vector3(x, y, z), new Vector3(pond.x, y, pond.z)), {
      rock: Color3.fromRGB(190, 182, 168),
      moss: season.snow ? SNOW : season.hedge.Lerp(Color3.fromRGB(120, 120, 100), 0.45),
    }, 1.5);
  }
  // The dock: planks from the bank out over the water on posts, and a rowboat tied to it.
  const a = (plan.seed % 628) / 100;
  const dir = new Vector3(math.cos(a), 0, math.sin(a));
  const shore = new Vector3(pond.x, 0, pond.z).add(dir.mul(pond.r + 6));
  const outward = CFrame.lookAt(shore, shore.sub(dir));
  const deck = level + 1.6;
  const length = 22;
  const start = new Vector3(shore.X, deck, shore.Z);
  const dockBefore = new Set(m.GetChildren());
  for (let i = 0; i < length / 2; i++) {
    const at = start.sub(dir.mul(i * 2 + 1));
    flat(new Vector3(7, 0.5, 1.8), CFrame.lookAt(at, at.sub(dir)), C.wood, Enum.Material.WoodPlanks);
  }
  // Piles just outside the planks' edges, standing a little proud of the deck, and a stringer
  // along each side under the planks so none of them hangs in the air.
  for (const side of [-1, 1]) {
    for (let i = 0; i <= 2; i++) {
      const at = start.sub(dir.mul(4 + i * 8)).add(outward.RightVector.mul(side * 3.9));
      flat(new Vector3(0.8, 8, 0.8), new CFrame(at.sub(new Vector3(0, 2.8, 0))), C.darkWood, Enum.Material.Wood);
    }
    const mid = start.sub(dir.mul(length / 2)).add(outward.RightVector.mul(side * 3.1)).sub(new Vector3(0, 0.55, 0));
    flat(new Vector3(0.6, 0.6, length), CFrame.lookAt(mid, mid.sub(dir)), C.darkWood, Enum.Material.Wood);
  }
  // The planked jetty with lashed piles and a ladder, once uploaded; the blocks stay as collision.
  const dockParts = m.GetChildren().filter((c): c is BasePart => !dockBefore.has(c) && c.IsA('BasePart'));
  if (placeArt(m, 'dock', CFrame.lookAt(start, start.sub(dir)).mul(new CFrame(0, 0.14, 0)), { moss: Color3.fromRGB(70, 90, 50) })) hideShell(dockParts);
  const boatAt = start.sub(dir.mul(length - 4)).add(outward.RightVector.mul(7)).sub(new Vector3(0, 1.4, 0));
  const boat = CFrame.lookAt(boatAt, boatAt.sub(dir)).mul(CFrame.Angles(0, 0.3, 0));
  const hull = Color3.fromRGB(70, 110, 150);
  const before = new Set(m.GetChildren());
  flat(new Vector3(4.4, 0.4, 10), boat, C.wood, Enum.Material.WoodPlanks);
  for (const side of [-1, 1]) flat(new Vector3(0.4, 1.6, 10), boat.mul(new CFrame(side * 2.2, 0.8, 0)), hull, Enum.Material.WoodPlanks);
  flat(new Vector3(4.4, 1.6, 0.4), boat.mul(new CFrame(0, 0.8, 5)), hull, Enum.Material.WoodPlanks);
  flat(new Vector3(4.8, 1.6, 2.6), boat.mul(new CFrame(0, 0.8, -6.2)).mul(CFrame.Angles(0, math.pi, 0)), hull, Enum.Material.WoodPlanks);
  flat(new Vector3(4.4, 0.4, 1.4), boat.mul(new CFrame(0, 1, 0)), C.wood, Enum.Material.WoodPlanks);
  plain(flat(new Vector3(0.3, 0.3, 7), boat.mul(new CFrame(1.6, 1.4, 1)).mul(CFrame.Angles(0, 0.2, 0.1)), C.darkWood, Enum.Material.Wood));
  // The ready-made clinker rowboat, once uploaded; the blocks stay as its unseen collision.
  const boatParts = m.GetChildren().filter((c): c is BasePart => !before.has(c) && c.IsA('BasePart'));
  if (placeArt(m, 'rowboat', boat.mul(new CFrame(0, -0.2, 0)), { paint: hull })) hideShell(boatParts);
}

function buildBridge(parent: Instance, plan: FarmPlan, p: Prop): void {
  const m = model(parent, 'Bridge');
  const bank = heightAt(plan, p.x + math.sin(p.yaw) * 12, p.z + math.cos(p.yaw) * 12);
  const bank2 = heightAt(plan, p.x - math.sin(p.yaw) * 12, p.z - math.cos(p.yaw) * 12);
  const deck = math.max(bank, bank2, (waterLevel(plan, p.x, p.z) ?? bank) + 1) + 0.6;
  const b = new Builder(m, new CFrame(p.x, deck, p.z).mul(CFrame.Angles(0, p.yaw, 0)), 1);
  b.part(new Vector3(8, 0.6, 22), new CFrame(0, 0, 0), C.wood, Enum.Material.WoodPlanks);
  // Two beams under the deck, and a stone abutment sunk into each bank, so it never floats.
  for (const x of [-2.8, 2.8]) b.part(new Vector3(0.8, 1, 22), new CFrame(x, -0.8, 0), C.darkWood, Enum.Material.Wood);
  for (const z of [-10.4, 10.4]) b.part(new Vector3(9, 5, 2), new CFrame(0, -2.8, z), Color3.fromRGB(120, 116, 108), Enum.Material.Cobblestone);
  for (const side of [-1, 1]) {
    b.part(new Vector3(0.5, 0.5, 22), new CFrame(side * 3.8, 2.6, 0), C.darkWood, Enum.Material.Wood);
    for (const z of [-10, -3.3, 3.3, 10]) b.part(new Vector3(0.6, 3, 0.6), new CFrame(side * 3.8, 1.2, z), C.darkWood, Enum.Material.Wood);
  }
  // The planked footbridge with stone abutments, once uploaded; the blocks stay as its collision.
  const shell = m.GetChildren().filter((c): c is BasePart => c.IsA('BasePart'));
  if (placeArt(m, 'bridge', new CFrame(p.x, deck, p.z).mul(CFrame.Angles(0, p.yaw, 0)))) hideShell(shell);
}

// ---------------------------------------------------------------- the edge

/**
 * Four walls nobody can see, just past the last trees on the hills round the farm: people walked
 * and flew on over the edge of the ground (launch audit). Shots, the camera and the crop-duster
 * pass straight through. Tall enough for any jetpack, and well under the practice yards.
 */
function buildEdge(parent: Instance, plan: FarmPlan): void {
  const m = model(parent, 'Edge');
  m.ModelStreamingMode = Enum.ModelStreamingMode.Persistent;
  const THICK = 24;
  const at = plan.half * EDGE_WALL + THICK / 2;
  const long = plan.half * EDGE_WALL * 2 + THICK * 2;
  for (const side of [0, 1, 2, 3]) {
    const p = new Instance('Part');
    p.Name = 'EdgeWall';
    p.Size = new Vector3(long, 1600, THICK);
    p.CFrame = CFrame.Angles(0, (side * math.pi) / 2, 0).mul(new CFrame(0, 700, at));
    p.Anchored = true;
    p.Transparency = 1;
    p.CanCollide = true;
    p.CanQuery = false;
    p.CanTouch = false;
    p.CastShadow = false;
    p.CustomPhysicalProperties = new PhysicalProperties(1, 0, 0);
    p.Parent = m;
  }
}

// ---------------------------------------------------------------- backdrop

function buildBackdrop(parent: Instance, plan: FarmPlan, season: Season): void {
  const m = model(parent, 'Backdrop');
  m.ModelStreamingMode = Enum.ModelStreamingMode.Persistent;
  const far = (size: Vector3, cf: CFrame, color: Color3, material: Enum.Material, shape?: Enum.PartType) => {
    const p = new Instance('Part');
    if (shape) p.Shape = shape;
    p.Size = size;
    p.CFrame = cf;
    p.Color = color;
    p.Material = material;
    p.Anchored = true;
    plain(p);
    p.Parent = m;
    return p;
  };
  const groundColor = season.snow ? SNOW : season === SEASONS.autumn ? Color3.fromRGB(140, 130, 66) : Color3.fromRGB(96, 140, 60);
  const groundMat = season.snow ? Enum.Material.Snow : Enum.Material.Grass;
  // A wide plain at the height of the hilltops, so there is land, not sky, beyond them.
  const level = 24 + 60;
  // A ring round the terrain, never over it: four strips, each split in two (parts top out at 2048).
  const e = terrainExtent(plan) - 24;
  const r = 2600;
  const strip = (x0: number, x1: number, z0: number, z1: number) =>
    far(new Vector3(x1 - x0, 4, z1 - z0), new CFrame((x0 + x1) / 2, level, (z0 + z1) / 2), groundColor, groundMat);
  for (const side of [-1, 1]) {
    for (const half of [-1, 1]) {
      const [a, b] = half < 0 ? [-r, 0] : [0, r];
      strip(a, b, side < 0 ? -r : e, side < 0 ? -e : r);
      strip(side < 0 ? -r : e, side < 0 ? -e : r, half < 0 ? -e : 0, half < 0 ? 0 : e);
    }
  }
  for (const d of plan.backdrop) {
    if (d.kind === 'hill') {
      const hillTint = { hill: groundColor.Lerp(Color3.fromRGB(80, 110, 70), 0.3), farleaves: season.snow ? Color3.fromRGB(90, 96, 90) : season.hedge };
      const big = new CFrame(d.x, level, d.z).mul(CFrame.Angles(0, d.yaw, 0));
      const small = new CFrame(d.x + FAR_HILL.dx, level, d.z + FAR_HILL.dz).mul(CFrame.Angles(0, d.yaw + 1.3, 0));
      if (artFit(m, 'farhill', big, new Vector3(FAR_HILL.big * 2, 160, FAR_HILL.big * 2).mul(d.scale), hillTint).size() > 0) {
        artFit(m, 'farhill', small, new Vector3(260, 120, FAR_HILL.small * 2).mul(d.scale), { ...hillTint, hill: groundColor });
        continue;
      }
      far(new Vector3(FAR_HILL.big * 2, 160, FAR_HILL.big * 2).mul(d.scale), new CFrame(d.x, level, d.z).mul(CFrame.Angles(0, d.yaw, 0)), groundColor.Lerp(Color3.fromRGB(80, 110, 70), 0.3), groundMat, Enum.PartType.Ball);
      far(new Vector3(260, 120, FAR_HILL.small * 2).mul(d.scale), new CFrame(d.x + FAR_HILL.dx, level, d.z + FAR_HILL.dz).mul(CFrame.Angles(0, d.yaw, 0)), groundColor, groundMat, Enum.PartType.Ball);
    } else if (d.kind === 'farm') {
      const o = new CFrame(d.x, level + 2, d.z).mul(CFrame.Angles(0, d.yaw, 0));
      const farm = placeArt(m, 'farfarm', o);
      if (farm) farm.ModelStreamingMode = Enum.ModelStreamingMode.Persistent;
      else far(new Vector3(40, 26, 56), o.mul(new CFrame(0, 13, 0)), C.barnRed, Enum.Material.WoodPlanks);
      if (!farm) far(new Vector3(42, 10, 58), o.mul(new CFrame(0, 30, 0)), C.roof, Enum.Material.Slate);
      if (!farm) far(new Vector3(48, 18, 18), o.mul(new CFrame(50, 24, 10)).mul(UP), C.metal, Enum.Material.Metal, Enum.PartType.Cylinder);
      for (let i = 0; i < 4; i++)
        far(new Vector3(70, 0.5, 50), o.mul(new CFrame(-80 + (i % 2) * 80, 0.3, 70 + math.floor(i / 2) * 60)), i % 2 === 0 ? SEASONS.summer.wheat : Color3.fromRGB(92, 66, 46), Enum.Material.Fabric);
    } else {
      // The town: houses, a church with a steeple and a water tower, as silhouettes.
      const o = new CFrame(d.x, level + 2, d.z).mul(CFrame.Angles(0, d.yaw, 0));
      const town = placeArt(m, 'fartown', o);
      if (town) {
        town.ModelStreamingMode = Enum.ModelStreamingMode.Persistent;
        continue;
      }
      for (let i = 0; i < 14; i++) {
        const w = 18 + (i % 3) * 6;
        const h = 14 + (i % 4) * 5;
        const at = o.mul(new CFrame(-140 + i * 22, h / 2, (i % 3) * 26));
        far(new Vector3(w, h, w), at, Color3.fromRGB(200 - (i % 3) * 20, 190 - (i % 4) * 15, 180), Enum.Material.SmoothPlastic);
        far(new Vector3(w + 2, 8, w + 2), at.mul(new CFrame(0, h / 2 + 4, 0)), Color3.fromRGB(120, 60, 50), Enum.Material.Slate);
      }
      far(new Vector3(24, 40, 40), o.mul(new CFrame(30, 20, -40)), Color3.fromRGB(230, 226, 214), Enum.Material.SmoothPlastic);
      far(new Vector3(12, 60, 12), o.mul(new CFrame(30, 60, -58)), Color3.fromRGB(230, 226, 214), Enum.Material.SmoothPlastic);
      far(new Vector3(8, 30, 8), o.mul(new CFrame(30, 105, -58)).mul(CFrame.Angles(0, math.pi / 4, 0)), Color3.fromRGB(90, 90, 100), Enum.Material.Slate);
      far(new Vector3(30, 22, 30), o.mul(new CFrame(-90, 70, -30)), Color3.fromRGB(170, 180, 190), Enum.Material.Metal, Enum.PartType.Ball);
      for (const [lx, lz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]])
        far(new Vector3(1.5, 60, 1.5), o.mul(new CFrame(-90 + lx * 10, 30, -30 + lz * 10)), Color3.fromRGB(120, 120, 130), Enum.Material.Metal);
    }
  }
}

// ---------------------------------------------------------------- everything

/** Build all the scenery into `folder` (Workspace.Farm). */
export function buildScenery(plan: FarmPlan, folder: Folder): void {
  const season = SEASONS[plan.biome];
  const fields = new Instance('Folder');
  fields.Name = 'Fields';
  fields.Parent = folder;
  plan.fields.forEach((f, i) => {
    breathe();
    buildField(fields, plan, f, season, i);
  });

  const nature = new Instance('Folder');
  nature.Name = 'Nature';
  nature.Parent = folder;
  for (const b of plan.borders) {
    breathe();
    buildBorder(nature, plan, b.x1, b.z1, b.x2, b.z2, b.kind === 'hedge', season);
  }
  const rocks = model(nature, 'Rocks');
  for (const r of plan.rocks) {
    breathe();
    buildRock(rocks, plan, r.x, r.z, r.size, r.yaw, season);
  }
  const flowers = model(nature, 'Flowers');
  plan.flowers.forEach((f, i) => {
    breathe();
    buildFlowers(flowers, plan, f.x, f.z, i, season);
  });
  buildPond(nature, plan, season);
  for (const b of plan.bridges) buildBridge(nature, plan, b);

  // The tree line on the hills.
  const rim = new Instance('Folder');
  rim.Name = 'TreeLine';
  rim.Parent = folder;
  plan.rimTrees.forEach((t, i) => {
    breathe();
    const m = model(rim, 'tree');
    tree(new Builder(m, new CFrame(t.x, heightAt(plan, t.x, t.z) - 1, t.z).mul(CFrame.Angles(0, t.yaw, 0)), t.scale), RIM, i, season);
  });

  breathe();
  buildBackdrop(folder, plan, season);
  buildEdge(folder, plan);
  breathe();
  if (plan.biome !== 'winter') buildPuddles(nature, plan);
  buildPathStones(nature, plan);
  buildFlagstones(nature, plan);
  shadeLess(folder);
}

/**
 * Shadows only where they show (object overhaul 12). Each shadow caster is drawn again into the
 * sun's shadow map: flower clumps, ground scatter (pebbles, leaves, lily pads, shore stones) and
 * the far backdrop cast shadows nobody can see, so they don't cast them. Trees, rocks, hedges,
 * walls and crops still do.
 */
function shadeLess(folder: Instance): void {
  for (const d of folder.GetDescendants()) {
    if (!d.IsA('BasePart') || !d.CastShadow) continue;
    const s = d.Size;
    if (s.Y < 1 || d.FindFirstAncestor('Flowers') || d.FindFirstAncestor('Backdrop') || d.FindFirstAncestor('PathStones')) d.CastShadow = false;
  }
}

/** Flagstone tints: grey, a warm sandstone and a cool blue-grey, so neighbouring stones differ. */
const FLAG_TINTS = {
  rock: Color3.fromRGB(255, 252, 246),
  stonea: Color3.fromRGB(255, 232, 196),
  stoneb: Color3.fromRGB(226, 234, 242),
};

/**
 * Laid stone down the middle of every dirt track, so the farm's paths look built on purpose: clusters
 * of fitted flagstones (art/props/paths.py, flags1..6) one after another along the track, each turned,
 * sized up to big slabs and nudged a little, tilted to the slope, with the dirt showing at the joints and the edges.
 * Pure looks: nothing collides with or aims at them, and the walking surface is still the terrain.
 */
function buildFlagstones(parent: Instance, plan: FarmPlan): void {
  const m = model(parent, 'Flagstones');
  const rng = new Rng(plan.seed + 53);
  const STEP = 5.4;
  const wet = (x: number, z: number) =>
    waterLevel(plan, x, z) !== undefined || waterLevel(plan, x + 5, z) !== undefined || waterLevel(plan, x - 5, z) !== undefined ||
    waterLevel(plan, x, z + 5) !== undefined || waterLevel(plan, x, z - 5) !== undefined;
  let made = 0;
  for (const path of plan.paths) {
    let carry = rng.range(0, STEP);
    for (let i = 1; i < path.size(); i++) {
      const a = path[i - 1];
      const b = path[i];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const len = math.sqrt(dx * dx + dz * dz);
      if (len < 1e-3) continue;
      const ux = dx / len;
      const uz = dz / len;
      let d = carry;
      for (; d < len; d += STEP) {
        if (made >= 600) return;
        const side = rng.range(-0.5, 0.5);
        const x = a.x + ux * d - uz * side;
        const z = a.z + uz * d + ux * side;
        if (wet(x, z)) continue;
        let clear = true;
        if (propGap(plan.props, x, z, 3.5) < 3.5) clear = false;
        for (const q of plan.bridges) if ((q.x - x) ** 2 + (q.z - z) ** 2 < 10 * 10) clear = false;
        for (const q of plan.flagBases) if ((q.x - x) ** 2 + (q.z - z) ** 2 < 9 * 9) clear = false;
        if (!clear) continue;
        // Tilt to the ground: the slope across two studs either way.
        const h = heightAt(plan, x, z);
        const sx = (heightAt(plan, x + 2, z) - heightAt(plan, x - 2, z)) / 4;
        const sz = (heightAt(plan, x, z + 2) - heightAt(plan, x, z - 2)) / 4;
        const up = new Vector3(-sx, 1, -sz).Unit;
        const flat = new CFrame(x, h, z).mul(CFrame.Angles(0, rng.range(0, math.pi * 2), 0));
        const axis = new Vector3(0, 1, 0).Cross(up);
        const tilt = axis.Magnitude > 1e-4 ? CFrame.fromAxisAngle(axis.Unit, math.acos(math.clamp(up.Y, -1, 1))) : new CFrame();
        const cf = new CFrame(flat.Position).mul(tilt).mul(flat.Rotation);
        const art = placeArt(m, `flags${rng.int(1, 6)}`, cf, FLAG_TINTS, rng.range(1.25, 1.42));
        if (!art) return; // not in the library yet
        for (const p of art.GetDescendants())
          if (p.IsA('BasePart')) {
            p.CanCollide = false;
            p.CanQuery = false;
            p.CanTouch = false;
            p.CastShadow = false;
          }
        made++;
      }
      carry = d - len;
    }
  }
}

/** A few pebble scatters along the edges of the dirt tracks, so their borders aren't a clean line. */
function buildPathStones(parent: Instance, plan: FarmPlan): void {
  const m = model(parent, 'PathStones');
  const rng = new Rng(plan.seed + 47);
  let made = 0;
  for (const path of plan.paths)
    path.forEach((s, i) => {
      if (made >= 60 || i % 5 !== 2) return;
      const side = rng.int(0, 1) === 0 ? -1 : 1;
      const x = s.x + side * rng.range(2.5, 3.5);
      const z = s.z + rng.range(-2, 2);
      if (waterLevel(plan, x, z) !== undefined) return;
      if (propGap(plan.props, x, z, 3) < 3) return;
      if (placeArt(m, PEBBLES[rng.int(0, PEBBLES.size() - 1)], new CFrame(x, heightAt(plan, x, z) - 0.05, z).mul(CFrame.Angles(0, rng.range(0, 6.28), 0)), { rock: Color3.fromRGB(196, 186, 170) }, rng.range(0.6, 1))) made++;
    });
}

/**
 * Puddles in flat spots on the tracks (plan 7.10): built every round but invisible; clients fade them in as
 * the rain sets in (client/sky.ts), so a storm that rolls in mid-round leaves them too.
 */
function buildPuddles(parent: Instance, plan: FarmPlan): void {
  const m = model(parent, 'Puddles');
  const rng = new Rng(plan.seed + 31);
  let made = 0;
  // On the dirt tracks, where grass won't hide them.
  const spots = plan.paths.reduce<{ x: number; z: number }[]>((all, path) => [...all, ...path], []);
  if (spots.size() === 0) return;
  for (let i = 0; i < 400 && made < 40; i++) {
    const s = spots[rng.int(0, spots.size() - 1)];
    const x = s.x + rng.range(-2.5, 2.5);
    const z = s.z + rng.range(-2.5, 2.5);
    if (waterLevel(plan, x, z) !== undefined) continue;
    // Clear of buildings, cover and the egg pads.
    let clear = true;
    if (propGap(plan.props, x, z, 9) < 9) clear = false;
    if (!clear) continue;
    // Only on nearly level ground (from the plan: the terrain may still be filling in).
    const h = heightAt(plan, x, z);
    let flat = true;
    for (const [dx, dz] of [[4, 0], [-4, 0], [0, 4], [0, -4]])
      if (math.abs(heightAt(plan, x + dx, z + dz) - h) > 0.35) flat = false;
    if (!flat) continue;
    const p = new Instance('Part');
    p.Name = 'Puddle';
    p.Shape = Enum.PartType.Cylinder;
    p.Anchored = true;
    p.CanCollide = false;
    p.CanQuery = false;
    p.CanTouch = false;
    p.CastShadow = false;
    p.Material = Enum.Material.SmoothPlastic;
    p.Color = Color3.fromRGB(62, 70, 80);
    p.Reflectance = 0.35;
    p.Transparency = 1;
    p.Size = new Vector3(0.12, rng.range(5, 12), rng.range(4, 9));
    p.CFrame = new CFrame(new Vector3(x, h + 0.1, z)).mul(CFrame.Angles(0, rng.range(0, math.pi), 0)).mul(UP);
    CollectionService.AddTag(p, 'Puddle');
    p.Parent = m;
    made++;
  }
}

export function seasonOf(plan: FarmPlan): Season {
  return SEASONS[plan.biome];
}

/** Remove Studio's default baseplate if the place still has one; the farm has its own ground. */
export function clearBaseplate(): void {
  Workspace.FindFirstChild('Baseplate')?.Destroy();
}
