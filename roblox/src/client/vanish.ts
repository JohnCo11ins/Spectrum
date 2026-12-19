import { Players, Workspace } from '@rbxts/services';
import { playerFromCharacter } from 'shared/roster';
import { DOORS, VANISH_UNTIL, othersSide, vanished } from 'shared/abilities';

/**
 * Who this screen can't see just now (Violet's Vanish, AAA audit 5.5), and which of Big Moo's doors
 * are no wall to it. Small and free of other client code, so anything that finds, marks or aims at
 * an animal can ask.
 */
const me = Players.LocalPlayer;

/**
 * A replay is on this screen (client/replay.ts): the match going on meanwhile is kept out of the
 * picture, so nothing marks, tags or trails anyone in it.
 */
export const veil = { all: false };

/** Vanished now, whoever's side they're on. Knocked out ends it. */
export function isVanished(character: Model | undefined): boolean {
  if (!character || !vanished(Workspace.GetServerTimeNow(), character.GetAttribute(VANISH_UNTIL))) return false;
  return (character.FindFirstChildOfClass('Humanoid')?.Health ?? 0) > 0;
}

/** Vanished, and not me or a teammate: this screen must show nothing of them. */
export function hiddenFromMe(character: Model | undefined): boolean {
  if (!character || character === me.Character) return false;
  if (veil.all) return true;
  if (!isVanished(character)) return false;
  const mine = me.GetAttribute('Team');
  return !(typeIs(mine, 'number') && mine >= 0 && character.GetAttribute('Team') === mine);
}

/** The doors a shot from `shooter` passes through: their own and their team's. */
export function openDoors(shooter: Instance | undefined): Instance[] {
  const folder = Workspace.FindFirstChild(DOORS);
  const out: Instance[] = [];
  if (!folder || !shooter) return out;
  const id = shooter === me.Character ? me.UserId : shooter.IsA('Model') ? playerFromCharacter(shooter)?.UserId : undefined;
  const team = shooter === me.Character ? me.GetAttribute('Team') : shooter.GetAttribute('Team');
  for (const d of folder.GetChildren())
    if (!othersSide(d.GetAttribute('By'), d.GetAttribute('Team'), id ?? -1, team)) out.push(d);
  return out;
}
