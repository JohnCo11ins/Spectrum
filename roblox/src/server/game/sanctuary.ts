import { Debris, Workspace } from '@rbxts/services';
import { SANCTUARIES, SANCTUARY_RADIUS, SANCTUARY_SHARE, sheltered } from 'shared/abilities';
import { bodies, type Fighter } from 'shared/roster';

/**
 * Celeste's Sanctuary: circles of light on the ground that take the edge off whatever hits her and
 * her teammates inside. In a file of its own because shots (combat.ts) and Rotters (horde.ts) both ask.
 */
interface Circle {
  part: BasePart;
  at: Vector3;
  /** Is this one of the people it shelters? */
  ours: (f: Fighter) => boolean;
}
const circles: Circle[] = [];

const folder = new Instance('Folder');
folder.Name = SANCTUARIES;
folder.Parent = Workspace;

/** Lay a circle on the ground under `root`. False when there is no ground to lay it on. */
export function layCircle(who: Fighter, root: BasePart, seconds: number, ours: (f: Fighter) => boolean): boolean {
  const params = new RaycastParams();
  params.FilterType = Enum.RaycastFilterType.Exclude;
  params.FilterDescendantsInstances = [...bodies(), folder];
  params.RespectCanCollide = true;
  const hit = Workspace.Raycast(root.Position, new Vector3(0, -400, 0), params);
  if (!hit) return false;
  // Only where it is and whose: each screen draws the light itself.
  const p = new Instance('Part');
  p.Name = 'Sanctuary';
  p.Anchored = true;
  p.CanCollide = false;
  p.CanTouch = false;
  p.CanQuery = false;
  p.CastShadow = false;
  p.Transparency = 1;
  p.Size = new Vector3(SANCTUARY_RADIUS * 2, 0.1, SANCTUARY_RADIUS * 2);
  p.CFrame = new CFrame(hit.Position);
  p.SetAttribute('By', who.UserId);
  p.SetAttribute('Team', who.GetAttribute('Team'));
  p.SetAttribute('Seconds', seconds);
  p.Parent = folder;
  circles.push({ part: p, at: hit.Position, ours });
  Debris.AddItem(p, seconds);
  return true;
}

/** The share of a hit that gets through to `f` where it stands: 1, unless it is in its own side's light. Two circles are no better than one. */
export function shelterShare(f: Fighter): number {
  if (circles.size() === 0) return 1;
  const at = (f.Character?.FindFirstChild('HumanoidRootPart') as BasePart | undefined)?.Position;
  let share = 1;
  for (let i = circles.size() - 1; i >= 0; i--) {
    const c = circles[i];
    if (!c.part.Parent) circles.remove(i);
    else if (at && share === 1 && sheltered(at.X - c.at.X, at.Y - c.at.Y, at.Z - c.at.Z) && c.ours(f)) share = SANCTUARY_SHARE;
  }
  return share;
}

export function clearCircles(): void {
  circles.clear();
  folder.ClearAllChildren();
}
