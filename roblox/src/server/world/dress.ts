import { CollectionService, ReplicatedStorage } from '@rbxts/services';

/**
 * Small pieces of a placed model (pebbles, bolts, flower heads, grass tufts) cast no shadow
 * (object overhaul 12): each shadow caster is drawn again into the sun's shadow map, and a
 * pebble's shadow is a few pixels nobody sees. Pieces this small are also the ones the client
 * hides at a distance (lod.ts).
 */
const NO_SHADOW_UNDER = 2.5;
function trimShadows(parts: Instance[]): void {
  for (const p of parts) {
    if (!p.IsA('BasePart')) continue;
    const s = p.Size;
    if (math.max(s.X, s.Y, s.Z) < NO_SHADOW_UNDER) p.CastShadow = false;
  }
}

/**
 * Ready-made models for the farm's props (object overhaul): sculpted, painted meshes made in
 * Blender (art/props), uploaded once and kept in ReplicatedStorage.Props. The kit still builds
 * each prop from parts for collisions and shots; dress() hides the parts marked "Shell" (the
 * outside the model replaces) and puts the model over them, so how the farm plays never
 * changes, only how it looks. Shell parts nothing collides with are removed instead of hidden.
 *
 * The model's meshes are pure looks: nothing collides with, touches or aims at them.
 */
/** Whether the farm being built lies under snow (props.ts): buildings then wear their snow too. */
let winter = false;
/** A touch of blue, so roof snow matches the snow on the ground. */
export const ROOF_SNOW = Color3.fromRGB(224, 236, 255);
export function setWinter(on: boolean): void {
  winter = on;
}

/**
 * A model's own snow (art/props/snowcaps.py), draped over its roof in the same frame. It joins the
 * model, so it comes and goes with it. Nothing in the other seasons, or if it isn't uploaded yet.
 */
export function snowOn(copy: Model, name: string, origin: CFrame, scale = 1): void {
  const cap = winter ? ReplicatedStorage.FindFirstChild('Props')?.FindFirstChild(`${name}snow`) : undefined;
  if (!cap || !cap.IsA('Model')) return;
  const snow = cap.Clone();
  if (scale !== 1) snow.ScaleTo(scale);
  snow.PivotTo(origin);
  for (const p of snow.GetChildren()) {
    const sa = p.FindFirstChildOfClass('SurfaceAppearance');
    if (sa) sa.Color = ROOF_SNOW;
    p.Parent = copy;
  }
  snow.Destroy();
}

export function dress(model: Model, name: string, origin: CFrame, scale = 1, tints?: Record<string, Color3>): boolean {
  const lib = ReplicatedStorage.FindFirstChild('Props');
  const art = lib?.FindFirstChild(name);
  if (!art || !art.IsA('Model')) return false;
  for (const p of model.GetDescendants()) {
    if (!p.IsA('BasePart') || p.GetAttribute('Shell') !== true) continue;
    if (p.CanCollide || p.CanQuery) {
      p.Transparency = 1;
      // Hidden glass no longer lights up at night: the model's own glass does (below).
      CollectionService.RemoveTag(p, 'Window');
      // Nor does it break: the model's own pane would stay whole (launch audit).
      if (p.GetAttribute('Kind') === 'glass') CollectionService.RemoveTag(p, 'Breakable');
      p.CastShadow = false;
      for (const c of p.GetChildren()) if (c.IsA('Decal') || c.IsA('SpecialMesh') || c.IsA('Light')) c.Destroy();
    } else p.Destroy();
  }
  const copy = art.Clone();
  copy.Name = 'Art';
  if (scale !== 1) copy.ScaleTo(scale);
  // Tinted materials (a house's own wall colour): the white texture times the colour.
  if (tints)
    for (const p of copy.GetChildren()) {
      const tint = tints[p.Name];
      const sa = p.FindFirstChildOfClass('SurfaceAppearance');
      if (tint && sa) sa.Color = tint;
    }
  copy.PivotTo(origin);
  trimShadows(copy.GetChildren());
  snowOn(copy, name, origin, scale);
  for (const p of copy.GetChildren()) if (p.IsA('MeshPart') && p.GetAttribute('Mat') === 'glass') CollectionService.AddTag(p, 'Window');
  copy.Parent = model;
  // Moving parts: ready-made pieces that join one of the kit's moving models (a windmill's
  // spinning "Blades") so they move with it; the kit's own pieces there are hidden.
  const moving = lib!.FindFirstChild(`${name}sails`);
  const blades = model.FindFirstChild('Blades');
  if (moving && moving.IsA('Model') && blades && blades.IsA('Model')) {
    for (const p of blades.GetDescendants()) {
      if (!p.IsA('BasePart')) continue;
      p.Transparency = 1;
      p.CastShadow = false;
    }
    const sails = moving.Clone();
    if (scale !== 1) sails.ScaleTo(scale);
    sails.PivotTo(origin);
    for (const p of sails.GetChildren()) {
      if (!p.IsA('BasePart')) continue;
      p.Anchored = true;
      p.Parent = blades;
    }
    sails.Destroy();
  }
  return true;
}

/**
 * Put a ready-made model from the library at `cf` (for pieces placed outside a kit, like the
 * team bases' poles and fences). Returns false, placing nothing, when it isn't uploaded yet.
 */
export function placeArt(parent: Instance, name: string, cf: CFrame, tints?: Record<string, Color3>, scale = 1): Model | undefined {
  const art = ReplicatedStorage.FindFirstChild('Props')?.FindFirstChild(name);
  if (!art || !art.IsA('Model')) return undefined;
  const copy = art.Clone();
  copy.Name = 'Art';
  if (scale !== 1) copy.ScaleTo(scale);
  if (tints)
    for (const p of copy.GetChildren()) {
      const tint = tints[p.Name];
      const sa = p.FindFirstChildOfClass('SurfaceAppearance');
      if (tint && sa) sa.Color = tint;
    }
  copy.PivotTo(cf);
  trimShadows(copy.GetChildren());
  copy.Parent = parent;
  return copy;
}

/** Hide kit parts a placed model now shows: removed if nothing collides with them, else invisible. */
export function hideShell(parts: BasePart[]): void {
  for (const p of parts) {
    if (p.CanCollide || p.CanQuery) {
      p.Transparency = 1;
      p.CastShadow = false;
    } else p.Destroy();
  }
}

/**
 * Weld a ready-made model onto a part that moves (the golden egg), so it goes wherever the part
 * is put. Pure looks: nothing collides with, touches or aims at it. False if not uploaded yet.
 */
export function weldArt(to: BasePart, name: string, scale = 1, tints?: Record<string, Color3>): boolean {
  const art = ReplicatedStorage.FindFirstChild('Props')?.FindFirstChild(name);
  if (!art || !art.IsA('Model')) return false;
  const copy = art.Clone();
  copy.Name = 'Art';
  if (scale !== 1) copy.ScaleTo(scale);
  if (tints)
    for (const p of copy.GetChildren()) {
      const tint = tints[p.Name];
      const sa = p.FindFirstChildOfClass('SurfaceAppearance');
      if (tint && sa) sa.Color = tint;
    }
  copy.PivotTo(to.CFrame);
  for (const p of copy.GetChildren()) {
    if (!p.IsA('BasePart')) continue;
    p.Anchored = false;
    p.Massless = true;
    p.CanCollide = false;
    p.CanQuery = false;
    p.CanTouch = false;
    const w = new Instance('WeldConstraint');
    w.Part0 = to;
    w.Part1 = p;
    w.Parent = p;
  }
  copy.Parent = to;
  return true;
}

/**
 * The boxes the crop models were made to fill (art/props/crops.py), centred on the box. artFit
 * stretches a model to any box of the game's, so one wheat row model fits every field's rows.
 */
const FIT_BOX: Record<string, Vector3> = {
  wheatrow: new Vector3(1.8, 3.4, 7.6),
  cornrow: new Vector3(1.3, 9, 5.6),
  vine: new Vector3(1.4, 1.2, 8),
  hedge: new Vector3(3.6, 5.4, 7.6),
  stonewall: new Vector3(2.8, 3.1, 5.4),
  boulder: new Vector3(13, 8, 10),
  boulder2: new Vector3(13, 8, 10),
  boulder3: new Vector3(13, 8, 10),
  boulder4: new Vector3(13, 8, 10),
  farhill: new Vector3(420, 160, 420),
  bale: new Vector3(4.6, 2.5, 2.9),
};

/**
 * Put the library model `name` in `parent`, stretched from its own box (FIT_BOX) to `size` and
 * centred on `cf`, as loose parts (fields have thousands of them, so no Model per row). Returns
 * the parts, or an empty list when the model isn't uploaded yet.
 */
export function artFit(parent: Instance, name: string, cf: CFrame, size: Vector3, tints?: Record<string, Color3>): BasePart[] {
  const art = ReplicatedStorage.FindFirstChild('Props')?.FindFirstChild(name);
  const box = FIT_BOX[name];
  const out: BasePart[] = [];
  if (!art || !art.IsA('Model') || !box) return out;
  const k = new Vector3(size.X / box.X, size.Y / box.Y, size.Z / box.Z);
  for (const src of art.GetChildren()) {
    if (!src.IsA('BasePart')) continue;
    const p = src.Clone();
    // The model's parts are only ever turned about Y by a half turn, so their axes line up
    // with the box's and stretching each one by k keeps them in shape and in place.
    p.Size = src.Size.mul(k);
    p.CFrame = cf.mul(new CFrame(src.Position.mul(k))).mul(src.CFrame.Rotation);
    const tint = tints?.[src.Name];
    const sa = p.FindFirstChildOfClass('SurfaceAppearance');
    if (tint && sa) sa.Color = tint;
    p.Parent = parent;
    out.push(p);
  }
  trimShadows(out);
  return out;
}
