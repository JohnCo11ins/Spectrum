import type { SoundDef } from './sounds.js';
import {
  bandpass,
  curve,
  env,
  highpass,
  lowpass,
  make,
  noise,
  osc,
  voice,
  window,
} from './synth.js';

/**
 * Barnyard voices (Cluckstorm): every animal call is a formant recipe like the rest of the
 * sounds, so there is nothing to record, download or license. Each class has a short hurt
 * call and a longer death call; the rooster is the base alarm. Cartoon, not realistic: bright,
 * exaggerated pitch contours.
 */
export const ANIMAL_SOUNDS: SoundDef[] = [
  {
    id: 'sfx_cluck',
    bus: 'sfx',
    spatial: true,
    priority: 6,
    maxSeconds: 0.35,
    gain: 0.75,
    description: 'Chicken hurt: a sharp "bawk!"',
    render: (rate) => {
      const v = voice(rate, {
        f0: curve([
          [0, 520],
          [0.04, 760],
          [0.2, 430],
        ]),
        formants: () => [
          [900, 5, 1],
          [1750, 7, 0.7],
          [2900, 9, 0.35],
        ],
        rough: 0.14,
        breath: 0.3,
        seed: 3,
      });
      const nz = noise(5);
      const hp = highpass(rate);
      return make(rate, 0.28, (t) => {
        const b = hp(nz(), 2000) * env(t, 0.001, 0.008) * 0.6;
        return b + v(t) * window(t, 0.008, 0.21, 0.01) * env(t, 0.01, 0.12) * 3;
      });
    },
  },
  {
    id: 'sfx_chicken_death',
    bus: 'sfx',
    spatial: true,
    priority: 8,
    maxSeconds: 1.0,
    gain: 0.85,
    description: 'Chicken knocked out: "buk-buk-BAAAWK" squawk',
    render: (rate) => {
      const v = voice(rate, {
        f0: curve([
          [0, 480],
          [0.07, 420],
          [0.11, 520],
          [0.18, 450],
          [0.24, 560],
          [0.36, 950],
          [0.6, 820],
          [0.85, 520],
        ]),
        formants: (t) => [
          [t < 0.24 ? 700 : 1000, 5, 1],
          [t < 0.24 ? 1500 : 1900, 7, 0.75],
          [3000, 9, 0.4],
        ],
        rough: 0.18,
        breath: 0.2,
        seed: 7,
      });
      return make(rate, 0.92, (t) => {
        const syl =
          window(t, 0, 0.07) * 0.7 + window(t, 0.11, 0.07) * 0.8 + window(t, 0.24, 0.66, 0.03);
        return v(t) * syl * 3;
      });
    },
  },
  {
    id: 'sfx_oink',
    bus: 'sfx',
    spatial: true,
    priority: 6,
    maxSeconds: 0.4,
    gain: 0.8,
    description: 'Pig hurt: a snorty "oink"',
    render: (rate) => {
      const v = voice(rate, {
        f0: curve([
          [0, 170],
          [0.06, 260],
          [0.3, 150],
        ]),
        formants: (t) => [
          [380 + 300 * Math.min(1, t * 8), 5, 1],
          [1100, 6, 0.8],
          [2400, 8, 0.4],
        ],
        rough: 0.25,
        breath: 0.35,
        seed: 11,
      });
      const nz = noise(13);
      const bp = bandpass(rate);
      return make(rate, 0.34, (t) => {
        // A nasal snort first, then the voiced "oink" with a fast flutter.
        const snort = bp(nz(), 900, 2) * env(t, 0.004, 0.03) * 1.2;
        const flutter = 0.65 + 0.35 * Math.sin(2 * Math.PI * 38 * t);
        return snort + v(t) * window(t, 0.02, 0.3, 0.02) * flutter * 3;
      });
    },
  },
  {
    id: 'sfx_pig_death',
    bus: 'sfx',
    spatial: true,
    priority: 8,
    maxSeconds: 1.0,
    gain: 0.8,
    description: 'Pig knocked out: a rising, wobbling squeal',
    render: (rate) => {
      const v = voice(rate, {
        f0: (t) =>
          curve([
            [0, 600],
            [0.25, 1300],
            [0.6, 1150],
            [0.9, 700],
          ])(t) *
          (1 + 0.04 * Math.sin(2 * Math.PI * 9 * t)),
        formants: () => [
          [1300, 4, 1],
          [2600, 6, 0.6],
          [3800, 8, 0.25],
        ],
        rough: 0.2,
        breath: 0.25,
        seed: 17,
      });
      return make(rate, 0.92, (t) => v(t) * window(t, 0, 0.9, 0.04) * 2.6);
    },
  },
  {
    id: 'sfx_moo_hurt',
    bus: 'sfx',
    spatial: true,
    priority: 6,
    maxSeconds: 0.55,
    gain: 0.85,
    description: 'Cow hurt: a short, offended "mrrm"',
    render: (rate) => {
      const v = voice(rate, {
        f0: curve([
          [0, 125],
          [0.12, 165],
          [0.45, 110],
        ]),
        formants: (t) => [
          [260 + 420 * Math.min(1, t * 5), 4, 1],
          [850 + 250 * Math.min(1, t * 5), 6, 0.6],
          [2400, 8, 0.2],
        ],
        rough: 0.08,
        breath: 0.1,
        seed: 19,
      });
      return make(rate, 0.5, (t) => v(t) * window(t, 0, 0.48, 0.04) * env(t, 0.06, 0.3) * 3);
    },
  },
  {
    id: 'sfx_moo',
    bus: 'sfx',
    spatial: true,
    priority: 8,
    maxSeconds: 1.6,
    gain: 0.9,
    description: 'Cow knocked out, and the distant herd: a long "mmmOOOooo"',
    render: (rate) => {
      const open = curve([
        [0, 0],
        [0.25, 0.2],
        [0.55, 1],
        [1.2, 0.6],
        [1.45, 0.1],
      ]);
      const v = voice(rate, {
        f0: (t) =>
          curve([
            [0, 105],
            [0.4, 150],
            [1.0, 135],
            [1.45, 92],
          ])(t) *
          (1 + 0.012 * Math.sin(2 * Math.PI * 4.5 * t)),
        formants: (t) => [
          [250 + 450 * open(t), 4, 1],
          [800 + 400 * open(t), 6, 0.55],
          [2400, 8, 0.15 + 0.15 * open(t)],
        ],
        rough: 0.06,
        breath: 0.08,
        seed: 23,
      });
      return make(rate, 1.5, (t) => v(t) * window(t, 0, 1.48, 0.08) * 2.6);
    },
  },
  {
    id: 'sfx_rooster',
    bus: 'ambience',
    spatial: true,
    priority: 7,
    maxSeconds: 1.8,
    gain: 0.85,
    description: 'Base alarm when the golden egg is taken: "cock-a-doodle-doooo"',
    render: (rate) => {
      // Syllables: [start, length, pitch at start, pitch at end].
      const syl: [number, number, number, number][] = [
        [0, 0.13, 680, 760],
        [0.17, 0.08, 640, 640],
        [0.28, 0.16, 820, 880],
        [0.48, 0.12, 760, 800],
        [0.66, 0.95, 940, 640],
      ];
      const pitch = (t: number) => {
        for (const [s, l, a, b] of syl)
          if (t < s + l + 0.02) return a + (b - a) * Math.max(0, (t - s) / l);
        return 640;
      };
      const v = voice(rate, {
        f0: (t) => {
          const f = pitch(t);
          // The last "doooo" swells up before it falls away.
          return t > 0.66 ? f * (1 + 0.12 * Math.sin(Math.PI * Math.min(1, (t - 0.66) / 0.5))) : f;
        },
        formants: () => [
          [1000, 5, 1],
          [2300, 7, 0.7],
          [3500, 9, 0.3],
        ],
        rough: 0.15,
        breath: 0.15,
        seed: 29,
      });
      return make(rate, 1.65, (t) => {
        let w = 0;
        for (const [s, l] of syl) w += window(t, s, l, 0.02);
        return v(t) * w * 2.8;
      });
    },
  },
  {
    id: 'sfx_bird_chirp',
    bus: 'ambience',
    spatial: true,
    priority: 1,
    maxSeconds: 0.6,
    gain: 0.35,
    description: 'Farm ambience: a songbird twitter (pitch varied at play time)',
    render: (rate) => {
      const o = osc(rate);
      return make(rate, 0.5, (t) => {
        // Three quick down-chirps and a trill.
        const k = Math.floor(t / 0.11);
        const u = t - k * 0.11;
        const f = k < 3 ? 4200 - u * 18000 : 3300 + 500 * Math.sin(2 * Math.PI * 30 * t);
        return o(f) * window(t, k * 0.11, k < 3 ? 0.07 : 0.16, 0.005) * 0.6;
      });
    },
  },
  {
    id: 'sfx_wing_flap',
    bus: 'sfx',
    spatial: true,
    priority: 2,
    maxSeconds: 0.35,
    gain: 0.45,
    description: 'Chicken jump: a flurry of wing flaps',
    render: (rate) => {
      const nz = noise(31);
      const lp = lowpass(rate);
      return make(rate, 0.3, (t) => {
        const beat = Math.max(0, Math.sin(2 * Math.PI * 16 * t)) ** 3;
        return lp(nz(), 1800) * beat * env(t, 0.01, 0.12) * 1.6;
      });
    },
  },
  {
    id: 'sfx_hoof_clop',
    bus: 'sfx',
    spatial: true,
    priority: 1,
    maxSeconds: 0.12,
    gain: 0.35,
    description: 'Cow footstep: a hollow hoof clop',
    render: (rate) => {
      const nz = noise(37);
      const bp = bandpass(rate);
      const o = osc(rate);
      return make(rate, 0.09, (t) => {
        const knock = o(560 - t * 2000) * env(t, 0.0008, 0.015);
        return knock + bp(nz(), 1400, 3) * env(t, 0.0005, 0.01) * 1.5;
      });
    },
  },
];
