/**
 * Sound recipes (audio v1). Like the art, every sound is a recipe: a pure
 * function that synthesises samples (mono, at the given rate) from
 * oscillators, filtered noise and envelopes. No files to download, nothing to
 * license, and the asset validator renders each one in Node to check its
 * length, peak and budget. Sounds are built once at start-up.
 *
 * Style (art direction for audio): punchy, toy-like, bright on top, soft
 * low end; no realistic gunfire. Cluckstorm: the weapons sound like what they
 * throw (eggs, popcorn, pumpkins, a milk churn) and the animals have voices
 * (animals.ts).
 */
import { ANIMAL_SOUNDS } from './animals.js';
import {
  bandpass,
  blip,
  env,
  highpass,
  lowpass,
  make,
  noise,
  osc,
  pluck,
  sweep,
  window,
} from './synth.js';

export type SoundBus = 'sfx' | 'ui' | 'ambience';

export interface SoundDef {
  id: string;
  bus: SoundBus;
  /** Played in 3D at a world position (otherwise 2D, e.g. UI). */
  spatial: boolean;
  /** Higher wins when voices run out. */
  priority: number;
  /** Maximum length, seconds (validator). */
  maxSeconds: number;
  /** Gain at 1 m (spatial) or straight (2D). */
  gain: number;
  description: string;
  render(rate: number): Float32Array;
}

// ---------------------------------------------------------------- the sounds

export const SOUNDS: SoundDef[] = [
  {
    id: 'sfx_ringer_fire',
    bus: 'sfx',
    spatial: true,
    priority: 6,
    maxSeconds: 0.4,
    gain: 0.8,
    description: 'Egg Launcher: a hollow cardboard "thwoomp" and a wooden tock',
    render: (rate) => {
      const sw = sweep(rate);
      const nz = noise(11);
      const lp = lowpass(rate);
      const tock = osc(rate);
      return make(rate, 0.32, (t) => {
        const body = sw(t, 260, 75, 0.12) * env(t, 0.003, 0.07);
        const air = lp(nz(), 1800 - t * 4000) * env(t, 0.001, 0.035) * 0.7;
        const wood = tock(880 - t * 600) * env(t, 0.001, 0.02) * 0.35;
        return (body + air + wood) * 0.9;
      });
    },
  },
  {
    id: 'sfx_buzzline_fire',
    bus: 'sfx',
    spatial: true,
    priority: 3,
    maxSeconds: 0.12,
    gain: 0.45,
    description: 'Corn Popper: a popcorn pop (one per round)',
    render: (rate) => {
      const nz = noise(23);
      const bp = bandpass(rate);
      const o = osc(rate);
      return make(rate, 0.07, (t) => {
        const pop = bp(nz(), 2600, 1.5) * env(t, 0.0004, 0.008) * 2.2;
        const kernel = o(1300 - t * 9000) * env(t, 0.0005, 0.012) * 0.5;
        return (pop + kernel) * 0.8;
      });
    },
  },
  {
    id: 'sfx_bouncer_fire',
    bus: 'sfx',
    spatial: true,
    priority: 6,
    maxSeconds: 0.4,
    gain: 0.75,
    description: 'Pumpkin Lobber: a hollow gourd "bonk" with a lob whoosh',
    render: (rate) => {
      const sw = sweep(rate);
      const o = osc(rate);
      const nz = noise(29);
      const lp = lowpass(rate);
      return make(rate, 0.32, (t) => {
        const gourd = (sw(t, 150, 105, 0.12) + o(232) * 0.5) * env(t, 0.002, 0.07);
        const knock = lp(nz(), 1200) * env(t, 0.0005, 0.012) * 0.8;
        const lob = lp(nz(), 500 + 2500 * t) * env(t, 0.04, 0.08) * 0.25;
        return (gourd + knock + lob) * 0.85;
      });
    },
  },
  {
    id: 'sfx_big_thump_fire',
    bus: 'sfx',
    spatial: true,
    priority: 8,
    maxSeconds: 0.8,
    gain: 1,
    description: 'Milk-Churn Mortar: a deep thump, a tin-churn clang and a slide-whistle rise',
    render: (rate) => {
      const sw = sweep(rate);
      const wh = osc(rate);
      const nz = noise(31);
      const lp = lowpass(rate);
      return make(rate, 0.75, (t) => {
        const thump = sw(t, 105, 40, 0.2) * env(t, 0.003, 0.14);
        const puff = lp(nz(), 700) * env(t, 0.002, 0.07) * 0.7;
        // Inharmonic partials: a struck tin churn.
        const clang =
          (Math.sin(2 * Math.PI * 410 * t) +
            0.6 * Math.sin(2 * Math.PI * 1093 * t) +
            0.35 * Math.sin(2 * Math.PI * 1770 * t)) *
          env(t, 0.001, 0.09) *
          0.3;
        const whistle =
          wh(520 * Math.pow(3, Math.min(1, (t - 0.1) / 0.55))) * window(t, 0.1, 0.62, 0.05) * 0.14;
        return (thump + puff + clang + whistle) * 0.9;
      });
    },
  },
  {
    id: 'sfx_patch_beam',
    bus: 'sfx',
    spatial: true,
    priority: 4,
    maxSeconds: 0.3,
    gain: 0.5,
    description: 'Watering Can: a sprinkle with little water drips',
    render: (rate) => {
      const nz = noise(37);
      const hp = highpass(rate);
      const drip = osc(rate);
      return make(rate, 0.26, (t) => {
        const spray = hp(nz(), 3500) * (0.6 + 0.4 * Math.sin(t * 190)) * env(t, 0.02, 0.08) * 0.5;
        const k = Math.floor(t / 0.06);
        const u = t - k * 0.06;
        const plip = drip(1400 + 900 * ((k * 7) % 3) + u * 9000) * env(u, 0.001, 0.012) * 0.45;
        return spray + plip;
      });
    },
  },
  {
    id: 'sfx_sizzler_fire',
    bus: 'sfx',
    spatial: true,
    priority: 4,
    maxSeconds: 0.15,
    gain: 0.5,
    description: 'Chili Blaster: a fiery "fsht" with a crackle (one per round)',
    render: (rate) => {
      const sw = sweep(rate);
      const nz = noise(41);
      const hp = highpass(rate);
      return make(rate, 0.12, (t) => {
        const pew = sw(t, 1600, 600, 0.08) * env(t, 0.001, 0.03) * 0.7;
        const sizzle = hp(nz(), 2800) * env(t, 0.002, 0.03) * 0.7;
        const crackle = (nz() > 0.93 ? nz() : 0) * env(t, 0.005, 0.04);
        return (pew + sizzle + crackle) * 0.85;
      });
    },
  },
  {
    id: 'sfx_longshot_fire',
    bus: 'sfx',
    spatial: true,
    priority: 7,
    maxSeconds: 0.7,
    gain: 0.9,
    description: 'Peashooter: a lip "PTOO" down a long tube, with a ringing tail',
    render: (rate) => {
      const sw = sweep(rate);
      const ring = sweep(rate);
      const nz = noise(43);
      const lp = lowpass(rate);
      const bp = bandpass(rate);
      return make(rate, 0.6, (t) => {
        const lips = lp(nz(), 1500) * env(t, 0.0008, 0.012) * 1.4;
        const pop = sw(t, 420, 120, 0.05) * env(t, 0.001, 0.03);
        const tube = bp(nz(), 720, 12) * env(t, 0.003, 0.05) * 3;
        const tail = ring(t, 1700, 1620, 0.6) * env(t, 0.02, 0.16) * 0.18;
        return (lips + pop + tube + tail) * 0.85;
      });
    },
  },
  {
    id: 'sfx_seeker_fire',
    bus: 'sfx',
    spatial: true,
    priority: 7,
    maxSeconds: 0.8,
    gain: 0.85,
    description: 'Turnip Rocket: a cork pop, then a fizzing firework whoosh',
    render: (rate) => {
      const nz = noise(47);
      const lp = lowpass(rate);
      const hp = highpass(rate);
      const sw = sweep(rate);
      return make(rate, 0.7, (t) => {
        const cork = sw(t, 900, 350, 0.03) * env(t, 0.0005, 0.015) * 0.7;
        const whoosh = lp(nz(), 400 + 2600 * Math.min(1, t * 2)) * env(t, 0.03, 0.25);
        const fizz = (nz() > 0.9 ? hp(nz(), 4000) : 0) * env(t, 0.05, 0.25) * 0.8;
        return (cork + whoosh + fizz) * 0.85;
      });
    },
  },
  {
    id: 'sfx_pip_fire',
    bus: 'sfx',
    spatial: true,
    priority: 3,
    maxSeconds: 0.12,
    gain: 0.45,
    description: 'Seed Spitter: a quick "ptt" spit',
    render: (rate) => {
      const nz = noise(51);
      const bp = bandpass(rate);
      const sw = sweep(rate);
      return make(rate, 0.07, (t) => {
        const spit = bp(nz(), 3000, 2) * env(t, 0.0005, 0.01) * 2;
        const pop = sw(t, 1100, 600, 0.04) * env(t, 0.001, 0.015) * 0.6;
        return spit + pop;
      });
    },
  },
  {
    id: 'sfx_zapper_fire',
    bus: 'sfx',
    spatial: true,
    priority: 5,
    maxSeconds: 0.35,
    gain: 0.7,
    description: 'Fence Zapper: an electric-fence buzz and snap',
    render: (rate) => {
      const nz = noise(53);
      const hp = highpass(rate);
      const sw = sweep(rate);
      const hum = osc(rate);
      return make(rate, 0.3, (t) => {
        const buzz = Math.sign(hum(120)) * env(t, 0.002, 0.07) * 0.25;
        const crackle = hp(nz(), 1800) * env(t, 0.001, 0.06) * (Math.sin(t * 900) > 0 ? 1 : 0.3);
        const snap = sw(t, 300, 80, 0.1) * env(t, 0.001, 0.05) * 0.6;
        return (buzz + crackle + snap) * 0.8;
      });
    },
  },
  {
    id: 'sfx_grinder_fire',
    bus: 'sfx',
    spatial: true,
    priority: 3,
    maxSeconds: 0.1,
    gain: 0.5,
    description: 'Hay Baler: a chunky "chuk" and a straw rustle (one per round)',
    render: (rate) => {
      const nz = noise(59);
      const bp = bandpass(rate);
      const sw = sweep(rate);
      return make(rate, 0.08, (t) => {
        const chuk = sw(t, 240, 110, 0.04) * env(t, 0.0005, 0.02);
        const straw = bp(nz(), 1800, 1.2) * env(t, 0.001, 0.02) * 1.2;
        return (chuk + straw) * 0.85;
      });
    },
  },
  {
    id: 'sfx_jump_pad',
    bus: 'sfx',
    spatial: true,
    priority: 5,
    maxSeconds: 0.6,
    gain: 0.75,
    description: 'Jump pad launch: a springy "boing" upward sweep',
    render: (rate) => {
      const sw = sweep(rate);
      return make(
        rate,
        0.5,
        (t) => sw(t, 180, 900, 0.35) * env(t, 0.005, 0.15) * (0.8 + 0.2 * Math.sin(t * 70)),
      );
    },
  },
  {
    id: 'sfx_ui_spotted',
    bus: 'ui',
    spatial: false,
    priority: 6,
    maxSeconds: 0.4,
    gain: 0.35,
    description: 'You are spotted: two quick soft pings',
    render: (rate) => {
      const a = sweep(rate);
      return make(rate, 0.32, (t) => {
        const second = t > 0.14 ? env(t - 0.14, 0.003, 0.05) : 0;
        return a(t, 1320, 1320, 1) * (env(t, 0.003, 0.05) + second);
      });
    },
  },
  {
    id: 'sfx_turret_fire',
    bus: 'sfx',
    spatial: true,
    priority: 5,
    maxSeconds: 0.25,
    gain: 0.6,
    description: 'Turret shot: a mechanical "pew" with a metal click',
    render: (rate) => {
      const sw = sweep(rate);
      const nz = noise(41);
      const hp = highpass(rate);
      return make(
        rate,
        0.2,
        (t) =>
          (sw(t, 1300, 400, 0.08) * env(t, 0.001, 0.04) + hp(nz(), 3000) * env(t, 0.0005, 0.006)) *
          0.7,
      );
    },
  },
  {
    id: 'sfx_explosion',
    bus: 'sfx',
    spatial: true,
    priority: 9,
    maxSeconds: 1.4,
    gain: 1,
    description:
      'Big blast (mortar, rocket, pumpkin): a soft boom with a straw-and-feather rustle tail',
    render: (rate) => {
      const sw = sweep(rate);
      const nz = noise(53);
      const lp = lowpass(rate);
      const nz2 = noise(59);
      const bp = bandpass(rate);
      return make(rate, 1.2, (t) => {
        const sub = sw(t, 90, 32, 0.5) * env(t, 0.004, 0.28);
        const burst = lp(nz(), 2800 * Math.exp(-t * 4) + 200) * env(t, 0.002, 0.22) * 1.1;
        const rustle =
          bp(nz2(), 2200, 1) * env(t, 0.08, 0.3) * (0.5 + 0.5 * Math.sin(t * 70)) * 0.5;
        return Math.tanh((sub + burst + rustle) * 1.3) * 0.9;
      });
    },
  },
  {
    id: 'sfx_egg_splat',
    bus: 'sfx',
    spatial: true,
    priority: 8,
    maxSeconds: 0.5,
    gain: 0.9,
    description: 'Egg impact: a shell crack and a wet splat (pitched down for pumpkins)',
    render: (rate) => {
      const nz = noise(61);
      const hp = highpass(rate);
      const lp = lowpass(rate);
      const sw = sweep(rate);
      return make(rate, 0.42, (t) => {
        const crack = hp(nz(), 3000) * env(t, 0.0003, 0.005) * 1.2;
        const splat = lp(nz(), 2400 * Math.exp(-t * 9) + 250) * env(t, 0.002, 0.07) * 1.5;
        const gloop = sw(t, 420, 110, 0.12) * env(t, 0.004, 0.06) * 0.6;
        // Wet drops landing after the splat.
        const drops = (nz() > 0.995 ? 1 : 0) * env(t, 0.05, 0.12) * 0.8;
        return Math.tanh((crack + splat + gloop + drops) * 1.2) * 0.9;
      });
    },
  },
  {
    id: 'sfx_footstep',
    bus: 'sfx',
    spatial: true,
    priority: 1,
    maxSeconds: 0.15,
    gain: 0.3,
    description: 'Snow crunch (snow and rock maps)',
    render: (rate) => {
      const nz = noise(61);
      const lp = lowpass(rate);
      const hp = highpass(rate);
      return make(
        rate,
        0.12,
        (t) => hp(lp(nz(), 2500), 300) * env(t, 0.004, 0.03) * (0.6 + 0.4 * Math.sin(t * 900)),
      );
    },
  },
  {
    id: 'sfx_footstep_grass',
    bus: 'sfx',
    spatial: true,
    priority: 1,
    maxSeconds: 0.15,
    gain: 0.3,
    description: 'Grass and straw footstep (farm maps): a soft swish',
    render: (rate) => {
      const nz = noise(63);
      const bp = bandpass(rate);
      return make(rate, 0.13, (t) => {
        const swish = bp(nz(), 2600 + 1500 * t * 8, 1.2) * window(t, 0, 0.12, 0.03);
        const stalk = (nz() > 0.98 ? nz() : 0) * env(t, 0.01, 0.03);
        return (swish * 1.3 + stalk) * 0.8;
      });
    },
  },
  {
    id: 'sfx_jump',
    bus: 'sfx',
    spatial: true,
    priority: 2,
    maxSeconds: 0.25,
    gain: 0.4,
    description: 'Jump: a little upward whoosh',
    render: (rate) => {
      const nz = noise(67);
      const lp = lowpass(rate);
      return make(rate, 0.22, (t) => lp(nz(), 600 + t * 9000) * env(t, 0.02, 0.06));
    },
  },
  {
    id: 'sfx_hurt',
    bus: 'sfx',
    spatial: false,
    priority: 7,
    maxSeconds: 0.3,
    gain: 0.7,
    description: 'Taking damage: a padded thud',
    render: (rate) => {
      const sw = sweep(rate);
      const nz = noise(71);
      const lp = lowpass(rate);
      return make(
        rate,
        0.25,
        (t) =>
          (sw(t, 160, 70, 0.1) * env(t, 0.002, 0.06) + lp(nz(), 700) * env(t, 0.001, 0.03) * 0.6) *
          0.9,
      );
    },
  },
  // Vehicles (Sprint 7). Engines are live loops (wind.ts); these are the one-shots.
  {
    id: 'sfx_vehicle_boost',
    bus: 'sfx',
    spatial: true,
    priority: 4,
    maxSeconds: 0.7,
    gain: 0.6,
    description: 'Vehicle boost kick: a rising roar-whoosh',
    render: (rate) => {
      const nz = noise(301);
      const lp = lowpass(rate);
      const sw = sweep(rate);
      return make(
        rate,
        0.6,
        (t) =>
          (lp(nz(), 400 + t * 5000) * 1.2 + sw(t, 70, 160, 0.5) * 0.5) * env(t, 0.03, 0.18) * 0.8,
      );
    },
  },
  {
    id: 'sfx_vehicle_impact',
    bus: 'sfx',
    spatial: true,
    priority: 6,
    maxSeconds: 0.5,
    gain: 0.8,
    description: 'Vehicle crash or roadkill: a hollow metal clonk',
    render: (rate) => {
      const nz = noise(307);
      const lp = lowpass(rate);
      return make(rate, 0.45, (t) => {
        const ring = Math.sin(2 * Math.PI * 210 * t) * 0.6 + Math.sin(2 * Math.PI * 337 * t) * 0.4;
        return (ring * env(t, 0.001, 0.09) + lp(nz(), 1800) * env(t, 0.001, 0.03)) * 0.8;
      });
    },
  },
  {
    id: 'sfx_flare',
    bus: 'sfx',
    spatial: true,
    priority: 6,
    maxSeconds: 0.9,
    gain: 0.6,
    description: 'Flare: a pop and a fizzing hiss',
    render: (rate) => {
      const nz = noise(311);
      const hp = highpass(rate);
      const sw = sweep(rate);
      return make(
        rate,
        0.8,
        (t) =>
          sw(t, 900, 300, 0.05) * env(t, 0.001, 0.02) +
          hp(nz(), 2500) * env(t, 0.02, 0.3) * (0.7 + 0.3 * Math.sin(t * 160)) * 0.6,
      );
    },
  },
  {
    id: 'sfx_vehicle_explosion',
    bus: 'sfx',
    spatial: true,
    priority: 10,
    maxSeconds: 2,
    gain: 1,
    description: 'Vehicle destroyed: a big round boom with a metal rattle tail',
    render: (rate) => {
      const sw = sweep(rate);
      const nz = noise(313);
      const lp = lowpass(rate);
      const nz2 = noise(317);
      return make(rate, 1.8, (t) => {
        const sub = sw(t, 70, 25, 0.8) * env(t, 0.005, 0.45);
        const burst = lp(nz(), 2600 * Math.exp(-t * 3) + 150) * env(t, 0.003, 0.4) * 1.2;
        const rattle = (nz2() > 0.97 ? nz2() : 0) * env(t, 0.2, 0.4) * 0.7;
        return Math.tanh((sub + burst + rattle) * 1.4) * 0.9;
      });
    },
  },
  {
    id: 'sfx_ui_lock_warning',
    bus: 'ui',
    spatial: false,
    priority: 9,
    maxSeconds: 0.3,
    gain: 0.45,
    description: 'Missile lock warning: one sharp high beep (repeated by the HUD)',
    render: (rate) => blip(rate, [[1760, 0]], 0.025),
  },
  // UI (2D)
  {
    id: 'sfx_ui_hit',
    bus: 'ui',
    spatial: false,
    priority: 8,
    maxSeconds: 0.2,
    gain: 0.5,
    description: 'Hit marker',
    render: (rate) => blip(rate, [[1320, 0]], 0.03),
  },
  {
    id: 'sfx_ui_kill',
    bus: 'ui',
    spatial: false,
    priority: 9,
    maxSeconds: 0.5,
    gain: 0.55,
    description: 'Kill confirmed: two cowbell clanks',
    render: (rate) => {
      const nz = noise(71);
      const bp = bandpass(rate);
      const bell = (u: number) =>
        u < 0
          ? 0
          : (Math.sign(Math.sin(2 * Math.PI * 562 * u)) +
              Math.sign(Math.sin(2 * Math.PI * 845 * u))) *
            env(u, 0.001, 0.06);
      return make(rate, 0.4, (t) => {
        const raw = bell(t) * 0.7 + bell(t - 0.09);
        return bp(raw + nz() * env(t, 0.0005, 0.004), 800, 2.5) * 1.2;
      });
    },
  },
  {
    id: 'sfx_ui_flag_good',
    bus: 'ui',
    spatial: false,
    priority: 9,
    maxSeconds: 0.9,
    gain: 0.6,
    description: 'Good egg news (we took, captured or returned it): a banjo roll up',
    render: (rate) => {
      const midi = (n: number) => 440 * Math.pow(2, (n - 69) / 12);
      const notes: [number, number][] = [67, 71, 74, 79, 83].map((n, i) => [midi(n), i * 0.075]);
      notes.push([midi(79), 0.38], [midi(86), 0.38]);
      const out = pluck(rate, notes, 0.85, 0.7, 41);
      return make(rate, 0.85, (_t, i) => out[i]! * 0.7);
    },
  },
  {
    id: 'sfx_ui_flag_bad',
    bus: 'ui',
    spatial: false,
    priority: 9,
    maxSeconds: 1.7,
    gain: 0.55,
    description: 'Bad egg news (ours taken or captured): a "wah-wah-wah-waaah" sad trombone',
    render: (rate) => {
      // Four falling notes; the last one wobbles. A muted brassy saw through a moving low-pass.
      const midi = (n: number) => 440 * Math.pow(2, (n - 69) / 12);
      const steps: [number, number, number][] = [
        [62, 0, 0.3],
        [61, 0.32, 0.3],
        [60, 0.64, 0.3],
        [59, 0.96, 0.62],
      ];
      const lp = lowpass(rate);
      let phase = 0;
      return make(rate, 1.62, (t) => {
        let f = 0;
        let w = 0;
        for (const [n, at, len] of steps) {
          const g = window(t, at, len, 0.03);
          if (g > 0) {
            f = midi(n) * (n === 59 ? 1 + 0.025 * Math.sin(2 * Math.PI * 6 * (t - at)) : 1);
            w = g;
          }
        }
        if (!f) return 0;
        phase = (phase + f / rate) % 1;
        const wah = 500 + 1400 * Math.sin(Math.PI * Math.min(1, w));
        return lp(1 - 2 * phase, wah) * w * 0.7;
      });
    },
  },
  {
    id: 'sfx_ui_power_down',
    bus: 'ui',
    spatial: false,
    priority: 8,
    maxSeconds: 1,
    gain: 0.6,
    description: 'Base power lost: a descending wind-down',
    render: (rate) => {
      const sw = sweep(rate);
      return make(rate, 0.9, (t) => Math.tanh(sw(t, 440, 60, 0.8) * 2) * 0.3 * env(t, 0.01, 0.4));
    },
  },
  {
    id: 'sfx_ui_power_up',
    bus: 'ui',
    spatial: false,
    priority: 8,
    maxSeconds: 1,
    gain: 0.6,
    description: 'Base power restored: a rising spin-up',
    render: (rate) => {
      const sw = sweep(rate);
      return make(rate, 0.8, (t) => Math.tanh(sw(t, 80, 520, 0.6) * 2) * 0.3 * env(t, 0.05, 0.3));
    },
  },
  {
    id: 'sfx_ui_click',
    bus: 'ui',
    spatial: false,
    priority: 5,
    maxSeconds: 0.1,
    gain: 0.4,
    description: 'Menu click',
    render: (rate) => blip(rate, [[1760, 0]], 0.012),
  },
];

SOUNDS.push(...ANIMAL_SOUNDS);

export const SOUND_INDEX = new Map(SOUNDS.map((s) => [s.id, s]));
