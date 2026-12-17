import { heightAt, type FarmPlan } from 'shared/mapgen';
import { placeArt } from './dress';

/**
 * King of the Haystack's ring (map objects plan 2.05): stakes planted round the live haystack,
 * joined by a sagging rope, each with a small lantern and a cloth tag in the colour of whoever
 * holds the hill. Replaces the server's flat neon disc; the clients' painted capture ring
 * (client/modes/haystack.ts) lies just inside it on the ground.
 */
const STAKES = 16;
/** Out past the clients' capture ring (radius 22, 2.4 wide). */
const RADIUS = 24.2;
/** No stakes across the haystack's bale ramp, so the way up stays open. */
const RAMP_GAP = math.rad(16);
const ROPE = new BrickColor('Burlap');

/** The lantern glass inside each stake's cage, in the stake's frame (art/props/markers.py). */
const GLASS = new CFrame(0.9, 2.35, 0);
/** Where the rope is lashed on, from the glass. */
const LASH = new Vector3(-0.9, 0.42, 0);

/**
 * Plant the stakes round the haystack at (x, z), its bale ramp facing `rampYaw` (the hill's own
 * yaw: the ramp runs down its -Z). Undefined if the stake model isn't uploaded yet.
 */
export function plantHillStakes(parent: Instance, plan: FarmPlan, x: number, z: number, rampYaw: number, color: Color3): Model | undefined {
  const model = new Instance('Model');
  model.Name = 'HillStakes';
  // The ramp runs along the hill's -Z: (-sin yaw, -cos yaw) on the ground.
  const ramp = math.atan2(-math.cos(rampYaw), -math.sin(rampYaw));
  const glasses = new Map<number, BasePart>();
  for (let i = 0; i < STAKES; i++) {
    const a = ramp + ((i + 0.5) / STAKES) * math.pi * 2;
    const off = math.abs(((a - ramp + math.pi) % (2 * math.pi)) - math.pi);
    if (off < RAMP_GAP) continue;
    const sx = x + math.cos(a) * RADIUS;
    const sz = z + math.sin(a) * RADIUS;
    // The hook points outwards: the stake's +X along the way out from the middle.
    const at = new CFrame(sx, heightAt(plan, sx, sz) - 0.15, sz).mul(CFrame.Angles(0, -a, 0));
    const art = placeArt(model, 'hillstake', at, { teamcloth: color });
    if (!art) {
      model.Destroy();
      return undefined;
    }
    const glass = new Instance('Part');
    glass.Name = 'HillLamp';
    glass.Size = new Vector3(0.42, 0.6, 0.42);
    glass.CFrame = at.mul(GLASS);
    glass.Material = Enum.Material.Neon;
    glass.Color = color;
    glass.Transparency = 0.15;
    glass.Anchored = true;
    glass.CanCollide = false;
    glass.CanQuery = false;
    glass.CanTouch = false;
    glass.CastShadow = false;
    glass.Parent = model;
    const lash = new Instance('Attachment');
    lash.Name = 'Lash';
    lash.Position = LASH;
    lash.Parent = glass;
    // A few real lights round the ring: enough to pool colour on the ground at dusk.
    if (i % 4 === 1) {
      const light = new Instance('PointLight');
      light.Color = color;
      light.Range = 10;
      light.Brightness = 0.9;
      light.Shadows = false;
      light.Parent = glass;
    }
    glasses.set(i, glass);
  }
  // Rope from each stake to the next, sagging a little; none across the gap at the ramp.
  for (let i = 0; i < STAKES; i++) {
    const g0 = glasses.get(i);
    const g1 = glasses.get((i + 1) % STAKES);
    if (!g0 || !g1) continue;
    const a0 = g0.FindFirstChild('Lash') as Attachment;
    const a1 = g1.FindFirstChild('Lash') as Attachment;
    const rope = new Instance('RopeConstraint');
    rope.Attachment0 = a0;
    rope.Attachment1 = a1;
    rope.Length = a0.WorldPosition.sub(a1.WorldPosition).Magnitude * 1.04;
    rope.Visible = true;
    rope.Thickness = 0.12;
    rope.Color = ROPE;
    rope.Parent = g0;
  }
  model.Parent = parent;
  return model;
}

/** Colour the stakes' tags and lanterns for whoever holds the hill now. */
export function tintHillStakes(model: Instance | undefined, color: Color3): void {
  if (!model) return;
  for (const d of model.GetDescendants()) {
    if (d.IsA('SurfaceAppearance') && d.Parent?.Name === 'teamcloth') d.Color = color;
    else if (d.IsA('BasePart') && d.Name === 'HillLamp') d.Color = color;
    else if (d.IsA('PointLight')) d.Color = color;
  }
}
