import ctfTable from '../data/DT_CTF.json';
import structureTable from '../data/DT_Structures.json';
import turretTable from '../data/DT_Turrets.json';
import { getRow, validateTable, type DataTable } from '../data/tables.js';
import type { ArmorMovement } from '../movement/params.js';
import { weaponId } from '../combat/weapons.js';

/** One row of DT_CTF. */
export interface CtfRules {
  matchSeconds: number;
  captureLimit: number;
  warmupSeconds: number;
  minPlayersToStart: number;
  endSeconds: number;
  flagReturnSeconds: number;
  pickupRadius: number;
  captureRadius: number;
  dropTossSpeed: number;
  carrierMaxSpeedScale: number;
  carrierEnergyRegenScale: number;
  carrierJetForceScale: number;
  teamImbalanceMax: number;
  botFill: number;
  captureScore: number;
  returnScore: number;
  killScore: number;
  repairScorePer100: number;
  destroyScore: number;
}

export interface StructureDef {
  health: number;
  onlineFraction: number;
  radius: number;
  height: number;
  range: number;
}

export interface TurretDef {
  health: number;
  range: number;
  turnDegPerTick: number;
  fireConeDeg: number;
  needsPower: number;
  radius: number;
  height: number;
  /** 0 = aims at where the target is, 1 = perfect lead. */
  leadQuality: number;
}

export const CtfTable = validateTable(ctfTable as DataTable<CtfRules>, {
  matchSeconds: [30, 7200],
  captureLimit: [1, 50],
  warmupSeconds: [0, 300],
  minPlayersToStart: [1, 64],
  endSeconds: [3, 120],
  flagReturnSeconds: [1, 300],
  pickupRadius: [0.5, 10],
  captureRadius: [0.5, 15],
  dropTossSpeed: [0, 30],
  carrierMaxSpeedScale: [0.1, 1],
  carrierEnergyRegenScale: [0, 1],
  carrierJetForceScale: [0.1, 1],
  teamImbalanceMax: [0, 8],
  botFill: [0, 64],
  captureScore: [0, 1000],
  returnScore: [0, 1000],
  killScore: [0, 1000],
  repairScorePer100: [0, 1000],
  destroyScore: [0, 1000],
});

export const StructureTable = validateTable(structureTable as DataTable<StructureDef>, {
  health: [1, 10000],
  onlineFraction: [0.01, 1],
  radius: [0.1, 10],
  height: [0.2, 20],
  range: [0, 1000],
});

export const TurretTable = validateTable(turretTable as DataTable<TurretDef>, {
  health: [1, 10000],
  range: [1, 1000],
  turnDegPerTick: [0.1, 45],
  fireConeDeg: [0.1, 45],
  needsPower: [0, 1],
  radius: [0.1, 5],
  height: [0.2, 10],
  leadQuality: [0, 1],
});

export const TURRET_NAMES = Object.keys(TurretTable.rows);
/** Weapon fired by each turret row (DT_Weapons row `<turret>Bolt`). */
export const TURRET_WEAPONS = TURRET_NAMES.map((n) => weaponId(`${n}Bolt`));

export function ctfRules(row = 'Default'): CtfRules {
  return getRow(CtfTable, row);
}

const carrierCache = new WeakMap<ArmorMovement, ArmorMovement>();

/**
 * Movement while carrying the flag: lower top speed, weaker jets, slower
 * energy regen. Part of the shared simulation (the carrying bit is in the
 * combat state), so prediction and the server agree.
 */
export function carrierMovement(p: ArmorMovement, rules = ctfRules()): ArmorMovement {
  let c = carrierCache.get(p);
  if (!c) {
    c = {
      ...p,
      maxSpeed: p.maxSpeed * rules.carrierMaxSpeedScale,
      energyRegen: p.energyRegen * rules.carrierEnergyRegenScale,
      jetForce: p.jetForce * rules.carrierJetForceScale,
      jetDirForce: p.jetDirForce * rules.carrierJetForceScale,
    };
    carrierCache.set(p, c);
  }
  return c;
}
