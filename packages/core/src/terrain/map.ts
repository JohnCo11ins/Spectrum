import { generateTerrain, type TerrainParams } from './generate.js';
import type { Heightfield } from './heightfield.js';
import { DEG2RAD } from '../math/dmath.js';
import type { Waypoint } from '../ai/autopilot.js';

export type TeamId = 0 | 1;

/** Placeholder (grey-box) solid block, positioned relative to the ground under it. */
export interface BlockDef {
  name: string;
  /** x, height of block bottom above the terrain, z */
  position: [number, number, number];
  size: [number, number, number];
  yawDeg?: number;
}

export interface BaseDef {
  team: TeamId;
  name: string;
  center: [number, number];
  blocks: BlockDef[];
  spawns: [number, number][];
}

/** A timing gate: a vertical cylinder of `radius` around (x, z). */
export interface CheckpointDef {
  name: string;
  kind: 'start' | 'finish' | 'gate';
  x: number;
  z: number;
  radius: number;
}

/** An intended line through a route map, with waypoints for the autopilot. */
export interface RouteDef {
  name: string;
  risk: 'low' | 'medium' | 'high';
  description: string;
  /** Name of the gate that identifies this line. */
  gate: string;
  waypoints: Waypoint[];
}

export interface MapDef {
  id: string;
  name: string;
  description: string;
  terrain: TerrainParams;
  bases: BaseDef[];
  checkpoints?: CheckpointDef[];
  routes?: RouteDef[];
}

export interface ResolvedBlock {
  name: string;
  team: TeamId | null;
  /** World-space centre. */
  center: [number, number, number];
  size: [number, number, number];
  yaw: number;
}

export interface LoadedMap {
  def: MapDef;
  terrain: Heightfield;
  checksum: number;
  blocks: ResolvedBlock[];
  spawns: { team: TeamId; position: [number, number, number] }[];
}

/** Validate a map definition loaded from JSON. Throws with a readable message. */
export function validateMapDef(m: MapDef): void {
  const fail = (msg: string) => {
    throw new Error(`Map "${m?.id ?? '?'}": ${msg}`);
  };
  if (!m.id || !m.name) fail('id and name are required');
  const t = m.terrain;
  if (!t) fail('terrain is required');
  if (!(t.size > 0 && t.cell > 0)) fail('terrain size and cell must be positive');
  if (Math.abs(t.size / t.cell - Math.round(t.size / t.cell)) > 1e-9)
    fail('terrain size must be a multiple of cell');
  if (t.size / t.cell > 2048)
    fail('terrain grid over 2048 cells per side breaks the memory budget');
  const half = t.size / 2;
  for (const f of t.features) {
    if ('x' in f && (Math.abs(f.x) > half || Math.abs(f.z) > half))
      fail(`feature ${f.type} lies outside the terrain`);
  }
  const teams = new Set(m.bases.map((b) => b.team));
  if (m.bases.length !== 2 || teams.size !== 2) fail('a map needs exactly two bases, one per team');
  for (const b of m.bases) {
    if (b.spawns.length === 0) fail(`base ${b.name} has no spawn points`);
  }
  if (m.checkpoints) {
    const kinds = m.checkpoints.map((c) => c.kind);
    if (
      kinds.filter((k) => k === 'start').length !== 1 ||
      kinds.filter((k) => k === 'finish').length !== 1
    ) {
      fail('a timed map needs exactly one start and one finish checkpoint');
    }
    const names = new Set(m.checkpoints.map((c) => c.name));
    for (const r of m.routes ?? []) {
      if (!names.has(r.gate)) fail(`route ${r.name} names unknown gate ${r.gate}`);
      if (r.waypoints.length === 0) fail(`route ${r.name} has no waypoints`);
    }
  }
}

export function loadMap(def: MapDef): LoadedMap {
  validateMapDef(def);
  const terrain = generateTerrain(def.terrain);
  const blocks: ResolvedBlock[] = [];
  const spawns: LoadedMap['spawns'] = [];
  for (const base of def.bases) {
    for (const b of base.blocks) {
      const [x, lift, z] = b.position;
      const ground = terrain.sample(x, z);
      blocks.push({
        name: `${base.name}/${b.name}`,
        team: base.team,
        center: [x, ground + lift + b.size[1] / 2, z],
        size: b.size,
        yaw: (b.yawDeg ?? 0) * DEG2RAD,
      });
    }
    for (const [x, z] of base.spawns) {
      spawns.push({ team: base.team, position: [x, terrain.sample(x, z) + 1, z] });
    }
  }
  return { def, terrain, checksum: terrain.checksum(), blocks, spawns };
}
