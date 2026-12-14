import { Players, ReplicatedStorage } from '@rbxts/services';
import type { AnimalRig, HeldWeapon } from 'shared/rig';
import {
  WEAPON_ART,
  WEAPON_HOLD,
  WEAPON_OWN_PAINT,
  WEAPON_PAINT,
  WEAPON_SKINS,
  WEAPON_TINT,
  type WeaponId,
  type WeaponSkinId,
} from 'shared/weapons';
import { AMMO, type AmmoKind } from 'shared/handwork';
import { playerFromCharacter } from 'shared/roster';

/**
 * A round of each kind of ammunition, as a hand-sized shape (fraction of an arm's reach), colour
 * and material: shown in the support hand during reloads (shared/handwork.ts). Built from plain
 * parts, so there's nothing to upload.
 */
const AMMO_LOOK: Record<AmmoKind, { shape: 'ball' | 'rod' | 'box'; size: [number, number, number]; color: Color3; glow?: boolean }> = {
  egg: { shape: 'ball', size: [0.2, 0.26, 0.2], color: Color3.fromRGB(250, 244, 228) },
  cob: { shape: 'rod', size: [0.13, 0.13, 0.38], color: Color3.fromRGB(250, 205, 70) },
  grain: { shape: 'ball', size: [0.2, 0.15, 0.2], color: Color3.fromRGB(214, 170, 90) },
  peapod: { shape: 'rod', size: [0.1, 0.1, 0.34], color: Color3.fromRGB(120, 200, 80) },
  turnip: { shape: 'ball', size: [0.26, 0.24, 0.26], color: Color3.fromRGB(200, 120, 190) },
  pumpkin: { shape: 'ball', size: [0.22, 0.18, 0.22], color: Color3.fromRGB(240, 140, 40) },
  hay: { shape: 'box', size: [0.2, 0.15, 0.24], color: Color3.fromRGB(226, 196, 100) },
  milk: { shape: 'rod', size: [0.14, 0.14, 0.3], color: Color3.fromRGB(245, 248, 252) },
  chili: { shape: 'rod', size: [0.08, 0.08, 0.3], color: Color3.fromRGB(220, 40, 30) },
  seed: { shape: 'ball', size: [0.1, 0.13, 0.08], color: Color3.fromRGB(60, 45, 35) },
  cell: { shape: 'box', size: [0.1, 0.2, 0.06], color: Color3.fromRGB(250, 200, 40), glow: true },
  water: { shape: 'ball', size: [0.16, 0.16, 0.16], color: Color3.fromRGB(120, 200, 255), glow: true },
};

function makeAmmo(kind: AmmoKind, reach: number): BasePart {
  const look = AMMO_LOOK[kind];
  const part = new Instance('Part');
  part.Name = 'HeldAmmo';
  part.Shape = look.shape === 'ball' ? Enum.PartType.Ball : look.shape === 'rod' ? Enum.PartType.Cylinder : Enum.PartType.Block;
  const [x, y, z] = look.size;
  // Cylinders run along X: turn the rod's length onto it.
  part.Size = look.shape === 'rod' ? new Vector3(z, x, y).mul(reach) : new Vector3(x, y, z).mul(reach);
  part.Color = look.color;
  part.Material = look.glow ? Enum.Material.Neon : Enum.Material.SmoothPlastic;
  part.Anchored = true;
  part.CanCollide = false;
  part.CanQuery = false;
  part.CanTouch = false;
  part.CastShadow = false;
  part.Massless = true;
  if (look.shape === 'ball' && x !== y) {
    // Eggs and seeds: a squashed ball needs a mesh to stretch it.
    const mesh = new Instance('SpecialMesh');
    mesh.MeshType = Enum.MeshType.Sphere;
    part.Shape = Enum.PartType.Block;
    mesh.Parent = part;
  }
  return part;
}

/**
 * Paint a weapon model (or a clone of one) in a skin: on models whose colour map masks the shell
 * (TintMask) the skin colours the shell only and the plain look is the weapon's own paint; on
 * older models the skin tints the whole texture. Returns the colour used. Shared by the held
 * weapon and the loadout and locker icons.
 */
export function paintWeapon(part: Instance, id: WeaponId, skinId: WeaponSkinId): Color3 {
  const skin = WEAPON_SKINS[skinId] ?? WEAPON_SKINS.ws_classic;
  const sa = part.IsA('SurfaceAppearance') ? part : part.FindFirstChildWhichIsA('SurfaceAppearance', true);
  let c: Color3;
  if (sa && sa.AlphaMode === Enum.AlphaMode.TintMask) {
    const [r, g, b] = skin.paint ?? WEAPON_OWN_PAINT[id] ?? WEAPON_PAINT[WEAPON_ART[id]];
    c = Color3.fromRGB(r, g, b);
  } else {
    const [r, g, b] = skin.tint;
    // A weapon borrowing another's model wears its own tint under the skin.
    const [tr, tg, tb] = WEAPON_TINT[id] ?? [255, 255, 255];
    c = Color3.fromRGB((r * tr) / 255, (g * tg) / 255, (b * tb) / 255);
  }
  for (const d of part.GetDescendants()) if (d.IsA('SurfaceAppearance')) d.Color = c;
  return c;
}

/** How long into the swap (rig.swap, 0.45 s) the weapon in hand is changed: at the bottom of it. */
const SWITCH_AT = 0.2;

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
  private ammo?: BasePart;
  private ammoKind?: AmmoKind;
  /** A weapon change waiting for the swap to bring the arms down, and when to make it. */
  private pending?: WeaponId;
  private pendingAt = 0;
  /** Called just before the weapon in hand changes (first person sets its framing then). */
  beforeSwitch?: (id: WeaponId) => void;
  /** The weapon in hand now (a requested change may still be waiting on the swap). */
  current(): WeaponId | undefined {
    return this.id;
  }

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
    const c = this.id ? paintWeapon(this.part, this.id, id as WeaponSkinId) : new Color3(1, 1, 1);
    // The fancier skins catch the light: now and then a small star glints somewhere on the
    // weapon and fades (the old Sparkles fizzed constantly and read as a fault).
    this.part.FindFirstChild('SkinGlint')?.Destroy();
    if (skin.shine) {
      const glint = new Instance('ParticleEmitter');
      glint.Name = 'SkinGlint';
      glint.Texture = 'rbxasset://textures/particles/sparkles_main.dds';
      const star = this.part.Size.Z * 0.09;
      glint.Size = new NumberSequence([new NumberSequenceKeypoint(0, 0), new NumberSequenceKeypoint(0.35, star), new NumberSequenceKeypoint(1, 0)]);
      glint.Color = new ColorSequence(c.Lerp(new Color3(1, 1, 1), 0.6));
      glint.LightEmission = 1;
      glint.Lifetime = new NumberRange(0.35, 0.5);
      glint.Rate = 1.2;
      glint.Speed = new NumberRange(0);
      glint.Rotation = new NumberRange(0, 90);
      glint.RotSpeed = new NumberRange(-60, 60);
      glint.LockedToPart = true;
      glint.Parent = this.part;
    }
  }

  /** Switch to this weapon (or none). Waits quietly if the models aren't ready yet. */
  set(id: WeaponId | undefined): void {
    if (id === this.id && (this.part || !id)) {
      this.pending = undefined;
      return;
    }
    // Swapping from one weapon to another: the old one stays in hand until the swap has brought
    // it down, so the new one comes up instead of popping in at the top of the move.
    if (this.part && id && this.id) {
      if (this.pending !== id) {
        this.pending = id;
        this.pendingAt = os.clock() + SWITCH_AT;
      }
      if (os.clock() < this.pendingAt) return;
    }
    this.pending = undefined;
    if (id) this.beforeSwitch?.(id);
    this.id = id;
    this.ammo?.Destroy();
    this.ammo = undefined;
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
    this.applySkin(true);
    const [gx, gy, gz] = hold.grip;
    const [sx, sy, sz] = hold.support;
    const held: HeldWeapon = {
      style: hold.style,
      grip: new Vector3(gx, gy, gz).mul(k),
      support: new Vector3(sx, sy, sz).mul(k),
      length: part.Size.Z,
      art,
    };
    this.rig.setWeapon(held);
  }

  /** Place the model where the rig put it. `body` is the mesh's world CFrame. */
  step(body: CFrame): void {
    if (this.pending) this.set(this.pending);
    else if (this.id && !this.part) this.set(this.id); // the models arrived since
    const at = this.rig.weapon;
    if (!this.part || !at) return;
    this.part.CFrame = body.mul(at);
    this.applySkin();
    // A round in the support hand while reloading.
    const hand = this.rig.ammo;
    const kind = this.id ? AMMO[this.id] : undefined;
    if (hand && kind) {
      if (!this.ammo || this.ammoKind !== kind) {
        this.ammo?.Destroy();
        this.ammo = makeAmmo(kind, this.rig.armReach * this.rig.propScale);
        this.ammoKind = kind;
      }
      this.ammo.CFrame = body.mul(hand);
      this.ammo.Parent = this.part.Parent;
    } else if (this.ammo) {
      this.ammo.Parent = undefined;
    }
  }

  destroy(): void {
    this.ammo?.Destroy();
    this.ammo = undefined;
    this.part?.Destroy();
    this.part = undefined;
  }
}
