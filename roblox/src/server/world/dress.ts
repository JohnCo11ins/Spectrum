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
export function dress(model: Model, name: string, origin: CFrame, scale = 1): boolean {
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
  copy.PivotTo(origin);
  for (const p of copy.GetChildren()) if (p.IsA('MeshPart') && p.GetAttribute('Mat') === 'glass') CollectionService.AddTag(p, 'Window');
  copy.Parent = model;
  return true;
}
