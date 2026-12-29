import { CollectionService, ReplicatedStorage } from '@rbxts/services';
import { CLUTTER, FENCE } from 'shared/mapgen';
import { TEAM_COLORS } from 'shared/net';
import { Builder, C, UP } from './builder';
import { artFit, hideShell, placeArt, weldArt } from './dress';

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
 *   "Vane": a weathervane's rooster and arrow (a model pivoting on its spindle), for clients to
 *   swing slowly with the wind. "Flag": a flag's cloth, with a "Hinge" CFrame attribute (it
 *   swings about the hinge's Y axis) for clients to flutter.
 *
 * Roofs are boards (boardRoof) over gable walls built up to the same profile (gableFill), so
 * they overhang the walls and gable ends with a real edge, the way roofs do.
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

/** Weld a cosmetic piece to `to`, so it goes wherever that part is moved. */
function weld(to: BasePart, p: BasePart): void {
  const w = new Instance('WeldConstraint');
  w.Part0 = to;
  w.Part1 = p;
  w.Parent = p;
  p.Anchored = false;
  p.Massless = true;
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
  // Hanging and wall lamps get an iron lantern cage round the glowing glass (headlamps don't).
  if (!spot && glow.Parent) placeArt(glow.Parent, 'lantern', glow.CFrame, undefined, glow.Size.Y / 1.6);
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
    if (!p.IsA('BasePart') || p.Material !== Enum.Material.Slate || p.Transparency >= 1) continue; // not hidden roofs
    let at: CFrame;
    let size: Vector3;
    if (p.IsA('WedgePart')) {
      // The slope runs from the low -Z edge up to the tall +Z face; its normal leans to -Z.
      const s = p.Size;
      const n = new Vector3(0, s.Z, -s.Y).Unit;
      at = p.CFrame.mul(CFrame.fromMatrix(n.mul(0.25), new Vector3(1, 0, 0), n));
      size = new Vector3(s.X, 0.5, math.sqrt(s.Y * s.Y + s.Z * s.Z));
    } else if (p.IsA('Part') && p.Shape === Enum.PartType.Block && p.CFrame.UpVector.Y > 0.5) {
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

/** A point in a roof's profile: across the building (x) and up (y). */
export type P2 = [number, number];

/**
 * A roof of flat boards over a profile drawn across the building (local X across, Y up, the
 * ridge along Z): `pts` runs over the top from the right eave to the left eave, each point on
 * the boards' underside, so walls and gables built up to the profile sit snugly under them.
 * Each board runs just far enough past a joint that its outer face meets its neighbour's in a
 * clean crease; the eave boards run `eave` on past the walls, and every board `rake` past both
 * gable ends (z0 and z1), so the roof overhangs all round with a real edge rather than showing
 * a solid block's end. `frame` places the whole roof (a quarter turn runs the ridge along X).
 * Optional white fascia boards finish the eaves, and a round ridge roll covers the apex.
 */
export function boardRoof(
  b: Builder,
  frame: CFrame,
  pts: P2[],
  z0: number,
  z1: number,
  thick: number,
  eave: number,
  rake: number,
  color: Color3 = C.roof,
  material: Enum.Material = Enum.Material.Slate,
  fascia?: Color3,
  ridge?: Color3,
): BasePart[] {
  const boards: BasePart[] = [];
  const n = pts.size() - 1;
  const dirs: Vector2[] = [];
  for (let i = 0; i < n; i++) dirs.push(new Vector2(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]).Unit);
  // How far a board runs past a joint for the outer faces to meet: thick * tan(half the turn).
  const joint = (a: Vector2, c: Vector2) => thick * math.tan(math.acos(math.clamp(a.Dot(c), -1, 1)) / 2);
  const zc = (z0 + z1) / 2;
  for (let i = 0; i < n; i++) {
    const a = new Vector2(pts[i][0], pts[i][1]);
    const c = new Vector2(pts[i + 1][0], pts[i + 1][1]);
    const u = dirs[i];
    const out = new Vector2(u.Y, -u.X);
    const extA = i === 0 ? eave : joint(dirs[i - 1], u);
    const extC = i === n - 1 ? eave : joint(u, dirs[i + 1]);
    const len = c.sub(a).Magnitude + extA + extC;
    const mid = a.add(c).mul(0.5).add(u.mul((extC - extA) / 2)).add(out.mul(thick / 2));
    const cf = frame.mul(CFrame.fromMatrix(new Vector3(mid.X, mid.Y, zc), new Vector3(u.X, u.Y, 0), new Vector3(out.X, out.Y, 0)));
    // Neighbours a hair different in length, so their end faces never share a plane and flicker.
    const depth = z1 - z0 + rake * 2 + (i % 2) * 0.04;
    boards.push(b.part(new Vector3(len, thick, depth), cf, color, material));
    if (fascia && (i === 0 || i === n - 1)) {
      // A white board capping the eave's cut end.
      const endAt = i === 0 ? a.sub(u.mul(extA + 0.15)) : c.add(u.mul(extC + 0.15));
      const at = endAt.add(out.mul(thick / 2));
      ghost(b.part(new Vector3(0.3, thick + 0.25, depth + 0.1), frame.mul(CFrame.fromMatrix(new Vector3(at.X, at.Y, zc), new Vector3(u.X, u.Y, 0), new Vector3(out.X, out.Y, 0))), fascia));
    }
  }
  if (ridge) {
    // The apex is the highest point; a roll sits along it, half sunk into the crease.
    let top = 0;
    for (let i = 1; i < n; i++) if (pts[i][1] > pts[top][1]) top = i;
    if (top > 0 && top < n) {
      const half = math.acos(math.clamp(dirs[top - 1].Dot(dirs[top]), -1, 1)) / 2;
      const y = pts[top][1] + thick / math.cos(half);
      const roll = thick * 0.9;
      b.part(new Vector3(z1 - z0 + rake * 2 + 0.2, roll, roll), frame.mul(new CFrame(pts[top][0], y - roll * 0.2, zc)).mul(CFrame.Angles(0, math.pi / 2, 0)), ridge, Enum.Material.Metal, 'Cylinder');
    }
  }
  return boards;
}

/**
 * The wall that closes a gable, built exactly up to the roof's underside: `half` is the right
 * half of the profile from the eave to the ridge (x falling to 0). Each band between two profile
 * points is a block across the middle and a wedge either side, so it takes few parts. `z` is the
 * wall's centre plane, in `frame` like boardRoof.
 */
export function gableFill(b: Builder, frame: CFrame, half: P2[], z: number, thick: number, color: Color3, material: Enum.Material = Enum.Material.WoodPlanks): BasePart[] {
  const parts: BasePart[] = [];
  for (let i = 0; i < half.size() - 1; i++) {
    const [xa, ya] = half[i];
    const [xb, yb] = half[i + 1];
    const tall = yb - ya;
    const y = (ya + yb) / 2;
    if (xb > 0.01) parts.push(b.part(new Vector3(xb * 2, tall, thick), frame.mul(new CFrame(0, y, z)), color, material));
    for (const side of [-1, 1])
      // Wedges are tall at +Z: turned so that face stands at the inner edge.
      parts.push(b.part(new Vector3(thick, tall, xa - xb), frame.mul(new CFrame((side * (xa + xb)) / 2, y, z)).mul(CFrame.Angles(0, (-side * math.pi) / 2, 0)), color, material, 'Wedge'));
  }
  return parts;
}

/** White boards up a gable's sloping edges, just under the roof: `pts` as boardRoof, `z` the trim's centre. */
export function rakeTrim(b: Builder, frame: CFrame, pts: P2[], z: number, width: number, thick: number, color: Color3 = C.trim): void {
  for (let i = 0; i < pts.size() - 1; i++) {
    const a = new Vector2(pts[i][0], pts[i][1]);
    const c = new Vector2(pts[i + 1][0], pts[i + 1][1]);
    const u = c.sub(a).Unit;
    const out = new Vector2(u.Y, -u.X);
    const mid = a.add(c).mul(0.5).sub(out.mul(width / 2));
    ghost(b.part(new Vector3(c.sub(a).Magnitude, width, thick), frame.mul(CFrame.fromMatrix(new Vector3(mid.X, mid.Y, z), new Vector3(u.X, u.Y, 0), new Vector3(out.X, out.Y, 0))), color));
  }
}

const IRON = Color3.fromRGB(46, 42, 40);
const BRASS = Color3.fromRGB(206, 164, 72);

/**
 * A rooster weathervane standing on `base` (the foot of its spindle, on a roof's peak): fixed
 * compass arms, and over them a brass rooster on an iron arrow. The rooster and arrow are the
 * model "Vane" (tagged "Vane"), pivoting on the spindle's axis, for clients to swing slowly with
 * the wind. All cosmetic.
 */
export function weathervane(b: Builder, base: CFrame, size = 1): void {
  const s = size;
  const at = (x: number, y: number, z: number) => base.mul(new CFrame(x * s, y * s, z * s));
  ghost(b.part(new Vector3(0.25, 4.2, 0.25).mul(s), at(0, 2.1, 0), IRON, Enum.Material.Metal));
  ghost(b.part(new Vector3(0.6, 0.6, 0.6).mul(s), at(0, 0.5, 0), BRASS, Enum.Material.Metal, 'Ball'));
  ghost(b.part(new Vector3(2.8, 0.14, 0.14).mul(s), at(0, 2.3, 0), IRON, Enum.Material.Metal));
  ghost(b.part(new Vector3(0.14, 0.14, 2.8).mul(s), at(0, 2.3, 0), IRON, Enum.Material.Metal));
  const vane = new Instance('Model');
  vane.Name = 'Vane';
  const bit = (size3: Vector3, cf: CFrame, color: Color3, kind: 'Block' | 'Ball' = 'Block') => {
    const p = ghost(b.part(size3.mul(s), cf, color, Enum.Material.Metal, kind));
    p.Parent = vane;
    return p;
  };
  // The arrow: shaft, a diamond point and a fletched tail.
  const shaft = bit(new Vector3(0.14, 0.14, 3.6), at(0, 3.3, 0), IRON);
  bit(new Vector3(0.12, 0.6, 0.6), at(0, 3.3, -1.9).mul(CFrame.Angles(math.rad(45), 0, 0)), IRON);
  bit(new Vector3(0.1, 0.9, 0.8), at(0, 3.4, 1.7).mul(CFrame.Angles(-0.3, 0, 0)), IRON);
  // The rooster: body, tail, neck and head with a comb.
  bit(new Vector3(0.16, 0.9, 1.4), at(0, 4.15, 0), BRASS);
  bit(new Vector3(0.16, 1.3, 0.6), at(0, 4.55, 0.75).mul(CFrame.Angles(0.45, 0, 0)), BRASS);
  bit(new Vector3(0.16, 0.8, 0.4), at(0, 4.75, -0.55).mul(CFrame.Angles(-0.25, 0, 0)), BRASS);
  bit(new Vector3(0.16, 0.35, 0.5), at(0, 5.2, -0.7), Color3.fromRGB(190, 60, 40));
  vane.PrimaryPart = shaft;
  vane.Parent = b.model;
  CollectionService.AddTag(vane, 'Vane');
}

/**
 * A cupola astride a ridge at height `ridge` (its foot sunk into the roof): a box in `wall`,
 * white corner boards and louvres, a little pitched cap and the weathervane.
 */
export function cupola(b: Builder, ridge: number, z: number, w: number, wall: Color3): void {
  const tall = w;
  const y0 = ridge - tall * 0.3;
  b.part(new Vector3(w, tall, w), new CFrame(0, y0 + tall / 2, z), wall, Enum.Material.WoodPlanks);
  // Louvres: two crossed boards, so each face shows a white slatted panel.
  for (const a of [0, math.pi / 2]) ghost(b.part(new Vector3(w * 0.62, tall * 0.42, w + 0.12), new CFrame(0, ridge + tall * 0.36, z).mul(CFrame.Angles(0, a, 0)), C.trim, Enum.Material.WoodPlanks));
  for (const x of [-1, 1]) for (const zz of [-1, 1]) ghost(b.part(new Vector3(0.5, tall, 0.5), new CFrame((x * w) / 2, y0 + tall / 2, z + (zz * w) / 2), C.trim));
  const top = y0 + tall;
  const capW = w * 1.25;
  const capH = w * 0.42;
  for (const face of [-1, 1])
    b.part(new Vector3(capW, capH, capW / 2), new CFrame(0, top - 0.2 + capH / 2, z + (face * capW) / 4).mul(CFrame.Angles(0, face > 0 ? math.pi : 0, 0)), C.roof, Enum.Material.Slate, 'Wedge');
  weathervane(b, new CFrame(0, top - 0.2 + capH - 0.15, z), w / 6);
}

// ---------------------------------------------------------------- barn (6.01, 6.02)

/**
 * A barn from the kit: stone footing, plank walls with doorways front and back, sliding doors
 * pushed open, a gambrel roof of boards overhanging the walls with white trim up its gables, a
 * cupola and weathervane, and inside: stalls, a hayloft with a ladder, bales, lanterns hung from
 * tie beams and tools. Size 0 small, 1 medium, 2 long.
 */
export function barn(b: Builder, size: number, seed: number): void {
  const w = 40;
  const hw = w / 2;
  const d = size === 0 ? 44 : size === 1 ? 56 : 68;
  const h = 24;
  const t = 1.5;
  const door = 16;
  const doorH = 18;
  // The gambrel: steep lower slopes up to the knees, gentler upper ones to the ridge.
  const ridge = h + 19;
  const half: P2[] = [[hw, h], [12, h + 12], [0, ridge]];
  const profile: P2[] = [[hw, h], [12, h + 12], [0, ridge], [-12, h + 12], [-hw, h]];
  // The outside (and floor) is the shell a ready-made barn model replaces when there is one.
  b.shell = true;
  b.part(new Vector3(w + 2, 2.4, d + 2), new CFrame(0, -0.2, 0), K.stone, Enum.Material.Cobblestone);
  // The floor stops inside the walls (no faces shared with them); sills fill the doorways.
  b.part(new Vector3(w - 2 * t, 0.4, d - 2 * t), new CFrame(0, 1.2, 0), C.wood, Enum.Material.WoodPlanks);
  for (const face of [-1, 1]) b.part(new Vector3(door, 0.4, t), new CFrame(0, 1.2, face * (d / 2 - t / 2)), C.darkWood, Enum.Material.WoodPlanks);
  const y0 = 1;
  const wallH = h - y0;
  // Side walls run between the end walls, so no two walls share a face at the corners.
  for (const side of [-1, 1]) {
    b.part(new Vector3(t, wallH, d - 2 * t), new CFrame(side * (hw - t / 2), y0 + wallH / 2, 0), C.barnRed, Enum.Material.WoodPlanks);
    grime(b, d, new CFrame(side * (hw + 0.06), y0, 0).mul(CFrame.Angles(0, math.pi / 2, 0)));
  }
  for (const face of [-1, 1]) {
    const z = face * (d / 2 - t / 2);
    const jamb = (w - door) / 2;
    for (const side of [-1, 1])
      b.part(new Vector3(jamb, wallH, t), new CFrame(side * (door / 2 + jamb / 2), y0 + wallH / 2, z), C.barnRed, Enum.Material.WoodPlanks);
    b.part(new Vector3(door, wallH - doorH, t), new CFrame(0, y0 + doorH + (wallH - doorH) / 2, z), C.barnRed, Enum.Material.WoodPlanks);
    for (const side of [-1, 1]) grime(b, jamb, new CFrame(side * (door / 2 + jamb / 2), y0, face * (d / 2 + 0.06)));
    // Sliding doors, run back along their track beside the doorway, with the white X: the
    // track over the door head, rollers bridging the leaf's top to it.
    b.part(new Vector3(w - 2, 0.6, 0.6), new CFrame(0, y0 + doorH + 1.35, face * (d / 2 + 0.6)), C.darkWood, Enum.Material.Metal);
    for (const side of [-1, 1]) {
      const x = side * (door / 2 + door / 4 + 0.5);
      const leaf = b.part(new Vector3(door / 2, doorH, 0.6), new CFrame(x, y0 + doorH / 2, face * (d / 2 + 0.9)), C.barnRed, Enum.Material.WoodPlanks);
      leaf.CanCollide = false;
      // Framed, with an X in each of its two panels, fitted inside the leaf.
      braced(b, new CFrame(x, y0 + doorH / 2, face * (d / 2 + 1.3)), door / 2, doorH, 2, 0.7, 0.3);
      for (const dx of [-door / 8, door / 8])
        ghost(b.part(new Vector3(0.5, 1.1, 1.1), new CFrame(x + dx, y0 + doorH + 0.55, face * (d / 2 + 0.9)).mul(CFrame.Angles(0, math.pi / 2, 0)), C.darkWood, Enum.Material.Metal, 'Cylinder'));
      ghost(b.part(new Vector3(0.3, 2.4, 0.3), new CFrame(x - side * (door / 4 - 1.2), y0 + doorH / 2, face * (d / 2 + 1.55)), C.darkWood, Enum.Material.Metal));
    }
    // Trim round the doorway and along the foot of the gable; a hayloft door in the gable.
    b.part(new Vector3(door + 2, 1, 0.8), new CFrame(0, y0 + doorH + 0.5, face * (d / 2 + 0.3)), C.trim);
    b.part(new Vector3(w + 1, 1, 0.8), new CFrame(0, h, face * (d / 2 + 0.3)), C.trim);
    b.part(new Vector3(7, 7, 0.6), new CFrame(0, h + 6, face * (d / 2 + 0.3)), C.darkWood, Enum.Material.WoodPlanks);
    braced(b, new CFrame(0, h + 6, face * (d / 2 + 0.75)), 7, 7, 1, 0.6, 0.3);
    // A lamp over each doorway, under a little iron shade.
    b.shell = false;
    lamp(b, new CFrame(0, y0 + doorH + 2.5, face * (d / 2 + 0.75)), 30, new Vector3(1.4, 1, 1.4), new Vector3(0, -1, 0));
    b.shell = true;
    ghost(b.part(new Vector3(1.9, 0.3, 1.9), new CFrame(0, y0 + doorH + 3.15, face * (d / 2 + 0.8)), C.tyre, Enum.Material.Metal));
  }
  // The hay hoist beam over the front loft door, poking out past the roof, with its pulley.
  b.part(new Vector3(1, 1, 6), new CFrame(0, h + 12.5, -d / 2 - 2), C.darkWood, Enum.Material.Wood);
  ghost(b.part(new Vector3(0.6, 1, 0.6), new CFrame(0, h + 11.5, -d / 2 - 4.4), C.tyre, Enum.Material.Metal));
  ghost(b.part(new Vector3(0.1, 3.5, 0.1), new CFrame(0, h + 9.25, -d / 2 - 4.4), K.burlap, Enum.Material.Fabric));
  for (const x of [-hw, hw]) for (const z of [-d / 2, d / 2]) b.part(new Vector3(1.2, wallH, 1.2), new CFrame(x, y0 + wallH / 2, z), C.trim);
  // Windows down both sides, high up over the stalls and the loft.
  for (const side of [-1, 1])
    for (const z of [-d / 4, 0, d / 4]) framedWindow(b, new CFrame(side * (hw + 0.12), y0 + 14, z).mul(CFrame.Angles(0, math.pi / 2, 0)), 3.6, 4.4);
  // The roof, its gables closed in red planks under white rake boards, and the cupola.
  boardRoof(b, new CFrame(), profile, -d / 2, d / 2, 1, 1.8, 2, C.roof, Enum.Material.Slate, C.trim, C.roof.Lerp(C.tyre, 0.4));
  for (const face of [-1, 1]) {
    gableFill(b, new CFrame(), half, face * (d / 2 - t / 2), t, C.barnRed);
    rakeTrim(b, new CFrame(), profile, face * (d / 2 + 0.2), 1, 0.4);
  }
  cupola(b, ridge, 0, 6, C.barnRed);

  b.shell = false;
  // Inside. The plain parts are what you bump into and take cover behind (and what shows until the
  // models are in the library); the farm's own hay, stalls, mangers and tools are drawn over them.
  const at = (x: number, y: number, z: number, turn = 0) => b.origin.mul(new CFrame(x, y, z)).mul(CFrame.Angles(0, turn, 0));
  const baled = (size: Vector3, x: number, y: number, z: number, color = C.hay) => {
    const p = hay(b.part(size, new CFrame(x, y, z), color, Enum.Material.Fabric));
    // The bale lies along the box's longer side, every other one end for end.
    const long = size.Z > size.X;
    const flip = math.floor(x + z) % 2 === 0 ? math.pi : 0;
    if (artFit(b.model, 'bale', at(x, y, z, (long ? math.pi / 2 : 0) + flip), long ? new Vector3(size.Z, size.Y, size.X) : size).size() > 0) hideShell([p]);
  };
  // Stalls along the left wall.
  const stallW = 10;
  const n = math.floor((d - 20) / stallW);
  for (let i = 0; i <= n; i++) {
    const z = -d / 2 + 8 + i * stallW;
    const side = b.part(new Vector3(10, 5, 0.6), new CFrame(-hw + 6.5, y0 + 2.5, z), C.wood, Enum.Material.WoodPlanks);
    if (placeArt(b.model, 'stallwall', at(-hw + 6.5, y0 + 0.4, z))) hideShell([side]);
    if (i < n) {
      baled(new Vector3(6, 0.8, 7), -hw + 5, y0 + 0.4, z + stallW / 2);
      const crib = b.part(new Vector3(2.5, 1.6, 5), new CFrame(-hw + 2.6, y0 + 2.4, z + stallW / 2), C.darkWood, Enum.Material.WoodPlanks);
      if (placeArt(b.model, 'manger', at(-hw + 2.75, y0 + 0.4, z + stallW / 2))) hideShell([crib]);
    }
  }
  // Hayloft over the back third, a ladder up, bales on it.
  const loftY = 13;
  const loftD = d / 3;
  const front = d / 2 - loftD - t;
  b.part(new Vector3(w - 2 * t, 0.8, loftD), new CFrame(0, loftY, d / 2 - loftD / 2 - t), C.wood, Enum.Material.WoodPlanks);
  const posts = [-10, 10].map((x) => b.part(new Vector3(1.2, loftY - y0, 1.2), new CFrame(x, y0 + (loftY - y0) / 2, front), C.darkWood, Enum.Material.Wood));
  if (placeArt(b.model, 'loftfront', at(0, y0, front - 0.35))) {
    hideShell(posts);
    // Joists under the loft's boards, running back from the beam.
    for (let i = 0; i < 12; i++) ghost(b.part(new Vector3(0.45, 0.7, loftD - 0.6), new CFrame(-16.5 + i * 3, loftY - 0.75, d / 2 - loftD / 2 - t + 0.3), C.darkWood, Enum.Material.Wood));
  }
  ladder(b, loftY - y0 + 0.5, new CFrame(4, y0, front - 1.4));
  for (let i = 0; i < 4; i++) baled(new Vector3(7, 4, 5), -12 + i * 7.5, loftY + 2.4, d / 2 - 5, C.hay.Lerp(C.darkWood, (i % 3) * 0.06));
  baled(new Vector3(7, 4, 5), -8, loftY + 6.4, d / 2 - 5);
  // Bales on the floor to fight round, by the right wall.
  for (let i = 0; i < 3; i++) {
    baled(new Vector3(5, 3.5, 7), hw - 5, y0 + 1.75, -d / 2 + 10 + i * 8);
    if (i !== 1) baled(new Vector3(5, 3.5, 7), hw - 5, y0 + 5.25, -d / 2 + 10 + i * 8, C.hay.Lerp(C.darkWood, 0.08));
  }
  // Under the loft: the tack wall and a pair of barrels on the right, the feed bin and its sacks on
  // the left, clear of the back doorway. Nothing here until the models are in the library.
  const under = d / 2 - 8;
  if (placeArt(b.model, 'tackwall', at(hw - t - 0.3, y0 + 6.2, under, math.pi / 2)) && placeArt(b.model, 'feedbin', at(-hw + t + 1.6, y0 + 0.4, under + 0.5, -math.pi / 2))) {
    const bin = b.part(new Vector3(2.8, 2.7, 5.2), new CFrame(-hw + t + 1.6, y0 + 1.75, under + 0.5), C.wood, Enum.Material.WoodPlanks);
    bin.Transparency = 1;
    bin.CastShadow = false;
  }
  // Tie beams across under the roof, and a lantern hung from each.
  for (let i = 0; i < 3; i++) {
    const z = -d / 2 + d / 4 + (i * d) / 4;
    b.part(new Vector3(w - 2 * t, 1, 1), new CFrame(0, h - 0.5, z), C.darkWood, Enum.Material.Wood);
    ghost(b.part(new Vector3(0.15, 3.5, 0.15), new CFrame(0, h - 2.75, z), C.darkWood));
    lamp(b, new CFrame(0, h - 4.8, z), 34).SetAttribute('Indoor', true);
  }
}

// ---------------------------------------------------------------- silo (6.03)

export function silo(b: Builder, seed: number): void {
  const h = 48;
  const r = 9;
  // Everything here is the shell a ready-made silo replaces (the ladder's climbable truss is
  // not a part from the builder, so it stays).
  b.shell = true;
  b.part(new Vector3(2, r * 2 + 3, r * 2 + 3), new CFrame(0, 0.5, 0).mul(UP), K.stone, Enum.Material.Concrete, 'Cylinder');
  b.part(new Vector3(h, r * 2, r * 2), new CFrame(0, h / 2, 0).mul(UP), C.metal, Enum.Material.CorrodedMetal, 'Cylinder');
  for (let i = 0; i < 6; i++)
    ghost(b.part(new Vector3(0.5, r * 2 + 0.4, r * 2 + 0.4), new CFrame(0, 4 + i * 8, 0).mul(UP), C.darkWood, Enum.Material.Metal, 'Cylinder'));
  // A rim where the wall meets the dome, a domed cap and a little vent on top.
  ghost(b.part(new Vector3(0.7, r * 2 + 0.5, r * 2 + 0.5), new CFrame(0, h - 0.3, 0).mul(UP), C.darkWood, Enum.Material.Metal, 'Cylinder'));
  b.part(new Vector3(r * 2, r * 1.4, r * 2), new CFrame(0, h, 0), Color3.fromRGB(210, 214, 216), Enum.Material.Metal, 'Ball');
  b.part(new Vector3(1.6, 2.4, 2.4), new CFrame(0, h + 6.6, 0).mul(UP), C.metal, Enum.Material.Metal, 'Cylinder');
  // An access hatch at the foot, round the side from the ladder.
  b.part(new Vector3(3, 4.5, 0.5), new CFrame(0, 3.75, -(r - 0.1)), C.darkWood, Enum.Material.WoodPlanks);
  rustStreaks(b, 9, (i) => {
    const a = seed + i * 0.7;
    return new CFrame(math.cos(a) * (r + 0.05), h - 8 - (i % 4) * 9, math.sin(a) * (r + 0.05)).mul(CFrame.Angles(0, -a, 0));
  }, 14);
  // A ring catwalk round the top (a perch for snipers): one round deck, a rail of chords on
  // posts with a gap where the ladder arrives, and a caged ladder standing off the wall on
  // brackets, rising past the deck's edge so climbers step straight on.
  const deckY = h - 2;
  const R = r + 3.2;
  b.part(new Vector3(0.4, R * 2, R * 2), new CFrame(0, deckY, 0).mul(UP), C.metal, Enum.Material.DiamondPlate, 'Cylinder');
  const rr = R - 0.2;
  const step = (math.pi * 2) / 12;
  for (let i = 0; i < 12; i++) {
    const post = (i + 0.5) * step;
    ghost(b.part(new Vector3(0.25, 3, 0.25), new CFrame(math.cos(post) * rr, deckY + 1.7, math.sin(post) * rr), C.metal, Enum.Material.Metal));
    if (i === 3) continue; // the ladder's gap, at +Z
    const a = i * step;
    const mid = rr * math.cos(step / 2);
    ghost(b.part(new Vector3(2 * rr * math.sin(step / 2) + 0.15, 0.25, 0.25), new CFrame(math.cos(a) * mid, deckY + 3.1, math.sin(a) * mid).mul(CFrame.Angles(0, -a + math.pi / 2, 0)), C.metal, Enum.Material.Metal));
  }
  const lz = R + 1.1;
  ladder(b, deckY + 3, new CFrame(0, 0, lz));
  for (const y of [8, 22, 36]) for (const x of [-1.1, 1.1]) ghost(b.part(new Vector3(0.25, 0.25, lz - r + 0.2), new CFrame(x, y, (r + lz) / 2), C.metal, Enum.Material.Metal));
  const cageTop = deckY - 1;
  for (let y = 10; y <= cageTop; y += 5) {
    ghost(b.part(new Vector3(3.4, 0.25, 0.25), new CFrame(0, y, lz + 2.1), C.metal, Enum.Material.Metal));
    for (const side of [-1, 1]) ghost(b.part(new Vector3(0.25, 0.25, 2.3), new CFrame(side * 1.7, y, lz + 1.05), C.metal, Enum.Material.Metal));
  }
  for (const x of [-1.7, 0, 1.7]) ghost(b.part(new Vector3(0.2, cageTop - 10, 0.2), new CFrame(x, (10 + cageTop) / 2, lz + 2.1), C.metal, Enum.Material.Metal));
  b.shell = false;
}

// ---------------------------------------------------------------- team coop (6.04)

export function coop(b: Builder, team: number): void {
  const col = team >= 0 ? TEAM_COLORS[team] : C.barnRed;
  // The shell a ready-made coop replaces, tinted to the team (dress.ts): all but the lamp, the
  // swinging flag, the glowing pad and its straw.
  b.shell = true;
  // The coop itself, raised on legs behind the pad, with a board roof over gables in its colour.
  b.part(new Vector3(22, 11, 16), new CFrame(0, 8.5, 18), col, Enum.Material.WoodPlanks);
  const profile: P2[] = [[11, 14], [0, 20.5], [-11, 14]];
  boardRoof(b, new CFrame(), profile, 10, 26, 0.8, 1.3, 1.2, C.roof, Enum.Material.Slate, C.trim, C.roof.Lerp(C.tyre, 0.4));
  for (const z of [10.3, 25.7]) gableFill(b, new CFrame(), [[11, 14], [0, 20.5]], z, 0.6, col);
  for (const z of [9.8, 26.2]) rakeTrim(b, new CFrame(), profile, z, 0.8, 0.4);
  for (const x of [-10, 10]) for (const z of [11, 25]) b.part(new Vector3(1.4, 4, 1.4), new CFrame(x, 1.5, z), C.darkWood, Enum.Material.Wood);
  b.part(new Vector3(22.4, 1, 1), new CFrame(0, 14, 9.6), C.trim);
  b.part(new Vector3(22.4, 1, 1), new CFrame(0, 3.5, 9.6), C.trim);
  // Round pop-hole facing the pad, and a cleated ramp up to it from the ground.
  b.part(new Vector3(0.4, 4, 4), new CFrame(0, 6, 9.8).mul(CFrame.Angles(0, math.pi / 2, 0)), C.darkWood, Enum.Material.Wood, 'Cylinder');
  const ramp = new CFrame(0, 2.4, 5).mul(CFrame.Angles(-0.38, 0, 0));
  b.part(new Vector3(4, 0.6, 9), ramp, C.wood, Enum.Material.WoodPlanks);
  for (const z of [-2.6, 0, 2.6]) ghost(b.part(new Vector3(3.6, 0.25, 0.3), ramp.mul(new CFrame(0, 0.42, z)), C.darkWood, Enum.Material.Wood));
  // Nest boxes along the side, under one sloping lid, each with a dark opening.
  for (let i = 0; i < 3; i++) {
    b.part(new Vector3(4, 4, 5), new CFrame(13, 7, 13 + i * 5), col.Lerp(C.trim, 0.25), Enum.Material.WoodPlanks);
    ghost(b.part(new Vector3(0.1, 2.2, 3), new CFrame(15.05, 6.7, 13 + i * 5), C.tyre));
  }
  b.part(new Vector3(15.6, 1.4, 4.8), new CFrame(13.3, 9.7, 18).mul(CFrame.Angles(0, -math.pi / 2, 0)), C.roof, Enum.Material.Slate, 'Wedge');
  framedWindow(b, new CFrame(-6, 10, 9.85), 4.4, 2.8, false);
  b.shell = false;
  lamp(b, new CFrame(6, 12.4, 9.5), 24, new Vector3(1, 1.3, 1));
  b.shell = true;
  // A wire run on one side, closed back to the coop at both ends.
  for (let i = 0; i <= 3; i++) b.part(new Vector3(0.5, 5, 0.5), new CFrame(-11 - 8, 2.5, 10 + i * 5.3), C.wood, Enum.Material.Wood);
  for (const y of [1.5, 4.5]) {
    ghost(b.part(new Vector3(0.1, 0.1, 15.9), new CFrame(-19, y, 17.95), C.metal, Enum.Material.Metal));
    for (const z of [10, 25.9]) ghost(b.part(new Vector3(8, 0.1, 0.1), new CFrame(-15, y, z), C.metal, Enum.Material.Metal));
  }
  // The team's flag on a tall pole beside the pad.
  b.part(new Vector3(0.6, 26, 0.6), new CFrame(-9, 13, 2), C.metal, Enum.Material.Metal);
  b.part(new Vector3(1.2, 1.2, 1.2), new CFrame(-9, 26.4, 2), C.gold, Enum.Material.Metal, 'Ball');
  b.shell = false;
  // The team's own banner, hung from an arm on the pole; clients swing it (as at the team bases).
  const arm = new CFrame(-9, 25.2, 2).mul(CFrame.Angles(0, -math.pi / 2, 0));
  ghost(b.part(new Vector3(4.2, 0.3, 0.3), arm.mul(new CFrame(2.1, 0, 0)), C.darkWood, Enum.Material.Metal));
  const flag = ghost(b.part(new Vector3(3.6, 9, 0.15), arm.mul(new CFrame(2.3, -4.4, 0)), col, Enum.Material.Fabric));
  flag.Name = 'TeamFlag';
  flag.SetAttribute('Hinge', b.origin.mul(new CFrame(arm.Position.mul(b.s))).mul(arm.Rotation).mul(CFrame.Angles(0, 0, math.pi / 2)));
  CollectionService.AddTag(flag, 'Flag');
  if (weldArt(flag, 'basebanner', b.s, { teamcloth: col })) flag.Transparency = 1;
  b.shell = true;
  // The golden egg's pad, at the plan's flag base (origin); the egg itself is the match's.
  b.part(new Vector3(0.8, 16, 16), new CFrame(0, 0.4, 0).mul(UP), K.stone, Enum.Material.Cobblestone, 'Cylinder');
  b.part(new Vector3(0.4, 15, 15), new CFrame(0, 0.85, 0).mul(UP), C.gold, Enum.Material.Metal, 'Cylinder');
  b.shell = false;
  // (The golden eggs live in the home barns now, so nothing glows here: it is a scratching ring.)
  // A nest of straw in it.
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * math.pi * 2;
    hay(ghost(b.part(new Vector3(3, 0.8, 1.4), new CFrame(math.cos(a) * 3.2, 1.3, math.sin(a) * 3.2).mul(CFrame.Angles(0, -a, 0.2)), C.hay, Enum.Material.Fabric)));
  }
  b.shell = false;
}

// ---------------------------------------------------------------- windmill (6.05)

export function windmill(b: Builder): void {
  // A round tower mill: a stone base and white weatherboarded tiers stepping in, each step
  // banded in dark timber, a domed cap on a curb, four lattice sails turning on the cap's axle,
  // and a rickety deck round the back.
  const tierH = 9;
  const radius = (i: number) => 7 - i * 0.9;
  // The tower and deck are the shell a ready-made windmill replaces; the sails stay a
  // spinning "Blades" model that the ready-made sails join (dress.ts).
  b.shell = true;
  for (let i = 0; i < 5; i++) {
    const r = radius(i);
    b.part(new Vector3(tierH, r * 2, r * 2), new CFrame(0, i * tierH + tierH / 2, 0).mul(UP), i === 0 ? K.stone : K.white, i === 0 ? Enum.Material.Cobblestone : Enum.Material.WoodPlanks, 'Cylinder');
    // The band wraps the lower tier's top edge, so no two tops share a plane.
    if (i > 0) b.part(new Vector3(0.7, (radius(i - 1) + 0.15) * 2, (radius(i - 1) + 0.15) * 2), new CFrame(0, i * tierH, 0).mul(UP), C.darkWood, Enum.Material.Wood, 'Cylinder');
  }
  const top = 5 * tierH;
  // A plank door under a lintel, on a stone step.
  const r0 = radius(0);
  b.part(new Vector3(4, 6.5, 0.5), new CFrame(0, 4.25, -(r0 - 0.1)), C.darkWood, Enum.Material.WoodPlanks);
  b.part(new Vector3(5.2, 0.8, 0.8), new CFrame(0, 7.9, -(r0 - 0.15)), C.darkWood, Enum.Material.Wood);
  b.part(new Vector3(5, 0.6, 2), new CFrame(0, 0.7, -(r0 + 0.6)), K.stone, Enum.Material.Slate);
  // Windows: a framed one at the front, a plain one round the side.
  framedWindow(b, new CFrame(0, 2 * tierH + 4.5, -(radius(2) - 0.05)), 2.4, 3, false);
  window(b, new Vector3(0.3, 2.6, 2), new CFrame(radius(1) - 0.05, tierH + 5, 0), false);
  // The cap: a dark curb, a dome rising out of it and a finial.
  b.part(new Vector3(0.8, (radius(4) + 0.6) * 2, (radius(4) + 0.6) * 2), new CFrame(0, top, 0).mul(UP), C.darkWood, Enum.Material.Wood, 'Cylinder');
  const capY = top + 1.8;
  b.part(new Vector3(8.6, 7, 8.6), new CFrame(0, capY, 0), C.roof, Enum.Material.Slate, 'Ball');
  b.part(new Vector3(0.7, 0.7, 0.7), new CFrame(0, capY + 3.6, 0), C.gold, Enum.Material.Metal, 'Ball');
  // The sails, turned by clients about the hub's X axis (the axle, pointing out of the cap).
  b.shell = false;
  const blades = new Instance('Model');
  blades.Name = 'Blades';
  const hub = ghost(b.part(new Vector3(2, 2.4, 2.4), new CFrame(0, capY, -5.2).mul(CFrame.Angles(0, math.pi / 2, 0)), C.darkWood, Enum.Material.Wood, 'Cylinder'));
  hub.Parent = blades;
  const axle = new CFrame(0, capY, 0);
  for (let i = 0; i < 4; i++) {
    const arm = CFrame.Angles(0, 0, (i * math.pi) / 2);
    const at = (x: number, y: number, z: number) => axle.mul(arm).mul(new CFrame(x, y, z));
    ghost(b.part(new Vector3(0.6, 23, 0.6), at(0, 11.5, -6.4), C.darkWood, Enum.Material.Wood)).Parent = blades;
    ghost(b.part(new Vector3(4, 17, 0.25), at(2.3, 13, -6.6), K.cream, Enum.Material.Fabric)).Parent = blades;
    // The lattice: bars across from the spar, and a rail down the sail's outer edge.
    for (let k = 0; k < 5; k++) ghost(b.part(new Vector3(4.4, 0.2, 0.3), at(2.2, 4.6 + k * 4.2, -6.85), C.wood, Enum.Material.Wood)).Parent = blades;
    ghost(b.part(new Vector3(0.25, 17.2, 0.3), at(4.35, 13, -6.85), C.wood, Enum.Material.Wood)).Parent = blades;
  }
  blades.PrimaryPart = hub;
  blades.Parent = b.model;
  CollectionService.AddTag(blades, 'Spin');
  b.shell = true;
  // The deck behind the sails, on two tall legs with ties and a cross brace, a patchy rail and a
  // ladder up the back, rising past the deck so climbers step straight on.
  const deckY = 36.5;
  b.part(new Vector3(13, 0.5, 9), new CFrame(0, deckY, 6), C.wood, Enum.Material.WoodPlanks);
  for (const x of [-5, 5]) b.part(new Vector3(0.6, deckY, 0.6), new CFrame(x, deckY / 2, 10), C.darkWood, Enum.Material.Wood).CanCollide = false;
  for (const y of [12, 24]) ghost(b.part(new Vector3(10, 0.4, 0.4), new CFrame(0, y, 10), C.darkWood, Enum.Material.Wood));
  const brace = math.atan2(12, 10);
  for (const s of [-1, 1]) ghost(b.part(new Vector3(math.sqrt(10 * 10 + 12 * 12), 0.35, 0.35), new CFrame(0, 30.1, 10).mul(CFrame.Angles(0, 0, s * brace)), C.darkWood, Enum.Material.Wood));
  for (const [x, z, sx, sz] of [[-6.3, 6, 0.3, 9], [6.3, 6, 0.3, 9], [-2.4, 10.35, 7.8, 0.3]] as const)
    ghost(b.part(new Vector3(sx, 0.3, sz), new CFrame(x, deckY + 3, z).mul(CFrame.Angles(0.02, 0, -0.03)), C.wood, Enum.Material.Wood));
  for (const [x, z] of [[-6.3, 1.65], [-6.3, 10.35], [6.3, 1.65], [6.3, 10.35], [1.5, 10.35]] as const)
    ghost(b.part(new Vector3(0.3, 3, 0.3), new CFrame(x, deckY + 1.6, z), C.darkWood, Enum.Material.Wood));
  ladder(b, deckY + 2, new CFrame(3.5, 0, 11.6));
  // A lantern on the tower's back wall, under a little hood.
  const r4 = radius(4);
  b.shell = false;
  lamp(b, new CFrame(0, deckY + 2.2, r4 + 0.5), 22, new Vector3(1, 1.3, 1));
  b.shell = true;
  ghost(b.part(new Vector3(1.4, 0.25, 1.4), new CFrame(0, deckY + 3, r4 + 0.55), C.tyre, Enum.Material.Metal));
  b.shell = false;
}

// ---------------------------------------------------------------- farmhouse (6.06)

/** The farmhouse's wall colour for a seed (the ready-made model is tinted to match). */
export const SHUTTER_BLUE = K.blue;

export function farmhouseWall(seed: number): Color3 {
  return [K.white, K.cream, K.sage, Color3.fromRGB(230, 200, 170)][seed % 4];
}

export function farmhouse(b: Builder, seed: number): void {
  const w = 30;
  const d = 22;
  const h1 = 11;
  const h2 = 21;
  const wall = farmhouseWall(seed);
  const roofCol = Color3.fromRGB(110, 60, 50);
  // All of it is the shell a ready-made farmhouse replaces, but the porch light (dress.ts).
  b.shell = true;
  b.part(new Vector3(w + 2, 2, d + 2), new CFrame(0, 0, 0), K.stone, Enum.Material.Cobblestone);
  b.part(new Vector3(w, h2 - 1, d), new CFrame(0, 1 + (h2 - 1) / 2, 0), wall, Enum.Material.WoodPlanks);
  for (const [x, z, len, yaw] of [[0, -d / 2 - 0.06, w, 0], [0, d / 2 + 0.06, w, 0], [-w / 2 - 0.06, 0, d, math.pi / 2], [w / 2 + 0.06, 0, d, math.pi / 2]] as const)
    grime(b, len, new CFrame(x, 1, z).mul(CFrame.Angles(0, yaw, 0)), 2);
  b.part(new Vector3(w + 0.6, 0.8, d + 0.6), new CFrame(0, h1, 0), K.white);
  for (const x of [-w / 2, w / 2]) for (const z of [-d / 2, d / 2]) b.part(new Vector3(1, h2 - 1, 1), new CFrame(x, 1 + (h2 - 1) / 2, z), K.white);
  // Pitched roof of boards along the length, overhanging all round, over gables in the wall
  // colour with white rake boards and a small attic window in each.
  const along = CFrame.Angles(0, math.pi / 2, 0);
  const profile: P2[] = [[d / 2, h2], [0, h2 + 9], [-d / 2, h2]];
  boardRoof(b, along, profile, -w / 2, w / 2, 0.9, 1.6, 1.4, roofCol, Enum.Material.Slate, K.white, roofCol.Lerp(C.tyre, 0.35));
  for (const face of [-1, 1]) {
    gableFill(b, along, [[d / 2, h2], [0, h2 + 9]], face * (w / 2 - 0.3), 0.6, wall);
    rakeTrim(b, along, profile, face * (w / 2 + 0.2), 0.9, 0.4, K.white);
    ghost(b.part(new Vector3(0.2, 3.2, 2.8), new CFrame(face * (w / 2 + 0.05), h2 + 3.6, 0), K.white));
    window(b, new Vector3(0.3, 2.4, 2), new CFrame(face * (w / 2 + 0.1), h2 + 3.6, 0));
  }
  // Chimney through the roof, with a cap, and smoke.
  const chimney = b.part(new Vector3(3.5, 12, 3.5), new CFrame(w / 2 - 6, h2 + 6, 3), Color3.fromRGB(150, 70, 56), Enum.Material.Brick);
  b.part(new Vector3(4.2, 0.6, 4.2), new CFrame(w / 2 - 6, h2 + 12.1, 3), K.stone, Enum.Material.Concrete);
  const smoke = new Instance('ParticleEmitter');
  smoke.Texture = 'rbxassetid://95699298649893'; // painted puff (11)
  smoke.Color = new ColorSequence(Color3.fromRGB(200, 200, 200));
  smoke.Transparency = new NumberSequence([new NumberSequenceKeypoint(0, 0.6), new NumberSequenceKeypoint(1, 1)]);
  smoke.Size = new NumberSequence([new NumberSequenceKeypoint(0, 1.5), new NumberSequenceKeypoint(1, 6)]);
  smoke.Lifetime = new NumberRange(4, 6);
  smoke.Speed = new NumberRange(3, 5);
  smoke.Rate = 3;
  smoke.Acceleration = new Vector3(1.5, 0.5, 0);
  smoke.EmissionDirection = Enum.NormalId.Top;
  const top = new Instance('Attachment');
  top.Position = new Vector3(0, chimney.Size.Y / 2 + 0.5, 0);
  top.Parent = chimney;
  smoke.Parent = top;
  // Windows on both floors, front and back, with sills, heads and shutters; they light up at night.
  for (const face of [-1, 1])
    for (const fl of [0, 1])
      for (const x of [-10, 10, ...(face < 0 && fl === 0 ? [] : [0])]) {
        const y = fl === 0 ? 6 : 16;
        window(b, new Vector3(4, 5, 0.3), new CFrame(x, y, face * (d / 2 + 0.1)));
        b.part(new Vector3(4.8, 0.5, 0.6), new CFrame(x, y - 2.8, face * (d / 2 + 0.3)), K.white);
        ghost(b.part(new Vector3(4.8, 0.45, 0.4), new CFrame(x, y + 2.7, face * (d / 2 + 0.2)), K.white));
        for (const s of [-1, 1]) ghost(b.part(new Vector3(1.4, 5, 0.2), new CFrame(x + s * 2.9, y, face * (d / 2 + 0.2)), K.blue, Enum.Material.WoodPlanks));
      }
  // Front door in a white frame and the porch: deck, steps, posts, its own roof and a porch light.
  b.part(new Vector3(4.5, 8, 0.4), new CFrame(0, 5, -d / 2 - 0.2), K.blue, Enum.Material.WoodPlanks);
  ghost(b.part(new Vector3(5.6, 8.7, 0.2), new CFrame(0, 5.35, -d / 2 - 0.1), K.white));
  ghost(b.part(new Vector3(0.4, 0.4, 0.4), new CFrame(1.6, 5, -d / 2 - 0.5), C.gold, Enum.Material.Metal, 'Ball'));
  b.part(new Vector3(w - 4, 1, 8), new CFrame(0, 1.5, -d / 2 - 4), C.wood, Enum.Material.WoodPlanks);
  b.part(new Vector3(8, 1, 2.4), new CFrame(0, 0.5, -d / 2 - 9.2), C.wood, Enum.Material.WoodPlanks);
  for (const x of [-(w / 2 - 3), -6, 6, w / 2 - 3]) b.part(new Vector3(0.8, 8, 0.8), new CFrame(x, 6, -d / 2 - 7.6), K.white);
  b.part(new Vector3(w - 2, 1.2, 9.5), new CFrame(0, 10.5, -d / 2 - 4.4).mul(CFrame.Angles(-0.18, 0, 0)), roofCol, Enum.Material.Slate);
  for (const x of [-(w / 2 - 3), w / 2 - 3]) {
    ghost(b.part(new Vector3(0.3, 0.3, 7.6), new CFrame(x, 4, -d / 2 - 4), K.white));
    for (let k = 0; k < 4; k++) ghost(b.part(new Vector3(0.25, 2.4, 0.25), new CFrame(x, 3, -d / 2 - 1.5 - k * 1.8), K.white));
  }
  b.shell = false;
  lamp(b, new CFrame(-3.5, 8, -d / 2 - 0.6), 26, new Vector3(0.8, 1.2, 0.8));
  b.shell = true;
  // A rocking chair and a bench on the porch, standing on the boards.
  b.part(new Vector3(2.4, 0.4, 2.4), new CFrame(-9, 3.2, -d / 2 - 3), C.darkWood, Enum.Material.Wood);
  b.part(new Vector3(2.4, 3, 0.3), new CFrame(-9, 4.6, -d / 2 - 1.9).mul(CFrame.Angles(-0.2, 0, 0)), C.darkWood, Enum.Material.Wood);
  for (const s of [-1, 1]) ghost(b.part(new Vector3(0.25, 1.2, 2.8), new CFrame(-9 + s * 1.05, 2.5, -d / 2 - 3), C.darkWood, Enum.Material.Wood));
  b.part(new Vector3(6, 0.5, 1.6), new CFrame(8, 3.4, -d / 2 - 1.4), C.wood, Enum.Material.Wood);
  for (const s of [-1, 1]) ghost(b.part(new Vector3(0.4, 1.2, 1.3), new CFrame(8 + s * 2.5, 2.55, -d / 2 - 1.4), C.darkWood, Enum.Material.Wood));
  b.shell = false;
}

// ---------------------------------------------------------------- greenhouse (6.07)

/** Make a part a greenhouse pane: clear glass that cracks on the first hit and shatters on the next. */
function pane(p: BasePart): BasePart {
  p.Color = K.glass;
  p.Material = Enum.Material.Glass;
  p.Transparency = 0.35;
  p.Reflectance = 0.1;
  breakable(p, 'glass', 2);
  return p;
}

export function greenhouse(b: Builder): void {
  const w = 18;
  const d = 30;
  const h = 9;
  const knee = 2;
  const frame = K.white;
  const brick = Color3.fromRGB(150, 76, 60);
  // The frame, walls and benches are the shell a ready-made greenhouse replaces; the glass
  // (which breaks when shot), the pots and plants and the lamp stay the kit's (dress.ts).
  b.shell = true;
  b.part(new Vector3(w + 1, 1, d + 1), new CFrame(0, 0, 0), K.stone, Enum.Material.Concrete);
  // A low brick wall all round (the front left open for the door): sides between the ends.
  for (const side of [-1, 1]) b.part(new Vector3(0.6, knee - 0.5, d - 0.6), new CFrame((side * w) / 2, 0.5 + (knee - 0.5) / 2, 0), brick, Enum.Material.Brick);
  b.part(new Vector3(w + 0.6, knee - 0.5, 0.6), new CFrame(0, 0.5 + (knee - 0.5) / 2, d / 2), brick, Enum.Material.Brick);
  for (const side of [-1, 1]) b.part(new Vector3(6.3, knee - 0.5, 0.6), new CFrame(side * 6.15, 0.5 + (knee - 0.5) / 2, -d / 2), brick, Enum.Material.Brick);
  // Frame posts and glass panes above the wall.
  const glassH = h - knee;
  const gy = knee + glassH / 2;
  for (const side of [-1, 1]) {
    for (let z = -d / 2; z <= d / 2 + 0.01; z += 6) b.part(new Vector3(0.5, h - 0.5, 0.5), new CFrame((side * w) / 2, 0.5 + (h - 0.5) / 2, z), frame, Enum.Material.Metal);
    for (let z = -d / 2 + 3; z < d / 2; z += 6) {
      b.shell = false;
      window(b, new Vector3(0.2, glassH, 5.6), new CFrame((side * w) / 2, gy, z), true, false);
      b.shell = true;
    }
  }
  for (const face of [-1, 1]) {
    for (const x of [-3, 3]) b.part(new Vector3(0.5, h - 0.5, 0.5), new CFrame(x, 0.5 + (h - 0.5) / 2, (face * d) / 2), frame, Enum.Material.Metal);
    for (const x of [-6, 0, 6]) {
      if (face < 0 && x === 0) continue; // the doorway
      b.shell = false;
      window(b, new Vector3(5.6, glassH, 0.2), new CFrame(x, gy, (face * d) / 2), true, false);
      b.shell = true;
    }
    b.part(new Vector3(w + 0.5, 0.5, 0.5), new CFrame(0, h + 0.25, (face * d) / 2), frame, Enum.Material.Metal);
  }
  for (const side of [-1, 1]) b.part(new Vector3(0.5, 0.5, d - 0.5), new CFrame((side * w) / 2, h + 0.25, 0), frame, Enum.Material.Metal);
  // The roof: glass slopes on a ridge beam with white glazing bars over each post, and glass
  // gables framed in white.
  const rise = 5.2;
  const profile: P2[] = [[w / 2, h + 0.5], [0, h + 0.5 + rise], [-w / 2, h + 0.5]];
  b.shell = false;
  const roofs = boardRoof(b, new CFrame(), profile, -d / 2, d / 2, 0.2, 0.5, 0.4, K.glass, Enum.Material.Glass);
  b.shell = true;
  for (const roof of roofs) {
    pane(roof);
    const onRoof = b.origin.Inverse().mul(roof.CFrame);
    for (let z = -d / 2; z <= d / 2 + 0.01; z += 6) ghost(b.part(new Vector3(roof.Size.X, 0.15, 0.3), onRoof.mul(new CFrame(0, 0.17, z)), frame, Enum.Material.Metal));
  }
  for (const face of [-1, 1]) {
    b.shell = false;
    for (const g of gableFill(b, new CFrame(), [[w / 2, h + 0.5], [0, h + 0.5 + rise]], (face * d) / 2, 0.2, K.glass, Enum.Material.Glass)) pane(g);
    b.shell = true;
    rakeTrim(b, new CFrame(), profile, (face * d) / 2, 0.4, 0.35, frame);
    ghost(b.part(new Vector3(0.3, rise, 0.35), new CFrame(0, h + 0.5 + rise / 2, (face * d) / 2), frame, Enum.Material.Metal));
  }
  b.part(new Vector3(0.5, 0.5, d + 0.8), new CFrame(0, h + 0.5 + rise + 0.2, 0), frame, Enum.Material.Metal);
  // Benches of seedlings on trestles inside, and pots.
  for (const side of [-1, 1]) {
    b.part(new Vector3(4, 0.5, d - 6), new CFrame(side * (w / 2 - 3), 3.5, 0), C.wood, Enum.Material.WoodPlanks);
    for (const z of [-(d / 2 - 5), d / 2 - 5]) ghost(b.part(new Vector3(3.6, 2.75, 0.4), new CFrame(side * (w / 2 - 3), 0.5 + 2.75 / 2, z), C.darkWood, Enum.Material.Wood));
    b.shell = false;
    for (let z = -d / 2 + 5; z < d / 2 - 4; z += 3) {
      // A round clay pot with a rim, and a small plant from the farm's own models in it.
      const clay = Color3.fromRGB(190, 100, 60);
      ghost(b.part(new Vector3(1.1, 1.3, 1.3), new CFrame(side * (w / 2 - 3), 4.25, z).mul(UP), clay, Enum.Material.Concrete, 'Cylinder'));
      ghost(b.part(new Vector3(0.3, 1.6, 1.6), new CFrame(side * (w / 2 - 3), 4.8, z).mul(UP), clay, Enum.Material.Concrete, 'Cylinder'));
      const i = math.floor(z / 3 + 20);
      const spot = b.origin.mul(new CFrame(new Vector3(side * (w / 2 - 3), 4.9, z).mul(b.s))).mul(CFrame.Angles(0, i * 1.9, 0));
      const petals = [Color3.fromRGB(240, 120, 180), Color3.fromRGB(250, 230, 120), Color3.fromRGB(255, 255, 250)][i % 3];
      if (!placeArt(b.model, 'flowers', spot, { petals, stem: C.leaf2 }, b.s * 0.42))
        ghost(b.part(new Vector3(2, 2, 2), new CFrame(side * (w / 2 - 3), 5.6, z), C.leaf2, Enum.Material.Grass, 'Ball'));
    }
    b.shell = true;
  }
  // A lamp hung from the ridge.
  b.shell = false;
  ghost(b.part(new Vector3(0.15, 2.9, 0.15), new CFrame(0, h + 4.3, 0), C.tyre, Enum.Material.Metal));
  lamp(b, new CFrame(0, h + 2.4, 0), 26, new Vector3(1, 1, 1));
}

// ---------------------------------------------------------------- vehicles (6.08)

function wheel(b: Builder, x: number, y: number, z: number, r: number, width: number, hub = K.orange): void {
  b.part(new Vector3(width, r * 2, r * 2), new CFrame(x, y, z), C.tyre, Enum.Material.Rubber, 'Cylinder');
  ghost(b.part(new Vector3(width + 0.1, r, r), new CFrame(x, y, z), hub, Enum.Material.Metal, 'Cylinder'));
}

/** The tractor's paint, one of three by seed. */
export function tractorColor(seed: number): Color3 {
  return [C.tractor, Color3.fromRGB(200, 50, 40), Color3.fromRGB(70, 110, 170)][seed % 3];
}
export function tractor(b: Builder, seed: number): void {
  const body = tractorColor(seed);
  // All shell (dress.ts) but the cab glass and the lamps.
  b.shell = true;
  b.part(new Vector3(5, 4, 9), new CFrame(0, 4.5, -2), body, Enum.Material.Metal);
  b.part(new Vector3(5.2, 1, 9.2), new CFrame(0, 6.8, -2), body.Lerp(Color3.fromRGB(0, 0, 0), 0.2), Enum.Material.Metal);
  ghost(b.part(new Vector3(4.6, 3, 0.3), new CFrame(0, 4.5, -6.6), C.metal, Enum.Material.DiamondPlate));
  // Cab: four posts and glass straight up from the cab's base to its roof, a seat and a wheel.
  const cabY0 = 6.5;
  const cabY1 = 11.95;
  const cabH = cabY1 - cabY0;
  for (const x of [-2.6, 2.6]) for (const z of [1, 5]) b.part(new Vector3(0.4, cabH, 0.4), new CFrame(x, cabY0 + cabH / 2, z), C.tyre, Enum.Material.Metal);
  b.shell = false;
  window(b, new Vector3(5.2, cabH, 4.2), new CFrame(0, cabY0 + cabH / 2, 3), true, false);
  b.shell = true;
  b.part(new Vector3(6, 0.5, 5.4), new CFrame(0, cabY1 + 0.25, 3), body, Enum.Material.Metal);
  b.part(new Vector3(5.6, 3, 5), new CFrame(0, 5, 3), body, Enum.Material.Metal);
  ghost(b.part(new Vector3(2, 0.5, 1.6), new CFrame(0, cabY0 + 0.4, 3.9), C.tyre, Enum.Material.Fabric));
  ghost(b.part(new Vector3(2, 1.8, 0.4), new CFrame(0, cabY0 + 1.5, 4.8).mul(CFrame.Angles(0.15, 0, 0)), C.tyre, Enum.Material.Fabric));
  ghost(b.part(new Vector3(0.2, 2, 0.2), new CFrame(0, cabY0 + 1.1, 1.6).mul(CFrame.Angles(0.6, 0, 0)), C.tyre, Enum.Material.Metal));
  ghost(b.part(new Vector3(0.2, 1.6, 1.6), new CFrame(0, cabY0 + 2.05, 2.2).mul(CFrame.Angles(0.6, 0, 0)).mul(UP), C.tyre, Enum.Material.Metal, 'Cylinder'));
  // Exhaust stack with a cap.
  b.part(new Vector3(0.6, 5, 0.6), new CFrame(1.6, 9, -4.5), C.tyre, Enum.Material.Metal);
  ghost(b.part(new Vector3(0.8, 0.4, 0.8), new CFrame(1.6, 11.6, -4.5), C.tyre, Enum.Material.Metal));
  rustStreaks(b, 4, (i) => new CFrame(2.55, 4.5, -5 + i * 2), 3.4);
  for (const x of [-3.6, 3.6]) {
    wheel(b, x, 3.5, 3.5, 3.5, 1.8);
    wheel(b, x * 0.85, 2, -5, 2, 1.2);
    // A mudguard arched over each big wheel.
    b.part(new Vector3(2.2, 0.35, 7.4), new CFrame(x, 7.2, 3.5), body, Enum.Material.Metal);
  }
  b.shell = false;
  for (const x of [-1.6, 1.6]) lamp(b, new CFrame(x, 5.5, -6.8), 30, new Vector3(0.9, 0.9, 0.3), new Vector3(0, 0, -1));
}

export function combine(b: Builder): void {
  const red = K.combine;
  // All shell (dress.ts) but the cab glass and the work lamp.
  b.shell = true;
  b.part(new Vector3(10, 8, 16), new CFrame(0, 7, 2), red, Enum.Material.Metal);
  b.part(new Vector3(9, 4, 10), new CFrame(0, 13, 4), red, Enum.Material.Metal);
  // Cab up front.
  b.part(new Vector3(6, 0.6, 6), new CFrame(-1, 11.3, -6), red, Enum.Material.Metal);
  b.shell = false;
  window(b, new Vector3(5.8, 5, 5.8), new CFrame(-1, 14, -6), true, false);
  b.shell = true;
  b.part(new Vector3(6.4, 0.6, 6.4), new CFrame(-1, 16.8, -6), red, Enum.Material.Metal);
  // The header and reel across the front, on the feeder that carries the crop up into the body.
  b.part(new Vector3(5, 3, 3.6), new CFrame(0, 4.2, -7.6), red.Lerp(C.tyre, 0.25), Enum.Material.Metal);
  b.part(new Vector3(24, 2, 5), new CFrame(0, 2.6, -11.5), C.metal, Enum.Material.DiamondPlate);
  b.part(new Vector3(24, 3, 0.5), new CFrame(0, 4, -9.2), red, Enum.Material.Metal);
  b.part(new Vector3(23, 3.6, 3.6), new CFrame(0, 6, -12.5), K.orange, Enum.Material.Metal, 'Cylinder').CanCollide = false;
  for (let i = 0; i < 6; i++)
    ghost(b.part(new Vector3(23.4, 0.3, 0.3), new CFrame(0, 6, -12.5).mul(CFrame.Angles((i / 6) * math.pi, 0, 0)).mul(new CFrame(0, 1.9, 0)), C.metal, Enum.Material.Metal));
  // Arms holding the reel out from the header's back.
  for (const x of [-11.65, 11.65]) ghost(b.part(new Vector3(0.4, 0.4, 3.8), new CFrame(x, 5.4, -10.9).mul(CFrame.Angles(0.3, 0, 0)), red, Enum.Material.Metal));
  // The unloading auger swung out to one side, with its spout.
  b.part(new Vector3(14, 1.4, 1.4), new CFrame(10, 14, 4).mul(CFrame.Angles(0, 0, 0.15)), red, Enum.Material.Metal, 'Cylinder');
  ghost(b.part(new Vector3(1.2, 1.8, 1.2), new CFrame(16.6, 14.2, 4), red, Enum.Material.Metal));
  rustStreaks(b, 5, (i) => new CFrame(5.05, 7, -3 + i * 3), 5);
  for (const x of [-5.8, 5.8]) {
    wheel(b, x, 4, -3, 4, 2.4, C.metal);
    wheel(b, x * (5.7 / 5.8), 2.4, 8, 2.4, 1.6, C.metal);
  }
  b.shell = false;
  lamp(b, new CFrame(-1, 17.4, -8.8), 34, new Vector3(1.2, 0.8, 0.4), new Vector3(0, 0, -1));
}

/** The pickup's paint, one of three by seed. */
export function truckColor(seed: number): Color3 {
  return [K.truck, Color3.fromRGB(180, 40, 40), Color3.fromRGB(230, 220, 200)][seed % 3];
}
export function truck(b: Builder, seed: number): void {
  const paint = truckColor(seed);
  // All shell (dress.ts) but the glass and the lamps.
  b.shell = true;
  b.part(new Vector3(7, 2.6, 18), new CFrame(0, 3.2, 0), paint, Enum.Material.Metal);
  // The cab: a lower body to the hood's line, the cabin above it with a raked windscreen (a wedge
  // in front), glass all round and a roof.
  b.part(new Vector3(7, 1.6, 6), new CFrame(0, 4.8, -1), paint, Enum.Material.Metal);
  b.part(new Vector3(7, 1.4, 4.8), new CFrame(0, 6.3, -0.4), paint, Enum.Material.Metal);
  b.part(new Vector3(7, 1.4, 1.2), new CFrame(0, 6.3, -3.4), paint, Enum.Material.Metal, 'Wedge');
  const slope = new Vector3(0, 1.4, 1.2).Unit;
  b.shell = false;
  window(b, new Vector3(6.4, 1.75, 0.15), CFrame.fromMatrix(new Vector3(0, 6.3, -3.4).add(new Vector3(0, slope.Z, -slope.Y).mul(0.06)), new Vector3(1, 0, 0), slope), true, false);
  b.shell = true;
  b.shell = false;
  for (const s of [-1, 1]) window(b, new Vector3(0.15, 1, 3.4), new CFrame(s * 3.52, 6.35, -0.5), false, false);
  b.shell = true;
  b.shell = false;
  window(b, new Vector3(6, 1, 0.15), new CFrame(0, 6.35, 2.05), false, false);
  b.shell = true;
  b.part(new Vector3(7.2, 0.5, 5), new CFrame(0, 7.25, -0.4), paint, Enum.Material.Metal);
  // Hood, grille, bumper and the bed with a few bales in it.
  b.part(new Vector3(7, 1.4, 5), new CFrame(0, 4.9, -6.6), paint, Enum.Material.Metal);
  ghost(b.part(new Vector3(5, 1.6, 0.2), new CFrame(0, 3.9, -9.05), C.metal, Enum.Material.DiamondPlate));
  b.part(new Vector3(7.4, 0.8, 0.8), new CFrame(0, 2.4, -9.2), C.metal, Enum.Material.Metal);
  for (const s of [-1, 1]) b.part(new Vector3(0.4, 2, 8), new CFrame(s * 3.3, 5.3, 5), paint, Enum.Material.Metal);
  b.part(new Vector3(7, 2, 0.4), new CFrame(0, 5.3, 8.8), paint, Enum.Material.Metal);
  for (let i = 0; i < 2; i++) hay(b.part(new Vector3(3, 2.4, 4), new CFrame(-1.5 + i * 3, 5.7, 5), C.hay.Lerp(C.darkWood, i * 0.08), Enum.Material.Fabric));
  rustStreaks(b, 3, (i) => new CFrame(3.55, 3, -6 + i * 5), 2);
  for (const x of [-3.4, 3.4]) for (const z of [-6, 6]) wheel(b, x, 1.9, z, 1.9, 1.2, C.metal);
  b.shell = false;
  for (const x of [-2.6, 2.6]) lamp(b, new CFrame(x, 4.4, -9.1), 30, new Vector3(1, 0.7, 0.3), new Vector3(0, 0, -1));
}

// ---------------------------------------------------------------- fences (6.09)

/** A 32-stud run of fence in one of three styles, with a gate in rail and picket runs. */
export function fence(b: Builder, style: number): void {
  const len = 32;
  // Posts, the gate and the wire are shell (dress.ts, under one ready-made model per style);
  // each breakable rail or picket carries its own model, so it goes when the rail breaks.
  b.shell = true;
  const rail = (p: BasePart, name: string) => {
    if (weldArt(p, name, b.s)) p.Transparency = 1;
    // A shot rail leaves a splintered stub on each post (breakables.ts), not a clean gap.
    const stub = name === 'raillog' ? 'railstub' : name === 'picketrail' ? 'picketstub' : undefined;
    if (stub !== undefined) {
      p.SetAttribute('Stub', stub);
      p.SetAttribute('StubSpan', bay * b.s);
      p.SetAttribute('StubScale', b.s);
    }
  };
  if (style === FENCE.wire) {
    for (let i = 0; i <= 4; i++) {
      b.part(new Vector3(0.5, 5, 0.5), new CFrame(-len / 2 + i * 8, 2.5, 0), i % 4 === 0 ? C.wood : C.metal, i % 4 === 0 ? Enum.Material.Wood : Enum.Material.Metal);
    }
    for (const y of [1.2, 2.4, 3.6, 4.6]) ghost(b.part(new Vector3(len, 0.08, 0.08), new CFrame(0, y, 0), C.metal, Enum.Material.Metal));
    for (let i = 0; i < 8; i++) ghost(b.part(new Vector3(0.12, 0.3, 0.12), new CFrame(-len / 2 + 2 + i * 4, 4.6, 0), C.metal, Enum.Material.Metal));
    b.shell = false;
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
      // An open gate swung out from its post: two rails between stiles, and a brace running
      // corner to corner inside them.
      const hinge = new CFrame(-len / 2 + i * bay, 0, 0).mul(CFrame.Angles(0, -1.1, 0));
      const paint = style === FENCE.picket ? K.white : C.wood;
      const x0 = 0.6;
      const x1 = bay - 0.6;
      for (const y of [1.2, 3.4]) b.part(new Vector3(x1 - x0, 0.5, 0.25), hinge.mul(new CFrame((x0 + x1) / 2, y, 0)), paint, Enum.Material.Wood).CanCollide = false;
      for (const sx of [x0 + 0.15, x1 - 0.15]) ghost(b.part(new Vector3(0.3, 3.2, 0.3), hinge.mul(new CFrame(sx, 2.3, 0)), paint, Enum.Material.Wood));
      const run = x1 - x0 - 0.6;
      ghost(b.part(new Vector3(math.sqrt(run * run + 2.2 * 2.2), 0.4, 0.22), hinge.mul(new CFrame((x0 + x1) / 2, 2.3, 0)).mul(CFrame.Angles(0, 0, math.atan2(2.2, run))), paint, Enum.Material.Wood));
      continue;
    }
    if (style === FENCE.picket) {
      b.shell = false;
      for (const y of [1.2, 3]) rail(breakable(b.part(new Vector3(bay, 0.4, 0.25), new CFrame(x, y, 0.3), K.white, Enum.Material.Wood), 'rail'), 'picketrail');
      for (let k = 0; k < 6; k++)
        rail(breakable(b.part(new Vector3(0.9, 3.8, 0.2), new CFrame(-len / 2 + i * bay + 0.9 + k * (bay - 1.2) / 5.5, 1.9, 0.5), K.white, Enum.Material.Wood), 'rail'), 'picketboard');
      b.shell = true;
    } else {
      b.shell = false;
      for (const y of [1.8, 3.6]) rail(breakable(b.part(new Vector3(bay + 0.6, 0.7, 0.4), new CFrame(x, y, 0).mul(CFrame.Angles(0, 0, (((i * 37) % 5) - 2) * 0.01)), C.wood, Enum.Material.WoodPlanks), 'rail'), 'raillog');
      b.shell = true;
    }
  }
  b.shell = false;
}

// ---------------------------------------------------------------- hay (6.10, 6.11)

export function bales(b: Builder, square: boolean): void {
  // Each bale a shade of its own, so a stack reads as bales rather than one block.
  // All shell (dress.ts): the ready-made bales replace them once uploaded.
  b.shell = true;
  let k = 0;
  const tone = () => C.hay.Lerp(C.darkWood, ((k++ * 37) % 5) * 0.035);
  if (square) {
    const at = (x: number, y: number, z: number, yaw = 0) => hay(b.part(new Vector3(5, 3, 3.2), new CFrame(x, y + 1.5, z).mul(CFrame.Angles(0, yaw, 0)), tone(), Enum.Material.Fabric));
    for (let i = 0; i < 3; i++) at(-5.1 + i * 5.1, 0, 0);
    for (let i = 0; i < 3; i++) at(-5.1 + i * 5.1, 0, 3.4, (i - 1) * 0.03);
    for (let i = 0; i < 2; i++) at(-2.55 + i * 5.1, 3, 1.7);
    at(0, 6, 1.7, 0.2);
    b.shell = false;
    return;
  }
  // Round bales: two side by side and one resting in the groove between them, each with twine.
  const round = (y: number, z: number) => {
    hay(b.part(new Vector3(6, 7, 7), new CFrame(0, y, z), tone(), Enum.Material.Fabric, 'Cylinder'));
    for (const x of [-1.5, 1.5]) ghost(b.part(new Vector3(0.2, 7.1, 7.1), new CFrame(x, y, z), C.darkWood, Enum.Material.Fabric, 'Cylinder'));
  };
  round(3.5, 0);
  round(3.5, 7.4);
  // Touching both: centres 7 apart, 3.7 across, so sqrt(49 - 3.7^2) higher.
  round(3.5 + math.sqrt(49 - 3.7 * 3.7), 3.7);
  b.shell = false;
}

/** The King of the Haystack hill: a broad stepped mound of hay, a bale ramp, and a flagpole. */
export function hillMound(b: Builder): void {
  // All shell (dress.ts): the model replaces every piece.
  b.shell = true;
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
  // The pennant is shell too: the model has a cloth one (map objects plan 2.04).
  ghost(b.part(new Vector3(0.15, 3.5, 6), new CFrame(5, y + 14, 8), C.gold, Enum.Material.Fabric));
  b.part(new Vector3(0.9, 0.9, 0.9), new CFrame(5, y + 16.2, 5), C.gold, Enum.Material.Metal, 'Ball');
  b.shell = false;
}

// ---------------------------------------------------------------- small cover (6.12)

export function clutter(b: Builder, variant: number): void {
  // Troughs, tanks, wheelbarrows and milk cans are shell under one model (dress.ts, called from
  // props.ts); barrels and crates break one by one, so each carries its own model.
  const piece = (p: BasePart, name: string, scale = 1) => {
    if (!weldArt(p, name, scale)) return;
    p.Transparency = 1;
    for (const c of p.GetChildren()) if (c.IsA('BasePart')) c.Destroy();
  };
  if (variant === CLUTTER.trough) {
    b.shell = true;
    // A body with a rim of boards round its top, the water sitting inside the rim.
    b.part(new Vector3(10, 2.2, 3.4), new CFrame(0, 1.6, 0), C.darkWood, Enum.Material.WoodPlanks);
    for (const z of [-1.5, 1.5]) b.part(new Vector3(10, 0.5, 0.4), new CFrame(0, 2.95, z), C.darkWood.Lerp(C.wood, 0.3), Enum.Material.WoodPlanks);
    for (const x of [-4.8, 4.8]) b.part(new Vector3(0.4, 0.5, 2.6), new CFrame(x, 2.95, 0), C.darkWood.Lerp(C.wood, 0.3), Enum.Material.WoodPlanks);
    b.shell = false;
    ghost(b.part(new Vector3(9.2, 0.1, 2.6), new CFrame(0, 2.9, 0), K.water, Enum.Material.Glass)).Transparency = 0.2;
    b.shell = true;
    for (const x of [-4, 4]) b.part(new Vector3(0.8, 1, 3.8), new CFrame(x, 0.5, 0), C.darkWood, Enum.Material.Wood);
    b.shell = false;
    return;
  }
  if (variant === CLUTTER.tank) {
    b.shell = true;
    b.part(new Vector3(12, 7, 7), new CFrame(0, 5.5, 0), C.metal, Enum.Material.CorrodedMetal, 'Cylinder');
    for (const x of [-4, 4]) b.part(new Vector3(1, 2.4, 6), new CFrame(x, 1.2, 0), C.darkWood, Enum.Material.Wood);
    for (const x of [-5.5, 0, 5.5]) ghost(b.part(new Vector3(0.3, 7.2, 7.2), new CFrame(x, 5.5, 0), C.darkWood, Enum.Material.Metal, 'Cylinder'));
    // Streaks lie flat on the side, short enough to follow its curve.
    rustStreaks(b, 4, (i) => new CFrame(-4 + i * 2.6, 5.3, 3.5).mul(CFrame.Angles(0, math.pi / 2, 0)), 1.5);
    b.shell = false;
    return;
  }
  if (variant === CLUTTER.barrels) {
    for (const [x, z, y] of [[0, 0, 0], [3, 0.6, 0], [1.4, 2.8, 0], [1.5, 1.2, 4]] as const) {
      const barrel = breakable(b.part(new Vector3(4, 3, 3), new CFrame(x, y + 2, z).mul(UP), C.wood, Enum.Material.WoodPlanks, 'Cylinder'), 'crate', 2);
      for (const yy of [0.8, 3.2]) ghost(b.part(new Vector3(0.3, 3.1, 3.1), new CFrame(x, y + yy, z).mul(UP), C.tyre, Enum.Material.Metal, 'Cylinder')).Parent = barrel;
      piece(barrel, 'barrel', b.s);
    }
    return;
  }
  if (variant === CLUTTER.crates) {
    for (const [x, y, z, yaw] of [[0, 0, 0, 0], [4.2, 0, 0.4, 0.1], [2, 3.8, 0.2, -0.15], [-0.5, 0, 4.4, 0.3]] as const) {
      const c = breakable(b.part(new Vector3(3.8, 3.8, 3.8), new CFrame(x, y + 1.9, z).mul(CFrame.Angles(0, yaw, 0)), C.wood, Enum.Material.WoodPlanks), 'crate', 2);
      for (const tilt of [0.78, -0.78]) {
        const slat = ghost(b.part(new Vector3(0.4, 5, 0.1), new CFrame(x, y + 1.9, z).mul(CFrame.Angles(0, yaw, 0)).mul(new CFrame(0, 0, -1.95)).mul(CFrame.Angles(0, 0, tilt)), C.darkWood, Enum.Material.Wood));
        slat.Parent = c;
      }
      piece(c, 'cratebox', b.s);
    }
    return;
  }
  if (variant === CLUTTER.wheelbarrow) {
    b.shell = true;
    b.part(new Vector3(3, 1.8, 4.4), new CFrame(0, 2.6, 0).mul(CFrame.Angles(0.1, 0, 0)), Color3.fromRGB(60, 110, 70), Enum.Material.Metal);
    hay(ghost(b.part(new Vector3(2.6, 0.8, 3.8), new CFrame(0, 3.6, 0), C.hay, Enum.Material.Fabric)));
    b.part(new Vector3(0.5, 2, 2), new CFrame(0, 1, -2.8), C.tyre, Enum.Material.Rubber, 'Cylinder');
    for (const x of [-1.2, 1.2]) {
      ghost(b.part(new Vector3(0.25, 0.25, 4), new CFrame(x, 2.4, 3.6).mul(CFrame.Angles(0.25, 0, 0)), C.wood, Enum.Material.Wood));
      ghost(b.part(new Vector3(0.25, 1.8, 0.25), new CFrame(x, 0.9, 1.4), C.metal, Enum.Material.Metal));
    }
    b.shell = false;
    return;
  }
  if (variant >= CLUTTER.toolrack) {
    newClutter(b, variant);
    return;
  }
  // Milk cans and a crate to stand them by.
  b.shell = true;
  for (const [x, z] of [[0, 0], [1.6, 0.4], [0.7, 1.6], [-1, 1.2]] as const) {
    b.part(new Vector3(2.6, 1.4, 1.4), new CFrame(x, 1.3, z).mul(UP), C.metal, Enum.Material.Metal, 'Cylinder');
    ghost(b.part(new Vector3(0.6, 0.9, 0.9), new CFrame(x, 2.9, z).mul(UP), C.metal, Enum.Material.Metal, 'Cylinder'));
  }
  b.shell = false;
  piece(breakable(b.part(new Vector3(3.4, 3, 3.4), new CFrame(-2.8, 1.5, -1.6).mul(CFrame.Angles(0, 0.3, 0)), C.wood, Enum.Material.WoodPlanks), 'crate', 2), 'cratebox', (b.s * 3.2) / 3.8);
}

/**
 * The six newer clutter kinds (map objects plan 7.05). All shell under one ready-made model
 * each (art/props/clutter2.py): plain boxes that block shots and players where the model is.
 */
function newClutter(b: Builder, variant: number): void {
  b.shell = true;
  const box = (size: Vector3, at: CFrame, color = C.wood, mat: Enum.Material = Enum.Material.Wood) => b.part(size, at, color, mat);
  if (variant === CLUTTER.toolrack) {
    box(new Vector3(7.2, 5.8, 1.2), new CFrame(0, 2.9, 0.5), C.darkWood);
    box(new Vector3(1.2, 1.3, 1.2), new CFrame(2.6, 0.65, -1), C.metal, Enum.Material.Metal);
  } else if (variant === CLUTTER.bucketstool) {
    box(new Vector3(1.8, 1.7, 1.8), new CFrame(-1.2, 0.85, 0.2));
    box(new Vector3(1.6, 1.4, 1.6), new CFrame(1, 0.7, 0.6), C.metal, Enum.Material.Metal);
    box(new Vector3(1.6, 1.6, 1.6), new CFrame(-0.1, 0.8, -2.3), C.metal, Enum.Material.Metal);
  } else if (variant === CLUTTER.cratestack) {
    box(new Vector3(5.6, 3.1, 5.6), new CFrame(0, 1.55, 0));
    box(new Vector3(2.6, 2.5, 2.6), new CFrame(-0.3, 4.35, -0.2), K.cream, Enum.Material.Fabric);
  } else if (variant === CLUTTER.farmsign) {
    for (const x of [-3.4, 3.4]) box(new Vector3(0.6, 6.4, 0.6), new CFrame(x, 3.2, 0), C.darkWood);
    // The painted words sit on this board, hidden under the model's own board.
    const board = box(new Vector3(7, 2.4, 0.3), new CFrame(0, 4, 0), K.cream, Enum.Material.WoodPlanks);
    sign(board, 'FRESH EGGS', Enum.NormalId.Front);
    sign(board, 'FRESH EGGS', Enum.NormalId.Back);
    box(new Vector3(8.2, 0.7, 2.2), new CFrame(0, 6.7, 0), C.darkWood);
    box(new Vector3(1.6, 1.9, 1.2), new CFrame(2.2, 0.95, -1.2));
  } else if (variant === CLUTTER.haycart) {
    const tip = new CFrame(0, 1.9, 0.6).mul(CFrame.Angles(-0.14, 0, 0)).mul(new CFrame(0, -1.9, -0.6));
    box(new Vector3(4.8, 1.9, 7), tip.mul(new CFrame(0, 3.4, 0)));
    box(new Vector3(4.4, 1.6, 6.4), tip.mul(new CFrame(0, 5, 0)), C.hay, Enum.Material.Fabric);
    for (const x of [-2.6, 2.6]) box(new Vector3(0.5, 3.8, 3.8), new CFrame(x, 1.9, 0.6), C.darkWood);
  } else {
    box(new Vector3(2.9, 1.4, 2.9), new CFrame(0, 0.7, 0.8), K.stone, Enum.Material.Cobblestone);
    box(new Vector3(1.2, 3.2, 1.2), new CFrame(0, 2.9, 0.8), C.metal, Enum.Material.Metal);
    box(new Vector3(3.7, 1.3, 1.8), new CFrame(0, 0.65, -1.6));
  }
  b.shell = false;
}

// ---------------------------------------------------------------- scarecrow (6.13)

/** The scarecrow's shirt, one of four by seed. */
export function scarecrowShirt(seed: number): Color3 {
  return [Color3.fromRGB(170, 50, 40), Color3.fromRGB(60, 90, 150), Color3.fromRGB(200, 160, 60), Color3.fromRGB(90, 120, 70)][seed % 4];
}
export function scarecrow(b: Builder, pose: number, seed: number): void {
  const shirt = scarecrowShirt(seed);
  // All shell (dress.ts, scarecrow0..3 by pose); the crow is placed on its own.
  b.shell = true;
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
  // Button eyes half sunk into the sacking, and a stitched mouth that stays on its curve.
  for (const x of [-0.45, 0.45]) ghost(b.part(new Vector3(0.4, 0.4, 0.4), head.mul(new CFrame(x, 0.25, -0.84)), C.tyre, Enum.Material.SmoothPlastic, 'Ball'));
  ghost(b.part(new Vector3(0.7, 0.15, 0.1), head.mul(new CFrame(0, -0.4, -0.88)), C.tyre));
  ghost(b.part(new Vector3(0.2, 3.8, 3.8), head.mul(new CFrame(0, 1, 0)).mul(CFrame.Angles(0.1, 0, 0.15)).mul(UP), C.hay, Enum.Material.Fabric, 'Cylinder'));
  ghost(b.part(new Vector3(1.2, 1.6, 1.6), head.mul(new CFrame(0, 1.6, 0)).mul(UP), C.hay, Enum.Material.Fabric, 'Cylinder'));
  // A crow perched on the hat, now and then.
  if (seed % 3 === 0) {
    const crow = ghost(b.part(new Vector3(0.8, 0.8, 1.4), head.mul(new CFrame(0.3, 2.55, 0)), C.tyre, Enum.Material.SmoothPlastic, 'Ball'));
    if (crow.Parent) placeArt(crow.Parent, 'crow', crow.CFrame, undefined, b.s);
    ghost(b.part(new Vector3(0.2, 0.2, 0.5), head.mul(new CFrame(0.3, 2.65, -0.85)), K.orange));
  }
  b.shell = false;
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
/** Which way the signpost's three arrow boards are turned (the model's own, art/props/arch.py). */
export const ARROWS = [-0.9, 0, 0.9];
export function arch(b: Builder, name: string, words: string[]): void {
  const span = 20;
  // All shell (dress.ts) but the lamps: the name board and arrows are hidden but keep their
  // painted words, which show over the ready-made boards.
  b.shell = true;
  for (const x of [-span / 2, span / 2]) {
    b.part(new Vector3(1.6, 16, 1.6), new CFrame(x, 8, 0), C.darkWood, Enum.Material.Wood);
    b.part(new Vector3(2.4, 2, 2.4), new CFrame(x, 0.6, 0), K.stone, Enum.Material.Cobblestone);
  }
  b.part(new Vector3(span + 4, 1.2, 1.2), new CFrame(0, 16, 0), C.darkWood, Enum.Material.Wood);
  const board = b.part(new Vector3(span - 2, 3.4, 0.4), new CFrame(0, 13.2, 0), K.cream, Enum.Material.WoodPlanks);
  // A dark frame behind the board shows as a border round it.
  ghost(b.part(new Vector3(span - 1.4, 4, 0.3), new CFrame(0, 13.2, 0), C.darkWood, Enum.Material.Wood));
  for (const x of [-6, 6]) ghost(b.part(new Vector3(0.15, 1.4, 0.15), new CFrame(x, 15.2, 0), C.metal, Enum.Material.Metal));
  sign(board, name, Enum.NormalId.Front);
  sign(board, name, Enum.NormalId.Back);
  b.shell = false;
  for (const x of [-span / 2, span / 2]) lamp(b, new CFrame(x, 17.2, 0), 26, new Vector3(1, 1.2, 1));
  b.shell = true;
  // Mailbox on its post.
  b.part(new Vector3(0.5, 4, 0.5), new CFrame(span / 2 + 4, 2, -2), C.wood, Enum.Material.Wood);
  // A box with the rounded top of a country mailbox.
  b.part(new Vector3(1.6, 0.8, 2.8), new CFrame(span / 2 + 4, 4.2, -2), Color3.fromRGB(190, 40, 40), Enum.Material.Metal);
  b.part(new Vector3(2.8, 1.6, 1.6), new CFrame(span / 2 + 4, 4.6, -2).mul(CFrame.Angles(0, math.pi / 2, 0)), Color3.fromRGB(190, 40, 40), Enum.Material.Metal, 'Cylinder');
  ghost(b.part(new Vector3(0.1, 1, 0.3), new CFrame(span / 2 + 4.85, 5.2, -1.2), K.orange, Enum.Material.Metal));
  // A signpost with arrows.
  b.part(new Vector3(0.6, 9, 0.6), new CFrame(-span / 2 - 5, 4.5, -2), C.wood, Enum.Material.Wood);
  words.forEach((w, i) => {
    const arrow = b.part(new Vector3(5, 1.1, 0.3), new CFrame(-span / 2 - 5, 7.6 - i * 1.5, -2).mul(CFrame.Angles(0, ARROWS[i], 0)).mul(new CFrame(2.6, 0, 0)), K.cream, Enum.Material.WoodPlanks);
    sign(arrow, w, Enum.NormalId.Front);
    sign(arrow, w, Enum.NormalId.Back);
  });
  b.shell = false;
}

// ---------------------------------------------------------------- beehive (6.15)

export function beehive(b: Builder): void {
  // All shell (dress.ts, called from props.ts) but the bees.
  b.shell = true;
  b.part(new Vector3(4, 1.4, 4), new CFrame(0, 0.7, 0), C.darkWood, Enum.Material.Wood);
  // Three boxes stacked straight on the stand (no gaps), a lid and a little pitched roof.
  for (let i = 0; i < 3; i++)
    b.part(new Vector3(3.4, 1.5, 3.4), new CFrame(0, 2.15 + i * 1.5, 0).mul(CFrame.Angles(0, (i - 1) * 0.04, 0)), i === 1 ? K.cream : K.white, Enum.Material.WoodPlanks);
  b.part(new Vector3(4, 0.4, 4), new CFrame(0, 6.1, 0), K.white, Enum.Material.WoodPlanks);
  for (const face of [-1, 1])
    b.part(new Vector3(4.3, 0.9, 2.15), new CFrame(0, 6.75, face * 1.075).mul(CFrame.Angles(0, face > 0 ? math.pi : 0, 0)), C.roof, Enum.Material.Slate, 'Wedge');
  ghost(b.part(new Vector3(1.6, 0.3, 0.1), new CFrame(0, 1.7, -1.72), C.tyre));
  ghost(b.part(new Vector3(2, 0.15, 0.6), new CFrame(0, 1.48, -1.95), C.wood, Enum.Material.Wood));
  b.shell = false;
  // The bees: a lazy drift normally; breakables.ts turns it up when the hive is stirred.
  const at = new Instance('Attachment');
  at.Position = new Vector3(0, 3, 0);
  at.Parent = b.model.FindFirstChildWhichIsA('BasePart');
  const bees = new Instance('ParticleEmitter');
  bees.Name = 'Bees';
  // A painted striped bee (art/props/tex.py beefx) once uploaded, else a yellow sparkle.
  const beeArt = ReplicatedStorage.FindFirstChild('Props')?.FindFirstChild('Materials')?.FindFirstChild('beefx');
  // (Scripts can't read ColorMap, so the library build copies it onto an attribute.)
  const beeTex = beeArt?.GetAttribute('ColorMap');
  if (typeIs(beeTex, 'string') && beeTex !== '') {
    bees.Texture = beeTex;
    bees.Color = new ColorSequence(new Color3(1, 1, 1));
    bees.Size = new NumberSequence(0.35);
    bees.Orientation = Enum.ParticleOrientation.VelocityParallel;
  } else {
    bees.Texture = 'rbxasset://textures/particles/sparkles_main.dds';
    bees.Color = new ColorSequence(Color3.fromRGB(255, 210, 40));
    bees.Size = new NumberSequence(0.25);
  }
  bees.Lifetime = new NumberRange(1.5, 2.5);
  bees.Speed = new NumberRange(2, 4);
  bees.SpreadAngle = new Vector2(180, 180);
  if (bees.Orientation !== Enum.ParticleOrientation.VelocityParallel) bees.RotSpeed = new NumberRange(-200, 200);
  bees.Drag = 2;
  bees.Rate = 6;
  bees.Parent = at;
  CollectionService.AddTag(b.model, 'Beehive');
}
