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
const MESH_IDS: Record<WeaponArtId | 'StarBolt' | 'FlareFrame' | 'FlareBarrel' | 'FlareShell', string> = {
  BigThump: 'rbxassetid://136305544416676',
  Bouncer: 'rbxassetid://96605619182217',
  Buzzline: 'rbxassetid://139885565853381',
  Grinder: 'rbxassetid://91845345716779',
  // Celeste's (art/celeste/gear.py, upload.py).
  FlarePistol: 'rbxassetid://103037490174457',
  FlareFrame: 'rbxassetid://118612662774380',
  FlareBarrel: 'rbxassetid://131603718080516',
  FlareShell: 'rbxassetid://109382605782736',
  StarBow: 'rbxassetid://106028410103741',
  StarBolt: 'rbxassetid://113501048311374',
  // Hamhock's and Big Moo's pistols (art/pistols/build.py).
  PumpkinPistol: 'rbxassetid://90344743948452',
  ChurnPistol: 'rbxassetid://83820010306621',
  // Violet's (art/haybaler/build.py).
  Haybaler: 'rbxassetid://122073209971369',
  Longshot: 'rbxassetid://97454168821651',
  PatchBeam: 'rbxassetid://112157936785199',
  Pip: 'rbxassetid://105167462524010',
  Ringer: 'rbxassetid://94579215913980',
  Seeker: 'rbxassetid://121184708060294',
  Sizzler: 'rbxassetid://95524289450518',
  Zapper: 'rbxassetid://77700607645903',
};

/**
 * The first-person forearm pieces (ReplicatedStorage.Arms, assets/Arms.rbxm), cut from each
 * animal model in Blender. They borrow the body's paint at runtime.
 */
const ARM_IDS: Record<string, string> = {
  // Celeste's hands and sleeves, skinned (art/celeste/arms.py).
  Arms_Celeste: 'rbxassetid://117465455901336',
  // Violet's and Flint's, cut from their bodies (art/rival/hands.py). They wear the body's paint.
  Arms_Violet: 'rbxassetid://126078026826304',
  Arms_Flint: 'rbxassetid://136069112883688',
  // The animals' closed hands, set straight on the weapon (art/grips/build.py).
  Grip_Chicken_Left: 'rbxassetid://89993697019357',
  Grip_Chicken_Right: 'rbxassetid://136873893757995',
  Grip_Pig_Left: 'rbxassetid://78030237076944',
  Grip_Pig_Right: 'rbxassetid://74029235886376',
  Grip_Cow_Left: 'rbxassetid://92041624352885',
  Grip_Cow_Right: 'rbxassetid://127125468978975',
  // The plain forearms they stood in with before.
  Arm_Chicken_Left: 'rbxassetid://115949984591285',
  Arm_Chicken_Right: 'rbxassetid://126297573845269',
  Arm_Pig_Left: 'rbxassetid://122115453728524',
  Arm_Pig_Right: 'rbxassetid://119608545824478',
  Arm_Cow_Left: 'rbxassetid://79551961797770',
  Arm_Cow_Right: 'rbxassetid://103121856507032',
};

/** Swaps the real meshes into the weapon and arm templates. Sets Ready on each folder when done. */
export function prepareWeaponArt(): void {
  fill('Weapons', MESH_IDS);
  fill('Arms', ARM_IDS);
}

function fill(folderName: string, ids: Record<string, string>): void {
  const folder = ReplicatedStorage.FindFirstChild(folderName);
  if (!folder) {
    warn(`[weaponArt] ReplicatedStorage.${folderName} is missing`);
    return;
  }
  for (const [name, id] of pairs(ids)) {
    const old = folder.FindFirstChild(name);
    if (id === '' || !old || !old.IsA('MeshPart')) continue;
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
