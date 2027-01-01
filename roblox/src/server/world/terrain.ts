import { MaterialService, Workspace } from '@rbxts/services';
import { breathe } from './breathe';
import { GROUND_REACH } from 'shared/faroff';
import { heightAt, slopeOf, surfaceAt, waterLevel, type Biome, type FarmPlan, type Surface } from 'shared/mapgen';

/**
 * Smooth Terrain from the plan, written voxel by voxel (plan 5.19, 5.20). The height field is
 * sampled once on a 4-stud grid, then written in chunks with WriteVoxels: the top voxel of each
 * column is only part full, so slopes are smooth with no 12-stud steps, and a whole farm is a
 * few dozen calls instead of thousands of FillBlocks. Each column's material comes from
 * surfaceAt (slope, height, fields, paths, mud...), mapped to a material per season (5.02, 5.03).
 */
const RES = 4;
const CHUNK = 32; // columns per chunk side
/** How far above a column's fill Roblox draws its surface. */
const SURFACE_LIFT = RES / 2;

type Look = Record<Surface, Enum.Material>;

/** Which Roblox material draws each surface. */
const MATERIAL: Look = {
  grass: Enum.Material.Grass,
  lush: Enum.Material.LeafyGrass,
  worn: Enum.Material.Ground,
  soil: Enum.Material.Asphalt,
  path: Enum.Material.Sand,
  gravel: Enum.Material.Cobblestone,
  mud: Enum.Material.Mud,
  rock: Enum.Material.Rock,
  slide: Enum.Material.LeafyGrass,
};
const WINTER: Partial<Look> = {
  grass: Enum.Material.Snow,
  lush: Enum.Material.Snow,
  slide: Enum.Material.Glacier,
};

/** Colours per season: [material, colour] pairs set with SetMaterialColor. */
const COLORS: Record<Biome, [Enum.Material, Color3][]> = {
  summer: [
    [Enum.Material.Grass, Color3.fromRGB(106, 150, 62)],
    [Enum.Material.LeafyGrass, Color3.fromRGB(92, 146, 60)],
    [Enum.Material.Ground, Color3.fromRGB(118, 122, 70)],
  ],
  spring: [
    [Enum.Material.Grass, Color3.fromRGB(118, 170, 70)],
    [Enum.Material.LeafyGrass, Color3.fromRGB(110, 168, 78)],
    [Enum.Material.Ground, Color3.fromRGB(116, 128, 74)],
  ],
  autumn: [
    [Enum.Material.Grass, Color3.fromRGB(150, 140, 64)],
    [Enum.Material.LeafyGrass, Color3.fromRGB(128, 130, 58)],
    [Enum.Material.Ground, Color3.fromRGB(132, 114, 70)],
  ],
  winter: [
    [Enum.Material.Grass, Color3.fromRGB(120, 140, 100)],
    [Enum.Material.LeafyGrass, Color3.fromRGB(110, 130, 96)],
    [Enum.Material.Ground, Color3.fromRGB(116, 108, 96)],
    [Enum.Material.Snow, Color3.fromRGB(236, 242, 248)],
    [Enum.Material.Glacier, Color3.fromRGB(200, 226, 240)],
  ],
};
const SHARED: [Enum.Material, Color3][] = [
  [Enum.Material.Asphalt, Color3.fromRGB(92, 66, 46)],
  [Enum.Material.Sand, Color3.fromRGB(176, 146, 102)],
  [Enum.Material.Cobblestone, Color3.fromRGB(138, 134, 124)],
  [Enum.Material.Mud, Color3.fromRGB(88, 68, 50)],
  [Enum.Material.Rock, Color3.fromRGB(122, 120, 114)],
];

/**
 * Painted ground (overhaul 2.02, 2.03): each terrain material is drawn with the game's own
 * hand-painted textures (MaterialService.Cluck, made by art/terrain/terraintex.py) instead of
 * Roblox's stock ones. The grassy ones have a version painted per season, picked here. Roblox still
 * multiplies a painted material by its SetMaterialColor tint, so a painted one is tinted near white
 * (its colours are in the paint); the weather can still darken it when wet. A material with no
 * variant keeps the stock look and its season tint.
 */
const SEASONAL = [
  [Enum.Material.Grass, 'CluckGrass'],
  [Enum.Material.LeafyGrass, 'CluckLush'],
  [Enum.Material.Ground, 'CluckWorn'],
] as const;
const PAINTED = [
  [Enum.Material.Asphalt, 'CluckSoil'],
  [Enum.Material.Sand, 'CluckPath'],
  [Enum.Material.Cobblestone, 'CluckGravel'],
  [Enum.Material.Mud, 'CluckMud'],
  [Enum.Material.Rock, 'CluckRock'],
  [Enum.Material.Snow, 'CluckSnow'],
  [Enum.Material.Glacier, 'CluckGlacier'],
] as const;

const PAINT_TINT = Color3.fromRGB(240, 240, 236);
/**
 * Snow a shade down and a touch blue, so its slopes keep their shading and the white chicken
 * still stands out on it (playtest #155).
 */
const SNOW_TINT = Color3.fromRGB(212, 220, 232);
/** The grass paint reads a touch bright in full sun, so it is tinted a little deeper. */
const GRASS_TINT = Color3.fromRGB(214, 218, 208);

function paintGround(terrain: Terrain, biome: Biome): void {
  const folder = MaterialService.FindFirstChild('Cluck');
  const use = (m: Enum.Material, name: string, tint = PAINT_TINT) => {
    const ok = folder?.FindFirstChild(name) !== undefined;
    const [set] = pcall(() => MaterialService.SetBaseMaterialOverride(m, ok ? name : ''));
    if (ok && set) terrain.SetMaterialColor(m, tint);
  };
  for (const [m, name] of SEASONAL) use(m, `${name}_${biome}`, GRASS_TINT);
  for (const [m, name] of PAINTED) use(m, name, m === Enum.Material.Snow ? SNOW_TINT : PAINT_TINT);
}

/** How far out the ground goes: past the play area, over the hills at the edge. */
export function terrainExtent(plan: FarmPlan): number {
  return math.ceil((plan.half * GROUND_REACH) / (RES * CHUNK)) * RES * CHUNK;
}

export function buildTerrain(plan: FarmPlan): void {
  const terrain = Workspace.Terrain;
  terrain.Clear();
  // The city is all blocks (world/city.ts).
  if (plan.city) return;
  // A deeper blue-green with a little more wave, so streams and ponds read as water rather
  // than a flat grey strip in overcast light (playtest #142, #195).
  terrain.WaterColor = Color3.fromRGB(45, 110, 120);
  terrain.WaterTransparency = 0.45;
  terrain.WaterWaveSize = 0.15;
  pcall(() => (terrain.WaterWaveSpeed = 8));
  terrain.WaterReflectance = 0.6;
  // Short grass, so it doesn't hide animals' feet and pickups (plan 5.04).
  pcall(() => (terrain.GrassLength = 0.35));
  for (const [m, c] of SHARED) terrain.SetMaterialColor(m, c);
  for (const [m, c] of COLORS[plan.biome]) terrain.SetMaterialColor(m, c);
  paintGround(terrain, plan.biome);
  const look: Look = plan.biome === 'winter' ? { ...MATERIAL, ...WINTER } : MATERIAL;
  const frozen = plan.biome === 'winter';

  const ext = terrainExtent(plan);
  const n = (ext * 2) / RES; // columns per side
  // Heights at column centres, with a one-column border for slopes.
  const H: number[][] = [];
  for (let i = -1; i <= n; i++) {
    const row: number[] = [];
    for (let j = -1; j <= n; j++) row.push(heightAt(plan, -ext + (i + 0.5) * RES, -ext + (j + 0.5) * RES));
    H.push(row);
  }
  const height = (i: number, j: number) => H[i + 1][j + 1];

  for (let ci = 0; ci < n; ci += CHUNK)
    for (let cj = 0; cj < n; cj += CHUNK) {
      breathe();
      // Per column: ground height, surface material and water level.
      let low = math.huge;
      let high = -math.huge;
      const mats: Enum.Material[][] = [];
      const water: number[][] = []; // -huge where there is none
      for (let a = 0; a < CHUNK; a++) {
        const mrow: Enum.Material[] = [];
        const wrow: number[] = [];
        for (let b = 0; b < CHUNK; b++) {
          const i = ci + a;
          const j = cj + b;
          const x = -ext + (i + 0.5) * RES;
          const z = -ext + (j + 0.5) * RES;
          const h = height(i, j);
          const slope = slopeOf((height(i + 1, j) - height(i - 1, j)) / (2 * RES), (height(i, j + 1) - height(i, j - 1)) / (2 * RES));
          mrow.push(look[surfaceAt(plan, x, z, h, slope)]);
          const w = waterLevel(plan, x, z);
          wrow.push(w !== undefined && w > h ? w : -math.huge);
          low = math.min(low, h);
          high = math.max(high, w !== undefined ? math.max(h, w) : h);
        }
        mats.push(mrow);
        water.push(wrow);
      }
      // Only the band round the surface is written; the crust is 12 studs deep under the lowest.
      const y0 = math.floor((low - 12) / RES) * RES;
      const y1 = math.ceil((high + RES) / RES) * RES;
      const layers = (y1 - y0) / RES;
      const material: Enum.Material[][][] = [];
      const occupancy: number[][][] = [];
      for (let a = 0; a < CHUNK; a++) {
        const mx: Enum.Material[][] = [];
        const ox: number[][] = [];
        for (let l = 0; l < layers; l++) {
          const my: Enum.Material[] = [];
          const oy: number[] = [];
          const yb = y0 + l * RES;
          for (let b = 0; b < CHUNK; b++) {
            const h = height(ci + a, cj + b);
            // Roblox draws a column's surface half a voxel above its fill (a voxel filled to f
            // shows its top at yb + f * RES + RES / 2: measured), so fill to half a voxel under
            // the plan's height and the ground lands exactly where everything is placed.
            const fill = math.clamp((h - SURFACE_LIFT - yb) / RES, 0, 1);
            const w = water[a][b];
            if (fill >= 0.5 || (fill > 0 && yb + RES * 0.5 > w)) {
              // Surface material on top, packed ground or rock beneath.
              const deep = h - yb > RES * 2;
              my.push(deep ? (mats[a][b] === Enum.Material.Rock ? Enum.Material.Rock : Enum.Material.Ground) : mats[a][b]);
              oy.push(fill);
            } else if (yb < w) {
              const top = w - yb < RES;
              my.push(frozen && top ? Enum.Material.Glacier : Enum.Material.Water);
              oy.push(frozen && top ? math.clamp((w - yb) / RES, 0.3, 1) : 1);
            } else {
              my.push(Enum.Material.Air);
              oy.push(0);
            }
          }
          mx.push(my);
          ox.push(oy);
        }
        material.push(mx);
        occupancy.push(ox);
      }
      const x0 = -ext + ci * RES;
      const z0 = -ext + cj * RES;
      const region = new Region3(new Vector3(x0, y0, z0), new Vector3(x0 + CHUNK * RES, y1, z0 + CHUNK * RES));
      terrain.WriteVoxels(region, RES, material, occupancy);
    }
}
