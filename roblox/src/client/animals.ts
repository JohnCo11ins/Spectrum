import { KeyframeSequenceProvider, Players, RunService, Workspace } from '@rbxts/services';
import { ANIMAL_IDS, type AnimalId } from 'shared/animals';
import { remote } from 'shared/net';
import { moveStatus } from './controller';

/**
 * Animates every animal on this client: the local player's and everyone else's, from the same
 * rules, so nothing depends on animation replication.
 *
 * Layers, bottom to top:
 * 1. The Meshy clips (idle, run, fall), blended by speed instead of switched. Run plays at the
 *    animal's real ground speed so feet don't slide, and backwards when backpedalling.
 * 2. The body: turns smoothly instead of snapping, faces where it runs while the spine twists
 *    back toward the aim, leans into turns and accelerations, dips on landing, tilts with the
 *    jetpack and lies into a belly slide (the Cow skids upright).
 * 3. Bones on top of the clip: the spine and head follow the aim up and down, and breathe.
 *
 * The visual mesh hangs off the root on a local Weld whose offset this rewrites each frame; the
 * server's WeldConstraint is switched off on this client only.
 *
 * The clips are KeyframeSequences in ReplicatedStorage.Animals.<Animal>.Anims. Registering them
 * only works in Studio; a published game needs them uploaded as Animation assets (item 1.05).
 */

const enum Move {
  Walk = 0,
  Jet = 1,
  Slide = 2,
  Air = 3,
}

interface Tune {
  /** Ground speed (studs/s) at which the run clip plays at normal speed. */
  stride: number;
  /** How fast the body turns toward its target (higher snaps sooner). */
  turn: number;
  /** Lean strength into turns and accelerations. */
  lean: number;
  /** Slide pose: forward pitch in degrees (belly slide), and how far the body drops. */
  slidePitch: number;
  slideDrop: number;
}

const TUNE: Record<AnimalId, Tune> = {
  Chicken: { stride: 15, turn: 14, lean: 1, slidePitch: 70, slideDrop: 1.4 },
  Pig: { stride: 14, turn: 11, lean: 0.85, slidePitch: 75, slideDrop: 1.6 },
  Cow: { stride: 12, turn: 8, lean: 0.6, slidePitch: -12, slideDrop: 0.6 },
};

const CLIPS = ['idle', 'run', 'fall'] as const;
type Clip = (typeof CLIPS)[number];

const idCache = new Map<KeyframeSequence, string>();
function animationFor(kfs: KeyframeSequence): Animation {
  let id = idCache.get(kfs);
  if (id === undefined) {
    id = KeyframeSequenceProvider.RegisterKeyframeSequence(kfs);
    idCache.set(kfs, id);
  }
  const a = new Instance('Animation');
  a.AnimationId = id;
  return a;
}

const player = Players.LocalPlayer;

function yawOf(v: Vector3): number {
  return math.atan2(-v.X, -v.Z);
}

/** Shortest signed difference between two angles. */
function angleDiff(a: number, b: number): number {
  let d = (a - b) % (2 * math.pi);
  if (d > math.pi) d -= 2 * math.pi;
  if (d < -math.pi) d += 2 * math.pi;
  return d;
}

/** Frame-rate independent approach of `current` toward `target`. */
function approach(current: number, target: number, rate: number, dt: number): number {
  return current + (target - current) * (1 - math.exp(-rate * dt));
}

class Rig {
  private readonly tune: Tune;
  private readonly weld: Weld;
  private readonly rest: CFrame;
  private readonly tracks = new Map<Clip, AnimationTrack>();
  private readonly weights = new Map<Clip, number>();
  private readonly spine: Bone[] = [];
  private readonly neck?: Bone;
  private readonly head?: Bone;
  private readonly params = new RaycastParams();
  private yaw: number;
  private roll = 0;
  private pitch = 0;
  private drop = 0;
  private dip = 0;
  private dipVel = 0;
  private twist = 0;
  private aimPitch = 0;
  private lastVel = Vector3.zero;
  private wasAir = false;
  private breath = 0;
  private puff = 0;
  alive = true;

  constructor(
    readonly character: Model,
    private readonly root: BasePart,
    private readonly mesh: BasePart,
    animal: AnimalId,
    private readonly local_: boolean,
  ) {
    this.tune = TUNE[animal];
    this.rest = root.CFrame.ToObjectSpace(mesh.CFrame);
    this.yaw = yawOf(root.CFrame.LookVector);
    const weld = new Instance('Weld');
    weld.Name = 'AnimalPose';
    weld.Part0 = root;
    weld.Part1 = mesh;
    weld.C0 = this.rest;
    weld.Parent = mesh;
    this.weld = weld;
    for (const c of mesh.GetChildren()) if (c.IsA('WeldConstraint')) c.Enabled = false;

    this.params.FilterDescendantsInstances = [character];
    this.params.FilterType = Enum.RaycastFilterType.Exclude;

    for (const name of ['Spine02', 'Spine01', 'Spine']) {
      const b = mesh.FindFirstChild(name, true);
      if (b && b.IsA('Bone')) this.spine.push(b);
    }
    const neck = mesh.FindFirstChild('neck', true);
    if (neck && neck.IsA('Bone')) this.neck = neck;
    const head = mesh.FindFirstChild('Head', true);
    if (head && head.IsA('Bone')) this.head = head;

    const body = mesh.Parent as Model;
    const anims = body.FindFirstChild('Anims');
    if (!anims) return;
    let controller = body.FindFirstChildOfClass('AnimationController');
    if (!controller) {
      controller = new Instance('AnimationController');
      controller.Parent = body;
    }
    const animator = controller.FindFirstChildOfClass('Animator') ?? new Instance('Animator');
    animator.Parent = controller;
    for (const clip of CLIPS) {
      const kfs = anims.FindFirstChild(clip);
      if (!kfs || !kfs.IsA('KeyframeSequence')) continue;
      const [ok, track] = pcall(() => animator.LoadAnimation(animationFor(kfs)));
      if (!ok || !typeIs(track, 'Instance')) continue;
      track.Looped = true;
      track.Priority = Enum.AnimationPriority.Core;
      // Idle never fully stops, so the Animator rewrites every bone each frame and the
      // procedural layer on top never accumulates.
      track.Play(0, clip === 'idle' ? 1 : 0.001, 1);
      this.tracks.set(clip, track);
      this.weights.set(clip, clip === 'idle' ? 1 : 0);
    }
  }

  private state(): Move {
    if (this.local_) {
      if (moveStatus.sliding) return Move.Slide;
      if (moveStatus.thrusting) return Move.Jet;
      return Move.Walk; // air is decided from the ground check below
    }
    const m = this.character.GetAttribute('Move');
    return typeIs(m, 'number') ? (m as Move) : Move.Walk;
  }

  private aimYaw(): number {
    if (this.local_) {
      const cam = Workspace.CurrentCamera;
      if (cam) return yawOf(cam.CFrame.LookVector);
    }
    return yawOf(this.root.CFrame.LookVector);
  }

  private targetAimPitch(): number {
    if (this.local_) {
      const cam = Workspace.CurrentCamera;
      return cam ? math.asin(math.clamp(cam.CFrame.LookVector.Y, -1, 1)) : 0;
    }
    const p = this.character.GetAttribute('AimPitch');
    return typeIs(p, 'number') ? p : 0;
  }

  step(dt: number): void {
    if (!this.root.Parent || !this.mesh.Parent) {
      this.alive = false;
      return;
    }
    const tune = this.tune;
    const v = this.root.AssemblyLinearVelocity;
    const flat = new Vector3(v.X, 0, v.Z);
    const speed = flat.Magnitude;
    const ride = this.rest.Position.Y; // negative: mesh centre sits below the root
    const reach = math.abs(ride) + this.mesh.Size.Y / 2 + 1.5;
    const ground = Workspace.Raycast(this.root.Position, new Vector3(0, -reach, 0), this.params);
    let move = this.state();
    const air = ground === undefined;
    if (move === Move.Walk && air) move = Move.Air;

    // ---- facing ---------------------------------------------------------------------------
    const aim = this.aimYaw();
    let target = aim;
    let backwards = false;
    if (move === Move.Slide && speed > 4) {
      target = yawOf(flat);
    } else if (move === Move.Walk && speed > 3) {
      const moveYaw = yawOf(flat);
      const rel = angleDiff(moveYaw, aim);
      if (math.abs(rel) > math.rad(110)) {
        // Backpedalling: face the aim, run the clip in reverse.
        backwards = true;
        target = angleDiff(moveYaw + math.pi, 0);
      } else {
        // Legs go where you run, up to 70 degrees off the aim; the spine twists back.
        target = aim + math.clamp(rel, -math.rad(70), math.rad(70));
      }
    } else if (move === Move.Walk) {
      // Standing: only turn once the aim is well off to the side, like a real animal.
      const off = angleDiff(aim, this.yaw);
      target = math.abs(off) > math.rad(50) ? aim : this.yaw;
    }
    const before = this.yaw;
    this.yaw = this.yaw + angleDiff(target, this.yaw) * (1 - math.exp(-tune.turn * dt));
    const yawRate = angleDiff(this.yaw, before) / math.max(dt, 1e-3);
    const twistTarget = math.clamp(angleDiff(aim, this.yaw), -math.rad(80), math.rad(80));
    this.twist = approach(this.twist, move === Move.Slide ? twistTarget * 0.5 : twistTarget, 18, dt);

    // ---- lean, tilt, drop -----------------------------------------------------------------
    const accel = flat.sub(new Vector3(this.lastVel.X, 0, this.lastVel.Z)).div(math.max(dt, 1e-3));
    this.lastVel = v;
    const facing = new Vector3(-math.sin(this.yaw), 0, -math.cos(this.yaw));
    const forwardAccel = accel.Dot(facing);
    let rollTarget = math.clamp(-yawRate * speed * 0.004 * tune.lean, -0.45, 0.45);
    let pitchTarget = math.clamp(-forwardAccel * 0.0025 * tune.lean, -0.3, 0.3);
    let dropTarget = 0;
    if (move === Move.Walk && speed > 3 && !backwards) pitchTarget -= math.min(speed / 60, 0.2);
    if (move === Move.Jet) {
      // Lean into the thrust: forward with horizontal speed, legs trailing.
      pitchTarget = -math.clamp(speed / 70, 0.1, 0.55);
      rollTarget *= 1.5;
    } else if (move === Move.Air) {
      pitchTarget = math.clamp(-v.Y / 300, -0.25, 0.25);
    } else if (move === Move.Slide) {
      pitchTarget = -math.rad(tune.slidePitch) * math.clamp(0.6 + speed / 120, 0.6, 1);
      dropTarget = tune.slideDrop;
      rollTarget = math.clamp(rollTarget * 2, -0.6, 0.6);
    }
    this.roll = approach(this.roll, rollTarget, 8, dt);
    this.pitch = approach(this.pitch, pitchTarget, move === Move.Slide ? 10 : 6, dt);
    this.drop = approach(this.drop, dropTarget, 10, dt);

    // Landing: a springy dip scaled by how hard we hit.
    if (this.wasAir && !air && this.lastFallSpeed > 25) {
      this.dipVel -= math.min(this.lastFallSpeed / 25, 6);
    }
    this.lastFallSpeed = math.max(0, -v.Y);
    this.wasAir = air;
    this.dipVel += (-this.dip * 220 - this.dipVel * 16) * dt;
    this.dip += this.dipVel * dt;

    const rootYaw = yawOf(this.root.CFrame.LookVector);
    const pos = this.rest.Position.add(new Vector3(0, -this.drop + math.min(this.dip, 0) * 0.35, 0));
    this.weld.C0 = new CFrame(pos)
      .mul(CFrame.Angles(0, angleDiff(this.yaw, rootYaw), 0))
      .mul(CFrame.Angles(this.pitch, 0, this.roll))
      .mul(this.rest.Rotation);

    // ---- clips ----------------------------------------------------------------------------
    let wIdle = 0;
    let wRun = 0;
    let wFall = 0;
    if (move === Move.Walk) {
      const t = math.clamp((speed - 1) / 5, 0, 1);
      wRun = t;
      wIdle = 1 - t;
    } else {
      wFall = 1;
    }
    this.blend('idle', math.max(wIdle, 0.001), dt);
    this.blend('run', wRun, dt);
    this.blend('fall', wFall, dt);
    const run = this.tracks.get('run');
    if (run) run.AdjustSpeed(math.clamp(speed / tune.stride, 0.5, 2.2) * (backwards ? -1 : 1));
    const fall = this.tracks.get('fall');
    if (fall) fall.AdjustSpeed(move === Move.Slide ? 0.15 : move === Move.Jet ? 1.4 : 1);

    // ---- bones on top of the clip ---------------------------------------------------------
    this.aimPitch = approach(this.aimPitch, this.targetAimPitch(), 14, dt);
    this.puff = approach(this.puff, move === Move.Jet ? 1 : 0, 0.6, dt);
    this.breath += dt * (1.6 + this.puff * 3);
    const breathe = math.sin(this.breath) * (0.025 + this.puff * 0.03);
    const n = this.spine.size();
    // Spine pitch counters the body tilt a little, so the head stays up when leaning.
    const counter = move === Move.Slide ? -this.pitch * 0.35 : -this.pitch * 0.25;
    for (const b of this.spine) {
      b.Transform = b.Transform.mul(
        CFrame.Angles((this.aimPitch * 0.35 + counter) / n + breathe, this.twist * 0.6 / n, 0),
      );
    }
    if (this.neck) this.neck.Transform = this.neck.Transform.mul(CFrame.Angles(this.aimPitch * 0.25, this.twist * 0.2, 0));
    if (this.head)
      this.head.Transform = this.head.Transform.mul(
        CFrame.Angles(this.aimPitch * 0.3 + (move === Move.Slide ? -this.pitch * 0.4 : 0), this.twist * 0.2, 0),
      );
  }

  private lastFallSpeed = 0;

  private blend(clip: Clip, target: number, dt: number): void {
    const track = this.tracks.get(clip);
    if (!track) return;
    const w = approach(this.weights.get(clip) ?? 0, target, 10, dt);
    this.weights.set(clip, w);
    track.AdjustWeight(math.max(w, 0.001), 0);
  }
}

function animalOf(character: Model): AnimalId | undefined {
  const a = character.GetAttribute('Animal');
  for (const id of ANIMAL_IDS) if (id === a) return id;
  return undefined;
}

const rigs = new Map<Model, Rig>();
const pending = new Set<Model>();

function track(character: Model): void {
  if (rigs.has(character) || pending.has(character)) return;
  pending.add(character);
  task.spawn(() => {
    const root = character.WaitForChild('HumanoidRootPart', 10) as BasePart | undefined;
    const body = character.WaitForChild('Animal', 10);
    const mesh = body?.WaitForChild('AnimalPart', 10);
    pending.delete(character);
    if (!root || !mesh || !mesh.IsA('MeshPart') || !character.Parent) return;
    if (!mesh.FindFirstChildWhichIsA('Bone')) return; // parts-built stand-in: nothing to rig
    const animal = animalOf(character);
    if (!animal) return;
    rigs.set(character, new Rig(character, root, mesh, animal, character === player.Character));
  });
}

function watchPlayer(p: Player): void {
  p.CharacterAdded.Connect(track);
  if (p.Character) track(p.Character);
}

export function startAnimals(): void {
  for (const p of Players.GetPlayers()) watchPlayer(p);
  Players.PlayerAdded.Connect(watchPlayer);

  // Each frame, after the Animator has posed the bones and before the frame is drawn.
  RunService.PreRender.Connect((dt) => {
    for (const [character, rig] of rigs) {
      if (!character.Parent || !rig.alive) rigs.delete(character);
      else rig.step(dt);
    }
  });

  // Tell everyone else how we're aiming and moving, about 10 times a second.
  const pose = remote('Pose');
  let acc = 0;
  RunService.Heartbeat.Connect((dt) => {
    acc += dt;
    if (acc < 0.1) return;
    acc = 0;
    const cam = Workspace.CurrentCamera;
    if (!cam || !player.Character) return;
    const pitch = math.asin(math.clamp(cam.CFrame.LookVector.Y, -1, 1));
    const move = moveStatus.sliding
      ? Move.Slide
      : moveStatus.thrusting
        ? Move.Jet
        : moveStatus.free
          ? Move.Air
          : Move.Walk;
    pose.FireServer(math.floor(pitch * 100) / 100, move);
  });
}
