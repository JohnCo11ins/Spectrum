import { Workspace } from '@rbxts/services';
import { heightAt, slopeAt, type FarmPlan } from 'shared/mapgen';

/**
 * Smooth Terrain from the plan's height field. Grass on the flats, ground on the steeper
 * slopes, mud and water at the pond, crop fields as patches of a different grass.
 */
const CELL = 12;
const FLOOR = -40;

export function buildTerrain(plan: FarmPlan): void {
  const terrain = Workspace.Terrain;
  terrain.Clear();
  terrain.WaterColor = Color3.fromRGB(70, 120, 110);
  terrain.WaterTransparency = 0.6;
  terrain.WaterWaveSize = 0.08;
  terrain.WaterReflectance = 0.5;
  terrain.Decoration = true; // animated grass blades
  terrain.SetMaterialColor(Enum.Material.Grass, Color3.fromRGB(106, 150, 62));
  terrain.SetMaterialColor(Enum.Material.LeafyGrass, Color3.fromRGB(150, 160, 70));
  terrain.SetMaterialColor(Enum.Material.Ground, Color3.fromRGB(120, 95, 70));
  terrain.SetMaterialColor(Enum.Material.Mud, Color3.fromRGB(90, 70, 52));

  const extent = plan.half + CELL * 4;
  for (let x = -extent; x <= extent; x += CELL) {
    for (let z = -extent; z <= extent; z += CELL) {
      const h = heightAt(plan, x, z);
      const slope = slopeAt(plan, x, z, CELL / 2);
      // Field patches: a low-frequency checker of wheat-coloured grass.
      const field = math.sin(x * 0.011 + plan.seed) * math.cos(z * 0.009 - plan.seed) > 0.55;
      const material =
        slope > 28 ? Enum.Material.Ground : field ? Enum.Material.LeafyGrass : Enum.Material.Grass;
      const height = h - FLOOR;
      terrain.FillBlock(
        new CFrame(x, FLOOR + height / 2, z),
        new Vector3(CELL, height, CELL),
        material,
      );
    }
  }

  for (const p of plan.props) {
    if (p.kind !== 'pond') continue;
    const r = 34 * p.scale;
    const h = heightAt(plan, p.x, p.z);
    terrain.FillCylinder(new CFrame(p.x, h - 3, p.z), 10, r + 6, Enum.Material.Mud);
    terrain.FillCylinder(new CFrame(p.x, h - 4, p.z), 8, r, Enum.Material.Air);
    terrain.FillCylinder(new CFrame(p.x, h - 5.5, p.z), 5, r, Enum.Material.Water);
  }
}
