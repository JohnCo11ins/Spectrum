import { Players, ReplicatedStorage, Workspace } from '@rbxts/services';
import type { AnimalId } from 'shared/animals';
import { AnimalRig, type RigInput } from 'shared/rig';
import { WEAPON_ART, WEAPON_HOLD, type WeaponId } from 'shared/weapons';
import { moveStatus } from './controller';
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
  rifle: { at: new Vector3(0.8, -0.8, -2.0), scale: 1.8, wingDrop: 1 },
};

/** A value that chases a target like a damped spring. */
class Spring {
  value = Vector3.zero;
  private speed = Vector3.zero;
  constructor(
    private readonly stiffness: number,
    private readonly damping: number,
  ) {}
  step(target: Vector3, dt: number): Vector3 {
    const accel = target.sub(this.value).mul(this.stiffness).sub(this.speed.mul(this.damping));
    this.speed = this.speed.add(accel.mul(dt));
    this.value = this.value.add(this.speed.mul(dt));
    return this.value;
  }
  kick(by: Vector3): void {
    this.speed = this.speed.add(by);
  }
}

/**
 * How the weapon moves in view (in arm-lengths and radians, camera space): it lags behind quick
 * looks (sway), bobs while walking, lifts and shakes while jetting, tilts while sliding and
 * dips on landing.
 */
class ViewFeel {
  private readonly move = new Spring(120, 16);
  private readonly turn = new Spring(90, 13);
  private lastLook?: CFrame;
  private phase = 0;
  private wasGrounded = true;
  private fallSpeed = 0;

  step(cam: CFrame, input: RigInput): CFrame {
    const dt = math.clamp(input.dt, 1 / 240, 1 / 20);
    // Sway: the weapon trails a little behind the turn of the camera.
    let lookYaw = 0;
    let lookPitch = 0;
    if (this.lastLook) {
      const [pitch, yaw] = this.lastLook.Rotation.ToObjectSpace(cam.Rotation).ToEulerAnglesYXZ();
      lookYaw = math.clamp(yaw / dt, -8, 8);
      lookPitch = math.clamp(pitch / dt, -8, 8);
    }
    this.lastLook = cam;

    const flat = new Vector3(input.velocity.X, 0, input.velocity.Z).Magnitude;
    const walking = input.grounded && !moveStatus.sliding ? math.clamp(flat / 16, 0, 1.4) : 0;
    // About one and a half bob cycles a second at full speed: slow enough to read as walking,
    // never a buzz.
    this.phase += dt * (3 + flat * 0.28);
    // Bob: a small figure-eight as the feet fall, eased (no sharp dip where the curve turns).
    const dipCurve = 0.5 - 0.5 * math.cos(this.phase * 2);
    let target = new Vector3(math.sin(this.phase) * 0.025, -dipCurve * 0.03, 0).mul(walking);
    let tilt = new Vector3(0, 0, math.sin(this.phase) * 0.012 * walking);
    target = target.add(new Vector3(-lookYaw * 0.012, -lookPitch * 0.012, 0));
    tilt = tilt.add(new Vector3(lookPitch * 0.01, lookYaw * 0.012, lookYaw * 0.02));
    if (moveStatus.thrusting) {
      // Jetting: lifted a little and buzzing.
      const t = os.clock();
      target = target.add(new Vector3(math.noise(t * 9, 1) * 0.02, 0.06 + math.noise(t * 9, 2) * 0.02, 0));
      tilt = tilt.add(new Vector3(-0.06, 0, math.noise(t * 7, 3) * 0.02));
    }
    if (moveStatus.sliding) {
      // Sliding: tipped over to the side and pulled in a touch.
      target = target.add(new Vector3(-0.08, -0.05, 0.08));
      tilt = tilt.add(new Vector3(0, 0, 0.35));
    }
    // Landing: a dip that grows with how fast the animal came down.
    if (!input.grounded) this.fallSpeed = math.max(0, -input.velocity.Y);
    else if (!this.wasGrounded) {
      const hard = math.clamp(this.fallSpeed / 60, 0.15, 1);
      this.move.kick(new Vector3(0, -1.4 * hard, 0));
      this.turn.kick(new Vector3(-1.1 * hard, 0, 0));
    }
    this.wasGrounded = input.grounded;

    const at = this.move.step(target, dt);
    const r = this.turn.step(tilt, dt);
    return new CFrame(at).mul(CFrame.fromEulerAnglesYXZ(r.X, r.Y, r.Z));
  }
}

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
    this.held = new HeldProp(model, this.rig, Players.LocalPlayer);
    // The framing changes with the weapon when it really changes hands (halfway through the swap),
    // so the old weapon doesn't jump to the new one's spot first.
    this.held.beforeSwitch = (id) => {
      this.view = WEAPON_HOLD[WEAPON_ART[id]]?.style === 'rifle' ? VIEW.rifle : VIEW.pistol;
      this.rig.propScale = this.view.scale;
    };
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
  private readonly feel = new ViewFeel();
  setWeapon(id: WeaponId): void {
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
    // Standing still, too: the walk cycle belongs to the body others see. The copy is drawn at a
    // third of the size, so its legs would step three times as fast and shake the weapon; the
    // view's own gentle bob (ViewFeel) shows the walking instead.
    // Inspects wait for the player to really stand still (the copy always stands).
    const flat = new Vector3(input.velocity.X, 0, input.velocity.Z).Magnitude;
    this.rig.standing = flat < 1 && input.grounded && !moveStatus.thrusting;
    this.rig.step({
      ...input,
      velocity: Vector3.zero,
      aimYaw: 0,
      rootYaw: 0,
      aimPitch: 0,
      groundY: undefined,
      groundAt: undefined,
    });
    const weapon = this.rig.weapon;
    if (!weapon) {
      this.model.Parent = undefined;
      return;
    }
    // Keep the weapon's resting spot fixed in view, following it only slowly so quick moves
    // (recoil, reload, the switch) still show. The arms reach back from it to the hidden body.
    this.anchor = this.anchor ? this.anchor.Lerp(weapon.Position, math.min(1, input.dt * 3)) : weapon.Position;
    const reach = this.rig.armReach;
    const feel = this.feel.step(cam.CFrame, input);
    const sway = new CFrame().Lerp(this.rig.body.Rotation, 0.25);
    const shake = new CFrame(feel.Position.mul(reach)).mul(feel.Rotation);
    this.mesh.CFrame = cam.CFrame.mul(new CFrame(this.view.at.mul(reach))).mul(shake).mul(sway).mul(new CFrame(this.anchor.mul(-1)));
    this.held.step(this.mesh.CFrame);
    // Each forearm piece turns with its bone, about the body's frame.
    // Dropped below the weapon (in view): the Corn Popper hides its wings off the bottom edge.
    const drop = cam.CFrame.UpVector.mul(-this.view.wingDrop * reach);
    for (const { part, bone, rest } of this.arms) part.CFrame = bone.TransformedWorldCFrame.mul(rest).add(drop);
  }

  destroy(): void {
    this.held.destroy();
    this.model.Destroy();
  }
}
