import { Workspace } from '@rbxts/services';

/**
 * Grounding (object overhaul 10). Roblox has no ambient occlusion, so a crate or a tractor on
 * the grass looks pasted on: the sun's shadow falls to one side and nothing darkens the ground
 * where the object actually touches it. A contact shadow is a soft dark oval laid on the ground
 * under the object, fitted to the slope. Pure looks: nothing collides with, touches or aims at it.
 */

const ray = new RaycastParams();
ray.FilterType = Enum.RaycastFilterType.Include;
ray.FilterDescendantsInstances = [Workspace.Terrain];
ray.IgnoreWater = false;

function groundAt(x: number, z: number, from: number): Vector3 | undefined {
  return Workspace.Raycast(new Vector3(x, from + 30, z), new Vector3(0, -80, 0), ray)?.Position;
}

/**
 * A contact shadow `w` by `d` studs centred on `at` (its position and yaw), on the terrain under
 * it. `dark` 0 to 1. Skipped over water and where the ground can't be found.
 */
export function contactShadow(
  parent: Instance,
  at: CFrame,
  w: number,
  d: number,
  dark = 0.8,
  tint?: Color3,
): BasePart | undefined {
  w = math.min(w, 34);
  d = math.min(d, 34);
  const c = at.Position;
  const right = at.RightVector;
  const back = at.LookVector.mul(-1);
  // The ground at the middle and four points round it: a plane through them, so the patch lies
  // along the slope rather than cutting into it.
  const mid = groundAt(c.X, c.Z, c.Y);
  if (!mid) return undefined;
  const pts: Vector3[] = [];
  for (const [u, v] of [
    [0.4, 0],
    [-0.4, 0],
    [0, 0.4],
    [0, -0.4],
  ]) {
    const q = c.add(right.mul(u * w)).add(back.mul(v * d));
    pts.push(groundAt(q.X, q.Z, c.Y) ?? new Vector3(q.X, mid.Y, q.Z));
  }
  const along = pts[0].sub(pts[1]);
  const across = pts[2].sub(pts[3]);
  let up = across.Cross(along);
  if (up.Magnitude < 1e-3) up = new Vector3(0, 1, 0);
  up = up.Unit;
  if (up.Y < 0) up = up.mul(-1);
  if (up.Y < 0.8) up = up.add(new Vector3(0, 0.8 - up.Y, 0)).Unit;
  // Above the highest of the samples, so terrain bumps don't swallow it.
  let top = mid.Y;
  for (const p of pts) top = math.max(top, p.Y);
  const centre = new Vector3(c.X, (mid.Y + top) / 2 + 0.08, c.Z);
  const fwd = up.Cross(right).Unit;
  const cf = CFrame.fromMatrix(centre, up.Cross(fwd).Unit, up);
  const p = new Instance('Part');
  p.Name = 'Contact';
  p.Size = new Vector3(w, 0.05, d);
  p.CFrame = cf;
  p.Transparency = 1;
  p.Anchored = true;
  p.CanCollide = false;
  p.CanQuery = false;
  p.CanTouch = false;
  p.CastShadow = false;
  // A soft dark oval drawn as rings stacked on a surface: each ring adds a little darkness, so
  // the middle is darkest and the edge fades out. Drawn by the engine, no image needed.
  const gui = new Instance('SurfaceGui');
  gui.Face = Enum.NormalId.Top;
  gui.SizingMode = Enum.SurfaceGuiSizingMode.PixelsPerStud;
  gui.PixelsPerStud = 6;
  gui.LightInfluence = 1;
  gui.MaxDistance = 260;
  gui.ClipsDescendants = true;
  const shade = tint ?? Color3.fromRGB(26, 22, 14);
  for (let i = 0; i < RINGS; i++) {
    const f = new Instance('Frame');
    const k = 1 - (i / RINGS) * 0.75;
    f.Size = UDim2.fromScale(k, k);
    f.Position = UDim2.fromScale(0.5, 0.5);
    f.AnchorPoint = new Vector2(0.5, 0.5);
    f.BackgroundColor3 = shade;
    f.BackgroundTransparency = 1 - dark * 0.2;
    f.BorderSizePixel = 0;
    const r = new Instance('UICorner');
    r.CornerRadius = new UDim(0.5, 0);
    r.Parent = f;
    f.Parent = gui;
  }
  gui.Parent = p;
  p.Parent = parent;
  return p;
}

const RINGS = 6;
