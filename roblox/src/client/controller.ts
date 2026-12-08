import { Players, RunService, UserInputService, Workspace } from '@rbxts/services';
import { ANIMALS, ANIMAL_IDS, type AnimalDef, type AnimalId } from 'shared/animals';
import { extraAccel, updateJet } from 'shared/movement';
import { remote } from 'shared/net';

/**
 * The local animal's movement. Walking is the standard Humanoid. Jetting, sliding and being
 * knocked back switch to "free" movement: the Humanoid lets go (PlatformStand), Roblox physics
 * carries the momentum, and this adds the jetpack, air steering and drag from shared/movement,
 * with low friction while sliding so hills turn into speed. An AlignOrientation keeps the animal
 * upright and facing where the camera looks.
 *
 * Controls: Space (hold) jet, Shift (hold) slide. Gamepad: A jet, L2 slide.
 */
export interface MoveStatus {
  energy: number;
  maxEnergy: number;
  thrusting: boolean;
  sliding: boolean;
  free: boolean;
  speed: number;
}

export const moveStatus: MoveStatus = {
  energy: 1,
  maxEnergy: 1,
  thrusting: false,
  sliding: false,
  free: false,
  speed: 0,
};

const player = Players.LocalPlayer;

function animalOf(character: Model): AnimalDef {
  const a = character.GetAttribute('Animal');
  for (const id of ANIMAL_IDS) if (id === a) return ANIMALS[id as AnimalId];
  return ANIMALS.Chicken;
}

class Controller {
  private character?: Model;
  private humanoid?: Humanoid;
  private root?: BasePart;
  private align?: AlignOrientation;
  private jetFx?: ParticleEmitter;
  private def: AnimalDef = ANIMALS.Chicken;
  private energy = 0;
  private thrusting = false;
  private free = false;
  private freeLock = 0;
  private slideProps?: PhysicalProperties;
  private normalProps = new Map<BasePart, PhysicalProperties | undefined>();

  constructor() {
    player.CharacterAdded.Connect((c) => this.attach(c));
    if (player.Character) this.attach(player.Character);
    RunService.Stepped.Connect((_, dt) => this.step(dt));
    remote('Knockback').OnClientEvent.Connect((v: unknown) => {
      if (!typeIs(v, 'Vector3') || !this.root) return;
      this.setFree(true);
      this.freeLock = 0.35;
      this.root.AssemblyLinearVelocity = this.root.AssemblyLinearVelocity.add(v);
    });
  }

  private attach(character: Model): void {
    this.character = character;
    this.humanoid = character.WaitForChild('Humanoid') as Humanoid;
    this.root = character.WaitForChild('HumanoidRootPart') as BasePart;
    // The server sets the animal before parenting the body; wait for it briefly.
    for (let i = 0; i < 20 && character.GetAttribute('Animal') === undefined; i++) task.wait(0.05);
    this.def = animalOf(character);
    this.energy = this.def.jetEnergy;
    this.free = false;
    this.humanoid.AutoRotate = false;
    this.humanoid.CameraOffset = new Vector3(1.8, 1.4, 0);

    const att = new Instance('Attachment');
    att.Name = 'MoveAlign';
    att.Parent = this.root;
    const align = new Instance('AlignOrientation');
    align.Mode = Enum.OrientationAlignmentMode.OneAttachment;
    align.Attachment0 = att;
    align.MaxTorque = 1e7;
    align.Responsiveness = 40;
    align.Enabled = false;
    align.Parent = this.root;
    this.align = align;

    const back = new Instance('Attachment');
    back.Name = 'JetNozzle';
    back.Position = new Vector3(0, -0.5, 1.2);
    back.Parent = this.root;
    const fx = new Instance('ParticleEmitter');
    fx.Color = new ColorSequence(Color3.fromRGB(255, 240, 200), Color3.fromRGB(255, 150, 60));
    fx.LightEmission = 0.8;
    fx.Size = new NumberSequence([
      new NumberSequenceKeypoint(0, 1.2),
      new NumberSequenceKeypoint(1, 0),
    ]);
    fx.Transparency = new NumberSequence(0.2, 1);
    fx.Lifetime = new NumberRange(0.25, 0.45);
    fx.Speed = new NumberRange(18, 26);
    fx.SpreadAngle = new Vector2(12, 12);
    fx.EmissionDirection = Enum.NormalId.Bottom;
    fx.Rate = 90;
    fx.Enabled = false;
    fx.Parent = back;
    this.jetFx = fx;

    this.slideProps = new PhysicalProperties(0.7, this.def.slideFriction, 0, 100, 1);
    this.normalProps.clear();
    for (const d of character.GetDescendants())
      if (d.IsA('BasePart') && d.Name !== 'AnimalPart')
        this.normalProps.set(d, d.CustomPhysicalProperties);
    moveStatus.maxEnergy = this.def.jetEnergy;
  }

  private grounded(): boolean {
    if (!this.root || !this.character) return false;
    if (!this.free && this.humanoid && this.humanoid.FloorMaterial !== Enum.Material.Air)
      return true;
    const params = new RaycastParams();
    params.FilterDescendantsInstances = [this.character];
    params.FilterType = Enum.RaycastFilterType.Exclude;
    return Workspace.Raycast(this.root.Position, new Vector3(0, -3.6, 0), params) !== undefined;
  }

  private setFree(on: boolean): void {
    if (!this.humanoid || this.free === on) return;
    this.free = on;
    this.humanoid.PlatformStand = on;
    if (this.align) this.align.Enabled = on;
    if (!on) this.humanoid.ChangeState(Enum.HumanoidStateType.GettingUp);
  }

  private setSlippery(on: boolean): void {
    for (const [part, props] of this.normalProps)
      part.CustomPhysicalProperties = on ? this.slideProps : props;
  }

  private step(dt: number): void {
    const hum = this.humanoid;
    const root = this.root;
    if (!hum || !root || !root.Parent || hum.Health <= 0) {
      if (this.jetFx) this.jetFx.Enabled = false;
      return;
    }
    const typing = UserInputService.GetFocusedTextBox() !== undefined;
    const wantJet =
      !typing &&
      (UserInputService.IsKeyDown(Enum.KeyCode.Space) ||
        UserInputService.IsGamepadButtonDown(Enum.UserInputType.Gamepad1, Enum.KeyCode.ButtonA));
    const wantSlide =
      !typing &&
      (UserInputService.IsKeyDown(Enum.KeyCode.LeftShift) ||
        UserInputService.IsGamepadButtonDown(Enum.UserInputType.Gamepad1, Enum.KeyCode.ButtonL2));
    const grounded = this.grounded();
    const jet = updateJet(this.energy, wantJet, grounded, this.thrusting, this.def, dt);
    this.energy = jet.energy;
    // On the ground a jump starts the flight; thrust only lifts once airborne or after the jump.
    this.thrusting =
      jet.thrusting &&
      (!grounded || hum.GetState() === Enum.HumanoidStateType.Jumping || this.free);
    if (this.thrusting && grounded && !this.free) hum.ChangeState(Enum.HumanoidStateType.Jumping);

    const v = root.AssemblyLinearVelocity;
    const flat = new Vector3(v.X, 0, v.Z).Magnitude;
    this.freeLock = math.max(0, this.freeLock - dt);
    const wantFree =
      this.thrusting ||
      wantSlide ||
      (!grounded && flat > this.def.walkSpeed * 1.6) ||
      this.freeLock > 0;
    if (wantFree) this.setFree(true);
    else if (grounded && this.free) this.setFree(false);
    this.setSlippery(this.free && wantSlide);

    const cam = Workspace.CurrentCamera;
    const look = cam ? cam.CFrame.LookVector : root.CFrame.LookVector;
    const yaw = math.atan2(-look.X, -look.Z);
    const facing = CFrame.Angles(0, yaw, 0);
    if (this.free) {
      if (this.align) this.align.CFrame = facing;
      const mdir = hum.MoveDirection;
      const a = extraAccel(
        { x: v.X, y: v.Y, z: v.Z },
        { x: mdir.X, z: mdir.Z },
        this.thrusting,
        true,
        this.def,
      );
      root.AssemblyLinearVelocity = v.add(new Vector3(a.x, a.y, a.z).mul(dt));
    } else {
      // Shift-lock style: the animal faces the camera so aiming is natural.
      root.CFrame = new CFrame(root.Position).mul(facing);
    }

    if (this.jetFx) this.jetFx.Enabled = this.thrusting;
    moveStatus.energy = this.energy;
    moveStatus.thrusting = this.thrusting;
    moveStatus.sliding = this.free && wantSlide;
    moveStatus.free = this.free;
    moveStatus.speed = v.Magnitude;
  }
}

export function startController(): void {
  new Controller();
}
