/**
 * Feature flags (the equivalent of console variables). Unfinished features
 * merge early behind a flag that defaults to OFF, so main is always playable.
 *
 * Override on the client with URL params (?flag.debug.SlopeBands=1), on the
 * server with SPECTRUM_FLAGS="debug.SlopeBands=1,net.Foo=0", or at runtime
 * from the dev console.
 */

export interface FlagDef {
  name: string;
  default: boolean;
  description: string;
  /** Sprint that introduced the flag; flags for launch features must be removed by Gate 4. */
  sprint: number;
}

const defs = new Map<string, FlagDef>();

export function defineFlag(def: FlagDef): FlagDef {
  if (defs.has(def.name)) throw new Error(`Flag ${def.name} defined twice`);
  if (!/^[a-z]+(\.[A-Za-z0-9]+)+$/.test(def.name)) {
    throw new Error(`Flag name "${def.name}" must look like area.Feature.Name`);
  }
  defs.set(def.name, def);
  return def;
}

export function allFlagDefs(): FlagDef[] {
  return [...defs.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** A set of flag values. Each server and client owns one; tests create their own. */
export class Flags {
  private values = new Map<string, boolean>();

  get(name: string): boolean {
    const def = defs.get(name);
    if (!def) throw new Error(`Unknown flag ${name}`);
    return this.values.get(name) ?? def.default;
  }

  set(name: string, value: boolean): void {
    if (!defs.has(name)) throw new Error(`Unknown flag ${name}`);
    this.values.set(name, value);
  }

  reset(): void {
    this.values.clear();
  }

  /** Apply "a.B=1,c.D=0" style overrides. Unknown names are reported, not fatal. */
  applyString(spec: string | undefined): string[] {
    const unknown: string[] = [];
    if (!spec) return unknown;
    for (const part of spec.split(',')) {
      const [name, raw] = part.split('=').map((s) => s.trim());
      if (!name) continue;
      if (!defs.has(name)) {
        unknown.push(name);
        continue;
      }
      this.set(name, raw === undefined || raw === '1' || raw === 'true' || raw === 'on');
    }
    return unknown;
  }

  /** Apply overrides from URL search params of the form flag.<name>=1. */
  applySearchParams(params: URLSearchParams): string[] {
    const parts: string[] = [];
    params.forEach((v, k) => {
      if (k.startsWith('flag.')) parts.push(`${k.slice(5)}=${v}`);
    });
    return this.applyString(parts.join(','));
  }

  snapshot(): Record<string, boolean> {
    const out: Record<string, boolean> = {};
    for (const d of allFlagDefs()) out[d.name] = this.get(d.name);
    return out;
  }
}

// ---- Flag registry. Every flag in the game is declared here. ----

export const FLAG_SLOPE_BANDS = defineFlag({
  name: 'debug.Terrain.SlopeBands',
  default: false,
  description:
    'Tint terrain by slope angle (green < 15, yellow < 30, orange < 45, red >= 45 degrees).',
  sprint: 1,
});

export const FLAG_NET_STATS = defineFlag({
  name: 'debug.Net.Stats',
  default: false,
  description: 'Show ping, snapshot rate and server tick in the corner.',
  sprint: 1,
});

export const FLAG_NEW_SKI = defineFlag({
  name: 'jet.Movement.UseNewSki',
  default: true,
  description:
    'Sprint 2 player controller: skiing, jetting and walking on the shared movement code. Off falls back to the Sprint 1 free-fly spectator (kill switch).',
  sprint: 2,
});

export const FLAG_MOVEMENT_DEBUG = defineFlag({
  name: 'debug.Movement.Overlay',
  default: false,
  description:
    'Movement debug overlay: velocity arrow, mode, energy, ground normal, prediction stats (F3).',
  sprint: 2,
});

export const FLAG_PROJECTILE_FAST_FORWARD = defineFlag({
  name: 'net.Projectile.FastForward',
  default: true,
  description:
    "Server fast-forwards new projectiles by the shooter's round trip (capped at 150 ms) so they line up with the shooter's prediction. Off: spawn at the shooter's current position with no catch-up.",
  sprint: 3,
});

export const FLAG_SELF_SPLASH_PREDICTION = defineFlag({
  name: 'net.SelfSplash.InSim',
  default: true,
  description:
    "A player's own explosive shots also fly inside their simulation, and their splash on the shooter (disc jumps) is applied there: the same input on the server and in prediction, so disc jumps never correct. Off: the server's projectile pushes the shooter at server time and the client corrects.",
  sprint: 5,
});

export const FLAG_RECONCILE_SMOOTHING = defineFlag({
  name: 'net.Reconcile.Smoothing',
  default: true,
  description:
    'Fade prediction corrections out over about 100 ms instead of snapping the local player to the corrected position.',
  sprint: 3,
});

export const FLAG_NET_OVERLAY = defineFlag({
  name: 'debug.Net.Overlay',
  default: false,
  description:
    'Network debug overlay: ping, corrections per minute, packet loss, server tick time, bandwidth (F6).',
  sprint: 3,
});

export const FLAG_VOICE = defineFlag({
  name: 'online.Voice.Enabled',
  default: true,
  description:
    'Team voice chat (WebRTC between teammates, signalled through the game server). Kill switch.',
  sprint: 8,
});

export const FLAG_CHAT = defineFlag({
  name: 'online.Chat.Enabled',
  default: true,
  description: 'Text chat (team and all). Kill switch.',
  sprint: 8,
});
