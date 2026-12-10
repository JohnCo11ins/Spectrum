/**
 * Emotes and victory poses (plan 11.10 and 11.11) as bone offsets on the animal rig. Each takes
 * the time since it started and an envelope (0 to 1, easing in and out) and gives the bones to
 * turn plus a nudge to the whole body. Arms and wings follow the rig's conventions: rz(side * a)
 * lifts an arm out to the side from hanging (the rest pose hangs them `armDown` below level),
 * rx(-a) swings it forward; rx(-a) on the spine or neck leans back or looks up.
 */

export interface MoveFrame {
  bones: [string, CFrame][];
  /** Lift (studs, scaled by the animal), turn, lean forward and tilt for the whole body. */
  lift: number;
  yaw: number;
  pitch: number;
  roll: number;
}

type MoveFn = (t: number, k: number, armDown: number) => MoveFrame;

const TAU = math.pi * 2;
const rx = (a: number) => CFrame.Angles(a, 0, 0);
const ry = (a: number) => CFrame.Angles(0, a, 0);
const rz = (a: number) => CFrame.Angles(0, 0, a);
const frame = (bones: [string, CFrame][], lift = 0, yaw = 0, pitch = 0, roll = 0): MoveFrame => ({ bones, lift, yaw, pitch, roll });
const arm = (side: number) => (side < 0 ? 'LeftArm' : 'RightArm');
const fore = (side: number) => (side < 0 ? 'LeftForeArm' : 'RightForeArm');
const upLeg = (side: number) => (side < 0 ? 'LeftUpLeg' : 'RightUpLeg');
const leg = (side: number) => (side < 0 ? 'LeftLeg' : 'RightLeg');

/** Emotes: how long each plays, and its moves. */
export const EMOTES: Record<string, { seconds: number; fn: MoveFn }> = {
  em_wave: {
    seconds: 2.6,
    fn: (t, k, down) =>
      frame([
        [arm(1), rz(k * (down + 1.0))],
        [fore(1), rz(k * math.sin(t * 11) * 0.55)],
        [arm(-1), rz(-k * 0.1)],
        ['neck', rz(k * 0.12)],
        ['Spine01', rz(-k * 0.06)],
      ]),
  },
  em_strut: {
    seconds: 3.2,
    fn: (t, k, down) => {
      const step = math.sin(t * 7);
      const peck = math.sin(t * 14);
      return frame(
        [
          ['neck', rx(k * peck * 0.35)],
          ['Head', rx(-k * peck * 0.2)],
          [arm(-1), rz(-k * (down * 0.55 + math.max(0, step) * 0.2))],
          [arm(1), rz(k * (down * 0.55 + math.max(0, -step) * 0.2))],
          [upLeg(-1), rx(k * math.max(0, step) * 0.55)],
          [leg(-1), rx(-k * math.max(0, step) * 0.6)],
          [upLeg(1), rx(k * math.max(0, -step) * 0.55)],
          [leg(1), rx(-k * math.max(0, -step) * 0.6)],
          ['Spine01', rx(-k * 0.15)],
        ],
        k * math.abs(step) * 0.08,
        k * step * 0.18,
        -k * 0.08,
        k * step * 0.06,
      );
    },
  },
  em_moo: {
    seconds: 3.4,
    fn: (t, k, down) => {
      // Head up for a long moo, then three heavy stomps.
      const moo = math.clamp(1 - math.abs(t - 0.8) / 0.8, 0, 1);
      const stompT = math.max(0, t - 1.7);
      const side = math.floor(stompT * 3) % 2 === 0 ? -1 : 1;
      const lift = t > 1.7 ? math.max(0, math.sin(stompT * 3 * math.pi)) : 0;
      return frame(
        [
          ['neck', rx(-k * moo * 0.6)],
          ['Head', rx(-k * moo * 0.35)],
          ['Spine01', rx(-k * moo * 0.2)],
          [arm(-1), rz(-k * (0.4 + moo * 0.5))],
          [arm(1), rz(k * (0.4 + moo * 0.5))],
          [upLeg(side), rx(k * lift * 0.9)],
          [leg(side), rx(-k * lift * 1.0)],
        ],
        -k * (t > 1.7 ? (1 - lift) * 0.12 : 0),
        0,
        k * lift * 0.06,
        k * side * lift * 0.05,
      );
    },
  },
  em_laugh: {
    seconds: 2.8,
    fn: (t, k, down) => {
      const shake = math.sin(t * 30) * 0.5 + 0.5;
      return frame(
        [
          ['Spine01', rx(-k * (0.25 + shake * 0.08))],
          ['neck', rx(-k * 0.3)],
          [arm(-1), rz(-k * 0.2).mul(rx(-k * 0.9))],
          [arm(1), rz(k * 0.2).mul(rx(-k * 0.9))],
          [fore(-1), rz(k * 0.9)],
          [fore(1), rz(-k * 0.9)],
        ],
        k * shake * 0.08,
        0,
        -k * 0.1,
      );
    },
  },
  em_flex: {
    seconds: 3,
    fn: (t, k, down) => {
      const pump = math.max(0, math.sin(t * 5)) * k;
      const lean = math.sin(t * 2.5) * k;
      return frame(
        [
          [arm(-1), rz(-k * down)],
          [arm(1), rz(k * down)],
          [fore(-1), rz(-k * (1.3 + pump * 0.3))],
          [fore(1), rz(k * (1.3 + pump * 0.3))],
          ['Spine01', rx(-k * 0.12)],
          ['neck', rz(lean * 0.15)],
        ],
        0,
        lean * 0.25,
        -k * 0.05,
        lean * 0.08,
      );
    },
  },
  em_shuffle: {
    seconds: 3.2,
    fn: (t, k, down) => {
      const s = math.sin(t * 8);
      return frame(
        [
          [upLeg(-1), rz(-k * math.max(0, s) * 0.5)],
          [upLeg(1), rz(k * math.max(0, -s) * 0.5)],
          [arm(-1), rz(-k * (0.3 + math.max(0, -s) * 0.6))],
          [arm(1), rz(k * (0.3 + math.max(0, s) * 0.6))],
          ['neck', rz(k * s * 0.15)],
          ['Hips', rz(k * s * 0.12)],
        ],
        k * math.abs(s) * 0.1,
        k * s * 0.3,
        0,
        k * s * 0.08,
      );
    },
  },
  em_salute: {
    seconds: 2.4,
    fn: (t, k, down) =>
      frame([
        [arm(1), rz(k * (down + 0.55)).mul(rx(-k * 0.7))],
        [fore(1), rz(k * 1.7)],
        [arm(-1), rz(k * 0.05)],
        ['Spine01', rx(-k * 0.12)],
        ['neck', rx(-k * 0.1)],
      ], 0, 0, -k * 0.05),
  },
  em_spin: {
    seconds: 2.2,
    fn: (t, k, down) => {
      const p = math.clamp(t / 2.2, 0, 1);
      const spin = (p < 0.5 ? 2 * p * p : 1 - (-2 * p + 2) ** 2 / 2) * TAU * 2;
      return frame(
        [
          [arm(-1), rz(-k * down)],
          [arm(1), rz(k * down)],
          ['neck', rx(-k * 0.2)],
        ],
        k * math.sin(p * math.pi) * 0.4,
        spin,
      );
    },
  },
  em_taunt: {
    seconds: 2.8,
    fn: (t, k, down) => {
      const curl = math.max(0, math.sin(t * 9)) * k;
      return frame(
        [
          ['Spine01', rx(k * 0.2)],
          ['neck', rx(-k * 0.25)],
          [arm(-1), rz(-k * 0.4).mul(rx(-k * 1.2))],
          [arm(1), rz(k * 0.4).mul(rx(-k * 1.2))],
          [fore(-1), rx(-curl * 1.2)],
          [fore(1), rx(-curl * 1.2)],
        ],
        0,
        0,
        k * 0.12,
      );
    },
  },
  em_disco: {
    seconds: 3.6,
    fn: (t, k, down) => {
      const beat = math.floor(t * 2.5) % 2 === 0;
      const sway = math.sin(t * 2.5 * math.pi);
      return frame(
        [
          [arm(1), beat ? rz(k * (down + 1.2)).mul(rx(-k * 0.3)) : rz(k * (down - 0.6)).mul(rx(-k * 0.6))],
          [arm(-1), rz(-k * 0.25).mul(rx(-k * 0.3))],
          [fore(-1), rz(k * 1.2)],
          ['Hips', rz(k * sway * 0.18)],
          ['Spine01', rz(-k * sway * 0.12)],
          ['neck', rz(k * sway * 0.12)],
          [upLeg(beat ? 1 : -1), rx(k * 0.35)],
        ],
        k * math.abs(sway) * 0.06,
        k * sway * 0.2,
        0,
        k * sway * 0.04,
      );
    },
  },
};

/** Victory poses, held on the podium; each has a little life (a breath, a wave) in it. */
export const POSES: Record<string, MoveFn> = {
  po_cheer: (t, k, down) => {
    const pump = math.max(0, math.sin(t * 7)) * k;
    return frame([
      [arm(-1), rz(-k * (down + 1.1 + pump * 0.3))],
      [arm(1), rz(k * (down + 1.1 + pump * 0.3))],
      [fore(-1), rz(-k * 0.3)],
      [fore(1), rz(k * 0.3)],
      ['Spine01', rx(-k * 0.18)],
      ['neck', rx(-k * 0.15 - pump * 0.1)],
    ], pump * 0.15);
  },
  po_wave: (t, k, down) =>
    frame([
      [arm(1), rz(k * (down + 1.1))],
      [fore(1), rz(k * math.sin(t * 8) * 0.6)],
      [arm(-1), rz(-k * 0.15)],
      ['neck', rz(k * 0.15)],
    ]),
  po_hips: (t, k, down) =>
    frame([
      [arm(-1), rz(-k * (down - 0.55)).mul(rx(k * 0.25))],
      [arm(1), rz(k * (down - 0.55)).mul(rx(k * 0.25))],
      [fore(-1), rz(k * 1.4)],
      [fore(1), rz(-k * 1.4)],
      ['Spine01', rx(-k * 0.15)],
      ['neck', rx(-k * 0.12)],
    ], 0, 0, -k * 0.04),
  po_bow: (t, k, down) => {
    const dip = (math.sin(t * 1.6) * 0.5 + 0.5) * k;
    return frame([
      ['Spine01', rx(k * 0.35 + dip * 0.2)],
      ['Spine', rx(k * 0.2)],
      ['neck', rx(k * 0.2)],
      [arm(1), rz(k * 0.2).mul(rx(-k * 0.9))],
      [fore(1), rz(-k * 1.0)],
      [arm(-1), rz(-k * (down - 0.3)).mul(rx(k * 0.6))],
    ], 0, 0, k * 0.15 + dip * 0.1);
  },
  po_flex: (t, k, down) =>
    frame([
      [arm(-1), rz(-k * down)],
      [arm(1), rz(k * down)],
      [fore(-1), rz(-k * (1.35 + math.sin(t * 4) * 0.15))],
      [fore(1), rz(k * (1.35 + math.sin(t * 4 + 1) * 0.15))],
      ['Spine01', rx(-k * 0.15)],
    ], 0, 0, -k * 0.05),
  po_point: (t, k, down) =>
    frame([
      [arm(1), rz(k * (down + 1.3)).mul(rx(-k * 0.4))],
      [arm(-1), rz(-k * (down - 0.55)).mul(rx(k * 0.25))],
      [fore(-1), rz(k * 1.4)],
      ['Spine01', rx(-k * 0.25)],
      ['neck', rx(-k * 0.35)],
    ], 0, 0, -k * 0.06, k * 0.05),
  po_salute: (t, k, down) =>
    frame([
      [arm(1), rz(k * (down + 0.55)).mul(rx(-k * 0.7))],
      [fore(1), rz(k * 1.7)],
      ['Spine01', rx(-k * 0.12)],
      ['neck', rx(-k * 0.08)],
    ]),
  po_thinker: (t, k, down) =>
    frame([
      ['Spine01', rx(k * 0.25)],
      ['neck', rx(k * 0.3).mul(rz(k * 0.15))],
      [arm(1), rz(k * 0.1).mul(rx(-k * 1.1))],
      [fore(1), rx(-k * 1.5)],
      [arm(-1), rz(-k * 0.3).mul(rx(-k * 0.8))],
      [fore(-1), rz(k * 1.2)],
    ], 0, 0, k * 0.08),
  po_crossed: (t, k, down) =>
    frame([
      [arm(-1), rz(-k * 0.35).mul(rx(-k * 1.0))],
      [arm(1), rz(k * 0.35).mul(rx(-k * 1.0))],
      [fore(-1), rz(-k * 1.3)],
      [fore(1), rz(k * 1.3)],
      ['Spine01', rx(-k * 0.2)],
      ['neck', rx(-k * 0.2).mul(rz(k * 0.12))],
    ], 0, k * 0.2, -k * 0.06),
  po_hero: (t, k, down) =>
    frame([
      [upLeg(-1), rx(k * 1.1)],
      [leg(-1), rx(-k * 1.5)],
      [upLeg(1), rx(-k * 0.4)],
      [leg(1), rx(-k * 1.6)],
      ['Spine01', rx(k * 0.3)],
      ['neck', rx(-k * 0.45)],
      [arm(1), rz(k * 0.2).mul(rx(k * 0.6))],
      [arm(-1), rz(-k * (down + 0.4))],
    ], -k * 0.55, 0, k * 0.12),
};
