import { generateTerrain, mirrorFeature, type TerrainParams } from './generate.js';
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

export type StructureKindName =
  'generator' | 'station' | 'sensor' | 'turret' | 'flag' | 'launchpad';

/** A base system placed on the map: generator, inventory station, sensor, turret or flag stand. */
export interface StructurePlacement {
  kind: StructureKindName;
  /** x, height above the ground (or above the top of `on`), z */
  position: [number, number, number];
  yawDeg?: number;
  /** Name of a block of the same base to stand on (its top is the ground). */
  on?: string;
}

export interface BaseDef {
  team: TeamId;
  name: string;
  center: [number, number];
  blocks: BlockDef[];
  spawns: [number, number][];
  structures?: StructurePlacement[];
  /** No-vehicle zones (x, z, radius): vehicles are pushed out (the flag stand, halls). */
  noVehicleZones?: [number, number, number][];
  /** Hints for bots: the way into the generator (outside first, x, z points). */
  botHints?: { generatorApproach?: [number, number][] };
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
  /** Visual theme (client render/themes.ts): sky, light, terrain swatches, scatter. Default 'frost'. */
  theme?: string;
  /** Neutral blocks (landmarks, cover) that belong to no base. */
  props?: BlockDef[];
  /**
   * With terrain.symmetry 'point', give one base (team 0) plus this name for the
   * other: the loader builds team 1's base, the features and the props mirrored.
   */
  mirrorBaseName?: string;
  /** Game modes the map supports (default: none, free play). */
  modes?: ('ctf' | 'route' | 'arena')[];
  /** Named points for bots and docs (landmarks, route waypoints). */
  landmarks?: { name: string; x: number; z: number }[];
  /** Authored bot routes between the bases: x, z points (height follows the ground). */
  botRoutes?: { name: string; points: [number, number][] }[];
  terrain: TerrainParams;
  bases: BaseDef[];
  checkpoints?: CheckpointDef[];
  routes?: RouteDef[];
  /**
   * Player-count variants of a point-symmetric map. The map as authored is the 32-player
   * layout; '16' and '64' adjust it (map id `name@16`). See terrain/variants.ts.
   */
  variants?: Partial<Record<'16' | '64', MapVariant>>;
}

export interface MapVariant {
  /** Metres to move the bases toward the centre (negative: apart). */
  baseShift?: number;
  /** Mountain ring width: wider shrinks the playable ground. */
  borderWidth?: number;
}

export interface ResolvedBlock {
  name: string;
  team: TeamId | null;
  /** World-space centre. */
  center: [number, number, number];
  size: [number, number, number];
  yaw: number;
}

export interface ResolvedStructure {
  kind: StructureKindName;
  team: TeamId;
  /** World position of the structure's base (feet). */
  position: [number, number, number];
  yaw: number;
}

export interface LoadedMap {
  def: MapDef;
  terrain: Heightfield;
  checksum: number;
  blocks: ResolvedBlock[];
  spawns: { team: TeamId; position: [number, number, number] }[];
  structures: ResolvedStructure[];
  /** No-vehicle zones, reaching NO_VEHICLE_ZONE_HEIGHT above the ground at their centre. */
  noVehicle: { x: number; z: number; r: number; top: number }[];
}

/** No-vehicle zones reach this high above the ground (fliers above a base are fair game). */
export const NO_VEHICLE_ZONE_HEIGHT = 22;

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
    for (const st of b.structures ?? []) {
      if (st.on && !b.blocks.some((bl) => bl.name === st.on))
        fail(`base ${b.name}: ${st.kind} stands on unknown block ${st.on}`);
    }
    if (m.modes?.includes('ctf')) {
      const kinds = (b.structures ?? []).map((st) => st.kind);
      if (kinds.filter((k) => k === 'flag').length !== 1)
        fail(`CTF base ${b.name} needs exactly one flag stand`);
      if (!kinds.includes('generator')) fail(`CTF base ${b.name} needs a generator`);
      if (!kinds.includes('station')) fail(`CTF base ${b.name} needs an inventory station`);
    }
  }
  for (const r of m.botRoutes ?? []) {
    if (r.points.length < 2) fail(`bot route ${r.name} needs at least two points`);
    for (const [x, z] of r.points)
      if (Math.abs(x) > half || Math.abs(z) > half) fail(`bot route ${r.name} leaves the map`);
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

const mirrorXZ = <T extends [number, number] | [number, number, number]>(p: T): T =>
  (p.length === 2 ? [-p[0], -p[1]] : [-p[0], p[1], -p[2]]) as T;
const atCentre = (x: number, z: number) => Math.abs(x) < 1e-9 && Math.abs(z) < 1e-9;

/**
 * Expand a point-symmetric map: mirror team 0's base into team 1's, and mirror
 * every feature, prop and landmark that is not at the centre. Other maps are
 * returned unchanged.
 */
export function expandSymmetry(def: MapDef): MapDef {
  if (def.terrain?.symmetry !== 'point' || def.bases.length !== 1) return def;
  const b0 = def.bases[0]!;
  const mirrorBlock = (b: BlockDef): BlockDef => ({
    ...b,
    position: mirrorXZ(b.position),
    yawDeg: (b.yawDeg ?? 0) + 180,
  });
  const b1: BaseDef = {
    team: b0.team === 0 ? 1 : 0,
    name: def.mirrorBaseName ?? `${b0.name}Mirror`,
    center: mirrorXZ(b0.center),
    blocks: b0.blocks.map(mirrorBlock),
    spawns: b0.spawns.map((s) => mirrorXZ(s)),
    ...(b0.noVehicleZones
      ? {
          noVehicleZones: b0.noVehicleZones.map(
            ([x, z, r]) => [-x, -z, r] as [number, number, number],
          ),
        }
      : {}),
    ...(b0.botHints?.generatorApproach
      ? { botHints: { generatorApproach: b0.botHints.generatorApproach.map((p) => mirrorXZ(p)) } }
      : {}),
    ...(b0.structures
      ? {
          structures: b0.structures.map((st) => ({
            ...st,
            position: mirrorXZ(st.position),
            yawDeg: (st.yawDeg ?? 0) + 180,
          })),
        }
      : {}),
  };
  const features = def.terrain.features.flatMap((f) => {
    if ('x' in f && atCentre(f.x, f.z) && f.type === 'plateau') return [f];
    return [f, mirrorFeature(f)];
  });
  return {
    ...def,
    terrain: { ...def.terrain, features },
    bases: [b0, b1],
    ...(def.props
      ? {
          props: def.props.flatMap((p) =>
            atCentre(p.position[0], p.position[2]) ? [p] : [p, mirrorBlock(p)],
          ),
        }
      : {}),
    ...(def.landmarks
      ? {
          landmarks: def.landmarks.flatMap((l) =>
            atCentre(l.x, l.z) ? [l] : [l, { name: `${l.name} (far)`, x: -l.x, z: -l.z }],
          ),
        }
      : {}),
  };
}

export function loadMap(source: MapDef): LoadedMap {
  const def = expandSymmetry(source);
  validateMapDef(def);
  const terrain = generateTerrain(def.terrain);
  const blocks: ResolvedBlock[] = [];
  const spawns: LoadedMap['spawns'] = [];
  const structures: ResolvedStructure[] = [];
  const noVehicle: LoadedMap['noVehicle'] = [];
  for (const b of def.props ?? []) {
    const [x, lift, z] = b.position;
    blocks.push({
      name: `prop/${b.name}`,
      team: null,
      center: [x, terrain.sample(x, z) + lift + b.size[1] / 2, z],
      size: b.size,
      yaw: (b.yawDeg ?? 0) * DEG2RAD,
    });
  }
  for (const base of def.bases) {
    for (const st of base.structures ?? []) {
      const [x, lift, z] = st.position;
      let ground = terrain.sample(x, z);
      if (st.on) {
        const b = base.blocks.find((bl) => bl.name === st.on)!;
        ground = terrain.sample(b.position[0], b.position[2]) + b.position[1] + b.size[1];
      }
      structures.push({
        kind: st.kind,
        team: base.team,
        position: [x, ground + lift, z],
        yaw: (st.yawDeg ?? 0) * DEG2RAD,
      });
    }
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
    for (const [x, z, r] of base.noVehicleZones ?? [])
      noVehicle.push({ x, z, r, top: terrain.sample(x, z) + NO_VEHICLE_ZONE_HEIGHT });
    for (const [x, z] of base.spawns) {
      spawns.push({ team: base.team, position: [x, terrain.sample(x, z) + 1, z] });
    }
  }
  return { def, terrain, checksum: terrain.checksum(), blocks, spawns, structures, noVehicle };
}
