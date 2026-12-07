/**
 * Sound recipes (audio v1). Like the art, every sound is a recipe: a pure
 * function that synthesises samples (mono, at the given rate) from
 * oscillators, filtered noise and envelopes. No files to download, nothing to
 * license, and the asset validator renders each one in Node to check its
 * length, peak and budget. Sounds are built once at start-up.
 *
 * Style (art direction for audio): punchy, toy-like, bright on top, soft
 * low end; no realistic gunfire.
 */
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

// ---------------------------------------------------------------- synthesis helpers

/** Deterministic noise source. */
function noise(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 2147483648 - 1;
  };
}

/** One-pole low-pass state (cutoff in Hz, may change per sample). */
function lowpass(rate: number) {
  let y = 0;
  return (x: number, hz: number) => {
    const a = 1 - Math.exp((-2 * Math.PI * hz) / rate);
    y += a * (x - y);
    return y;
  };
}
function highpass(rate: number) {
  const lp = lowpass(rate);
  return (x: number, hz: number) => x - lp(x, hz);
}

const env = (t: number, attack: number, decay: number) =>
  t < attack ? t / attack : Math.exp(-(t - attack) / decay);

function make(rate: number, seconds: number, fn: (t: number, i: number) => number): Float32Array {
  const n = Math.ceil(rate * seconds);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = fn(i / rate, i);
  // Fade the last 5 ms to avoid a click.
  const fade = Math.min(n, Math.ceil(rate * 0.005));
  for (let i = 0; i < fade; i++) out[n - 1 - i]! *= i / fade;
  // Master: peak at most 0.95 (gains in the defs set loudness, not the recipe).
  let peak = 0;
  for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(out[i]!));
  if (peak > 0.95) for (let i = 0; i < n; i++) out[i]! *= 0.95 / peak;
  return out;
}

/** Sine sweep: frequency from f0 to f1 exponentially over `dur`. */
function sweep(rate: number) {
  let phase = 0;
  return (t: number, f0: number, f1: number, dur: number) => {
    const f = f0 * Math.pow(f1 / f0, Math.min(1, t / dur));
    phase += (2 * Math.PI * f) / rate;
    return Math.sin(phase);
  };
}

/** A short musical blip (UI): sine plus a soft octave, quick decay. */
function blip(rate: number, notes: readonly [number, number][], decay = 0.08): Float32Array {
  const end = Math.max(...notes.map(([, at]) => at)) + decay * 6;
  return make(rate, end, (t) => {
    let s = 0;
    for (const [f, at] of notes) {
      if (t < at) continue;
      const u = t - at;
      const e = env(u, 0.004, decay);
      s += (Math.sin(2 * Math.PI * f * u) + 0.3 * Math.sin(4 * Math.PI * f * u)) * e;
    }
    return s * 0.45;
  });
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
    description: 'Disc launcher: a round "whoomp" with a bright ring',
    render: (rate) => {
      const sw = sweep(rate);
      const nz = noise(11);
      const lp = lowpass(rate);
      const ring = sweep(rate);
      return make(rate, 0.35, (t) => {
        const body = sw(t, 320, 70, 0.12) * env(t, 0.003, 0.07);
        const air = lp(nz(), 2400 - t * 5000) * env(t, 0.001, 0.04) * 0.7;
        const shine = ring(t, 1800, 1500, 0.3) * env(t, 0.01, 0.06) * 0.15;
        return (body + air + shine) * 0.9;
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
    description: 'Chaingun: a tight, clicky zap (one per round)',
    render: (rate) => {
      const nz = noise(23);
      const hp = highpass(rate);
      const sw = sweep(rate);
      return make(rate, 0.09, (t) => {
        const click = hp(nz(), 1500) * env(t, 0.0005, 0.012);
        const zap = sw(t, 900, 300, 0.05) * env(t, 0.001, 0.02) * 0.6;
        return (click + zap) * 0.8;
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
    description: 'Grenade launcher: a hollow "thoonk"',
    render: (rate) => {
      const sw = sweep(rate);
      const sw2 = sweep(rate);
      return make(rate, 0.3, (t) => {
        const a = sw(t, 180, 110, 0.15) * env(t, 0.002, 0.09);
        const b = sw2(t, 520, 330, 0.1) * env(t, 0.002, 0.03) * 0.4;
        return (a + b) * 0.9;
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
    description: 'Mortar: deep launch thump with a rising whistle',
    render: (rate) => {
      const sw = sweep(rate);
      const wh = sweep(rate);
      const nz = noise(31);
      const lp = lowpass(rate);
      return make(rate, 0.7, (t) => {
        const thump = sw(t, 110, 40, 0.2) * env(t, 0.003, 0.14);
        const puff = lp(nz(), 800) * env(t, 0.002, 0.08) * 0.8;
        const whistle = wh(t, 600, 1400, 0.6) * env(t, 0.1, 0.2) * 0.12 * Math.min(1, t * 8);
        return (thump + puff + whistle) * 0.95;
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
    description: 'Repair beam pulse: a warm sparkly chirp',
    render: (rate) => {
      const sw = sweep(rate);
      return make(
        rate,
        0.25,
        (t) => sw(t, 700, 1050, 0.2) * env(t, 0.01, 0.06) * (0.7 + 0.3 * Math.sin(t * 160)),
      );
    },
  },
  {
    id: 'sfx_sizzler_fire',
    bus: 'sfx',
    spatial: true,
    priority: 4,
    maxSeconds: 0.15,
    gain: 0.5,
    description: 'Burst rifle: a bright fizzing pew (one per round)',
    render: (rate) => {
      const sw = sweep(rate);
      const nz = noise(41);
      const hp = highpass(rate);
      return make(rate, 0.12, (t) => {
        const pew = sw(t, 2200, 700, 0.08) * env(t, 0.001, 0.035);
        const fizz = hp(nz(), 3000) * env(t, 0.001, 0.02) * 0.4;
        return (pew + fizz) * 0.85;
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
    description: 'Energy sniper: a charged crack with a ringing tail',
    render: (rate) => {
      const sw = sweep(rate);
      const ring = sweep(rate);
      const nz = noise(43);
      const hp = highpass(rate);
      return make(rate, 0.6, (t) => {
        const crack = hp(nz(), 2500) * env(t, 0.0005, 0.015);
        const zap = sw(t, 3000, 400, 0.12) * env(t, 0.001, 0.06) * 0.7;
        const tail = ring(t, 1500, 1400, 0.6) * env(t, 0.01, 0.18) * 0.25;
        return (crack + zap + tail) * 0.9;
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
    description: 'Missile launch: a whoosh that rises as it leaves',
    render: (rate) => {
      const nz = noise(47);
      const lp = lowpass(rate);
      const sw = sweep(rate);
      return make(rate, 0.7, (t) => {
        const whoosh = lp(nz(), 400 + 3000 * Math.min(1, t * 2)) * env(t, 0.02, 0.25);
        const tone = sw(t, 200, 500, 0.5) * env(t, 0.01, 0.2) * 0.3;
        return (whoosh + tone) * 0.9;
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
    description: 'Sidearm: a small, round "pip"',
    render: (rate) => {
      const sw = sweep(rate);
      return make(rate, 0.09, (t) => sw(t, 1400, 900, 0.05) * env(t, 0.001, 0.025));
    },
  },
  {
    id: 'sfx_zapper_fire',
    bus: 'sfx',
    spatial: true,
    priority: 5,
    maxSeconds: 0.35,
    gain: 0.7,
    description: 'Melee shock: a crackling electric snap',
    render: (rate) => {
      const nz = noise(53);
      const hp = highpass(rate);
      const sw = sweep(rate);
      return make(rate, 0.3, (t) => {
        const crackle = hp(nz(), 1800) * env(t, 0.001, 0.08) * (Math.sin(t * 900) > 0 ? 1 : 0.3);
        const snap = sw(t, 300, 80, 0.1) * env(t, 0.001, 0.05) * 0.6;
        return (crackle + snap) * 0.85;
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
    description: 'Heavy chaingun: a low, chunky thud-click (one per round)',
    render: (rate) => {
      const nz = noise(59);
      const lp = lowpass(rate);
      const sw = sweep(rate);
      return make(rate, 0.07, (t) => {
        const thud = sw(t, 260, 120, 0.04) * env(t, 0.0005, 0.02);
        const grit = lp(nz(), 2500) * env(t, 0.0005, 0.01) * 0.6;
        return (thud + grit) * 0.9;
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
    description: 'Explosion: soft sub boom under a crackly noise burst (toy-like, not violent)',
    render: (rate) => {
      const sw = sweep(rate);
      const nz = noise(53);
      const lp = lowpass(rate);
      const nz2 = noise(59);
      return make(rate, 1.2, (t) => {
        const sub = sw(t, 90, 32, 0.5) * env(t, 0.004, 0.28);
        const burst = lp(nz(), 3200 * Math.exp(-t * 4) + 200) * env(t, 0.002, 0.25) * 1.1;
        const crackle = (nz2() > 0.985 ? nz2() : 0) * env(t, 0.05, 0.25) * 0.8;
        return Math.tanh((sub + burst + crackle) * 1.3) * 0.9;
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
    description: 'Snow crunch',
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
  {
    id: 'sfx_flag_alarm',
    bus: 'ambience',
    spatial: true,
    priority: 6,
    maxSeconds: 1.2,
    gain: 0.7,
    description: 'Base alarm when a flag is taken (heard near the base)',
    render: (rate) => {
      let ph = 0;
      return make(rate, 1.0, (t) => {
        const f = Math.floor(t * 6) % 2 ? 660 : 880;
        ph += (2 * Math.PI * f) / rate;
        return Math.sign(Math.sin(ph)) * 0.25 * env(t % (1 / 6), 0.005, 0.08);
      });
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
    gain: 0.6,
    description: 'Kill confirmed: two rising notes',
    render: (rate) =>
      blip(
        rate,
        [
          [880, 0],
          [1320, 0.07],
        ],
        0.06,
      ),
  },
  {
    id: 'sfx_ui_flag_good',
    bus: 'ui',
    spatial: false,
    priority: 9,
    maxSeconds: 0.9,
    gain: 0.6,
    description: 'Good flag news (we took, captured or returned): bright arpeggio',
    render: (rate) =>
      blip(
        rate,
        [
          [523, 0],
          [659, 0.08],
          [784, 0.16],
          [1047, 0.24],
        ],
        0.08,
      ),
  },
  {
    id: 'sfx_ui_flag_bad',
    bus: 'ui',
    spatial: false,
    priority: 9,
    maxSeconds: 0.9,
    gain: 0.6,
    description: 'Bad flag news (ours taken or captured): falling minor notes',
    render: (rate) =>
      blip(
        rate,
        [
          [784, 0],
          [622, 0.1],
          [523, 0.2],
        ],
        0.09,
      ),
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

export const SOUND_INDEX = new Map(SOUNDS.map((s) => [s.id, s]));
