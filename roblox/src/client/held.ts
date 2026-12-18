import { Players, ReplicatedStorage } from '@rbxts/services';
import type { AnimalRig, HeldWeapon } from 'shared/rig';
import { WEAPON_ART, WEAPON_HOLD, WEAPON_SKINS, WEAPON_TINT, type WeaponId, type WeaponSkinId } from 'shared/weapons';
import { playerFromCharacter } from 'shared/roster';

/**
 * The weapon an animal carries, drawn on this client from the painted models in
 * ReplicatedStorage.Weapons (filled in by the server at start, see server/game/weaponArt.ts).
 * The rig works out where the weapon sits and bends the arms to hold it; this places the model
 * there each frame. It lives inside the character, so first person hides it with the body.
 */
export class HeldProp {
  private part?: MeshPart;
  private id?: WeaponId;

  private skin?: string;
  private away = false;

  constructor(
    private readonly character: Model,
    private readonly rig: AnimalRig,
    /** Whose skin to wear; found from the character when not given. */
    private readonly owner?: Player,
  ) {}

  /** Tint the model with the owner's chosen skin (their Cos_weaponSkin attribute), if it changed. */
  private applySkin(force = false): void {
    const owner = this.owner ?? playerFromCharacter(this.character);
    const want = owner?.GetAttribute('Cos_weaponSkin');
    const id = typeIs(want, 'string') && WEAPON_SKINS[want as WeaponSkinId] ? want : 'ws_classic';
    if (!this.part || (!force && id === this.skin)) return;
    this.skin = id;
    const skin = WEAPON_SKINS[id as WeaponSkinId];
    const [r, g, b] = skin.tint;
    // A weapon borrowing another's model wears its own tint under the skin.
    const [tr, tg, tb] = (this.id && WEAPON_TINT[this.id]) || [255, 255, 255];
    const c = Color3.fromRGB((r * tr) / 255, (g * tg) / 255, (b * tb) / 255);
    for (const d of this.part.GetDescendants()) if (d.IsA('SurfaceAppearance')) d.Color = c;
    // The fancier skins catch the light: a glint that runs along the barrel now and then.
    this.part.FindFirstChild('SkinGlint')?.Destroy();
    if (skin.shine) {
      const glint = new Instance('Sparkles');
      glint.Name = 'SkinGlint';
      glint.SparkleColor = c;
      glint.TimeScale = 0.4;
      glint.Parent = this.part;
    }
  }

  /** Switch to this weapon (or none). Waits quietly if the models aren't ready yet. */
  set(id: WeaponId | undefined): void {
    if (id === this.id && (this.part || !id)) return;
    this.id = id;
    this.part?.Destroy();
    this.part = undefined;
    if (!id) {
      this.rig.setWeapon(undefined);
      return;
    }
    const art = WEAPON_ART[id];
    const hold = WEAPON_HOLD[art];
    const folder = ReplicatedStorage.FindFirstChild('Weapons');
    const template = folder?.FindFirstChild(art);
    if (!hold || !folder || folder.GetAttribute('Ready') !== true || !template || !template.IsA('MeshPart')) {
      this.rig.setWeapon(undefined);
      return;
    }
    const k = (this.rig.armReach * hold.length * this.rig.propScale) / template.Size.Z;
    const part = template.Clone();
    part.Name = 'HeldWeapon';
    part.Size = template.Size.mul(k);
    part.Anchored = true;
    part.CanCollide = false;
    part.CanQuery = false;
    part.CanTouch = false;
    part.Massless = true;
    part.Parent = this.character;
    this.part = part;
    this.away = false;
    this.applySkin(true);
    const [gx, gy, gz] = hold.grip;
    const [sx, sy, sz] = hold.support;
    const held: HeldWeapon = {
      style: hold.style,
      grip: new Vector3(gx, gy, gz).mul(k),
      support: new Vector3(sx, sy, sz).mul(k),
      length: part.Size.Z,
    };
    this.rig.setWeapon(held);
  }

  /** Place the model where the rig put it. `body` is the mesh's world CFrame. */
  step(body: CFrame): void {
    if (this.id && !this.part) this.set(this.id); // the models arrived since
    const at = this.rig.weapon;
    if (!this.part || !at) return;
    this.part.CFrame = body.mul(at);
    // Put away while its owner dances.
    if (this.rig.stowed !== this.away) {
      this.away = this.rig.stowed;
      this.part.Transparency = this.away ? 1 : 0;
      const glint = this.part.FindFirstChild('SkinGlint');
      if (glint && glint.IsA('Sparkles')) glint.Enabled = !this.away;
    }
    this.applySkin();
  }

  destroy(): void {
    this.part?.Destroy();
    this.part = undefined;
  }
}
