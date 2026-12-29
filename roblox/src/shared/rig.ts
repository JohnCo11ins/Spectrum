import type { FallStyle } from './hits';
import { CROUCH_DROP } from './moves';
import type { AnimalId } from './animals';
import { CLIP_BONES, CLIP_DIGITS, CLIP_RATE, GAITS } from './clips';
import { CELESTE_GAITS } from './clipsCeleste';
import { armAt, type CapturedId, clipOf, DEFAULT_LEGS, EMOTE_FACE, EMOTES, FLINT_HAND, foreAt, OWN_WAY, PEOPLE_ONLY, POSES, type LegShape, type MoveFrame } from './emotes';
import { Coat } from './coat';
import { Ponytail } from './ponytail';
import { Jiggle } from './jiggle';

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
  /** Low and still, or creeping (AAA audit 3.7). */
  Crouch = 4,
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
  /** A crossbow: where the tail of its bolt sits, in the weapon's own frame. It is loaded by hand, one bolt at a time. */
  nock?: Vector3;
  /** Where the middle of its string rests once it has been shot. She draws it back from there to the nock. */
  slack?: Vector3;
  /** A break-open pistol, loaded after every shot: its hinge pin, and where a flare sits in the barrel. */
  hinge?: { pin: Vector3; seat: Vector3 };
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
  /**
   * A person (Violet), not a farm animal: her face is glued to the head bone, so the head and
   * spine may nod and bend; she has her own stance, gait layers, jetpack flight, landings, hits
   * and knockout (humanLayers), and holds weapons like a soldier (holdPose).
   */
  human?: boolean;
  /**
   * Flint's temper: calm and unimpressed where Violet is arrogant and annoyed. The same shared
   * skeleton and soldier's weapon hold, but his own carriage in everything he does (calmLayers).
   */
  calm?: boolean;
}

type Idle =
  | 'look'
  | 'peck'
  | 'preen'
  | 'scratch'
  | 'sniff'
  | 'stomp'
  | 'shake'
  | 'rest'
  // Violet's: arrogant and annoyed (John, Dec 18).
  | 'hip'
  | 'nails'
  | 'eyeroll'
  | 'tap'
  | 'flip'
  | 'scan'
  | 'sigh'
  // Celeste's: calm, kind and certain of her place.
  | 'listen'
  | 'stars'
  | 'grace'
  | 'skirt'
  // Flint's: calm and unimpressed.
  | 'pocket'
  | 'scarf'
  | 'dust'
  | 'horizon'
  | 'crick'
  | 'stifle';

/** How long each idle lasts (seconds). */
const IDLE_LEN: Record<Idle, number> = {
  look: 2.4,
  peck: 1.8,
  preen: 1.8,
  scratch: 1.8,
  sniff: 1.8,
  stomp: 1.8,
  shake: 0.9,
  rest: 3.5,
  hip: 4.5,
  nails: 4.2,
  eyeroll: 3,
  tap: 3.6,
  flip: 2.4,
  scan: 4.2,
  sigh: 2.8,
  listen: 4.8,
  stars: 5.2,
  grace: 3.4,
  skirt: 2.6,
  pocket: 5.5,
  scarf: 3,
  dust: 2.8,
  horizon: 5,
  crick: 3,
  stifle: 3.2,
};
/** The idles that lower a person's weapon to a one-handed carry, and Violet's face while each plays. */
const RELAXED: Partial<Record<Idle, boolean>> = {
  hip: true,
  nails: true,
  eyeroll: true,
  tap: true,
  flip: true,
  sigh: true,
  listen: true,
  stars: true,
  grace: true,
  skirt: true,
  pocket: true,
  scarf: true,
  dust: true,
  crick: true,
  stifle: true,
};
const IDLE_FACE: Partial<Record<Idle, 'smirk' | 'laugh' | 'surprised'>> = { nails: 'smirk', eyeroll: 'smirk', flip: 'smirk', hip: 'smirk' };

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
  // A person, not a farm animal: longer legs and a lighter step, an upright skid instead of a
  // belly slide, slim arms that hang close, and her own stance from John's sheet as an idle.
  Violet: {
    stride: 7.5,
    runSpeed: 20.5,
    turn: 12,
    lean: 0.7,
    belly: false,
    slidePitch: -26,
    slideDrop: 2.4,
    bob: 0.06,
    // A strut: the hips swing more than they bounce.
    sway: 0.085,
    twist: 0.16,
    thigh: 0.8,
    knee: 1.05,
    armSwing: 0.55,
    flap: 0,
    headBob: 0.03,
    slip: 1.1,
    cadence: 5.6,
    land: 0.85,
    landK: 190,
    landC: 14,
    stab: 0,
    lead: 0.06,
    glance: 0.3,
    glanceEvery: 2.6,
    glanceRate: 8,
    shift: 0.012,
    shiftRate: 0.8,
    armDown: 1.32,
    idles: ['hip', 'nails', 'eyeroll', 'tap', 'flip', 'scan', 'sigh', 'hip'],
    human: true,
  },
  // Violet's opposite: long unhurried strides, level shoulders, slow looks, nothing wasted.
  Flint: {
    stride: 8.6,
    runSpeed: 19.5,
    turn: 9,
    lean: 0.45,
    belly: false,
    slidePitch: -10,
    slideDrop: 1.45,
    bob: 0.035,
    sway: 0.03,
    twist: 0.08,
    thigh: 0.78,
    knee: 0.85,
    armSwing: 0.32,
    flap: 0,
    headBob: 0.01,
    slip: 1.15,
    cadence: 4.9,
    land: 0.7,
    landK: 150,
    landC: 20,
    stab: 0,
    lead: 0.1,
    glance: 0.22,
    glanceEvery: 4.2,
    glanceRate: 3,
    shift: 0.008,
    shiftRate: 0.45,
    armDown: 1.36,
    idles: ['pocket', 'scarf', 'dust', 'horizon', 'crick', 'stifle', 'pocket'],
    human: true,
    calm: true,
  },
  // Tall, level and unhurried: a queen crossing her own hall. Stand-in numbers on Violet's body
  // until Celeste has a body and moves of her own.
  Celeste: {
    stride: 7.8,
    runSpeed: 20,
    turn: 9.5,
    lean: 0.5,
    belly: false,
    slidePitch: -22,
    slideDrop: 2.2,
    bob: 0.035,
    sway: 0.035,
    twist: 0.08,
    thigh: 0.76,
    knee: 0.95,
    armSwing: 0.32,
    flap: 0,
    headBob: 0.01,
    slip: 1.1,
    cadence: 5.2,
    land: 0.6,
    landK: 160,
    landC: 18,
    stab: 0,
    lead: 0.08,
    glance: 0.24,
    glanceEvery: 3.8,
    glanceRate: 3.5,
    shift: 0.009,
    shiftRate: 0.5,
    armDown: 1.32,
    idles: ['listen', 'stars', 'grace', 'skirt', 'scan'],
    human: true,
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
/** How big each hero's hit reactions are (combat audit 6.06 to 6.10). */
const HIT_REACT: Partial<Record<string, number>> = { Chicken: 1.45, Pig: 1.15, Cow: 0.45, Violet: 1, Flint: 0.6, Celeste: 0.8 };
/** How far each hero's body gives to a shot's recoil (combat audit 6.01 to 6.05). */
const FIRE_REACT: Partial<Record<string, number>> = { Chicken: 1.35, Pig: 1.1, Cow: 0.7, Violet: 1, Flint: 0.5, Celeste: 0.6 };
/** Eggbert's startled hop on a big hit. */
const HOP_SECONDS = 0.3;
/** Knockback tumble length per hero (combat audit 5.15); Big Moo's is a short rock, not a roll. */
const TUMBLE_SECONDS: Partial<Record<string, number>> = { Chicken: 1, Pig: 0.75, Cow: 0.45 };
/** Violet's hero landing (a big drop or spawning in): down on one knee, then up. */
const HERO_LAND = 1.25;
/**
 * What a hero's body does as they use their ability (launch audit): how far it leans in, turns and
 * tips, what the head does, and how far the arms (the animals' only: people hold a gun) go forward
 * and out. Celeste has a whole move of her own.
 */
const GESTURE_SECONDS = 0.55;
const GESTURE: Partial<Record<string, { lean: number; turn: number; roll: number; head: number; push: number; out: number }>> = {
  // Wings thrown wide, chest out.
  Chicken: { lean: -0.2, turn: 0, roll: 0, head: 0.2, push: -0.3, out: 1 },
  // Head down and in he goes.
  Pig: { lean: 0.4, turn: 0, roll: 0, head: -0.3, push: 0.5, out: 0.2 },
  // Both arms shove the door out in front of her.
  Cow: { lean: 0.32, turn: 0, roll: 0, head: 0.15, push: 1.1, out: 0.1 },
  // A dancer's turn into the smoke.
  Violet: { lean: 0.12, turn: 0.65, roll: 0.14, head: 0.1, push: 0, out: 0 },
  // Drops a shoulder and nods.
  Flint: { lean: 0.16, turn: -0.35, roll: -0.12, head: -0.22, push: 0, out: 0 },
};
/** Celeste kneeling to call up her circle, down and up again. */
const CAST_SECONDS = 1.15;
/** Celeste's flare pistol: how soon after a shot she breaks it open, and how long loading takes. */
const BREAK_AFTER = 0.2;
const BREAK_SECONDS = 0.98;
const BREAK_OPEN = 0.85;
/** Celeste leaving the ground on her jetpack: a deep gather, a long stretch up and one turn on the way. */
const RISE_SECONDS = 1.15;
/** A jump first and then the jetpack still counts as leaving the ground, this long after it. */
const FROM_GROUND = 1.2;
/** Violet shaking off a hard hit, annoyed, after the flinch. */
const SHAKE_OFF = 0.7;
/** Flint looking back at whoever hit him, after the flinch. */
const STARE = 1.3;
/** Flint's landing from a big drop: both boots, a deep slow fold, then he simply stands up. */
const CALM_LAND = 1.25;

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

/** Flint's fist: each finger joint's bend when his hand is closed (radians). */
const FIST = 0.95;
/** From his wrist to the middle of his palm, in arm lengths. */
const PALM = 0.16;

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

/**
 * Where Violet's free hand goes: the bone it's measured from, the wrist's offset from it (fractions
 * of her height: left, up, forward), which way the elbow points, and how the hand turns.
 */
const VIOLET_HAND: Record<string, { from: BoneName; at: [number, number, number]; elbow: [number, number, number]; hand: CFrame }> = {
  hip: { from: 'Hips', at: [0.106, 0.008, 0.0], elbow: [1, -0.1, -0.5], hand: rz(-0.5).mul(rx(0.3)) },
  nails: { from: 'Head', at: [0.03, -0.085, 0.165], elbow: [0.5, -1, 0.1], hand: rx(0.5) },
  hair: { from: 'Head', at: [0.1, 0.055, -0.05], elbow: [1, 0.25, 0.3], hand: rz(0.5) },
  palm: { from: 'Spine', at: [0.13, 0.04, 0.2], elbow: [0.6, -1, 0.1], hand: rz(-1.1) },
  flick: { from: 'Spine', at: [0.19, 0.06, 0.13], elbow: [0.7, -1, 0], hand: rz(-0.7) },
  chest: { from: 'Spine', at: [0.03, -0.01, 0.115], elbow: [1, -0.7, 0.1], hand: rx(0.2) },
  brow: { from: 'Head', at: [0.05, 0.0, 0.14], elbow: [0.8, -0.8, 0.2], hand: rx(0.3) },
  // Celeste's: over her heart, an open hand offered, down her skirt, and her palm on the ground.
  heart: { from: 'Spine', at: [0.015, 0.015, 0.115], elbow: [1, -0.6, 0.1], hand: rx(0.25) },
  offer: { from: 'Spine', at: [0.19, -0.09, 0.17], elbow: [0.8, -1, -0.1], hand: rz(-0.5) },
  thigh: { from: 'Hips', at: [0.12, -0.06, 0.06], elbow: [1, 0.1, -0.5], hand: rx(0.2) },
  // Flying: low at her side, and trailing behind.
  side: { from: 'Hips', at: [0.155, 0.0, -0.02], elbow: [0.8, 0.1, -0.7], hand: rz(-0.2) },
  trail: { from: 'Hips', at: [0.13, 0.02, -0.12], elbow: [1, 0.3, -0.4], hand: rx(-0.2) },
  ground: { from: 'Hips', at: [-0.02, -0.35, 0.17], elbow: [0.6, 0.2, 0.6], hand: rx(-1.1) },
};

/** How a hero throws their body into a bonk: forward lean, turn behind it and shoulder roll (5.13). */
const BONK_PLAIN = { lean: 0.2, turn: 0.3, roll: 0 };
const BONK: Partial<Record<string, typeof BONK_PLAIN>> = {
  Chicken: { lean: 0.55, turn: 0.1, roll: 0 },
  Pig: { lean: 0.15, turn: 0.55, roll: 0.3 },
  Cow: { lean: 0.6, turn: 0.15, roll: 0 },
  Flint: { lean: 0.1, turn: 0.6, roll: 0 },
};
/** A bonk, start to finish. */
const MELEE_SECONDS = 0.45;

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

/** A captured move, unpacked: the hips' place (mesh heights from rest) and each bone's turn, per frame. */
interface ClipFrame {
  hips: Vector3;
  bones: CFrame[];
}
const unpacked = new Map<CapturedId, ClipFrame[]>();

/** Unpack a clip the first time it's played (see bake.py for how it's written). */
function decode(id: CapturedId): ClipFrame[] {
  const had = unpacked.get(id);
  if (had) return had;
  const digit = new Map<number, number>();
  for (let i = 1; i <= CLIP_DIGITS.size(); i++) digit.set(CLIP_DIGITS.byte(i)[0], i - 1);
  const base = CLIP_DIGITS.size();
  const data = clipOf(id).data;
  let at = 1;
  const one = () => digit.get(data.byte(at++)[0])!;
  const num = (reach: number) => {
    const hi = one();
    return ((hi * base + one()) / (base * base - 1)) * 2 * reach - reach;
  };
  const frames: ClipFrame[] = [];
  while (at <= data.size()) {
    const hips = new Vector3(num(2), num(2), num(2));
    const bones: CFrame[] = [];
    for (let b = 0; b < CLIP_BONES.size(); b++) {
      // The largest of w, x, y, z is left out and worked back from the other three.
      const big = one();
      const q = [0, 0, 0, 0];
      let sum = 0;
      for (let i = 0; i < 4; i++) {
        if (i === big) continue;
        q[i] = num(0.7072);
        sum += q[i] * q[i];
      }
      q[big] = math.sqrt(math.max(0, 1 - sum));
      bones.push(new CFrame(0, 0, 0, q[1], q[2], q[3], q[0]));
    }
    frames.push({ hips, bones });
  }
  unpacked.set(id, frames);
  return frames;
}

/** A looping table of samples read at `u` (0 to 1 round the loop), one column of it. */
function sample(rows: number[][], u: number, col: number): number {
  const n = rows.size();
  const x = (u - math.floor(u)) * n;
  const i = math.floor(x) % n;
  return lerp(rows[i][col], rows[(i + 1) % n][col], x - math.floor(x));
}

export class AnimalRig {
  private readonly style: Style;
  private readonly gaits: typeof GAITS;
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
  /** The crossbow's bolt after each step, while one is in her hand or in the groove. Its tail is at the origin, its tip along +Z. */
  bolt?: CFrame;
  /** A break-open pistol being loaded: how far the barrel has swung down (radians), the fresh flare and the spent one. */
  broken?: { open: number; fresh?: CFrame; spent?: CFrame };
  /** How far the left hand is off a break-open pistol, 0 to 1 (as handOff is for the right). */
  leftOff = 0;
  /** How far her right hand is off the grip, loading: 0 to 1. */
  handOff = 0;
  /** The middle of the crossbow's string, in the weapon's own frame. */
  string?: Vector3;
  private loaded = true;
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
    // Violet's feet land a quarter of a cycle later than the animals' swinging legs do.
    const placed = this.style.human && !this.style.calm && !this.viewmodel;
    return placed ? (this.phase + 1.5 * math.pi) % TAU : this.phase;
  }
  /** Violet's captured stride: how much of it shows (it's for going forwards), and how far into a hard sprint she is. */
  private wStride = 0;
  private sprint = 0;
  /** True while an emote has the weapon put away. */
  stowed = false;
  private gait = 0;
  private lastVel = Vector3.zero;
  private wasAir = false;
  private wasSlide = false;
  private lastFall = 0;
  private time = math.random() * 100;
  private breath = 0;
  private puff = 0;
  private crouch = 0;
  private wCrouch = 0;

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
  private readonly coat: Coat;
  private readonly tail: Ponytail;
  private bandAt?: Vector3;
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

  /** In a close-up of the face: no idles that bring a hand up in front of it (the hero portraits). */
  closeUp = false;
  private idle?: Idle;
  private idleT = 0;
  private idleLen = 0;
  private idleSide = 1;
  private nextIdle = 2 + math.random() * 3;
  private reloadT = 0;
  private reloadLen = 0;
  private launchT = 0;
  private tumbleT = 0;
  private tumbleAxis = 1;
  private deathT = 0;
  private deathStyle = 0;
  /** How to go down (shared/hits.ts fallStyle), set by whoever drives the rig. */
  fall: FallStyle = 'crumple';
  private meleeT = 0;

  constructor(
    readonly animal: AnimalId,
    private readonly mesh: BasePart,
    /** The mesh's resting CFrame relative to the root (feet on the ground, facing forward). */
    private readonly restBody: CFrame,
    startYaw: number,
  ) {
    this.style = STYLE[animal];
    this.gaits = animal === 'Celeste' ? CELESTE_GAITS : GAITS;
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
    if (this.style.human) {
      const finger = new Map<string, number>();
      for (const side of ['Left', 'Right'])
        for (const f of ['Index', 'Middle', 'Ring', 'Pinky']) for (const j of ['1', '2', '3']) finger.set(`${side}Hand${f}${j}`, side === 'Left' ? -1 : 1);
      for (const [bone, cf] of rest) {
        const side = finger.get(bone.Name);
        if (side !== undefined) this.fingers.push({ bone: bone as Bone, rest: cf.Rotation, side });
      }
    }
    for (const [name, bone] of this.bones) {
      const up = bone.Parent;
      if (!up) continue;
      for (const other of BONES) if (up.Name === other && this.bones.get(other) === up) this.parent.set(name, other);
    }
    const ra = this.restPos.get('RightArm');
    if (ra && ra.X < 0) this.right = -1;
    this.coat = new Coat(rest, this.right);
    this.tail = new Ponytail(rest);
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
  // The people (style.human).
  /** Her weapon lowered to a one-handed carry (attitude idles), 0..1. */
  private relax = 0;
  /** Weapon carried at low ready while running, 0..1. */
  private lowReady = 0;
  /** Time since her last shot: she keeps the weapon shouldered for a while after firing. */
  private sinceFire = 99;
  /** Seconds since the last hit taken. */
  private sinceHit = 99;
  /** Eggbert's startled hop, counting down. */
  private hopT = 0;
  /** How long a knockback tumble lasts: light heroes tumble longer, Big Moo barely rocks (5.15). */
  private tumbleLen = 0.75;
  private heroT = 0;
  private castT = 0;
  private gestT = 0;
  private castDown = 0;
  /** How far down on her knee she is for it. */
  private castW = 0;
  private breakIn = 0;
  private ejected?: Vector3;
  private riseT = 0;
  private twirls = false;
  /** How far round she is in the turn, unwinding to straight ahead if a shot cuts it short. */
  private twirl = 0;
  private gather = 0;
  private stretch = 0;
  private groundedAt = -99;
  /** She has stood on the ground since she last flew. */
  private landed = true;
  private heroW = 0;
  /** Flint settled low behind his weapon while he's shooting, 0..1. */
  private settle = 0;
  /** Flint's finger bones (not thumbs): they close round whatever he's holding. */
  private readonly fingers: { bone: Bone; rest: CFrame; side: number }[] = [];
  /** How far each of his hands is closed, 0..1. */
  private grasp = { left: 0, right: 0 };
  /** Flint's stepping direction, eased (shorter while it turns, so the stride shortens too). */
  private stepDir = new Vector3(0, 0, -1);
  // Violet only.
  /** Her rifle resting on her right shoulder (attitude idles, a taunt), 0..1. */
  private sling = 0;
  /** Her free hand's places this frame, by weight (VIOLET_HAND). */
  private readonly free = new Map<string, number>();
  /** Where her weapon wants her left hand, and how much. */
  private support?: { at: Vector3; w: number; back: number };
  /** Extra turn of her free hand, and of her tapping foot (toes up). */
  private handTurn = I;
  private toeTap = 0;
  /** Where each foot stands (studs from its rest spot: right, back), stepping to a new stance. */
  private stood = [new Vector3(), new Vector3()];
  private strideNow = 7;
  private runs = 0;
  private dropTo = 0;
  /** Her trunk and head follow their poses a moment behind, so nothing snaps. */
  private readonly eased = new Map<BoneName, CFrame>();
  private wFeet = 1;
  private shakeT = 0;
  /** A scan idle sweeps the shouldered weapon with the chest. */
  private scanYaw = 0;

  // ---- events from gameplay -------------------------------------------------------------

  /** A shot: recoil scaled by the weapon's kick (about 0.5 light to 2 heavy). */
  fire(kick = 1): void {
    if (this.held?.hinge) {
      this.reloadT = 0;
      this.breakIn = BREAK_AFTER;
    }
    if (this.stowed) this.emoteId = undefined; // straight back to business
    // How each hero takes a shot's kick (combat audit 6.01 to 6.05): Eggbert flinches at every
    // egg, Big Moo is planted, Flint barely moves.
    this.recoil.kick(6 * kick * (FIRE_REACT[this.animal] ?? 1));
    this.sinceFire = 0;
    this.loaded = false;
    if (this.soft) this.jiggle.jolt(0.5 + kick * 0.5);
  }

  /** The face this body wants from what it's doing (Violet's attitude idles), if any. */
  mood(): 'smirk' | 'laugh' | 'surprised' | undefined {
    if (this.style.calm) return undefined; // one face for everything
    if (this.cheerT > 0 && this.style.human) return 'laugh';
    if (this.emoteId !== undefined && this.wMove > 0.3) return EMOTE_FACE[this.emoteId];
    if (this.poseId !== undefined && this.wMove > 0.3) return EMOTE_FACE[this.poseId];
    if (this.shakeT > 0) return 'smirk';
    if (this.idle && this.wIdle > 0.3) return IDLE_FACE[this.idle];
    return undefined;
  }

  /** A person's big landing: Violet drops onto one knee, Flint folds onto both boots (the picker's stage, as she lands on the turntable). */
  heroLand(): void {
    this.heroLanding();
  }
  private heroLanding(): void {
    if (this.style.human) this.heroT = this.style.calm ? CALM_LAND : this.viewmodel ? 1 : HERO_LAND;
  }

  /** Took damage. `from` is the world direction the hit came from, if known. */
  hit(from: Vector3 | undefined, big: boolean, heavy = false): void {
    // Three sizes: a flinch, a bigger knock from 25 damage, and a stagger from a railgun pea or a
    // churn blast (combat audit 5.14).
    // Each hero takes a hit their own way (combat audit 6.06 to 6.10): Eggbert jumps out of his
    // feathers, Big Moo hardly notices, Flint gives half a step.
    const react = HIT_REACT[this.animal] ?? 1;
    const size = (heavy ? 15 : big ? 9 : 4.5) * react;
    this.sinceHit = 0;
    if (this.soft) this.jiggle.jolt((heavy ? 3 : big ? 2 : 1) * react);
    if (this.animal === 'Chicken' && big) this.hopT = HOP_SECONDS;
    // A hit cuts an emote at once (5.16).
    this.emoteId = undefined;
    if (big) {
      this.flinchT = FLINCH_SECONDS;
      if (this.style.human) this.shakeT = 0;
      this.flinchSide = math.random() < 0.5 ? -1 : 1;
    }
    if (from && from.Magnitude > 1e-3) {
      const rel = ry(this.yaw).VectorToObjectSpace(from.Unit);
      if (big && math.abs(rel.X) > 0.15) this.flinchSide = rel.X > 0 ? 1 : -1;
      // The head snaps round toward where it came from (left and right only) and holds a moment (5.20).
      if (rel.Magnitude > 1e-3 && !this.viewmodel) {
        this.glanceTo = math.clamp(math.atan2(-rel.X, -rel.Z), -LOOK_MAX, LOOK_MAX);
        this.glanceT = 1.2;
        this.snapped = true;
      }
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
    // Drawn as they land, rather than appearing already in hand (combat audit 6.25).
    this.swapT = 0.45;
  }

  /** Changed weapon: a quick holster-and-draw with the arms. */
  swap(): void {
    this.swapT = 0.45;
    // The last weapon's reload doesn't carry over to this one (launch audit).
    this.reloadT = 0;
  }

  /** A quick bonk with whatever is in hand (AAA audit 2.16): wind up, a lunge forward, and back. */
  melee(): void {
    this.emoteId = undefined;
    this.reloadT = 0;
    this.sinceFire = 0;
    this.meleeT = MELEE_SECONDS;
  }
  /** Where a bonk is: back (negative) as it winds up, then out to 1 as it lands. */
  private swing(): number {
    if (this.meleeT <= 0) return 0;
    const p = 1 - this.meleeT / MELEE_SECONDS;
    if (p < 0.22) return -0.45 * smooth(p / 0.22);
    if (p < 0.42) return -0.45 + 1.45 * smooth((p - 0.22) / 0.2);
    return 1 - smooth((p - 0.42) / 0.58);
  }

  /** The reload was called off: hands back on the weapon. */
  stopReload(): void {
    this.reloadT = 0;
  }

  /** The weapon now in hand (undefined for none): the arms reach for it from now on. */
  setWeapon(held: HeldWeapon | undefined): void {
    this.held = held;
    this.inHand = undefined;
    this.bolt = undefined;
    this.string = undefined;
    this.broken = undefined;
    this.breakIn = 0;
    this.loaded = true;
    if (!held) this.weapon = undefined;
  }

  /** Celebrating a knockout (seen in the victim's kill cam): arms up, pumping, chest out. */
  /** Play an emote from shared/emotes (stops any held pose). */
  emote(want: string): void {
    const id = this.style.human ? (OWN_WAY[this.animal]?.[want] ?? want) : (PEOPLE_ONLY[want] ?? want);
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
    // A victory pose eases over about 0.3 s from the weapon hold rather than snapping (combat audit 6.26).
    this.wMove = approach(this.wMove, on ? 1 : 0, on ? (this.poseId !== undefined ? 3.5 : 7) : 5, dt);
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
      hand: last.hand && { to: last.hand.to, w: last.hand.w * k, turn: last.hand.turn },
      clip: last.clip && { id: last.clip.id, t: last.clip.t, w: last.clip.w * k },
    };
  }
  private lastMove?: MoveFrame;

  cheer(): void {
    this.cheerT = CHEER_SECONDS;
  }

  /** Celeste calls up her circle: down on one knee, palm to the ground. On the move, a sweep of the hand. */
  sanctuary(): void {
    this.castT = CAST_SECONDS;
    this.idle = undefined;
  }

  /** Using their ability: a short move of their own, over whatever the legs are doing. */
  gesture(): void {
    this.gestT = GESTURE_SECONDS;
    this.idle = undefined;
  }

  reload(seconds: number): void {
    this.reloadLen = math.max(seconds, 0.3);
    this.reloadT = this.reloadLen;
  }

  /** Knocked back by an explosion: tumble until we land. */
  knock(): void {
    if (this.tumbleT > 0) return;
    this.tumbleLen = TUMBLE_SECONDS[this.animal] ?? 0.75;
    this.tumbleT = this.tumbleLen;
    this.tumbleAxis = math.random() < 0.5 ? -1 : 1;
  }

  // ---- per frame --------------------------------------------------------------------------

  step(input: RigInput): void {
    const dt = math.min(input.dt, 0.1);
    const s = this.style;
    this.time += dt;
    // Kept for every hero now, not just the people: idles and the hold read them (combat audit 5.02, 5.09).
    this.sinceFire += dt;
    this.sinceHit += dt;
    const v = input.velocity;
    const flat = new Vector3(v.X, 0, v.Z);
    const speed = flat.Magnitude;
    // Crouching is standing or walking with the legs folded. Not for the first-person arms: the camera drops instead.
    const low = input.move === Move.Crouch;
    let move = low ? Move.Walk : input.move;
    this.wCrouch = approach(this.wCrouch, low && !input.dead && !this.viewmodel ? 1 : 0, 12, dt);
    // Off the ground counts as in the air only after a moment, or when clearly jumping or
    // falling: running over bumps and down steps used to flick the legs into the air pose.
    this.airT = input.grounded ? 0 : this.airT + dt;
    if (move === Move.Walk && !input.grounded && (this.airT > 0.12 || math.abs(v.Y) > 10)) move = Move.Air;

    if (this.animal === 'Celeste' && !this.viewmodel) this.takeOff(dt, move, input);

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
    let dir = speed > 0.5 ? facing.VectorToObjectSpace(flat.Unit) : new Vector3(0, 0, -1);
    if (s.human && (s.calm || !this.viewmodel)) {
      // Changing direction swings the legs round over a few frames instead of flicking them across.
      this.stepDir = this.stepDir.Lerp(dir, 1 - math.exp(-11 * dt));
      dir = this.stepDir;
    }

    // ---- body lean ----------------------------------------------------------------------
    const flatAccel = new Vector3(accel.X, 0, accel.Z);
    this.lastVel = v;
    const forwardAccel = -facing.VectorToObjectSpace(flatAccel).Z;
    let rollTarget = math.clamp(-yawRate * speed * 0.004 * s.lean, -0.45, 0.45);
    let pitchTarget = math.clamp(-forwardAccel * 0.0025 * s.lean, -0.3, 0.3);
    let dropTarget = 0;
    if (move === Move.Walk && speed > 3 && !backwards) pitchTarget -= math.min(speed / 60, 0.2);
    pitchTarget -= 0.14 * this.sprint;
    if (move === Move.Jet) {
      // Leaning into the flight, but upright enough to read as flying, not a ragdoll lying flat
      // or on its side in the air (playtest #55).
      pitchTarget = s.human ? -math.clamp(speed / 55, 0.12, 0.7) : -math.clamp(speed / 80, 0.1, 0.4);
      rollTarget = math.clamp(rollTarget * 1.2, -0.35, 0.35);
    } else if (move === Move.Air) {
      pitchTarget = math.clamp(-v.Y / 300, -0.25, 0.25);
    } else if (move === Move.Slide) {
      pitchTarget = -math.rad(s.slidePitch) * math.clamp(0.6 + speed / 120, 0.6, 1);
      dropTarget = s.slideDrop;
      rollTarget = math.clamp(rollTarget * 2, -0.6, 0.6);
    }
    this.roll = approach(this.roll, rollTarget, 8, dt);
    this.pitch = approach(this.pitch, pitchTarget, move === Move.Slide ? 10 : 6, dt);
    // A person's hips start down gently (their legs are nearly straight, so the knees would jerk).
    this.dropTo = approach(this.dropTo, dropTarget, s.human && !s.calm ? 20 : 1000, dt);
    this.drop = approach(this.drop, this.dropTo, s.human && !s.calm ? 16 : 10, dt);

    // Lie along the slope a little when on the ground, so feet sit on hillsides.
    let sp = 0;
    let sr = 0;
    if (input.grounded && input.normal && move !== Move.Air) {
      const n = facing.VectorToObjectSpace(input.normal);
      // Walking leaves slopes to foot placement; a slide lies along the slope.
      // Knocked out, it lies along the hill too, rather than half sunk into the uphill side (playtest #54).
      const k = move === Move.Slide || input.dead ? 0.9 : 0.1;
      sp = math.atan2(n.Z, n.Y) * -k;
      sr = math.atan2(-n.X, n.Y) * k;
    }
    this.slopePitch = approach(this.slopePitch, sp, 8, dt);
    this.slopeRoll = approach(this.slopeRoll, sr, 8, dt);

    // Landing squash, scaled by how hard we hit.
    const air = !input.grounded;
    if (this.wasAir && !air && this.lastFall > 25) this.dip.kick(-math.min(this.lastFall / 25, 6));
    if (this.wasAir && !air && this.lastFall > 75 && !input.dead) this.heroLanding();
    this.lastFall = math.max(0, -v.Y);
    this.wasAir = air;
    let spawnLift = 0;
    if (this.spawnT > 0) {
      this.spawnT -= dt;
      const k = math.max(this.spawnT, 0) / 0.35;
      spawnLift = 5 * k * k; // falls faster as it lands
      if (this.spawnT <= 0) {
        this.dip.kick(-5);
        this.heroLanding();
      }
    }
    // Eggbert's startled hop on a big hit (combat audit 6.06).
    if (this.hopT > 0) {
      this.hopT -= dt;
      spawnLift += math.sin((1 - math.max(this.hopT, 0) / HOP_SECONDS) * math.pi) * 0.6;
    }
    const dip = this.dip.step(dt);
    // The squash folds the legs (below) by as much as it drops the body, so the feet stay
    // planted; the overshoot lifts it again, a little hop on the pig.
    const landDrop = math.max(0, -dip) * s.land * this.legLength * 0.5;
    const landHop = math.max(0, dip) * s.land * this.legLength * 0.5;

    // ---- gait ---------------------------------------------------------------------------
    const moving = move === Move.Walk && speed > 0.8;
    const placed = s.human === true && !s.calm && !this.viewmodel;
    if (placed) {
      this.wStride = approach(this.wStride, smooth((-dir.Z - 0.3) / 0.45), 8, dt);
      // Flat out with nobody to shoot at, she puts her head down and sprints.
      const flatOut = moving && input.grounded && speed > s.runSpeed * 0.9 && -dir.Z > 0.85 && this.sinceFire > 2.5 && this.reloadT <= 0 && this.hurt < 0.1;
      this.sprint = approach(this.sprint, flatOut ? 1 : 0, flatOut ? 1.8 : this.sinceFire < 0.3 ? 14 : 5, dt);
    } else if (!s.human && !this.viewmodel) {
      // The animals lean into it too, once they're past their usual run (AAA audit 3.18).
      const flatOut = moving && input.grounded && speed > s.runSpeed * 1.06;
      this.sprint = approach(this.sprint, flatOut ? 1 : 0, flatOut ? 3 : 8, dt);
    }
    // Turning on the spot shuffles the feet a step or two instead of spinning on them.
    const shuffle =
      move === Move.Walk && !moving && input.grounded && !input.dead ? math.clamp((math.abs(yawRate) - 1.5) / 4, 0, 1) : 0;
    this.gait = approach(this.gait, moving ? math.clamp(speed / s.runSpeed, 0.35, 1.15) : shuffle * 0.3, 8, dt);
    if (moving) {
      // Each step covers what the legs' swing can really reach (feet planted, not skating),
      // allowing each animal a little slip; short steps at a walk come quicker.
      const reach = 4 * this.legLength * math.sin(s.thigh * math.max(this.gait, 0.2));
      // Never faster than the animal's cadence (two steps a cycle), however short the legs.
      let strideNow = math.max(math.min(s.stride, reach * s.slip), (2 * speed) / s.cadence, 0.5);
      if (placed) {
        // Her captured strides cover their own ground, so her feet stay put on it.
        const own = this.mesh.Size.Y * lerp(lerp(this.gaits.walk.cycle, this.gaits.run.cycle, this.runs), this.gaits.sprint.cycle, this.sprint);
        strideNow = lerp(strideNow, math.max(own, speed / 2.1), this.wStride);
      }
      this.strideNow = strideNow;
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
    this.crouch = approach(this.crouch, moving && !placed && speed < s.runSpeed * 0.45 ? 1 : 0, 5, dt);
    const crouchDrop = math.max(this.crouch * 0.25, this.wCrouch * math.min(CROUCH_DROP[this.animal], this.legLength * 0.6)) * wWalk;
    // The hips ride as low as the standing leg's swing needs, so that foot stays on the ground
    // through the stride (a straight leg at an angle reaches less far down), plus each animal's
    // own bounce on top.
    const plant = this.legLength * (1 - math.cos(s.thigh * g * math.abs(math.sin(this.phase))));
    // The bounce is a smooth wave (cos squared, not a folded cosine): no sharp kink at the
    // bottom of each step, which read as a jolt every footfall.
    const strut = placed;
    // Violet's feet are placed, not swung (feet): her hips ride just low enough to reach them,
    // sinking as each foot takes her weight and rising as she pushes off it.
    this.runs = approach(this.runs, math.clamp((speed - 8) / 10, 0, 1), 5, dt);
    const runs = this.runs;
    const cycle = (this.phase / TAU + 0.75) % 1; // how far round from her left foot's landing
    /** Violet's captured stride: one column of her feet or body, blended from a walk to a sprint. */
    const stride = (part: 'foot' | 'body', u: number, col: number) =>
      lerp(lerp(sample(this.gaits.walk[part], u, col), sample(this.gaits.run[part], u, col), runs), sample(this.gaits.sprint[part], u, col), this.sprint);
    const striding = this.wStride * math.clamp(g / 0.3, 0, 1);
    const strideY =
      this.mesh.Size.Y * (lerp(lerp(this.gaits.walk.hips, this.gaits.run.hips, runs), this.gaits.sprint.hips, this.sprint) + (striding > 0 ? stride('body', cycle, 0) : 0)) -
      crouchDrop;
    const stepY = strut
      ? -this.legLength * (0.012 + (0.035 + 0.055 * runs) * math.min(g, 1)) - this.legLength * (0.012 + 0.022 * runs) * g * math.cos(2 * this.phase - math.pi * (1.24 - 0.48 * runs)) - crouchDrop
      : -plant + s.bob * g * (math.cos(this.phase) ** 2 - 0.5) - crouchDrop;
    const bobY = strut ? lerp(stepY, strideY, striding) : stepY;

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
    this.free.clear();
    this.support = undefined;
    this.handTurn = I;
    this.toeTap = 0;
    const add = (name: BoneName, cf: CFrame) => this.pose.set(name, this.pose.get(name)!.mul(cf));
    /** Turn a bone after everything else on it: about the mesh's axes where the bone now points. */
    const pre_ = (name: BoneName, cf: CFrame) => this.pose.set(name, cf.mul(this.pose.get(name)!));

    // Idle variations, picked at random while standing still. They fade in and out, so moving
    // off in the middle of one eases out of it instead of snapping. They also make way for emotes
    // and poses, which would otherwise have an idle stacked on top (feet sinking or lifting).
    // Never in first person (combat audit 1.01): the copy behind the first-person arms is always
    // fed a standing-still body, so idles started there every few seconds mid-fight, and their
    // arm moves (preening, a hand on the hip, a hand in a pocket) swept across the view.
    // Nor in a fight (5.02): not within 5 s of firing or being hit.
    const calmNow = this.sinceFire > 5 && this.sinceHit > 5;
    const still = !this.viewmodel && calmNow && move === Move.Walk && speed < 1 && input.grounded && !input.dead && shuffle === 0 && this.wMove < 0.05;
    if (still && !this.idle && !(this.closeUp && s.human)) {
      this.nextIdle -= dt;
      if (this.nextIdle <= 0) {
        this.idle = s.idles[math.random(0, s.idles.size() - 1)];
        this.idleLen = IDLE_LEN[this.idle];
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
      if (s.human) {
        // Her knees buckle first, then she goes over sideways.
        const fall = smooth((this.deathT - 0.28) / 0.5);
        const kneel = smooth(this.deathT / 0.3) * (1 - fall);
        // Flint goes down onto his knees and then flat on his face, coat over him.
        deathRoll = (s.calm ? 0.12 : 1.5) * this.deathStyle * fall * this.wDead;
        deathPitch = (s.calm ? -1.5 : -0.25) * fall * this.wDead;
        deathDrop = (this.legLength * 0.4 * kneel + (s.calm ? 2.75 : 2.3) * fall) * this.wDead;
      } else if (this.animal === 'Chicken') {
        deathPitch = 1.45 * this.wDead; // onto its back, feet up
        deathDrop = 1.5 * this.wDead;
      } else {
        deathRoll = 1.5 * this.deathStyle * this.wDead; // topples onto a side
        // Onto its side and resting on it: a deeper drop sank big animals into the ground (playtest #54).
        deathDrop = (this.animal === 'Cow' ? 1.35 : 1.25) * this.wDead;
      }
    }
    // Flung by a blast: up, over backwards and down. Spun by a heavy hit: round like a top as it drops.
    let deathYaw = 0;
    if (input.dead && this.fall === 'launch') {
      const u = math.clamp(this.deathT / 0.8, 0, 1);
      deathPitch += TAU * smooth(u);
      deathDrop -= 4 * 3.5 * u * (1 - u);
    } else if (input.dead && this.fall === 'spin') {
      const u = math.clamp(this.deathT / 0.9, 0, 1);
      deathYaw = TAU * 2 * this.deathStyle * (1 - (1 - u) ** 3);
    }
    const tumbleP = this.tumbleT > 0 ? 1 - this.tumbleT / this.tumbleLen : 0;
    const tumble =
      this.tumbleT <= 0 ? 0 : this.tumbleLen < 0.6 ? math.sin(tumbleP * math.pi) * 0.35 * this.tumbleAxis : smooth(tumbleP) * TAU * this.tumbleAxis;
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
        if (!s.human && (name === 'Hips' || name.sub(1, 5) === 'Spine' || name.find('Shoulder')[0] !== undefined)) continue;
        limbs.push([name, cf]);
      }
    const pos = this.restBody.Position.add(
      new Vector3(
        0,
        -this.drop - landDrop + landHop - braceDrop + bobY - deathDrop + this.hipDrop + spawnLift + (mv ? mv.lift * this.mesh.Size.Y * 0.4 : 0) -
          this.heroW * this.legLength * (s.calm ? 0.3 : 0.42 + 0.1 * this.castW) -
          this.settle * this.legLength * 0.06,
        0,
      ),
    ).add(mv?.clip ? ry(angleDiff(this.yaw, rootYaw)).mul(this.clipHips(mv.clip)) : Vector3.zero);
    // Tips about the feet rather than the middle of the body, so they don't lift the feet.
    const feet = this.mesh.Size.Y / 2;
    const tip =
      tipPitch !== 0 || tipRoll !== 0
        ? new CFrame(0, -feet, 0).mul(rx(tipPitch)).mul(rz(tipRoll)).mul(new CFrame(0, feet, 0))
        : I;
    this.body = new CFrame(pos.sub(new Vector3(0, this.gather * this.legLength * 0.34, 0)))
      .mul(ry(angleDiff(this.yaw, rootYaw) + deathYaw + this.twirl))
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
      const axis = dir.Magnitude > 1e-3 ? dir.Cross(Y) : new Vector3(1, 0, 0); // positive rotation moves the foot toward `dir`
      const sideways = math.abs(dir.X);
      for (const side of [-1, 1]) {
        const pre = side < 0 ? 'Left' : 'Right';
        const ph = this.phase + (side < 0 ? 0 : math.pi);
        // Hurt: the right leg is favoured, taking short careful steps.
        const favour = side > 0 ? 1 - this.hurt * 0.55 : 1;
        const swing = s.thigh * g * math.sin(ph) * favour * math.min(1, dir.Magnitude);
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
      // Violet's hips go with her legs, the way a person's do: the hip swings forward with its foot
      // and rises over the one she's standing on.
      let hipRoll = strut ? s.sway * g * (1 - 0.45 * runs) * math.cos(this.phase) : s.sway * g * math.sin(this.phase);
      let hipTwist = s.twist * g * math.sin(this.phase) * (strut ? -1.2 : 1);
      if (striding > 0) {
        hipRoll = lerp(hipRoll, stride('body', cycle, 2), striding);
        hipTwist = lerp(hipTwist, stride('body', cycle, 1) * (1 - 0.35 * this.sprint), striding);
        // Her shoulders swing against her hips, held in by both hands on the weapon.
        add('Spine01', ry(stride('body', cycle, 3) * 0.3 * striding));
      }
      if (strut) {
        // The shoulders counter the hips, so her head and weapon stay quiet.
        add('Spine01', rz(-hipRoll * 0.75).mul(ry(-hipTwist * 0.6)));
        add('Head', ry(hipTwist * 0.3));
      }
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
    if (this.wJet > 0.01 && !s.human) {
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
    if (this.wAir > 0.01 && !s.human) {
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
    if (this.wSlide > 0.01 && !s.human) {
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
    if (this.wTumble > 0.01 && !s.human) {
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

    if (s.calm) this.calmLayers(dt, input, move, speed, v, g, standing, add);
    else if (s.human) this.humanLayers(dt, input, move, speed, v, g, standing, add);

    if (strut) {
      // Set up again each frame: the idles above, emotes and taunts ask for the free hand.
      if (mv?.hand) this.reachTo(mv.hand.to, mv.hand.w, mv.hand.turn);
    }

    // Upper body on top of everything: aim up and down, twist toward the aim, recoil, reload,
    // hit reactions. Spine pitch partly counters body tilt so the head stays up.
    const counter = -(this.pitch + this.slopePitch) * (move === Move.Slide ? 0.35 : 0.25);
    const rec = this.recoil.step(dt);
    for (const name of ['Spine02', 'Spine01', 'Spine'] as const) {
      // The chest leans further into steep aims so the gun can follow them (5.03).
      add(name, rx((this.aimPitch * 0.5 + counter + rec * 0.03 + hp * 0.02) / 3).mul(ry(this.twist * 0.2)).mul(rz(hr * 0.01)));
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
    if (this.meleeT > 0) {
      this.meleeT -= dt;
      // The body turns in behind it and leans after it.
      const k = this.swing();
      // Each hero bonks their own way (combat audit 5.13): Eggbert pecks, Hamhock barges with a
      // shoulder, Big Moo butts with the whole head and chest; the people swing the weapon.
      const b = BONK[this.animal] ?? BONK_PLAIN;
      add('Spine02', rx(-b.lean * math.max(0, k)).mul(ry(this.right * b.turn * k)).mul(rz(-this.right * b.roll * math.max(0, k))));
      add('Spine01', ry(this.right * b.turn * 0.5 * k).mul(rx(-b.lean * 0.5 * math.max(0, k))));
      add('RightArm', rx(0.5 * math.max(0, k)));
    }
    if (this.gestT > 0) {
      this.gestT = math.max(0, this.gestT - dt);
      const g = GESTURE[this.animal];
      const p = 1 - this.gestT / GESTURE_SECONDS;
      // Out fast, back slowly.
      const k = smooth(p / 0.25) * (1 - smooth((p - 0.4) / 0.6));
      if (g && !input.dead) {
        add('Spine02', rx(-g.lean * k).mul(ry(this.right * g.turn * k)).mul(rz(this.right * g.roll * k)));
        add('Spine01', rx(-g.lean * 0.5 * k).mul(ry(this.right * g.turn * 0.4 * k)));
        add('Head', rx(g.head * k).mul(ry(-this.right * g.turn * 0.9 * k)));
        if (!s.human)
          for (const side of [-1, 1]) {
            const pre = side < 0 ? 'Left' : 'Right';
            add(`${pre}Arm` as BoneName, rx(g.push * k).mul(rz(side * g.out * k)));
          }
      }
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
    if (this.breakIn > 0 && this.held?.hinge) {
      this.breakIn -= dt;
      if (this.breakIn <= 0 && !input.dead) this.reload(BREAK_SECONDS);
    }
    if (this.reloadT > 0 && this.held?.hinge) {
      // Broken open and loaded (breakOpen): a glance down at the barrel.
      this.reloadT -= dt;
      add('Head', rx(-0.2 * math.sin(math.clamp(1 - this.reloadT / this.reloadLen, 0, 1) * math.pi)));
    } else if (this.reloadT > 0 && this.held?.nock) {
      // A crossbow is loaded by hand (loadBolt): only her eyes drop to it.
      this.reloadT -= dt;
      if (this.reloadT <= 0) this.loaded = true;
      add('Head', rx(-0.22 * math.sin(math.clamp(1 - this.reloadT / this.reloadLen, 0, 1) * math.pi)));
    } else if (this.reloadT > 0) {
      this.reloadT -= dt;
      const p = 1 - this.reloadT / this.reloadLen;
      const env = math.sin(math.clamp(p, 0, 1) * math.pi);
      for (const side of [-1, 1]) {
        const pre = side < 0 ? 'Left' : 'Right';
        // Both arms come in to the chest and fiddle.
        add(`${pre}Arm` as BoneName, rx(env * (0.9 + math.sin(p * 22) * 0.15)).mul(ry(-side * env * 0.5)));
        add(`${pre}ForeArm` as BoneName, ry(-side * env * 0.6));
      }
      // Flint reloads by feel, eyes up; the others look down at their hands.
      add('Head', rx(-env * (s.calm ? 0.08 : strut ? 0.2 : 0.35)));
    }

    if (this.cheerT > 0 && s.human) {
      this.cheerT -= dt;
      if (s.calm) this.nod(1 - this.cheerT / CHEER_SECONDS, add);
      else this.smug(1 - this.cheerT / CHEER_SECONDS, add);
    } else if (this.cheerT > 0) {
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
        if (s.human) {
          const fall = smooth((this.deathT - 0.28) / 0.5);
          const kneel = smooth(this.deathT / 0.3);
          // Violet stays curled on her side; Flint's legs slide out straight behind him.
          const straight = s.calm ? 0.95 : 0.5;
          add(`${pre}UpLeg` as BoneName, rx(w * (0.9 * kneel * (1 - fall * (s.calm ? 1 : 0.55)) + (side < 0 && !s.calm ? 0.25 : 0) * fall)));
          add(`${pre}Leg` as BoneName, rx(-w * 1.5 * kneel * (1 - fall * straight)));
          add(`${pre}Foot` as BoneName, rx(w * 0.5 * kneel));
          if (strut) {
            // Her arms fall loosely in front of her.
            pre_(`${pre}Arm` as BoneName, rx(w * (side < 0 ? 0.75 : 1.05) * fall));
            pre_(`${pre}ForeArm` as BoneName, rx(w * (side < 0 ? 0.8 : 0.45) * fall));
          }
          continue;
        }
        add(`${pre}UpLeg` as BoneName, rx(w * (this.animal === 'Chicken' ? 0.3 : 0.6) + twitch));
        add(`${pre}Leg` as BoneName, rx(-w * 0.1));
        add(`${pre}Arm` as BoneName, rz(side * w * 0.6));
      }
      add('Head', rx(-w * 0.3));
    }

    if (strut) {
      for (const name of ['Spine02', 'Spine01', 'Spine', 'neck', 'Head'] as const) {
        const now = (this.eased.get(name) ?? this.pose.get(name)!).Lerp(this.pose.get(name)!, 1 - math.exp(-24 * dt));
        this.eased.set(name, now);
        this.pose.set(name, now);
      }
      this.feet(dt, dir, speed, runs, g, standing, input.dead, cycle, stride);
    }
    this.stowed = false;
    if (mv?.clip && mv.clip.w > 0.001) {
      // A captured move takes over her whole body; walking the stage, her right arm keeps the rifle.
      const { id, t: ct, w } = mv.clip;
      const carry = id === 'catwalk' && this.held !== undefined;
      this.stowed = !carry && w > 0.2;
      const frames = decode(id);
      const f = math.clamp(ct * CLIP_RATE, 0, frames.size() - 1);
      const i = math.min(math.floor(f), frames.size() - 2);
      CLIP_BONES.forEach((name, b) => {
        if (carry && (name === 'RightShoulder' || name === 'RightArm' || name === 'RightForeArm' || name === 'RightHand')) return;
        this.pose.set(name, this.pose.get(name)!.Lerp(frames[i].bones[b].Lerp(frames[i + 1].bones[b], f - i), w));
      });
    }
    if (this.held) this.holdPose(this.held, dt, input.dead, rec, add);
    if (strut) {
      this.placeHand();
      this.limit(['LeftArm', 'LeftForeArm', 'LeftHand'], this.held?.hinge && this.reloadT > 0 ? 17 : 13, dt);
    }
    if (this.held?.hinge && this.weapon) this.placeFlare(this.held, this.weapon);
    if (this.animal === 'Celeste' || (this.viewmodel && this.fingers.size() > 0)) {
      // Closed on the grip and the stock; half open round a bolt or a flare, and at rest.
      const hold = this.held && !input.dead && !this.stowed ? this.wHold : 0;
      this.grasp.right = approach(this.grasp.right, lerp(0.15, lerp(1, 0.5, this.handOff), hold), 14, dt);
      this.grasp.left = approach(this.grasp.left, lerp(0.15, lerp(0.75, 0.5, this.leftOff), hold), 14, dt);
    } else if (this.fingers.size() > 0 && (s.calm || strut)) {
      // The gun stays in the right hand at all times; the left lets go when the hold does.
      const hold = this.held && !input.dead;
      const ease = strut ? 14 : 1000;
      this.grasp.right = approach(this.grasp.right, hold ? 1 : 0.25, ease, dt);
      this.grasp.left = approach(this.grasp.left, hold ? 0.25 + 0.6 * this.wHold : 0.25, ease, dt);
    }

    // The face is skinned across the neck and head, so tipping either bone up or down squashes
    // or stretches it. They only turn left and right.
    for (const name of ['neck', 'Head'] as const) {
      const [x, y, z] = this.pose.get(name)!.ToEulerAnglesYXZ();
      // Violet's face rides the head bone whole, so her head may nod and tilt too.
      if (s.human) this.pose.set(name, CFrame.fromEulerAnglesYXZ(math.clamp(x, -0.6, 0.55), math.clamp(y, -0.9, 0.9), math.clamp(z, -0.45, 0.45)));
      else this.pose.set(name, ry(math.clamp(y, -0.9, 0.9)));
    }

    // Write the pose.
    for (const [name, bone] of this.bones) {
      const r = this.rest.get(name)!;
      const d = this.pose.get(name)!;
      bone.Transform = r.Inverse().mul(d).mul(r);
    }
    for (const f of this.fingers) {
      const close = f.side < 0 ? this.grasp.left : this.grasp.right;
      f.bone.Transform = f.rest.Inverse().mul(rz(-f.side * this.right * FIST * close)).mul(f.rest);
    }
    if (!this.viewmodel) this.stepCoat(dt, v, yawRate);
    if (!this.viewmodel && this.tail.grown()) this.stepTail(dt, v, rootYaw);
    if (this.soft) this.jiggle.step(dt);
    else if (this.softOn) this.jiggle.rest();
    this.softOn = this.soft;
  }

  /**
   * Violet's own body language (style.human), on top of the shared gait: arrogant and annoyed.
   * A bladed stance with the weapon up, chin high; a hero's float and dive on the jetpack; knees
   * tucked on a jump; one knee down on a big landing; a baseball slide; a stagger on hard hits,
   * then an irritated shake of the head.
   */
  private humanLayers(
    dt: number,
    input: RigInput,
    move: Move,
    speed: number,
    v: Vector3,
    g: number,
    standing: number,
    add: (name: BoneName, cf: CFrame) => void,
  ): void {
    const t = this.time;
    const R = this.right;
    // The rifle goes up on her shoulder while an attitude idle plays, or for her taunt.
    const own = !this.viewmodel;
    const taunt = own && this.cheerT > 0;
    // In the air Celeste lowers the crossbow until she needs it.
    const aloft = own && this.animal === 'Celeste' && move === Move.Jet && this.reloadT <= 0;
    const relaxWant = taunt || aloft ? 1 : this.idle && RELAXED[this.idle] ? this.wIdle : 0;
    this.relax = approach(this.relax, this.sinceFire < 2 && !taunt ? 0 : relaxWant, taunt ? 7 : aloft && this.sinceFire >= 2 ? 9 : !own ? 4 : this.sinceFire < 0.3 ? 16 : 4.5, dt);
    const posing = !this.stowed && (this.emoteId === undefined || PEOPLE_ONLY[this.emoteId] === undefined) && ((this.emoteId !== undefined && EMOTE_FACE[this.emoteId] !== undefined) || (this.poseId !== undefined && EMOTE_FACE[this.poseId] !== undefined) || (this.emoteId === undefined && this.poseId === undefined && this.wMove > 0.05 && this.sling > 0.5));
    this.sling = input.dead ? approach(this.sling, 0, 10, dt) : approach(this.sling, math.max(this.relax, posing ? 1 : 0), this.sinceFire < 0.3 ? 16 : 6, dt);
    // Low ready on the run, unless she's just been shooting.
    const running = move === Move.Walk && speed > this.style.runSpeed * 0.6 && this.sinceFire > 1.2;
    this.lowReady = approach(this.lowReady, running ? 1 : 0, own ? 5 : 6, dt);

    // Chin up, chest out: she looks down on everyone. The head follows the aim a little more.
    const calm = input.dead ? 0 : 1 - this.wTumble;
    add('Spine01', rx(0.04 * calm));
    add('Head', rx((0.07 + this.aimPitch * 0.3) * calm));

    // Bladed stance with the weapon up: hips turned to the gun side, chest square to the aim,
    // weight a little forward. Her feet find the stance themselves (feet).
    const stance = standing * this.wHold * (1 - this.relax) * calm;
    if (stance > 0.01) {
      add('Hips', ry(-R * 0.3 * stance));
      add('Spine02', ry(R * 0.17 * stance));
      add('Spine01', ry(R * 0.1 * stance).mul(rx((own ? -0.07 : -0.06) * stance)));
      add('Head', rx(0.03 * stance).mul(rz(-R * 0.05 * stance)));
    }
    // Each shot goes through her: the gun shoulder gives and she leans back into it.
    if (own && !input.dead) {
      const kick = math.clamp(this.recoil.x * 6, -0.35, 1.5);
      add('Spine02', rx(0.06 * kick).mul(ry(-R * 0.08 * kick)));
      add('Head', rx(-0.03 * kick).mul(ry(R * 0.05 * kick)));
      this.settle = approach(this.settle, this.sinceFire < 1.2 && move === Move.Walk ? 1 : 0, this.sinceFire < 1.2 ? 10 : 3, dt);
      add('Spine02', rx(-0.08 * this.settle));
      add('Head', rx(0.05 * this.settle));
    }
    // Running: a little more forward lean, head level with the horizon.
    if (g > 0.01) {
      const run = math.clamp((speed - 8) / 14, 0, 1) * g;
      add('Spine02', rx((-0.1 - (own ? 0.2 * this.sprint : 0)) * run));
      add('Head', rx((0.06 + (own ? 0.16 * this.sprint : 0)) * run));
    }

    // Jetpack: hovering, a hero's float (one knee drawn up, the other leg hanging, toes
    // pointed); flying fast, legs together and trailing, one knee bent, chest lifted to aim.
    if (this.wJet > 0.01 && this.animal === 'Celeste') this.glide(this.wJet, speed, add);
    else if (this.wJet > 0.01) {
      const w = this.wJet;
      const trail = math.clamp(speed / 55, 0, 1);
      const hover = 1 - trail;
      const bob = math.sin(t * 2.2);
      add('LeftUpLeg', rx(w * (hover * (0.8 + bob * 0.06) - trail * 0.05)));
      add('LeftLeg', rx(-w * (hover * 1.3 + trail * 0.9)));
      add('LeftFoot', rx(-w * (0.35 + trail * 0.25)));
      add('RightUpLeg', rx(w * (hover * (0.12 - bob * 0.05) - trail * 0.1)));
      add('RightLeg', rx(-w * (hover * 0.25 + trail * 0.06)));
      add('RightFoot', rx(-w * (0.55 + trail * 0.2)));
      add('Spine01', rx(w * 0.28 * trail));
      add('Spine', rx(w * 0.18 * trail));
      add('Head', rx(w * 0.2 * trail));
    }

    // Jumping: knees tucked on the way up, legs reaching down for the ground on the way down.
    if (this.wAir > 0.01) {
      const w = this.wAir;
      const rising = math.clamp(v.Y / 30, 0, 1);
      const falling = math.clamp(-v.Y / 60, 0, 1);
      const pedal = math.sin(t * 6) * 0.12 * falling;
      add('LeftUpLeg', rx(w * (0.25 + 0.85 * rising + pedal)));
      add('LeftLeg', rx(-w * (0.45 + 1.2 * rising)));
      add('RightUpLeg', rx(w * (0.1 + 0.4 * rising - pedal)));
      add('RightLeg', rx(-w * (0.25 + 0.6 * rising)));
      add('LeftFoot', rx(-w * 0.3));
      add('RightFoot', rx(-w * 0.35));
    }

    // Sliding: leaning back, lead leg out straight, the other tucked under.
    if (this.wSlide > 0.01) {
      const w = this.wSlide;
      add('LeftUpLeg', rx(w * 1.25));
      add('LeftLeg', rx(-w * 0.1));
      add('LeftFoot', rx(w * 0.25));
      add('RightUpLeg', rx(w * 0.55));
      add('RightLeg', rx(-w * 1.75));
      add('Spine02', rx(-w * (own ? 0.34 : 0.3)));
      if (own) add('Spine01', rx(-w * 0.12));
      add('Head', rx(-w * 0.02));
    }

    // Blown off her feet: tucked into a roll.
    if (this.wTumble > 0.01) {
      const w = this.wTumble;
      for (const pre of ['Left', 'Right']) {
        add(`${pre}UpLeg` as BoneName, rx(w * 1.3));
        add(`${pre}Leg` as BoneName, rx(-w * 2.0));
      }
      add('Spine02', rx(-w * 0.4));
      add('Head', rx(-w * 0.3));
    }

    // Hero landing: down on the right knee, left foot planted ahead, then straight back up.
    if (this.heroT > 0) {
      this.heroT = math.max(0, this.heroT - dt);
      const p = 1 - this.heroT / (own ? HERO_LAND : 1);
      this.heroW = own ? smooth(p / 0.13) * (1 - smooth((p - 0.42) / 0.5)) : smooth(p / 0.08) * (1 - smooth((p - 0.5) / 0.4));
    } else this.heroW = 0;
    let cast = 0;
    if (this.castT > 0 && own && !input.dead) {
      this.castT = math.max(0, this.castT - dt);
      const p = 1 - this.castT / CAST_SECONDS;
      cast = smooth(p / 0.26) * (1 - smooth((p - 0.52) / 0.46));
      // Only kneels where she stands: anywhere else she would slide along on her knee.
      this.castDown = approach(this.castDown, move === Move.Walk && input.grounded && speed < 3 ? 1 : 0, 9, dt);
      this.castW = cast * this.castDown;
      this.heroW = math.max(this.heroW, this.castW);
      add('Spine02', rx(-0.3 * this.castW));
      add('Spine01', rx(-0.2 * this.castW));
      this.reachTo(this.castDown > 0.5 ? 'ground' : 'offer', cast);
      // Eyes down to the light, and up again as it opens.
      add('Head', rx((-0.35 * this.castDown - 0.05) * cast * (1 - smooth((p - 0.4) / 0.25))));
      add('Spine01', ry(R * 0.12 * cast));
    } else {
      this.castDown = 1;
      this.castW = 0;
    }
    if (this.heroW > 0.01) {
      const h = this.heroW;
      add('RightUpLeg', rx(h * 0.15));
      add('RightLeg', rx(-h * 1.6));
      add('RightFoot', rx(h * 0.75));
      add('LeftUpLeg', rx(h * 1.3));
      add('LeftLeg', rx(-h * 1.45));
      add('LeftFoot', rx(h * 0.15));
      add('Spine02', rx(-h * 0.35));
      add('Spine01', rx(-h * 0.1));
      add('Head', rx(h * 0.4));
      // The left fist down on the ground.
      if (cast === 0) {
        add('LeftArm', rz(h * 0.1));
        add('LeftForeArm', rx(h * 0.3));
      }
    }

    // A hard hit: she staggers back a step, then shakes it off with an irritated toss of her head.
    if (this.flinchT > 0) {
      const p = 1 - math.max(this.flinchT, 0) / FLINCH_SECONDS;
      const k = math.sin(math.min(p * 3, 1) * math.pi * 0.5) * (1 - smooth((p - 0.35) / 0.65));
      add('Spine02', rx(0.2 * k).mul(ry(this.flinchSide * 0.25 * k)));
      add('Head', rz(this.flinchSide * 0.2 * k).mul(rx(-0.12 * k)));
      if (this.flinchT - dt <= 0) this.shakeT = SHAKE_OFF;
    }
    if (this.shakeT > 0) {
      this.shakeT = math.max(0, this.shakeT - dt);
      const p = 1 - this.shakeT / SHAKE_OFF;
      const k = math.sin(p * math.pi);
      add('Head', ry(math.sin(p * TAU * 2.5) * 0.18 * k).mul(rx(0.12 * k)));
      add('neck', ry(math.sin(p * TAU * 2.5 - 0.6) * 0.1 * k));
      // A roll of the shoulders, like brushing it off.
      add('Spine', rz(math.sin(p * TAU) * 0.06 * k));
    }
  }

  /**
   * Flint's body language: calm and unimpressed, the opposite of Violet. He stands tall and still,
   * runs with level shoulders, hangs on the jetpack as if he were standing on a floor, steps off a
   * drop rather than leaping, rides a slide upright on one knee, and takes a hit by slowly turning
   * to look at whoever did it.
   */
  private calmLayers(
    dt: number,
    input: RigInput,
    move: Move,
    speed: number,
    v: Vector3,
    g: number,
    standing: number,
    add: (name: BoneName, cf: CFrame) => void,
  ): void {
    const t = this.time;
    const R = this.right;
    const relaxWant = this.idle && RELAXED[this.idle] ? this.wIdle : 0;
    // After a knockout the free hand comes off the weapon for the salute, even straight after firing.
    this.relax = approach(this.relax, this.cheerT > 0 ? 1 : this.sinceFire < 2 ? 0 : relaxWant, this.cheerT > 0 ? 7 : 3, dt);
    const running = move === Move.Walk && speed > this.style.runSpeed * 0.5 && this.sinceFire > 1.2;
    this.lowReady = approach(this.lowReady, running ? 1.15 : 0, 4, dt);

    // Tall and level, chin a touch down: he looks out from under his brow, not down his nose.
    const calm = input.dead ? 0 : 1 - this.wTumble;
    add('Spine01', rx(0.03 * calm));
    add('Head', rx((-0.05 + this.aimPitch * 0.3) * calm));

    // Weapon up: side on like a duelist, weight on the back foot, front leg nearly straight.
    const stance = standing * this.wHold * (1 - this.relax) * calm;
    if (stance > 0.01) {
      add('Hips', ry(-R * 0.4 * stance));
      add('Spine02', ry(R * 0.22 * stance));
      add('Spine01', ry(R * 0.14 * stance).mul(rx(0.03 * stance)));
      add('LeftUpLeg', rx(0.15 * stance));
      add('LeftLeg', rx(-0.08 * stance));
      add('LeftFoot', rx(-0.07 * stance));
      add('RightUpLeg', rx(-0.06 * stance));
      add('RightLeg', rx(-0.2 * stance));
      add('RightFoot', rx(0.26 * stance));
    }
    // Each shot goes through him: the gun shoulder gives, the head stays on the target. While the
    // shooting lasts he settles lower behind the weapon.
    if (!this.viewmodel && !input.dead) {
      const kick = math.clamp(this.recoil.x * 6, -0.35, 1.5);
      add('Spine02', rx(0.05 * kick).mul(ry(-R * 0.07 * kick)));
      add('Head', rx(-0.04 * kick).mul(ry(R * 0.05 * kick)));
      this.settle = approach(this.settle, this.sinceFire < 1.6 && move === Move.Walk ? 1 : 0, this.sinceFire < 1.6 ? 9 : 2.5, dt);
      if (this.settle > 0.01) {
        this.fold(this.settle * this.legLength * 0.06, add);
        add('Spine02', rx(-0.09 * this.settle));
        add('Head', rx(0.06 * this.settle));
      }
    }
    // Running: leaning into it from the ankles with a straight back, head still.
    if (g > 0.01) {
      const run = math.clamp((speed - 8) / 14, 0, 1) * g;
      add('Spine02', rx(-0.05 * run));
      add('Head', rx(0.07 * run));
    }

    // Jetpack: hovering, he stands in the air, one ankle behind the other; flying, straight as a
    // blade with the legs together.
    if (this.wJet > 0.01) {
      const w = this.wJet;
      const trail = math.clamp(speed / 55, 0, 1);
      const hover = 1 - trail;
      const drift = math.sin(t * 1.3) * 0.04;
      add('LeftUpLeg', rx(w * (hover * (0.1 + drift) - trail * 0.12)));
      add('LeftLeg', rx(-w * (hover * 0.12 + trail * 0.05)));
      add('LeftFoot', rx(-w * (0.35 + trail * 0.35)));
      add('RightUpLeg', rx(w * (hover * (0.16 - drift) - trail * 0.04)).mul(rz(-R * 0.07 * w)));
      add('RightLeg', rx(-w * (hover * 0.7 + trail * 0.22)));
      add('RightFoot', rx(-w * (0.45 + trail * 0.3)));
      add('Spine01', rx(w * 0.2 * trail));
      add('Spine', rx(w * 0.14 * trail));
      add('Head', rx(w * 0.22 * trail));
    }

    // In the air: one leg stepping down, the other left behind, as if off a kerb.
    if (this.wAir > 0.01) {
      const w = this.wAir;
      const rising = math.clamp(v.Y / 30, 0, 1);
      const falling = math.clamp(-v.Y / 60, 0, 1);
      add('LeftUpLeg', rx(w * (0.2 + 0.35 * rising + 0.1 * falling)));
      add('LeftLeg', rx(-w * (0.25 + 0.45 * rising)));
      add('RightUpLeg', rx(-w * (0.12 + 0.2 * falling)));
      add('RightLeg', rx(-w * (0.35 + 0.15 * rising)));
      add('LeftFoot', rx(-w * 0.15));
      add('RightFoot', rx(-w * 0.35));
    }

    // Sliding: upright on the trailing knee, the front boot planted ahead.
    if (this.wSlide > 0.01) {
      const w = this.wSlide;
      add('LeftUpLeg', rx(w * 1.25));
      add('LeftLeg', rx(-w * 1.0));
      add('LeftFoot', rx(-w * 0.08));
      add('RightUpLeg', rx(-w * 0.1));
      add('RightLeg', rx(-w * 1.55));
      add('RightFoot', rx(w * 0.1));
      add('Head', rx(-w * 0.04));
    }

    // Blown off his feet: legs loose, arms in, riding it out.
    if (this.wTumble > 0.01) {
      const w = this.wTumble;
      add('LeftUpLeg', rx(w * 0.9));
      add('LeftLeg', rx(-w * 1.5));
      add('RightUpLeg', rx(w * 0.5));
      add('RightLeg', rx(-w * 1.1));
      add('Spine02', rx(-w * 0.3));
      add('Head', rx(-w * 0.25));
    }

    // Big landing: both boots, feet apart, a deep fold with the head bowed, then he stands up
    // slowly and lifts his eyes last.
    if (this.heroT > 0) {
      this.heroT = math.max(0, this.heroT - dt);
      const p = 1 - this.heroT / CALM_LAND;
      this.heroW = smooth(p / 0.1) * (1 - smooth((p - 0.3) / 0.6));
      const eyes = smooth(p / 0.12) * (1 - smooth((p - 0.65) / 0.3));
      add('Head', rx(-0.3 * eyes));
    } else this.heroW = 0;
    if (this.heroW > 0.01) {
      const h = this.heroW;
      for (const side of [-1, 1]) {
        const pre = side < 0 ? 'Left' : 'Right';
        add(`${pre}UpLeg` as BoneName, rx(h * 0.86).mul(rz(side * R * 0.14 * h)));
        add(`${pre}Leg` as BoneName, rx(-h * 1.55));
        add(`${pre}Foot` as BoneName, rx(h * 0.69));
      }
      add('Spine02', rx(-h * 0.22));
    }

    // A hard hit barely moves him. Then he turns his head, slowly, to look at who did it.
    if (this.flinchT > 0) {
      const p = 1 - math.max(this.flinchT, 0) / FLINCH_SECONDS;
      const k = math.sin(math.min(p * 3, 1) * math.pi * 0.5) * (1 - smooth((p - 0.35) / 0.65));
      add('Spine02', rx(0.08 * k).mul(ry(this.flinchSide * 0.3 * k)));
      add('RightUpLeg', rx(-0.12 * k));
      add('RightFoot', rx(0.12 * k));
      if (this.flinchT - dt <= 0) this.shakeT = STARE;
    }
    if (this.shakeT > 0) {
      this.shakeT = math.max(0, this.shakeT - dt);
      const p = 1 - this.shakeT / STARE;
      const k = smooth(p / 0.3) * (1 - smooth((p - 0.7) / 0.3));
      add('neck', ry(-this.flinchSide * 0.22 * k));
      add('Head', ry(-this.flinchSide * 0.25 * k).mul(rx(-0.06 * k)));
    }
  }

  /**
   * Flint's free hand to one of its places (FLINT_HAND), by `w`; `open` straightens the elbow a
   * little. Idles play before the arms are lowered to rest (`early`), the rest after.
   */
  private freeHand(to: keyof typeof FLINT_HAND, w: number, open: number, early: boolean, add: (name: BoneName, cf: CFrame) => void): void {
    const [elev, fwd, up, bend] = FLINT_HAND[to];
    const arm = armAt(-1, elev, fwd, w, this.style.armDown);
    const fore = foreAt(-1, up, bend - open, w);
    if (early) {
      const a = rz(this.style.armDown);
      const f = rz(0.15).mul(rx(0.2));
      add('LeftArm', a.mul(arm).mul(a.Inverse()));
      add('LeftForeArm', f.mul(fore).mul(f.Inverse()));
    } else {
      add('LeftArm', arm);
      add('LeftForeArm', fore);
    }
  }

  /** Flint after a knockout: one slow nod, two fingers off the brow, and that's all they get. */
  private nod(p: number, add: (name: BoneName, cf: CFrame) => void): void {
    const env = math.clamp(math.min(p * 4, (1 - p) * 3.5), 0, 1);
    const up = smooth(p / 0.22) * (1 - smooth((p - 0.62) / 0.3));
    const off = smooth((p - 0.42) / 0.1) * (1 - smooth((p - 0.62) / 0.3));
    const dip = math.sin(math.clamp((p - 0.3) / 0.35, 0, 1) * math.pi);
    this.freeHand('brow', up, 0.6 * off, false, add);
    add('Head', rx(-0.2 * dip).mul(rz(0.05 * env)));
    add('Spine01', rx(-0.03 * dip));
  }

  /** Swing the coat's tails from the pose just worked out (only Flint has the bones). */
  private stepCoat(dt: number, v: Vector3, yawRate: number): void {
    const down = new Vector3(0, -1, 0);
    const swing = (cf: CFrame): [number, number] => {
      const d = cf.mul(down);
      return [math.atan2(-d.Z, -d.Y), math.asin(math.clamp(d.X, -1, 1))];
    };
    const hips = this.pose.get('Hips')!;
    const lt = this.pose.get('LeftUpLeg')!;
    const rt = this.pose.get('RightUpLeg')!;
    const [lx, lz] = swing(lt);
    const [rxA, rzA] = swing(rt);
    const [ls] = swing(lt.mul(this.pose.get('LeftLeg')!));
    const [rs] = swing(rt.mul(this.pose.get('RightLeg')!));
    // The body's own turn, without the mesh's fixed half turn (if any) on the root.
    const lean = this.body.Rotation.mul(this.restBody.Rotation.Inverse());
    const up = lean.mul(hips.Rotation).Inverse().mul(new Vector3(0, 1, 0));
    this.coat.step({
      dt,
      time: this.time,
      velocity: ry(this.yaw).Inverse().mul(v),
      pitch: math.atan2(-up.Z, up.Y),
      roll: math.atan2(up.X, up.Y),
      yawRate: math.clamp(yawRate, -12, 12) + (this.lastMove && dt > 0 ? this.turnRate(dt) : 0),
      thigh: [lx, rxA],
      thighZ: [lz, rzA],
      shin: [ls, rs],
      jet: this.wJet,
      slide: this.wSlide,
    });
  }
  /** Swing the ponytail (only Celeste has the bones) from where the head has just been put. */
  private stepTail(dt: number, v: Vector3, rootYaw: number): void {
    if (dt <= 0) return;
    const facing = ry(rootYaw);
    let back = facing.mul(this.body.Rotation);
    for (const name of ['Hips', 'Spine02', 'Spine01', 'Spine'] as const) back = back.mul(this.pose.get(name)!);
    const head = back.mul(this.pose.get('neck')!).mul(this.pose.get('Head')!);
    // The band's own bobbing and turning about, on top of the ground she covers. It stands well out
    // behind her, so a turn of the head throws it sideways.
    const out = 0.35 * this.mesh.Size.Y;
    const at = facing.mul(this.body.Position).add(head.mul(new Vector3(0, 0.5 * out, 0.6 * out)));
    const moved = this.bandAt ? at.sub(this.bandAt).div(dt) : Vector3.zero;
    this.bandAt = at;
    const own = moved.Magnitude > 30 ? moved.Unit.mul(30) : moved;
    this.tail.step({ dt, time: this.time, head, back, velocity: v.add(own) });
  }

  /** How fast an emote is turning the whole body round, so a spin flares the coat. */
  private turnRate(dt: number): number {
    const now = (this.lastMove?.yaw ?? 0) * this.wMove;
    const rate = math.clamp((now - this.moveYaw) / dt, -12, 12);
    this.moveYaw = now;
    return rate;
  }
  private moveYaw = 0;

  /** Violet after a knockout: a mocking laugh, a dismissive flick of her free hand. */
  private smug(p: number, add: (name: BoneName, cf: CFrame) => void): void {
    const env = math.clamp(math.min(p * 5, (1 - p) * 4), 0, 1);
    const flick = math.sin(math.clamp((p - 0.15) * 3, 0, 1) * math.pi);
    const laugh = math.abs(math.sin(p * TAU * 3)) * env;
    const R = this.right;
    // Rifle on her shoulder; the free hand comes up and flicks them away, twice.
    const again = math.sin(math.clamp((p - 0.42) * 3.6, 0, 1) * math.pi);
    this.reachTo('flick', env, rz(1.0 * math.max(flick, again)));
    add('Spine01', rx(0.12 * env + laugh * 0.04).mul(ry(R * 0.12 * env)));
    add('Head', rx(0.25 * env + laugh * 0.06).mul(rz(-0.12 * env)));
  }

  /** Where a captured move has taken the hips, in studs from where they stand, facing forward. */
  private clipHips(clip: { id: CapturedId; t: number; w: number }): Vector3 {
    const frames = decode(clip.id);
    const f = math.clamp(clip.t * CLIP_RATE, 0, frames.size() - 1);
    const i = math.min(math.floor(f), frames.size() - 2);
    return frames[i].hips.Lerp(frames[i + 1].hips, f - i).mul(this.mesh.Size.Y * clip.w);
  }

  /** Ask for Violet's free hand at one of its places (VIOLET_HAND) this frame. */
  private reachTo(to: string, w: number, turn = I): void {
    if (w <= 0.001) return;
    this.free.set(to, math.max(w, this.free.get(to) ?? 0));
    this.handTurn = this.handTurn.mul(I.Lerp(turn, math.min(w, 1)));
  }

  /**
   * Violet's left arm: the hand travels between hanging at her side, the weapon and its other
   * places, and the arm bends to follow it. (Blending whole arm poses instead swung it out stiff.)
   */
  private placeHand(): void {
    const R = this.right;
    const { rot, pos } = this.solve();
    const sh = pos.get('LeftArm');
    const up = rot.get('LeftShoulder');
    const hang = pos.get('LeftHand');
    const hangEl = pos.get('LeftForeArm');
    const chest = rot.get('Spine');
    const restSh = this.restPos.get('LeftArm');
    const restEl = this.restPos.get('LeftForeArm');
    const restHd = this.restPos.get('LeftHand');
    if (!sh || !up || !hang || !hangEl || !chest || !restSh || !restEl || !restHd) return;
    const H = this.mesh.Size.Y;
    const place = (v: [number, number, number]) => new Vector3(-R * v[0], v[1], -v[2]);
    let at = hang;
    let elbow = hangEl.sub(sh).add(chest.mul(new Vector3(-R * 0.02, 0, 0.05).mul(H))).Unit;
    let hand = this.pose.get('LeftHand')!;
    let asked = 0;
    const go = (to: Vector3, pole: Vector3, turn: CFrame, w: number) => {
      // Round the front of her rather than through her.
      const away = chest.mul(new Vector3(-R * 0.05, 0, -0.06).mul(H * math.sin(w * math.pi)));
      at = at.Lerp(to, w).add(away);
      // ...and never close past the shoulder, where the arm would have to flip over.
      const off = at.sub(sh);
      const near = H * 0.11;
      if (off.Magnitude < near) at = sh.add(across(off, chest.mul(new Vector3(0, 1, 0)), chest.mul(new Vector3(-R, 0, 0))).mul(math.sqrt(math.max(0, near * near - off.Y * off.Y)))).add(new Vector3(0, off.Y, 0));
      elbow = elbow.Lerp(pole, w);
      hand = hand.Lerp(turn, w);
      asked = math.max(asked, w);
    };
    if (this.support) go(this.support.at, chest.mul(new Vector3(-R * 0.2, -1, 0.05)).Lerp(chest.mul(new Vector3(-R, -0.1, 0.9)), this.support.back), rx(1.2), this.support.w);
    for (const [to, weight] of this.free) {
      const spot = VIOLET_HAND[to];
      const from = pos.get(spot.from);
      if (!from) continue;
      // Places on the head follow only its position, so a nod doesn't drag the hand about.
      const frame = spot.from === 'Head' ? chest : rot.get(spot.from)!;
      go(from.add(frame.mul(place(spot.at).mul(H))), chest.mul(place(spot.elbow)), spot.hand.mul(this.handTurn), smooth(weight));
    }
    if (asked < 0.001) return;
    const a = restEl.sub(restSh).Magnitude;
    const b = restHd.sub(restEl).Magnitude;
    const toward = at.sub(sh);
    const dist = math.clamp(toward.Magnitude, math.abs(a - b) + 0.25 * a, (a + b) * 0.995);
    const dir = toward.Unit;
    const x = (a * a - b * b + dist * dist) / (2 * dist);
    const h = math.sqrt(math.max(0, a * a - x * x));
    const u1 = dir.mul(x).add(across(elbow, dir, new Vector3(0, -1, 0)).mul(h)).Unit;
    const l1 = dir.mul(dist).sub(u1.mul(a)).Unit;
    const upper = arc(up.mul(restEl.sub(restSh).Unit), u1).mul(up);
    const lower = arc(upper.mul(restHd.sub(restEl).Unit), l1).mul(upper);
    // The first touch eases in from the hanging pose, which is nearly the same one.
    const w = smooth(asked * 5) * (1 - this.wDead);
    this.pose.set('LeftArm', this.pose.get('LeftArm')!.Lerp(up.Inverse().mul(upper), w));
    this.pose.set('LeftForeArm', this.pose.get('LeftForeArm')!.Lerp(upper.Inverse().mul(lower), w));
    this.pose.set('LeftHand', this.pose.get('LeftHand')!.Lerp(hand, w));
  }

  /** Violet's limbs turn no faster than a person could (`rate` radians a second), so nothing flicks. */
  private limit(names: BoneName[], rate: number, dt: number): void {
    for (const name of names) {
      const want = this.pose.get(name)!;
      const was = this.eased.get(name) ?? want;
      const [, angle] = was.Inverse().mul(want).ToAxisAngle();
      const now = angle > rate * dt ? was.Lerp(want, (rate * dt) / angle) : want;
      this.eased.set(name, now);
      this.pose.set(name, now);
    }
  }

  /**
   * Violet's feet. Each one is put somewhere on the ground and the leg bends to reach it: running,
   * a foot lands, stays put while she passes over it, peels off the toe and swings through;
   * standing, it steps to a new stance rather than sliding; on a slide the lead leg lies out along
   * the ground with the other tucked under.
   */
  private feet(dt: number, dir: Vector3, speed: number, runs: number, g: number, standing: number, dead: boolean, cycle: number, stride: (part: 'foot' | 'body', u: number, col: number) => number): void {
    const want = dead || this.wTumble > 0.05 ? 0 : 1;
    this.wFeet = approach(this.wFeet, want, want > 0 ? 9 : 20, dt);
    const w = this.wFeet * (1 - this.wJet) * (1 - this.wAir) * (1 - this.wMove);
    const R = this.right;
    const leg = this.legLength;
    const inv = this.body.Inverse();
    const facing = this.body.Rotation; // replaced below by the body's turn without its leans
    const flat = facing.mul(this.restBody.Rotation.Inverse()).mul(new Vector3(0, 0, -1));
    const turn = ry(yawOf(new Vector3(flat.X, 0, flat.Z)));
    const upright = inv.Rotation.mul(turn).mul(this.restBody.Rotation);
    const { rot, pos } = this.solve();
    const hips = rot.get('Hips');
    if (!hips) return;
    // How much of her weight the stance takes: weapon up, or relaxed on one leg.
    const ready = this.wHold * (1 - this.relax);
    const stagger = this.flinchT > 0 ? math.sin(math.min((1 - this.flinchT / FLINCH_SECONDS) * 2.5, 1) * math.pi * 0.5) : 0;
    const duty = 0.62 - 0.24 * runs;
    const reach = math.min((duty * this.strideNow) / 2, leg * (0.34 + 0.12 * runs));
    const walk = math.clamp(g / 0.3, 0, 1);
    for (const i of [0, 1]) {
      const pre = i === 0 ? 'Left' : 'Right';
      const side = i === 0 ? -R : R;
      const at = pos.get(`${pre}UpLeg` as BoneName);
      const hip0 = this.restPos.get(`${pre}UpLeg` as BoneName);
      const knee0 = this.restPos.get(`${pre}Leg` as BoneName);
      const ankle0 = this.restPos.get(`${pre}Foot` as BoneName);
      if (!at || !hip0 || !knee0 || !ankle0) return;

      // Standing: left foot leading, right foot back and turned out; relaxed, closer together.
      const to =
        i === 0
          ? new Vector3(side * leg * 0.03, 0, -leg * (0.13 * ready + 0.1 * this.relax))
          : new Vector3(side * leg * (0.05 * ready - 0.02 * this.relax), 0, leg * (0.15 * ready + 0.02 * this.relax + 0.26 * stagger));
      const was = this.stood[i];
      const now = was.Lerp(to, 1 - math.exp(-9 * dt));
      this.stood[i] = now;
      let x = now.X;
      let z = now.Z;
      let y = math.min(to.sub(now).Magnitude * 0.45, leg * 0.07); // a step, not a slide
      let pitch = 0; // toes up
      let out = side * R * (i === 0 ? 0.1 : 0.2 + 0.2 * ready);
      if (i === 0) pitch += 0.32 * this.toeTap;

      // Stepping.
      if (walk > 0.001) {
        const u = ((this.phase + (i === 0 ? 0 : math.pi) - math.pi / 2 + TAU * 2) / TAU) % 1;
        let along: number;
        let lift = 0;
        let tip = 0;
        const peel = 0.75; // how far the heel's up as the toe leaves
        const toe = leg * 0.13; // ankle to ball of the foot
        if (u < duty) {
          const k = u / duty;
          along = reach * (1 - 2 * k);
          tip = 0.22 * (1 - smooth(k / 0.16)) - peel * smooth((k - 0.55) / 0.45);
        } else {
          const k = (u - duty) / (1 - duty);
          // Through the air: carries on back a moment, comes through, and is already moving back as it lands.
          const m = (-2 * reach * (1 - duty)) / duty;
          const k2 = k * k;
          const k3 = k2 * k;
          along = (2 * k3 - 3 * k2 + 1) * -reach + (k3 - 2 * k2 + k) * m + (-2 * k3 + 3 * k2) * reach + (k3 - k2) * m;
          tip = -peel * (1 - smooth(k / 0.6)) + 0.22 * smooth((k - 0.5) / 0.5);
          lift = leg * (0.07 + 0.27 * runs) * math.sin(math.pi * k ** 0.8) ** 1.3;
        }
        lift += toe * math.sin(math.max(0, -tip));
        const n = math.min(g, 1);
        const d = dir.Magnitude > 1e-3 ? dir : new Vector3(0, 0, -1);
        // Feet land nearer the middle the faster she goes; a limp shortens the right one's step.
        const limp = i === 1 ? 1 - 0.4 * this.hurt : 1;
        const inward = -side * leg * (0.035 + 0.03 * runs) * math.abs(d.Z);
        x += (d.X * along * n * limp + inward - x) * walk;
        z += (d.Z * along * n * limp - z) * walk;
        y += (lift * n - y) * walk;
        pitch += (tip * n * (0.35 + 0.65 * math.abs(d.Z)) * (1 - 1.4 * smooth(d.Z / 0.6)) - pitch) * walk;
        out *= 1 - 0.7 * walk;
        // Going forwards, the captured stride.
        const k = walk * this.wStride;
        if (k > 0.001) {
          const H = this.mesh.Size.Y;
          const cu = cycle + (i === 0 ? 0 : 0.5);
          const own = H * lerp(lerp(this.gaits.walk.cycle, this.gaits.run.cycle, runs), this.gaits.sprint.cycle, this.sprint);
          const ahead = stride('foot', cu, 0) * H * math.min(this.strideNow / own, 1.25) * limp;
          const hip = this.restPos.get('Hips')!;
          x += (d.X * ahead + side * (stride('foot', cu, 3) * H - math.abs(ankle0.X - hip.X)) - x) * k;
          z += (d.Z * ahead - (ankle0.Z - hip.Z) - z) * k;
          y += (stride('foot', cu, 1) * H - y) * k;
          pitch += (stride('foot', cu, 2) - pitch) * k;
        }
      }
      // Sliding.
      if (this.wSlide > 0.001) {
        const k = smooth(this.wSlide);
        const sx = i === 0 ? side * leg * 0.02 : -side * leg * 0.1;
        const sz = i === 0 ? -leg * 0.96 : -leg * 0.3;
        x += (sx - x) * k;
        z += (sz - z) * k;
        y += ((i === 0 ? leg * 0.03 : leg * 0.04) - y) * k;
        pitch += ((i === 0 ? 0.75 : 0) - pitch) * k;
      }

      // Down on one knee: the right foot behind on its toes, the left planted ahead.
      if (this.heroW > 0.001) {
        const k = this.heroW;
        x += (side * leg * 0.05 - x) * k;
        z += ((i === 0 ? -leg * (0.3 + 0.02 * this.castW) : leg * (0.5 - 0.22 * this.castW)) - z) * k;
        // Room between the feet for her palm.
        x += side * (i === 0 ? leg * 0.12 : 0) * this.castW * k;
        y += ((i === 0 ? 0 : leg * 0.12) - y) * k;
        pitch += ((i === 0 ? 0 : -1.15) - pitch) * k;
      }

      const rest = this.restBody.mul(ankle0);
      const ground = rest.add(new Vector3(0, this.footOffset[i], 0));
      const target = new CFrame(this.restBody.Position).mul(turn).mul(ground.sub(this.restBody.Position).add(new Vector3(x, y, z)));
      const toward = inv.mul(target).sub(at);
      const a = this.thighLen;
      const b = this.shinLen;
      const dist = math.clamp(toward.Magnitude, math.abs(a - b) + 0.2 * a, (a + b) * 0.9985);
      const line = toward.Unit;
      const along = (a * a - b * b + dist * dist) / (2 * dist);
      const h = math.sqrt(math.max(0, a * a - along * along));
      const base = upright.mul(ry(-out));
      // Knees point where the toes do; the tucked one on a slide falls out to the side.
      const knee = new Vector3(i === 1 ? side * 1.5 * this.wSlide : 0, 0, -1);
      const bend = across(base.mul(knee), line, base.mul(new Vector3(0, 1, 0)));
      const u1 = line.mul(along).add(bend.mul(h)).Unit;
      const l1 = line.mul(dist).sub(u1.mul(a)).Unit;
      const upper = arc(base.mul(knee0.sub(hip0).Unit), u1).mul(base);
      const lower = arc(upper.mul(ankle0.sub(knee0).Unit), l1).mul(upper);
      const foot = base.mul(rx(pitch));
      const set = (name: BoneName, cf: CFrame) => this.pose.set(name, this.pose.get(name)!.Lerp(cf, w));
      set(`${pre}UpLeg` as BoneName, hips.Inverse().mul(upper));
      set(`${pre}Leg` as BoneName, upper.Inverse().mul(lower));
      set(`${pre}Foot` as BoneName, lower.Inverse().mul(foot));
    }
    this.limit(['LeftUpLeg', 'LeftLeg', 'LeftFoot', 'RightUpLeg', 'RightLeg', 'RightFoot'], lerp(19, 30, this.wStride * runs * walk * math.min(1, dir.Magnitude) ** 4), dt);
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
    const human = this.style.human === true;
    const seen = human && !this.style.calm && !this.viewmodel;
    const want = dead || (this.cheerT > 0 && !human) || this.wMove > 0.05 ? 0 : human ? 1 - this.relax : 1;
    this.wHold = approach(this.wHold, want, want > 0 ? (seen && this.sinceFire < 0.3 ? 14 : 8) : (this.style.calm || seen) && !dead ? 6 : 12, dt);
    const w = this.wHold;
    const R = this.right;
    const rifle = held.style === 'rifle';
    const low = human ? this.lowReady : 0;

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
    const swap = this.swapT > 0 ? math.sin((1 - this.swapT / 0.45) * math.pi) : 0;
    const load = held.nock ? this.loadBolt() : undefined;
    const reload = this.reloadT > 0 && !load && !held.hinge ? math.sin(math.clamp(1 - this.reloadT / this.reloadLen, 0, 1) * math.pi) : 0;
    // The people's handling, seen from outside (first person keeps its own): each shot drives the
    // weapon back into the shoulder and lifts the muzzle, and they reload in stages (changeMag).
    const own = human && !this.viewmodel;
    const violet = own && !this.style.calm;
    // A bonk: the weapon comes back, then shoves out butt-end across the front.
    const bonk = this.swing();
    const snap = own ? math.clamp(rec * 6, -0.35, 1.5) * (violet ? 1.15 : 1) : 0;
    const crack = held.hinge && this.reloadT > 0 ? this.breakOpen() : undefined;
    const mag = crack ?? (own && !held.nock ? this.changeMag() : undefined);
    const turn = chest.Rotation
      .mul(rx(this.aimPitch * 0.75 + rec * 0.02 + snap * 0.11 - swap * 0.9 + (load ? load.dip * 0.16 - load.pull * 0.05 : 0) + (mag ? mag.tilt * 0.4 : reload * 0.35)))
      .mul(
        this.viewmodel
          ? rifle
            ? ry(R * 0.2)
            : I
          : human
            ? // A soldier's hold: the barrel straight along the aim, dipped to low ready on the run.
              rx(-(rifle ? (violet ? 0.42 : 0.55) : 0.45) * low).mul(ry(R * (rifle ? 0.04 + (violet ? 0.5 * low : 0) : 0)))
            : rifle
              ? // Turned in across the body at rest; brought round onto the aim line while firing (5.09).
                ry(R * (0.55 - 0.4 * math.clamp(1.5 - this.sinceFire, 0, 1))).mul(rx(-0.1))
              : I,
      )
      .mul(rz(R * (load ? -load.dip * 0.3 : mag ? mag.tilt * 0.75 : reload * 0.6)))
      .mul(ry(R * 0.9 * bonk).mul(rx(0.35 * bonk)))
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
      : human
        ? rifle
          ? // Shouldered: the grip just in front of the right shoulder pocket, sights near the eye.
            new Vector3(R * half * 0.62, -reach * (0.03 + (violet ? 0.34 : 0.2) * low), ahead - reach * (0.16 + 0.04 * low))
          : // Pistol in both hands, arms out in front (isosceles), lower on the run.
            new Vector3(R * half * 0.12, -reach * (0.1 + 0.15 * low), ahead - reach * (0.78 - 0.3 * low))
        : rifle
          ? new Vector3(R * half * HOLD_SIDE.rifle, -reach * HOLD_DROP.rifle, ahead - reach * HOLD_OUT.rifle)
          : new Vector3(R * half * HOLD_SIDE.pistol, -reach * HOLD_DROP.pistol, ahead - reach * HOLD_OUT.pistol);
    let at = mid.add(chest.Rotation.mul(startAt)).add(chest.Rotation.mul(new Vector3(0, -swap * reach * 0.3 - (mag ? mag.tilt * reach * 0.2 + mag.knock * reach * 0.03 : 0), rec * 0.03 + snap * reach * 0.07)))
      .add(chest.Rotation.mul(new Vector3(-R * half * 0.5 * bonk, reach * 0.18 * math.abs(bonk), -reach * 0.5 * bonk)));
    // The flare pistol comes in to her chest to be loaded.
    if (crack) at = at.add(chest.Rotation.mul(new Vector3(0, reach * 0.06, reach * 0.3).mul(crack.tilt)));
    // Loading a bolt, the crossbow comes down off the shoulder to where she can see the groove.
    if (load && own) at = at.add(chest.Rotation.mul(new Vector3(-R * half * 0.3, -reach * 0.24, -reach * 0.1).mul(load.dip)));
    let W = new CFrame(at).mul(turn).mul(new CFrame(held.grip.mul(-1)));
    // Pull the weapon toward any shoulder that can't reach its hold.
    // Reloading, the support hand goes to the magazine (Violet), or toward the grip.
    const supportAt = held.support.Lerp(
      crack
        ? crack.hand
        : human
        ? new Vector3(held.grip.X, held.grip.Y - held.length * 0.06, held.grip.Z + held.length * 0.14)
        : new Vector3(held.grip.X, held.length * 0.15, 0),
      mag ? mag.reach : reload,
    );
    // The spare magazine comes off his belt, on the left hip; Celeste's flares out of the bag on hers.
    const hips = pos.get('Hips');
    const belt = hips ? hips.add(rot.get('Hips')!.mul(crack ? new Vector3(-R * 0.112, 0.028, -0.035).mul(this.mesh.Size.Y) : new Vector3(-R * half * 1.15, reach * 0.12, this.front * 0.75))) : undefined;
    // The quiver rides on the right hip. Her right hand leaves the grip for it, while the left keeps hold of the crossbow.
    const quiver = hips ? hips.add(rot.get('Hips')!.mul(new Vector3(R * 0.13, 0.088, 0.022).mul(this.mesh.Size.Y))) : undefined;
    const loading = load !== undefined && quiver !== undefined && load.away > 0.001 && w > 0.5;
    for (let k = 0; k < 6; k++) {
      let shift = Vector3.zero;
      for (const [side, point] of [[right, held.grip], [left, supportAt]] as const) {
        const target = W.mul(point);
        const off = target.sub(side.sh);
        const over = off.Magnitude - (side.a + side.b) * 0.96;
        if (over > 0) shift = shift.sub(off.Unit.mul(over));
      }
      if (shift.Magnitude < 1e-3) break;
      at = at.add(shift.mul(0.6));
      // ...but never back into the body: the arms stretch for it instead.
      const rel = chest.Rotation.Inverse().mul(at.sub(mid));
      if (rel.Z > ahead) at = mid.add(chest.Rotation.mul(new Vector3(rel.X, rel.Y, ahead)));
      W = new CFrame(at).mul(turn).mul(new CFrame(held.grip.mul(-1)));
    }

    if (violet && this.sling > 0.001 && !dead) {
      // Bored: the rifle tips up and back to rest on her shoulder, the hand in front of it. A
      // pistol just hangs at her side.
      const k = smooth(this.sling);
      // Celeste is no gunslinger: hers is lowered at her side.
      const up = rifle && this.animal !== 'Celeste';
      const hand = right.sh.add(chest.Rotation.mul(up ? new Vector3(R * reach * 0.1, -reach * 0.42, -reach * 0.36) : new Vector3(R * reach * 0.16, -reach * 0.93, -reach * 0.12)));
      const rest = chest.Rotation.mul(up ? ry(-R * 0.1).mul(rx(2.15)) : rx(-1.15)).mul(ry(math.pi));
      // It swings round in front of her rather than through her.
      at = at.Lerp(hand, k).add(chest.Rotation.mul(new Vector3(0, 0, -reach * 0.22 * math.sin(k * math.pi))));
      W = new CFrame(at).mul(turn.Rotation.Lerp(rest, k)).mul(new CFrame(held.grip.mul(-1)));
    }

    // Two-bone reach for each arm. Elbows point down, out and a little back. The right hand goes
    // first; the weapon then sits wherever it got to, and the left hand reaches for the barrel.
    const fwd = new Vector3(0, 0, -1);
    for (const pre of ['Right', 'Left'] as const) {
      const side = pre === 'Right' ? 1 : -1;
      const gripAt = W.mul(held.grip);
      const nocked = held.slack ? W.mul(held.slack.Lerp(held.nock!, load ? load.draw : 1)) : held.nock ? W.mul(held.nock.add(new Vector3(0, 0, -(load ? load.pull : 0) * held.length * 0.12))) : gripAt;
      // Her wrist stops a hand short of the string, above it and behind; on the way over from the quiver
      // it goes round the outside of the stock, not under it.
      const tall = this.mesh.Size.Y;
      const pinch = held.slack ? W.Rotation.mul(new Vector3(-R * 0.03, 0.05, -0.05).mul(tall)) : Vector3.zero;
      // Up close, the palm is on the grip and under the stock, so the wrist stops short of them.
      const near = this.viewmodel && human;
      const [ahd, top, lft] = [W.Rotation.mul(new Vector3(0, 0, 1)), W.Rotation.mul(Y), W.Rotation.mul(new Vector3(R, 0, 0))];
      const under = pre === 'Left' && rifle;
      const points = under ? ahd.mul(0.55).sub(lft.mul(0.83)) : ahd;
      const short = near ? (under ? points.mul(-0.045).sub(top.mul(0.02)) : ahd.mul(-0.045).add(lft.mul(pre === 'Right' ? -0.014 : 0.03))).mul(tall) : Vector3.zero;
      // Loading a flare up close: it goes in off her fingertips, then her palm lifts the barrel shut.
      let feed: { points: Vector3; back: Vector3; short: Vector3 } | undefined;
      if (near && crack && pre === 'Left') {
        const shut = smooth((crack.p - 0.65) / 0.08);
        const into = W.Rotation.mul(rx(crack.open)).mul(new Vector3(0, 0, 1)).mul(0.75).sub(lft.mul(0.65)).Unit;
        const lifts = ahd.mul(0.55).sub(lft.mul(0.83));
        feed = {
          points: into.Lerp(lifts, shut).Unit,
          back: lft.mul(0.6).add(top.mul(0.8)).Lerp(top.mul(-1).add(lft.mul(0.3)), shut),
          short: into.mul(-0.08).Lerp(lifts.mul(-0.045).sub(top.mul(0.025)), shut),
        };
      }
      const over = loading && held.slack ? chest.Rotation.mul(new Vector3(R * 0.09, 0.015, -0.03).mul(tall * 4 * load!.hip * (1 - load!.hip) * load!.nock)) : Vector3.zero;
      const onGrip = gripAt.add(short);
      const onStock = W.mul(supportAt).add(short.mul(mag ? 1 - mag.reach : 1)).add(feed ? feed.short.mul(crack!.reach * tall) : Vector3.zero);
      let target = pre === 'Right' ? (loading ? onGrip.Lerp(nocked.add(pinch), load!.nock).Lerp(near ? quiver!.add(new Vector3(R * 0.06, -0.14, 0.1).mul(tall)) : quiver!, load!.hip).add(over) : onGrip) : mag && belt ? onStock.Lerp(near ? left.sh.add(new Vector3(-R * 0.05, -0.185, -0.12).mul(tall)) : belt, mag.belt) : onStock;
      const limb = pre === 'Right' ? right : left;
      if (own && !rifle && pre === 'Left') {
        // The target is where the palm goes: the wrist stops a palm short of it, under the grip.
        const back = limb.sh.sub(target);
        if (back.Magnitude > 1e-3) target = target.add(back.Unit.mul(reach * PALM)).add(new Vector3(0, -reach * 0.04, 0));
      }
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
      if (!this.viewmodel && !human && swing > ARM_SWING) {
        const axis = restDir.Cross(dir);
        if (axis.Magnitude > 1e-4) dir = CFrame.fromAxisAngle(axis.Unit, ARM_SWING).mul(restDir);
      }
      const dist = math.clamp(toward.Magnitude, math.abs(limb.a - limb.b) + 1e-3, (limb.a + limb.b) * 0.999);
      const x = (limb.a * limb.a - limb.b * limb.b + dist * dist) / (2 * dist);
      const h = math.sqrt(math.max(0, limb.a * limb.a - x * x));
      // A soldier's elbows: the trigger arm's out to the side, the support arm's tucked under.
      const bend = human
        ? across(
            pre === 'Right'
              ? near
                ? new Vector3(R * 0.45, -1, 0.3)
                : new Vector3(R * (rifle ? 0.95 : 0.5), rifle ? -0.55 : -1, 0.15)
              : new Vector3(-R * (rifle ? 0.2 : 0.5), -1, 0.05),
            dir,
            new Vector3(0, -1, 0),
          )
        : across(new Vector3(side * R * 0.7, -1, 0.4), dir, new Vector3(0, -1, 0));
      const elbow = limb.sh.add(dir.mul(x)).add(bend.mul(h));
      const hand = limb.sh.add(dir.mul(dist));
      // The weapon follows the right hand to wherever it could reach.
      if (pre === 'Right' && !loading) W = new CFrame(hand.sub(target)).mul(W);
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
      if (violet && pre === 'Left') {
        // Her left arm is placed last of all, with the free hand's other places (placeHand).
        // At her bag, the elbow points back and out.
        this.support = { at: target, w: smooth(w), back: crack ? crack.belt : 0 };
        continue;
      }
      // Violet's trigger hand stays on the weapon while it rests on her shoulder.
      const k = violet ? math.min(1, w + this.sling) : w;
      this.pose.set(armName, this.pose.get(armName)!.Lerp(up.Inverse().mul(upperRot), k));
      this.pose.set(foreName, this.pose.get(foreName)!.Lerp(upperRot.Inverse().mul(lowerRot), k));
      if (human && !dead) {
        // Palms turn in to the weapon and the fingers close on it.
        const handName = `${pre}Hand` as BoneName;
        this.pose.set(handName, this.pose.get(handName)!.Lerp(rx(pre === 'Right' ? 1 : 1.2), k));
        if (near) {
          const away = pre === 'Right' ? (loading ? load!.away : 0) : mag ? mag.reach : 0;
          const back = under ? top.mul(-1) : pre === 'Right' ? lft.mul(-1) : lft;
          const grips = CFrame.fromMatrix(Vector3.zero, points.mul(pre === 'Right' ? R : -R), back);
          this.pose.set(handName, this.pose.get(handName)!.Lerp(lowerRot.Inverse().mul(grips), k * (1 - away)));
          if (feed) {
            const feeds = CFrame.fromMatrix(Vector3.zero, feed.points.mul(-R), feed.back);
            this.pose.set(handName, this.pose.get(handName)!.Lerp(lowerRot.Inverse().mul(feeds), k * crack!.reach));
          }
        }
        if (loading && pre === 'Right') {
          // Fingers down into the quiver, however the forearm comes to it.
          const reachIn = arc(lowerRot.mul(l0), rot.get('Hips')!.mul(new Vector3(R * 0.12, -1, 0.05).Unit)).mul(lowerRot);
          this.pose.set(handName, this.pose.get(handName)!.Lerp(lowerRot.Inverse().mul(reachIn), 0.85 * load!.hip * k));
          if (held.slack) {
            // ...and fingertips to the string.
            const lay = arc(lowerRot.mul(l0), pinch.mul(-1).Unit).mul(lowerRot);
            this.pose.set(handName, this.pose.get(handName)!.Lerp(lowerRot.Inverse().mul(lay), 0.9 * load!.nock * (1 - load!.hip) * k));
          }
        }
      }
    }

    if (violet) this.limit(['RightArm', 'RightForeArm', 'RightHand'], 13, dt);
    // Keep the weapon in the right hand, wherever the arms are now.
    const final = this.solve();
    const handRot = final.rot.get('RightHand');
    const handPos = final.pos.get('RightHand');
    if (!handRot || !handPos) {
      this.weapon = W;
      return;
    }
    const hand = new CFrame(handPos).mul(handRot);
    this.placeBolt(held, W, handRot, handPos, load);
    if ((w > 0.99 && !loading) || !this.inHand) this.inHand = hand.Inverse().mul(W);
    if (own && (violet || !dead)) {
      // Lowered, it's carried by the grip at the side, muzzle forward and down.
      const hang = final.rot.get('Spine')!.Rotation.mul(ry(-R * 0.12)).mul(rx(-0.95)).mul(ry(math.pi));
      const carried = new CFrame(handPos).mul(hang.Lerp(W.Rotation, smooth(math.min(1, w + this.sling)))).mul(new CFrame(held.grip.mul(-1)));
      // With her right hand off it, it stays with the left.
      this.weapon = loading ? carried.Lerp(W, smooth(load!.away)) : carried;
      this.placeBolt(held, this.weapon, handRot, handPos, load);
      return;
    }
    this.weapon = w > 0.99 ? W : hand.mul(this.inHand);
  }

  /** Celeste's take-off: when it starts, how far through it she is, and what cuts it short. */
  private takeOff(dt: number, move: Move, input: RigInput): void {
    const now = this.time;
    const from = this.landed && now - this.groundedAt < FROM_GROUND;
    if (move === Move.Jet) {
      if (from && this.riseT <= 0 && !input.dead) {
        // Every time, unless she is in the middle of shooting.
        this.twirls = this.sinceFire > 0.3;
        this.riseT = RISE_SECONDS;
      }
      this.landed = false;
    } else if (input.grounded) {
      this.groundedAt = now;
      this.landed = true;
    }
    const flying = move === Move.Jet || move === Move.Air;
    if (this.riseT > 0 && (!flying || input.dead || this.tumbleT > 0)) this.riseT = 0;
    if (this.sinceFire < 0.3) this.twirls = false;
    if (this.riseT <= 0) {
      this.gather = approach(this.gather, 0, 12, dt);
      this.stretch = approach(this.stretch, 0, 7, dt);
    } else {
      this.riseT = math.max(0, this.riseT - dt);
      const p = 1 - this.riseT / RISE_SECONDS;
      this.gather = smooth(p / 0.09) * (1 - smooth((p - 0.13) / 0.15));
      this.stretch = smooth((p - 0.13) / 0.2) * (1 - smooth((p - 0.6) / 0.4));
      if (this.twirls) {
        // Quick out of the gather, slowing as she opens up at the top.
        const q = math.clamp((p - 0.14) / 0.74, 0, 1);
        this.twirl = this.right * TAU * (1 - (1 - q) ** 2.4) * smooth(q * 5);
        return;
      }
    }
    // Straight ahead again by the shortest way, at once if she has to shoot.
    this.twirl = approach(angleDiff(this.twirl, 0), 0, this.sinceFire < 0.3 ? 24 : 10, dt);
  }

  /** How Celeste flies: tall and still, one foot drawn up to the other knee, her free hand easy at her side. */
  private glide(w: number, speed: number, add: (name: BoneName, cf: CFrame) => void): void {
    const t = this.time;
    const R = this.right;
    const trail = smooth((speed - 12) / 45);
    const hover = (1 - trail) * (1 - this.gather);
    const g = this.gather;
    const up = this.stretch * (1 - g);
    const float = math.sin(t * 1.7);
    // The gather: knees up under her. Then the left foot slides up beside the right knee.
    add('LeftUpLeg', rx(g * 1.15 + w * (hover * (0.55 + 0.04 * float + 0.5 * up) - trail * 0.08)).mul(rz(-R * 0.16 * w * (hover + up))));
    add('LeftLeg', rx(-g * 1.95 - w * (hover * (1.05 + 0.65 * up) + trail * 0.32)));
    add('LeftFoot', rx(g * 0.6 - w * (hover + trail) * 0.6));
    add('RightUpLeg', rx(g * 0.95 + w * (hover * (0.06 - 0.03 * float) - trail * 0.12 - 0.06 * up)));
    add('RightLeg', rx(-g * 1.75 - w * (hover * 0.14 * (1 - up) + trail * 0.05)));
    add('RightFoot', rx(g * 0.6 - w * (hover + trail) * 0.72));
    add('Spine02', rx(-0.45 * g + w * 0.05 * up));
    add('Spine01', rx(w * (0.26 * trail + 0.1 * up)));
    add('Spine', rx(w * (0.17 * trail + 0.08 * up)).mul(rz(0.015 * float * hover)));
    add('Head', rx(w * (0.2 * trail + 0.14 * up - 0.2 * g)));
    // Her free hand stays low beside her. Flying fast it trails behind.
    const free = w * smooth(this.relax);
    this.reachTo('side', free, rz(0.05 * float));
    this.reachTo('trail', free * trail);
  }

  /**
   * Loading the crossbow: it dips (dip), her right hand leaves the grip (away), goes to the quiver on
   * her hip (hip), brings a bolt up and lays it in the groove (nock), draws the string back with it
   * (pull) and takes the grip again.
   */
  private loadBolt(): { dip: number; away: number; hip: number; nock: number; pull: number; draw: number; got: boolean; laid: boolean } | undefined {
    if (this.reloadT <= 0) return undefined;
    const p = math.clamp(1 - this.reloadT / this.reloadLen, 0, 1);
    const on = (a: number, b: number, c: number, d: number) => smooth((p - a) / (b - a)) * (1 - smooth((p - c) / (d - c)));
    return { dip: on(0, 0.2, 0.8, 1), away: on(0, 0.08, 0.9, 1), hip: on(0, 0.24, 0.32, 0.56), nock: on(0.2, 0.4, 0.8, 0.98), pull: on(0.6, 0.74, 0.76, 0.84), draw: smooth((p - 0.6) / 0.17), got: p > 0.28, laid: p > 0.6 };
  }

  /** The bolt is in her hand from the quiver to the groove, and in the groove until it is fired. */
  private placeBolt(held: HeldWeapon, W: CFrame, handRot: CFrame, handPos: Vector3, load: ReturnType<AnimalRig['loadBolt']>): void {
    this.bolt = undefined;
    this.handOff = load?.away ?? 0;
    if (!held.nock || this.stowed) return;
    if (held.slack) {
      // Shot, the string springs forward and hums; loading, it comes back with the bolt.
      const hum = this.sinceFire < 0.3 ? 0.08 * math.exp(-this.sinceFire * 14) * math.sin(this.sinceFire * 90) : 0;
      this.string = held.slack.Lerp(held.nock, load ? (load.laid ? load.draw : 0) : this.loaded ? 1 : 0).add(new Vector3(0, 0, hum * held.length));
    } else this.string = undefined;
    const seat = W.mul(new CFrame(this.string ?? held.nock));
    if (load?.laid || (!load && this.loaded)) this.bolt = seat;
    else if (load?.got) {
      // Out of the quiver, then turned to lie along the groove.
      const k = smooth(load.nock) * (1 - load.hip);
      // Celeste's are tip up in the quiver: she has it just under the tip, and it hangs from her fingers
      // until it is down on the rail.
      const up = held.slack !== undefined;
      const lie = rx(up ? -math.pi / 2 : math.pi / 2).Lerp(seat.Rotation, k);
      const tips = handPos.add(handRot.mul(new Vector3(this.right * 0.08 * this.mesh.Size.Y, 0, 0)));
      const from = up ? tips.sub(lie.mul(new Vector3(0, 0, held.length * (0.42 - 0.36 * k)))) : handPos;
      // It settles into the groove only as her fingers get there.
      const near = up ? smooth(1 - (tips.sub(seat.Position).Magnitude / this.mesh.Size.Y - 0.02) / 0.1) * k : k ** 4;
      this.bolt = new CFrame(from.Lerp(seat.Position, near)).mul(lie);
    }
  }

  /**
   * Loading the flare pistol: it comes in and tips over (tilt), the barrel drops on its hinge (open)
   * and the spent flare jumps out. Her left hand goes to her bag (belt), brings a fresh flare to the
   * barrel (hand), slides it in (out) and pushes the barrel up until it clicks shut (knock).
   */
  private breakOpen(): { tilt: number; reach: number; belt: number; knock: number; open: number; hand: Vector3; out: number; p: number } {
    const { pin, seat } = this.held!.hinge!;
    const L = this.held!.length;
    const p = math.clamp(1 - this.reloadT / this.reloadLen, 0, 1);
    const on = (a: number, b: number, c: number, d: number) => smooth((p - a) / (b - a)) * (1 - smooth((p - c) / (d - c)));
    // It falls open past its stop and settles.
    const open = BREAK_OPEN * (on(0.05, 0.15, 0.72, 0.8) + 0.12 * math.sin(math.clamp((p - 0.13) / 0.12, 0, 1) * math.pi));
    const out = L * 0.34 * (1 - smooth((p - 0.55) / 0.1));
    const swung = (v: Vector3) => new CFrame(pin).mul(rx(open)).mul(v.sub(pin));
    const behind = swung(seat.add(new Vector3(0, 0, -out - L * 0.12)));
    const under = swung(new Vector3(this.right * -L * 0.06, pin.Y - L * 0.02, L * 0.2));
    return {
      tilt: on(0, 0.14, 0.78, 1),
      reach: on(0.04, 0.18, 0.84, 1),
      belt: on(0.1, 0.27, 0.35, 0.53),
      knock: 1.4 * on(0.76, 0.79, 0.8, 0.88),
      open,
      hand: behind.Lerp(under, smooth((p - 0.65) / 0.08)),
      out,
      p,
    };
  }

  /** The barrel's swing, the fresh flare from her bag to the barrel, and the spent one tumbling away. */
  private placeFlare(held: HeldWeapon, W: CFrame): void {
    const crack = this.reloadT > 0 ? this.breakOpen() : undefined;
    this.leftOff = crack?.reach ?? 0;
    if (!held.hinge || !crack) {
      this.broken = undefined;
      this.ejected = undefined;
      return;
    }
    const { pin, seat } = held.hinge;
    const L = held.length;
    const p = crack.p;
    const barrel = W.mul(new CFrame(pin)).mul(rx(crack.open)).mul(new CFrame(seat.sub(pin)));
    let fresh: CFrame | undefined;
    if (p > 0.3) {
      const k = smooth((p - 0.48) / 0.07);
      // In her fingers, a palm's length past the wrist.
      const { rot, pos } = this.solve();
      const along = this.restPos.get('LeftHand')!.sub(this.restPos.get('LeftForeArm')!).Unit;
      const palm = pos.get('LeftHand')!.add(rot.get('LeftHand')!.mul(along).mul(this.mesh.Size.Y * (this.viewmodel ? 0.08 : 0.05)));
      const inPalm = new CFrame(palm).mul(barrel.Rotation).mul(new CFrame(0, 0, L * 0.06));
      fresh = inPalm.Lerp(barrel.mul(new CFrame(0, 0, -crack.out)), k);
    }
    let spent: CFrame | undefined;
    if (p < 0.13) spent = barrel;
    else {
      // Out of the back of the barrel, up and off to her right.
      const s = (p - 0.13) * this.reloadLen;
      this.ejected ??= barrel.Position;
      if (s < 0.5) spent = new CFrame(this.ejected.add(new Vector3(this.right * 6 * s, 8 * s - 24 * s * s, -1.5 * s).mul(L * 0.5))).mul(barrel.Rotation).mul(rx(-s * 16));
    }
    this.broken = { open: crack.open, fresh, spent };
  }

  /**
   * Where Flint is in a reload: the weapon tips over and drops to his chest (tilt), the left hand
   * goes to the magazine (reach), takes it down to his belt and brings a fresh one back (belt),
   * knocks it home (knock), and the weapon comes back up to the shoulder.
   */
  private changeMag(): { tilt: number; reach: number; belt: number; knock: number } {
    if (this.reloadT <= 0) return { tilt: 0, reach: 0, belt: 0, knock: 0 };
    const p = math.clamp(1 - this.reloadT / this.reloadLen, 0, 1);
    const on = (a: number, b: number, c: number, d: number) => smooth((p - a) / (b - a)) * (1 - smooth((p - c) / (d - c)));
    // Violet is quicker and crosser about it: whips the old one out, slaps the new one home hard.
    if (!this.style.calm) return { tilt: on(0, 0.12, 0.74, 0.94), reach: on(0.02, 0.15, 0.78, 0.93), belt: on(0.2, 0.34, 0.44, 0.58), knock: 1.9 * on(0.6, 0.64, 0.645, 0.76) - on(0.16, 0.2, 0.21, 0.28) };
    return { tilt: on(0, 0.16, 0.78, 0.97), reach: on(0.04, 0.2, 0.8, 0.95), belt: on(0.24, 0.42, 0.5, 0.66), knock: on(0.66, 0.7, 0.71, 0.8) - on(0.2, 0.24, 0.25, 0.32) };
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
    } else if (idle === 'hip') {
      // Violet's stance from her sheet: left hand on her hip with the elbow out, weight on the
      // right leg, left knee eased, chin up, a slow look round at nobody worth looking at.
      const ease = smooth(math.min(p, 1 - p) * 4.5) * k;
      const late = smooth((p - 0.05) * 4) * smooth((1 - p) * 4.5) * k;
      const look = math.sin(math.clamp((p - 0.25) / 0.6, 0, 1) * TAU) * k;
      this.reachTo('hip', late);
      add('Hips', rz(-R * 0.1 * ease));
      add('Spine01', rz(R * 0.07 * ease).mul(ry(-R * 0.06 * ease)));
      add('neck', ry(0.12 * look * side));
      add('Head', rx(0.09 * late).mul(ry(0.2 * look * side)).mul(rz(R * 0.09 * late)));
      return [0, -R * 0.025 * ease];
    } else if (idle === 'nails') {
      // Checks her nails, bored: the left hand comes up in front of her, a look, a blow on them,
      // a flick of the wrist, and only then a glance at you.
      const ease = smooth(math.min(p * 4.5, (1 - p) * 5)) * k;
      const gaze = smooth((p - 0.08) * 5) * (1 - smooth((p - 0.72) * 8)) * k;
      const blow = math.sin(math.clamp((p - 0.42) / 0.2, 0, 1) * math.pi) * k;
      const flick = math.sin(math.clamp((p - 0.64) / 0.14, 0, 1) * math.pi) * k;
      this.reachTo('nails', ease, rz(0.6 * flick).mul(rx(0.12 * math.sin(p * TAU * 3) * gaze)));
      add('Head', rx(-0.2 * gaze - 0.07 * blow).mul(ry(R * 0.12 * gaze)).mul(rz(R * 0.06 * gaze)));
      add('Hips', rz(-R * 0.06 * ease));
      add('Spine01', rz(R * 0.04 * ease));
      return [0.015 * blow, -R * 0.02 * ease];
    } else if (idle === 'eyeroll') {
      // An eye roll with the whole head (up, round and down) and a heavy sigh.
      const ease = smooth(math.min(p, 1 - p) * 4) * k;
      const a = smooth((p - 0.12) / 0.5) * TAU * 0.75;
      const sigh = math.sin(math.clamp((p - 0.5) / 0.42, 0, 1) * math.pi) * k;
      add('Head', rx((0.3 * math.sin(a) + 0.08) * ease).mul(rz(0.2 * math.cos(a) * ease * side)).mul(ry(0.16 * math.cos(a) * ease * side)));
      add('neck', rz(0.07 * math.cos(a) * ease * side));
      add('Spine', rx(0.08 * sigh));
      add('Hips', rz(-R * 0.07 * ease));
      add('Spine01', rz(R * 0.05 * ease));
      add('LeftShoulder', rz(-0.1 * sigh));
      add('RightShoulder', rz(0.1 * sigh));
      return [0.02 * sigh, -R * 0.02 * ease];
    } else if (idle === 'tap') {
      // Impatient: left hand on her hip, the left foot tapping, a glance away and back.
      const ease = smooth(math.min(p, 1 - p) * 4.5) * k;
      const beat = smooth((p - 0.15) * 8) * (1 - smooth((p - 0.78) * 8)) * k;
      this.toeTap = (0.5 - 0.5 * math.cos(p * TAU * 8)) ** 1.5 * beat;
      this.reachTo('hip', ease);
      const away = smooth((p - 0.3) * 6) * (1 - smooth((p - 0.62) * 6)) * k;
      add('neck', ry(-0.14 * away * side));
      add('Head', ry(-0.25 * away * side).mul(rx(0.05 * ease)).mul(rz(R * 0.08 * ease)));
      add('Hips', rz(-R * 0.09 * ease));
      add('Spine01', rz(R * 0.07 * ease));
      return [0, -R * 0.03 * ease];
    } else if (idle === 'flip') {
      // A hair flip: the hand goes up to it, the head tosses away from the hand, chin up after.
      const up = smooth(p / 0.28) * (1 - smooth((p - 0.46) / 0.3)) * k;
      const toss = math.sin(math.clamp((p - 0.24) / 0.36, 0, 1) * math.pi) * k;
      const after = smooth((p - 0.45) / 0.2) * (1 - smooth((p - 0.78) / 0.22)) * k;
      this.reachTo('hair', up, rz(-0.7 * toss));
      add('Head', rz(-R * 0.26 * toss).mul(ry(-R * 0.28 * toss)).mul(rx(0.12 * after + 0.08 * toss)));
      add('neck', rz(-R * 0.08 * toss).mul(ry(-R * 0.08 * toss)));
      add('Spine01', ry(-R * 0.09 * toss));
      add('Hips', rz(-R * 0.05 * smooth(math.min(p, 1 - p) * 4) * k));
      return [0, -R * 0.015 * toss];
    } else if (idle === 'scan') {
      // Weapon up, she sweeps the field slowly, one side then the other.
      const sweep = math.sin(p * TAU) * smooth(math.min(p, 1 - p) * 6) * k * side;
      // Her eyes lead and the weapon follows.
      const lead = math.sin(p * TAU + 0.45) * smooth(math.min(p, 1 - p) * 6) * k * side;
      add('Spine02', ry(0.22 * sweep));
      add('Spine01', ry(0.14 * sweep));
      add('Head', ry(0.26 * lead));
      return [0, 0];
    } else if (idle === 'sigh') {
      // Bored to tears: shoulders up, a long sigh out, the head lolling to one side.
      const up = math.sin(math.clamp(p / 0.4, 0, 1) * math.pi * 0.5) * (1 - smooth((p - 0.45) / 0.4)) * k;
      const loll = math.sin(p * math.pi) * k;
      add('LeftShoulder', rz(-0.15 * up));
      add('RightShoulder', rz(0.15 * up));
      add('Spine', rx(0.08 * up));
      add('Head', rz(0.18 * loll * side).mul(rx(0.1 * up)));
      return [0, 0.015 * loll * side];
    } else if (idle === 'listen') {
      // The stethoscope to her own heart: head bent to it, a few slow beats, a small satisfied nod.
      const ease = smooth(math.min(p * 4, (1 - p) * 4.5)) * k;
      const hear = smooth((p - 0.14) * 5) * (1 - smooth((p - 0.66) * 7)) * k;
      const nod = math.sin(math.clamp((p - 0.72) / 0.16, 0, 1) * math.pi) * k;
      const beat = math.max(0, math.sin(p * IDLE_LEN.listen * TAU * 0.9)) ** 6 * hear;
      this.reachTo('heart', ease);
      add('Head', rx(-0.2 * hear - 0.13 * nod).mul(rz(R * 0.13 * hear)).mul(ry(R * 0.1 * hear)));
      add('Spine', rx(0.05 * hear + 0.018 * beat));
      add('Hips', rz(-R * 0.05 * ease));
      add('Spine01', rz(R * 0.04 * ease));
      return [0, -R * 0.018 * ease];
    } else if (idle === 'stars') {
      // Looks up to where the stars would be, a hand over her heart, one long breath in and out.
      const ease = smooth(math.min(p * 3.5, (1 - p) * 4)) * k;
      const up = smooth((p - 0.06) * 3.6) * (1 - smooth((p - 0.7) * 4)) * k;
      const breath = math.sin(math.clamp((p - 0.18) / 0.6, 0, 1) * math.pi) * k;
      const drift = math.sin(math.clamp((p - 0.2) / 0.55, 0, 1) * TAU) * k * side;
      this.reachTo('heart', smooth((p - 0.1) * 4) * (1 - smooth((p - 0.72) * 4.5)) * k);
      add('Head', rx(0.38 * up).mul(ry(0.16 * drift)));
      add('neck', ry(0.07 * drift));
      add('Spine01', rx(0.07 * up));
      add('Spine', rx(0.05 * breath));
      add('LeftShoulder', rz(-0.05 * breath));
      add('RightShoulder', rz(0.05 * breath));
      return [0.012 * up, -R * 0.015 * ease];
    } else if (idle === 'grace') {
      // Receives somebody: the open hand comes out to them, and she inclines her head. She does not bow.
      const ease = smooth(math.min(p * 4, (1 - p) * 4)) * k;
      const offer = smooth((p - 0.06) * 4) * (1 - smooth((p - 0.66) * 4)) * k;
      const incline = smooth((p - 0.24) * 5) * (1 - smooth((p - 0.52) * 4.5)) * k;
      this.reachTo('offer', offer, rz(-0.15 * incline));
      add('Head', rx(-0.24 * incline).mul(rz(-R * 0.07 * offer)).mul(ry(-R * 0.1 * offer)));
      add('Spine01', rx(-0.06 * incline).mul(ry(-R * 0.07 * offer)));
      add('Hips', rz(-R * 0.05 * ease));
      return [-0.018 * incline, -R * 0.015 * ease];
    } else if (idle === 'skirt') {
      // One unhurried stroke down the skirt, a look to see that it hangs right, and tall again.
      const ease = smooth(math.min(p * 4.5, (1 - p) * 4)) * k;
      const stroke = smooth((p - 0.2) / 0.34);
      const glance = smooth((p - 0.08) * 6) * (1 - smooth((p - 0.58) * 6)) * k;
      this.reachTo('hip', ease * (1 - stroke));
      this.reachTo('thigh', ease * stroke);
      add('Head', rx(-0.26 * glance).mul(ry(R * 0.24 * glance)));
      add('Spine01', rz(R * 0.05 * glance));
      add('Hips', rz(-R * 0.05 * ease));
      return [0, -R * 0.015 * ease];
    } else if (idle === 'pocket') {
      // Left hand in his coat pocket, weight on one leg, a slow look round.
      const ease = smooth(math.min(p, 1 - p) * 6) * k;
      this.freeHand('pocket', ease, 0, true, add);
      add('LeftUpLeg', rx(0.16 * ease));
      add('LeftLeg', rx(-0.3 * ease));
      add('LeftFoot', rx(0.14 * ease));
      add('Hips', rz(-0.04 * ease));
      add('Head', ry(0.4 * math.sin(p * TAU) * ease * side));
      return [0, -R * 0.02 * ease];
    } else if (idle === 'scarf') {
      // Hooks a finger in his scarf and settles it, chin lifting out of the way.
      const ease = smooth(math.min(p, 1 - p) * 4.5) * k;
      const tug = math.sin(math.clamp((p - 0.35) / 0.35, 0, 1) * TAU) * k;
      this.freeHand('throat', ease, 0.12 * tug, true, add);
      add('Head', rx((0.1 + 0.05 * tug) * ease).mul(ry(-0.22 * ease)));
      return [0, 0];
    } else if (idle === 'dust') {
      // Looks at his sleeve. Brushes it off, twice. Looks up again.
      const ease = smooth(math.min(p, 1 - p) * 4.5) * k;
      const brush = math.max(0, math.sin(math.clamp((p - 0.3) / 0.4, 0, 1) * TAU * 2)) * k;
      this.freeHand('sleeve', ease, 0.4 * brush, true, add);
      add('Head', ry(-R * 0.4 * ease).mul(rx(-0.2 * ease)));
      add('Spine01', ry(-R * 0.05 * ease));
      return [0, 0];
    } else if (idle === 'horizon') {
      // Perfectly still, weapon up, watching something far off; then, slowly, something else.
      const a = (smooth((p - 0.05) / 0.25) - 2 * smooth((p - 0.45) / 0.25) + smooth((p - 0.85) / 0.15)) * k * side;
      add('neck', ry(0.2 * a));
      add('Head', ry(0.35 * a));
      return [0, 0];
    } else if (idle === 'crick') {
      // Rolls the stiffness out of his neck, one side then the other, and drops his shoulders.
      const l = math.sin(math.clamp((p - 0.05) / 0.4, 0, 1) * math.pi) * k;
      const r = math.sin(math.clamp((p - 0.45) / 0.35, 0, 1) * math.pi) * k;
      const drop = math.sin(math.clamp((p - 0.7) / 0.3, 0, 1) * math.pi) * k;
      add('Head', rz((0.34 * l - 0.34 * r) * side));
      add('neck', rz((0.12 * l - 0.12 * r) * side));
      add('LeftShoulder', rz(0.08 * drop));
      add('RightShoulder', rz(-0.08 * drop));
      return [0, 0];
    } else if (idle === 'stifle') {
      // A yawn he almost hides behind the back of his hand.
      const ease = smooth(math.min(p, 1 - p) * 4) * k;
      const yawn = math.sin(math.clamp((p - 0.25) / 0.5, 0, 1) * math.pi) * k;
      this.freeHand('mouth', ease, 0, true, add);
      add('Head', rx(0.16 * yawn).mul(rz(0.08 * ease)));
      add('Spine', rx(0.07 * yawn));
      return [0.01 * yawn, 0];
    }
    return [0, 0];
  }
}
