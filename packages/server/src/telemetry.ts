import {
  VEHICLE_NAMES,
  DEPLOYABLE_NAMES,
  PACK_NAMES,
  WEAPON_NAMES,
  WEAPONS,
  WeaponCategory,
  type Loadout,
} from '@spectrum/core';

/** Per-weapon counters for one match. */
export interface WeaponTelemetry {
  shots: number;
  /** Hits on players (structures are counted apart). */
  hits: number;
  damage: number;
  kills: number;
  /** Direct projectile hits on airborne players. */
  midairs: number;
  structureDamage: number;
}

/**
 * One match's telemetry (TDD 11). Written as JSON lines to the telemetry
 * directory at the end of every match, logged as `match summary`, and read by
 * `npm run report:telemetry`.
 */
export interface MatchSummary {
  map: string;
  endedAt: string;
  durationSeconds: number;
  players: number;
  bots: number;
  captures: [number, number];
  winner: number;
  kills: number;
  suicides: number;
  midairs: number;
  midairKills: number;
  flagTakes: number;
  structuresDestroyed: number;
  grenadesThrown: number;
  weapons: Record<string, WeaponTelemetry>;
  /** Spawns by class, pack and deployable (a class pick is a life lived in it). */
  classPicks: Record<string, number>;
  packPicks: Record<string, number>;
  deployablePicks: Record<string, number>;
  deploys: Record<string, number>;
  /** Vehicles taken from Launch Pads and destroyed, by kind (Sprint 7; absent in older files). */
  vehicleSpawns?: Record<string, number>;
  vehiclesDestroyed?: Record<string, number>;
}

const blank = (): WeaponTelemetry => ({
  shots: 0,
  hits: 0,
  damage: 0,
  kills: 0,
  midairs: 0,
  structureDamage: 0,
});
const bump = (r: Record<string, number>, k: string, n = 1) => (r[k] = (r[k] ?? 0) + n);

export class Telemetry {
  private s!: Omit<
    MatchSummary,
    'endedAt' | 'durationSeconds' | 'players' | 'bots' | 'captures' | 'winner'
  >;
  private startTick = 0;

  constructor(private map: string) {
    this.reset(map, 0);
  }

  /** Start counting a new match (the Playing phase began). */
  reset(map: string, tick: number): void {
    this.map = map;
    this.startTick = tick;
    this.s = {
      map,
      kills: 0,
      suicides: 0,
      midairs: 0,
      midairKills: 0,
      flagTakes: 0,
      structuresDestroyed: 0,
      grenadesThrown: 0,
      weapons: {},
      classPicks: {},
      packPicks: {},
      deployablePicks: {},
      deploys: {},
      vehicleSpawns: {},
      vehiclesDestroyed: {},
    };
  }

  private w(weapon: number): WeaponTelemetry | null {
    const name = WEAPON_NAMES[weapon];
    if (!name) return null;
    return (this.s.weapons[name] ??= blank());
  }

  shot(weapon: number): void {
    const w = this.w(weapon);
    if (!w) return;
    w.shots++;
    if (WEAPONS[weapon]!.category === WeaponCategory.Grenade) this.s.grenadesThrown++;
  }

  hit(weapon: number, damage: number, midair: boolean, structure: boolean): void {
    const w = this.w(weapon);
    if (!w) return;
    if (structure) {
      w.structureDamage += damage;
      return;
    }
    w.hits++;
    w.damage += damage;
    if (midair) {
      w.midairs++;
      this.s.midairs++;
    }
  }

  kill(weapon: number, midair: boolean, self: boolean): void {
    if (self) {
      this.s.suicides++;
      return;
    }
    this.s.kills++;
    if (midair) this.s.midairKills++;
    const w = this.w(weapon);
    if (w) w.kills++;
  }

  spawn(l: Loadout): void {
    bump(this.s.classPicks, l.armor);
    bump(this.s.packPicks, PACK_NAMES[l.pack] ?? '?');
    bump(this.s.deployablePicks, DEPLOYABLE_NAMES[l.deployable] ?? '?');
  }

  deploy(deployable: number): void {
    bump(this.s.deploys, DEPLOYABLE_NAMES[deployable] ?? '?');
  }

  vehicleSpawn(kind: number): void {
    bump((this.s.vehicleSpawns ??= {}), VEHICLE_NAMES[kind] ?? '?');
  }

  vehicleDestroyed(kind: number): void {
    bump((this.s.vehiclesDestroyed ??= {}), VEHICLE_NAMES[kind] ?? '?');
  }

  flagTake(): void {
    this.s.flagTakes++;
  }

  structureDestroyed(): void {
    this.s.structuresDestroyed++;
  }

  /** The match so far, as it would be written now. */
  summary(
    tick: number,
    tickRate: number,
    extra: Pick<MatchSummary, 'players' | 'bots' | 'captures' | 'winner'>,
  ): MatchSummary {
    const weapons: Record<string, WeaponTelemetry> = {};
    for (const [k, v] of Object.entries(this.s.weapons))
      weapons[k] = {
        ...v,
        damage: Math.round(v.damage),
        structureDamage: Math.round(v.structureDamage),
      };
    return {
      ...this.s,
      map: this.map,
      weapons,
      endedAt: new Date().toISOString(),
      durationSeconds: Math.round((tick - this.startTick) / tickRate),
      ...extra,
    };
  }
}

/**
 * Kill share per carried weapon across matches. The balance target (GDD,
 * Sprint 6): no weapon above 25% of kills.
 */
export function killShares(
  summaries: readonly MatchSummary[],
): { weapon: string; kills: number; share: number }[] {
  const kills: Record<string, number> = {};
  let total = 0;
  for (const m of summaries)
    for (const [name, w] of Object.entries(m.weapons)) {
      const i = WEAPON_NAMES.indexOf(name);
      if (i < 0 || WEAPONS[i]!.category === WeaponCategory.Structure || WEAPONS[i]!.damage <= 0)
        continue;
      bump(kills, name, w.kills);
      total += w.kills;
    }
  return Object.entries(kills)
    .map(([weapon, k]) => ({ weapon, kills: k, share: total ? k / total : 0 }))
    .sort((a, b) => b.kills - a.kills);
}

/**
 * Share of all kills made with vehicles (their guns, roadkills and wreck
 * blasts). The Sprint 7 target: under 20%.
 */
export function vehicleKillShare(summaries: readonly MatchSummary[]): {
  kills: number;
  total: number;
  share: number;
} {
  let kills = 0;
  let total = 0;
  for (const m of summaries)
    for (const [name, w] of Object.entries(m.weapons)) {
      const i = WEAPON_NAMES.indexOf(name);
      if (i < 0 || WEAPONS[i]!.category === WeaponCategory.Structure) continue;
      total += w.kills;
      if (WEAPONS[i]!.category === WeaponCategory.Vehicle) kills += w.kills;
    }
  return { kills, total, share: total ? kills / total : 0 };
}
