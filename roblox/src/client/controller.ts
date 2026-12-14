import { Players, RunService, UserInputService, Workspace } from '@rbxts/services';
import { ANIMALS, ANIMAL_IDS, type AnimalDef, type AnimalId } from 'shared/animals';
import { extraAccel, newJetHeat, slideAccel, spoolJet, updateJet } from 'shared/movement';
import { remote } from 'shared/net';
import { CARRIER_SPEED, CARRYING_ATTR } from 'shared/flag';
import { actionDown, onAction } from './binds';
import { playerSettings } from './settings';

/**
 * The local animal's movement. Walking is the standard Humanoid. Jetting, sliding and being
 * knocked back switch to "free" movement: the Humanoid lets go (PlatformStand), Roblox physics
 * carries the momentum, and this adds the jetpack, air steering and drag from shared/movement,
 * with low friction while sliding so hills turn into speed. An AlignOrientation keeps the animal
 * upright and facing where the camera looks.
 *
 * Controls: Space (hold) jet, Shift (hold) slide, V first/third person. Gamepad: A jet, L2
 * slide, R3 first/third person.
 */
export interface MoveStatus {
  energy: number;
  maxEnergy: number;
  thrusting: boolean;
  /** The jet ran dry and is locked until half refilled (shared/movement). */
  overheated: boolean;
  sliding: boolean;
  free: boolean;
  speed: number;
  /** Camera in the animal's head (V / R3). */
  firstPerson: boolean;
}

export const moveStatus: MoveStatus = {
  energy: 1,
  maxEnergy: 1,
  thrusting: false,
  overheated: false,
  sliding: false,
  free: false,
  speed: 0,
  firstPerson: false,
};

const player = Players.LocalPlayer;

/** Friction while skidding on the ground in free movement without holding slide. */
const SKID_FRICTION = 0.4;
/** How long after leaving the ground a jump still counts (item 91). */
const COYOTE_SECONDS = 0.15;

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
  /** Refuel wait and overheat (shared/movement updateJet). */
  private heat = newJetHeat();
  /** Jetpack build-up, 0 to 1 (shared/movement spoolJet). */
  private spool = 0;
  private free = false;
  private freeLock = 0;
  private slideProps?: PhysicalProperties;
  private normalProps = new Map<BasePart, PhysicalProperties | undefined>();
  private firstPerson = false;
  /** Every part of our character, kept up to date, so first person hides them without a search each frame (12.10). */
  private bodyParts = new Set<BasePart>();
  private bodyConns: RBXScriptConnection[] = [];
  /** Jetpack on, when the jet key toggles instead of being held (settings: item 88). */
  private jetLatched = false;
  private slideLatched = false;
  private slideSince = 0;
  /** When the jet last made the take-off jump itself (phones). */
  private takeoffAt = -math.huge;
  private airTime = 0;
  /** When the animal was last on the ground, and whether it has jumped since (coyote time: item 91). */
  private groundAt = 0;
  private jumped = false;

  constructor() {
    player.CharacterAdded.Connect((c) => this.attach(c));
    if (player.Character) this.attach(player.Character);
    RunService.Stepped.Connect((_, dt) => this.step(dt));
    onAction('view', () => this.setFirstPerson(!this.firstPerson));
    onAction('jet', () => this.jetPressed());
    // Slide as a toggle (UX audit C6): a press starts it and the next stops it.
    onAction('slide', () => {
      if (!playerSettings().slideToggle) return;
      this.slideLatched = !this.slideLatched;
      this.slideSince = os.clock();
    });
    remote('Knockback').OnClientEvent.Connect((v: unknown) => {
      if (!typeIs(v, 'Vector3') || !this.root) return;
      this.setFree(true);
      this.freeLock = 0.35;
      this.root.AssemblyLinearVelocity = this.root.AssemblyLinearVelocity.add(v);
    });
  }

  private attach(character: Model): void {
    this.character = character;
    for (const c of this.bodyConns) c.Disconnect();
    this.bodyParts.clear();
    for (const d of character.GetDescendants()) if (d.IsA('BasePart')) this.bodyParts.add(d);
    this.bodyConns = [
      character.DescendantAdded.Connect((d) => d.IsA('BasePart') && this.bodyParts.add(d)),
      character.DescendantRemoving.Connect((d) => d.IsA('BasePart') && this.bodyParts.delete(d)),
    ];
    this.humanoid = character.WaitForChild('Humanoid') as Humanoid;
    this.root = character.WaitForChild('HumanoidRootPart') as BasePart;
    // The server sets the animal before parenting the body; wait for it briefly.
    for (let i = 0; i < 20 && character.GetAttribute('Animal') === undefined; i++) task.wait(0.05);
    this.def = animalOf(character);
    this.energy = this.def.jetEnergy;
    this.heat = newJetHeat();
    this.free = false;
    this.humanoid.AutoRotate = false;
    this.setFirstPerson(this.firstPerson);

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

  /** First person: camera in the animal's head, body hidden. Third person: over the shoulder. */
  private setFirstPerson(on: boolean): void {
    this.firstPerson = on;
    moveStatus.firstPerson = on;
    if (on) {
      player.CameraMode = Enum.CameraMode.LockFirstPerson;
      if (this.humanoid) this.humanoid.CameraOffset = new Vector3(0, 0.6, 0);
    } else {
      player.CameraMode = Enum.CameraMode.Classic;
      // Pull the camera back out; the minimum is restored next frame so scrolling still works.
      player.CameraMinZoomDistance = 12;
      task.defer(() => (player.CameraMinZoomDistance = 0.5));
      if (this.humanoid) this.humanoid.CameraOffset = new Vector3(1.8, 1.4, 0);
    }
  }

  private groundHit(reach: number): RaycastResult | undefined {
    if (!this.root || !this.character) return undefined;
    const params = new RaycastParams();
    params.FilterDescendantsInstances = [this.character];
    params.FilterType = Enum.RaycastFilterType.Exclude;
    return Workspace.Raycast(this.root.Position, new Vector3(0, -reach, 0), params);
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

  /** The jet key went down: toggles the jetpack in toggle mode, and jumps just after a ledge. */
  private jetPressed(): void {
    if (playerSettings().jetToggle) this.jetLatched = !this.jetLatched;
    const hum = this.humanoid;
    const root = this.root;
    if (!hum || !root || this.free || this.jumped) return;
    // Coyote time: a jump pressed just after walking off an edge still jumps.
    if (hum.GetState() === Enum.HumanoidStateType.Freefall && os.clock() - this.groundAt < COYOTE_SECONDS) {
      const up = hum.UseJumpPower ? hum.JumpPower : math.sqrt(2 * Workspace.Gravity * hum.JumpHeight);
      const v = root.AssemblyLinearVelocity;
      root.AssemblyLinearVelocity = new Vector3(v.X, math.max(v.Y, up), v.Z);
      this.jumped = true;
    }
  }

  private step(dt: number): void {
    const hum = this.humanoid;
    const root = this.root;
    if (!hum || !root || !root.Parent || hum.Health <= 0) {
      if (this.jetFx) this.jetFx.Enabled = false;
      return;
    }
    const grounded = this.grounded();
    // A toggled slide ends by itself once it has run out of speed on the ground.
    if (this.slideLatched && grounded && os.clock() - this.slideSince > 0.8) {
      const vv = root.AssemblyLinearVelocity;
      if (new Vector3(vv.X, 0, vv.Z).Magnitude < this.def.walkSpeed * 0.6) this.slideLatched = false;
    }
    const wantSlide = playerSettings().slideToggle ? this.slideLatched : actionDown('slide');
    if (grounded) {
      this.groundAt = os.clock();
      if (hum.GetState() !== Enum.HumanoidStateType.Jumping) this.jumped = false;
    } else if (hum.GetState() === Enum.HumanoidStateType.Jumping) this.jumped = true;
    // Toggle mode: the jetpack stays on until pressed again, landing or running dry.
    const landed = grounded && this.airTime > 0.3;
    this.airTime = grounded ? 0 : this.airTime + dt;
    if (this.jetLatched && (landed || this.heat.overheated)) this.jetLatched = false;
    const wantJet = playerSettings().jetToggle ? this.jetLatched : actionDown('jet');
    const jet = updateJet(this.energy, wantJet, grounded, this.thrusting, this.def, dt, this.heat);
    this.energy = jet.energy;
    // On the ground a jump starts the flight; thrust only lifts once airborne or after the jump.
    // Keyboards and controllers also get Roblox's own jump from the same key, but the phone's JET
    // button has nothing else, so the take-off jump is made here (it used to wait for a jump that
    // never came on phones).
    if (jet.thrusting && grounded && !this.free && hum.GetState() !== Enum.HumanoidStateType.Jumping && os.clock() - this.takeoffAt > 0.4) {
      this.takeoffAt = os.clock();
      const up = hum.UseJumpPower ? hum.JumpPower : math.sqrt(2 * Workspace.Gravity * hum.JumpHeight);
      const v0 = root.AssemblyLinearVelocity;
      root.AssemblyLinearVelocity = new Vector3(v0.X, math.max(v0.Y, up), v0.Z);
      hum.ChangeState(Enum.HumanoidStateType.Jumping);
    }
    this.thrusting =
      jet.thrusting &&
      (!grounded || hum.GetState() === Enum.HumanoidStateType.Jumping || this.free || os.clock() - this.takeoffAt < 0.3);
    this.spool = spoolJet(this.spool, this.thrusting, dt);

    const v = root.AssemblyLinearVelocity;
    const flat = new Vector3(v.X, 0, v.Z).Magnitude;
    this.freeLock = math.max(0, this.freeLock - dt);
    const wantFree =
      this.thrusting ||
      wantSlide ||
      (!grounded && flat > this.def.walkSpeed * 1.6) ||
      // Let go of slide at speed: skid to a stop instead of the Humanoid braking instantly.
      (this.free && grounded && flat > this.def.walkSpeed * 1.3) ||
      this.freeLock > 0;
    if (wantFree) this.setFree(true);
    else if (grounded && this.free) this.setFree(false);
    // The Humanoid drops PlatformStand on its own (the jump that starts a flight turns it off), and
    // then steers the body back to walking speed in the air. Hold it while free.
    if (this.free && !hum.PlatformStand) hum.PlatformStand = true;
    this.setSlippery(this.free && wantSlide);

    const cam = Workspace.CurrentCamera;
    const look = cam ? cam.CFrame.LookVector : root.CFrame.LookVector;
    const yaw = math.atan2(-look.X, -look.Z);
    const facing = CFrame.Angles(0, yaw, 0);
    if (this.free) {
      if (this.align) this.align.CFrame = facing;
      const mdir = hum.MoveDirection;
      // Riding the ground while sliding: the Humanoid no longer holds the body up, so keep the
      // root at standing height over the surface ourselves and let shared/movement decide the
      // slide. Contact physics never touches the terrain, so nothing sinks, snags or grinds.
      const ride = hum.HipHeight + root.Size.Y / 2;
      const hit = this.groundHit(ride + 1.5 + math.max(0, -v.Y * dt));
      const riding =
        hit !== undefined && !this.thrusting && this.freeLock <= 0;
      if (riding && hit) {
        const n = hit.Normal;
        let sv = v;
        const into = sv.Dot(n);
        if (into < 0) sv = sv.sub(n.mul(into));
        // Not holding slide: skid with much more friction, so you slow down over a few studs.
        // Mud is slick: sliding through it loses less speed (plan 5.14).
        const mud = hit.Material === Enum.Material.Mud ? 0.4 : 1;
        const surface = wantSlide
          ? { ...this.def, slideFriction: this.def.slideFriction * mud }
          : { ...this.def, slideFriction: SKID_FRICTION };
        const a = slideAccel({ x: sv.X, y: sv.Y, z: sv.Z }, { x: n.X, y: n.Y, z: n.Z }, surface);
        // A little steering on the slide, about a third of air control.
        // Steering only turns the slide: the part along the motion is dropped, so holding W
        // doesn't push you faster. Speed comes from hills (and the jetpack).
        let steer = new Vector3(mdir.X, 0, mdir.Z).mul(this.def.airControl * 0.35);
        const flatV = new Vector3(sv.X, 0, sv.Z);
        if (flatV.Magnitude > 4) {
          const along = flatV.Unit;
          steer = steer.sub(along.mul(math.max(0, steer.Dot(along))));
        }
        sv = sv.add(new Vector3(a.x, a.y, a.z).add(steer).mul(dt));
        const again = sv.Dot(n);
        if (again < 0) sv = sv.sub(n.mul(again));
        root.CFrame = new CFrame(root.Position.X, hit.Position.Y + ride, root.Position.Z).mul(
          root.CFrame.Rotation,
        );
        // Roblox gravity is added after this step; cancel it so the ride stays level.
        root.AssemblyLinearVelocity = sv.add(new Vector3(0, Workspace.Gravity * dt, 0));
      } else {
        const a = extraAccel(
          { x: v.X, y: v.Y, z: v.Z },
          { x: mdir.X, z: mdir.Z },
          this.thrusting ? this.spool : 0,
          true,
          this.def,
        );
        root.AssemblyLinearVelocity = v.add(new Vector3(a.x, a.y, a.z).mul(dt));
      }
    } else if (!cam || cam.CameraType === Enum.CameraType.Custom) {
      // Shift-lock style: the animal faces the camera so aiming is natural. Not while a scripted
      // camera (intro, victory) is circling, or the animal would spin to keep its back to it.
      root.CFrame = new CFrame(root.Position).mul(facing);
    }

    if (this.firstPerson && this.character) for (const d of this.bodyParts) d.LocalTransparencyModifier = 1;

    // Mud is heavy going on foot; carrying a golden egg, a little quicker (launch phase 5, item 5).
    const carrying = Players.LocalPlayer.GetAttribute(CARRYING_ATTR) === true ? CARRIER_SPEED : 1;
    if (!this.free) hum.WalkSpeed = this.def.walkSpeed * carrying * (hum.FloorMaterial === Enum.Material.Mud ? 0.6 : 1);

    if (this.jetFx) this.jetFx.Enabled = this.thrusting;
    moveStatus.energy = this.energy;
    moveStatus.overheated = this.heat.overheated;
    moveStatus.thrusting = this.thrusting;
    moveStatus.sliding = this.free && wantSlide;
    moveStatus.free = this.free;
    moveStatus.speed = v.Magnitude;
  }
}

export function startController(): void {
  new Controller();
}
