import { CollectionService } from '@rbxts/services';
import { HOME_BARN } from 'shared/mapgen';
import { TEAM_COLORS } from 'shared/net';
import { Builder, C, UP } from './builder';
import { hideShell, placeArt } from './dress';

/**
 * The inside of a team's home barn in the egg mode: the first thing a team sees when a round
 * starts, so it is dressed with care. Plank floor in mixed boards, panelled walls with battens,
 * proper square bales (twine bands, cut ends, loose straw) stacked between the posts, iron
 * lanterns, a wagon-wheel chandelier over a two-tier oak stage with a velvet skirt and brass
 * bands, and the egg's gold pedestal with a straw nest. Team banners on the side walls, a woven
 * runner from the doors, barrels by the doors. Same frame as homeBarn (props.ts): origin at the
 * egg on the floor, doors at the front (-Z).
 *
 * Map objects plan, phase 1: ready-made models (art/props/barninterior.py) now show the bales,
 * barrels, stage, lanterns, chandelier, banners, tack walls and feed bin. The plain parts below
 * stay as their invisible collisions (or go, where nothing collides with them), and are what
 * shows if the models aren't in the library yet.
 */

const HAY = Color3.fromRGB(224, 188, 102);
const HAY_DARK = Color3.fromRGB(176, 138, 66);
const TWINE = Color3.fromRGB(96, 66, 38);
const OAK = Color3.fromRGB(128, 88, 54);
const OAK_DARK = Color3.fromRGB(74, 50, 32);
const BRASS = Color3.fromRGB(206, 164, 72);
const IRON = Color3.fromRGB(44, 40, 38);
const CREAM = Color3.fromRGB(244, 234, 210);
const GLOW = Color3.fromRGB(255, 214, 160);
const FLOOR = 0.4; // top of the floor boards

/** A steady pseudo-random number in [0, 1) for a seed, so every barn looks the same each time. */
function jitter(seed: number): number {
  const v = math.sin(seed * 12.9898 + 4.1414) * 43758.5453;
  return v - math.floor(v);
}

/** Decoration nothing collides with, aims at or casts a shadow from. */
function soft(p: BasePart, shadow = false): BasePart {
  p.CanCollide = false;
  p.CanQuery = false;
  p.CanTouch = false;
  p.CastShadow = shadow;
  return p;
}

/** A light inside a part. */
function glow(p: BasePart, range: number, brightness: number): void {
  const light = new Instance('PointLight');
  light.Color = GLOW;
  light.Range = range;
  light.Brightness = brightness;
  light.Shadows = false;
  light.Parent = p;
  p.SetAttribute('Indoor', true);
}

/**
 * A square bale lying at `at` (its long side along X, sitting on at's Y): a straw body, two
 * twine bands, darker cut ends and a few loose straws.
 */
function bale(b: Builder, at: CFrame, seed: number): void {
  const L = 4.6;
  const H = 2.5;
  const D = 2.9;
  const centre = at.mul(new CFrame(0, H / 2, 0));
  const body = b.part(new Vector3(L, H, D), centre, HAY.Lerp(HAY_DARK, 0.1 + jitter(seed) * 0.4), Enum.Material.Fabric);
  CollectionService.AddTag(body, 'Hay');
  // The ready-made bale (turned end for end on odd seeds so the stack doesn't repeat).
  if (placeArt(b.model, 'bale', b.origin.mul(centre).mul(CFrame.Angles(0, seed % 2 === 0 ? 0 : math.pi, 0)))) {
    hideShell([body]);
    return;
  }
  // The cut ends: rougher and a shade darker.
  for (const side of [-1, 1])
    soft(b.part(new Vector3(0.14, H - 0.2, D - 0.2), centre.mul(new CFrame((side * L) / 2, 0, 0)), HAY_DARK.Lerp(HAY, jitter(seed + side) * 0.4), Enum.Material.Grass));
  // Two twine bands round it.
  for (const x of [-L * 0.27, L * 0.27])
    soft(b.part(new Vector3(0.14, H + 0.04, D + 0.04), centre.mul(new CFrame(x, 0, 0)), TWINE, Enum.Material.Fabric));
  // Loose straws poking out along the top edges.
  for (let i = 0; i < 3; i++) {
    const s = seed * 7 + i;
    const x = (jitter(s) - 0.5) * L * 0.8;
    const z = (jitter(s + 1) > 0.5 ? 1 : -1) * (D / 2);
    soft(b.part(new Vector3(0.06, 0.06, 0.9), centre.mul(new CFrame(x, H / 2 - 0.05, z)).mul(CFrame.Angles(jitter(s + 2) * 0.8, jitter(s + 3) * 3, 0)), HAY_DARK, Enum.Material.Fabric));
  }
}

/** A tidy stack of bales between two wall posts: a row of `n` along Z, and fewer on top. */
function baleStack(b: Builder, x: number, z0: number, n: number, rows: number, seed: number): void {
  const along = CFrame.Angles(0, math.pi / 2, 0);
  for (let row = 0; row < rows; row++) {
    const count = n - row;
    for (let i = 0; i < count; i++) {
      const z = z0 + (i - (count - 1) / 2) * 4.75;
      // Each a touch out of line, as bales are.
      const twist = (jitter(seed + row * 10 + i) - 0.5) * 0.08;
      bale(b, new CFrame(x, FLOOR + row * 2.5, z).mul(along).mul(CFrame.Angles(0, twist, 0)), seed + row * 10 + i);
    }
  }
}

/**
 * A lantern: iron cap and base, warm glass, hanging from a chain at `top`. `framed` is set where
 * a ready-made model already draws the lantern's ironwork (the stage's posts): only the glass
 * and the flame are made here.
 */
function lantern(b: Builder, x: number, top: number, z: number, drop: number, framed = false): void {
  const y = top - drop;
  if (framed || placeArt(b.model, 'hanglantern', b.origin.mul(new CFrame(x, y, z)))) {
    lanternGlow(b, x, y, z);
    return;
  }
  soft(b.part(new Vector3(0.15, drop - 1.2, 0.15), new CFrame(x, top - (drop - 1.2) / 2, z), IRON, Enum.Material.Metal));
  soft(b.part(new Vector3(1.2, 0.25, 1.2), new CFrame(x, y + 0.95, z), IRON, Enum.Material.Metal));
  soft(b.part(new Vector3(0.5, 0.35, 0.5), new CFrame(x, y + 1.2, z), IRON, Enum.Material.Metal));
  // Smoked amber glass with a small flame inside.
  const glass = soft(b.part(new Vector3(0.95, 1.5, 0.95), new CFrame(x, y, z), Color3.fromRGB(196, 140, 70), Enum.Material.Glass));
  glass.Transparency = 0.45;
  for (const dx of [-0.5, 0.5]) for (const dz of [-0.5, 0.5]) soft(b.part(new Vector3(0.1, 1.6, 0.1), new CFrame(x + dx, y, z + dz), IRON, Enum.Material.Metal));
  soft(b.part(new Vector3(1.2, 0.25, 1.2), new CFrame(x, y - 0.85, z), IRON, Enum.Material.Metal));
  const flame = soft(b.part(new Vector3(0.22, 0.45, 0.22), new CFrame(x, y - 0.25, z), GLOW, Enum.Material.Neon));
  // Softer than they were: a dozen of these overlap inside a barn, and together with the egg's
  // lights they blew the animals out to glowing white (John, Dec 15 2026).
  glow(flame, 22, 0.3);
}

/** A lantern's smoked glass and flame, inside a ready-made cage. */
function lanternGlow(b: Builder, x: number, y: number, z: number): void {
  const glass = soft(b.part(new Vector3(1.05, 1.5, 1.05), new CFrame(x, y, z), Color3.fromRGB(196, 140, 70), Enum.Material.Glass));
  glass.Transparency = 0.55;
  const flame = soft(b.part(new Vector3(0.22, 0.45, 0.22), new CFrame(x, y - 0.25, z), GLOW, Enum.Material.Neon));
  glow(flame, 22, 0.3);
}

/** A ring of short blocks: a hoop that is only an edge, not a disc. */
function hoop(b: Builder, y: number, r: number, n: number, size: Vector3, color: Color3, material: Enum.Material): void {
  for (let i = 0; i < n; i++) {
    const a = (i / n) * math.pi * 2;
    soft(b.part(size, new CFrame(math.cos(a) * r, y, math.sin(a) * r).mul(CFrame.Angles(0, -a, 0)), color, material));
  }
}

/** A barrel: oak staves, iron hoops and a darker lid. */
function barrel(b: Builder, x: number, z: number): void {
  const h = 3.4;
  const body = b.part(new Vector3(h, 2.6, 2.6), new CFrame(x, FLOOR + h / 2, z).mul(UP), OAK, Enum.Material.WoodPlanks, 'Cylinder');
  // The farm's barrel model (made 4 long, r 1.5, along X like this part), stood up the same way.
  if (placeArt(b.model, 'barrel', body.CFrame.mul(CFrame.Angles(jitter(x + z) * 6.28, 0, 0)), undefined, 0.86)) {
    hideShell([body]);
    return;
  }
  // Hoops: slightly wider discs set inside, so only their edge shows round the side.
  for (const y of [0.5, h / 2, h - 0.5])
    soft(b.part(new Vector3(0.28, 2.7, 2.7), new CFrame(x, FLOOR + y, z).mul(UP), IRON, Enum.Material.Metal, 'Cylinder'));
  soft(b.part(new Vector3(0.1, 2.3, 2.3), new CFrame(x, FLOOR + h + 0.02, z).mul(UP), OAK_DARK, Enum.Material.Wood, 'Cylinder'));
}

/** A tall team banner hung from a brass rod on a side wall. */
function banner(b: Builder, side: number, z: number, col: Color3): void {
  const x = side * (HOME_BARN.halfWidth - 0.45);
  const top = 23;
  const w = 5.4;
  const h = 11;
  // The ready-made banner hangs in folds with a crest and fringe, its face into the barn.
  if (placeArt(b.model, 'barnbanner', b.origin.mul(new CFrame(x, top, z)).mul(CFrame.Angles(0, (side * math.pi) / 2, 0)), { teamcloth: col })) return;
  soft(b.part(new Vector3(w + 1.4, 0.35, 0.35), new CFrame(x, top, z).mul(CFrame.Angles(0, math.pi / 2, 0)), BRASS, Enum.Material.Metal));
  for (const e of [-1, 1]) soft(b.part(new Vector3(0.6, 0.6, 0.6), new CFrame(x, top, z + e * (w / 2 + 0.7)), BRASS, Enum.Material.Metal, 'Ball'));
  const turn = CFrame.Angles(0, math.pi / 2, 0);
  soft(b.part(new Vector3(w, h, 0.18), new CFrame(x, top - h / 2 - 0.2, z).mul(turn), col, Enum.Material.Fabric));
  // A cream border inset, a crest, and a gold fringe along the bottom.
  const face = x - side * 0.11;
  for (const e of [-1, 1]) soft(b.part(new Vector3(0.35, h - 1.2, 0.05), new CFrame(face, top - h / 2 - 0.2, z + e * (w / 2 - 0.6)).mul(turn), CREAM, Enum.Material.Fabric));
  soft(b.part(new Vector3(w - 1.2, 0.35, 0.05), new CFrame(face, top - 1.2, z).mul(turn), CREAM, Enum.Material.Fabric));
  soft(b.part(new Vector3(0.06, 3.4, 3.4), new CFrame(face, top - h / 2 + 0.6, z), CREAM, Enum.Material.Fabric, 'Cylinder'));
  soft(b.part(new Vector3(0.08, 2.4, 2.4), new CFrame(face - side * 0.02, top - h / 2 + 0.6, z), BRASS, Enum.Material.Metal, 'Cylinder'));
  soft(b.part(new Vector3(0.1, 1.3, 1.3), new CFrame(face - side * 0.04, top - h / 2 + 0.6, z), col, Enum.Material.Fabric, 'Cylinder'));
  soft(b.part(new Vector3(w, 0.55, 0.22), new CFrame(x, top - h - 0.45, z).mul(turn), BRASS, Enum.Material.Fabric));
}

/** The egg stage: two oak tiers, a velvet skirt between brass bands, lanterns and the pedestal. */
function stage(b: Builder, col: Color3): void {
  const top = FLOOR + HOME_BARN.stage - 0.2; // the stage's walking surface (3.2 over the origin)
  const mid = FLOOR + 1.2; // the lower tier's top
  const first = b.model.GetChildren().size();
  // The ready-made stage (tiers, skirt, inlay, steps, pedestal, nest, lantern posts) goes on
  // after these parts; then the parts are hidden, apart from the egg's lit dish.
  const art = placeArt(b.model, 'eggstage', b.origin, { teamcloth: col });
  if (art) {
    // The steps at the front, so you can walk up instead of hopping.
    for (const [w, y0, y1, z] of [
      [7, FLOOR, FLOOR + 0.6, -11.62],
      [5.2, mid, mid + 0.8, -9.62],
    ] as const) {
      const step = b.part(new Vector3(w, y1 - y0, 1.5), new CFrame(0, (y0 + y1) / 2, z), OAK, Enum.Material.WoodPlanks);
      step.Transparency = 1;
      step.CastShadow = false;
    }
  }
  // Lower tier: dark oak, a brass band round its edge.
  b.part(new Vector3(mid - FLOOR, 22, 22), new CFrame(0, (mid + FLOOR) / 2, 0).mul(UP), OAK_DARK, Enum.Material.WoodPlanks, 'Cylinder');
  soft(b.part(new Vector3(0.3, 22.3, 22.3), new CFrame(0, mid - 0.2, 0).mul(UP), BRASS, Enum.Material.Metal, 'Cylinder'));
  // Upper tier: warm oak boards, the team's velvet round its side, brass above and below.
  b.part(new Vector3(top - mid, 17.6, 17.6), new CFrame(0, (top + mid) / 2, 0).mul(UP), OAK, Enum.Material.WoodPlanks, 'Cylinder');
  soft(b.part(new Vector3(top - mid - 0.5, 17.9, 17.9), new CFrame(0, (top + mid) / 2 - 0.05, 0).mul(UP), col, Enum.Material.Fabric, 'Cylinder'));
  soft(b.part(new Vector3(0.22, 18, 18), new CFrame(0, top - 0.16, 0).mul(UP), BRASS, Enum.Material.Metal, 'Cylinder'));
  soft(b.part(new Vector3(0.22, 18, 18), new CFrame(0, mid + 0.14, 0).mul(UP), BRASS, Enum.Material.Metal, 'Cylinder'));
  // Gold tassels hanging from the upper band.
  for (let i = 0; i < 20; i++) {
    const a = (i / 20) * math.pi * 2;
    soft(b.part(new Vector3(0.38, 0.38, 0.38), new CFrame(math.cos(a) * 9.05, top - 0.75, math.sin(a) * 9.05), BRASS, Enum.Material.Metal, 'Ball'));
  }
  // Brass inlay on the boards: a ring, and the team's colour inside it.
  hoop(b, top + 0.03, 6, 36, new Vector3(0.06, 0.06, 1.1), BRASS, Enum.Material.Metal);
  soft(b.part(new Vector3(0.04, 9.6, 9.6), new CFrame(0, top + 0.02, 0).mul(UP), col.Lerp(OAK_DARK, 0.35), Enum.Material.Fabric, 'Cylinder'));

  // The pedestal: a stepped brass base, a turned oak column and a gold dish, with a straw nest
  // round the egg floating over it.
  soft(b.part(new Vector3(0.3, 4.2, 4.2), new CFrame(0, top + 0.15, 0).mul(UP), BRASS, Enum.Material.Metal, 'Cylinder'), true);
  soft(b.part(new Vector3(0.25, 3.2, 3.2), new CFrame(0, top + 0.42, 0).mul(UP), BRASS, Enum.Material.Metal, 'Cylinder'), true);
  soft(b.part(new Vector3(0.5, 1.5, 1.5), new CFrame(0, top + 0.8, 0).mul(UP), OAK_DARK, Enum.Material.Wood, 'Cylinder'), true);
  const dish = soft(b.part(new Vector3(0.28, 3.6, 3.6), new CFrame(0, top + 1.18, 0).mul(UP), C.gold, Enum.Material.Metal, 'Cylinder'), true);
  dish.Reflectance = 0.2;
  CollectionService.AddTag(dish, 'EggBase');
  glow(dish, 10, 0.3);
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * math.pi * 2;
    soft(
      b.part(
        new Vector3(1.2, 0.42, 0.42),
        new CFrame(math.cos(a) * 1.55, top + 1.42 + (jitter(i) - 0.5) * 0.12, math.sin(a) * 1.55)
          .mul(CFrame.Angles(0, -a + math.pi / 2, (jitter(i + 20) - 0.5) * 0.5)),
        HAY.Lerp(HAY_DARK, jitter(i + 40) * 0.6),
        Enum.Material.Grass,
        'Cylinder',
      ),
    );
  }
  // Four lanterns on iron posts round the lower tier.
  for (let i = 0; i < 4; i++) {
    const a = math.pi / 4 + (i * math.pi) / 2;
    const x = math.cos(a) * 10.1;
    const z = math.sin(a) * 10.1;
    if (art) {
      lantern(b, x, mid + 6.4, z, 1.5, true);
      continue;
    }
    soft(b.part(new Vector3(0.35, 4.6, 0.35), new CFrame(x, mid + 2.3, z), IRON, Enum.Material.Metal), true);
    soft(b.part(new Vector3(0.8, 0.3, 0.8), new CFrame(x, mid + 0.15, z), IRON, Enum.Material.Metal));
    lantern(b, x, mid + 6.4, z, 1.5);
  }
  if (!art) return;
  const kit: BasePart[] = [];
  b.model.GetChildren().forEach((c, i) => {
    if (i < first || c === art || !c.IsA('BasePart') || c.Transparency === 1) return;
    if (c.Material === Enum.Material.Glass || c.Material === Enum.Material.Neon) return; // the lanterns' glow
    if (CollectionService.HasTag(c, 'EggBase')) {
      // The dish keeps its tag and light (the egg's spot); the model draws it.
      c.Transparency = 1;
      c.CastShadow = false;
      return;
    }
    kit.push(c);
  });
  hideShell(kit);
}

/** A wagon-wheel chandelier hung from the ridge beam over the stage, with candles. */
function chandelier(b: Builder): void {
  const y = 17;
  const ridge = HOME_BARN.wall - 1.6;
  if (placeArt(b.model, 'chandelier', b.origin.mul(new CFrame(0, y, 0)))) {
    // The model's candles stand where these flames burn; a hidden hub carries the light.
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * math.pi * 2;
      const flame = soft(b.part(new Vector3(0.2, 0.36, 0.2), new CFrame(math.cos(a) * 4, y + 1.45, math.sin(a) * 4), GLOW, Enum.Material.Neon));
      flame.Transparency = 0.1;
    }
    const hub = soft(b.part(new Vector3(1, 1, 1), new CFrame(0, y, 0), IRON, Enum.Material.Metal));
    hub.Transparency = 1;
    glow(hub, 32, 0.5);
    return;
  }
  soft(b.part(new Vector3(0.22, ridge - y - 0.6, 0.22), new CFrame(0, (ridge + y) / 2 + 0.3, 0), IRON, Enum.Material.Metal));
  for (const a of [0, math.pi / 2, math.pi, (3 * math.pi) / 2])
    soft(b.part(new Vector3(0.1, 4.6, 0.1), new CFrame(math.cos(a) * 1.8, y + 2.3, math.sin(a) * 1.8).mul(CFrame.Angles(math.sin(a) * 0.62, 0, -math.cos(a) * 0.62)), IRON, Enum.Material.Metal));
  hoop(b, y, 4, 24, new Vector3(0.45, 0.45, 1.1), OAK_DARK, Enum.Material.Wood);
  hoop(b, y, 4.05, 24, new Vector3(0.5, 0.12, 1.12), IRON, Enum.Material.Metal);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * math.pi * 2;
    soft(b.part(new Vector3(0.3, 0.3, 3.8), new CFrame(math.cos(a) * 2, y, math.sin(a) * 2).mul(CFrame.Angles(0, -a + math.pi / 2, 0)), OAK_DARK, Enum.Material.Wood));
    // A candle on the rim with a flame.
    const cx = math.cos(a) * 4;
    const cz = math.sin(a) * 4;
    soft(b.part(new Vector3(0.5, 0.15, 0.5), new CFrame(cx, y + 0.3, cz), IRON, Enum.Material.Metal));
    soft(b.part(new Vector3(0.9, 0.36, 0.36), new CFrame(cx, y + 0.83, cz).mul(UP), CREAM, Enum.Material.SmoothPlastic, 'Cylinder'));
    const flame = soft(b.part(new Vector3(0.2, 0.36, 0.2), new CFrame(cx, y + 1.45, cz), GLOW, Enum.Material.Neon));
    flame.Transparency = 0.1;
  }
  const hub = soft(b.part(new Vector3(0.8, 1.2, 1.2), new CFrame(0, y, 0).mul(UP), IRON, Enum.Material.Metal, 'Cylinder'));
  glow(hub, 32, 0.5);
}

export function barnInterior(b: Builder, team: number): void {
  const { halfWidth: hw, front, back, wall: h, door } = HOME_BARN;
  const col = team >= 0 ? TEAM_COLORS[team] : C.barnRed;
  const d = back - front;
  const mid = (front + back) / 2;
  const wallRed = C.barnRed.Lerp(OAK_DARK, 0.25);

  // Floor: boards in mixed tones, laid door to back.
  const boards = 15;
  const bw = (hw * 2) / boards;
  for (let i = 0; i < boards; i++)
    soft(b.part(new Vector3(bw - 0.04, 0.06, d), new CFrame(-hw + bw * (i + 0.5), FLOOR + 0.02, mid), OAK.Lerp(OAK_DARK, jitter(i + 100) * 0.45), Enum.Material.WoodPlanks));

  // Walls: dark oak panelling to shoulder height with a rail, battens on the red boards above
  // (laid against the boards, not standing off them).
  const panel = 6;
  for (const side of [-1, 1]) {
    const x = side * (hw - 0.15);
    soft(b.part(new Vector3(0.3, panel, d), new CFrame(x, FLOOR + panel / 2, mid), OAK_DARK, Enum.Material.WoodPlanks));
    soft(b.part(new Vector3(0.6, 0.45, d), new CFrame(x - side * 0.15, FLOOR + panel + 0.2, mid), OAK, Enum.Material.Wood));
    for (let z = front + 2; z < back - 1; z += 3.5)
      soft(b.part(new Vector3(0.3, h - panel - 2, 0.35), new CFrame(x, FLOOR + panel + (h - panel - 2) / 2 + 0.4, z), wallRed, Enum.Material.WoodPlanks));
  }
  for (const [x0, x1, z] of [
    [-hw, hw, back - 0.15],
    [-hw, -door / 2, front + 0.15],
    [door / 2, hw, front + 0.15],
  ] as const) {
    const w = x1 - x0;
    const zIn = z > 0 ? -1 : 1;
    soft(b.part(new Vector3(w, panel, 0.3), new CFrame((x0 + x1) / 2, FLOOR + panel / 2, z), OAK_DARK, Enum.Material.WoodPlanks));
    soft(b.part(new Vector3(w, 0.45, 0.6), new CFrame((x0 + x1) / 2, FLOOR + panel + 0.2, z + zIn * 0.15), OAK, Enum.Material.Wood));
    for (let x = x0 + 2; x < x1 - 1; x += 3.5)
      soft(b.part(new Vector3(0.35, h - panel - 2, 0.3), new CFrame(x, FLOOR + panel + (h - panel - 2) / 2 + 0.4, z), wallRed, Enum.Material.WoodPlanks));
  }

  // A woven runner from the doors to the stage: the team's colour with cream stripes and a
  // gold fringe at the door end.
  const rz0 = front + 1;
  const rz1 = -10.5;
  const rl = rz1 - rz0;
  const rc = (rz0 + rz1) / 2;
  soft(b.part(new Vector3(9, 0.08, rl), new CFrame(0, FLOOR + 0.08, rc), col.Lerp(OAK_DARK, 0.2), Enum.Material.Fabric));
  for (const e of [-1, 1]) {
    soft(b.part(new Vector3(0.5, 0.1, rl), new CFrame(e * 3.6, FLOOR + 0.09, rc), CREAM, Enum.Material.Fabric));
    soft(b.part(new Vector3(0.25, 0.1, rl), new CFrame(e * 2.9, FLOOR + 0.09, rc), BRASS, Enum.Material.Fabric));
  }
  soft(b.part(new Vector3(9, 0.1, 0.5), new CFrame(0, FLOOR + 0.09, rz0 - 0.2), BRASS, Enum.Material.Fabric));

  // Bales stacked tidily between the wall posts down both sides (cover, and somewhere to climb),
  // leaving the front corners for barrels.
  let seed = team * 100 + 1;
  for (const side of [-1, 1]) {
    // Clear of the timber posts against the walls.
    const x = side * (hw - 2.9);
    baleStack(b, x, -12.5, 3, 2, seed);
    baleStack(b, x, 2.5, 3, 3, seed + 30);
    baleStack(b, x, 17.5, 3, 2, seed + 60);
    baleStack(b, x, 32.5, 3, 3, seed + 90);
    seed += 200;
  }
  // Barrels in the front corners.
  for (const side of [-1, 1]) {
    barrel(b, side * (hw - 3), front + 3.2);
    barrel(b, side * (hw - 6.2), front + 3);
    barrel(b, side * (hw - 3.2), front + 6.4);
  }

  // Team banners on the side walls between the posts.
  for (const side of [-1, 1]) for (const z of [-12.5, 17.5]) banner(b, side, z, col);

  // Lanterns hanging from the cross beams, the chandelier over the stage, and the stage itself.
  for (const z of [front + 10, front + 40, front + 55]) for (const x of [-14, 14]) lantern(b, x, h - 1.6, z, 7);
  chandelier(b);
  stage(b, col);
  backWall(b);
  sunlight(b);
}

/**
 * The back wall behind the stage (phase 1.07): two peg rails hung with rope, horseshoes, a
 * bucket and a bridle, tools leaning below, and a feed bin between them with sacks by it. The
 * bin is solid (cover); the rest is looks. Nothing here if the models aren't in the library.
 */
function backWall(b: Builder): void {
  const wall = HOME_BARN.back - 0.3; // the panelling's face
  for (const x of [-13, 13]) placeArt(b.model, 'tackwall', b.origin.mul(new CFrame(x, FLOOR + 5, wall - 0.3)));
  const z = wall - 2.3;
  if (placeArt(b.model, 'feedbin', b.origin.mul(new CFrame(0, FLOOR, z)))) {
    const bin = b.part(new Vector3(5.2, 2.7, 2.8), new CFrame(0, FLOOR + 1.35, z), OAK, Enum.Material.WoodPlanks);
    bin.Transparency = 1;
    bin.CastShadow = false;
  }
}

/**
 * Sunlight through the barn (10): shafts of light slanting from the gaps high in one side wall
 * down to the floor, and dust drifting in the air. A barn interior lit only by lanterns reads as
 * a box; light you can see in the air gives it depth and the warm, still feel of a real hay barn.
 * The shafts are tagged "Sunbeam" and fade out at night (props fx). Pure looks.
 */
function sunlight(b: Builder): void {
  const { halfWidth: hw, front, back, wall: h } = HOME_BARN;
  const holder = soft(b.part(new Vector3(1, 1, 1), new CFrame(0, h / 2, (front + back) / 2), GLOW, Enum.Material.SmoothPlastic));
  holder.Transparency = 1;
  holder.Name = 'Sunlight';
  for (const [z, w] of [[-14, 3.2], [2, 4], [18, 3.4], [31, 2.8]] as const) {
    const a0 = new Instance('Attachment');
    a0.Parent = holder;
    a0.WorldPosition = b.origin.PointToWorldSpace(new Vector3(hw - 0.6, h - 3.5, z));
    const a1 = new Instance('Attachment');
    a1.Parent = holder;
    a1.WorldPosition = b.origin.PointToWorldSpace(new Vector3(hw - 15, FLOOR + 0.2, z - 3));
    // A faint wide shaft round a brighter narrow core reads as a soft-edged beam; both fade out
    // toward the floor, as light does through dusty air.
    for (const [k, t] of [[1, 0.86], [0.55, 0.8]] as const) {
      const s = new Instance('Beam');
      s.Attachment0 = a0;
      s.Attachment1 = a1;
      s.Width0 = w * k;
      s.Width1 = w * 1.8 * k;
      s.FaceCamera = true;
      s.LightEmission = 1;
      s.LightInfluence = 0;
      s.Color = new ColorSequence(Color3.fromRGB(255, 232, 186));
      s.Transparency = new NumberSequence([
        new NumberSequenceKeypoint(0, 1),
        new NumberSequenceKeypoint(0.08, t),
        new NumberSequenceKeypoint(0.7, t + (1 - t) * 0.5),
        new NumberSequenceKeypoint(1, 1),
      ]);
      s.Segments = 8;
      s.Parent = holder;
      CollectionService.AddTag(s, 'Sunbeam');
    }
  }
  // Dust motes: the engine's own soft particle, tiny and slow, glinting in the light.
  const air = soft(b.part(new Vector3(hw * 2 - 6, h - 6, back - front - 8), new CFrame(0, FLOOR + h / 2 - 2, (front + back) / 2), GLOW, Enum.Material.SmoothPlastic));
  air.Transparency = 1;
  air.Name = 'Dust';
  const e = new Instance('ParticleEmitter');
  e.Shape = Enum.ParticleEmitterShape.Box;
  e.ShapeStyle = Enum.ParticleEmitterShapeStyle.Volume;
  e.Rate = 10;
  e.Lifetime = new NumberRange(8, 14);
  e.Speed = new NumberRange(0.05, 0.25);
  e.SpreadAngle = new Vector2(180, 180);
  e.Acceleration = new Vector3(0, -0.01, 0);
  e.Size = new NumberSequence(0.08);
  e.Transparency = new NumberSequence([
    new NumberSequenceKeypoint(0, 1),
    new NumberSequenceKeypoint(0.2, 0.4),
    new NumberSequenceKeypoint(0.8, 0.4),
    new NumberSequenceKeypoint(1, 1),
  ]);
  e.LightEmission = 0.8;
  e.LightInfluence = 0.3;
  e.Color = new ColorSequence(Color3.fromRGB(255, 240, 210));
  e.Parent = air;
}
