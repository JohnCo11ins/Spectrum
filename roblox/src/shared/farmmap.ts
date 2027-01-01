import type { FarmPlan, PropKind } from './mapgen';

/**
 * The farm from above (AAA audit 4.7, 4.8): just what a map draws, with a name for each building.
 * The server puts it on the farm it builds; client/ui/farmmap.ts draws it.
 */
export type PlaceKind = 'home' | 'barn' | 'house' | 'windmill' | 'silo' | 'glass' | 'coop' | 'pond';
export interface MapPlace {
  kind: PlaceKind;
  name: string;
  x: number;
  z: number;
  yaw: number;
  w: number;
  d: number;
  /** A home barn's team. */
  team?: number;
}
export interface FarmMap {
  half: number;
  name: string;
  /** Each a line of x, z, x, z… */
  paths: number[][];
  creek: number[];
  /** x, z, yaw, width, depth. */
  fields: number[][];
  places: MapPlace[];
  /** Last Chopper Out's hill: its trails, each a line of x, z, x, z… */
  hill?: number[][];
  /** New Yolk City: its streets, each x, z, width, depth; and its two sites. */
  city?: { streets: number[][]; names: [string, number, number][]; sites: [string, number, number, number, number][] };
}

/** What the map shows of each building: its name and size. Most worth a name first. */
const PLACES: [PropKind, PlaceKind, string, number, number][] = [
  ['homeBarn', 'home', 'Barn', 60, 70],
  ['barn', 'barn', 'Old Barn', 40, 56],
  ['farmhouse', 'house', 'Farmhouse', 36, 28],
  ['windmill', 'windmill', 'Windmill', 20, 20],
  ['greenhouse', 'glass', 'Greenhouse', 22, 36],
  ['silo', 'silo', 'Silo', 18, 18],
  ['coop', 'coop', 'Coop', 24, 20],
];

const round = (v: number) => math.floor(v + 0.5);
const turn = (v: number) => math.floor(v * 100 + 0.5) / 100;
const flat = (pts: { x: number; z: number }[]): number[] => {
  const out: number[] = [];
  for (const p of pts) out.push(round(p.x), round(p.z));
  return out;
};

/** Which way (dx, dz) lies, north being -Z. */
export function compassWord(dx: number, dz: number): string {
  if (math.abs(dx) > math.abs(dz)) return dx > 0 ? 'East' : 'West';
  return dz > 0 ? 'South' : 'North';
}

export function mapOf(plan: FarmPlan): FarmMap {
  const places: MapPlace[] = [];
  for (const [prop, kind, name, w, d] of PLACES) {
    const found = plan.props.filter((p) => p.kind === prop);
    let mx = 0;
    let mz = 0;
    for (const p of found) {
      mx += p.x / found.size();
      mz += p.z / found.size();
    }
    const used = new Set<string>();
    found.forEach((p, i) => {
      // Two silos: the north one and the south one. A name already taken is left off.
      let called = kind === 'home' || found.size() === 1 ? name : `${compassWord(p.x - mx, p.z - mz)} ${name}`;
      if (kind !== 'home' && used.has(called)) called = '';
      used.add(called);
      places.push({ kind, name: called, x: round(p.x), z: round(p.z), yaw: turn(p.yaw), w: round(w * p.scale), d: round(d * p.scale), team: kind === 'home' ? i : undefined });
    });
  }
  const pond = plan.pond;
  if (pond) places.push({ kind: 'pond', name: 'Pond', x: round(pond.x), z: round(pond.z), yaw: 0, w: round(pond.r * 2), d: round(pond.r * 2) });
  return {
    half: plan.half,
    name: plan.name,
    paths: plan.paths.map(flat),
    creek: flat(plan.creek),
    fields: plan.fields.map((f) => [round(f.x), round(f.z), turn(f.yaw), round(f.w), round(f.d)]),
    places,
    city: plan.city && {
      streets: plan.city.streets.map((s) => s.map(round)),
      names: plan.city.places.map((p): [string, number, number] => [p.name, round(p.x), round(p.z)]),
      sites: plan.city.sites.map((s): [string, number, number, number, number] => [s.id, round((s.x0 + s.x1) / 2), round((s.z0 + s.z1) / 2), round(s.x1 - s.x0), round(s.z1 - s.z0)]),
    },
    hill: plan.mountain?.trails.map((t) => flat(t.filter((_, i) => i % 3 === 0 || i === t.size() - 1))),
  };
}
