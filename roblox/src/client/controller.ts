import { Players, RunService, UserInputService, Workspace } from '@rbxts/services';
import { ANIMALS, ANIMAL_IDS, type AnimalDef, type AnimalId } from 'shared/animals';
import { extraAccel, newJetHeat, slideAccel, spoolJet, updateJet } from 'shared/movement';
import { remote } from 'shared/net';
import {
  BLAST_STEER, BLAST_STEER_SECONDS, BURST_FUEL, BURST_GAP, CLIMB_SECONDS, COYOTE_SECONDS, CROUCH_DROP, CROUCH_SPEED, JUMP_BUFFER,
  LAND_WINDOW, SLIDE_PUSH_GAP, canClimb, climbPath, crouches, jetBurst, landingSpeed, runScale, slideJump, slidePush,
} from 'shared/moves';
import { CARRIER_SPEED, CARRYING_ATTR } from 'shared/flag';
import { ABILITIES, ABILITY_UNTIL, CARRY_SHARE, DOOR_WALK, MUD_WALK, RUSH_SPEED, dashEnd, dashVelocity } from 'shared/abilities';
import { inRushMud } from 'shared/patches';
import { ROLL_WAIT, STREET_RUSH, canRoll, rollSpeed } from 'shared/roll';
import { GAS_SLOW } from 'shared/horde';
import { actionDown, inputGate, inputKind, onAction, takenElsewhere } from './binds';
import { onFootNow } from './foot';
import { playerSettings } from './settings';
import { impulses } from './camshake';
import { play } from './sound';

/**
 * The local animal's movement. Walking is the standard Humanoid. Jetting, sliding and being
 * knocked back switch to "free" movement: the Humanoid lets go (PlatformStand), Roblox physics
 * carries the momentum, and this adds the jetpack, air steering and drag from shared/movement,
 * with low friction while sliding so hills turn into speed. An AlignOrientation keeps the animal
 * upright and facing where the camera looks.
 *
 * Controls: Space jumps and (held) jets, Shift (hold) slides, or crouches when still, V first/third
 * person. Gamepad: A jet, L1 slide, R3 first/third person.
 */
export interface MoveStatus {
  energy: number;
  maxEnergy: number;
  thrusting: boolean;
  /** The jet ran dry and is locked until half refilled (shared/movement). */
  overheated: boolean;
  sliding: boolean;
  /** Low and still, or creeping (AAA audit 3.7). */
  crouching: boolean;
  /** Pulling up over a ledge (3.3). */
  climbing: boolean;
  free: boolean;
  speed: number;
  /** Camera in the animal's head (V / R3). */
  firstPerson: boolean;
  /** Bad Egg: in the middle of a roll, and how ready the next one is (0 to 1). */
  rolling: boolean;
  rollReady: number;
}

export const moveStatus: MoveStatus = {
  energy: 1,
  maxEnergy: 1,
  thrusting: false,
  overheated: false,
  sliding: false,
  crouching: false,
  climbing: false,
  free: false,
  speed: 0,
  firstPerson: false,
  rolling: false,
  rollReady: 1,
};

const player = Players.LocalPlayer;

/** The abilities that move you (client/abilities.ts presses them; the server has its own clock). */
export const moveAbility: { dash?: () => void; rush?: () => void } = {};

/** The most knockback (studs/s) taken from one message: a churn blast on Eggbert. */
const KNOCK_MAX = 220;

/** Friction while skidding on the ground in free movement without holding slide. */
const SKID_FRICTION = 0.4;
/** Camera height over the head, first and third person. */
const EYE_Y = { first: 0.6, third: 1.4 };
/** Pushing at a ledge on foot this long, without firing, starts a climb: cover isn't hopped over by accident. */
const LEAN_SECONDS = 0.25;
/** In the city the phone's JET button jumps on a tap and rolls when held this long. */
const HOLD_TO_ROLL = 0.2;

function animalOf(character: Model): AnimalId {
  const a = character.GetAttribute('Animal');
  return ANIMAL_IDS.find((id) => id === a) ?? 'Chicken';
}

class Controller {
  private character?: Model;
  private humanoid?: Humanoid;
  private root?: BasePart;
  private align?: AlignOrientation;
  private jetFx?: ParticleEmitter;
  private animal: AnimalId = 'Chicken';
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
  /** Has the toggled slide got moving yet? Until then it's a crouch, and stays. */
  private slid = false;
  /** When the jet last made the take-off jump itself (phones). */
  private takeoffAt = -math.huge;
  private airTime = 0;
  /** When the animal was last on the ground, and whether it has jumped since (coyote time: item 91). */
  private groundAt = 0;
  private jumped = false;
  /** When a jump was last pressed (early presses count on landing: 3.1), and the moment after leaping out of a slide. */
  private jumpAt = -math.huge;
  private leapT = 0;
  private touchAt = -math.huge;
  private riding = false;
  /** Falling speed while in the air, for landings that turn into a slide (3.10). */
  private airFall = 0;
  private slideAt = -math.huge;
  private pushAt = -math.huge;
  private pushSpeed = 0;
  private pushUntil = 0;
  private wasRideSlide = false;
  private burstAt = -math.huge;
  private steerUntil = 0;
  private runT = 0;
  private crouching = false;
  private low = 0;
  private climb?: { from: Vector3; up: number; over: Vector3; t: number };
  private climbAt = -math.huge;
  private leanT = 0;

  /** Flap Dash: the speed held until it ends. Mud Rush: its heading, turned by looking. */
  private dash?: { v: Vector3; until: number };
  private rush?: { way: Vector3; speed: number; until: number };
  /** Bad Egg's roll: which way, since when, and whether the egg slows it. */
  private roll?: { way: Vector3; began: number; carrying: boolean };
  private rolledAt?: number;
  /** When the phone's JET button went down, until it is known for a tap or a hold. */
  private tapAt?: number;
  /** On foot everyone plays in first person; this is the view they had before. */
  private viewBefore?: boolean;
  private mudAt = 0;
  private inMud = false;

  constructor() {
    moveAbility.dash = () => this.startDash();
    moveAbility.rush = () => this.startRush();
    player.CharacterAdded.Connect((c) => this.attach(c));
    if (player.Character) this.attach(player.Character);
    RunService.Stepped.Connect((_, dt) => this.step(dt));
    onAction('view', () => !onFootNow() && this.setFirstPerson(!this.firstPerson));
    onAction('jet', () => {
      if (onFootNow() && inputKind() === 'touch') {
        this.tapAt = os.clock();
        return;
      }
      if (playerSettings().jetToggle) this.jetLatched = !this.jetLatched;
      this.jumpPressed();
    });
    // Space and A jump whatever key the jetpack is on (3.2), unless the player gave them another job.
    UserInputService.InputBegan.Connect((input, processed) => {
      if (!processed && !inputGate.blocked && (input.KeyCode === Enum.KeyCode.Space || input.KeyCode === Enum.KeyCode.ButtonA) && !takenElsewhere(input.KeyCode.Name)) this.jumpPressed();
    });
    // Slide as a toggle (UX audit C6): a press starts it and the next stops it.
    onAction('slide', () => {
      if (onFootNow() && (this.humanoid?.MoveDirection.Magnitude ?? 0) > 0.3 && this.startRoll()) return;
      this.slideAt = os.clock();
      this.jetBurst();
      if (!playerSettings().slideToggle) return;
      this.slideLatched = !this.slideLatched;
      this.slideSince = os.clock();
      this.slid = false;
    });
    remote('Knockback').OnClientEvent.Connect((v: unknown) => {
      if (!typeIs(v, 'Vector3') || !this.root) return;
      this.setFree(true);
      this.freeLock = 0.35;
      this.climb = undefined;
      this.dash = undefined;
      this.rush = undefined;
      this.roll = undefined;
      this.steerUntil = os.clock() + BLAST_STEER_SECONDS;
      // Never more than a big blast's worth in one moment, however many land together (2.16).
      this.root.AssemblyLinearVelocity = this.root.AssemblyLinearVelocity.add(v.Magnitude > KNOCK_MAX ? v.Unit.mul(KNOCK_MAX) : v);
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
    this.animal = animalOf(character);
    this.def = ANIMALS[this.animal];
    this.energy = this.def.jetEnergy;
    this.heat = newJetHeat();
    this.free = false;
    this.climb = undefined;
    this.dash = undefined;
    this.rush = undefined;
    this.roll = undefined;
    this.rolledAt = undefined;
    this.tapAt = undefined;
    this.crouching = false;
    this.slideLatched = false;
    this.runT = 0;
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
      if (this.humanoid) this.humanoid.CameraOffset = new Vector3(0, EYE_Y.first, 0);
    } else {
      player.CameraMode = Enum.CameraMode.Classic;
      // Pull the camera back out; the minimum is restored next frame so scrolling still works.
      player.CameraMinZoomDistance = 12;
      task.defer(() => (player.CameraMinZoomDistance = 0.5));
      if (this.humanoid) this.humanoid.CameraOffset = new Vector3(1.8, EYE_Y.third, 0);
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

  /** Carrying a golden egg takes some of the go out of a moving ability. */
  private carryShare(): number {
    return player.GetAttribute(CARRYING_ATTR) === true ? CARRY_SHARE : 1;
  }

  /** The way you are pushing the stick, or ahead when standing still. */
  private heading(): Vector3 {
    const m = this.humanoid?.MoveDirection ?? Vector3.zero;
    const look = Workspace.CurrentCamera?.CFrame.LookVector ?? new Vector3(0, 0, -1);
    const way = m.Magnitude > 0.3 ? m : look;
    const flat = new Vector3(way.X, 0, way.Z);
    return flat.Magnitude > 0.01 ? flat.Unit : new Vector3(0, 0, -1);
  }

  /** Bad Egg: a quick roll along the ground, the way you are moving. Returns whether it began. */
  private startRoll(): boolean {
    const root = this.root;
    const hum = this.humanoid;
    const now = os.clock();
    if (!root || !hum || hum.Health <= 0 || root.Anchored || this.climb || this.dash || this.rush || this.roll || inputGate.blocked) return false;
    if (!this.grounded() || !canRoll(now, this.rolledAt)) return false;
    this.rolledAt = now;
    this.roll = { way: this.heading(), began: now, carrying: player.GetAttribute(CARRYING_ATTR) === true };
    this.slideLatched = false;
    remote('Roll').FireServer();
    play('slideLanding', { at: root });
    return true;
  }

  /** On a phone in the city: JET jumps when tapped and rolls when held. */
  private stepTap(): void {
    if (this.tapAt === undefined) return;
    if (!actionDown('jet')) {
      this.tapAt = undefined;
      this.jumpPressed();
    } else if (os.clock() - this.tapAt >= HOLD_TO_ROLL) {
      this.tapAt = undefined;
      if (!this.startRoll()) this.jumpPressed();
    }
  }

  /** Eggbert's Flap Dash (5.2): off at once the way you are moving; in the air, up or down with the view when heading that way. */
  private startDash(): void {
    const root = this.root;
    if (!root) return;
    const way = this.heading();
    const grounded = this.grounded();
    const look = Workspace.CurrentCamera?.CFrame.LookVector ?? way;
    const flatLook = new Vector3(look.X, 0, look.Z);
    const ahead = flatLook.Magnitude > 0.01 && way.Dot(flatLook.Unit) > 0.7;
    const dir = !grounded && ahead ? new Vector3(way.X, math.clamp(look.Y, -0.6, 0.6), way.Z).Unit : way;
    const [x, y, z] = dashVelocity(dir.X, dir.Y, dir.Z, grounded, this.carryShare());
    this.climb = undefined;
    this.rush = undefined;
    this.setFree(true);
    this.dash = { v: new Vector3(x, y, z), until: os.clock() + ABILITIES.Chicken.seconds };
    this.freeLock = ABILITIES.Chicken.seconds + 0.15;
    root.AssemblyLinearVelocity = this.dash.v;
  }

  /** Hamhock's Mud Rush (5.3): a slide that keeps its speed until it is over. */
  private startRush(): void {
    const share = this.carryShare();
    this.climb = undefined;
    this.dash = undefined;
    const v = this.root?.AssemblyLinearVelocity ?? Vector3.zero;
    // Already sliding faster than that: it doesn't slow you down.
    const speed = math.max(RUSH_SPEED * share, math.min(new Vector3(v.X, 0, v.Z).Magnitude, RUSH_SPEED * 1.4));
    this.rush = { way: this.heading(), speed, until: os.clock() + ABILITIES.Pig.seconds * share * (onFootNow() ? STREET_RUSH : 1) };
  }

  /** Turn a rush towards where the camera looks, not too sharply. */
  private turnRush(dt: number): void {
    const r = this.rush;
    const look = Workspace.CurrentCamera?.CFrame.LookVector;
    if (!r || !look) return;
    const want = new Vector3(look.X, 0, look.Z);
    if (want.Magnitude < 0.05) return;
    const angle = math.acos(math.clamp(r.way.Dot(want.Unit), -1, 1));
    // Set off sideways or backwards: it stays that way.
    if (angle < 0.01 || angle > math.rad(75)) return;
    const turned = r.way.Lerp(want.Unit, math.min(1, (math.rad(110) * dt) / angle));
    if (turned.Magnitude > 0.05) r.way = turned.Unit;
  }

  /** How fast a jump goes up. */
  private jumpSpeed(hum: Humanoid): number {
    return hum.UseJumpPower ? hum.JumpPower : math.sqrt(2 * Workspace.Gravity * hum.JumpHeight);
  }

  /** A jump was pressed (the jet key, Space or A): out of a slide, just after a ledge, or early for the landing. */
  private jumpPressed(): void {
    const now = os.clock();
    // The jet key is usually the jump key too: one press, one jump.
    if (now - this.jumpAt < 0.03) return;
    this.jumpAt = now;
    const hum = this.humanoid;
    const root = this.root;
    if (!hum || !root || hum.Health <= 0 || this.climb || this.roll || root.Anchored) return;
    const v = root.AssemblyLinearVelocity;
    if (this.free) {
      // Out of a slide: the speed comes along, and a little more (3.5).
      if (!this.riding || this.leapT > 0) return;
      const flat = new Vector3(v.X, 0, v.Z);
      const out = this.wasRideSlide && flat.Magnitude > this.def.walkSpeed ? flat.Unit.mul(slideJump(flat.Magnitude, this.def.jetCruise)) : flat;
      root.AssemblyLinearVelocity = new Vector3(out.X, math.max(v.Y, 0) + this.jumpSpeed(hum) * 0.9, out.Z);
      this.leapT = 0.25;
      this.jumped = true;
      if (this.wasRideSlide) play('slideLeap', { at: root });
      return;
    }
    if (this.jumped) return;
    // With no jetpack the jump is all this key does, whichever key it is on.
    if (onFootNow() && this.grounded()) {
      this.leap(hum, root);
      hum.ChangeState(Enum.HumanoidStateType.Jumping);
      return;
    }
    // Coyote time: a jump pressed just after walking off an edge still jumps.
    if (hum.GetState() === Enum.HumanoidStateType.Freefall && now - this.groundAt < COYOTE_SECONDS) this.leap(hum, root);
  }

  /** Straight up, keeping whatever speed there is across the ground. */
  private leap(hum: Humanoid, root: BasePart): void {
    const v = root.AssemblyLinearVelocity;
    root.AssemblyLinearVelocity = new Vector3(v.X, math.max(v.Y, this.jumpSpeed(hum)), v.Z);
    this.jumped = true;
    this.leapT = 0.25;
  }

  /** Slide pressed while flying and steering: a quick burst that way, for a share of the tank (3.6). */
  private jetBurst(): void {
    const root = this.root;
    const dir = this.humanoid?.MoveDirection;
    const cost = this.def.jetEnergy * BURST_FUEL;
    const now = os.clock();
    if (!root || !dir || !this.thrusting || dir.Magnitude < 0.3 || this.energy < cost * 1.2 || now - this.burstAt < BURST_GAP) return;
    this.burstAt = now;
    this.energy -= cost;
    const v = root.AssemblyLinearVelocity;
    const d = dir.Unit;
    const [x, z] = jetBurst(v.X, v.Z, d.X, d.Z, this.def.jetCruise);
    root.AssemblyLinearVelocity = new Vector3(x, v.Y, z);
    play('jetIgnite', { at: root, pitch: 1.5 });
  }

  /**
   * A ledge to pull up onto (3.3): something solid and upright just ahead, with a flat top no
   * higher than the chest and room to stand on it.
   */
  private ledge(dir: Vector3, ride: number): { up: number; over: Vector3 } | undefined {
    const root = this.root;
    if (!root || !this.character) return undefined;
    const params = new RaycastParams();
    params.FilterType = Enum.RaycastFilterType.Exclude;
    params.FilterDescendantsInstances = [this.character];
    params.RespectCanCollide = true;
    const feet = root.Position.Y - ride;
    const solid = (hit: RaycastResult | undefined) =>
      hit !== undefined && hit.Instance !== Workspace.Terrain && hit.Instance.Anchored && math.abs(hit.Normal.Y) < 0.4;
    let wall: RaycastResult | undefined;
    for (const h of [1.2, 2.4, 3.6]) {
      const hit = Workspace.Raycast(new Vector3(root.Position.X, feet + h, root.Position.Z), dir.mul(2.6), params);
      if (hit && solid(hit) && (!wall || hit.Distance < wall.Distance)) wall = hit;
    }
    if (!wall) return undefined;
    const edge = wall.Position.add(dir.mul(0.2));
    const from = new Vector3(edge.X, feet + ride + 2, edge.Z);
    const top = Workspace.Raycast(from, new Vector3(0, -ride - 1, 0), params);
    if (!top || top.Normal.Y < 0.7 || !canClimb(top.Position.Y - feet, ride)) return undefined;
    // Room for the body up there, and overhead on the way.
    const up = top.Position.Y - feet;
    if (Workspace.Raycast(root.Position, new Vector3(0, up + ride, 0), params)) return undefined;
    if (Workspace.Raycast(top.Position.add(new Vector3(0, 0.1, 0)), new Vector3(0, ride * 2, 0), params)) return undefined;
    if (Workspace.Raycast(root.Position.add(new Vector3(0, up, 0)), dir.mul(wall.Distance + 1.2), params)) return undefined;
    return { up, over: dir.mul(wall.Distance + 0.9) };
  }

  /** One frame of pulling up. Returns whether it is still going. */
  private climbStep(hum: Humanoid, root: BasePart, dt: number): boolean {
    const c = this.climb;
    if (!c) return false;
    c.t = math.min(1, c.t + dt / CLIMB_SECONDS);
    const at = climbPath(c.t);
    root.CFrame = new CFrame(c.from.add(new Vector3(0, (c.up + 0.15) * at.up, 0)).add(c.over.mul(at.over))).mul(root.CFrame.Rotation);
    root.AssemblyLinearVelocity = new Vector3(0, Workspace.Gravity * dt, 0);
    if (c.t < 1) return true;
    root.AssemblyLinearVelocity = c.over.Unit.mul(this.def.walkSpeed);
    this.climb = undefined;
    this.climbAt = os.clock();
    this.setFree(false);
    return false;
  }

  /** The first moment of a slide: a landing timed right turns the fall into speed (3.10), otherwise a short push (3.4). */
  private slideStart(sv: Vector3, mdir: Vector3, root: BasePart): Vector3 {
    const now = os.clock();
    const flat = new Vector3(sv.X, 0, sv.Z);
    if (this.wasRideSlide) {
      // The Humanoid lets go a frame or two after it's told to, and until then brakes to a walk: hold the push through that.
      if (now < this.pushUntil && flat.Magnitude > 3 && flat.Magnitude < this.pushSpeed) return sv.add(flat.Unit.mul(this.pushSpeed - flat.Magnitude));
      return sv;
    }
    const way = flat.Magnitude > 3 ? flat.Unit : mdir.Magnitude > 0.3 ? new Vector3(mdir.X, 0, mdir.Z).Unit : undefined;
    if (!way) return sv;
    let speed = flat.Magnitude;
    if (this.airFall > 0 && now - this.slideAt < LAND_WINDOW) {
      speed = landingSpeed(flat.Magnitude, this.airFall, this.def.jetCruise);
      if (speed > flat.Magnitude) play('slideLanding', { at: root });
    } else if (this.airFall <= 0 && now - this.pushAt > SLIDE_PUSH_GAP) {
      speed = slidePush(flat.Magnitude, this.def.walkSpeed);
      this.pushAt = now;
    }
    this.pushSpeed = speed;
    this.pushUntil = now + 0.08;
    return sv.add(way.mul(speed - flat.Magnitude));
  }

  private step(dt: number): void {
    const hum = this.humanoid;
    const root = this.root;
    if (!hum || !root || !root.Parent || hum.Health <= 0) {
      if (this.jetFx) this.jetFx.Enabled = false;
      this.climb = undefined;
      moveStatus.climbing = false;
      moveStatus.crouching = false;
      return;
    }
    const foot = onFootNow();
    if (foot && !this.firstPerson) {
      this.viewBefore ??= false;
      this.setFirstPerson(true);
    } else if (!foot && this.viewBefore !== undefined) {
      this.setFirstPerson(this.viewBefore);
      this.viewBefore = undefined;
    }
    moveStatus.rollReady = this.rolledAt === undefined ? 1 : math.clamp((os.clock() - this.rolledAt) / ROLL_WAIT, 0, 1);
    // Held where you start until GO (server/game/round.ts): look and aim about, but stay put.
    if (root.Anchored) {
      const cam = Workspace.CurrentCamera;
      if (cam && cam.CameraType === Enum.CameraType.Custom) {
        const [, yaw] = cam.CFrame.ToOrientation();
        root.CFrame = new CFrame(root.Position).mul(CFrame.Angles(0, yaw, 0));
      }
      if (this.firstPerson) for (const d of this.bodyParts) d.LocalTransparencyModifier = 1;
      if (this.jetFx) this.jetFx.Enabled = false;
      this.airTime = 0;
      this.airFall = 0;
      moveStatus.thrusting = false;
      moveStatus.sliding = false;
      moveStatus.crouching = false;
      moveStatus.rolling = false;
      moveStatus.energy = this.energy;
      moveStatus.speed = 0;
      return;
    }
    if (this.climbStep(hum, root, dt)) {
      moveStatus.thrusting = false;
      moveStatus.sliding = false;
      moveStatus.climbing = true;
      if (this.jetFx) this.jetFx.Enabled = false;
      if (this.firstPerson) for (const d of this.bodyParts) d.LocalTransparencyModifier = 1;
      return;
    }
    moveStatus.climbing = false;
    this.leapT = math.max(0, this.leapT - dt);
    if (foot) this.stepTap();
    const grounded = this.grounded();
    // A toggled slide ends by itself once it has run out of speed on the ground.
    if (this.slideLatched && grounded && this.slid && os.clock() - this.slideSince > 0.8) {
      const vv = root.AssemblyLinearVelocity;
      if (new Vector3(vv.X, 0, vv.Z).Magnitude < this.def.walkSpeed * 0.6) this.slideLatched = false;
    }
    const slideHeld = playerSettings().slideToggle ? this.slideLatched : actionDown('slide');
    const v1 = root.AssemblyLinearVelocity;
    const under = slideHeld && grounded ? this.groundHit(hum.HipHeight + root.Size.Y / 2 + 1.5) : undefined;
    if (this.roll && (rollSpeed(os.clock() - this.roll.began) === undefined || !foot)) this.roll = undefined;
    this.crouching =
      slideHeld && grounded && this.roll === undefined && this.rush === undefined && under !== undefined && !this.thrusting && this.freeLock <= 0 && this.leapT <= 0 &&
      (foot || crouches(new Vector3(v1.X, 0, v1.Z).Magnitude, this.def.walkSpeed, under.Normal.Y, this.crouching));
    if (this.rush && (os.clock() >= this.rush.until || this.thrusting)) this.rush = undefined;
    this.turnRush(dt);
    // (On foot there is no slide: a roll, or Hamhock's rush, and holding the key is a crouch.)
    const wantSlide = (slideHeld && !this.crouching && !foot) || this.rush !== undefined || this.roll !== undefined;
    if (wantSlide) this.slid = true;
    if (grounded) {
      this.groundAt = os.clock();
      if (hum.GetState() !== Enum.HumanoidStateType.Jumping) this.jumped = false;
    } else if (hum.GetState() === Enum.HumanoidStateType.Jumping) this.jumped = true;
    // Toggle mode: the jetpack stays on until pressed again, landing or running dry.
    const landed = grounded && this.airTime > 0.3;
    // Pressed jump a moment too early: it jumps as the feet touch (3.1).
    // The jet may have sputtered for the same press, so it counts for the moment after landing too.
    if (grounded && this.airTime > 0.1) this.touchAt = os.clock();
    if (grounded && this.leapT <= 0 && os.clock() - this.touchAt < 0.1 && this.jumpAt <= this.touchAt && this.touchAt - this.jumpAt < JUMP_BUFFER) {
      this.touchAt = -math.huge;
      this.leap(hum, root);
      if (!this.free) hum.ChangeState(Enum.HumanoidStateType.Jumping);
    }
    this.airTime = grounded ? 0 : this.airTime + dt;
    if (this.jetLatched && (landed || this.heat.overheated)) this.jetLatched = false;
    const wantJet = foot ? false : playerSettings().jetToggle ? this.jetLatched : actionDown('jet');
    const jet = updateJet(this.energy, wantJet, grounded, this.thrusting, this.def, dt, this.heat);
    this.energy = jet.energy;
    // On the ground a jump starts the flight; thrust only lifts once airborne or after the jump.
    // Keyboards and controllers also get Roblox's own jump from the same key, but the phone's JET
    // button has nothing else, so the take-off jump is made here (it used to wait for a jump that
    // never came on phones).
    if (jet.thrusting && grounded && !this.free && hum.GetState() !== Enum.HumanoidStateType.Jumping && os.clock() - this.takeoffAt > 0.4) {
      this.takeoffAt = os.clock();
      const up = this.jumpSpeed(hum);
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
    if (!grounded) this.airFall = math.max(0, -v.Y);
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
    const mdir = hum.MoveDirection;
    // Ledges: in the air, heading for one is enough; on foot, lean on it a moment without firing.
    const blocked = !this.free && grounded && mdir.Magnitude > 0.5 && flat < this.def.walkSpeed * 0.3 && os.clock() - impulses.firedAt > 1;
    this.leanT = blocked && !this.crouching ? this.leanT + dt : 0;
    if (mdir.Magnitude > 0.5 && v.Y < 30 && this.freeLock <= 0 && os.clock() - this.climbAt > 0.35 && ((!grounded && this.airTime > 0.1) || this.leanT > LEAN_SECONDS)) {
      const way = new Vector3(mdir.X, 0, mdir.Z).Unit;
      const found = this.ledge(way, hum.HipHeight + root.Size.Y / 2);
      if (found) {
        this.climb = { from: root.Position, up: found.up, over: found.over, t: 0 };
        this.leanT = 0;
        this.airFall = 0;
        this.setFree(true);
        this.riding = false;
        play('climb', { at: root });
      }
    }
    this.riding = false;
    if (!this.free) this.wasRideSlide = false;
    if (this.free) {
      if (this.align) this.align.CFrame = facing;
      // Riding the ground while sliding: the Humanoid no longer holds the body up, so keep the
      // root at standing height over the surface ourselves and let shared/movement decide the
      // slide. Contact physics never touches the terrain, so nothing sinks, snags or grinds.
      const ride = hum.HipHeight + root.Size.Y / 2;
      const hit = this.groundHit(ride + 1.5 + math.max(0, -v.Y * dt));
      const riding =
        hit !== undefined && !this.thrusting && this.freeLock <= 0 && this.leapT <= 0 && !this.climb;
      this.riding = riding;
      if (riding && hit) {
        const n = hit.Normal;
        let sv = v;
        const into = sv.Dot(n);
        if (into < 0) sv = sv.sub(n.mul(into));
        if (this.roll) sv = this.roll.way.sub(n.mul(this.roll.way.Dot(n))).Unit.mul(rollSpeed(os.clock() - this.roll.began, this.roll.carrying) ?? 0);
        else if (this.rush) sv = this.rush.way.sub(n.mul(this.rush.way.Dot(n))).Unit.mul(this.rush.speed);
        else if (wantSlide) sv = this.slideStart(sv, mdir, root);
        this.wasRideSlide = wantSlide;
        this.airFall = 0;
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
        this.wasRideSlide = false;
        // Thrown by a blast: more say in where you land, for a moment (3.19).
        const def = os.clock() < this.steerUntil ? { ...this.def, airControl: this.def.airControl * BLAST_STEER } : this.def;
        const a = extraAccel(
          { x: v.X, y: v.Y, z: v.Z },
          { x: mdir.X, z: mdir.Z },
          this.thrusting ? this.spool : 0,
          true,
          def,
        );
        root.AssemblyLinearVelocity = v.add(new Vector3(a.x, a.y, a.z).mul(dt));
        if (this.dash) {
          const over = os.clock() >= this.dash.until;
          const d = this.dash.v;
          root.AssemblyLinearVelocity = over ? new Vector3(dashEnd(d.X), dashEnd(d.Y), dashEnd(d.Z)) : d;
          if (over) this.dash = undefined;
        } else if (this.roll) {
          const s = rollSpeed(os.clock() - this.roll.began, this.roll.carrying) ?? 0;
          root.AssemblyLinearVelocity = new Vector3(this.roll.way.X * s, root.AssemblyLinearVelocity.Y, this.roll.way.Z * s);
        } else if (this.rush) root.AssemblyLinearVelocity = new Vector3(this.rush.way.X * this.rush.speed, root.AssemblyLinearVelocity.Y, this.rush.way.Z * this.rush.speed);
      }
    } else if (!cam || cam.CameraType === Enum.CameraType.Custom) {
      // Shift-lock style: the animal faces the camera so aiming is natural. Not while a scripted
      // camera (intro, victory) is circling, or the animal would spin to keep its back to it.
      root.CFrame = new CFrame(root.Position).mul(facing);
    }

    if (this.firstPerson && this.character) for (const d of this.bodyParts) d.LocalTransparencyModifier = 1;

    // Mud is heavy going on foot; carrying a golden egg, a little quicker (launch phase 5, item 5).
    // (The stink egg in the city gives no such help.)
    const wearing = player.GetAttribute(CARRYING_ATTR) === true;
    const carrying = wearing && !foot ? CARRIER_SPEED : 1;
    // Three seconds of running with nobody to shoot at builds to a sprint (3.18); firing ends it, and
    // so do stopping, crouching and the golden egg. A short hop doesn't.
    const ahead = new Vector3(look.X, 0, look.Z);
    const onward = mdir.Magnitude > 0.7 && ahead.Magnitude > 0.01 && mdir.Unit.Dot(ahead.Unit) > 0.4;
    const running = onward && !this.free && !this.crouching && !wearing && flat > this.def.walkSpeed * 0.8 && os.clock() - impulses.firedAt > 0.5;
    if (running) this.runT += dt;
    else if (grounded || !onward) this.runT = 0;
    if (os.clock() >= this.mudAt) {
      this.mudAt = os.clock() + 0.1;
      this.inMud = inRushMud(root.Position, player.UserId, player.GetAttribute('Team'));
    }
    const held = this.animal === 'Cow' ? this.character?.GetAttribute(ABILITY_UNTIL) : undefined;
    const door = typeIs(held, 'number') && Workspace.GetServerTimeNow() < held ? DOOR_WALK : 1;
    // In a Bloater's cloud on Chopper Hill (zombie plan 5.06): slowed until it clears.
    const gassed = player.GetAttribute('Gassed');
    const gas = typeIs(gassed, 'number') && Workspace.GetServerTimeNow() < gassed ? GAS_SLOW : 1;
    if (!this.free)
      hum.WalkSpeed = this.def.walkSpeed * carrying * runScale(this.runT) * (this.crouching ? CROUCH_SPEED : 1) * (hum.FloorMaterial === Enum.Material.Mud || this.inMud ? MUD_WALK : 1) * door * gas;
    // Crouching brings the camera down with the body.
    this.low += ((this.crouching || this.roll ? 1 : 0) - this.low) * math.min(1, dt * 12);
    const offset = hum.CameraOffset;
    hum.CameraOffset = new Vector3(offset.X, (this.firstPerson ? EYE_Y.first : EYE_Y.third) - this.low * CROUCH_DROP[this.animal], offset.Z);

    if (this.jetFx) this.jetFx.Enabled = this.thrusting;
    if (grounded && !this.free) this.airFall = 0;
    moveStatus.energy = this.energy;
    moveStatus.overheated = this.heat.overheated;
    moveStatus.thrusting = this.thrusting;
    moveStatus.sliding = this.free && wantSlide;
    moveStatus.crouching = this.crouching;
    moveStatus.rolling = this.roll !== undefined;
    moveStatus.free = this.free;
    moveStatus.speed = v.Magnitude;
  }
}

export function startController(): void {
  new Controller();
}
