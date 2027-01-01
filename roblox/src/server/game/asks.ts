import { Players } from '@rbxts/services';
import { citySites } from 'shared/city';
import { phraseSpot } from 'shared/social';

/**
 * Where people have asked their team to go in Bad Egg, by a ping or the quick chat, for the AI on
 * their side to follow. Kept here on the server, never on the player, so the other side's screens
 * have nothing to read.
 */
interface Ask { x: number; z: number; at: number }
const asks = new Map<Player, Ask>();
Players.PlayerRemoving.Connect((p) => asks.delete(p));

export function ask(p: Player, x: number, z: number): void {
  asks.set(p, { x, z, at: os.clock() });
}

/** A street phrase (shared/social.ts): a site, or where the speaker stands. */
export function askPhrase(p: Player, i: number): void {
  const to = phraseSpot(i);
  if (to === undefined) return;
  const root = p.Character?.FindFirstChild('HumanoidRootPart') as BasePart | undefined;
  if (to === 'here') {
    if (root) ask(p, root.Position.X, root.Position.Z);
    return;
  }
  const s = citySites().find((v) => v.id === to);
  if (s) ask(p, (s.x0 + s.x1) / 2, (s.z0 + s.z1) / 2);
}

/** The newest thing anyone on `team` asked for, and how long ago. */
export function askedOf(team: number): { x: number; z: number; ago: number } | undefined {
  let best: Ask | undefined;
  for (const [p, a] of asks) if (p.GetAttribute('Team') === team && (!best || a.at > best.at)) best = a;
  return best && { x: best.x, z: best.z, ago: os.clock() - best.at };
}

export function clearAsks(): void {
  asks.clear();
}
