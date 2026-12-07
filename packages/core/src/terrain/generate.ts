import { Heightfield } from './heightfield.js';
import { fbm, ridged } from './noise.js';
import { DEG2RAD, TAU, clamp, cos, lerp, sin, smoothstep } from '../math/dmath.js';

/** Data-driven terrain description. Lives in a map data file, never hard-coded. */
export interface TerrainParams {
  seed: number;
  /** World size in metres (square). */
  size: number;
  /** Grid cell size in metres. */
  cell: number;
  base: {
    height: number;
    amplitude: number;
    wavelength: number;
    octaves: number;
    /** Optional overall tilt in metres of height per metre along x and z. */
    gradient?: [number, number];
  };
  /**
   * Mountain ring at the map edge. `corner` (m) rounds the ring's corners so the
   * far walls curve into each other instead of meeting in a straight vertical
   * seam (Sprint 5 art pass); absent or 0 keeps the square ring.
   */
  border: { width: number; height: number; corner?: number };
  features: TerrainFeature[];
  /**
   * 'point': the terrain is symmetric through the centre (x, z) -> (-x, -z), so
   * two bases mirrored the same way play the same. Features are mirrored by the
   * map loader; the noise is symmetrised here.
   */
  symmetry?: 'point';
}

export type TerrainFeature = (
  PlateauFeature | SlopeFeature | SkiRunFeature | KickerFeature | TrenchFeature
) & {
  /** Moves with team 0's base in player-count variants (its pad, its approach). */
  followBase?: boolean;
};

/** Steep-walled ravine along a polyline: the ground is lowered to `floor`. */
export interface TrenchFeature {
  type: 'trench';
  points: [number, number][];
  width: number;
  floor: number;
  /** Wall width in metres; small values give cliffs. */
  falloff: number;
}

/** Flattened disc, e.g. a base pad. */
export interface PlateauFeature {
  type: 'plateau';
  x: number;
  z: number;
  radius: number;
  falloff: number;
  height: number;
}

/** Planar ramp of a fixed angle, rising along yawDeg (0 = +x, 90 = +z). */
export interface SlopeFeature {
  type: 'slope';
  x: number;
  z: number;
  yawDeg: number;
  width: number;
  length: number;
  angleDeg: number;
  baseHeight: number;
  falloff: number;
}

/** Descending U-shaped trough along a polyline, with rollers. */
export interface SkiRunFeature {
  type: 'skiRun';
  points: [number, number][];
  width: number;
  depth: number;
  startHeight: number;
  endHeight: number;
  rollerAmplitude: number;
  rollerWavelength: number;
  falloff: number;
}

/** Additive wedge jump. */
export interface KickerFeature {
  type: 'kicker';
  x: number;
  z: number;
  yawDeg: number;
  width: number;
  length: number;
  height: number;
}

interface PolylineHit {
  dist: number;
  s: number;
  total: number;
}

function polylineDistance(px: number, pz: number, pts: [number, number][]): PolylineHit {
  let best = Infinity;
  let bestS = 0;
  let acc = 0;
  for (let k = 0; k < pts.length - 1; k++) {
    const [ax, az] = pts[k]!;
    const [bx, bz] = pts[k + 1]!;
    const dx = bx - ax;
    const dz = bz - az;
    const len2 = dx * dx + dz * dz;
    const len = Math.sqrt(len2);
    const t = clamp(((px - ax) * dx + (pz - az) * dz) / len2, 0, 1);
    const qx = ax + dx * t - px;
    const qz = az + dz * t - pz;
    const d = Math.sqrt(qx * qx + qz * qz);
    if (d < best) {
      best = d;
      bestS = acc + t * len;
    }
    acc += len;
  }
  return { dist: best, s: bestS, total: acc };
}

/** Rectangle-local coordinates: u along yaw from origin, v across. */
function toLocal(px: number, pz: number, ox: number, oz: number, yawDeg: number) {
  const c = cos(yawDeg * DEG2RAD);
  const s = sin(yawDeg * DEG2RAD);
  const dx = px - ox;
  const dz = pz - oz;
  return { u: dx * c + dz * s, v: -dx * s + dz * c };
}

/** Weight 1 inside [0,len] x [-w/2,w/2], fading to 0 over `falloff` metres outside. */
function rectWeight(u: number, v: number, len: number, w: number, falloff: number): number {
  const du = u < 0 ? -u : u > len ? u - len : 0;
  const dv = Math.abs(v) > w / 2 ? Math.abs(v) - w / 2 : 0;
  const d = Math.sqrt(du * du + dv * dv);
  return 1 - smoothstep(0, falloff, d);
}

function applyFeature(f: TerrainFeature, x: number, z: number, h: number): number {
  switch (f.type) {
    case 'plateau': {
      const dx = x - f.x;
      const dz = z - f.z;
      const d = Math.sqrt(dx * dx + dz * dz);
      const w = 1 - smoothstep(f.radius, f.radius + f.falloff, d);
      return lerp(h, f.height, w);
    }
    case 'slope': {
      const { u, v } = toLocal(x, z, f.x, f.z, f.yawDeg);
      const w = rectWeight(u, v, f.length, f.width, f.falloff);
      if (w <= 0) return h;
      const a = f.angleDeg * DEG2RAD;
      const tan = sin(a) / cos(a);
      const target = f.baseHeight + clamp(u, 0, f.length) * tan;
      return lerp(h, target, w);
    }
    case 'skiRun': {
      const hit = polylineDistance(x, z, f.points);
      const halfW = f.width / 2;
      const w = 1 - smoothstep(halfW, halfW + f.falloff, hit.dist);
      if (w <= 0) return h;
      const t = hit.s / hit.total;
      const along = lerp(f.startHeight, f.endHeight, t);
      // Rollers fade in/out at the ends so the start and finish are clean.
      const ends = smoothstep(0, 0.08, t) * (1 - smoothstep(0.92, 1, t));
      const roller = f.rollerAmplitude * sin((TAU * hit.s) / f.rollerWavelength) * ends;
      const r = clamp(hit.dist / halfW, 0, 1);
      const trough = f.depth * (r * r - 1);
      return lerp(h, along + roller + trough, w);
    }
    case 'trench': {
      const hit = polylineDistance(x, z, f.points);
      const w = 1 - smoothstep(f.width / 2, f.width / 2 + f.falloff, hit.dist);
      if (w <= 0) return h;
      return Math.min(h, lerp(h, f.floor, w));
    }
    case 'kicker': {
      const { u, v } = toLocal(x, z, f.x, f.z, f.yawDeg);
      if (u < -2 || u > f.length + 3 || Math.abs(v) > f.width / 2 + 3) return h;
      const across = 1 - smoothstep(f.width / 2, f.width / 2 + 3, Math.abs(v));
      // Ramp up to the lip, then a short steep drop behind it.
      const rise =
        u < 0 ? 0 : u <= f.length ? u / f.length : 1 - smoothstep(f.length, f.length + 3, u);
      // Ease the ramp curve so it launches upward (concave transition).
      const shaped = u <= f.length ? rise * rise : rise;
      return h + f.height * shaped * across;
    }
  }
}

/** Generate a heightfield from params. Pure and deterministic: same params, same bytes. */
export function generateTerrain(p: TerrainParams): Heightfield {
  const hf = new Heightfield(p.size, p.cell);
  const n = hf.verts;
  const { base, border } = p;
  for (let j = 0; j < n; j++) {
    const z = hf.vertexZ(j);
    for (let i = 0; i < n; i++) {
      const x = hf.vertexX(i);
      const noise = (sx: number, sz: number) =>
        fbm(sx / base.wavelength, sz / base.wavelength, p.seed, base.octaves);
      // Symmetric maps average the noise with its mirror (scaled to keep the amplitude).
      const n0 = p.symmetry === 'point' ? (noise(x, z) + noise(-x, -z)) * 0.7 : noise(x, z);
      let h = base.height + base.amplitude * n0;

      // Mountain ring keeps players inside the map without invisible walls.
      // Distance to the map edge; with a corner radius, to a rounded rectangle (identical
      // away from the corners).
      const r = Math.min(border.corner ?? 0, hf.half);
      const qx = Math.abs(x) - (hf.half - r);
      const qz = Math.abs(z) - (hf.half - r);
      const edge =
        r > 0
          ? r - (Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0))
          : Math.min(hf.half - Math.abs(x), hf.half - Math.abs(z));
      const b = 1 - smoothstep(0, border.width, edge);
      if (b > 0) {
        const rg = (sx: number, sz: number) => ridged(sx / 220, sz / 220, p.seed + 99, 4);
        const r0 = p.symmetry === 'point' ? (rg(x, z) + rg(-x, -z)) * 0.5 : rg(x, z);
        const crest = 0.55 + 0.45 * r0;
        h += border.height * b * b * crest;
      }

      for (const f of p.features) {
        if (f.type !== 'kicker') h = applyFeature(f, x, z, h);
      }
      for (const f of p.features) {
        if (f.type === 'kicker') h = applyFeature(f, x, z, h);
      }
      hf.heights[j * n + i] = h;
    }
  }
  return hf;
}

/** The same feature mirrored through the map centre (point symmetry). */
export function mirrorFeature(f: TerrainFeature): TerrainFeature {
  const neg = (pts: [number, number][]): [number, number][] => pts.map(([x, z]) => [-x, -z]);
  switch (f.type) {
    case 'plateau':
      return { ...f, x: -f.x, z: -f.z };
    case 'slope':
    case 'kicker':
      return { ...f, x: -f.x, z: -f.z, yawDeg: f.yawDeg + 180 };
    case 'skiRun':
    case 'trench':
      return { ...f, points: neg(f.points) };
  }
}
