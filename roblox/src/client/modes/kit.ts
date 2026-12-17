import { ReplicatedStorage, Workspace } from '@rbxts/services';
import { matchState } from 'shared/net';

/** Small helpers shared by the mode effects (client/modes). */
export const state = matchState();

export function num(key: string, fallback = 0): number {
  const v = state.GetAttribute(key);
  return typeIs(v, 'number') ? v : fallback;
}

export function modeId(): string {
  return tostring(state.GetAttribute('mode') ?? '');
}

/** A client-only part that nothing collides with or hits. */
export function deco(
  parent: Instance,
  size: Vector3,
  color: Color3,
  material: Enum.Material = Enum.Material.SmoothPlastic,
  shape?: Enum.PartType,
): Part {
  const p = new Instance('Part');
  p.Size = size;
  p.Color = color;
  p.Material = material;
  p.Anchored = true;
  p.CanCollide = false;
  p.CanQuery = false;
  p.CanTouch = false;
  p.CastShadow = false;
  p.TopSurface = Enum.SurfaceType.Smooth;
  p.BottomSurface = Enum.SurfaceType.Smooth;
  if (shape) p.Shape = shape;
  p.Parent = parent;
  return p;
}

const groundParams = new RaycastParams();
groundParams.FilterType = Enum.RaycastFilterType.Include;
groundParams.FilterDescendantsInstances = [Workspace.Terrain];

/** Height of the ground at (x, z). */
export function ground(x: number, z: number): number {
  const hit = Workspace.Raycast(new Vector3(x, 800, z), new Vector3(0, -1600, 0), groundParams);
  return hit ? hit.Position.Y : 0;
}

/**
 * One segment of a ring: a painted board (the library's "ringplank", map objects plan 2.06) that
 * the game stretches and colours, or a plain neon bar if the board isn't uploaded.
 */
function segment(parent: Instance, size: Vector3, color: Color3): BasePart {
  const art = ReplicatedStorage.FindFirstChild('Props')?.FindFirstChild('ringplank');
  const mesh = art?.FindFirstChildWhichIsA('MeshPart');
  if (!mesh) return deco(parent, size, color, Enum.Material.Neon);
  const p = mesh.Clone();
  // Painted by the game: its colour is the progress, so no fixed texture over it.
  for (const c of p.GetChildren()) c.Destroy();
  p.Material = Enum.Material.Wood;
  p.Size = size;
  p.Color = color;
  p.Anchored = true;
  p.CanCollide = false;
  p.CanQuery = false;
  p.CanTouch = false;
  p.CastShadow = false;
  p.Parent = parent;
  return p;
}

/** A ring of flat segments lying on the ground, for capture rings and timers. */
export function segmentRing(parent: Instance, n: number, color: Color3, thick = 1.2): BasePart[] {
  const out: BasePart[] = [];
  for (let i = 0; i < n; i++) out.push(segment(parent, new Vector3(thick, 0.25, 1), color));
  return out;
}

/** Lay `segs` in a circle of `radius` round (x, z), each on the ground. `heights` caches the ground. */
export function layRing(segs: BasePart[], x: number, z: number, radius: number, heights?: number[], y?: number): void {
  const n = segs.size();
  const len = ((math.pi * 2 * radius) / n) * 0.7;
  segs.forEach((s, i) => {
    const a = (i / n) * math.pi * 2;
    const px = x + math.cos(a) * radius;
    const pz = z + math.sin(a) * radius;
    let gy = y;
    if (gy === undefined) {
      if (heights && heights[i] !== undefined) gy = heights[i];
      else {
        gy = ground(px, pz);
        if (heights) heights[i] = gy;
      }
    }
    s.Size = new Vector3(s.Size.X, 0.25, len);
    s.CFrame = new CFrame(new Vector3(px, gy + 0.2, pz)).mul(CFrame.Angles(0, -a, 0));
  });
}

export const serverNow = () => Workspace.GetServerTimeNow();

/**
 * Calls back when a golden egg is captured. In the egg mode a team's score only goes up by
 * bringing the other team's egg home, so this watches the scores (the carry itself can be too
 * short to be seen) and places the moment where the carrier last was, or else at the scoring
 * team's own coop.
 */
export function onEggCapture(callback: (egg: number, at: Vector3) => void): void {
  const lastPos: (Vector3 | undefined)[] = [undefined, undefined];
  const read = () => tostring(state.GetAttribute('scores') ?? '').split(',').map((v) => tonumber(v) ?? 0);
  let before = read();
  game.GetService('RunService').Heartbeat.Connect(() => {
    for (let t = 0; t < 2; t++) {
      if (tostring(state.GetAttribute(`egg${t}`) ?? '') !== 'carried') continue;
      const egg = Workspace.FindFirstChild(`GoldenEgg${t}`) as BasePart | undefined;
      if (egg) lastPos[t] = egg.Position;
    }
  });
  state.GetAttributeChangedSignal('scores').Connect(() => {
    const now = read();
    if (modeId() === 'capture_the_flag')
      for (let team = 0; team < 2; team++) {
        if ((now[team] ?? 0) <= (before[team] ?? 0)) continue;
        const egg = 1 - team;
        const home = Workspace.FindFirstChild(`GoldenEgg${team}`) as BasePart | undefined;
        callback(egg, lastPos[egg] ?? home?.Position ?? Vector3.zero);
        lastPos[egg] = undefined;
      }
    before = now;
  });
}
