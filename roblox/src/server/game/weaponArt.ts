import { AssetService, ReplicatedStorage } from '@rbxts/services';
import type { WeaponArtId } from 'shared/weapons';

/**
 * The uploaded weapon meshes. As with the animals, Rojo can't set a MeshPart's mesh, so
 * ReplicatedStorage.Weapons (assets/Weapons.rbxm) arrives holding empty MeshParts that keep
 * each weapon's painted SurfaceAppearance. At start the server loads every mesh by id and swaps
 * it in, so clients can clone finished weapons from the folder.
 *
 * Model space: the barrel points along +Z, Y is up; sizes are as imported (about 1 stud long)
 * and are scaled to the animal when held.
 */
const MESH_IDS: Record<WeaponArtId, string> = {
  BigThump: 'rbxassetid://136305544416676',
  Bouncer: 'rbxassetid://96605619182217',
  Buzzline: 'rbxassetid://139885565853381',
  Grinder: 'rbxassetid://91845345716779',
  Longshot: 'rbxassetid://97454168821651',
  PatchBeam: 'rbxassetid://112157936785199',
  Pip: 'rbxassetid://105167462524010',
  Ringer: 'rbxassetid://94579215913980',
  Seeker: 'rbxassetid://121184708060294',
  Sizzler: 'rbxassetid://95524289450518',
  Zapper: 'rbxassetid://77700607645903',
};

/** Swaps the real mesh into each weapon template. Sets Ready on the folder when done. */
export function prepareWeaponArt(): void {
  const folder = ReplicatedStorage.FindFirstChild('Weapons');
  if (!folder) {
    warn('[weaponArt] ReplicatedStorage.Weapons is missing');
    return;
  }
  for (const [name, id] of pairs(MESH_IDS)) {
    const old = folder.FindFirstChild(name);
    if (!old || !old.IsA('MeshPart')) continue;
    const [ok, result] = pcall(() =>
      AssetService.CreateMeshPartAsync(Content.fromUri(id), {
        CollisionFidelity: Enum.CollisionFidelity.Box,
        RenderFidelity: Enum.RenderFidelity.Automatic,
      }),
    );
    if (!ok || !typeIs(result, 'Instance') || !result.IsA('MeshPart')) {
      warn(`[weaponArt] couldn't load the ${name} mesh: ${result}`);
      continue;
    }
    result.Name = name;
    result.Size = old.Size;
    result.Anchored = true;
    result.CanCollide = false;
    result.CanQuery = false;
    result.CanTouch = false;
    for (const c of old.GetChildren()) c.Parent = result;
    old.Destroy();
    result.Parent = folder;
  }
  folder.SetAttribute('Ready', true);
}
