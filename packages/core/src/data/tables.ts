import netTable from './DT_Net.json';
import testTerrain from './maps/test_terrain.json';
import routeTimer from './maps/route_timer.json';
import ctfFrostline from './maps/ctf_frostline.json';
import ctfEmberfall from './maps/ctf_emberfall.json';
import ctfVerdance from './maps/ctf_verdance.json';
import ctfCluckridge from './maps/ctf_cluckridge.json';
import ctfDuskreach from './maps/ctf_duskreach.json';
import arenaKiln from './maps/arena_kiln.json';
import arenaGlade from './maps/arena_glade.json';
import trialCanyon from './maps/trial_canyon.json';
import type { MapDef } from '../terrain/map.js';
import { applyVariant, splitMapId } from '../terrain/variants.js';

/**
 * Data tables: every tunable value lives in a JSON table, never hard-coded.
 * Each table has a schema of numeric ranges checked at load (and in CI), so a
 * bad edit fails fast instead of producing a weird game.
 */

export interface NetRow {
  tickRate: number;
  snapshotRate: number;
  maxPlayers: number;
  clientTimeoutMs: number;
  /** Timeout before a client's first input: it is loading the map. */
  loadingTimeoutMs: number;
  /** Players beyond this distance (m) update every 2nd snapshot (interest management). */
  interestMidM: number;
  /** Players beyond this distance (m) update every 3rd snapshot. */
  interestFarM: number;
  maxMessageBytes: number;
  maxMessagesPerSecond: number;
}

type Schema<T> = { [K in keyof T]: [min: number, max: number] };

const NetSchema: Schema<NetRow> = {
  tickRate: [10, 240],
  snapshotRate: [5, 120],
  maxPlayers: [2, 128],
  clientTimeoutMs: [1000, 120000],
  loadingTimeoutMs: [1000, 300000],
  interestMidM: [50, 100000],
  interestFarM: [50, 100000],
  maxMessageBytes: [256, 1 << 20],
  maxMessagesPerSecond: [10, 10000],
};

export interface DataTable<T> {
  table: string;
  rows: Record<string, T>;
}

export function validateTable<T extends object>(t: DataTable<T>, schema: Schema<T>): DataTable<T> {
  for (const [rowName, row] of Object.entries(t.rows)) {
    for (const key of Object.keys(schema) as (keyof T)[]) {
      const v = row[key];
      const [min, max] = schema[key];
      if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max) {
        throw new Error(
          `${t.table}.${rowName}.${String(key)} = ${String(v)} is outside [${min}, ${max}]`,
        );
      }
    }
    for (const key of Object.keys(row)) {
      if (!(key in schema)) throw new Error(`${t.table}.${rowName}: unknown column "${key}"`);
    }
  }
  return t;
}

export function getRow<T>(t: DataTable<T>, name: string): T {
  const row = t.rows[name];
  if (!row) throw new Error(`${t.table}: no row "${name}"`);
  return row;
}

export const Tables = {
  net: validateTable(netTable as DataTable<NetRow>, NetSchema),
};

export const Maps: Record<string, MapDef> = {
  test_terrain: testTerrain as MapDef,
  route_timer: routeTimer as MapDef,
  ctf_frostline: ctfFrostline as MapDef,
  ctf_emberfall: ctfEmberfall as MapDef,
  ctf_verdance: ctfVerdance as MapDef,
  ctf_duskreach: ctfDuskreach as MapDef,
  ctf_cluckridge: ctfCluckridge as MapDef,
  arena_kiln: arenaKiln as MapDef,
  arena_glade: arenaGlade as MapDef,
  trial_canyon: trialCanyon as unknown as MapDef,
};

/**
 * A map by id, including player-count variants (`ctf_frostline@16`). Use this instead of
 * indexing Maps, which holds only the authored maps.
 */
export function mapDef(id: string): MapDef | undefined {
  const { base, variant } = splitMapId(id);
  const def = Maps[base];
  if (!def) return undefined;
  if (!variant) return id === base ? def : undefined;
  if (variant === '32' || !def.variants?.[variant]) return undefined;
  return applyVariant(def, variant);
}

/** Maps that host Arena (an arena server's vote offers these). */
export const ARENA_MAPS = Object.values(Maps)
  .filter((m) => m.modes?.includes('arena'))
  .map((m) => m.id);

/** Maps that host Capture the Flag (the end-of-match vote offers these). */
export const CTF_MAPS = Object.values(Maps)
  .filter((m) => m.modes?.includes('ctf'))
  .map((m) => m.id);

export function netConfig(row = 'Default'): NetRow {
  return getRow(Tables.net, row);
}
