import { CollectionService } from '@rbxts/services';
import { CLUTTER, FENCE } from 'shared/mapgen';
import { TEAM_COLORS } from 'shared/net';
import { Builder, C, UP } from './builder';

/**
 * Farm buildings and props as modular kits (plan phase 6). Every piece is built from parts in
 * the prop's local frame (origin on the ground, facing -Z) using one shared palette and
 * Roblox's built-in textured materials, so all buildings match without uploaded assets.
 *
 * Tags read elsewhere:
 *   "Breakable" (Kind, Health attributes): breaks when shot (breakables.ts).
 *   "Hay": straw flies off when shot.
 *   "Beehive" (on the hive model): shooting it sets the bees on whoever is near.
 *   "Lamp": a light that switches on at dusk; "Window": a pane that glows at night (props fx).
 *   "Spin": windmill blades, turned by clients.
 */

export const K = {
  stone: Color3.fromRGB(122, 118, 110),
  grime: Color3.fromRGB(70, 58, 44),
  moss: Color3.fromRGB(88, 110, 58),
  rust: Color3.fromRGB(140, 76, 40),
  glass: Color3.fromRGB(190, 220, 230),
  white: Color3.fromRGB(236, 232, 222),
  cream: Color3.fromRGB(240, 226, 190),
  sage: Color3.fromRGB(150, 176, 150),
  blue: Color3.fromRGB(80, 120, 170),
  lampGlow: Color3.fromRGB(255, 214, 140),
  burlap: Color3.fromRGB(196, 164, 110),
  water: Color3.fromRGB(80, 130, 150),
  green: Color3.fromRGB(70, 110, 50),
  orange: Color3.fromRGB(235, 130, 30),
  combine: Color3.fromRGB(220, 60, 40),
  truck: Color3.fromRGB(70, 110, 160),
};

// ---------------------------------------------------------------- shared touches

function ghost(p: BasePart): BasePart {
  p.CanCollide = false;
  p.CanQuery = false;
  p.CanTouch = false;
  p.CastShadow = false;
  return p;
}

export function breakable(p: BasePart, kind: string, health = 1): BasePart {
  p.SetAttribute('Kind', kind);
  p.SetAttribute('Health', health);
  CollectionService.AddTag(p, 'Breakable');
  return p;
}

function hay(p: BasePart): BasePart {
  CollectionService.AddTag(p, 'Hay');
  return p;
}

/** A lantern or lamp that lights at dusk. */
export function lamp(b: Builder, at: CFrame, range = 26, size = new Vector3(1.2, 1.6, 1.2), spot?: Vector3): BasePart {
  const glow = ghost(b.part(size, at, K.lampGlow, Enum.Material.Glass));
  const light = spot ? new Instance('SpotLight') : new Instance('PointLight');
  light.Color = K.lampGlow;
  light.Range = range;
  light.Brightness = 1.2;
  light.Shadows = false;
  light.Enabled = false;
  if (spot && light.IsA('SpotLight')) {
    light.Angle = 80;
    light.Face = Enum.NormalId.Bottom;
  }
  light.Parent = glow;
  CollectionService.AddTag(glow, 'Lamp');
  return glow;
}

/**
 * A white-framed barn panel whose X braces fit exactly inside the frame (a door leaf, a loft
 * door). `at` is the panel's centre; it lies in its local XY plane. `panels` 2 stacks two
 * braced squares with a middle rail, as on tall barn doors. All cosmetic: no collisions.
 */
export function braced(b: Builder, at: CFrame, w: number, h: number, panels = 1, bar = 0.8, thick = 0.35, color = C.trim): BasePart[] {
  const parts: BasePart[] = [];
  const add = (size: Vector3, cf: CFrame) => parts.push(ghost(b.part(size, at.mul(cf), color)));
  for (const y of [-1, 1]) add(new Vector3(w, bar, thick), new CFrame(0, y * (h / 2 - bar / 2), 0));
  for (const x of [-1, 1]) add(new Vector3(bar, h - bar * 2, thick), new CFrame(x * (w / 2 - bar / 2), 0, 0));
  const iw = w - bar * 2;
  const ih = (h - bar * (panels + 1)) / panels;
  for (let i = 0; i < panels; i++) {
    // Each opening's centre, from the bottom up; a rail between openings.
    const y = -h / 2 + bar + ih / 2 + i * (ih + bar);
    if (i > 0) add(new Vector3(iw, bar, thick), new CFrame(0, y - ih / 2 - bar / 2, 0));
    // Corner to corner of the opening: the bar's ends tuck under the frame, never past it.
    const angle = math.atan2(iw, ih);
    const len = math.sqrt(iw * iw + ih * ih);
    for (const s of [-1, 1]) add(new Vector3(bar, len, thick), new CFrame(0, y, 0).mul(CFrame.Angles(0, 0, s * angle)));
  }
  return parts;
}

/**
 * A window in a wall: glass with a white frame and a cross of glazing bars. `at` is the glass
 * centre with the wall's normal along local Z; the frame sits astride the glass so it shows
 * whichever way that normal points.
 */
export function framedWindow(b: Builder, at: CFrame, w: number, h: number, breaks = true): void {
  window(b, new Vector3(w, h, 0.2), at, breaks);
  const bar = 0.5;
  const trim = (size: Vector3, cf: CFrame) => ghost(b.part(size, at.mul(cf), C.trim));
  for (const y of [-1, 1]) trim(new Vector3(w + bar * 2, bar, 0.5), new CFrame(0, y * (h / 2 + bar / 2), 0));
  for (const x of [-1, 1]) trim(new Vector3(bar, h, 0.5), new CFrame(x * (w / 2 + bar / 2), 0, 0));
  trim(new Vector3(0.25, h, 0.4), new CFrame());
  trim(new Vector3(w, 0.25, 0.4), new CFrame());
  // A little sill.
  trim(new Vector3(w + bar * 3, 0.4, 0.9), new CFrame(0, -h / 2 - bar - 0.2, 0));
}

/** A window pane: glows warm at night; breakable glass when `breaks`. */
export function window(b: Builder, size: Vector3, at: CFrame, breaks = true, glows = true): BasePart {
  const w = b.part(size, at, K.glass, Enum.Material.Glass);
  w.Transparency = 0.35;
  w.Reflectance = 0.1;
  if (glows) CollectionService.AddTag(w, 'Window');
  if (breaks) breakable(w, 'glass', 2);
  return w;
}

/** Dirt splashed up the bottom of a wall (weathering, 6.17): a strip just proud of the face. */
function grime(b: Builder, length: number, at: CFrame, height = 2.6): void {
  const p = ghost(b.part(new Vector3(length, height, 0.1), at.mul(new CFrame(0, height / 2, 0)), K.grime, Enum.Material.Ground));
  p.Transparency = 0.45;
}

/** Rust streaks running down a metal face. */
function rustStreaks(b: Builder, n: number, place: (i: number) => CFrame, height: number): void {
  for (let i = 0; i < n; i++) {
    const p = ghost(b.part(new Vector3(0.12, height * (0.4 + (i % 3) * 0.2), 0.9), place(i), K.rust, Enum.Material.CorrodedMetal));
    p.Transparency = 0.35;
  }
}

/** A climbable ladder (a truss, which animals can climb), with wooden rails dressed on. */
function ladder(b: Builder, height: number, at: CFrame): void {
  const t = new Instance('TrussPart');
  t.Anchored = true;
  t.Size = new Vector3(2, math.max(2, math.floor((height * b.s) / 2) * 2), 2);
  t.CFrame = b.origin.mul(new CFrame(at.Position.mul(b.s))).mul(at.Rotation).mul(new CFrame(0, (t.Size.Y / 2) , 0));
  t.Transparency = 1;
  t.Parent = b.model;
  for (const side of [-1, 1]) ghost(b.part(new Vector3(0.3, height, 0.3), at.mul(new CFrame(side * 1.1, height / 2, 0)), C.darkWood, Enum.Material.Wood));
  for (let y = 1; y < height; y += 1.6) ghost(b.part(new Vector3(2.2, 0.25, 0.25), at.mul(new CFrame(0, y, 0)), C.wood, Enum.Material.Wood));
}

/** Streamed-out buildings are drawn as a cheap stand-in mesh far away (6.19). */
export function farLod(model: Model): void {
  model.ModelStreamingMode = Enum.ModelStreamingMode.Atomic;
  // Only settable where the engine allows it from scripts; without it buildings simply stream.
  pcall(() => (model.LevelOfDetail = Enum.ModelLevelOfDetail.StreamingMesh));
}

/**
 * Winter: a layer of snow on every slate roof in `root` (plan 7.12), along a wedge's slope or on
 * a flat block's top. Cosmetic only: shots and feet go to the roof under it.
 */
export function snowRoofs(root: Instance): void {
  for (const p of root.GetDescendants()) {
    if (!p.IsA('BasePart') || p.Material !== Enum.Material.Slate) continue;
    let at: CFrame;
    let size: Vector3;
    if (p.IsA('WedgePart')) {
      // The slope runs from the low -Z edge up to the tall +Z face; its normal leans to -Z.
      const s = p.Size;
      const n = new Vector3(0, s.Z, -s.Y).Unit;
      at = p.CFrame.mul(CFrame.fromMatrix(n.mul(0.25), new Vector3(1, 0, 0), n));
      size = new Vector3(s.X, 0.5, math.sqrt(s.Y * s.Y + s.Z * s.Z));
    } else if (p.IsA('Part') && p.Shape === Enum.PartType.Block && p.CFrame.UpVector.Y > 0.7) {
      at = p.CFrame.mul(new CFrame(0, p.Size.Y / 2 + 0.25, 0));
      size = new Vector3(p.Size.X, 0.5, p.Size.Z);
    } else continue;
    const snow = new Instance('Part');
    snow.Name = 'RoofSnow';
    snow.Anchored = true;
    snow.CanCollide = false;
    snow.CanQuery = false;
    snow.CanTouch = false;
    snow.Material = Enum.Material.Snow;
    snow.Color = Color3.fromRGB(240, 244, 250);
    snow.Size = size;
    snow.CFrame = at;
    snow.TopSurface = Enum.SurfaceType.Smooth;
    snow.Parent = p.Parent;
  }
}

/** A gambrel (barn) roof over a w by d box whose walls stop at h. Returns the roof faces. */
function gambrel(b: Builder, w: number, d: number, h: number, mid = 0, color = C.roof): BasePart[] {
  const faces: BasePart[] = [];
  for (const side of [-1, 1]) {
    // Wedges are tall at their +Z face: turned so the tall face is toward the ridge.
    faces.push(b.part(new Vector3(d + 4, 10, w / 4 + 1.5), new CFrame(side * (w / 2 - w / 8 + 0.75), h + 5, mid).mul(CFrame.Angles(0, (-side * math.pi) / 2, 0)), color, Enum.Material.Slate, 'Wedge'));
    faces.push(b.part(new Vector3(d + 4, 8, w / 4 + 1), new CFrame(side * (w / 8), h + 14, mid).mul(CFrame.Angles(0, (-side * math.pi) / 2, 0)), color, Enum.Material.Slate, 'Wedge'));
  }
  b.part(new Vector3(w / 2, 10, d + 4), new CFrame(0, h + 5, mid), color, Enum.Material.Slate);
  return faces;
}

/** Fill a gambrel's gable ends with wall (they would otherwise show the roof's ends). */
function gables(b: Builder, w: number, d: number, h: number, color: Color3, mid = 0): void {
  for (const face of [-1, 1]) {
    // Flush with the roof's overhang, so the roof's own ends are hidden behind it.
    const z = mid + face * (d / 2 + 2.4);
    b.part(new Vector3(w / 2, 10, 0.7), new CFrame(0, h + 5, z), color, Enum.Material.WoodPlanks);
    for (const side of [-1, 1]) {
      const turn = CFrame.Angles(0, (-side * math.pi) / 2, 0);
      b.part(new Vector3(0.7, 9.6, w / 4 - 0.4), new CFrame(side * (w / 2 - w / 8 - 0.2), h + 4.8, z).mul(turn), color, Enum.Material.WoodPlanks, 'Wedge');
      b.part(new Vector3(0.7, 7.6, w / 4 - 0.2), new CFrame(side * (w / 8 - 0.1), h + 13.8, z).mul(turn), color, Enum.Material.WoodPlanks, 'Wedge');
    }
  }
}

// ---------------------------------------------------------------- barn (6.01, 6.02)

/**
 * A barn from the kit: stone footing, plank walls with doorways front and back, sliding doors
 * pushed open, a gambrel roof with a cupola and weathervane, and inside: stalls, a hayloft with
 * a ladder, bales, hanging lanterns and tools. Size 0 small, 1 medium, 2 long.
 */
export function barn(b: Builder, size: number, seed: number): void {
  const w = 40;
  const d = size === 0 ? 44 : size === 1 ? 56 : 68;
  const h = 24;
  const t = 1.5;
  const door = 16;
  const doorH = 18;
  b.part(new Vector3(w + 2, 2.4, d + 2), new CFrame(0, -0.2, 0), K.stone, Enum.Material.Cobblestone);
  b.part(new Vector3(w, 0.4, d), new CFrame(0, 1.2, 0), C.wood, Enum.Material.WoodPlanks);
  const y0 = 1;
  const wallH = h - y0;
  for (const side of [-1, 1]) {
    b.part(new Vector3(t, wallH, d), new CFrame(side * (w / 2 - t / 2), y0 + wallH / 2, 0), C.barnRed, Enum.Material.WoodPlanks);
    grime(b, d, new CFrame(side * (w / 2 + 0.06), y0, 0).mul(CFrame.Angles(0, math.pi / 2, 0)));
  }
  for (const face of [-1, 1]) {
    const z = face * (d / 2 - t / 2);
    const jamb = (w - door) / 2;
    for (const side of [-1, 1])
      b.part(new Vector3(jamb, wallH, t), new CFrame(side * (door / 2 + jamb / 2), y0 + wallH / 2, z), C.barnRed, Enum.Material.WoodPlanks);
    b.part(new Vector3(door, wallH - doorH, t), new CFrame(0, y0 + doorH + (wallH - doorH) / 2, z), C.barnRed, Enum.Material.WoodPlanks);
    for (const side of [-1, 1]) grime(b, jamb, new CFrame(side * (door / 2 + jamb / 2), y0, face * (d / 2 + 0.06)));
    // Sliding doors, run back along their track beside the doorway, with the white X.
    b.part(new Vector3(w - 2, 0.6, 0.6), new CFrame(0, y0 + doorH + 1, face * (d / 2 + 0.6)), C.darkWood, Enum.Material.Metal);
    for (const side of [-1, 1]) {
      const x = side * (door / 2 + door / 4 + 0.5);
      const leaf = b.part(new Vector3(door / 2, doorH, 0.6), new CFrame(x, y0 + doorH / 2, face * (d / 2 + 0.9)), C.barnRed, Enum.Material.WoodPlanks);
      leaf.CanCollide = false;
      // Framed, with an X in each of its two panels, fitted inside the leaf.
      braced(b, new CFrame(x, y0 + doorH / 2, face * (d / 2 + 1.3)), door / 2, doorH, 2, 0.7, 0.3);
      // Rollers on the track, and an iron pull on the edge by the doorway.
      for (const dx of [-door / 8, door / 8])
        ghost(b.part(new Vector3(0.5, 1.1, 1.1), new CFrame(x + dx, y0 + doorH + 0.9, face * (d / 2 + 0.9)).mul(CFrame.Angles(0, math.pi / 2, 0)), C.darkWood, Enum.Material.Metal, 'Cylinder'));
      ghost(b.part(new Vector3(0.3, 2.4, 0.3), new CFrame(x - side * (door / 4 - 1.2), y0 + doorH / 2, face * (d / 2 + 1.55)), C.darkWood, Enum.Material.Metal));
    }
    // Trim round the doorway and along the eaves; a hayloft door with a hoist beam at the front.
    b.part(new Vector3(door + 2, 1, 0.8), new CFrame(0, y0 + doorH + 0.5, face * (d / 2 + 0.3)), C.trim);
    b.part(new Vector3(w + 1, 1, 0.8), new CFrame(0, h, face * (d / 2 + 0.3)), C.trim);
    b.part(new Vector3(7, 7, 0.6), new CFrame(0, h + 6, face * (d / 2 + 2.3)), C.darkWood, Enum.Material.WoodPlanks);
    braced(b, new CFrame(0, h + 6, face * (d / 2 + 2.75)), 7, 7, 1, 0.6, 0.3);
    if (face < 0) b.part(new Vector3(1, 1, 6), new CFrame(0, h + 11, -d / 2 - 2), C.darkWood, Enum.Material.Wood);
  }
  for (const x of [-w / 2, w / 2]) for (const z of [-d / 2, d / 2]) b.part(new Vector3(1.2, wallH, 1.2), new CFrame(x, y0 + wallH / 2, z), C.trim);
  // Windows down both sides, high up over the stalls and the loft.
  for (const side of [-1, 1])
    for (const z of [-d / 4, 0, d / 4]) framedWindow(b, new CFrame(side * (w / 2 + 0.12), y0 + 14, z).mul(CFrame.Angles(0, math.pi / 2, 0)), 3.6, 4.4);
  gambrel(b, w, d, h);
  gables(b, w, d, h, C.barnRed);
  // Cupola and a rooster weathervane on the ridge.
  b.part(new Vector3(6, 5, 6), new CFrame(0, h + 20.5, 0), C.barnRed, Enum.Material.WoodPlanks);
  b.part(new Vector3(7.5, 2.5, 3.8), new CFrame(0, h + 24.2, 1.85).mul(CFrame.Angles(0, math.pi, 0)), C.roof, Enum.Material.Slate, 'Wedge');
  b.part(new Vector3(7.5, 2.5, 3.8), new CFrame(0, h + 24.2, -1.85), C.roof, Enum.Material.Slate, 'Wedge');
  ghost(b.part(new Vector3(0.3, 5, 0.3), new CFrame(0, h + 27.5, 0), C.darkWood, Enum.Material.Metal));
  ghost(b.part(new Vector3(0.3, 1.6, 2.4), new CFrame(0, h + 29.5, 0), C.darkWood, Enum.Material.Metal));
  ghost(b.part(new Vector3(0.3, 2.4, 0.9), new CFrame(0, h + 30, 1.1).mul(CFrame.Angles(0.5, 0, 0)), C.darkWood, Enum.Material.Metal));

  // Inside: stalls along the left wall.
  const stallW = 10;
  const n = math.floor((d - 20) / stallW);
  for (let i = 0; i <= n; i++) {
    const z = -d / 2 + 8 + i * stallW;
    b.part(new Vector3(10, 5, 0.6), new CFrame(-w / 2 + 6.5, y0 + 2.5, z), C.wood, Enum.Material.WoodPlanks);
    if (i < n) {
      hay(b.part(new Vector3(6, 0.8, 7), new CFrame(-w / 2 + 5, y0 + 0.4, z + stallW / 2), C.hay, Enum.Material.Fabric));
      b.part(new Vector3(2.5, 1.6, 5), new CFrame(-w / 2 + 2.6, y0 + 2.4, z + stallW / 2), C.darkWood, Enum.Material.WoodPlanks);
    }
  }
  // Hayloft over the back third, a ladder up, bales on it.
  const loftY = 13;
  const loftD = d / 3;
  b.part(new Vector3(w - 2 * t, 0.8, loftD), new CFrame(0, loftY, d / 2 - loftD / 2 - t), C.wood, Enum.Material.WoodPlanks);
  for (const x of [-10, 10]) b.part(new Vector3(1.2, loftY - y0, 1.2), new CFrame(x, y0 + (loftY - y0) / 2, d / 2 - loftD - t), C.darkWood, Enum.Material.Wood);
  ladder(b, loftY - y0 + 0.5, new CFrame(4, y0, d / 2 - loftD - t - 1.4));
  for (let i = 0; i < 4; i++)
    hay(b.part(new Vector3(7, 4, 5), new CFrame(-12 + i * 7.5, loftY + 2.4, d / 2 - 5), C.hay, Enum.Material.Fabric));
  hay(b.part(new Vector3(7, 4, 5), new CFrame(-8, loftY + 6.4, d / 2 - 5), C.hay, Enum.Material.Fabric));
  // Bales on the floor to fight round, by the right wall.
  for (let i = 0; i < 3; i++) {
    hay(b.part(new Vector3(5, 3.5, 7), new CFrame(w / 2 - 5, y0 + 1.75, -d / 2 + 10 + i * 8), C.hay, Enum.Material.Fabric));
    if (i !== 1) hay(b.part(new Vector3(5, 3.5, 7), new CFrame(w / 2 - 5, y0 + 5.25, -d / 2 + 10 + i * 8), C.hay, Enum.Material.Fabric));
  }
  // Tools hung on the right wall: a pitchfork and a shovel.
  ghost(b.part(new Vector3(0.3, 7, 0.3), new CFrame(w / 2 - t - 0.4, y0 + 5, 4).mul(CFrame.Angles(0, 0, 0.12)), C.wood, Enum.Material.Wood));
  for (const dz of [-0.5, 0, 0.5]) ghost(b.part(new Vector3(0.15, 1.6, 0.15), new CFrame(w / 2 - t - 0.2, y0 + 8.9, 4 + dz), C.metal, Enum.Material.Metal));
  ghost(b.part(new Vector3(0.3, 6, 0.3), new CFrame(w / 2 - t - 0.4, y0 + 4.5, 7).mul(CFrame.Angles(0, 0, -0.1)), C.wood, Enum.Material.Wood));
  ghost(b.part(new Vector3(0.2, 1.8, 1.4), new CFrame(w / 2 - t - 0.4, y0 + 1.3, 7.2), C.metal, Enum.Material.Metal));
  // Lanterns down the middle.
  for (let i = 0; i < 3; i++) {
    const z = -d / 2 + d / 4 + (i * d) / 4;
    ghost(b.part(new Vector3(0.15, 4, 0.15), new CFrame(0, h - 2, z), C.darkWood));
    lamp(b, new CFrame(0, h - 4.8, z), 34).SetAttribute('Indoor', true);
  }
  // An outside lamp over each doorway.
  for (const face of [-1, 1]) lamp(b, new CFrame(0, y0 + doorH + 2.5, face * (d / 2 + 1.2)), 30, new Vector3(1.4, 1, 1.4), new Vector3(0, -1, 0));
}

// ---------------------------------------------------------------- silo (6.03)

export function silo(b: Builder, seed: number): void {
  const h = 48;
  const r = 9;
  b.part(new Vector3(2, r * 2 + 3, r * 2 + 3), new CFrame(0, 0.5, 0).mul(UP), K.stone, Enum.Material.Concrete, 'Cylinder');
  b.part(new Vector3(h, r * 2, r * 2), new CFrame(0, h / 2, 0).mul(UP), C.metal, Enum.Material.CorrodedMetal, 'Cylinder');
  for (let i = 0; i < 6; i++)
    ghost(b.part(new Vector3(0.5, r * 2 + 0.4, r * 2 + 0.4), new CFrame(0, 4 + i * 8, 0).mul(UP), C.darkWood, Enum.Material.Metal, 'Cylinder'));
  // Domed cap and a little vent on top.
  b.part(new Vector3(r * 2, r * 1.4, r * 2), new CFrame(0, h, 0), Color3.fromRGB(210, 214, 216), Enum.Material.Metal, 'Ball');
  b.part(new Vector3(1.6, 2.4, 2.4), new CFrame(0, h + 6.6, 0).mul(UP), C.metal, Enum.Material.Metal, 'Cylinder');
  rustStreaks(b, 9, (i) => {
    const a = seed + i * 0.7;
    return new CFrame(math.cos(a) * (r + 0.05), h - 8 - (i % 4) * 9, math.sin(a) * (r + 0.05)).mul(CFrame.Angles(0, -a, 0));
  }, 14);
  // A caged ladder up the side to a ring catwalk: a perch for snipers.
  ladder(b, h - 2, new CFrame(0, 0, r + 1.3));
  for (let y = 10; y < h - 2; y += 5) {
    ghost(b.part(new Vector3(3.4, 0.25, 0.25), new CFrame(0, y, r + 3.4), C.metal, Enum.Material.Metal));
    for (const side of [-1, 1]) ghost(b.part(new Vector3(0.25, 0.25, 2.4), new CFrame(side * 1.7, y, r + 2.3), C.metal, Enum.Material.Metal));
  }
  const deckY = h - 2;
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * math.pi * 2;
    b.part(new Vector3(5.2, 0.4, 3.4), new CFrame(math.cos(a) * (r + 1.7), deckY, math.sin(a) * (r + 1.7)).mul(CFrame.Angles(0, -a + math.pi / 2, 0)), C.metal, Enum.Material.DiamondPlate);
    ghost(b.part(new Vector3(5.6, 0.25, 0.25), new CFrame(math.cos(a) * (r + 3.3), deckY + 3, math.sin(a) * (r + 3.3)).mul(CFrame.Angles(0, -a + math.pi / 2, 0)), C.metal, Enum.Material.Metal));
    ghost(b.part(new Vector3(0.25, 3, 0.25), new CFrame(math.cos(a) * (r + 3.3), deckY + 1.5, math.sin(a) * (r + 3.3)), C.metal, Enum.Material.Metal));
  }
}

// ---------------------------------------------------------------- team coop (6.04)

export function coop(b: Builder, team: number): void {
  const col = team >= 0 ? TEAM_COLORS[team] : C.barnRed;
  // The coop itself, raised on legs behind the pad, with a pitched roof in the team colour trim.
  b.part(new Vector3(22, 11, 16), new CFrame(0, 8.5, 18), col, Enum.Material.WoodPlanks);
  for (const side of [-1, 1]) {
    b.part(new Vector3(18, 6, 12.5), new CFrame(side * 6, 17, 18).mul(CFrame.Angles(0, (-side * math.pi) / 2, 0)), C.roof, Enum.Material.Slate, 'Wedge');
  }
  for (const x of [-10, 10]) for (const z of [11, 25]) b.part(new Vector3(1.4, 4, 1.4), new CFrame(x, 1.5, z), C.darkWood, Enum.Material.Wood);
  b.part(new Vector3(22.4, 1, 1), new CFrame(0, 14, 9.6), C.trim);
  b.part(new Vector3(22.4, 1, 1), new CFrame(0, 3.5, 9.6), C.trim);
  // Round pop-hole, ramp, nest boxes along the side.
  b.part(new Vector3(0.4, 4, 4), new CFrame(0, 6, 9.8).mul(CFrame.Angles(0, math.pi / 2, 0)).mul(UP), C.darkWood, Enum.Material.Wood, 'Cylinder');
  b.part(new Vector3(4, 0.6, 9), new CFrame(0, 2.4, 5).mul(CFrame.Angles(0.38, 0, 0)), C.wood, Enum.Material.WoodPlanks);
  for (let i = 0; i < 3; i++) {
    b.part(new Vector3(4, 4, 5), new CFrame(11 + 2, 7 + 0, 13 + i * 5), col.Lerp(C.trim, 0.25), Enum.Material.WoodPlanks);
    hay(ghost(b.part(new Vector3(3, 0.6, 4), new CFrame(13, 9.2, 13 + i * 5), C.hay, Enum.Material.Fabric)));
  }
  window(b, new Vector3(5, 3, 0.3), new CFrame(-6, 10, 9.8), false);
  lamp(b, new CFrame(6, 13, 9.4), 24, new Vector3(1, 1.3, 1));
  // A wire run on one side.
  for (let i = 0; i <= 3; i++) b.part(new Vector3(0.5, 5, 0.5), new CFrame(-11 - 8, 2.5, 10 + i * 5.3), C.wood, Enum.Material.Wood);
  for (const y of [1.5, 4.5]) ghost(b.part(new Vector3(0.1, 0.1, 16), new CFrame(-19, y, 18), C.metal, Enum.Material.Metal));
  // The team's flag on a tall pole beside the pad.
  b.part(new Vector3(0.6, 26, 0.6), new CFrame(-9, 13, 2), C.metal, Enum.Material.Metal);
  b.part(new Vector3(1.2, 1.2, 1.2), new CFrame(-9, 26.4, 2), C.gold, Enum.Material.Metal, 'Ball');
  const flag = ghost(b.part(new Vector3(0.2, 5, 8), new CFrame(-9, 23, 6.2), col, Enum.Material.Fabric));
  flag.Name = 'TeamFlag';
  ghost(b.part(new Vector3(0.25, 2, 2), new CFrame(-9.05, 23, 6.2).mul(UP), C.gold, Enum.Material.SmoothPlastic, 'Ball'));
  // The golden egg's pad, at the plan's flag base (origin); the egg itself is the match's.
  b.part(new Vector3(0.8, 16, 16), new CFrame(0, 0.4, 0).mul(UP), K.stone, Enum.Material.Cobblestone, 'Cylinder');
  b.part(new Vector3(0.4, 15, 15), new CFrame(0, 0.85, 0).mul(UP), C.gold, Enum.Material.Metal, 'Cylinder');
  const pad = b.part(new Vector3(1.2, 13, 13), new CFrame(0, 0.6, 0).mul(UP), C.gold, Enum.Material.Neon, 'Cylinder');
  pad.Transparency = 0.35;
  CollectionService.AddTag(pad, 'EggBase');
  // A nest of straw on the pad.
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * math.pi * 2;
    hay(ghost(b.part(new Vector3(3, 0.8, 1.4), new CFrame(math.cos(a) * 3.2, 1.3, math.sin(a) * 3.2).mul(CFrame.Angles(0, -a, 0.2)), C.hay, Enum.Material.Fabric)));
  }
}

// ---------------------------------------------------------------- windmill (6.05)

export function windmill(b: Builder): void {
  // A tapering timber tower in tiers, a cap, sails that turn, and a rickety deck round the back.
  for (let i = 0; i < 5; i++) {
    const w = 14 - i * 1.8;
    const tier = b.part(new Vector3(w, 9, w), new CFrame(0, 4.5 + i * 9, 0).mul(CFrame.Angles(0, (i % 2) * 0.1, 0)), i % 2 === 0 ? K.white : C.wood, Enum.Material.WoodPlanks);
    if (i === 0) {
      for (const [x, z, yaw] of [[0, -w / 2 - 0.06, 0], [0, w / 2 + 0.06, 0], [-w / 2 - 0.06, 0, math.pi / 2], [w / 2 + 0.06, 0, math.pi / 2]] as const)
        grime(b, w, new CFrame(x, 0, z).mul(CFrame.Angles(0, yaw, 0)));
      b.part(new Vector3(4, 7, 0.6), new CFrame(0, 3.5, -w / 2 - 0.3), C.darkWood, Enum.Material.WoodPlanks);
    }
    if (i === 2) window(b, new Vector3(2.4, 3, 0.3), new CFrame(0, 4.5 + i * 9, -tier.Size.Z / (2 * b.s) - 0.15), false);
  }
  b.part(new Vector3(9, 7, 9), new CFrame(0, 48, 0), C.roof, Enum.Material.Slate, 'Ball');
  const blades = new Instance('Model');
  blades.Name = 'Blades';
  const hub = b.part(new Vector3(2, 3, 3), new CFrame(0, 44, -5).mul(CFrame.Angles(0, math.pi / 2, 0)), C.darkWood, Enum.Material.Wood, 'Cylinder');
  hub.Parent = blades;
  for (let i = 0; i < 4; i++) {
    const arm = CFrame.Angles(0, 0, (i * math.pi) / 2);
    const spar = ghost(b.part(new Vector3(0.6, 23, 0.6), new CFrame(0, 44, -6).mul(arm).mul(new CFrame(0, 11.5, 0)), C.darkWood, Enum.Material.Wood));
    spar.Parent = blades;
    const sail = ghost(b.part(new Vector3(4, 17, 0.25), new CFrame(0, 44, -6.2).mul(arm).mul(new CFrame(2.3, 13, 0)), K.cream, Enum.Material.Fabric));
    sail.Parent = blades;
    for (let k = 0; k < 4; k++) {
      const slat = ghost(b.part(new Vector3(4.2, 0.2, 0.3), new CFrame(0, 44, -6.4).mul(arm).mul(new CFrame(2.3, 6 + k * 4.4, 0)), C.wood, Enum.Material.Wood));
      slat.Parent = blades;
    }
  }
  blades.PrimaryPart = hub;
  blades.Parent = b.model;
  CollectionService.AddTag(blades, 'Spin');
  // The deck behind the sails, with a patchy rail and a ladder up the back.
  const deckY = 36;
  b.part(new Vector3(13, 0.5, 9), new CFrame(0, deckY, 6), C.wood, Enum.Material.WoodPlanks);
  for (const x of [-5, 5]) b.part(new Vector3(0.6, deckY, 0.6), new CFrame(x, deckY / 2, 10), C.darkWood, Enum.Material.Wood).CanCollide = false;
  for (const [x, z, sx, sz] of [[-6.3, 6, 0.3, 9], [6.3, 6, 0.3, 9], [-2, 10.4, 7, 0.3]] as const) {
    ghost(b.part(new Vector3(sx, 0.3, sz), new CFrame(x, deckY + 3, z).mul(CFrame.Angles(0.04, 0, -0.05)), C.wood, Enum.Material.Wood));
    ghost(b.part(new Vector3(0.3, 3, 0.3), new CFrame(x + sx / 2 - 0.15, deckY + 1.5, z + sz / 2 - 0.15), C.darkWood, Enum.Material.Wood));
  }
  ladder(b, deckY, new CFrame(3.5, 0, 11));
  lamp(b, new CFrame(0, deckY + 2, 3.5), 22, new Vector3(1, 1.3, 1));
}

// ---------------------------------------------------------------- farmhouse (6.06)

export function farmhouse(b: Builder, seed: number): void {
  const w = 30;
  const d = 22;
  const h1 = 11;
  const h2 = 21;
  const wall = [K.white, K.cream, K.sage, Color3.fromRGB(230, 200, 170)][seed % 4];
  b.part(new Vector3(w + 2, 2, d + 2), new CFrame(0, 0, 0), K.stone, Enum.Material.Cobblestone);
  b.part(new Vector3(w, h2 - 1, d), new CFrame(0, 1 + (h2 - 1) / 2, 0), wall, Enum.Material.WoodPlanks);
  for (const [x, z, len, yaw] of [[0, -d / 2 - 0.06, w, 0], [0, d / 2 + 0.06, w, 0], [-w / 2 - 0.06, 0, d, math.pi / 2], [w / 2 + 0.06, 0, d, math.pi / 2]] as const)
    grime(b, len, new CFrame(x, 1, z).mul(CFrame.Angles(0, yaw, 0)), 2);
  b.part(new Vector3(w + 0.6, 0.8, d + 0.6), new CFrame(0, h1, 0), K.white);
  for (const x of [-w / 2, w / 2]) for (const z of [-d / 2, d / 2]) b.part(new Vector3(1, h2 - 1, 1), new CFrame(x, 1 + (h2 - 1) / 2, z), K.white);
  // Pitched roof along the length.
  for (const side of [-1, 1]) {
    b.part(new Vector3(w + 3, 9, d / 2 + 1.5), new CFrame(0, h2 + 4.5, side * (d / 4 + 0.75)).mul(CFrame.Angles(0, side > 0 ? math.pi : 0, 0)), Color3.fromRGB(110, 60, 50), Enum.Material.Slate, 'Wedge');
  }
  // Chimney with smoke.
  const chimney = b.part(new Vector3(3.5, 12, 3.5), new CFrame(w / 2 - 6, h2 + 6, 3), Color3.fromRGB(150, 70, 56), Enum.Material.Brick);
  const smoke = new Instance('ParticleEmitter');
  smoke.Texture = 'rbxasset://textures/particles/smoke_main.dds';
  smoke.Color = new ColorSequence(Color3.fromRGB(200, 200, 200));
  smoke.Transparency = new NumberSequence([new NumberSequenceKeypoint(0, 0.6), new NumberSequenceKeypoint(1, 1)]);
  smoke.Size = new NumberSequence([new NumberSequenceKeypoint(0, 1.5), new NumberSequenceKeypoint(1, 6)]);
  smoke.Lifetime = new NumberRange(4, 6);
  smoke.Speed = new NumberRange(3, 5);
  smoke.Rate = 3;
  smoke.Acceleration = new Vector3(1.5, 0.5, 0);
  smoke.EmissionDirection = Enum.NormalId.Top;
  const top = new Instance('Attachment');
  top.Position = new Vector3(0, chimney.Size.Y / 2, 0);
  top.Parent = chimney;
  smoke.Parent = top;
  // Windows on both floors, front and back; they light up at night.
  for (const face of [-1, 1])
    for (const fl of [0, 1])
      for (const x of [-10, 10, ...(face < 0 && fl === 0 ? [] : [0])]) {
        const y = fl === 0 ? 6 : 16;
        window(b, new Vector3(4, 5, 0.3), new CFrame(x, y, face * (d / 2 + 0.1)));
        b.part(new Vector3(4.8, 0.5, 0.6), new CFrame(x, y - 2.8, face * (d / 2 + 0.3)), K.white);
        for (const s of [-1, 1]) ghost(b.part(new Vector3(1.4, 5, 0.2), new CFrame(x + s * 2.9, y, face * (d / 2 + 0.2)), K.blue, Enum.Material.WoodPlanks));
      }
  // Front door and the porch: deck, steps, posts, its own roof and a porch light.
  b.part(new Vector3(4.5, 8, 0.4), new CFrame(0, 5, -d / 2 - 0.2), K.blue, Enum.Material.WoodPlanks);
  b.part(new Vector3(w - 4, 1, 8), new CFrame(0, 1.5, -d / 2 - 4), C.wood, Enum.Material.WoodPlanks);
  b.part(new Vector3(8, 1, 2.4), new CFrame(0, 0.5, -d / 2 - 9.2), C.wood, Enum.Material.WoodPlanks);
  for (const x of [-(w / 2 - 3), -6, 6, w / 2 - 3]) b.part(new Vector3(0.8, 8, 0.8), new CFrame(x, 6, -d / 2 - 7.6), K.white);
  b.part(new Vector3(w - 2, 1.2, 9.5), new CFrame(0, 10.5, -d / 2 - 4.4).mul(CFrame.Angles(-0.18, 0, 0)), Color3.fromRGB(110, 60, 50), Enum.Material.Slate);
  for (const x of [-(w / 2 - 3), w / 2 - 3]) {
    ghost(b.part(new Vector3(0.3, 0.3, 7.6), new CFrame(x, 4, -d / 2 - 4), K.white));
    for (let k = 0; k < 4; k++) ghost(b.part(new Vector3(0.25, 2.4, 0.25), new CFrame(x, 3, -d / 2 - 1.5 - k * 1.8), K.white));
  }
  lamp(b, new CFrame(-3.5, 8, -d / 2 - 0.6), 26, new Vector3(0.8, 1.2, 0.8));
  // A rocking chair and a bench on the porch.
  b.part(new Vector3(2.4, 0.4, 2.4), new CFrame(-9, 3.2, -d / 2 - 3), C.darkWood, Enum.Material.Wood);
  b.part(new Vector3(2.4, 3, 0.3), new CFrame(-9, 4.6, -d / 2 - 1.9).mul(CFrame.Angles(-0.2, 0, 0)), C.darkWood, Enum.Material.Wood);
  b.part(new Vector3(6, 0.5, 1.6), new CFrame(8, 3.4, -d / 2 - 1.4), C.wood, Enum.Material.Wood);
}

// ---------------------------------------------------------------- greenhouse (6.07)

export function greenhouse(b: Builder): void {
  const w = 18;
  const d = 30;
  const h = 9;
  const frame = K.white;
  b.part(new Vector3(w + 1, 1, d + 1), new CFrame(0, 0, 0), K.stone, Enum.Material.Concrete);
  // Frame posts and glass panes; each pane cracks on the first hit and shatters on the next.
  const pane = 4;
  for (const side of [-1, 1]) {
    for (let z = -d / 2; z <= d / 2 + 0.01; z += pane + 2) b.part(new Vector3(0.5, h, 0.5), new CFrame(side * (w / 2), 0.5 + h / 2, z), frame, Enum.Material.Metal);
    for (let z = -d / 2 + 3; z < d / 2; z += pane + 2) window(b, new Vector3(0.2, h - 1, pane + 1.6), new CFrame(side * (w / 2), 0.5 + h / 2, z), true, false);
  }
  for (const face of [-1, 1]) {
    for (let x = -w / 2 + 3; x < w / 2; x += 6) {
      if (face < 0 && math.abs(x) < 2) continue; // the doorway
      window(b, new Vector3(5.6, h - 1, 0.2), new CFrame(x, 0.5 + h / 2, face * (d / 2)), true, false);
    }
    b.part(new Vector3(w, 0.5, 0.5), new CFrame(0, h + 0.5, face * (d / 2)), frame, Enum.Material.Metal);
    // The gable: two glass triangles as wedges.
    for (const s of [-1, 1]) {
      const g = window(b, new Vector3(0.2, 5, w / 2), new CFrame(s * (w / 4), h + 3, face * (d / 2)).mul(CFrame.Angles(0, (s * math.pi) / 2, 0)), true, false);
      g.Parent = b.model;
    }
  }
  // Roof: glass slopes on a ridge beam.
  for (const side of [-1, 1]) {
    const roof = window(b, new Vector3(w / 2 + 1.4, 0.2, d), new CFrame(side * (w / 4), h + 2.8, 0).mul(CFrame.Angles(0, 0, side * -0.52)), true, false);
    roof.CanCollide = true;
  }
  b.part(new Vector3(0.6, 0.6, d + 0.4), new CFrame(0, h + 5.3, 0), frame, Enum.Material.Metal);
  // Benches of seedlings inside, and pots.
  for (const side of [-1, 1]) {
    b.part(new Vector3(4, 0.5, d - 6), new CFrame(side * (w / 2 - 3), 3.5, 0), C.wood, Enum.Material.WoodPlanks);
    for (let z = -d / 2 + 5; z < d / 2 - 4; z += 3) {
      ghost(b.part(new Vector3(1.4, 1.2, 1.4), new CFrame(side * (w / 2 - 3), 4.3, z), Color3.fromRGB(190, 100, 60), Enum.Material.Concrete));
      ghost(b.part(new Vector3(2, 2, 2), new CFrame(side * (w / 2 - 3), 5.6, z), C.leaf2, Enum.Material.Grass, 'Ball'));
    }
  }
  lamp(b, new CFrame(0, h + 3, 0), 26, new Vector3(1, 1, 1));
}

// ---------------------------------------------------------------- vehicles (6.08)

function wheel(b: Builder, x: number, y: number, z: number, r: number, width: number, hub = K.orange): void {
  b.part(new Vector3(width, r * 2, r * 2), new CFrame(x, y, z), C.tyre, Enum.Material.Rubber, 'Cylinder');
  ghost(b.part(new Vector3(width + 0.1, r, r), new CFrame(x, y, z), hub, Enum.Material.Metal, 'Cylinder'));
}

export function tractor(b: Builder, seed: number): void {
  const body = [C.tractor, Color3.fromRGB(200, 50, 40), Color3.fromRGB(70, 110, 170)][seed % 3];
  b.part(new Vector3(5, 4, 9), new CFrame(0, 4.5, -2), body, Enum.Material.Metal);
  b.part(new Vector3(5.2, 1, 9.2), new CFrame(0, 6.8, -2), body.Lerp(Color3.fromRGB(0, 0, 0), 0.2), Enum.Material.Metal);
  ghost(b.part(new Vector3(4.6, 3, 0.3), new CFrame(0, 4.5, -6.6), C.metal, Enum.Material.DiamondPlate));
  // Cab: four posts, glass, roof.
  for (const x of [-2.6, 2.6]) for (const z of [1, 5]) b.part(new Vector3(0.4, 5.5, 0.4), new CFrame(x, 9.3, z), C.tyre, Enum.Material.Metal);
  window(b, new Vector3(5.2, 4.6, 4.2), new CFrame(0, 9.4, 3), true, false);
  b.part(new Vector3(6, 0.5, 5.4), new CFrame(0, 12.2, 3), body, Enum.Material.Metal);
  b.part(new Vector3(5.6, 3, 5), new CFrame(0, 5, 3), body, Enum.Material.Metal);
  // Exhaust stack with a cap.
  b.part(new Vector3(0.6, 5, 0.6), new CFrame(1.6, 9, -4.5), C.tyre, Enum.Material.Metal);
  ghost(b.part(new Vector3(0.8, 0.4, 0.8), new CFrame(1.6, 11.6, -4.5), C.tyre, Enum.Material.Metal));
  rustStreaks(b, 4, (i) => new CFrame(2.55, 4.5, -5 + i * 2), 3.4);
  for (const x of [-3.6, 3.6]) {
    wheel(b, x, 3.5, 3.5, 3.5, 1.8);
    wheel(b, x * 0.85, 2, -5, 2, 1.2);
  }
  for (const x of [-1.6, 1.6]) lamp(b, new CFrame(x, 5.5, -6.8), 30, new Vector3(0.9, 0.9, 0.3), new Vector3(0, 0, -1));
}

export function combine(b: Builder): void {
  const red = K.combine;
  b.part(new Vector3(10, 8, 16), new CFrame(0, 7, 2), red, Enum.Material.Metal);
  b.part(new Vector3(9, 4, 10), new CFrame(0, 13, 4), red, Enum.Material.Metal);
  // Cab up front.
  b.part(new Vector3(6, 0.6, 6), new CFrame(-1, 11.3, -6), red, Enum.Material.Metal);
  window(b, new Vector3(5.8, 5, 5.8), new CFrame(-1, 14, -6), true, false);
  b.part(new Vector3(6.4, 0.6, 6.4), new CFrame(-1, 16.8, -6), red, Enum.Material.Metal);
  // The header and reel across the front.
  b.part(new Vector3(24, 2, 5), new CFrame(0, 2.6, -11.5), C.metal, Enum.Material.DiamondPlate);
  b.part(new Vector3(24, 3, 0.5), new CFrame(0, 4, -9.2), red, Enum.Material.Metal);
  b.part(new Vector3(23, 3.6, 3.6), new CFrame(0, 6, -12.5), K.orange, Enum.Material.Metal, 'Cylinder').CanCollide = false;
  for (let i = 0; i < 6; i++)
    ghost(b.part(new Vector3(23.4, 0.3, 0.3), new CFrame(0, 6, -12.5).mul(CFrame.Angles((i / 6) * math.pi, 0, 0)).mul(new CFrame(0, 1.9, 0)), C.metal, Enum.Material.Metal));
  // The unloading auger swung out to one side.
  b.part(new Vector3(14, 1.4, 1.4), new CFrame(10, 14, 4).mul(CFrame.Angles(0, 0, 0.15)), red, Enum.Material.Metal, 'Cylinder');
  rustStreaks(b, 5, (i) => new CFrame(5.05, 7, -3 + i * 3), 5);
  for (const x of [-5.8, 5.8]) {
    wheel(b, x, 4, -3, 4, 2.4, C.metal);
    wheel(b, x, 2.4, 8, 2.4, 1.6, C.metal);
  }
  lamp(b, new CFrame(-1, 17.4, -8.8), 34, new Vector3(1.2, 0.8, 0.4), new Vector3(0, 0, -1));
}

export function truck(b: Builder, seed: number): void {
  const paint = [K.truck, Color3.fromRGB(180, 40, 40), Color3.fromRGB(230, 220, 200)][seed % 3];
  b.part(new Vector3(7, 2.6, 18), new CFrame(0, 3.2, 0), paint, Enum.Material.Metal);
  b.part(new Vector3(7, 3, 6), new CFrame(0, 5.5, -1), paint, Enum.Material.Metal);
  window(b, new Vector3(6.6, 2.4, 0.2), new CFrame(0, 6, -4.1).mul(CFrame.Angles(-0.35, 0, 0)), true, false);
  window(b, new Vector3(6.6, 2.2, 0.2), new CFrame(0, 6, 2.05), false, false);
  b.part(new Vector3(7, 0.5, 5.6), new CFrame(0, 7.2, -1), paint, Enum.Material.Metal);
  // Hood, grille, bumper and the bed with a few bales in it.
  b.part(new Vector3(7, 1.4, 5), new CFrame(0, 4.9, -6.6), paint, Enum.Material.Metal);
  ghost(b.part(new Vector3(5, 1.6, 0.2), new CFrame(0, 3.9, -9.05), C.metal, Enum.Material.DiamondPlate));
  b.part(new Vector3(7.4, 0.8, 0.8), new CFrame(0, 2.4, -9.2), C.metal, Enum.Material.Metal);
  for (const s of [-1, 1]) b.part(new Vector3(0.4, 2, 8), new CFrame(s * 3.3, 5.3, 5), paint, Enum.Material.Metal);
  b.part(new Vector3(7, 2, 0.4), new CFrame(0, 5.3, 8.8), paint, Enum.Material.Metal);
  for (let i = 0; i < 2; i++) hay(b.part(new Vector3(3, 2.4, 4), new CFrame(-1.5 + i * 3, 5.7, 5), C.hay, Enum.Material.Fabric));
  rustStreaks(b, 3, (i) => new CFrame(3.55, 3, -6 + i * 5), 2);
  for (const x of [-3.4, 3.4]) for (const z of [-6, 6]) wheel(b, x, 1.9, z, 1.9, 1.2, C.metal);
  for (const x of [-2.6, 2.6]) lamp(b, new CFrame(x, 4.4, -9.1), 30, new Vector3(1, 0.7, 0.3), new Vector3(0, 0, -1));
}

// ---------------------------------------------------------------- fences (6.09)

/** A 32-stud run of fence in one of three styles, with a gate in rail and picket runs. */
export function fence(b: Builder, style: number): void {
  const len = 32;
  if (style === FENCE.wire) {
    for (let i = 0; i <= 4; i++) {
      b.part(new Vector3(0.5, 5, 0.5), new CFrame(-len / 2 + i * 8, 2.5, 0), i % 4 === 0 ? C.wood : C.metal, i % 4 === 0 ? Enum.Material.Wood : Enum.Material.Metal);
    }
    for (const y of [1.2, 2.4, 3.6, 4.6]) ghost(b.part(new Vector3(len, 0.08, 0.08), new CFrame(0, y, 0), C.metal, Enum.Material.Metal));
    for (let i = 0; i < 8; i++) ghost(b.part(new Vector3(0.12, 0.3, 0.12), new CFrame(-len / 2 + 2 + i * 4, 4.6, 0), C.metal, Enum.Material.Metal));
    return;
  }
  const gateAt = 1; // the gate fills the second bay
  const posts = style === FENCE.picket ? 5 : 5;
  const bay = len / (posts - 1);
  for (let i = 0; i < posts; i++)
    b.part(new Vector3(style === FENCE.picket ? 0.8 : 1, style === FENCE.picket ? 4.4 : 5, style === FENCE.picket ? 0.8 : 1), new CFrame(-len / 2 + i * bay, style === FENCE.picket ? 2.2 : 2.5, 0), style === FENCE.picket ? K.white : C.wood, Enum.Material.Wood);
  for (let i = 0; i < posts - 1; i++) {
    const x = -len / 2 + (i + 0.5) * bay;
    if (i === gateAt) {
      // An open gate swung out from its post.
      const hinge = new CFrame(-len / 2 + i * bay, 0, 0).mul(CFrame.Angles(0, -1.1, 0));
      for (const y of [1.2, 3.4]) b.part(new Vector3(bay - 0.6, 0.5, 0.25), hinge.mul(new CFrame((bay - 0.6) / 2, y, 0)), style === FENCE.picket ? K.white : C.wood, Enum.Material.Wood).CanCollide = false;
      ghost(b.part(new Vector3(bay * 1.05, 0.4, 0.25), hinge.mul(new CFrame((bay - 0.6) / 2, 2.3, 0)).mul(CFrame.Angles(0, 0, 0.4)), style === FENCE.picket ? K.white : C.wood, Enum.Material.Wood));
      continue;
    }
    if (style === FENCE.picket) {
      for (const y of [1.2, 3]) breakable(b.part(new Vector3(bay, 0.4, 0.25), new CFrame(x, y, 0.3), K.white, Enum.Material.Wood), 'rail');
      for (let k = 0; k < 6; k++)
        breakable(b.part(new Vector3(0.9, 3.8, 0.2), new CFrame(-len / 2 + i * bay + 0.9 + k * (bay - 1.2) / 5.5, 1.9, 0.5), K.white, Enum.Material.Wood), 'rail');
    } else {
      for (const y of [1.8, 3.6]) breakable(b.part(new Vector3(bay + 0.6, 0.7, 0.4), new CFrame(x, y, 0).mul(CFrame.Angles(0, 0, (((i * 37) % 5) - 2) * 0.01)), C.wood, Enum.Material.WoodPlanks), 'rail');
    }
  }
}

// ---------------------------------------------------------------- hay (6.10, 6.11)

export function bales(b: Builder, square: boolean): void {
  if (square) {
    const at = (x: number, y: number, z: number, yaw = 0) => hay(b.part(new Vector3(5, 3, 3.2), new CFrame(x, y + 1.5, z).mul(CFrame.Angles(0, yaw, 0)), C.hay, Enum.Material.Fabric));
    for (let i = 0; i < 3; i++) at(-5 + i * 5, 0, 0);
    for (let i = 0; i < 3; i++) at(-5 + i * 5, 0, 3.4);
    for (let i = 0; i < 2; i++) at(-2.5 + i * 5, 3, 1.7);
    at(0, 6, 1.7, 0.2);
    return;
  }
  for (const z of [0, 7.4]) {
    hay(b.part(new Vector3(6, 7, 7), new CFrame(0, 3.5, z), C.hay, Enum.Material.Fabric, 'Cylinder'));
    for (const x of [-1.5, 1.5]) ghost(b.part(new Vector3(0.2, 7.1, 7.1), new CFrame(x, 3.5, z), C.darkWood, Enum.Material.Fabric, 'Cylinder'));
  }
  hay(b.part(new Vector3(6, 7, 7), new CFrame(0, 9.6, 3.7), C.hay, Enum.Material.Fabric, 'Cylinder'));
}

/** The King of the Haystack hill: a broad stepped mound of hay, a bale ramp, and a flagpole. */
export function hillMound(b: Builder): void {
  const layers = [[19, 5], [15.5, 5], [12, 5], [8.5, 4.5]] as const;
  let y = 0;
  for (const [r, h] of layers) {
    hay(b.part(new Vector3(h, r * 2, r * 2), new CFrame(0, y + h / 2, 0).mul(UP), C.hay.Lerp(C.darkWood, (y / 20) * 0.15), Enum.Material.Fabric, 'Cylinder'));
    y += h;
  }
  // Loose straw tufts round the base.
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * math.pi * 2;
    hay(ghost(b.part(new Vector3(3, 1.2, 2), new CFrame(math.cos(a) * 19.5, 0.4, math.sin(a) * 19.5).mul(CFrame.Angles(0, -a, 0.3)), C.hay, Enum.Material.Fabric)));
  }
  // A ramp of square bales stepping up one side, each step a hop higher, to the top.
  for (let i = 0; i < 8; i++) {
    const top = 2.4 * (i + 1);
    hay(b.part(new Vector3(6, top, 4), new CFrame(0, top / 2, -35 + i * 4), C.hay, Enum.Material.Fabric));
  }
  // The flagpole on top, with a yellow pennant.
  b.part(new Vector3(0.5, 16, 0.5), new CFrame(5, y + 8, 5), C.darkWood, Enum.Material.Wood);
  ghost(b.part(new Vector3(0.15, 3.5, 6), new CFrame(5, y + 14, 8), C.gold, Enum.Material.Fabric));
  b.part(new Vector3(0.9, 0.9, 0.9), new CFrame(5, y + 16.2, 5), C.gold, Enum.Material.Metal, 'Ball');
}

// ---------------------------------------------------------------- small cover (6.12)

export function clutter(b: Builder, variant: number): void {
  if (variant === CLUTTER.trough) {
    b.part(new Vector3(10, 2.6, 3.4), new CFrame(0, 1.8, 0), C.darkWood, Enum.Material.WoodPlanks);
    ghost(b.part(new Vector3(9.2, 0.2, 2.6), new CFrame(0, 3, 0), K.water, Enum.Material.Glass)).Transparency = 0.2;
    for (const x of [-4, 4]) b.part(new Vector3(0.8, 1, 3.8), new CFrame(x, 0.5, 0), C.darkWood, Enum.Material.Wood);
    return;
  }
  if (variant === CLUTTER.tank) {
    b.part(new Vector3(12, 7, 7), new CFrame(0, 5.5, 0), C.metal, Enum.Material.CorrodedMetal, 'Cylinder');
    for (const x of [-4, 4]) b.part(new Vector3(1, 2.4, 6), new CFrame(x, 1.2, 0), C.darkWood, Enum.Material.Wood);
    for (const x of [-5.5, 0, 5.5]) ghost(b.part(new Vector3(0.3, 7.2, 7.2), new CFrame(x, 5.5, 0), C.darkWood, Enum.Material.Metal, 'Cylinder'));
    rustStreaks(b, 4, (i) => new CFrame(-4 + i * 2.6, 6, 3.55), 3);
    return;
  }
  if (variant === CLUTTER.barrels) {
    for (const [x, z, y] of [[0, 0, 0], [3, 0.6, 0], [1.4, 2.8, 0], [1.5, 1.2, 4.1]] as const) {
      breakable(b.part(new Vector3(4, 3, 3), new CFrame(x, y + 2, z).mul(UP), C.wood, Enum.Material.WoodPlanks, 'Cylinder'), 'crate', 2);
      for (const yy of [0.8, 3.2]) ghost(b.part(new Vector3(0.3, 3.1, 3.1), new CFrame(x, y + yy, z).mul(UP), C.tyre, Enum.Material.Metal, 'Cylinder'));
    }
    return;
  }
  if (variant === CLUTTER.crates) {
    for (const [x, y, z, yaw] of [[0, 0, 0, 0], [4.2, 0, 0.4, 0.1], [2, 3.8, 0.2, -0.15], [-0.5, 0, 4, 0.3]] as const) {
      const c = breakable(b.part(new Vector3(3.8, 3.8, 3.8), new CFrame(x, y + 1.9, z).mul(CFrame.Angles(0, yaw, 0)), C.wood, Enum.Material.WoodPlanks), 'crate', 2);
      for (const tilt of [0.78, -0.78]) {
        const slat = ghost(b.part(new Vector3(0.4, 5, 0.1), new CFrame(x, y + 1.9, z).mul(CFrame.Angles(0, yaw, 0)).mul(new CFrame(0, 0, -1.95)).mul(CFrame.Angles(0, 0, tilt)), C.darkWood, Enum.Material.Wood));
        slat.Parent = c;
      }
    }
    return;
  }
  if (variant === CLUTTER.wheelbarrow) {
    b.part(new Vector3(3, 1.8, 4.4), new CFrame(0, 2.6, 0).mul(CFrame.Angles(0.1, 0, 0)), Color3.fromRGB(60, 110, 70), Enum.Material.Metal);
    hay(ghost(b.part(new Vector3(2.6, 0.8, 3.8), new CFrame(0, 3.6, 0), C.hay, Enum.Material.Fabric)));
    b.part(new Vector3(0.5, 2, 2), new CFrame(0, 1, -2.8), C.tyre, Enum.Material.Rubber, 'Cylinder');
    for (const x of [-1.2, 1.2]) {
      ghost(b.part(new Vector3(0.25, 0.25, 4), new CFrame(x, 2.4, 3.6).mul(CFrame.Angles(0.25, 0, 0)), C.wood, Enum.Material.Wood));
      ghost(b.part(new Vector3(0.25, 1.8, 0.25), new CFrame(x, 0.9, 1.4), C.metal, Enum.Material.Metal));
    }
    return;
  }
  // Milk cans and a crate to stand them by.
  for (const [x, z] of [[0, 0], [1.6, 0.4], [0.7, 1.6], [-1, 1.2]] as const) {
    b.part(new Vector3(2.6, 1.4, 1.4), new CFrame(x, 1.3, z).mul(UP), C.metal, Enum.Material.Metal, 'Cylinder');
    ghost(b.part(new Vector3(0.6, 0.9, 0.9), new CFrame(x, 2.9, z).mul(UP), C.metal, Enum.Material.Metal, 'Cylinder'));
  }
  breakable(b.part(new Vector3(3.4, 3, 3.4), new CFrame(-2.8, 1.5, -1.6).mul(CFrame.Angles(0, 0.3, 0)), C.wood, Enum.Material.WoodPlanks), 'crate', 2);
}

// ---------------------------------------------------------------- scarecrow (6.13)

export function scarecrow(b: Builder, pose: number, seed: number): void {
  const shirt = [Color3.fromRGB(170, 50, 40), Color3.fromRGB(60, 90, 150), Color3.fromRGB(200, 160, 60), Color3.fromRGB(90, 120, 70)][seed % 4];
  const lean = pose === 3 ? 0.25 : 0;
  const root = new CFrame(0, 0, 0).mul(CFrame.Angles(0, 0, lean));
  b.part(new Vector3(0.5, 9, 0.5), root.mul(new CFrame(0, 4.5, 0)), C.darkWood, Enum.Material.Wood);
  // Body: a stuffed shirt and dungarees.
  b.part(new Vector3(2.8, 3, 1.4), root.mul(new CFrame(0, 7, 0)), shirt, Enum.Material.Fabric);
  b.part(new Vector3(2.6, 1.6, 1.3), root.mul(new CFrame(0, 5, 0)), K.blue, Enum.Material.Fabric);
  for (const x of [-0.7, 0.7]) ghost(b.part(new Vector3(0.9, 3, 0.9), root.mul(new CFrame(x, 3.2, 0)).mul(CFrame.Angles(0, 0, x * -0.1)), K.blue, Enum.Material.Fabric));
  // Arms out on the crossbar, one raised in a wave for pose 1, both drooping for pose 2.
  for (const side of [-1, 1]) {
    let tilt = 0;
    if (pose === 1 && side > 0) tilt = 1.0;
    if (pose === 2) tilt = -0.6;
    const arm = root.mul(new CFrame(side * 1.4, 8.1, 0)).mul(CFrame.Angles(0, 0, side * tilt)).mul(new CFrame(side * 1.6, 0, 0));
    b.part(new Vector3(3.2, 0.8, 0.8), arm, shirt, Enum.Material.Fabric);
    hay(ghost(b.part(new Vector3(0.6, 0.7, 0.7), arm.mul(new CFrame(side * 1.8, 0, 0)), C.hay, Enum.Material.Fabric)));
  }
  // Burlap head with a stitched face, a straw hat at an angle.
  const headTilt = pose === 2 ? 0.4 : pose === 1 ? -0.15 : 0.1;
  const head = root.mul(new CFrame(0, 9.6, 0)).mul(CFrame.Angles(0, 0, headTilt));
  b.part(new Vector3(2, 2.2, 2), head, K.burlap, Enum.Material.Fabric, 'Ball');
  for (const x of [-0.45, 0.45]) ghost(b.part(new Vector3(0.35, 0.35, 0.1), head.mul(new CFrame(x, 0.25, -0.98)), C.tyre));
  ghost(b.part(new Vector3(1, 0.15, 0.1), head.mul(new CFrame(0, -0.4, -0.97)), C.tyre));
  ghost(b.part(new Vector3(0.2, 3.8, 3.8), head.mul(new CFrame(0, 1, 0)).mul(CFrame.Angles(0.1, 0, 0.15)).mul(UP), C.hay, Enum.Material.Fabric, 'Cylinder'));
  ghost(b.part(new Vector3(1.2, 1.6, 1.6), head.mul(new CFrame(0, 1.6, 0)).mul(UP), C.hay, Enum.Material.Fabric, 'Cylinder'));
  // A crow perched on the hat, now and then.
  if (seed % 3 === 0) {
    ghost(b.part(new Vector3(0.8, 0.8, 1.4), head.mul(new CFrame(0.3, 2.8, 0)), C.tyre, Enum.Material.SmoothPlastic, 'Ball'));
    ghost(b.part(new Vector3(0.2, 0.2, 0.5), head.mul(new CFrame(0.3, 2.9, -0.85)), K.orange));
  }
}

// ---------------------------------------------------------------- entrance (6.14)

function sign(part: BasePart, text: string, face: Enum.NormalId, color = Color3.fromRGB(70, 44, 26)): void {
  const gui = new Instance('SurfaceGui');
  gui.Face = face;
  gui.SizingMode = Enum.SurfaceGuiSizingMode.PixelsPerStud;
  gui.PixelsPerStud = 40;
  gui.LightInfluence = 1;
  const label = new Instance('TextLabel');
  label.Size = UDim2.fromScale(1, 1);
  label.BackgroundTransparency = 1;
  label.Text = text;
  label.TextScaled = true;
  label.Font = Enum.Font.FredokaOne;
  label.TextColor3 = color;
  label.Parent = gui;
  gui.Parent = part;
}

/** The farm-name arch over the drive, with a mailbox and a signpost beside it. */
export function arch(b: Builder, name: string): void {
  const span = 20;
  for (const x of [-span / 2, span / 2]) {
    b.part(new Vector3(1.6, 16, 1.6), new CFrame(x, 8, 0), C.darkWood, Enum.Material.Wood);
    b.part(new Vector3(2.4, 2, 2.4), new CFrame(x, 0.6, 0), K.stone, Enum.Material.Cobblestone);
  }
  b.part(new Vector3(span + 4, 1.2, 1.2), new CFrame(0, 16, 0), C.darkWood, Enum.Material.Wood);
  const board = b.part(new Vector3(span - 2, 3.4, 0.4), new CFrame(0, 13.2, 0), K.cream, Enum.Material.WoodPlanks);
  for (const x of [-6, 6]) ghost(b.part(new Vector3(0.15, 1.4, 0.15), new CFrame(x, 15.2, 0), C.metal, Enum.Material.Metal));
  sign(board, name, Enum.NormalId.Front);
  sign(board, name, Enum.NormalId.Back);
  for (const x of [-span / 2, span / 2]) lamp(b, new CFrame(x, 17.2, 0), 26, new Vector3(1, 1.2, 1));
  // Mailbox on its post.
  b.part(new Vector3(0.5, 4, 0.5), new CFrame(span / 2 + 4, 2, -2), C.wood, Enum.Material.Wood);
  b.part(new Vector3(1.6, 1.6, 2.8), new CFrame(span / 2 + 4, 4.6, -2), Color3.fromRGB(190, 40, 40), Enum.Material.Metal);
  ghost(b.part(new Vector3(0.1, 1, 0.3), new CFrame(span / 2 + 4.9, 5.2, -1.2), K.orange, Enum.Material.Metal));
  // A signpost with arrows.
  b.part(new Vector3(0.6, 9, 0.6), new CFrame(-span / 2 - 5, 4.5, -2), C.wood, Enum.Material.Wood);
  const words = ['BARN', 'POND', 'WINDMILL'];
  words.forEach((w, i) => {
    const arrow = b.part(new Vector3(5, 1.1, 0.3), new CFrame(-span / 2 - 5, 7.6 - i * 1.5, -2).mul(CFrame.Angles(0, (i - 1) * 0.9, 0)).mul(new CFrame(2, 0, 0)), K.cream, Enum.Material.WoodPlanks);
    sign(arrow, w, Enum.NormalId.Front);
    sign(arrow, w, Enum.NormalId.Back);
  });
}

// ---------------------------------------------------------------- beehive (6.15)

export function beehive(b: Builder): void {
  b.part(new Vector3(4, 1.4, 4), new CFrame(0, 0.7, 0), C.darkWood, Enum.Material.Wood);
  for (let i = 0; i < 3; i++)
    b.part(new Vector3(3.4, 1.5, 3.4), new CFrame(0, 2.2 + i * 1.55, 0).mul(CFrame.Angles(0, (i - 1) * 0.04, 0)), i === 1 ? K.cream : K.white, Enum.Material.WoodPlanks);
  b.part(new Vector3(3.9, 0.5, 3.9), new CFrame(0, 6.6, 0), C.roof, Enum.Material.Slate);
  ghost(b.part(new Vector3(1.6, 0.3, 0.1), new CFrame(0, 1.7, -1.72), C.tyre));
  // The bees: a lazy drift normally; breakables.ts turns it up when the hive is stirred.
  const at = new Instance('Attachment');
  at.Position = new Vector3(0, 3, 0);
  at.Parent = b.model.FindFirstChildWhichIsA('BasePart');
  const bees = new Instance('ParticleEmitter');
  bees.Name = 'Bees';
  bees.Texture = 'rbxasset://textures/particles/sparkles_main.dds';
  bees.Color = new ColorSequence(Color3.fromRGB(255, 210, 40));
  bees.Size = new NumberSequence(0.25);
  bees.Lifetime = new NumberRange(1.5, 2.5);
  bees.Speed = new NumberRange(2, 4);
  bees.SpreadAngle = new Vector2(180, 180);
  bees.RotSpeed = new NumberRange(-200, 200);
  bees.Drag = 2;
  bees.Rate = 6;
  bees.Parent = at;
  CollectionService.AddTag(b.model, 'Beehive');
}
