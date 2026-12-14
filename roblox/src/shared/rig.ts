import type { AnimalId } from './animals';
import { DEFAULT_LEGS, EMOTES, POSES, type LegShape, type MoveFrame } from './emotes';
import { Jiggle } from './jiggle';
import {
  FLOURISH,
  FLOURISH_MIN_SECONDS,
  FLOURISH_SHARE,
  HAND_FEEL,
  INSPECT,
  RELOADS,
  buildTrack,
  sampleTrack,
  type HandFrame,
  type HandTrack,
} from './handwork';
import type { WeaponArtId } from './weapons';

/**
 * Procedural animation for the three animals: every pose is computed in code each frame and
 * written straight to the skeleton's bones, so there are no animation assets to upload and
 * nothing that only works in Studio.
 *
 * All three meshes share one skeleton (Hips, Spine02, Spine01, Spine, neck, Head, Left/Right
 * Shoulder, Arm, ForeArm, Hand, UpLeg, Leg, Foot, ToeBase) bound in a T-pose facing -Z. Each
 * bone's rotation is written "in rest axes": as a rotation about the mesh's own right (X), up (Y)
 * and back (Z) axes, applied after its parent's. So a thigh swings forward with a positive X
 * angle, a knee bends with a negative one, and a left arm drops to the side with a positive Z.
 *
 * The rig also works out how the whole body should sit on the character's root (turning,
 * leaning, bobbing, sliding, tumbling, falling over) and hands that back as `body`, a CFrame
 * relative to the root. The caller puts it on the weld (real characters) or the part (the test
 * room).
 */

export const enum Move {
  Walk = 0,
  Jet = 1,
  Slide = 2,
  Air = 3,
}

/** What the rig needs to know each frame. */
export interface RigInput {
  dt: number;
  /** World velocity of the character. */
  velocity: Vector3;
  move: Move;
  /** Feet near the ground (from a raycast). */
  grounded: boolean;
  /** Ground normal under the feet, when grounded. */
  normal?: Vector3;
  /** Where the player aims: yaw (radians, 0 = -Z, positive = left) and pitch (positive = up). */
  aimYaw: number;
  aimPitch: number;
  /** The root part's own yaw, which the body pose is relative to. */
  rootYaw: number;
  dead: boolean;
  /**
   * Foot placement: the ground height under the root, and a probe for the ground height under
   * any point (undefined when there's none). Leave out to skip foot placement (far away).
   */
  groundY?: number;
  groundAt?: (at: Vector3) => number | undefined;
  /** Health as a share of the maximum (0..1); under a quarter the animal hunches and limps. */
  health?: number;
  /**
   * Something worth a look (the world offset from this animal to it): another animal close by,
   * or one just knocked out.
   * While calm the head turns toward it, as far as the neck goes, instead of glancing at random.
   */
  lookAt?: Vector3;
}

/**
 * A weapon in the animal's hands, in studs in the weapon model's own space (barrel along +Z),
 * already scaled to this animal. See WeaponHold in shared/weapons.ts.
 */
export interface HeldWeapon {
  style: 'pistol' | 'rifle';
  grip: Vector3;
  support: Vector3;
  /** Barrel length in studs. */
  length: number;
  /** Which model it is, for its reload (shared/handwork.ts). */
  art?: WeaponArtId;
}

/** Hand work under way (shared/handwork.ts): a reload, or an idle inspect. */
interface HandWork {
  kind: 'reload' | 'inspect';
  track: HandTrack;
  /** The hero's flourish over the end of a reload, when it's long enough for one. */
  flourish?: HandTrack;
  t: number;
  len: number;
}

interface Style {
  /** Studs travelled per full gait cycle (two steps). */
  stride: number;
  /** Ground speed at which the gait reaches full size. */
  runSpeed: number;
  turn: number;
  lean: number;
  /** Belly slide (true) or upright skid (false). */
  belly: boolean;
  slidePitch: number;
  slideDrop: number;
  /**
   * Gait: bounce (studs, on top of the drop the legs need to stay on the ground), hip roll, hip
   * twist, thigh swing, knee lift, arm swing, wing flap.
   */
  bob: number;
  sway: number;
  twist: number;
  thigh: number;
  knee: number;
  armSwing: number;
  flap: number;
  /** Whole-body strut per step (the chicken's bob; heads can't nod, so the body does). */
  headBob: number;
  /**
   * How much the feet may slide for a quicker step. 1 keeps them planted; more takes longer,
   * slower strides than the legs can really cover.
   */
  slip: number;
  /**
   * The most steps a second the legs ever take. Short legs at full speed would otherwise patter
   * so fast the whole body buzzes (the bounce and strut ride on each step), so past this the
   * stride lengthens and the feet slide a little instead.
   */
  cadence: number;
  /** Landing: how deep the legs fold (share of leg length per unit of spring) and the spring. */
  land: number;
  landK: number;
  landC: number;
  /**
   * Head on turns: `stab` holds the head still in the world while the body turns under it and
   * then snaps it round (a chicken); `lead` turns the head into a turn ahead of the body.
   */
  stab: number;
  lead: number;
  /** Small head turns now and then while standing: how far, how often, how snappy. */
  glance: number;
  glanceEvery: number;
  glanceRate: number;
  /** Standing weight shift from foot to foot: how far the body rolls, and how fast. */
  shift: number;
  shiftRate: number;
  /** How far the arms or wings drop from the bind T-pose to rest at the sides. */
  armDown: number;
  idles: readonly Idle[];
}

type Idle = 'look' | 'peck' | 'preen' | 'scratch' | 'sniff' | 'stomp' | 'shake' | 'rest';

const STYLE: Record<AnimalId, Style> = {
  Chicken: {
    stride: 6,
    runSpeed: 22,
    turn: 14,
    lean: 1,
    belly: true,
    slidePitch: 72,
    slideDrop: 1.4,
    bob: 0.1,
    sway: 0.06,
    twist: 0.12,
    thigh: 0.75,
    knee: 1.1,
    armSwing: 0.15,
    flap: 0.5,
    headBob: 0.35,
    slip: 1.1,
    cadence: 6.5,
    land: 0.6,
    landK: 260,
    landC: 18,
    stab: 1,
    lead: 0,
    glance: 0.45,
    glanceEvery: 0.9,
    glanceRate: 28,
    shift: 0,
    shiftRate: 0,
    armDown: 1.25,
    idles: ['look', 'peck', 'preen', 'scratch'],
  },
  Pig: {
    stride: 7,
    runSpeed: 19,
    turn: 11,
    lean: 0.85,
    belly: true,
    slidePitch: 76,
    slideDrop: 1.6,
    bob: 0.22,
    sway: 0.1,
    twist: 0.15,
    thigh: 0.7,
    knee: 0.9,
    armSwing: 0.7,
    flap: 0,
    headBob: 0.08,
    slip: 1.2,
    cadence: 5.5,
    land: 0.8,
    landK: 200,
    landC: 9,
    stab: 0,
    lead: 0.05,
    glance: 0.28,
    glanceEvery: 2.2,
    glanceRate: 9,
    shift: 0.012,
    shiftRate: 1.3,
    armDown: 1.2,
    idles: ['look', 'sniff', 'shake'],
  },
  Cow: {
    stride: 8.5,
    runSpeed: 16,
    turn: 8,
    lean: 0.6,
    belly: false,
    slidePitch: -12,
    slideDrop: 0.6,
    bob: 0.06,
    sway: 0.16,
    twist: 0.1,
    thigh: 0.6,
    knee: 0.8,
    armSwing: 0.55,
    flap: 0,
    headBob: 0.05,
    slip: 1.3,
    cadence: 4.5,
    land: 1,
    landK: 120,
    landC: 13,
    stab: 0,
    lead: 0.08,
    glance: 0.2,
    glanceEvery: 3.5,
    glanceRate: 3.5,
    shift: 0.03,
    shiftRate: 0.6,
    armDown: 1.1,
    idles: ['look', 'stomp', 'shake', 'rest'],
  },
};

const CHEER_SECONDS = 2.4;
/** How far below the shoulders (in arm lengths) and how far out in front the weapon is held. */
const HOLD_DROP = { pistol: 0.32, rifle: 0.45 };
const HOLD_OUT = { pistol: 0.3, rifle: 0.15 };
/** How far toward the right shoulder (as a share of the shoulders' half width). */
const HOLD_SIDE = { pistol: 0.9, rifle: 1.05 };
/** Furthest an arm swings from its rest (straight out to the side), in radians; see holdPose. */
const ARM_SWING = math.rad(85);
/** How far (radians) the head turns to look at something, neck and head together. */
const LOOK_MAX = 1.1;
/** How long a flinch from a hard hit lasts. */
const FLINCH_SECONDS = 0.55;

const BONES = [
  'Hips',
  'Spine02',
  'Spine01',
  'Spine',
  'neck',
  'Head',
  'LeftShoulder',
  'LeftArm',
  'LeftForeArm',
  'LeftHand',
  'RightShoulder',
  'RightArm',
  'RightForeArm',
  'RightHand',
  'LeftUpLeg',
  'LeftLeg',
  'LeftFoot',
  'RightUpLeg',
  'RightLeg',
  'RightFoot',
] as const;
type BoneName = (typeof BONES)[number];

const Y = new Vector3(0, 1, 0);
const I = new CFrame();
const TAU = 2 * math.pi;

function rx(a: number): CFrame {
  return CFrame.Angles(a, 0, 0);
}
function ry(a: number): CFrame {
  return CFrame.Angles(0, a, 0);
}
function rz(a: number): CFrame {
  return CFrame.Angles(0, 0, a);
}

export function yawOf(v: Vector3): number {
  return math.atan2(-v.X, -v.Z);
}

/** Shortest signed difference between two angles. */
export function angleDiff(a: number, b: number): number {
  let d = (a - b) % TAU;
  if (d > math.pi) d -= TAU;
  if (d < -math.pi) d += TAU;
  return d;
}

/** Frame-rate independent approach of `current` toward `target`. */
function approach(current: number, target: number, rate: number, dt: number): number {
  return current + (target - current) * (1 - math.exp(-rate * dt));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smooth(t: number): number {
  const c = math.clamp(t, 0, 1);
  return c * c * (3 - 2 * c);
}

/** The shortest turn taking unit direction `a` onto unit direction `b`. */
function arc(a: Vector3, b: Vector3): CFrame {
  const d = math.clamp(a.Dot(b), -1, 1);
  const axis = a.Cross(b);
  if (axis.Magnitude < 1e-5) return d > 0 ? new CFrame() : CFrame.fromAxisAngle(across(new Vector3(0, 1, 0), a, new Vector3(1, 0, 0)), math.pi);
  return CFrame.fromAxisAngle(axis.Unit, math.acos(d));
}

/** The part of `v` at right angles to unit `u`, as a unit vector (or `fallback`). */
function across(v: Vector3, u: Vector3, fallback: Vector3): Vector3 {
  const p = v.sub(u.mul(v.Dot(u)));
  return p.Magnitude > 1e-4 ? p.Unit : fallback;
}

/** A damped spring, for reactions that overshoot and settle (hits, recoil). */
class Spring {
  x = 0;
  v = 0;
  constructor(
    private readonly k: number,
    private readonly c: number,
  ) {}
  kick(impulse: number): void {
    this.v += impulse;
  }
  step(dt: number): number {
    // Sub-step so long frames stay stable.
    const n = math.max(1, math.ceil(dt / (1 / 120)));
    const h = dt / n;
    for (let i = 0; i < n; i++) {
      this.v += (-this.k * this.x - this.c * this.v) * h;
      this.x += this.v * h;
    }
    return this.x;
  }
}

export class AnimalRig {
  private readonly style: Style;
  private readonly bones = new Map<BoneName, Bone>();
  private readonly rest = new Map<BoneName, CFrame>();
  private readonly restPos = new Map<BoneName, Vector3>();
  private legLength = 2;
  private readonly pose = new Map<BoneName, CFrame>();
  private readonly parent = new Map<BoneName, BoneName>();
  /** Which way is the animal's right in mesh space (+1 when the right arm is on +X). */
  private right = 1;

  /** The held weapon's CFrame in mesh space after each step, when there is one. */
  weapon?: CFrame;
  private held?: HeldWeapon;
  private wHold = 0;
  /** The weapon relative to the right hand, so it stays in the hand when the arms let go. */
  private inHand?: CFrame;
  /** One arm's full reach (shoulder to hand), in studs. Weapons are sized from it. */
  armReach = 1;
  /** How far in front of the shoulders the chest and belly come (mesh Z, negative). */
  private front = -1;
  /**
   * First-person arms (client/viewmodel.ts): the weapon is raised higher and points straight
   * ahead so it lines up with the crosshair.
   */
  viewmodel = false;
  /** How much bigger the held weapon is drawn than its normal size (first person draws it larger). */
  propScale = 1;
  /** How far the shoulders roll forward to bring the hands round the front. */
  private holdRoll = 0.45;

  /** The body's CFrame relative to the root, to apply to the weld or part. */
  body: CFrame;

  private yaw: number;
  private roll = 0;
  private pitch = 0;
  private drop = 0;
  private slopePitch = 0;
  private slopeRoll = 0;
  private twist = 0;
  private aimPitch = 0;
  private phase = 0;
  /** Where the walk cycle is, 0 to 2π: a foot comes down at 0 and at π. */
  stride(): number {
    return this.phase;
  }
  private gait = 0;
  private lastVel = Vector3.zero;
  private wasAir = false;
  private wasSlide = false;
  private lastFall = 0;
  private time = math.random() * 100;
  private breath = 0;
  private puff = 0;
  private crouch = 0;

  // Blends between whole-body states, each 0..1.
  private wJet = 0;
  private wAir = 0;
  private wSlide = 0;
  private wDead = 0;

  /** Landing squash: tuned per animal (a light chicken, a bouncy pig, a heavy cow). */
  private readonly dip: Spring;
  private readonly hitPitch = new Spring(160, 11);
  private readonly hitRoll = new Spring(160, 11);
  private readonly recoil = new Spring(400, 22);
  private readonly jiggle: Jiggle;
  /**
   * Soft parts (ears, comb, bell) swing on springs. The caller turns this off for animals too far
   * away to see them, which saves the work and lets them settle back to rest.
   */
  soft = true;
  private softOn = true;

  /** This animal's leg proportions for the emotes (lift units), measured from the skeleton. */
  private legShape: LegShape = DEFAULT_LEGS;
  /** Between the hip joints, relative to the mesh's middle (rest axes, before the mesh's turn). */
  private hipPivot = Vector3.zero;
  /** Thigh and shin lengths, for folding the legs so the feet stay put when the hips drop. */
  private thighLen = 1;
  private shinLen = 1;
  /** Velocity eased over a few frames: leaning from raw frame-to-frame changes jittered. */
  private smoothVel?: Vector3;
  /** How long the feet have been off the ground (a bump or a step isn't a jump). */
  private airT = 0;
  /** Walking backwards (kept until clearly walking forwards again, so it doesn't flip-flop). */
  private back = false;
  /** Standing and turning to face the aim, until it's done. */
  private realign = false;
  /** Head turn on top of the aim: held still against body turns, or leading into them. */
  private stab = 0;
  private snapping = false;
  /** Small head glances while standing. */
  private glance = 0;
  private glanceTo = 0;
  private glanceT = 1;
  /** Flinching from a hard hit: the head turns away from the side it came from. */
  private flinchT = 0;
  private flinchSide = 1;
  /** Set when the head snaps round a long way (the eyes blink with it); see takeSnap. */
  private snapped = false;
  /** Fades: idles and tumbling ease in and out instead of switching. */
  private wIdle = 0;
  private wTumble = 0;

  private idle?: Idle;
  private idleT = 0;
  private idleLen = 0;
  private idleSide = 1;
  private nextIdle = 2 + math.random() * 3;
  /** Hand work playing, and the last frame of it, eased out when it's cut short. */
  private work?: HandWork;
  private workFrame?: HandFrame;
  private wWork = 0;
  /** Seconds standing still with the weapon until the next inspect. */
  private nextInspect = 10 + math.random() * 8;
  /**
   * First person poses its copy standing still whatever the body does; the view says whether
   * the player is really standing (so inspects wait for that).
   */
  standing?: boolean;
  /** Where ammunition shows in the support hand (mesh space) during a reload, and nothing otherwise. */
  ammo?: CFrame;
  private launchT = 0;
  private tumbleT = 0;
  private tumbleAxis = 1;
  private deathT = 0;
  private deathStyle = 0;

  constructor(
    readonly animal: AnimalId,
    private readonly mesh: BasePart,
    /** The mesh's resting CFrame relative to the root (feet on the ground, facing forward). */
    private readonly restBody: CFrame,
    startYaw: number,
  ) {
    this.style = STYLE[animal];
    this.dip = new Spring(this.style.landK, this.style.landC);
    this.body = restBody;
    this.yaw = startYaw;
    const rest = new Map<Instance, CFrame>();
    const walk = (parent: Instance, at: CFrame) => {
      for (const c of parent.GetChildren()) {
        if (!c.IsA('Bone')) continue;
        const cf = at.mul(c.CFrame);
        rest.set(c, cf);
        walk(c, cf);
      }
    };
    walk(mesh, I);
    this.jiggle = new Jiggle(mesh, animal);
    for (const [bone, cf] of rest) {
      const b = bone as Bone;
      for (const name of BONES) {
        if (b.Name === name && !this.bones.has(name)) {
          this.bones.set(name, b);
          this.rest.set(name, cf.Rotation);
          this.restPos.set(name, cf.Position);
        }
      }
    }
    for (const [name, bone] of this.bones) {
      const up = bone.Parent;
      if (!up) continue;
      for (const other of BONES) if (up.Name === other && this.bones.get(other) === up) this.parent.set(name, other);
    }
    const ra = this.restPos.get('RightArm');
    if (ra && ra.X < 0) this.right = -1;
    // The chest's front, roughly a third of the depth forward (the jetpack fills the back).
    this.front = -0.32 * mesh.Size.Z;
    const rs = this.restPos.get('RightShoulder');
    const rf = this.restPos.get('RightForeArm');
    const rh = this.restPos.get('RightHand');
    if (ra && rs && rf && rh) {
      this.armReach = ra.sub(rf).Magnitude + rf.sub(rh).Magnitude;
      // Roll the shoulders forward just enough for a hand to reach the middle of the chest front.
      const want = new Vector3(0, ra.Y - 0.4 * this.armReach, this.front - 0.1 * this.armReach);
      this.holdRoll = 1.2;
      for (let roll = 0.2; roll <= 1.2; roll += 0.1) {
        const joint = rs.add(ry(this.right * roll).mul(ra.sub(rs)));
        if (want.sub(joint).Magnitude <= 0.95 * this.armReach) {
          this.holdRoll = roll;
          break;
        }
      }
    }
    const hip = this.restPos.get('LeftUpLeg');
    const knee = this.restPos.get('LeftLeg');
    const ankle = this.restPos.get('LeftFoot');
    if (hip && knee && ankle) {
      this.thighLen = hip.sub(knee).Magnitude;
      this.shinLen = knee.sub(ankle).Magnitude;
      this.legLength = this.thighLen + this.shinLen;
      // The emotes plant feet and knees from these, in their units (0.4 x the mesh's height),
      // seen from the side (forward is -Z).
      const unit = 0.4 * mesh.Size.Y;
      const th = knee.sub(hip);
      const sh = ankle.sub(knee);
      const otherHip = this.restPos.get('RightUpLeg') ?? hip.mul(new Vector3(-1, 1, 1));
      this.legShape = {
        thigh: math.sqrt(th.Y * th.Y + th.Z * th.Z) / unit,
        thighRest: math.atan2(-th.Z, -th.Y),
        shin: math.sqrt(sh.Y * sh.Y + sh.Z * sh.Z) / unit,
        shinRest: math.atan2(-sh.Z, -sh.Y),
        sole: math.max(0, ankle.Y + mesh.Size.Y / 2) / unit,
        hipOut: math.abs(hip.X - otherHip.X) / 2 / unit,
      };
      this.hipPivot = restBody.Rotation.mul(hip.add(otherHip).div(2));
    }
  }

  /** True once after the head snaps round a long way (an animal blinks when it does). */
  takeSnap(): boolean {
    const s = this.snapped;
    this.snapped = false;
    return s;
  }

  /**
   * Bend both legs so the hips sit `drop` studs lower with the feet still flat where they were:
   * the thigh tips forward, the shin back under it and the foot levels out again. Used for
   * crouching and landing, so the body sinks without pushing the feet into the ground.
   */
  private fold(drop: number, add: (name: BoneName, cf: CFrame) => void): void {
    if (drop < 0.005) return;
    const a = this.thighLen;
    const b = this.shinLen;
    // Small-angle fit of a(1 - cos t) + b(1 - cos f) = drop with the foot under the hip (a sin t = b sin f).
    const t = math.min(math.sqrt((2 * drop) / (a + (a * a) / b)), 1.0);
    const f = math.asin(math.min(0.98, (a * math.sin(t)) / b));
    for (const pre of ['Left', 'Right']) {
      add(`${pre}UpLeg` as BoneName, rx(t));
      add(`${pre}Leg` as BoneName, rx(-(t + f)));
      add(`${pre}Foot` as BoneName, rx(f));
    }
  }

  private footOffset = [0, 0];
  private hipDrop = 0;
  private brace = 0;
  private swapT = 0;
  private cheerT = 0;
  /** An emote playing (its id and time in), or a victory pose held. */
  private emoteId?: string;
  private emoteT = 0;
  private poseId?: string;
  private poseT = 0;
  private wMove = 0;
  private hurt = 0;
  private spawnT = 0;

  // ---- events from gameplay -------------------------------------------------------------

  /** A shot: recoil scaled by the weapon's kick (about 0.5 light to 2 heavy). */
  fire(kick = 1): void {
    this.recoil.kick(6 * kick);
    this.stopWork('inspect');
  }

  /** Took damage. `from` is the world direction the hit came from, if known. */
  hit(from: Vector3 | undefined, big: boolean): void {
    const size = big ? 9 : 4.5;
    if (big) {
      this.flinchT = FLINCH_SECONDS;
      this.flinchSide = math.random() < 0.5 ? -1 : 1;
    }
    if (from && from.Magnitude > 1e-3) {
      const rel = ry(this.yaw).VectorToObjectSpace(from.Unit);
      if (big && math.abs(rel.X) > 0.15) this.flinchSide = rel.X > 0 ? 1 : -1;
      // A hit from the front (-Z) knocks the body back (positive pitch).
      this.hitPitch.kick(-rel.Z * size);
      this.hitRoll.kick(rel.X * size);
    } else {
      this.hitPitch.kick(size);
    }
  }

  /** Something just caught the eye (see RigInput.lookAt): look round at it now. */
  notice(): void {
    this.glanceT = 0;
  }

  /** Just spawned: drop in from above and squash on landing. */
  spawnIn(): void {
    this.spawnT = 0.35;
  }

  /** Changed weapon: a quick holster-and-draw with the arms. */
  swap(): void {
    this.swapT = 0.45;
    this.stopWork();
  }

  /** Ease out of the hand work under way (only if it's of `kind`, when given). */
  private stopWork(kind?: HandWork['kind']): void {
    if (this.work && (kind === undefined || this.work.kind === kind)) this.work = undefined;
  }

  /** Start a move from shared/handwork on the weapon in hand. */
  private startWork(kind: HandWork['kind'], keys: HandWork['track'] | undefined, seconds: number, flourish?: HandTrack): void {
    if (!keys) return;
    this.work = { kind, track: keys, flourish, t: 0, len: math.max(seconds, 0.3) };
    this.wWork = 1;
  }

  /** The held weapon's support hand as fractions of its length (handwork's 'S'). */
  private supportFrac(): [number, number, number] {
    const h = this.held;
    if (!h || h.length <= 0) return [0, 0, 0];
    const s = h.support.div(h.length);
    return [s.X, s.Y, s.Z];
  }

  /** The weapon now in hand (undefined for none): the arms reach for it from now on. */
  setWeapon(held: HeldWeapon | undefined): void {
    this.held = held;
    this.inHand = undefined;
    if (!held) this.weapon = undefined;
  }

  /** Celebrating a knockout (seen in the victim's kill cam): arms up, pumping, chest out. */
  /** Play an emote from shared/emotes (stops any held pose). */
  emote(id: string): void {
    if (!EMOTES[id]) return;
    this.emoteId = id;
    this.emoteT = 0;
  }

  /** Hold a victory pose until cleared (undefined). */
  victoryPose(id: string | undefined): void {
    this.poseId = id !== undefined && POSES[id] ? id : undefined;
    this.poseT = 0;
  }

  /** The emote or pose frame for now, eased in and out, if one is on. */
  private moveFrame(dt: number, moving: boolean): MoveFrame | undefined {
    if (this.emoteId !== undefined) {
      const e = EMOTES[this.emoteId];
      this.emoteT += dt;
      // Moving or getting hurt cuts an emote short.
      if (this.emoteT >= e.seconds || moving) this.emoteId = undefined;
    }
    if (this.poseId !== undefined) this.poseT += dt;
    const on = this.emoteId !== undefined || this.poseId !== undefined;
    this.wMove = approach(this.wMove, on ? 1 : 0, on ? 7 : 5, dt);
    if (this.wMove < 0.001) return undefined;
    const s = STYLE[this.animal];
    if (this.emoteId !== undefined) {
      const e = EMOTES[this.emoteId];
      const fadeOut = math.clamp((e.seconds - this.emoteT) * 3, 0, 1);
      return (this.lastMove = e.fn(this.emoteT, this.wMove * fadeOut, s.armDown, this.legShape));
    }
    if (this.poseId !== undefined) return (this.lastMove = POSES[this.poseId](this.poseT, this.wMove, s.armDown, this.legShape));
    // Fading out after an emote was cut short: the last frame, eased back to nothing. The blend
    // falls fastest at its start, so it's reshaped to leave the frozen frame gently.
    const last = this.lastMove;
    if (!last) return undefined;
    const k = smooth(this.wMove);
    return {
      bones: last.bones.map(([n, c]) => [n, I.Lerp(c, k)] as [string, CFrame]),
      lift: last.lift * k,
      yaw: last.yaw * k,
      pitch: last.pitch * k,
      roll: last.roll * k,
    };
  }
  private lastMove?: MoveFrame;

  cheer(): void {
    this.cheerT = CHEER_SECONDS;
  }

  /** Reload the weapon in hand over `seconds`: its own move from shared/handwork. */
  reload(seconds: number): void {
    const art = this.held?.art;
    if (!art) return;
    const support = this.supportFrac();
    const flourish = seconds >= FLOURISH_MIN_SECONDS ? buildTrack(FLOURISH[this.animal], support) : undefined;
    this.startWork('reload', buildTrack(RELOADS[art], support), seconds, flourish);
  }

  /** Look the weapon over now (the test room; in play it comes by itself while standing). */
  inspect(): void {
    if (!this.held) return;
    const ins = INSPECT[this.animal];
    this.startWork('inspect', buildTrack(ins.keys, this.supportFrac()), ins.seconds);
  }

  /** True while a reload is being played. */
  reloading(): boolean {
    return this.work?.kind === 'reload';
  }

  /**
   * This frame of hand work, eased in and out: undefined when there is none. Called once a frame
   * from step().
   */
  private stepWork(dt: number): HandFrame | undefined {
    const w = this.work;
    if (w) {
      w.t += dt;
      if (w.t >= w.len) {
        this.work = undefined;
        this.workFrame = undefined;
        this.wWork = 0;
        return undefined;
      }
      const p = w.t / w.len;
      const cut = 1 - FLOURISH_SHARE;
      this.workFrame = w.flourish
        ? p < cut
          ? sampleTrack(w.track, p / cut)
          : sampleTrack(w.flourish, (p - cut) / FLOURISH_SHARE)
        : sampleTrack(w.track, p);
      this.wWork = 1;
    } else {
      this.wWork = approach(this.wWork, 0, 9, dt);
      if (this.wWork < 0.01) this.workFrame = undefined;
    }
    const f = this.workFrame;
    if (!f) return undefined;
    const k = smooth(this.wWork);
    const feel = HAND_FEEL[this.animal];
    const size = feel.size * k;
    // The chicken's hands never quite keep still while it works.
    const shake = feel.jitter * k * math.sin(this.time * 37) * math.sin(this.time * 23 + 1);
    const [sx, sy, sz] = this.supportFrac();
    return {
      gun: [f.gun[0] * size, f.gun[1] * size, f.gun[2] * size, f.gun[3] * size + shake, f.gun[4] * size, f.gun[5] * size + shake],
      on: 1 - (1 - f.on) * k,
      hand: [lerp(sx, f.hand[0], k), lerp(sy, f.hand[1], k), lerp(sz, f.hand[2], k)],
      body: f.body,
      ammo: f.ammo && k > 0.5,
      look: f.look * k,
    };
  }
  private frameWork?: HandFrame;

  /** Knocked back by an explosion: tumble until we land. */
  knock(): void {
    if (this.tumbleT > 0) return;
    this.tumbleT = 0.75;
    this.tumbleAxis = math.random() < 0.5 ? -1 : 1;
  }

  // ---- per frame --------------------------------------------------------------------------

  step(input: RigInput): void {
    const dt = math.min(input.dt, 0.1);
    const s = this.style;
    this.time += dt;
    const v = input.velocity;
    const flat = new Vector3(v.X, 0, v.Z);
    const speed = flat.Magnitude;
    let move = input.move;
    // Off the ground counts as in the air only after a moment, or when clearly jumping or
    // falling: running over bumps and down steps used to flick the legs into the air pose.
    this.airT = input.grounded ? 0 : this.airT + dt;
    if (move === Move.Walk && !input.grounded && (this.airT > 0.12 || math.abs(v.Y) > 10)) move = Move.Air;

    // Body-level state blends.
    this.wJet = approach(this.wJet, move === Move.Jet ? 1 : 0, 9, dt);
    this.wAir = approach(this.wAir, move === Move.Air ? 1 : 0, 7, dt);
    this.wSlide = approach(this.wSlide, move === Move.Slide ? 1 : 0, 12, dt);
    const wWalk = math.max(0, 1 - this.wJet - this.wAir - this.wSlide);

    if (input.dead && this.deathT === 0) {
      this.deathT = 0.0001;
      this.deathStyle = math.random() < 0.5 ? -1 : 1;
    }
    if (input.dead) this.deathT += dt;
    else this.deathT = 0; // so a second knockout falls over again instead of popping down
    this.wDead = input.dead ? smooth(this.deathT / 0.55) : approach(this.wDead, 0, 6, dt);

    // Crest launch: a slide that leaves the ground going up.
    if (this.wasSlide && move === Move.Air && v.Y > 8) this.launchT = 0.6;
    this.wasSlide = move === Move.Slide;
    this.launchT = math.max(0, this.launchT - dt);

    // Knockback: a sudden big change in velocity while not thrusting.
    const rawAccel = v.sub(this.lastVel).div(math.max(dt, 1e-3));
    if (!input.grounded && move !== Move.Jet && rawAccel.Magnitude > 900) this.knock();
    if (this.tumbleT > 0) this.tumbleT = input.grounded ? math.max(0, this.tumbleT - dt * 4) : this.tumbleT - dt;
    if (this.tumbleT < 0) this.tumbleT = 0;
    this.wTumble = approach(this.wTumble, this.tumbleT > 0 ? math.min(1, this.tumbleT * 4) : 0, 16, dt);
    // Leaning and bracing read acceleration from an eased velocity: other players' velocities
    // arrive in steps, and raw frame-to-frame changes made their bodies twitch.
    const prevVel = this.smoothVel ?? v;
    this.smoothVel = prevVel.Lerp(v, 1 - math.exp(-15 * dt));
    const accel = this.smoothVel.sub(prevVel).div(math.max(dt, 1e-3));

    // ---- facing -----------------------------------------------------------------------
    const aim = input.aimYaw;
    let target = aim;
    let backwards = false;
    if (input.dead) {
      target = this.yaw;
    } else if (move === Move.Slide && speed > 4) {
      target = yawOf(flat);
    } else if (move === Move.Walk && speed > 3) {
      const moveYaw = yawOf(flat);
      const rel = angleDiff(moveYaw, aim);
      // Two thresholds, so moving at about 110 degrees off the aim doesn't flip the body round
      // and back every frame.
      this.back = math.abs(rel) > math.rad(this.back ? 95 : 115);
      if (this.back) {
        backwards = true;
        target = angleDiff(moveYaw + math.pi, 0);
      } else {
        target = aim + math.clamp(rel, -math.rad(70), math.rad(70));
      }
    } else if (move === Move.Walk) {
      // Standing: once the aim is well off to the side, turn all the way round to it (with a
      // shuffle of the feet, below) rather than creeping along at the edge in little jumps.
      const off = math.abs(angleDiff(aim, this.yaw));
      if (off > math.rad(50)) this.realign = true;
      else if (off < math.rad(4)) this.realign = false;
      target = this.realign ? aim : this.yaw;
    }
    if (move !== Move.Walk || speed > 3) this.realign = false;
    if (move !== Move.Walk || speed <= 3) this.back = false;
    const before = this.yaw;
    this.hurt = approach(this.hurt, !input.dead && (input.health ?? 1) < 0.25 ? 1 : 0, 3, dt);
    this.yaw = this.yaw + angleDiff(target, this.yaw) * (1 - math.exp(-s.turn * (1 - this.hurt * 0.35) * dt));
    const dYaw = angleDiff(this.yaw, before);
    this.yaw = angleDiff(this.yaw, 0); // kept within a turn
    const yawRate = dYaw / math.max(dt, 1e-3);
    if (input.dead) {
      this.stab = approach(this.stab, 0, 6, dt);
    } else if (s.stab > 0) {
      // The chicken's head stays put in the world as the body turns under it, then snaps round
      // to catch up once it's a little way behind.
      this.stab = math.clamp(this.stab - dYaw * s.stab, -0.7, 0.7);
      if (math.abs(this.stab) > 0.2) {
        if (!this.snapping && math.abs(this.stab) > 0.35) this.snapped = true;
        this.snapping = true;
      } else if (math.abs(this.stab) < 0.03) this.snapping = false;
      this.stab = approach(this.stab, 0, this.snapping ? 26 : 2.5, dt);
    } else {
      // Pig and cow look into a turn a moment before the body comes round.
      this.stab = approach(this.stab, math.clamp(yawRate * s.lead, -0.35, 0.35), 5, dt);
    }
    const twistTarget = input.dead ? 0 : math.clamp(angleDiff(aim, this.yaw), -math.rad(80), math.rad(80));
    this.twist = approach(this.twist, move === Move.Slide ? twistTarget * 0.5 : twistTarget, 18, dt);
    this.aimPitch = approach(this.aimPitch, input.dead ? 0 : input.aimPitch, 14, dt);

    // Movement direction in body space, for directional stepping.
    const facing = ry(this.yaw);
    const dir = speed > 0.5 ? facing.VectorToObjectSpace(flat.Unit) : new Vector3(0, 0, -1);

    // ---- body lean ----------------------------------------------------------------------
    const flatAccel = new Vector3(accel.X, 0, accel.Z);
    this.lastVel = v;
    const forwardAccel = -facing.VectorToObjectSpace(flatAccel).Z;
    let rollTarget = math.clamp(-yawRate * speed * 0.004 * s.lean, -0.45, 0.45);
    let pitchTarget = math.clamp(-forwardAccel * 0.0025 * s.lean, -0.3, 0.3);
    let dropTarget = 0;
    if (move === Move.Walk && speed > 3 && !backwards) pitchTarget -= math.min(speed / 60, 0.2);
    if (move === Move.Jet) {
      pitchTarget = -math.clamp(speed / 70, 0.1, 0.55);
      rollTarget *= 1.5;
    } else if (move === Move.Air) {
      pitchTarget = math.clamp(-v.Y / 300, -0.25, 0.25);
    } else if (move === Move.Slide) {
      pitchTarget = -math.rad(s.slidePitch) * math.clamp(0.6 + speed / 120, 0.6, 1);
      dropTarget = s.slideDrop;
      rollTarget = math.clamp(rollTarget * 2, -0.6, 0.6);
    }
    this.roll = approach(this.roll, rollTarget, 8, dt);
    this.pitch = approach(this.pitch, pitchTarget, move === Move.Slide ? 10 : 6, dt);
    this.drop = approach(this.drop, dropTarget, 10, dt);

    // Lie along the slope a little when on the ground, so feet sit on hillsides.
    let sp = 0;
    let sr = 0;
    if (input.grounded && input.normal && move !== Move.Air) {
      const n = facing.VectorToObjectSpace(input.normal);
      // Walking leaves slopes to foot placement; a slide lies along the slope.
      const k = move === Move.Slide ? 0.9 : 0.1;
      sp = math.atan2(n.Z, n.Y) * -k;
      sr = math.atan2(-n.X, n.Y) * k;
    }
    this.slopePitch = approach(this.slopePitch, sp, 8, dt);
    this.slopeRoll = approach(this.slopeRoll, sr, 8, dt);

    // Landing squash, scaled by how hard we hit.
    const air = !input.grounded;
    if (this.wasAir && !air && this.lastFall > 25) this.dip.kick(-math.min(this.lastFall / 25, 6));
    this.lastFall = math.max(0, -v.Y);
    this.wasAir = air;
    let spawnLift = 0;
    if (this.spawnT > 0) {
      this.spawnT -= dt;
      const k = math.max(this.spawnT, 0) / 0.35;
      spawnLift = 5 * k * k; // falls faster as it lands
      if (this.spawnT <= 0) this.dip.kick(-5);
    }
    const dip = this.dip.step(dt);
    // The squash folds the legs (below) by as much as it drops the body, so the feet stay
    // planted; the overshoot lifts it again, a little hop on the pig.
    const landDrop = math.max(0, -dip) * s.land * this.legLength * 0.5;
    const landHop = math.max(0, dip) * s.land * this.legLength * 0.5;

    // ---- gait ---------------------------------------------------------------------------
    const moving = move === Move.Walk && speed > 0.8;
    // Turning on the spot shuffles the feet a step or two instead of spinning on them.
    const shuffle =
      move === Move.Walk && !moving && input.grounded && !input.dead ? math.clamp((math.abs(yawRate) - 1.5) / 4, 0, 1) : 0;
    this.gait = approach(this.gait, moving ? math.clamp(speed / s.runSpeed, 0.35, 1.15) : shuffle * 0.3, 8, dt);
    if (moving) {
      // Each step covers what the legs' swing can really reach (feet planted, not skating),
      // allowing each animal a little slip; short steps at a walk come quicker.
      const reach = 4 * this.legLength * math.sin(s.thigh * math.max(this.gait, 0.2));
      // Never faster than the animal's cadence (two steps a cycle), however short the legs.
      const strideNow = math.max(math.min(s.stride, reach * s.slip), (2 * speed) / s.cadence, 0.5);
      this.phase = (this.phase + (speed / strideNow) * TAU * dt) % TAU;
    } else if (shuffle > 0) {
      this.phase = (this.phase + TAU * 2.5 * shuffle * dt) % TAU;
    } else {
      // Stopping: finish the step under way (forwards) rather than running the legs back.
      const settle = math.ceil(this.phase / math.pi - 1e-3) * math.pi;
      this.phase = approach(this.phase, settle, 6, dt) % TAU;
    }
    const g = this.gait * wWalk;
    // Slow movement crouches a little (a sneak).
    this.crouch = approach(this.crouch, moving && speed < s.runSpeed * 0.45 ? 1 : 0, 5, dt);
    const crouchDrop = this.crouch * 0.25 * wWalk;
    // The hips ride as low as the standing leg's swing needs, so that foot stays on the ground
    // through the stride (a straight leg at an angle reaches less far down), plus each animal's
    // own bounce on top.
    const plant = this.legLength * (1 - math.cos(s.thigh * g * math.abs(math.sin(this.phase))));
    // The bounce is a smooth wave (cos squared, not a folded cosine): no sharp kink at the
    // bottom of each step, which read as a jolt every footfall.
    const bobY = -plant + s.bob * g * (math.cos(this.phase) ** 2 - 0.5) - crouchDrop;

    // ---- foot placement --------------------------------------------------------------------
    // Probe the ground under each foot. The hips drop to the lower foot and the other leg bends
    // to reach its higher ground, so feet sit on slopes and steps instead of hovering.
    const planting = input.grounded && move === Move.Walk && !input.dead && this.tumbleT === 0;
    for (const i of [0, 1]) {
      const side = i === 0 ? 'Left' : 'Right';
      let target = 0;
      const foot = this.bones.get(`${side}Foot` as BoneName);
      if (planting && foot && input.groundAt && input.groundY !== undefined) {
        const y = input.groundAt(foot.WorldPosition);
        if (y !== undefined) target = math.clamp(y - input.groundY, -this.legLength * 0.5, this.legLength * 0.6);
      }
      this.footOffset[i] = approach(this.footOffset[i], target, 14, dt);
    }
    this.hipDrop = math.min(0, this.footOffset[0], this.footOffset[1]);

    // Braking hard leans back and plants the feet; setting off leans in (from the pitch above).
    const braking = move === Move.Walk && input.grounded && speed > 2 ? math.clamp(-forwardAccel / 150, 0, 1) : 0;
    this.brace = approach(this.brace, braking, 10, dt);
    // Braced legs reach out in front, and a leg at an angle reaches less far down: drop the hips
    // to match so the feet stay on the ground instead of lifting off it.
    const braceDrop = this.legLength * (1 - math.cos(0.6 * this.brace));

    for (const name of BONES) {
      this.pose.set(name, I);
    }
    const add = (name: BoneName, cf: CFrame) => this.pose.set(name, this.pose.get(name)!.mul(cf));
    /** Turn a bone after everything else on it: about the mesh's axes where the bone now points. */
    const pre_ = (name: BoneName, cf: CFrame) => this.pose.set(name, cf.mul(this.pose.get(name)!));

    // Idle variations, picked at random while standing still. They fade in and out, so moving
    // off in the middle of one eases out of it instead of snapping. They also make way for emotes
    // and poses, which would otherwise have an idle stacked on top (feet sinking or lifting).
    const still = move === Move.Walk && speed < 1 && input.grounded && !input.dead && shuffle === 0 && this.wMove < 0.05;
    if (still && !this.idle) {
      this.nextIdle -= dt;
      if (this.nextIdle <= 0) {
        this.idle = s.idles[math.random(0, s.idles.size() - 1)];
        this.idleLen = this.idle === 'look' ? 2.4 : this.idle === 'shake' ? 0.9 : this.idle === 'rest' ? 3.5 : 1.8;
        this.idleT = 0;
        this.idleSide = math.random() < 0.5 ? -1 : 1;
        this.wIdle = 1; // each idle eases itself in and out; this weight only cuts one short
      }
    }
    let tipPitch = 0;
    let tipRoll = 0;
    if (this.idle) {
      this.idleT += dt;
      if (!still) this.wIdle = approach(this.wIdle, 0, 14, dt);
      if (this.idleT >= this.idleLen || this.wIdle < 0.02) {
        this.idle = undefined;
        this.wIdle = 0;
        this.nextIdle = 3 + math.random() * 4;
      } else {
        [tipPitch, tipRoll] = this.idlePose(this.idle, this.idleT / this.idleLen, this.wIdle, add);
      }
    }

    // Small head glances now and then, quick and jerky on the chicken, slow on the cow. Mostly
    // while standing; a little while walking; none while busy.
    const calm = input.dead || this.viewmodel ? 0 : wWalk * (moving ? 0.3 : 1) * (1 - this.wIdle);
    this.glanceT -= dt;
    if (this.glanceT <= 0) {
      // Badly hurt animals look round more often, nervously.
      this.glanceT = s.glanceEvery * (0.5 + math.random()) * (1 - this.hurt * 0.5);
      let to = math.random() < 0.35 ? 0 : (math.random() * 2 - 1) * s.glance;
      // Something to look at: mostly look at it (yaw relative to the body, positive = left),
      // with the odd glance away so the stare doesn't lock on.
      if (input.lookAt && math.random() < 0.8) {
        const rel = ry(this.yaw).VectorToObjectSpace(input.lookAt);
        if (rel.Magnitude > 1) to = math.clamp(math.atan2(-rel.X, -rel.Z), -LOOK_MAX, LOOK_MAX);
      }
      if (math.abs(to - this.glanceTo) > 0.45) this.snapped = true;
      this.glanceTo = to;
    }
    this.glance = approach(this.glance, this.glanceTo * calm, s.glanceRate, dt);

    // Standing weight shift from foot to foot, and the chicken's strut: the body (not the head,
    // which mustn't nod) tips forward a touch on each step. Both tip about the feet.
    const standing = wWalk * (1 - math.min(1, this.gait * 3)) * (input.dead ? 0 : 1);
    tipRoll += math.sin(this.time * s.shiftRate) * s.shift * standing;
    tipPitch -= s.headBob * 0.12 * g * (0.5 - 0.5 * math.cos(this.phase * 2));
    if (this.viewmodel) {
      // First person sways the arms with the body's turn: keep these off it.
      tipPitch = 0;
      tipRoll = 0;
    }

    // ---- whole body on the root ---------------------------------------------------------
    let deathPitch = 0;
    let deathRoll = 0;
    let deathDrop = 0;
    if (this.wDead > 0) {
      if (this.animal === 'Chicken') {
        deathPitch = 1.45 * this.wDead; // onto its back, feet up
        deathDrop = 1.5 * this.wDead;
      } else {
        deathRoll = 1.5 * this.deathStyle * this.wDead; // topples onto a side
        deathDrop = (this.animal === 'Cow' ? 1.8 : 1.6) * this.wDead;
      }
    }
    const tumble = this.tumbleT > 0 ? smooth(1 - this.tumbleT / 0.75) * TAU * this.tumbleAxis : 0;
    const hp = this.hitPitch.step(dt);
    const hr = this.hitRoll.step(dt);
    const rootYaw = input.rootYaw;
    const mv = this.moveFrame(dt, input.dead || speed > 3 || move !== Move.Walk);
    // Emotes and poses lean by tipping the whole body (pitch, roll, yaw below) and only turn
    // the head, which the end of this step enforces; the trunk and shoulders are never theirs to
    // bend (the faces are skinned to them), so any such bone in a frame is ignored.
    const limbs: [string, CFrame][] = [];
    if (mv)
      for (const [name, cf] of mv.bones) {
        if (name === 'Hips' || name.sub(1, 5) === 'Spine' || name.find('Shoulder')[0] !== undefined) continue;
        limbs.push([name, cf]);
      }
    const pos = this.restBody.Position.add(
      new Vector3(
        0,
        -this.drop - landDrop + landHop - braceDrop + bobY - deathDrop + this.hipDrop + spawnLift + (mv ? mv.lift * this.mesh.Size.Y * 0.4 : 0),
        0,
      ),
    );
    // Tips about the feet rather than the middle of the body, so they don't lift the feet.
    const feet = this.mesh.Size.Y / 2;
    const tip =
      tipPitch !== 0 || tipRoll !== 0
        ? new CFrame(0, -feet, 0).mul(rx(tipPitch)).mul(rz(tipRoll)).mul(new CFrame(0, feet, 0))
        : I;
    this.body = new CFrame(pos)
      .mul(ry(angleDiff(this.yaw, rootYaw)))
      .mul(rx(this.slopePitch))
      .mul(rz(this.slopeRoll))
      .mul(rx(this.pitch + hp * 0.04 + deathPitch + tumble + this.brace * 0.25))
      .mul(rz(this.roll + hr * 0.04 + deathRoll))
      .mul(tip)
      // Emote and pose leans tip about the hips, so the thighs (emotes.ts legs) can undo them and
      // keep the feet where they stood.
      .mul(mv ? new CFrame(this.hipPivot).mul(ry(mv.yaw)).mul(rx(-mv.pitch)).mul(rz(mv.roll)).mul(new CFrame(this.hipPivot.mul(-1))) : I)
      .mul(this.restBody.Rotation);

    // ---- bones ----------------------------------------------------------------------------
    const t = this.time;
    // Crouching and landing fold the legs by as much as the body drops.
    this.fold(crouchDrop + landDrop * (1 - this.wJet) * (1 - this.wSlide), add);

    // Rest: arms or wings down at the sides instead of the bind T-pose.
    for (const side of [-1, 1]) {
      const pre = side < 0 ? 'Left' : 'Right';
      add(`${pre}Arm` as BoneName, rz(-side * s.armDown));
      add(`${pre}ForeArm` as BoneName, rz(-side * 0.15).mul(rx(0.2)));
    }

    // Breathing, faster after jetting.
    this.puff = approach(this.puff, move === Move.Jet ? 1 : 0, 0.6, dt);
    this.breath += dt * (1.6 + this.puff * 3);
    const breathe = math.sin(this.breath) * (0.025 + this.puff * 0.03);
    add('Spine01', rx(breathe));
    add('Spine', rx(breathe * 0.5));
    add('LeftArm', rz(breathe * 0.6));
    add('RightArm', rz(-breathe * 0.6));

    // Walk and run: legs swing along the direction of travel, so strafing and backpedalling
    // step the right way. Knees lift on the forward swing; the hips bob, roll and twist.
    if (g > 0.01) {
      const axis = dir.Cross(Y); // positive rotation moves the foot toward `dir`
      const sideways = math.abs(dir.X);
      for (const side of [-1, 1]) {
        const pre = side < 0 ? 'Left' : 'Right';
        const ph = this.phase + (side < 0 ? 0 : math.pi);
        // Hurt: the right leg is favoured, taking short careful steps.
        const favour = side > 0 ? 1 - this.hurt * 0.55 : 1;
        const swing = s.thigh * g * math.sin(ph) * favour;
        const lift = math.max(0, math.cos(ph)) * g;
        add(`${pre}UpLeg` as BoneName, CFrame.fromAxisAngle(axis, swing).mul(rx(s.knee * 0.45 * lift)));
        add(`${pre}Leg` as BoneName, rx(-s.knee * lift * (1 - sideways * 0.4)));
        // The foot tips toes-up as it reaches forward to land, and stays flat behind as it
        // pushes off (tipping toes-down there dug them into the ground).
        const pitch = swing * -dir.Z;
        add(`${pre}Foot` as BoneName, rx(s.knee * 0.4 * lift - (pitch < 0 ? pitch : pitch * 0.3)));
        // Arms swing against the leg on their side; the chicken flaps instead. The swing turns
        // the hanging arm forward and back (turned first, it only twisted along its length).
        pre_(`${pre}Arm` as BoneName, rx(-s.armSwing * g * math.sin(ph)));
        if (s.flap > 0) add(`${pre}Arm` as BoneName, rz(side * s.flap * g * math.max(0, math.sin(this.phase * 2))));
      }
      const hipRoll = s.sway * g * math.sin(this.phase);
      const hipTwist = s.twist * g * math.sin(this.phase);
      add('Hips', rz(hipRoll).mul(ry(hipTwist)));
      add('Spine02', ry(-hipTwist));
      // The legs hang from the hips: take the hips' roll back out of them, so the body waddles
      // over the feet instead of the feet swinging out sideways each step.
      const undo = ry(-hipTwist).mul(rz(-hipRoll)).mul(ry(hipTwist));
      for (const pre of ['Left', 'Right']) {
        const name = `${pre}UpLeg` as BoneName;
        this.pose.set(name, undo.mul(this.pose.get(name)!));
      }
      // Sneak: knees bent (folded above, matching the drop), hunched a little.
      if (this.crouch > 0.01) add('Spine01', rx(-0.15 * this.crouch * wWalk));
    }

    // Foot placement: bend each leg to reach ground above the hips' level.
    for (const i of [0, 1]) {
      const pre = i === 0 ? 'Left' : 'Right';
      const raise = this.footOffset[i] - this.hipDrop;
      if (raise <= 0.01) continue;
      const bend = math.clamp((raise / this.legLength) * 2.4, 0, 1.4) * (1 - g * 0.6);
      add(`${pre}UpLeg` as BoneName, rx(bend * 0.6));
      add(`${pre}Leg` as BoneName, rx(-bend));
      add(`${pre}Foot` as BoneName, rx(bend * 0.4));
    }
    // Braking: legs braced out in front, arms out for balance.
    if (this.brace > 0.01) {
      for (const side of [-1, 1]) {
        const pre = side < 0 ? 'Left' : 'Right';
        add(`${pre}UpLeg` as BoneName, rx(this.brace * 0.45));
        add(`${pre}Arm` as BoneName, rz(side * this.brace * 0.5));
      }
    }

    // Jetpack: legs tucked and trailing with speed, arms braced, small balancing motions
    // when hovering.
    if (this.wJet > 0.01) {
      const w = this.wJet;
      const trail = math.clamp(speed / 60, 0, 1);
      const hover = 1 - trail;
      for (const side of [-1, 1]) {
        const pre = side < 0 ? 'Left' : 'Right';
        const kick = math.sin(t * 5 + side) * 0.15 * hover;
        add(`${pre}UpLeg` as BoneName, rx(w * (0.7 - trail * 1.0 + kick)));
        add(`${pre}Leg` as BoneName, rx(-w * (1.0 - trail * 0.6)));
        add(`${pre}Arm` as BoneName, rz(side * w * (0.55 + math.sin(t * 3 + side) * 0.12 * hover)));
        pre_(`${pre}Arm` as BoneName, rx(-0.35 * w)); // swept back a little, as a real swing
      }
      add('Spine01', rx(w * 0.15 * trail));
    }

    // In the air: arms out and legs loose when slow; flailing and pedalling when falling fast.
    const launch = smooth(this.launchT / 0.6);
    if (this.wAir > 0.01) {
      const w = this.wAir * (1 - launch);
      const flail = math.clamp((-v.Y - 30) / 50, 0, 1);
      for (const side of [-1, 1]) {
        const pre = side < 0 ? 'Left' : 'Right';
        const ph = t * 14 + (side < 0 ? 0 : math.pi);
        add(`${pre}Arm` as BoneName, rz(side * w * (0.8 + flail * (0.9 + math.sin(ph) * 0.5))));
        add(`${pre}UpLeg` as BoneName, rx(w * (0.25 + flail * math.sin(ph) * 0.7)));
        add(`${pre}Leg` as BoneName, rx(-w * (0.4 + flail * math.max(0, math.cos(ph)) * 0.8)));
      }
    }
    // Crest launch: arms flung wide, legs tucked, back arched.
    if (launch > 0.01) {
      for (const side of [-1, 1]) {
        const pre = side < 0 ? 'Left' : 'Right';
        add(`${pre}Arm` as BoneName, rz(side * launch * (s.armDown + 0.3)));
        add(`${pre}UpLeg` as BoneName, rx(launch * 0.9));
        add(`${pre}Leg` as BoneName, rx(-launch * 1.2));
      }
      add('Spine01', rx(launch * 0.25));
    }

    // Sliding. Belly-sliders stretch out, arms swept back when fast and out for balance when
    // slow; the cow skids upright with its legs braced in front.
    if (this.wSlide > 0.01) {
      const w = this.wSlide;
      const fast = math.clamp((speed - 15) / 45, 0, 1);
      if (s.belly) {
        for (const side of [-1, 1]) {
          const pre = side < 0 ? 'Left' : 'Right';
          add(`${pre}UpLeg` as BoneName, rx(-w * (0.5 + fast * 0.4)));
          add(`${pre}Leg` as BoneName, rx(w * 0.2));
          add(`${pre}Foot` as BoneName, rx(-w * 0.6));
          const wobble = math.sin(t * 9 + side) * 0.1 * (1 - fast);
          add(`${pre}Arm` as BoneName, rz(side * w * lerp(0.9, 0.1, fast)));
          // Swept back as a real swing (applied after the rest turn it only twisted the arm).
          pre_(`${pre}Arm` as BoneName, rx(-w * lerp(0.2, 1.1, fast) + wobble));
        }
      } else {
        for (const side of [-1, 1]) {
          const pre = side < 0 ? 'Left' : 'Right';
          const shake = math.sin(t * 30 + side * 2) * 0.05 * fast;
          add(`${pre}UpLeg` as BoneName, rx(w * (0.4 + shake)));
          add(`${pre}Leg` as BoneName, rx(-w * 0.35));
          add(`${pre}Arm` as BoneName, rz(side * w * (0.7 + math.sin(t * 6 + side) * 0.15)));
        }
      }
    }

    // Tumbling: limbs flung out (eased, so they don't jump out on the first frame).
    if (this.wTumble > 0.01) {
      const w = this.wTumble;
      for (const side of [-1, 1]) {
        const pre = side < 0 ? 'Left' : 'Right';
        add(`${pre}Arm` as BoneName, rz(side * w * 1.3));
        add(`${pre}UpLeg` as BoneName, rz(side * w * 0.5));
      }
    }

    // Badly hurt: hunched, head low, a limp that dips the hips on the sore side.
    if (this.hurt > 0.01) {
      const h = this.hurt;
      add('Spine02', rx(-0.18 * h));
      add('Spine01', rx(-0.12 * h).mul(rz(0.06 * h)));
      add('Head', rx(-0.2 * h));
      add('Hips', rz(-0.12 * h * g * math.max(0, math.sin(this.phase + math.pi))));
      add('RightArm', rx(0.5 * h).mul(ry(0.4 * h))); // clutching the side
      add('LeftArm', rz(0.15 * h));
    }

    // Upper body on top of everything: aim up and down, twist toward the aim, recoil, reload,
    // hit reactions. Spine pitch partly counters body tilt so the head stays up.
    const counter = -(this.pitch + this.slopePitch) * (move === Move.Slide ? 0.35 : 0.25);
    const rec = this.recoil.step(dt);
    for (const name of ['Spine02', 'Spine01', 'Spine'] as const) {
      add(name, rx((this.aimPitch * 0.35 + counter + rec * 0.03 + hp * 0.02) / 3).mul(ry(this.twist * 0.2)).mul(rz(hr * 0.01)));
    }
    // The head turns toward the aim, plus its own turn: held against body turns or leading into
    // them (stab), and the odd glance. Only turns: any up-and-down is dropped at the end.
    // A hard hit turns the head away for a moment, then it comes back.
    let flinch = 0;
    if (this.flinchT > 0) {
      this.flinchT -= dt;
      const p = 1 - math.max(this.flinchT, 0) / FLINCH_SECONDS;
      flinch = math.sin(math.min(p * 3, 1) * math.pi * 0.5) * (1 - smooth((p - 0.35) / 0.65)) * this.flinchSide * -0.55;
      add('Spine02', rx(-0.12 * math.abs(flinch)));
    }
    const look = this.stab + this.glance + flinch;
    add('neck', ry(this.twist * 0.2 + look * 0.5));
    add('Head', ry(this.twist * 0.2 + look * 0.5));
    for (const side of [-1, 1]) {
      const pre = side < 0 ? 'Left' : 'Right';
      add(`${pre}Arm` as BoneName, rx(rec * 0.05));
    }
    if (this.swapT > 0) {
      this.swapT -= dt;
      // Arms sweep down and back to holster, then come up to draw.
      const p = 1 - this.swapT / 0.45;
      const swing = p < 0.5 ? -0.9 * math.sin(p * 2 * math.pi) : 0.6 * math.sin((p - 0.5) * 2 * math.pi);
      for (const side of [-1, 1]) {
        const pre = side < 0 ? 'Left' : 'Right';
        add(`${pre}Arm` as BoneName, rx(swing));
      }
      add('Spine01', ry(math.max(0, -swing) * 0.15));
    }
    // Reloads and inspects (shared/handwork): the weapon and the support hand move in holdPose
    // below; here the head turns to watch the hands work and the chest leans in over them.
    // Standing still with the weapon for a while, the hero gives it a look over.
    const idleNow = this.standing ?? (move === Move.Walk && speed < 1 && input.grounded);
    if (this.held && !input.dead && idleNow && !this.work && this.wMove < 0.05 && this.swapT <= 0) {
      this.nextInspect -= dt;
      if (this.nextInspect <= 0) {
        const ins = INSPECT[this.animal];
        this.startWork('inspect', buildTrack(ins.keys, this.supportFrac()), ins.seconds);
        this.nextInspect = 14 + math.random() * 10;
      }
    } else if (!idleNow || input.dead) {
      this.nextInspect = math.max(this.nextInspect, 6 + math.random() * 4);
      this.stopWork('inspect');
    }
    if (input.dead) this.stopWork();
    this.frameWork = this.stepWork(dt);
    if (this.frameWork && this.frameWork.look > 0.001) {
      const look = this.frameWork.look;
      const R = this.right;
      add('neck', ry(-R * look * 0.35));
      add('Head', ry(-R * look * 0.3));
      add('Spine01', rx(-look * 0.08));
    }

    if (this.cheerT > 0) {
      this.cheerT -= dt;
      const p = 1 - this.cheerT / CHEER_SECONDS;
      const env = math.clamp(math.min(p * 6, (1 - p) * 4), 0, 1);
      const pump = math.max(0, math.sin(p * TAU * 4)) * env;
      for (const side of [-1, 1]) {
        const pre = side < 0 ? 'Left' : 'Right';
        add(`${pre}Arm` as BoneName, rz(side * env * (s.armDown + 1.1 + pump * 0.35)));
        add(`${pre}ForeArm` as BoneName, rz(side * env * 0.3));
      }
      add('Spine01', rx(-0.18 * env));
      add('neck', rx(-0.15 * env - pump * 0.12));
      add('Head', rx(-0.1 * env));
    }
    for (const [name, cf] of limbs) add(name as BoneName, cf);

    // Knocked out: limbs go stiff, the chicken's feet point up and twitch.
    if (this.wDead > 0) {
      const w = this.wDead;
      const twitch = this.deathT < 1.5 ? math.sin(this.deathT * 40) * 0.08 * (1.5 - this.deathT) : 0;
      for (const side of [-1, 1]) {
        const pre = side < 0 ? 'Left' : 'Right';
        add(`${pre}UpLeg` as BoneName, rx(w * (this.animal === 'Chicken' ? 0.3 : 0.6) + twitch));
        add(`${pre}Leg` as BoneName, rx(-w * 0.1));
        add(`${pre}Arm` as BoneName, rz(side * w * 0.6));
      }
      add('Head', rx(-w * 0.3));
    }

    if (this.held) this.holdPose(this.held, dt, input.dead, rec, add);

    // The face is skinned across the neck and head, so tipping either bone up or down squashes
    // or stretches it. They only turn left and right.
    for (const name of ['neck', 'Head'] as const) {
      const [, y] = this.pose.get(name)!.ToEulerAnglesYXZ();
      this.pose.set(name, ry(math.clamp(y, -0.9, 0.9)));
    }

    // Write the pose.
    for (const [name, bone] of this.bones) {
      const r = this.rest.get(name)!;
      const d = this.pose.get(name)!;
      bone.Transform = r.Inverse().mul(d).mul(r);
    }
    if (this.soft) this.jiggle.step(dt);
    else if (this.softOn) this.jiggle.rest();
    this.softOn = this.soft;
  }

  /** Where every bone's joint is and how it's turned in mesh space, for the current pose. */
  private solve(): { rot: Map<BoneName, CFrame>; pos: Map<BoneName, Vector3> } {
    const rot = new Map<BoneName, CFrame>();
    const pos = new Map<BoneName, Vector3>();
    // BONES lists parents before their children.
    for (const name of BONES) {
      const at = this.restPos.get(name);
      if (!at) continue;
      const up = this.parent.get(name);
      const upRot = up ? rot.get(up) : undefined;
      const upPos = up ? pos.get(up) : undefined;
      const upRest = up ? this.restPos.get(up) : undefined;
      const d = this.pose.get(name) ?? I;
      if (upRot && upPos && upRest) {
        pos.set(name, upPos.add(upRot.mul(at.sub(upRest))));
        rot.set(name, upRot.mul(d));
      } else {
        pos.set(name, at);
        rot.set(name, d);
      }
    }
    return { rot, pos };
  }

  /**
   * Both hands on the weapon: place the weapon in front of the body, following the aim, then
   * bend each arm (two-bone reach) so its hand lands on the grip or the barrel. Recoil, the
   * reload and the weapon swap move the weapon, and the hands follow. While knocked out or
   * cheering the arms let go and the weapon stays in the right hand.
   */
  private holdPose(held: HeldWeapon, dt: number, dead: boolean, rec: number, add: (name: BoneName, cf: CFrame) => void): void {
    const want = dead || this.cheerT > 0 || this.wMove > 0.05 ? 0 : 1;
    this.wHold = approach(this.wHold, want, want > 0 ? 8 : 12, dt);
    const w = this.wHold;
    const R = this.right;
    const rifle = held.style === 'rifle';

    // The shoulders stay put: the faces are partly skinned to them, so rolling them to bring the
    // arms round the front pulled the cheeks and snout out of shape. The arms reach on their own.
    const { rot, pos } = this.solve();
    const arm = (side: 'Left' | 'Right') => {
      const sh = pos.get(`${side}Arm` as BoneName);
      const el = this.restPos.get(`${side}ForeArm` as BoneName);
      const hd = this.restPos.get(`${side}Hand` as BoneName);
      const restSh = this.restPos.get(`${side}Arm` as BoneName);
      if (!sh || !el || !hd || !restSh) return undefined;
      return { sh, a: el.sub(restSh).Magnitude, b: hd.sub(el).Magnitude };
    };
    const right = arm('Right');
    const left = arm('Left');
    const chest = rot.get('Spine');
    if (!right || !left || !chest) return;

    // The weapon's frame: the chest's turn, the rest of the aim pitch, the style's angle, then
    // a half turn so the barrel (+Z in the model) points forward (-Z).
    // The swap eases in and out (a smoothstep over a half sine): the old sine started and stopped
    // at full speed, a visible jolt on each end of the holster.
    const swap = this.swapT > 0 ? math.sin(smooth(1 - this.swapT / 0.45) * math.pi) : 0;
    const hw = this.frameWork;
    const g = hw ? hw.gun : [0, 0, 0, 0, 0, 0];
    const turn = chest.Rotation
      .mul(rx(this.aimPitch * 0.6 + rec * 0.02 - swap * 0.9))
      .mul(rifle ? (this.viewmodel ? ry(R * 0.2) : ry(R * 0.55).mul(rx(-0.1))) : I)
      .mul(hw ? rx(g[3]).mul(ry(R * g[4])).mul(rz(R * g[5])) : I)
      .mul(ry(math.pi));
    const mid = right.sh.add(left.sh).div(2);
    const reach = (right.a + right.b + left.a + left.b) / 2;
    const half = math.abs(right.sh.X - mid.X);
    const ahead = this.front - mid.Z;
    const lift = this.viewmodel ? 0.45 : 0;
    // Seen from outside, the weapon sits higher, further out and toward the right shoulder, so
    // the arms needn't swing far round the front: they are skinned straight out to the side, and
    // swung across the chest the skin at the shoulder folds into creases. The first-person arms
    // have no shoulders on screen and keep their own hold.
    const startAt = this.viewmodel
      ? rifle
        ? new Vector3(R * half * 0.4, -reach * (0.7 - lift), ahead)
        : new Vector3(0, -reach * (0.55 - lift), ahead - reach * 0.1)
      : rifle
        ? new Vector3(R * half * HOLD_SIDE.rifle, -reach * HOLD_DROP.rifle, ahead - reach * HOLD_OUT.rifle)
        : new Vector3(R * half * HOLD_SIDE.pistol, -reach * HOLD_DROP.pistol, ahead - reach * HOLD_OUT.pistol);
    const workAt = hw ? new Vector3(R * g[0], g[1], g[2]).mul(reach) : Vector3.zero;
    let at = mid
      .add(chest.Rotation.mul(startAt))
      .add(chest.Rotation.mul(new Vector3(0, -swap * reach * 0.3, rec * 0.03).add(workAt)));
    let W = new CFrame(at).mul(turn).mul(new CFrame(held.grip.mul(-1)));
    // The support hand: on its usual hold, or wherever the hand work has it (a point on the
    // weapon, or a pouch on the body: then `on` falls to 0 and it lets go of the weapon).
    const supportAt = hw ? new Vector3(hw.hand[0], hw.hand[1], hw.hand[2]).mul(held.length) : held.support;
    const on = hw ? hw.on : 1;
    const bodyAt = hw
      ? mid.add(chest.Rotation.mul(new Vector3(R * hw.body[0] * reach, hw.body[1] * reach, ahead + hw.body[2] * reach)))
      : mid;
    // Pull the weapon toward any shoulder that can't reach its hold.
    for (let k = 0; k < 6; k++) {
      let shift = Vector3.zero;
      for (const [side, point, weight] of [[right, held.grip, 1], [left, supportAt, on]] as const) {
        const target = W.mul(point);
        const off = target.sub(side.sh);
        const over = (off.Magnitude - (side.a + side.b) * 0.96) * weight;
        if (over > 0) shift = shift.sub(off.Unit.mul(over));
      }
      if (shift.Magnitude < 1e-3) break;
      at = at.add(shift.mul(0.6));
      // ...but never back into the body: the arms stretch for it instead.
      const rel = chest.Rotation.Inverse().mul(at.sub(mid));
      if (rel.Z > ahead) at = mid.add(chest.Rotation.mul(new Vector3(rel.X, rel.Y, ahead)));
      W = new CFrame(at).mul(turn).mul(new CFrame(held.grip.mul(-1)));
    }

    // Two-bone reach for each arm. Elbows point down, out and a little back. The right hand goes
    // first; the weapon then sits wherever it got to, and the left hand reaches for the barrel.
    const fwd = new Vector3(0, 0, -1);
    for (const pre of ['Right', 'Left'] as const) {
      const side = pre === 'Right' ? 1 : -1;
      const target = pre === 'Right' ? W.mul(held.grip) : on >= 0.999 ? W.mul(supportAt) : bodyAt.Lerp(W.mul(supportAt), on);
      const limb = pre === 'Right' ? right : left;
      const up = rot.get(`${pre}Shoulder` as BoneName);
      const restSh = this.restPos.get(`${pre}Arm` as BoneName)!;
      const restEl = this.restPos.get(`${pre}ForeArm` as BoneName)!;
      const restHd = this.restPos.get(`${pre}Hand` as BoneName)!;
      if (!up) continue;
      const u0 = restEl.sub(restSh).Unit;
      const toward = target.sub(limb.sh);
      let dir = toward.Magnitude > 1e-4 ? toward.Unit : fwd;
      // The arms are skinned straight out to the side. Swung much past straight ahead (across
      // the chest, or down and in) the skin at the armpit folds into creases and flaps, so the
      // reach stops at ARM_SWING from rest: the hand rests on the weapon's near side instead.
      const restDir = up.Rotation.mul(u0);
      const swing = math.acos(math.clamp(dir.Dot(restDir), -1, 1));
      if (!this.viewmodel && swing > ARM_SWING) {
        const axis = restDir.Cross(dir);
        if (axis.Magnitude > 1e-4) dir = CFrame.fromAxisAngle(axis.Unit, ARM_SWING).mul(restDir);
      }
      const dist = math.clamp(toward.Magnitude, math.abs(limb.a - limb.b) + 1e-3, (limb.a + limb.b) * 0.999);
      const x = (limb.a * limb.a - limb.b * limb.b + dist * dist) / (2 * dist);
      const h = math.sqrt(math.max(0, limb.a * limb.a - x * x));
      const bend = across(new Vector3(side * R * 0.7, -1, 0.4), dir, new Vector3(0, -1, 0));
      const elbow = limb.sh.add(dir.mul(x)).add(bend.mul(h));
      const hand = limb.sh.add(dir.mul(dist));
      // The weapon follows the right hand to wherever it could reach.
      if (pre === 'Right') W = new CFrame(hand.sub(target)).mul(W);
      const u1 = elbow.sub(limb.sh).Unit;
      const l1 = hand.sub(elbow).Unit;
      const l0 = restHd.sub(restEl).Unit;
      // The upper arm takes the shortest turn from where its shoulder already points it: any
      // roll about its own length wrings the skin at the armpit into creases. The forearm then
      // turns the shortest way to the hand, so the elbow bends without a twist either.
      const upperRot = arc(up.Rotation.mul(u0), u1).mul(up.Rotation);
      const lowerRot = arc(upperRot.mul(l0), l1).mul(upperRot);
      const armName = `${pre}Arm` as BoneName;
      const foreName = `${pre}ForeArm` as BoneName;
      this.pose.set(armName, this.pose.get(armName)!.Lerp(up.Inverse().mul(upperRot), w));
      this.pose.set(foreName, this.pose.get(foreName)!.Lerp(upperRot.Inverse().mul(lowerRot), w));
    }

    // Keep the weapon in the right hand, wherever the arms are now.
    const final = this.solve();
    // Ammunition in the support hand: a little past the hand, along the forearm.
    this.ammo = undefined;
    if (hw && hw.ammo) {
      const lh = final.pos.get('LeftHand');
      const lf = final.pos.get('LeftForeArm');
      const lr = final.rot.get('LeftHand');
      if (lh && lf && lr) {
        const along = lh.sub(lf);
        const out = along.Magnitude > 1e-4 ? along.Unit : new Vector3(0, -1, 0);
        this.ammo = new CFrame(lh.add(out.mul(left.b * 0.35))).mul(lr.Rotation);
      }
    }
    const handRot = final.rot.get('RightHand');
    const handPos = final.pos.get('RightHand');
    if (!handRot || !handPos) {
      this.weapon = W;
      return;
    }
    const hand = new CFrame(handPos).mul(handRot);
    if (w > 0.99 || !this.inHand) this.inHand = hand.Inverse().mul(W);
    this.weapon = w > 0.99 ? W : hand.mul(this.inHand);
  }

  /**
   * One idle's bone turns at `p` (0 to 1 through it), scaled by `k`, and how far it tips the
   * whole body forward and sideways about the feet. Heads only turn: pecking, sniffing and
   * looking down tip the body instead (the faces are skinned to the head, neck and spine).
   */
  private idlePose(idle: Idle, p: number, k: number, add: (name: BoneName, cf: CFrame) => void): [number, number] {
    const e = math.sin(p * math.pi) * k; // in and out
    const side = this.idleSide;
    const R = this.right;
    if (idle === 'look') {
      let a: number;
      if (this.style.stab > 0) {
        // A chicken looks in jerks: snap to one side, hold, snap to the other, hold, back.
        const at = (p0: number) => smooth((p - p0) / 0.05);
        a = (at(0.1) - 1.7 * at(0.45) + 0.7 * at(0.8)) * 0.9 * side * k;
      } else {
        a = math.sin(p * TAU) * 0.8 * side * k;
      }
      add('neck', ry(a * 0.6));
      add('Head', ry(a * 0.6));
      return [0, 0];
    } else if (idle === 'peck') {
      const peck = math.max(0, math.sin(p * TAU * 3)) ** 2;
      return [-(0.25 * e + 0.15 * peck * e), 0];
    } else if (idle === 'preen') {
      add('neck', ry(side * 1.0 * e));
      add('Head', ry(side * 0.5 * e + math.sin(p * TAU * 6) * 0.06 * e));
      add((side > 0 ? 'LeftArm' : 'RightArm') as BoneName, rz(-side * 0.4 * e));
      return [-0.05 * e, -side * R * 0.04 * e];
    } else if (idle === 'scratch') {
      const pre = side < 0 ? 'Left' : 'Right';
      const scr = math.sin(p * TAU * 4) * e;
      add(`${pre}UpLeg` as BoneName, rx(0.3 * e - 0.4 * math.max(0, scr)));
      add(`${pre}Leg` as BoneName, rx(-0.8 * e));
      // Weight over the standing foot, eyes on the ground.
      return [-0.12 * e, side * R * 0.04 * e];
    } else if (idle === 'sniff') {
      // Nose down and snuffling left and right; the quick turns flick the ears.
      add('Head', ry(math.sin(p * TAU * 1.5) * 0.35 * e + math.sin(p * TAU * 9) * 0.05 * e));
      return [-0.12 * e, 0];
    } else if (idle === 'stomp') {
      const pre = side < 0 ? 'Left' : 'Right';
      // Shift onto the other foot first (anticipation), then lift and stamp.
      const shift = math.sin(math.clamp(p * 1.4, 0, 1) * math.pi) * k;
      const up = math.sin(math.clamp((p - 0.1) * 2.2, 0, 1) * math.pi) * k;
      add(`${pre}UpLeg` as BoneName, rx(0.5 * up));
      add(`${pre}Leg` as BoneName, rx(-0.7 * up));
      add('Hips', rz(side * 0.08 * up));
      return [-0.05 * up, side * R * 0.045 * shift];
    } else if (idle === 'shake') {
      const w = math.sin(p * TAU * 5) * e;
      add('Spine02', ry(w * 0.15));
      add('neck', ry(w * 0.3));
      add('LeftArm', rz(w * 0.3));
      add('RightArm', rz(w * 0.3));
      return [0, w * 0.05];
    } else if (idle === 'rest') {
      // The cow rests a leg: the knee goes slack, the weight settles on the other foot and the
      // head drifts round to look at something.
      const pre = side < 0 ? 'Left' : 'Right';
      const ease = smooth(math.min(p, 1 - p) * 5) * k;
      add(`${pre}UpLeg` as BoneName, rx(0.15 * ease));
      add(`${pre}Leg` as BoneName, rx(-0.4 * ease));
      add(`${pre}Foot` as BoneName, rx(0.1 * ease));
      const look = math.sin(p * math.pi) * 0.35 * -side * k;
      add('neck', ry(look * 0.5));
      add('Head', ry(look * 0.5));
      return [0, side * R * 0.035 * ease];
    }
    return [0, 0];
  }
}
