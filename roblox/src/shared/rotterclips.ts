/**
 * The Rotter's baked animations (remediation plan 2.02): short keyframe tables, one pose per
 * row, that the client samples and blends every frame for each drawn Rotter. Plain numbers, so a
 * crowd of 200 costs no Animator, and the tests can check every clip.
 *
 * A pose is POSE_SIZE numbers, in radians unless noted (a Rotter faces -Z; positive pitch lifts an
 * arm, swings a leg forward, and tips the body or head back):
 *   bob (studs up), lean (whole body, from the waist), roll (sway side to side),
 *   head pitch, head roll, jaw (negative opens it),
 *   left arm pitch, left arm out, right arm pitch, right arm out, left leg, right leg.
 */
export const POSE_SIZE = 12;
export const BOB = 0;
export const LEAN = 1;
export const ROLL = 2;
export const HEAD_PITCH = 3;
export const HEAD_ROLL = 4;
export const JAW = 5;
export const ARM_L = 6;
export const ARM_L_OUT = 7;
export const ARM_R = 8;
export const ARM_R_OUT = 9;
export const LEG_L = 10;
export const LEG_R = 11;

export type Pose = number[];

export interface Clip {
  keys: Pose[];
  /** Seconds for one pass (walk ignores it: its pace follows the ground covered). */
  seconds: number;
  loop: boolean;
}

/** A shambling stagger: one leg drags, the body lurches over it, the head lolls, arms paw. */
export const WALK: Clip = {
  seconds: 1.1,
  loop: true,
  keys: [
    // bob   lean   roll   hdP    hdR    jaw    aL     aLo    aR     aRo    lL     lR
    [0.0, -0.1, 0.08, 0.05, 0.16, -0.2, 0.05, 0.1, 0.25, -0.05, 0.5, -0.4],
    [0.14, -0.12, 0.1, 0.1, 0.2, -0.3, 0.1, 0.12, 0.2, -0.06, 0.25, -0.15],
    [0.22, -0.14, 0.06, 0.02, 0.12, -0.25, 0.15, 0.1, 0.12, -0.08, -0.05, 0.12],
    [0.08, -0.12, 0.0, -0.04, 0.02, -0.15, 0.12, 0.06, 0.08, -0.1, -0.3, 0.38],
    [0.0, -0.1, -0.06, 0.04, -0.08, -0.2, 0.2, 0.04, 0.02, -0.12, -0.4, 0.45],
    [0.12, -0.12, -0.09, 0.1, -0.14, -0.35, 0.26, 0.06, 0.06, -0.1, -0.2, 0.2],
    [0.2, -0.14, -0.06, 0.04, -0.06, -0.25, 0.2, 0.08, 0.14, -0.08, 0.1, -0.08],
    [0.06, -0.12, 0.02, -0.02, 0.08, -0.15, 0.1, 0.1, 0.22, -0.06, 0.38, -0.3],
  ],
};

/** Clawing at the fence or a hero: alternate swipes, a lunge, the jaw snapping. */
export const ATTACK: Clip = {
  seconds: 0.7,
  loop: true,
  keys: [
    [0.0, -0.2, 0.05, 0.15, 0.1, -0.7, 1.1, 0.2, -0.2, -0.1, 0.15, -0.15],
    [0.05, -0.38, 0.1, -0.05, 0.14, -0.1, -0.5, 0.05, 0.6, -0.2, 0.2, -0.2],
    [0.0, -0.3, 0.02, 0.1, 0.0, -0.6, 0.2, 0.1, 1.05, -0.2, 0.15, -0.15],
    [0.05, -0.4, -0.08, -0.05, -0.12, -0.1, 0.55, 0.2, -0.5, -0.05, 0.2, -0.2],
    [0.0, -0.28, -0.04, 0.1, -0.06, -0.65, 1.0, 0.18, 0.1, -0.1, 0.15, -0.15],
    [0.02, -0.25, 0.0, 0.05, 0.05, -0.3, 0.9, 0.2, -0.1, -0.12, 0.18, -0.18],
  ],
};

/** Scrambling up the pile at the fence: arms high and grabbing, legs kicking for a hold. */
export const CLAMBER: Clip = {
  seconds: 0.8,
  loop: true,
  keys: [
    [0.1, -0.55, 0.12, 0.35, 0.1, -0.5, 2.3, 0.2, 1.5, -0.25, 0.9, -0.3],
    [0.3, -0.6, 0.02, 0.4, 0.0, -0.3, 1.9, 0.25, 2.2, -0.15, 0.4, 0.3],
    [0.1, -0.55, -0.12, 0.35, -0.1, -0.5, 1.5, 0.3, 2.3, -0.2, -0.3, 0.9],
    [0.3, -0.6, -0.02, 0.4, 0.0, -0.3, 2.2, 0.15, 1.9, -0.25, 0.3, 0.4],
  ],
};

/** Shot down: the head snaps back, knees buckle, and it topples over backwards (one pass). */
export const DEATH: Clip = {
  seconds: 0.75,
  loop: false,
  keys: [
    [0.0, -0.1, 0.0, 0.0, 0.0, -0.2, 0.3, 0.1, 0.3, -0.1, 0.0, 0.0],
    [0.1, 0.25, 0.15, 0.6, 0.2, -0.9, 1.2, 0.6, 0.9, -0.5, 0.1, -0.2],
    [-0.3, 0.5, 0.1, 0.5, 0.25, -0.8, 1.6, 0.9, 1.4, -0.8, 0.6, 0.3],
    [-0.9, 1.0, 0.05, 0.3, 0.3, -0.7, 1.8, 1.1, 1.7, -1.0, 0.9, 0.5],
    [-1.6, 1.45, 0.0, 0.2, 0.35, -0.6, 1.9, 1.2, 1.8, -1.1, 1.1, 0.7],
    [-1.8, 1.5, 0.0, 0.15, 0.35, -0.6, 1.95, 1.2, 1.85, -1.1, 1.15, 0.7],
  ],
};

function ease(t: number): number {
  return t * t * (3 - 2 * t);
}

/** The clip's pose at t (0 to 1 of one pass) into out. */
export function sample(clip: Clip, t: number, out: Pose): Pose {
  const n = clip.keys.size();
  let at: number;
  if (clip.loop) {
    at = (((t % 1) + 1) % 1) * n;
  } else {
    at = math.clamp(t, 0, 1) * (n - 1);
  }
  const i = math.floor(at);
  const a = clip.keys[i % n];
  const b = clip.keys[clip.loop ? (i + 1) % n : math.min(i + 1, n - 1)];
  const w = ease(at - i);
  for (let k = 0; k < POSE_SIZE; k++) out[k] = a[k] + (b[k] - a[k]) * w;
  return out;
}

/** Blend b into a by w (0 keeps a), into a. */
export function blendInto(a: Pose, b: Pose, w: number): Pose {
  if (w <= 0) return a;
  for (let k = 0; k < POSE_SIZE; k++) a[k] = a[k] + (b[k] - a[k]) * w;
  return a;
}

export function newPose(): Pose {
  const p: Pose = [];
  for (let k = 0; k < POSE_SIZE; k++) p.push(0);
  return p;
}
