/**
 * Emotes and victory poses (plan 11.10 and 11.11) as bone offsets on the animal rig. Each takes
 * the time since it started, an envelope k (0 to 1: the rig's blend in and out) and how far the
 * arms hang at rest, and gives the bones to turn plus a nudge to the whole body.
 *
 * How the rig reads a frame (see shared/rig.ts):
 * - Bones turn in the mesh's rest axes (X right, Y up, Z back), after the rest pose. A thigh
 *   swings forward with +X; a knee bends with -X.
 * - Arms and wings are aimed with `armAt` (elevation above level and swing toward the front),
 *   forearms bent with `foreAt`. Turning an arm about X only twists it along its length.
 * - The faces are skinned across the spine, neck and head, so none of those may bend: a bow or a
 *   lean tips the whole body (`pitch` forward, `roll` toward the animal's left, `yaw` turning
 *   left), and the head and neck may only turn left and right (`head`). The body tips about its
 *   hips, so `legs` counter-turns the thighs to keep the feet planted and works out, from the
 *   animal's own leg proportions, the lift that keeps the soles on the ground through squats,
 *   steps and leans.
 * - `lift` is in units of 0.4 x the mesh's height; it should only go negative with bent knees.
 *
 * Every motion is keyed with eased curves (anticipation, overshoot, settle) and blends in and
 * out from rest, and looping parts are periodic, so nothing snaps at the start, at a loop seam
 * or when the rig fades the move out.
 */
import { CLIPS, type ClipId } from './clips';
import { CELESTE_CLIPS, type CelesteClipId } from './clipsCeleste';

export interface MoveFrame {
  bones: [string, CFrame][];
  /** Lift (scaled by the animal), turn, lean forward and tilt for the whole body. */
  lift: number;
  yaw: number;
  pitch: number;
  roll: number;
  /** Violet's free hand: which place it goes to (the rig's VIOLET_HAND), how far, and its extra turn. */
  hand?: { to: string; w: number; turn?: CFrame };
  /** A captured move (shared/clips) to play in place of the bones: which, how far in, and its weight. */
  clip?: { id: CapturedId; t: number; w: number };
}

export type CapturedId = ClipId | CelesteClipId;
/** A captured move by name, whoever's it is. */
export function clipOf(id: CapturedId): { seconds: number; data: string } {
  return (CLIPS as Record<string, { seconds: number; data: string } | undefined>)[id] ?? CELESTE_CLIPS[id as CelesteClipId];
}

/**
 * One animal's leg, measured by the rig from its skeleton, in lift units (0.4 x the mesh's
 * height): thigh and shin lengths (side view) and how far each leans at rest (the thigh forward,
 * the shin back), ankle-to-sole height, and how far each hip sits out from the middle.
 */
export interface LegShape {
  thigh: number;
  thighRest: number;
  shin: number;
  shinRest: number;
  sole: number;
  hipOut: number;
}

/** Proportions shared by the three animals, for when the rig can't measure them. */
export const DEFAULT_LEGS: LegShape = { thigh: 0.28, thighRest: 0.27, shin: 0.2, shinRest: -0.29, sole: 0.13, hipOut: 0.18 };

type MoveFn = (t: number, k: number, armDown: number, shape: LegShape) => MoveFrame;
type Bones = [string, CFrame][];
/** An emote that plays a captured move. */
const captured = (id: CapturedId) => ({
  seconds: clipOf(id).seconds,
  fn: (t: number, k: number): MoveFrame => ({ bones: [], lift: 0, yaw: 0, pitch: 0, roll: 0, clip: { id, t, w: envelope(k) } }),
});
/** One leg's own move on top of the planted stance: thigh forward, thigh out, knee bend. */
type Leg = [number, number, number];

const TAU = math.pi * 2;
const rx = (a: number) => CFrame.Angles(a, 0, 0);
const ry = (a: number) => CFrame.Angles(0, a, 0);
const rz = (a: number) => CFrame.Angles(0, 0, a);
const frame = (bones: Bones, lift = 0, yaw = 0, pitch = 0, roll = 0): MoveFrame => ({ bones, lift, yaw, pitch, roll });
const arm = (side: number) => (side < 0 ? 'LeftArm' : 'RightArm');
const fore = (side: number) => (side < 0 ? 'LeftForeArm' : 'RightForeArm');
const upLeg = (side: number) => (side < 0 ? 'LeftUpLeg' : 'RightUpLeg');
const leg = (side: number) => (side < 0 ? 'LeftLeg' : 'RightLeg');
const foot = (side: number) => (side < 0 ? 'LeftFoot' : 'RightFoot');

// ---- timing --------------------------------------------------------------------------------

const clamp01 = (x: number) => math.clamp(x, 0, 1);
/** Smoothstep: eases in and out. */
const smooth = (x: number) => {
  const c = clamp01(x);
  return c * c * (3 - 2 * c);
};
/** 0 before a, 1 after b, eased between. */
const ramp = (t: number, a: number, b: number) => smooth((t - a) / (b - a));
/** On between a and b, easing in over `fade` seconds at each end. */
const during = (t: number, a: number, b: number, fade: number) => ramp(t, a, a + fade) * (1 - ramp(t, b - fade, b));
/** The rig's blend (which starts and stops at speed) reshaped to ease in and out. */
const envelope = (k: number) => (k >= 1 ? 1 : smooth(k));
/** A soft pulse: 0 at the trough, 1 at the peak, flat at both (sin^2), period p, peak at time `at`. */
const pulse = (t: number, p: number, at = 0) => {
  const c = math.cos(((t - at) / p) * math.pi);
  return c * c;
};
/** Half-wave of a sine, squared so it leaves and lands with zero speed (steps, kicks). */
const hump = (x: number) => {
  const s = math.max(0, math.sin(x));
  return s * s;
};
const mix = (a: number, b: number, w: number) => a + (b - a) * w;
/** Either of two weights, smoothly (a soft max, unlike math.max which kinks where they cross). */
const either = (a: number, b: number) => a + b - a * b;

/**
 * An animation curve through keys laid out [t0, v0, t1, v1, ...] (times ascending): cubic
 * Hermite with clamped Catmull-Rom tangents, so speed carries smoothly through each key but never
 * overshoots it (a key at a peak or between equal neighbours is flat). Holds its end values.
 */
function curve(t: number, K: readonly number[]): number {
  const n = K.size() / 2;
  if (t <= K[0]) return K[1];
  if (t >= K[(n - 1) * 2]) return K[(n - 1) * 2 + 1];
  let i = 0;
  while (i < n - 2 && K[(i + 1) * 2] < t) i++;
  const t0 = K[i * 2];
  const v0 = K[i * 2 + 1];
  const t1 = K[i * 2 + 2];
  const v1 = K[i * 2 + 3];
  const h = t1 - t0;
  let m0 = 0;
  if (i > 0) {
    const vp = K[i * 2 - 1];
    if ((v0 - vp) * (v1 - v0) > 0) m0 = (v1 - vp) / (t1 - K[i * 2 - 2]);
  }
  let m1 = 0;
  if (i < n - 2) {
    const vn = K[i * 2 + 5];
    if ((v1 - v0) * (vn - v1) > 0) m1 = (vn - v0) / (K[i * 2 + 4] - t0);
  }
  const s = (t - t0) / h;
  const s2 = s * s;
  const s3 = s2 * s;
  return (2 * s3 - 3 * s2 + 1) * v0 + (s3 - 2 * s2 + s) * h * m0 + (3 * s2 - 2 * s3) * v1 + (s3 - s2) * h * m1;
}

/** A looping curve: keys over one period [0, p] with the first and last values equal. */
function cycle(t: number, p: number, K: readonly number[]): number {
  return curve(t - p * math.floor(t / p), K);
}

// ---- limbs -------------------------------------------------------------------------------

/**
 * An arm or wing aimed `elev` radians above level and swung `fwd` toward the front (0 straight
 * out to the side), blended from hanging at rest by w (above 1 overshoots, below 0 tucks in).
 */
export function armAt(side: number, elev: number, fwd: number, w: number, down: number): CFrame {
  return rz(side * down).mul(ry(side * fwd * w)).mul(rz(side * (-down + (down + elev) * w)));
}

/** The forearm bent `up` (toward the arm's top) and `fwd` (toward the front), from rest by w. */
export function foreAt(side: number, up: number, fwd: number, w: number): CFrame {
  return rx(-0.2 * w).mul(rz(side * (0.15 + up) * w)).mul(ry(side * fwd * w));
}

/** Head and neck turned together (left positive); the rig keeps them from nodding. */
function head(bones: Bones, yaw: number): void {
  bones.push(['neck', ry(yaw * 0.55)]);
  bones.push(['Head', ry(yaw * 0.45)]);
}

/**
 * Both legs, feet kept planted while the body tips: the rig tips the body about the hips, so
 * each thigh just undoes the body's pitch, roll and yaw (pass 0 yaw to turn with the body, as in
 * a spin). `squat` bends both knees with the feet flat; l and r add each leg's own move. Returns
 * the lift that keeps the lowest sole (or a kneeling knee) on the ground, from this animal's own
 * leg proportions.
 */
function legs(shape: LegShape, bones: Bones, pitch: number, roll: number, yaw: number, squat: number, l?: Leg, r?: Leg): number {
  const undo = rz(-roll).mul(rx(pitch)).mul(ry(-yaw));
  const legRest = shape.thigh * math.cos(shape.thighRest) + shape.shin * math.cos(shape.shinRest) + shape.sole;
  let low = math.huge;
  for (const side of [-1, 1]) {
    const own = side < 0 ? l : r;
    const fwd = own ? own[0] : 0;
    const out = own ? own[1] : 0;
    const knee = 2 * squat + (own ? own[2] : 0);
    const thigh = squat + fwd;
    bones.push([upLeg(side), undo.mul(rx(thigh)).mul(rz(side * out))]);
    bones.push([leg(side), rx(-knee)]);
    bones.push([foot(side), rx(knee - thigh)]);
    // How far this sole (or knee, when kneeling) moves up from where it stood. The hips only
    // move when the body rolls (one up, one down).
    const kneeY = shape.thigh * math.cos(thigh + shape.thighRest) * math.cos(out);
    const reach = math.max(kneeY, kneeY + shape.shin * math.cos(shape.shinRest + thigh - knee) + shape.sole);
    const hip = side * shape.hipOut * math.sin(roll);
    low = math.min(low, hip + legRest - reach);
  }
  return -low;
}

// ---- emotes --------------------------------------------------------------------------------

/** The salute's arm: elevation, swing forward, forearm up, forearm forward (wing tip at the brow). */
const SALUTE = [0.66, 0, 0.95, 0.49];
/** Hands on hips: elevation, swing (back), forearm bend down, forearm bend (wing tip on the hip). */
const HIPS = [-0.3, -0.35, -0.9, 0.35];
/**
 * Where Flint's free hand goes, solved on his own skeleton: elevation, swing forward, forearm up,
 * forearm forward.
 */
export const FLINT_HAND = {
  pocket: [-1.15, 1.2, -0.7, 0.15],
  throat: [-0.45, 1.2, -0.3, 2.25],
  mouth: [0.15, 1.2, -0.65, 2.1],
  brow: [0.38, 0.55, -0.55, 2.45],
  sleeve: [-1.05, 1.5, 0.1, 1.5],
};
const H = FLINT_HAND;
/** The thinker's arm: elevation, swing forward, forearm up, forearm forward (wing tip at the chin). */
const THINK = [0.33, 1.3, 0.05, 0.13];

const WAVE_RAISE = [0, 0, 0.14, -0.12, 0.42, 1.1, 0.56, 0.95, 0.7, 1, 1.95, 1, 2.1, 1.04, 2.5, 0];
const WAVE_DIP = [0, 0, 0.14, 1, 0.38, 0];

const MOO_GATHER = [0, 0, 0.3, 1, 0.5, 0];
const MOO_CALL = [0, 0, 0.3, -0.05, 0.52, 1.08, 0.66, 0.97, 0.8, 1, 1.42, 1, 1.72, 0];
const STOMPS = [2.0, 2.45, 2.9];
const MOO_JOLT = [0, 0, 0.05, 1, 0.32, 0];

const LAUGH_SNORT = [0, 0, 0.1, 1, 0.28, 0];
const LAUGH_BACK = [0, 0, 0.18, 0, 0.42, 1, 1.1, 1, 1.38, 0];
const LAUGH_DOUBLE = [1.1, 0, 1.42, 1, 2.3, 1, 2.62, 0];

const FLEX_DIP = [0, 0, 0.16, 1, 0.36, 0];
const FLEX_ARMS = [0, 0, 0.16, -0.12, 0.42, 1.12, 0.56, 0.96, 0.7, 1, 2.55, 1, 2.92, 0];
const FLEX_TURN = [0, 0, 0.95, 0, 1.25, 1, 1.6, 1, 1.95, -1, 2.3, -1, 2.62, 0];
const FLEX_PUMPS = [0.92, 1.32, 1.98, 2.38];
const FLEX_PUMP = [0, 0, 0.1, 1, 0.34, 0];

const SALUTE_ARM = [0, 0, 0.1, -0.12, 0.3, 1.1, 0.4, 0.97, 0.5, 1, 1.72, 1, 1.86, 1.05, 2.16, 0];
const SALUTE_STAND = [0, 0, 0.12, 0, 0.32, 1.1, 0.5, 1, 1.85, 1, 2.2, 0];
const SALUTE_DIP = [0, 0, 0.12, 1, 0.3, 0];

const SPIN_WIND = [0, 0, 0.3, 1, 0.42, 0.7, 0.6, 0];
const SPIN_TURNS = 2;
const SPIN_CROUCH = [0.26, 0, 0.42, 1, 0.6, 0];
const SPIN_HOP = [0.4, 0, 0.86, 1, 1.32, 0];
const SPIN_LAND = [1.26, 0, 1.36, 1, 1.66, 0];
const SPIN_TADA = [1.3, 0, 1.62, 1.12, 1.76, 0.96, 1.88, 1, 2.08, 0];

const TAUNT_LEAN = [0, 0, 0.22, -1, 0.5, 0];
const TAUNT_BECKON = [0, 0, 0.18, 0, 0.45, 1.1, 0.58, 1, 1.42, 1, 1.66, 0];
const TAUNT_BRING = [1.42, 0, 1.7, 1.1, 1.82, 1, 2.42, 1, 2.72, 0];

/** Emotes: how long each plays, and its moves. */
export const EMOTES: Record<string, { seconds: number; fn: MoveFn }> = {
  // A cheery wave: dip and lean away, the arm swings up past its mark and settles, the forearm
  // waves from the elbow with the upper arm rocking a beat ahead, the body swaying along.
  em_wave: {
    seconds: 2.6,
    fn: (t, k, down, shape) => {
      const e = envelope(k);
      const up = curve(t, WAVE_RAISE);
      const dip = curve(t, WAVE_DIP);
      const amp = during(t, 0.42, 2.05, 0.3);
      const ph = (t - 0.42) * TAU * 1.8;
      const b: Bones = [
        [arm(1), armAt(1, 0.85 + amp * 0.1 * math.sin(ph), 0.3, up * e, down)],
        [fore(1), foreAt(1, 0.15 * up + amp * 0.4 * math.sin(ph - 0.9), 0, e)],
        [arm(-1), armAt(-1, -down + 0.22 + amp * 0.05 * math.sin(ph - 1.6), 0.1, e, down)],
        [fore(-1), foreAt(-1, 0.15, 0, e)],
      ];
      head(b, e * (-0.15 * up + amp * 0.08 * math.sin(ph + 1.4)));
      const pitch = e * (0.06 * dip - 0.05 * up);
      const roll = e * (0.06 * up + amp * 0.03 * math.sin(ph - 0.4));
      return frame(b, legs(shape, b, pitch, roll, 0, e * 0.2 * dip), 0, pitch, roll);
    },
  },

  // A proud strut on the spot: chest out, knees high, wings flapping on each step, a peck of
  // the whole body at every footfall and the head held steady while the body turns (very chicken).
  em_strut: {
    seconds: 3.2,
    fn: (t, k, down, shape) => {
      const e = envelope(k);
      const on = during(t, 0.1, 3.1, 0.4) * e;
      const ph = (t - 0.25) * TAU;
      const peck = hump(ph * 2 + 0.5);
      const flap = hump(ph * 2 + 2.2);
      const b: Bones = [];
      for (const side of [-1, 1]) {
        b.push([arm(side), armAt(side, -0.55 + 0.3 * flap * on, -0.3, on, down)]);
        b.push([fore(side), foreAt(side, 0.55 + 0.15 * flap, 0, on)]);
      }
      const yaw = on * 0.16 * math.sin(ph);
      head(b, -yaw * 0.9);
      const pitch = on * (-0.09 + 0.08 * peck);
      const roll = -on * 0.06 * math.sin(ph);
      const lt = on * hump(ph);
      const rt = on * hump(ph + math.pi);
      const lift = legs(shape, b, pitch, roll, yaw, on * 0.06 * peck, [0.85 * lt, 0, 1.2 * lt], [0.85 * rt, 0, 1.2 * rt]);
      return frame(b, lift, yaw, pitch, roll);
    },
  },

  // Gather a breath, throw the head back for a long rumbling moo with the arms flung wide, then
  // three heavy stomps: knee up, slammed down, the body jolting and the arms bouncing.
  em_moo: {
    seconds: 3.4,
    fn: (t, k, down, shape) => {
      const e = envelope(k);
      const gather = curve(t, MOO_GATHER);
      const moo = curve(t, MOO_CALL);
      const stomping = during(t, 1.55, 3.3, 0.3);
      let lt = 0;
      let rt = 0;
      let hit = 0;
      let lean = 0;
      for (let i = 0; i < STOMPS.size(); i++) {
        const at = STOMPS[i];
        const side = i % 2 === 0 ? -1 : 1;
        // Up with a smooth lift, held a moment, then slammed down accelerating into the ground.
        const raise = t < at - 0.1 ? ramp(t, at - 0.42, at - 0.14) : 1 - clamp01((t - (at - 0.1)) / 0.1) ** 2;
        const up = t < at ? raise : 0;
        if (side < 0) lt = math.max(lt, up);
        else rt = math.max(rt, up);
        const jolt = t >= at ? curve(t - at, MOO_JOLT) : 0;
        hit += jolt;
        lean += side * (up * 0.7 - jolt);
      }
      const shake = moo * 0.018 * math.sin(t * TAU * 9);
      const b: Bones = [];
      for (const side of [-1, 1]) {
        const elev = mix(mix(-down - 0.1, 0.35, moo), -0.25 + 0.3 * hit, stomping);
        b.push([arm(side), armAt(side, elev, mix(-0.15, 0.15, stomping), e * either(either(gather, moo), stomping), down)]);
        b.push([fore(side), foreAt(side, 0.35 * moo + 0.4 * stomping, 0, e)]);
      }
      head(b, e * moo * 0.22 * math.sin((t - 0.5) * 3));
      const pitch = e * (0.1 * gather - 0.26 * moo + stomping * (0.07 * hit - 0.03 * (lt + rt)));
      const roll = e * (shake - 0.05 * lean * stomping);
      const s = e * stomping;
      const lift = legs(shape, b, pitch, roll, 0, e * (0.28 * gather + 0.3 * hit * stomping), [0.95 * lt * s, 0, 1.1 * lt * s], [0.95 * rt * s, 0, 1.1 * rt * s]);
      return frame(b, lift, 0, pitch, roll);
    },
  },

  // A snort, a head-back cackle with the wings fluttering at the sides, then doubled over
  // slapping a knee, the head shaking with it.
  em_laugh: {
    seconds: 2.8,
    fn: (t, k, down, shape) => {
      const e = envelope(k);
      const snort = curve(t, LAUGH_SNORT);
      const back = curve(t, LAUGH_BACK);
      const bent = curve(t, LAUGH_DOUBLE);
      const chuckle = math.sin(t * TAU * 7);
      const slap = hump((t - 1.4) * TAU * 1.3) * bent;
      const laughing = either(back, bent);
      const b: Bones = [];
      // Right wing: fluttering out to the side, then slapping down at the knee.
      const total = back + bent + 1e-3;
      const rElev = (back * (-0.3 + 0.12 * chuckle) + bent * (-0.55 - 0.4 * slap)) / total;
      const rFwd = (back * 0.2 + bent * 0.75) / total;
      b.push([arm(1), armAt(1, rElev, rFwd, e * laughing, down)]);
      b.push([fore(1), foreAt(1, mix(0.5, 0.25, bent / total), 0, e * laughing)]);
      b.push([arm(-1), armAt(-1, -0.3 + 0.12 * math.sin(t * TAU * 7 + 1.3), 0.15 - 0.2 * bent, e * laughing, down)]);
      b.push([fore(-1), foreAt(-1, 0.5, 0, e * laughing)]);
      head(b, e * laughing * 0.2 * math.sin(t * TAU * 1.8));
      const pitch = e * (0.1 * snort - 0.2 * back + 0.32 * bent + 0.04 * slap);
      const roll = e * (-0.06 * bent + 0.02 * chuckle * back);
      const squat = e * (0.15 * snort + 0.1 * back * (0.5 + 0.5 * chuckle) + bent * (0.12 + 0.12 * slap));
      return frame(b, legs(shape, b, pitch, roll, 0, squat), 0, pitch, roll);
    },
  },

  // Crouch, pop up into a double biceps that overshoots and settles, pump, then show each side
  // with a turn of the body, pumping again, the eyes kept on the crowd.
  em_flex: {
    seconds: 3,
    fn: (t, k, down, shape) => {
      const e = envelope(k);
      const dip = curve(t, FLEX_DIP);
      const up = curve(t, FLEX_ARMS);
      const turn = curve(t, FLEX_TURN);
      let pump = 0;
      for (const at of FLEX_PUMPS) pump += curve(t - at, FLEX_PUMP);
      const b: Bones = [];
      for (const side of [-1, 1]) {
        // The arm on the side being shown lifts a touch higher.
        const show = smooth(-side * turn);
        b.push([arm(side), armAt(side, 0.22 + 0.06 * pump + 0.08 * show, 0.18, up * e, down)]);
        b.push([fore(side), foreAt(side, 1.12 + 0.2 * pump, 0.1, e * up)]);
      }
      const yaw = e * 0.38 * turn;
      head(b, -yaw * 0.7);
      const pitch = e * (0.09 * dip - 0.07 * up - 0.03 * pump);
      const roll = e * 0.05 * turn;
      return frame(b, legs(shape, b, pitch, roll, yaw, e * (0.32 * dip + 0.06 * pump)), yaw, pitch, roll);
    },
  },

  // A bouncy barn-dance shuffle: feet kicking out in turn, hips swinging, arms pumping like a
  // running man, a bounce on every beat.
  em_shuffle: {
    seconds: 3.2,
    fn: (t, k, down, shape) => {
      const e = envelope(k);
      const on = during(t, 0.05, 3.15, 0.4) * e;
      const ph = t * TAU;
      const lk = on * hump(ph);
      const rk = on * hump(ph + math.pi);
      const swing = math.sin(ph - 0.5);
      const b: Bones = [];
      for (const side of [-1, 1]) {
        b.push([arm(side), armAt(side, -0.45 + 0.1 * pulse(t, 0.5, 0.1), side * 0.55 * swing, on, down)]);
        b.push([fore(side), foreAt(side, 1.05, 0, on)]);
      }
      const yaw = on * 0.22 * math.sin(ph);
      head(b, -yaw * 0.6);
      const roll = -on * 0.08 * math.sin(ph);
      const lift = legs(shape, b, 0, roll, yaw, on * 0.16 * pulse(t, 0.5, 0.25), [0.15 * lk, 0.45 * lk, 0.5 * lk], [0.15 * rk, 0.45 * rk, 0.5 * rk]);
      return frame(b, lift, yaw, 0, roll);
    },
  },

  // Snap to attention: a crisp salute that overshoots and settles with a tiny quiver, chest out,
  // the other arm pressed to the side, then a flourish away.
  em_salute: {
    seconds: 2.4,
    fn: (t, k, down, shape) => {
      const e = envelope(k);
      const up = curve(t, SALUTE_ARM);
      const stand = curve(t, SALUTE_STAND);
      const dip = curve(t, SALUTE_DIP);
      const held = during(t, 0.4, 1.75, 0.1);
      const quiver = held * 0.03 * math.sin(t * TAU * 7);
      const b: Bones = [
        [arm(1), armAt(1, SALUTE[0], SALUTE[1], up * e, down)],
        [fore(1), foreAt(1, SALUTE[2] + quiver, SALUTE[3], e * up)],
        [arm(-1), armAt(-1, -down - 0.06, 0, e * stand, down)],
      ];
      head(b, e * 0.08 * stand);
      const pitch = e * (0.04 * dip - 0.07 * stand);
      return frame(b, legs(shape, b, pitch, 0, 0, e * 0.12 * dip), 0, pitch);
    },
  },

  // Wind up, hop into a double twirl with the arms flung out, land with a squash and finish
  // with a "ta-da!". The turn always finishes a whole number of turns before the fade.
  em_spin: {
    seconds: 2.2,
    fn: (t, k, down, shape) => {
      const e = envelope(k);
      const wind = curve(t, SPIN_WIND);
      const hop = curve(t, SPIN_HOP);
      const crouch = curve(t, SPIN_CROUCH);
      const land = curve(t, SPIN_LAND);
      const tada = curve(t, SPIN_TADA);
      const p = ramp(t, 0.32, 1.32);
      const spin = p * SPIN_TURNS * TAU - 0.55 * wind;
      // Unscaled by the envelope (a spin can't be faded by shrinking it), kept in -pi..pi so a
      // spin cut short eases back the short way.
      const yaw = spin - TAU * math.floor(spin / TAU + 0.5);
      const fling = during(t, 0.35, 1.4, 0.25);
      const b: Bones = [];
      for (const side of [-1, 1]) {
        const elev = mix(mix(-down + 0.15, 0.3, fling), 0.95, tada);
        b.push([arm(side), armAt(side, elev, mix(0.35 * wind, 0.3, tada), e * either(either(wind, fling), tada), down)]);
        b.push([fore(side), foreAt(side, -0.2 * fling - 0.15 * tada, 0, e)]);
      }
      const tuck = e * hop;
      const pitch = e * (0.08 * wind - 0.05 * tada);
      const lift = legs(shape, b, pitch, 0, 0, e * (0.32 * wind + 0.35 * land + 0.12 * crouch), [0.5 * tuck, 0, 0.9 * tuck], [0.5 * tuck, 0, 0.9 * tuck]);
      return frame(b, lift + e * 0.42 * hop, yaw, pitch);
    },
  },

  // "Come at me": lean back, beckon with one wing three times, then both wings out low and wide
  // with the chest thrust forward twice, bouncing on the toes.
  em_taunt: {
    seconds: 2.8,
    fn: (t, k, down, shape) => {
      const e = envelope(k);
      const lean = curve(t, TAUNT_LEAN);
      const beckon = curve(t, TAUNT_BECKON);
      const bring = curve(t, TAUNT_BRING);
      const curl = hump((t - 0.55) * TAU * 1.25) * during(t, 0.5, 1.5, 0.1);
      const thrust = hump((t - 1.75) * TAU * 1.3) * during(t, 1.7, 2.5, 0.1);
      const total = beckon + bring + 1e-3;
      const b: Bones = [];
      const rw = either(beckon, bring) * e;
      b.push([arm(1), armAt(1, (beckon * 0.05 + bring * (-0.25 + 0.15 * thrust)) / total, (beckon * 0.9 + bring * 0.45) / total, rw, down)]);
      b.push([fore(1), foreAt(1, (beckon * (0.2 + 1.1 * curl) + bring * (0.6 + 0.2 * thrust)) / total, 0, rw)]);
      b.push([arm(-1), armAt(-1, mix(-down + 0.25, -0.25 + 0.15 * thrust, bring), 0.45 * bring, e * either(bring, 0.5 * beckon), down)]);
      b.push([fore(-1), foreAt(-1, 0.3 + 0.3 * bring, 0, e)]);
      head(b, e * (0.15 * beckon - 0.1 * bring));
      const pitch = e * (-0.09 * lean - 0.05 * beckon + 0.13 * thrust + 0.04 * bring);
      const roll = e * 0.04 * beckon;
      const squat = e * (0.1 * beckon * (0.5 + 0.5 * math.sin(t * TAU * 2.4)) + bring * (0.1 + 0.08 * thrust));
      return frame(b, legs(shape, b, pitch, roll, 0, squat), 0, pitch, roll);
    },
  },

  // Disco: the right arm points up to the corner and down to the floor on the beat, the hips
  // swing, a knee pops in on each down beat and the head follows the finger.
  em_disco: {
    seconds: 3.6,
    fn: (t, k, down, shape) => {
      const e = envelope(k);
      const on = during(t, 0.05, 3.55, 0.45) * e;
      const beat = t * 2; // two beats a second
      const u = beat - 2 * math.floor(beat / 2);
      // Up on one beat, down on the next, with quick eased moves between.
      const point = u < 1 ? smooth(u / 0.28) : 1 - smooth((u - 1) / 0.28);
      const sway = math.sin(beat * math.pi);
      const b: Bones = [
        [arm(1), armAt(1, mix(-0.6, 1.1, point), mix(0.45, 0.3, point), on, down)],
        [fore(1), foreAt(1, 0, 0, on)],
        [arm(-1), armAt(-1, HIPS[0] + 0.06 * sway, HIPS[1], on, down)],
        [fore(-1), foreAt(-1, HIPS[2], HIPS[3], on)],
      ];
      head(b, on * (-0.35 * point + 0.1));
      const yaw = on * 0.24 * sway;
      const roll = on * 0.06 * sway;
      const pop = on * (1 - point);
      const lift = legs(shape, b, 0, roll, yaw, on * 0.14 * pulse(t, 0.5, 0.25), [0.3 * pop, -0.12 * pop, 0.6 * pop], undefined);
      return frame(b, lift, yaw, 0, roll);
    },
  },
  // ---- Violet: arrogant and annoyed (John, Dec 18). Her face changes with each (EMOTE_FACE).

  // A huge eye roll: hand on her hip, the whole head rolls up and round, then a sigh.
  vi_eyeroll: {
    seconds: 2.6,
    fn: (t, k, down, shape) => {
      const e = envelope(k);
      const on = during(t, 0, 2.6, 0.35) * e;
      const a = clamp01((t - 0.3) / 1.2) * TAU * 0.8;
      const sigh = during(t, 1.4, 2.4, 0.3) * e;
      const b: Bones = [
        ['Head', rx((0.35 * math.sin(a) + 0.12) * on).mul(rz(-0.25 * math.cos(a) * on))],
        ['neck', rz(-0.08 * math.cos(a) * on)],
        ['Spine', rx(0.1 * sigh)],
        ['LeftShoulder', rz(-0.14 * sigh)],
        ['RightShoulder', rz(0.14 * sigh)],
      ];
      const roll = -0.03 * on;
      return { ...frame(b, legs(shape, b, -0.03 * on, roll, 0, 0, [0.15 * on, 0, 0.3 * on]), 0, -0.03 * on, roll), hand: { to: 'hip', w: on } };
    },
  },

  // Checks her nails: the hand comes up, fingers curled, a long look, a blow, a flick, a glance
  // up as if you're still here.
  vi_nails: {
    seconds: 3.4,
    fn: (t, k, down, shape) => {
      const e = envelope(k);
      const up = during(t, 0.1, 3.2, 0.4) * e;
      const blow = during(t, 1.5, 2.1, 0.2) * e;
      const flick = during(t, 2.2, 2.6, 0.12) * e;
      const glance = during(t, 2.5, 3.2, 0.2) * e;
      const b: Bones = [
        ['Head', rx(-0.22 * up * (1 - glance) - 0.08 * blow + 0.12 * glance).mul(ry(0.3 * up * (1 - glance) + 0.1 * blow))],
        ['Spine01', ry(0.08 * up)],
      ];
      return { ...frame(b, legs(shape, b, 0, -0.02 * up, 0, 0, undefined, [0.1 * up, 0, 0.25 * up]), 0, 0, -0.02 * up), hand: { to: 'nails', w: up, turn: rz(0.7 * flick) } };
    },
  },

  // Waiting on you: hand on her hip, the foot tapping, a tilt of the head, a glance away.
  vi_tap: {
    seconds: 3.0,
    fn: (t, k, down, shape) => {
      const e = envelope(k);
      const on = during(t, 0, 3.0, 0.35) * e;
      const tap = math.max(0, math.sin((t - 0.3) * TAU * 3.2)) ** 2 * during(t, 0.3, 2.7, 0.2) * e;
      const away = during(t, 0.9, 2.1, 0.3) * e;
      const b: Bones = [
        ['Head', ry(-0.45 * away).mul(rz(0.12 * on)).mul(rx(0.1 * on))],
        ['Hips', rz(-0.06 * on)],
      ];
      const roll = -0.035 * on;
      const lift = legs(shape, b, 0, roll, 0, 0, [0.16 * on, 0, 0.12 * on]);
      b.push(['LeftFoot', rx(0.35 * tap)]);
      return { ...frame(b, lift, 0, 0, roll), hand: { to: 'hip', w: on } };
    },
  },

  // A hair flip: the hand sweeps up behind her head as it tosses, then the chin stays high.
  vi_flip: {
    seconds: 2.2,
    fn: (t, k, down, shape) => {
      const e = envelope(k);
      const sweep = during(t, 0.15, 0.85, 0.2) * e;
      const toss = curve(t, [0, 0, 0.3, 0, 0.5, 1, 0.75, -0.25, 1.0, 0]) * e;
      const after = during(t, 0.7, 2.1, 0.3) * e;
      const b: Bones = [
        ['Head', rz(-0.35 * toss).mul(ry(0.3 * toss)).mul(rx(0.18 * after + 0.08 * toss))],
        ['neck', rz(-0.12 * toss)],
        ['Spine01', ry(-0.1 * toss)],
      ];
      return { ...frame(b, legs(shape, b, 0, 0.02 * toss, 0, 0), 0, 0, 0.02 * toss), hand: { to: 'hair', w: sweep, turn: rz(-0.7 * toss) } };
    },
  },

  // Talk to the hand: palm out at you, head turned away, chin up.
  vi_dismiss: {
    seconds: 2.4,
    fn: (t, k, down, shape) => {
      const e = envelope(k);
      const out = curve(t, [0, 0, 0.12, -0.1, 0.32, 1.1, 0.42, 1, 1.9, 1, 2.3, 0]) * e;
      const away = during(t, 0.2, 2.2, 0.25) * e;
      const b: Bones = [
        ['Head', rx(0.2 * away)],
      ];
      head(b, -0.75 * away);
      const pitch = -0.05 * away;
      return { ...frame(b, legs(shape, b, pitch, 0, 0, 0, undefined, [0.1 * away, 0, 0.2 * away]), 0, pitch, 0), hand: { to: 'palm', w: out } };
    },
  },

  // A mocking laugh: hand to her chest, head thrown back, shoulders shaking.
  vi_scoff: {
    seconds: 2.6,
    fn: (t, k, down, shape) => {
      const e = envelope(k);
      const on = during(t, 0.05, 2.5, 0.3) * e;
      const shake = math.abs(math.sin(t * TAU * 3)) * during(t, 0.3, 2.1, 0.3) * e;
      const b: Bones = [
        ['Head', rx(0.35 * on + 0.08 * shake)],
        ['Spine01', rx(0.1 * on + 0.04 * shake)],
        ['LeftShoulder', rz(-0.06 * shake)],
        ['RightShoulder', rz(0.06 * shake)],
      ];
      const pitch = -0.06 * on;
      return { ...frame(b, legs(shape, b, pitch, 0, 0, 0.04 * shake), 0, pitch, 0), hand: { to: 'chest', w: on } };
    },
  },
  // A lap of the stage, rifle on her shoulder, flicking her hair: for hero select, not matches (she
  // walks a circle, so in a match she'd leave her own hitbox behind).
  vi_catwalk: captured('catwalk'),
  // ---- the people's dances (captured, so only the human heroes can do them: see PEOPLE_ONLY)
  em_allnight: captured('allnight'),
  em_crystal: captured('crystal'),
  em_denim: captured('denim'),
  // A leap and a fist into the ground.
  em_pound: captured('pound'),

  // ---- Celeste: gracious, and glad to see you. All captured.
  ce_sway: captured('sway'),
  ce_cherish: captured('cherish'),
  ce_bow: captured('bow'),
  ce_wave: captured('wave'),
  ce_look: captured('look'),

  // ---- Flint: calm and unimpressed, Violet's opposite. Slow, small and unhurried.

  // Settles his scarf with one hand, then lets the hand fall and looks at you.
  fl_scarf: {
    seconds: 3.2,
    fn: (t, k, down, shape) => {
      const e = envelope(k);
      const up = during(t, 0.1, 2.5, 0.5) * e;
      const tug = curve(t, [0.7, 0, 1.0, 1, 1.35, -0.3, 1.7, 0.6, 2.0, 0]) * e;
      const b: Bones = [
        [arm(-1), armAt(-1, H.throat[0], H.throat[1], up, down)],
        [fore(-1), foreAt(-1, H.throat[2], H.throat[3] - 0.12 * tug, up)],
        ['Head', rx((0.1 + 0.05 * tug) * up - 0.08 * during(t, 2.3, 3.2, 0.3) * e).mul(ry(-0.25 * up))],
      ];
      return frame(b, legs(shape, b, 0, 0, 0, 0, [0.1 * up, 0.03 * up, 0.2 * up]));
    },
  },

  // Looks at his sleeve, brushes the dust off it twice, and looks up.
  fl_dust: {
    seconds: 3.0,
    fn: (t, k, down, shape) => {
      const e = envelope(k);
      const up = during(t, 0.2, 2.4, 0.45) * e;
      const brush = (during(t, 0.8, 1.2, 0.18) + during(t, 1.3, 1.7, 0.18)) * e;
      const b: Bones = [
        [arm(-1), armAt(-1, H.sleeve[0], H.sleeve[1], up, down)],
        [fore(-1), foreAt(-1, H.sleeve[2], H.sleeve[3] - 0.4 * brush, up)],
        ['Head', rx(-0.22 * up).mul(ry(-0.45 * up))],
        ['Spine01', ry(-0.06 * up)],
      ];
      return frame(b, legs(shape, b, 0, 0, 0, 0));
    },
  },

  // A yawn, mostly hidden behind the back of his hand.
  fl_yawn: {
    seconds: 3.4,
    fn: (t, k, down, shape) => {
      const e = envelope(k);
      const up = during(t, 0.2, 2.8, 0.55) * e;
      const yawn = during(t, 0.8, 2.3, 0.6) * e;
      const b: Bones = [
        [arm(-1), armAt(-1, H.mouth[0], H.mouth[1], up, down)],
        [fore(-1), foreAt(-1, H.mouth[2], H.mouth[3], up)],
        ['Head', rx(0.2 * yawn).mul(rz(0.1 * up))],
        ['Spine', rx(0.08 * yawn)],
      ];
      const pitch = -0.03 * yawn;
      return frame(b, legs(shape, b, pitch, 0, 0, 0), 0, pitch, 0);
    },
  },

  // Turns away as if that's settled, the coat swinging round after him, then looks back at you
  // over his shoulder.
  fl_leave: {
    seconds: 4.2,
    fn: (t, k, down, shape) => {
      const e = envelope(k);
      const turn = ramp(t, 0.15, 0.85) * (1 - ramp(t, 3.2, 3.95)) * e;
      const look = during(t, 1.1, 3.2, 0.45) * e;
      const step = (hump(clamp01((t - 0.15) / 0.7) * math.pi) + hump(clamp01((t - 3.2) / 0.75) * math.pi)) * e;
      const yaw = 2.3 * turn;
      const b: Bones = [
        [arm(-1), armAt(-1, H.pocket[0], H.pocket[1], turn, down)],
        [fore(-1), foreAt(-1, H.pocket[2], H.pocket[3], turn)],
        ['Spine01', ry(-0.25 * look)],
        ['Head', rx(-0.04 * look)],
      ];
      head(b, -0.95 * look);
      return frame(b, legs(shape, b, 0, 0, 0, 0.05 * step, [0.35 * step, 0, 0.6 * step]), yaw);
    },
  },

  // Two fingers off the brow and one slow nod: the most applause he gives anyone.
  fl_salute: {
    seconds: 2.4,
    fn: (t, k, down, shape) => {
      const e = envelope(k);
      const up = during(t, 0.1, 1.9, 0.4) * e;
      const off = ramp(t, 0.9, 1.1) * up;
      const dip = during(t, 0.7, 1.7, 0.4) * e;
      const b: Bones = [
        [arm(-1), armAt(-1, H.brow[0], H.brow[1], up, down)],
        [fore(-1), foreAt(-1, H.brow[2] + 0.25 * off, H.brow[3] - 0.65 * off, up)],
        ['Head', rx(-0.2 * dip).mul(rz(0.06 * up))],
      ];
      return frame(b, legs(shape, b, 0, 0, 0, 0));
    },
  },

  // Hand in his pocket, weight on one leg, a long look at nothing much, a slow shake of the head.
  fl_wait: {
    seconds: 4.0,
    fn: (t, k, down, shape) => {
      const e = envelope(k);
      const on = during(t, 0, 4.0, 0.5) * e;
      const away = during(t, 0.8, 2.3, 0.5) * e;
      const no = math.sin((t - 2.4) * TAU * 1.1) * during(t, 2.4, 3.5, 0.25) * e;
      const b: Bones = [
        [arm(-1), armAt(-1, H.pocket[0], H.pocket[1], on, down)],
        [fore(-1), foreAt(-1, H.pocket[2], H.pocket[3], on)],
        ['Head', rx(-0.1 * math.abs(no) - 0.03 * on)],
        ['Hips', rz(-0.04 * on)],
      ];
      head(b, 0.55 * away + 0.2 * no);
      const roll = -0.025 * on;
      return frame(b, legs(shape, b, 0, roll, 0, 0, [0.16 * on, 0.04 * on, 0.32 * on]), 0, 0, roll);
    },
  },
};

// ---- poses ---------------------------------------------------------------------------------

const CHEER_CROUCH = [0.06, 0, 0.22, 1, 0.36, 0];
const CHEER_HOP = [0.24, 0, 0.45, 1, 0.66, 0];
const CHEER_LAND = [0.6, 0, 0.68, 1, 0.98, 0];
const CHEER_ARMS = [0, 0, 0.14, -0.15, 0.42, 1.1, 0.6, 0.95, 0.78, 1];
const ENTER = [0, 0, 0.14, -0.12, 0.42, 1.08, 0.58, 0.96, 0.75, 1];
const ENTER_DIP = [0, 0, 0.14, 1, 0.42, 0];
const BOW_CYCLE = [0, 0, 0.35, -0.12, 1.05, 1, 1.9, 1, 2.45, -0.06, 2.75, 0, 4.2, 0];
const HERO_CROUCH = [0, 0, 0.12, 1, 0.26, 0];
const HERO_DROP = [0.1, 0, 0.3, 1, 0.48, 0];
const HERO_IN = [0.36, 0, 0.52, 1.08, 0.7, 0.98, 0.9, 1];
const COOL_NOD = [0, 0, 2.3, 0, 2.42, 1, 2.75, 0, 4.4, 0];
const THINK_TAP = [0, 0, 1.5, 0, 1.6, 1, 1.72, 0, 1.84, 1, 1.98, 0, 3.6, 0];
const POINT_JAB = [0, 0, 2.2, 0, 2.32, 1, 2.6, 0, 3.4, 0];
const SALUTE_IN = [0, 0, 0.1, -0.12, 0.3, 1.1, 0.4, 0.97, 0.5, 1];
const SALUTE_SNAP = [0, 0, 3.6, 0, 3.7, 1, 3.95, 0, 5, 0];

/** Slow breathing and a little weight shift for held poses, ramping in after the entrance. */
function idleLife(t: number, from: number): [number, number, number] {
  const on = ramp(t, from, from + 0.6);
  const breath = math.sin(t * TAU * 0.3);
  return [on * 0.015 * breath, on * 0.025 * math.sin(t * TAU * 0.13 + 1), on * breath];
}

/** Victory poses, held on the podium; each has a little life (a breath, a wave) in it. */
export const POSES: Record<string, MoveFn> = {
  // Jump for joy with the arms thrown up in a V, land with a squash, then keep pumping.
  po_cheer: (t, k, down, shape) => {
    const e = envelope(k);
    const hop = curve(t, CHEER_HOP);
    const crouch = curve(t, CHEER_CROUCH);
    const land = curve(t, CHEER_LAND);
    const up = curve(t, CHEER_ARMS);
    const loop = ramp(t, 0.8, 1.4);
    const pump = loop * math.sin((t - 0.8) * TAU * 1.3);
    const b: Bones = [];
    for (const side of [-1, 1]) {
      b.push([arm(side), armAt(side, 0.95 + 0.12 * pump, 0.15, up * e, down)]);
      b.push([fore(side), foreAt(side, -0.25 + 0.15 * loop * math.sin((t - 0.95) * TAU * 1.3), 0, e)]);
    }
    head(b, e * loop * 0.3 * math.sin(t * TAU * 0.21));
    const tuck = e * hop;
    const pitch = e * (-0.06 * up - 0.02 * pump);
    const roll = e * loop * 0.04 * math.sin(t * TAU * 0.65);
    const squat = e * (0.3 * crouch + 0.3 * land + loop * 0.1 * (0.5 + 0.5 * pump));
    const lift = legs(shape, b, pitch, roll, 0, squat, [0.45 * tuck, 0, 0.8 * tuck], [0.45 * tuck, 0, 0.8 * tuck]);
    return frame(b, lift + e * 0.3 * hop, 0, pitch, roll);
  },

  // A big wave over the head: the whole arm rocks, the forearm following a beat behind, the
  // body swaying with it.
  po_wave: (t, k, down, shape) => {
    const e = envelope(k);
    const up = curve(t, ENTER);
    const dip = curve(t, ENTER_DIP);
    const rock = ramp(t, 0.5, 1.0) * math.sin((t - 0.5) * TAU * 1.1);
    const [breathP, shift] = idleLife(t, 0.6);
    const b: Bones = [
      [arm(1), armAt(1, 0.85 + 0.16 * rock, 0.25, up * e, down)],
      [fore(1), foreAt(1, 0.1 + 0.3 * ramp(t, 0.5, 1.0) * math.sin((t - 0.5) * TAU * 1.1 - 1), 0, e)],
      [arm(-1), armAt(-1, -down + 0.2, 0.1, e, down)],
      [fore(-1), foreAt(-1, 0.2, 0, e)],
    ];
    head(b, e * (-0.12 + 0.08 * rock));
    const pitch = e * (0.06 * dip - 0.04 * up + breathP);
    const roll = e * (0.06 * up + 0.04 * rock + shift);
    return frame(b, legs(shape, b, pitch, roll, 0, e * 0.25 * dip), 0, pitch, roll);
  },

  // Fists on hips with a "hmph": the wing tips snap onto the hips, chest out, weight on one leg,
  // the head slowly looking over the crowd.
  po_hips: (t, k, down, shape) => {
    const e = envelope(k);
    const up = curve(t, ENTER);
    const dip = curve(t, ENTER_DIP);
    const [breathP, shift, breath] = idleLife(t, 0.7);
    const b: Bones = [];
    for (const side of [-1, 1]) {
      b.push([arm(side), armAt(side, HIPS[0] + 0.02 * breath, HIPS[1], up * e, down)]);
      b.push([fore(side), foreAt(side, HIPS[2], HIPS[3], e * up)]);
    }
    head(b, e * ramp(t, 0.8, 1.6) * 0.4 * math.sin((t - 0.8) * TAU * 0.12));
    const pitch = e * (0.07 * dip - 0.07 * up + breathP);
    const roll = e * (0.03 * up + shift);
    return frame(b, legs(shape, b, pitch, roll, 0, e * 0.25 * dip), 0, pitch, roll);
  },

  // A theatrical bow again and again: rise up, sweep one wing to the front and the other out
  // behind, tip right over, hold, and come back up with a little lift, then enjoy the applause.
  po_bow: (t, k, down, shape) => {
    const e = envelope(k);
    const w = cycle(t, 4.2, BOW_CYCLE);
    const between = 1 - smooth(w * 3);
    const b: Bones = [
      [arm(1), armAt(1, mix(-down + 0.2, -0.55, w), mix(0.1, 0.95, w), e, down)],
      [fore(1), foreAt(1, 0.2 + 0.25 * w, 0.35 * w, e)],
      [arm(-1), armAt(-1, mix(-down + 0.2, -0.05, w), mix(0.1, -0.7, w), e, down)],
      [fore(-1), foreAt(-1, 0.15, 0, e)],
    ];
    head(b, e * between * 0.35 * math.sin(t * TAU * 0.24));
    const pitch = e * 0.5 * w;
    return frame(b, legs(shape, b, pitch, 0, 0, e * 0.06 * w * w), 0, pitch);
  },

  // Double biceps, pumping each arm in turn with the body turning to show it off.
  po_flex: (t, k, down, shape) => {
    const e = envelope(k);
    const up = curve(t, ENTER);
    const dip = curve(t, ENTER_DIP);
    const loop = ramp(t, 0.7, 1.3);
    const [breathP] = idleLife(t, 0.7);
    const b: Bones = [];
    for (const side of [-1, 1]) {
      const pump = loop * hump((t - 0.7) * TAU * 0.45 + (side < 0 ? 0 : math.pi));
      b.push([arm(side), armAt(side, 0.22 + 0.08 * pump, 0.18, up * e, down)]);
      b.push([fore(side), foreAt(side, 1.12 + 0.2 * pump, 0.1, e * up)]);
    }
    const yaw = e * loop * 0.15 * math.sin((t - 0.7) * TAU * 0.45);
    head(b, -yaw * 0.6);
    const pitch = e * (0.08 * dip - 0.07 * up + breathP);
    return frame(b, legs(shape, b, pitch, 0, yaw, e * 0.3 * dip), yaw, pitch);
  },

  // Crouch and thrust a wing up at the sky, the other on the hip, leaning back to look up after
  // it, jabbing it skyward again now and then.
  po_point: (t, k, down, shape) => {
    const e = envelope(k);
    const up = curve(t, ENTER);
    const dip = curve(t, ENTER_DIP);
    const jab = ramp(t, 0.8, 1.2) * cycle(t, 3.4, POINT_JAB);
    const [breathP, shift] = idleLife(t, 0.7);
    const b: Bones = [
      [arm(1), armAt(1, 1.15 + 0.1 * jab, 0.35, up * e, down)],
      [fore(1), foreAt(1, -0.1 + 0.1 * jab, 0, e)],
      [arm(-1), armAt(-1, HIPS[0], HIPS[1], e * up, down)],
      [fore(-1), foreAt(-1, HIPS[2], HIPS[3], e * up)],
    ];
    head(b, -e * 0.3 * up);
    const pitch = e * (0.1 * dip - 0.1 * up - 0.03 * jab + breathP);
    const roll = e * (0.05 * up + shift);
    return frame(b, legs(shape, b, pitch, roll, 0, e * (0.35 * dip + 0.05 * jab)), 0, pitch, roll);
  },

  // At attention with a crisp salute, re-snapping it every few seconds.
  po_salute: (t, k, down, shape) => {
    const e = envelope(k);
    const up = curve(t, SALUTE_IN);
    const snap = ramp(t, 0.6, 1) * cycle(t, 5, SALUTE_SNAP);
    const [breathP] = idleLife(t, 0.6);
    const b: Bones = [
      [arm(1), armAt(1, SALUTE[0] - 0.12 * snap, SALUTE[1], up * e, down)],
      [fore(1), foreAt(1, SALUTE[2] - 0.15 * snap, SALUTE[3], e * up)],
      [arm(-1), armAt(-1, -down - 0.06, 0, e, down)],
    ];
    const pitch = e * (-0.07 * up + breathP);
    return frame(b, legs(shape, b, pitch, 0, 0, 0), 0, pitch);
  },

  // Hmm... a wing tip at the chin, leaning in, the other wing tucked behind, tapping the chin and
  // turning the head slowly as the thought develops.
  po_thinker: (t, k, down, shape) => {
    const e = envelope(k);
    const up = curve(t, ENTER);
    const tap = ramp(t, 0.8, 1.2) * cycle(t, 3.6, THINK_TAP);
    const [breathP, shift] = idleLife(t, 0.7);
    const b: Bones = [
      [arm(1), armAt(1, THINK[0], THINK[1], up * e, down)],
      [fore(1), foreAt(1, THINK[2] - 0.12 * tap, THINK[3], e * up)],
      [arm(-1), armAt(-1, -down + 0.25, -0.6, e, down)],
      [fore(-1), foreAt(-1, 0.6, -0.4, e)],
    ];
    head(b, e * ramp(t, 0.6, 1.4) * (0.2 + 0.25 * math.sin((t - 0.6) * TAU * 0.11)));
    const pitch = e * (0.12 * up + breathP);
    const roll = e * (-0.04 * up + shift);
    return frame(b, legs(shape, b, pitch, roll, 0, 0, undefined, [0.12 * e, 0.06 * e, 0.3 * e]), 0, pitch, roll);
  },

  // Too cool: turned half away and leaning back, one wing held up by the face like a peace sign,
  // the other on the hip, a relaxed knee, and a slow "'sup" tip of the whole body now and then.
  po_crossed: (t, k, down, shape) => {
    const e = envelope(k);
    const up = curve(t, ENTER);
    const nod = ramp(t, 1, 1.5) * cycle(t, 4.4, COOL_NOD);
    const [breathP] = idleLife(t, 0.7);
    const b: Bones = [
      [arm(1), armAt(1, 0.6, 0.18, up * e, down)],
      [fore(1), foreAt(1, 0.78 + 0.08 * nod, 0, e * up)],
      [arm(-1), armAt(-1, HIPS[0], HIPS[1], e * up, down)],
      [fore(-1), foreAt(-1, HIPS[2], HIPS[3], e * up)],
    ];
    head(b, e * (0.45 * up - 0.25 * nod));
    const yaw = e * 0.22 * up;
    const pitch = e * (-0.08 * up - 0.06 * nod + breathP);
    const roll = e * -0.06 * up;
    const relax = e * up;
    return frame(b, legs(shape, b, pitch, roll, yaw, 0, [0.2 * relax, -0.05 * relax, 0.45 * relax], undefined), yaw, pitch, roll);
  },

  // Hero landing: spring up, slam down onto one knee with a wing swept down to the ground and the
  // other out behind, then hold it, breathing hard.
  po_hero: (t, k, down, shape) => {
    const e = envelope(k);
    const drop = curve(t, HERO_DROP);
    const crouch = curve(t, HERO_CROUCH);
    const pose = curve(t, HERO_IN);
    const breath = ramp(t, 0.9, 1.4) * math.sin(t * TAU * 0.7);
    const p = pose * e;
    const b: Bones = [
      [arm(1), armAt(1, -1.0 + 0.04 * breath, 0.55, pose * e, down)],
      [fore(1), foreAt(1, -0.15, 0.2, p)],
      [arm(-1), armAt(-1, 0.05 + 0.04 * breath, -0.75, pose * e, down)],
      [fore(-1), foreAt(-1, 0.25, 0, p)],
    ];
    head(b, e * 0.15 * pose);
    const air = drop * e;
    const pitch = e * (0.28 * pose + 0.02 * breath);
    const lift = legs(shape, b, pitch, 0, 0, e * 0.3 * crouch + 0.02 * (1 + breath) * p, [1.15 * p + 0.4 * air, 0.1 * p, 1.5 * p + 0.7 * air], [-0.4 * p + 0.4 * air, 0.05 * p, 1.75 * p + 0.7 * air]);
    return frame(b, lift + 0.35 * air + 0.05 * p, 0, pitch);
  },
  // Violet on the podium: hand on her hip, chin high, head tilted, weight on one leg, a slow
  // unimpressed look over the crowd.
  po_vi_smug: (t, k, down, shape) => {
    const e = envelope(k);
    const up = ramp(t, 0, 0.5) * e;
    const look = math.sin(t * TAU * 0.1) * ramp(t, 1, 2) * e;
    const b: Bones = [
      ['Head', rx(0.18 * up).mul(rz(0.12 * up)).mul(ry(0.35 * look))],
      ['Spine01', rx(0.05 * up)],
      ['Hips', rz(-0.07 * up)],
    ];
    const roll = -0.04 * up;
    return { ...frame(b, legs(shape, b, 0, roll, 0, 0, [0.18 * up, 0.04 * up, 0.35 * up]), 0, 0, roll), hand: { to: 'hip', w: up } };
  },
  // Flint on the podium: already half turned to go, hand in his pocket, looking back at the crowd
  // over his shoulder, and now and then away from it.
  po_fl_back: (t, k, down, shape) => {
    const e = envelope(k);
    const up = ramp(t, 0, 0.9) * e;
    const away = (0.5 - 0.5 * math.cos(math.max(0, t - 2) * TAU * 0.12)) * e;
    const b: Bones = [
      [arm(-1), armAt(-1, H.pocket[0], H.pocket[1], up, down)],
      [fore(-1), foreAt(-1, H.pocket[2], H.pocket[3], up)],
      ['Spine01', ry(-0.22 * up)],
      ['Head', rx(-0.05 * up)],
    ];
    head(b, -0.9 * up + 0.7 * away);
    return frame(b, legs(shape, b, 0, 0, 0, 0, [0.16 * up, 0.04 * up, 0.32 * up]), 1.75 * up);
  },
};

/** Emotes only a person's body can do, and what an animal does instead. The weapon's put away for them. */
export const PEOPLE_ONLY: Record<string, string> = { em_allnight: 'em_disco', em_crystal: 'em_shuffle', em_denim: 'em_disco', em_pound: 'em_moo' };

/** Emotes everybody has that a hero does in their own way: Celeste dances instead of strutting like a hen, and bows for a salute. */
export const OWN_WAY: Partial<Record<string, Record<string, string>>> = {
  Celeste: { em_wave: 'ce_wave', em_strut: 'ce_sway', em_salute: 'ce_bow', em_disco: 'ce_cherish' },
};

/** The face Violet and Celeste wear through each of their moves. */
export const EMOTE_FACE: Record<string, 'laugh' | 'smirk' | 'surprised'> = {
  vi_eyeroll: 'smirk',
  vi_nails: 'smirk',
  vi_tap: 'smirk',
  vi_flip: 'smirk',
  vi_dismiss: 'smirk',
  vi_scoff: 'laugh',
  vi_catwalk: 'smirk',
  em_allnight: 'smirk',
  em_crystal: 'smirk',
  em_denim: 'laugh',
  po_vi_smug: 'smirk',
  ce_wave: 'laugh',
  ce_cherish: 'laugh',
};
