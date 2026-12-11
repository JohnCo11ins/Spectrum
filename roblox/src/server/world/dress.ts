import { CollectionService, ReplicatedStorage } from '@rbxts/services';

/**
 * Ready-made models for the farm's props (object overhaul): sculpted, painted meshes made in
 * Blender (art/props), uploaded once and kept in ReplicatedStorage.Props. The kit still builds
 * each prop from parts for collisions and shots; dress() hides the parts marked "Shell" (the
 * outside the model replaces) and puts the model over them, so how the farm plays never
 * changes, only how it looks. Shell parts nothing collides with are removed instead of hidden.
 *
 * The model's meshes are pure looks: nothing collides with, touches or aims at them.
 */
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
export function placeArt(parent: Instance, name: string, cf: CFrame, tints?: Record<string, Color3>, scale = 1): boolean {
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
  copy.PivotTo(cf);
  copy.Parent = parent;
  return true;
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
export function weldArt(to: BasePart, name: string, scale = 1): boolean {
  const art = ReplicatedStorage.FindFirstChild('Props')?.FindFirstChild(name);
  if (!art || !art.IsA('Model')) return false;
  const copy = art.Clone();
  copy.Name = 'Art';
  if (scale !== 1) copy.ScaleTo(scale);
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
