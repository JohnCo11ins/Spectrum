import type { TerrainFeature } from './generate.js';
import type { BaseDef, MapDef } from './map.js';

/**
 * Player-count variants (Sprint 9). A point-symmetric CTF map is authored for 32 players; its
 * '16' and '64' variants move the bases toward or away from the centre (spawns, structures,
 * blocks and the terrain features marked followBase go with them), move the mountain ring, and
 * trim the bot routes to run between the new bases. The variant's id is `map@16`.
 */
export type PlayerVariant = '16' | '32' | '64';

export const VARIANT_SEP = '@';

/** The variant a server of this size plays. */
export function variantFor(maxPlayers: number): PlayerVariant {
  return maxPlayers <= 16 ? '16' : maxPlayers <= 32 ? '32' : '64';
}

export function splitMapId(id: string): { base: string; variant: PlayerVariant | null } {
  const i = id.indexOf(VARIANT_SEP);
  if (i < 0) return { base: id, variant: null };
  const v = id.slice(i + 1);
  return { base: id.slice(0, i), variant: v === '16' || v === '32' || v === '64' ? v : null };
}

/** The map id for a server of this size: the variant if the map has one, else the map. */
export function mapIdFor(def: MapDef, maxPlayers: number): string {
  const v = variantFor(maxPlayers);
  return v !== '32' && def.variants?.[v] ? `${def.id}${VARIANT_SEP}${v}` : def.id;
}

/** Apply a variant to an authored map (before symmetry is expanded). */
export function applyVariant(def: MapDef, variant: PlayerVariant): MapDef {
  const v = variant === '32' ? undefined : def.variants?.[variant];
  if (!v) return def;
  if (def.terrain.symmetry !== 'point' || def.bases.length !== 1)
    throw new Error(`Map "${def.id}": variants need a point-symmetric map with one authored base`);
  const b = def.bases[0]!;
  const [cx, cz] = b.center;
  const len = Math.hypot(cx, cz);
  const shift = v.baseShift ?? 0;
  // Toward the centre by `shift` metres.
  const dx = len > 0 ? (-cx / len) * shift : 0;
  const dz = len > 0 ? (-cz / len) * shift : 0;
  const p2 = ([x, z]: [number, number]): [number, number] => [x + dx, z + dz];
  const p3 = ([x, y, z]: [number, number, number]): [number, number, number] => [x + dx, y, z + dz];
  const base: BaseDef = {
    ...b,
    center: p2(b.center),
    blocks: b.blocks.map((bl) => ({ ...bl, position: p3(bl.position) })),
    spawns: b.spawns.map(p2),
    ...(b.structures
      ? { structures: b.structures.map((st) => ({ ...st, position: p3(st.position) })) }
      : {}),
    ...(b.noVehicleZones
      ? {
          noVehicleZones: b.noVehicleZones.map(
            ([x, z, r]) => [x + dx, z + dz, r] as [number, number, number],
          ),
        }
      : {}),
    ...(b.botHints?.generatorApproach
      ? { botHints: { generatorApproach: b.botHints.generatorApproach.map(p2) } }
      : {}),
  };
  const moveFeature = (f: TerrainFeature): TerrainFeature => {
    if ('points' in f) return { ...f, points: f.points.map(p2) };
    return { ...f, x: f.x + dx, z: f.z + dz };
  };
  const c0 = base.center;
  const c1: [number, number] = [-c0[0], -c0[1]];
  return {
    ...def,
    id: `${def.id}${VARIANT_SEP}${variant}`,
    description: `${def.description} (${variant}-player layout)`,
    terrain: {
      ...def.terrain,
      ...(v.borderWidth !== undefined
        ? { border: { ...def.terrain.border, width: v.borderWidth } }
        : {}),
      // Base features last: a moved base pad flattens whatever run it now sits on.
      features: [
        ...def.terrain.features.filter((f) => !f.followBase),
        ...def.terrain.features.filter((f) => f.followBase).map(moveFeature),
      ],
    },
    bases: [base],
    ...(def.botRoutes
      ? {
          botRoutes: def.botRoutes.map((r) => ({
            ...r,
            points: trimRoute(r.points, c0, c1),
          })),
        }
      : {}),
  };
}

/** A base-to-base route, cut to start at `a` and end at `b` (the moved bases). */
export function trimRoute(
  pts: [number, number][],
  a: [number, number],
  b: [number, number],
): [number, number][] {
  const nearest = (p: [number, number]) => {
    let best = 0;
    let bestD = Infinity;
    pts.forEach(([x, z], i) => {
      const d = (x - p[0]) ** 2 + (z - p[1]) ** 2;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    });
    return best;
  };
  const i = nearest(a);
  const j = nearest(b);
  if (i >= j) return [a, b];
  return [a, ...pts.slice(i + 1, j), b];
}
