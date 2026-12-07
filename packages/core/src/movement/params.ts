import armorTable from '../data/DT_ArmorMovement.json';
import { validateTable, type DataTable } from '../data/tables.js';
import { fnv1a } from '../math/checksum.js';

export type ArmorClass = 'Light' | 'Medium' | 'Heavy';
export const ARMOR_CLASSES: readonly ArmorClass[] = ['Light', 'Medium', 'Heavy'];

/** One row of DT_ArmorMovement. Every movement number lives here, never in code. */
export interface ArmorMovement {
  mass: number;
  gravity: number;
  radius: number;
  height: number;
  eyeHeight: number;
  walkSpeed: number;
  groundAccel: number;
  maxWalkSlopeDeg: number;
  jumpImpulse: number;
  skiFriction: number;
  skiAccel: number;
  airAccel: number;
  airControl: number;
  airSpeedCap: number;
  jetForce: number;
  jetDirForce: number;
  energyMax: number;
  jetDrain: number;
  energyRegen: number;
  drag: number;
  landingPenalty: number;
  maxSpeed: number;
}

type Range = [min: number, max: number];

/** Allowed ranges; also drive the tuning console's sliders. */
export const ArmorMovementSchema: { [K in keyof ArmorMovement]: Range } = {
  mass: [40, 400],
  gravity: [1, 30],
  radius: [0.2, 1.5],
  height: [1, 3.5],
  eyeHeight: [0.8, 3.2],
  walkSpeed: [1, 20],
  groundAccel: [5, 200],
  maxWalkSlopeDeg: [10, 70],
  jumpImpulse: [0, 20],
  skiFriction: [0, 0.5],
  skiAccel: [0, 15],
  airAccel: [0, 40],
  airControl: [0, 1],
  airSpeedCap: [0, 80],
  jetForce: [0, 10000],
  jetDirForce: [0, 5000],
  energyMax: [10, 500],
  jetDrain: [0, 200],
  energyRegen: [0, 200],
  drag: [0, 0.01],
  landingPenalty: [0, 1],
  maxSpeed: [20, 400],
};

export const ArmorMovementTable = validateTable(
  armorTable as DataTable<ArmorMovement>,
  ArmorMovementSchema,
);

export function armorMovement(armor: ArmorClass): ArmorMovement {
  const row = ArmorMovementTable.rows[armor];
  if (!row) throw new Error(`DT_ArmorMovement: no row ${armor}`);
  return { ...row };
}

/** Clamp every value into its schema range (for tuning-console input). */
export function sanitizeMovement(p: ArmorMovement): ArmorMovement {
  const out = { ...p };
  for (const k of Object.keys(ArmorMovementSchema) as (keyof ArmorMovement)[]) {
    const [lo, hi] = ArmorMovementSchema[k];
    const v = Number(out[k]);
    out[k] = Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : lo;
  }
  return out;
}

/** Checksum of a parameter set so client and server can prove they simulate with the same numbers. */
export function movementChecksum(p: ArmorMovement): number {
  const keys = Object.keys(ArmorMovementSchema) as (keyof ArmorMovement)[];
  return fnv1a(new Float64Array(keys.map((k) => p[k])));
}
