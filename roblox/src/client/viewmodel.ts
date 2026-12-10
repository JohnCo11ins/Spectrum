import { ReplicatedStorage, Workspace } from '@rbxts/services';
import type { AnimalId } from 'shared/animals';
import { AnimalRig, type RigInput } from 'shared/rig';
import { WEAPON_ART, WEAPON_HOLD, type WeaponId } from 'shared/weapons';
import { HeldProp } from './held';

/**
 * First-person arms: in first person the real body is hidden, so this poses an invisible copy of
 * your own animal with its own rig and draws only its forearms and wingtips or hooves (pieces
 * cut from each animal, in ReplicatedStorage.Arms) and the weapon. It hangs in front of
 * the camera so the wings or hooves and the weapon sit in the lower right of the view, and it
 * runs the same recoil, reload and weapon-switch moves as the body everyone else sees.
 *
 * The copy is drawn small and close (SCALE) so it pokes through walls less; it looks the same
 * size on screen.
 */
const SCALE = 0.35;

/**
 * Where the weapon sits in front of the camera, in arm-lengths (x right, y up, z back), and how
 * much bigger than normal it is drawn: big and close, so only a little wing shows at the bottom.
 */
const VIEW = {
  pistol: { at: new Vector3(0.6, -0.45, -1.6), scale: 1.5, wingDrop: 0 },
  rifle: { at: new Vector3(0.8, -0.8, -2.0), scale: 1.8, wingDrop: 0.45 },
};

export class ViewModel {
  readonly rig: AnimalRig;
  private readonly model: Model;
  private readonly mesh: MeshPart;
  private readonly held: HeldProp;
  private readonly arms: { part: MeshPart; bone: Bone; rest: CFrame }[] = [];
  private armsAdded = false;
  private readonly source: MeshPart;
  private readonly animal: AnimalId;
  private anchor?: Vector3;

  constructor(source: MeshPart, animal: AnimalId) {
    const model = new Instance('Model');
    model.Name = 'ViewModel';
    const mesh = source.Clone();
    for (const d of mesh.GetDescendants())
      if (d.IsA('JointInstance') || d.IsA('WeldConstraint') || d.IsA('Light') || d.IsA('ParticleEmitter')) d.Destroy();
    mesh.Anchored = true;
    mesh.CanCollide = false;
    mesh.CanQuery = false;
    mesh.CanTouch = false;
    mesh.CastShadow = false;
    // The copy only carries the skeleton for the rig; just its forearm pieces are drawn.
    mesh.Transparency = 1;
    for (const d of mesh.GetDescendants()) if (d.IsA('SurfaceAppearance')) d.Parent = undefined;
    mesh.Parent = model;
    model.PrimaryPart = mesh;
    model.ScaleTo(model.GetScale() * SCALE);
    this.model = model;
    this.mesh = mesh;
    this.rig = new AnimalRig(animal, mesh, new CFrame(), 0);
    this.rig.viewmodel = true;
    this.held = new HeldProp(model, this.rig);
    this.source = source;
    this.animal = animal;
  }

  /** Adds the forearm pieces once the server has loaded them. */
  private addArms(): void {
    const folder = ReplicatedStorage.FindFirstChild('Arms');
    if (!folder || folder.GetAttribute('Ready') !== true) return;
    this.armsAdded = true;
    const { mesh, model, animal } = this;
    const paint = this.source.FindFirstChildOfClass('SurfaceAppearance');
    for (const side of ['Left', 'Right']) {
      const template = folder?.FindFirstChild(`Arm_${animal}_${side}`);
      const bone = mesh.FindFirstChild(`${side}ForeArm`, true);
      if (!template || !template.IsA('MeshPart') || !bone || !bone.IsA('Bone')) continue;
      const part = template.Clone();
      // Cut from the whole body with its bounding box kept, so it lines up at the body's size.
      part.Size = mesh.Size;
      part.Anchored = true;
      part.CanCollide = false;
      part.CanQuery = false;
      part.CanTouch = false;
      part.CastShadow = false;
      if (paint) paint.Clone().Parent = part;
      part.Parent = model;
      // The bone's resting frame in the body's own space (its CFrame chain up to the mesh).
      let rest = bone.CFrame;
      let up = bone.Parent;
      while (up && up.IsA('Bone')) {
        rest = up.CFrame.mul(rest);
        up = up.Parent;
      }
      this.arms.push({ part, bone, rest: rest.Inverse() });
    }
  }

  private view = VIEW.pistol;
  setWeapon(id: WeaponId): void {
    this.view = WEAPON_HOLD[WEAPON_ART[id]]?.style === 'rifle' ? VIEW.rifle : VIEW.pistol;
    this.rig.propScale = this.view.scale;
    this.held.set(id);
  }

  step(input: RigInput, shown: boolean): void {
    const cam = Workspace.CurrentCamera;
    if (!shown || !cam) {
      this.model.Parent = undefined;
      this.anchor = undefined;
      return;
    }
    this.model.Parent = cam;
    if (!this.armsAdded) this.addArms();
    // Posed facing straight ahead, aiming level: the camera supplies the turn and the pitch.
    this.rig.step({ ...input, aimYaw: 0, rootYaw: 0, aimPitch: 0, groundY: undefined, groundAt: undefined });
    const weapon = this.rig.weapon;
    if (!weapon) {
      this.model.Parent = undefined;
      return;
    }
    // Keep the weapon's resting spot fixed in view, following it only slowly so quick moves
    // (recoil, reload, the switch) still show. The arms reach back from it to the hidden body.
    this.anchor = this.anchor ? this.anchor.Lerp(weapon.Position, math.min(1, input.dt * 3)) : weapon.Position;
    const reach = this.rig.armReach;
    const sway = new CFrame().Lerp(this.rig.body.Rotation, 0.25);
    this.mesh.CFrame = cam.CFrame.mul(new CFrame(this.view.at.mul(reach))).mul(sway).mul(new CFrame(this.anchor.mul(-1)));
    this.held.step(this.mesh.CFrame);
    // Each forearm piece turns with its bone, about the body's frame.
    // Dropped a little below the weapon (in view), so the wings don't cut through its middle.
    const drop = cam.CFrame.UpVector.mul(-this.view.wingDrop * reach);
    for (const { part, bone, rest } of this.arms) part.CFrame = bone.TransformedWorldCFrame.mul(rest).add(drop);
  }

  destroy(): void {
    this.held.destroy();
    this.model.Destroy();
  }
}
