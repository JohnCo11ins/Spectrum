import { Workspace } from '@rbxts/services';
import { MUD, MUD_RADIUS, MUD_REACH, othersSide } from './abilities';

/** Is the spot `at` on mud from the other side's Mud Rush? The same test for players and AI animals. */
export function inRushMud(at: Vector3, myId: number, myTeam: unknown): boolean {
  const folder = Workspace.FindFirstChild(MUD);
  if (!folder) return false;
  for (const p of folder.GetChildren()) {
    if (!p.IsA('BasePart')) continue;
    const d = at.sub(p.Position);
    if (d.X * d.X + d.Z * d.Z > MUD_RADIUS * MUD_RADIUS || d.Y < -1 || d.Y > MUD_REACH) continue;
    if (othersSide(p.GetAttribute('By'), p.GetAttribute('Team'), myId, myTeam)) return true;
  }
  return false;
}
